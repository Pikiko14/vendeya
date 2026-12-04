import { Inject, Injectable, Logger, Optional, forwardRef } from '@nestjs/common';
import {
  PAYMENT_METHOD_LABELS,
  colombianHolidays,
  formatCOP,
  normalizeColombianPhone,
  renderTemplate,
  resolveInteractiveInput,
  type BotAction,
  type PaymentMethodCode,
} from '@vendeya/shared';
import { createHash } from 'node:crypto';
import { requireMerchantId, runAsMerchant } from '../common/context';
import { RedisService } from '../common/redis.service';
import { AvailabilityService } from '../availability/availability.service';
import { BotHandler, BotReplyOut } from '../chat/chat.types';
import { env } from '../config/env';
import { OrdersService } from '../orders/orders.service';
import { PaymentsService } from '../orders/payments.service';
import { PlansService } from '../plans/plans.service';
import { PrismaService } from '../prisma/prisma.service';
import { SearchService } from '../products/search.service';
import { saleActive } from '../products/pricing';
import { detectIntent, Intent, namesProduct, normalize } from './nlu';
import { IntentClassifierService } from './intent-classifier.service';
import { ExtractedItem, OrderExtractor } from './order-extractor';

export type BotSettings = {
  enabled?: boolean;
  name?: string;
  tone?: 'cercano' | 'formal';
  greeting?: string;
  offHoursMessage?: string;
  orderConfirmation?: string;
  botHours?: { from: number; to: number } | null;
  handoffKeywords?: string[];
  aiEnabled?: boolean;
};

type Option = { value: string; label: string; description?: string };
type CartLine = { variantId: string; saleUnitId?: string; quantity: number; label: string };
type State =
  | 'IDLE'
  | 'BROWSE_CATEGORIES'
  | 'BROWSE_PRODUCTS'
  | 'PICK_VARIANT'
  | 'ASK_QTY'
  | 'CART'
  | 'ASK_NAME'
  | 'ASK_PHONE'
  | 'ASK_DELIVERY'
  | 'ASK_NEIGHBORHOOD'
  | 'ASK_ADDRESS'
  | 'ASK_PAYMENT'
  | 'CONFIRM'
  | 'AFTER_ORDER';

export type Session = {
  state: State;
  options: Option[];
  cart: CartLine[];
  pending?: { productId: string; productName: string; chosen: Record<string, string>; variantId?: string; saleUnitId?: string; quantity?: number; queue?: string[]; photoSent?: boolean };
  /** Último producto que el cliente vio (para "muéstrame la foto"). */
  lastProductId?: string;
  categoryId?: string;
  page?: number;
  customer?: { name?: string; phone?: string };
  delivery?: { type: 'DELIVERY' | 'PICKUP'; zoneId?: string; neighborhood?: string; address?: string };
  paymentMethod?: string;
  lastOrderId?: string;
  misses: number;
  greeted?: boolean;
  offHoursNotified?: boolean;
};

export type BotContext = {
  merchantId: string;
  conversationId: string;
  channelType: string;
  provider: string;
  text: string;
  mediaKey?: string | null;
  /** IMAGE | STICKER | AUDIO | VIDEO | DOCUMENT cuando el cliente envía un adjunto. */
  mediaType?: string | null;
  contactName?: string | null;
  contactPhone?: string | null;
};

/** Fallback de IA (solo plan Distribuidor). Implementado por el módulo ai. */
export const AI_BOT_FALLBACK = Symbol('AI_BOT_FALLBACK');
export interface AiBotFallback {
  tryHandle(ctx: BotContext, session: Session, tools: AssistantTools): Promise<BotReplyOut[] | null>;
}

/** Herramientas de negocio compartidas por el asistente básico y la IA (siempre filtradas por comercio). */
export interface AssistantTools {
  searchProducts(q: string): Promise<Array<{ id: string; name: string; price: number; available: boolean }>>;
  availability(variantId: string, qty: number): Promise<{ sellable: boolean; reason?: string }>;
  quoteDelivery(neighborhood: string): Promise<{ covered: boolean; cost?: number; minOrder?: number; etaMinutes?: number }>;
  addToCart(session: Session, variantId: string, quantity: number, saleUnitId?: string): Promise<string>;
  viewCart(session: Session): Promise<string>;
  orderStatus(ctx: BotContext): Promise<string>;
}

const PAGE = 8;
const SESSION_TTL = 24 * 3600;

/**
 * ASISTENTE BÁSICO (Emprendedor y Pro) — sin IA generativa, costo por mensaje $0.
 * Máquina de estados: menú → categorías → productos → variante → cantidad → carrito → entrega →
 * pago → confirmación; además estado de pedido, repetir, horarios, ubicación, pagos y asesor.
 * El contenido del cliente es DATO: nunca se interpreta como instrucción.
 */
const PHOTO_WORDS = /\b(muestrame|mostrame|muestra|enviame|mandame|manda|envia|pasame|quiero|ver|veo|una|un|1|la|el|las|los|de|del|me|por favor|porfa|fotos?|imagen(es)?|fotografias?|como es|como se ve)\b/g;

/** "muéstrame una foto de la diadema", "foto?", "cómo se ve" → pedido de foto. */
export function isPhotoRequest(text: string): boolean {
  return /\b(fotos?|imagen(es)?|fotografias?|como se ve)\b/.test(normalize(text));
}

/** Cantidad solo si el mensaje ES una cantidad ("2", "quiero 3", "5 unidades"); no toma números de otras frases. */
export function parseQuantity(text: string): number {
  const t = normalize(text).trim();
  const words: Record<string, number> = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, docena: 12 };
  const m = /^(?:quiero|dame|son|serian|mandame|envia(?:me)?|pon(?:me)?)?\s*(\d{1,4}|un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|docena)\s*(?:unidad(?:es)?|und|unds|u|uds|por favor|porfa)?$/.exec(t);
  if (!m) return NaN;
  return /^\d+$/.test(m[1]!) ? Number(m[1]) : words[m[1]!]!;
}

@Injectable()
export class AssistantService implements BotHandler {
  private readonly logger = new Logger(AssistantService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly search: SearchService,
    private readonly extractor: OrderExtractor,
    private readonly availability: AvailabilityService,
    private readonly plans: PlansService,
    @Inject(forwardRef(() => OrdersService)) private readonly orders: OrdersService,
    private readonly payments: PaymentsService,
    private readonly classifier: IntentClassifierService,
    @Optional() @Inject(AI_BOT_FALLBACK) private readonly ai?: AiBotFallback,
  ) {}

  // ───────────── Sesión ─────────────

  private key(conversationId: string) {
    return `bot-session:${conversationId}`;
  }

  async loadSession(conversationId: string): Promise<Session> {
    const raw = await this.redis.client.get(this.key(conversationId)).catch(() => null);
    if (raw) return JSON.parse(raw) as Session;
    const conv = await this.prisma.db.conversation.findFirst({ where: { id: conversationId }, select: { botState: true } });
    const st = conv?.botState as Partial<Session> | null;
    return { state: 'IDLE', options: [], cart: st?.cart ?? [], misses: 0, customer: st?.customer };
  }

  private async saveSession(conversationId: string, s: Session) {
    await this.redis.client.set(this.key(conversationId), JSON.stringify(s), 'EX', SESSION_TTL).catch(() => undefined);
    // Carrito visible en el panel del cliente del Chat Center.
    await this.prisma.db.conversation.updateMany({
      where: { id: conversationId },
      data: { botState: { cart: s.cart, state: s.state, customer: s.customer ?? null, delivery: s.delivery ?? null } as never },
    });
  }

  async settings(): Promise<BotSettings> {
    const m = await this.prisma.db.merchant.findFirstOrThrow({ select: { botSettings: true } });
    return (m.botSettings as BotSettings) ?? {};
  }

  // ───────────── Entrada principal ─────────────

  async handle(ctx: BotContext): Promise<BotReplyOut[]> {
    const settings = await this.settings();
    if (settings.enabled === false) return [];
    const s = await this.loadSession(ctx.conversationId);
    const replies = await this.process(ctx, s, settings);
    await this.saveSession(ctx.conversationId, s);
    return replies;
  }

  private formal(settings: BotSettings) {
    return settings.tone === 'formal';
  }

  private reply(s: Session, text: string, options: Option[] = [], extra: Partial<BotReplyOut> = {}): BotReplyOut {
    s.options = options;
    const actions: BotAction[] = options.map((o, i) => ({ id: `opt:${i + 1}`, title: o.label.slice(0, 24), description: o.description?.slice(0, 72) }));
    return { text, actions: actions.length ? actions : undefined, ...extra };
  }

  private menuOptions(s: Session): Option[] {
    const opts: Option[] = [
      { value: 'catalog', label: 'Ver catálogo', description: 'Categorías y productos' },
      { value: 'search', label: 'Buscar producto', description: 'Escribe lo que necesitas' },
    ];
    if (s.cart.length) opts.push({ value: 'cart', label: `Mi carrito (${s.cart.length})`, description: 'Revisar y finalizar' });
    opts.push(
      { value: 'status', label: 'Estado de mi pedido' },
      { value: 'repeat', label: 'Repetir último pedido' },
      { value: 'hours', label: 'Horarios y ubicación' },
      { value: 'payments', label: 'Medios de pago' },
      { value: 'delivery', label: 'Domicilios' },
      { value: 'human', label: 'Hablar con un asesor' },
    );
    return opts;
  }

  private async menu(ctx: BotContext, s: Session, settings: BotSettings, greet = false): Promise<BotReplyOut> {
    s.state = 'IDLE';
    s.pending = undefined;
    const name = ctx.contactName?.split(' ')[0] ?? '';
    const merchant = await this.prisma.db.merchant.findFirstOrThrow({ select: { name: true } });
    const text = greet
      ? renderTemplate(settings.greeting ?? `¡Hola {nombre}! 👋 Soy ${settings.name ?? 'el asistente'} de ${merchant.name}.`, { nombre: name, comercio: merchant.name }).replace(/\s+!/, '!') +
        (this.formal(settings) ? '\n\n¿En qué le podemos ayudar? Puede escribir lo que necesita o elegir una opción:' : '\n\n¿Qué necesitas? Escríbeme lo que quieres (ej. "2 camisetas negras talla M") o elige una opción:')
      : this.formal(settings)
        ? '¿En qué más le podemos ayudar?'
        : '¿En qué más te ayudo? 😊';
    return this.reply(s, text, this.menuOptions(s));
  }

  /** Resuelve la entrada: botón/lista → valor; número → opción presentada. */
  private resolveInput(s: Session, raw: string): { value?: string; text: string } {
    const text = resolveInteractiveInput(raw.trim());
    if (text === 'MENU') return { value: 'menu', text };
    if (text === '*') return { value: 'back', text };
    const n = /^\s*(\d{1,2})\s*$/.exec(text);
    if (n && s.options[Number(n[1]) - 1] && s.state !== 'ASK_QTY') return { value: s.options[Number(n[1]) - 1].value, text };
    // También acepta el texto exacto de una opción ("Ver catálogo").
    const byLabel = s.options.find((o) => normalize(o.label) === normalize(text));
    if (byLabel) return { value: byLabel.value, text };
    return { text };
  }

  private async process(ctx: BotContext, s: Session, settings: BotSettings): Promise<BotReplyOut[]> {
    const out: BotReplyOut[] = [];
    const { value, text } = this.resolveInput(s, ctx.text);

    if (!s.greeted) {
      s.greeted = true;
      const offHours = await this.offHours(settings);
      if (offHours && !s.offHoursNotified) {
        s.offHoursNotified = true;
        out.push({ text: settings.offHoursMessage ?? 'Estamos fuera del horario de atención. Puedes dejar tu pedido y lo confirmamos al abrir.' });
      }
    }

    if (value === 'menu') return [...out, await this.menu(ctx, s, settings)];

    // Comandos globales detectados en texto libre: primero reglas (precisas); si no entienden,
    // el clasificador NLP.js (frases más naturales). En el checkout solo reglas (nombres, direcciones).
    const checkout = ['ASK_NAME', 'ASK_PHONE', 'ASK_NEIGHBORHOOD', 'ASK_ADDRESS', 'ASK_PAYMENT', 'CONFIRM'].includes(s.state);
    let intent: Intent | null = value ? null : detectIntent(text);
    let photoByNlp = false;
    if (intent === 'UNKNOWN' && !checkout && s.state !== 'ASK_QTY') {
      const c = await this.classifier.classify(text);
      // Intenciones que cambian el rumbo (asesor, queja, cancelar) exigen más certeza.
      const strict = c && ['HUMAN', 'COMPLAINT', 'CANCEL'].includes(c.intent) ? 0.85 : IntentClassifierService.THRESHOLD;
      if (c && c.score >= strict) {
        if (c.intent === 'PHOTO') photoByNlp = true;
        else intent = c.intent as Intent;
      }
    }
    const custom = settings.handoffKeywords?.some((k) => k && normalize(text).includes(normalize(k)));
    if (intent === 'HUMAN' || intent === 'COMPLAINT' || custom || value === 'human') {
      s.state = 'IDLE';
      return [
        ...out,
        {
          text:
            intent === 'COMPLAINT'
              ? 'Lamentamos mucho lo ocurrido 🙏. Te comunico de inmediato con un asesor para resolverlo.'
              : this.formal(settings)
                ? 'Con gusto. Un asesor le atenderá en breve.'
                : 'Listo, te comunico con un asesor 👩‍💼. Te responderán en breve.',
          handoff: true,
        },
      ];
    }

    // "Muéstrame la foto": responde con la imagen sin perder el paso en el que va el cliente.
    if (!value && !checkout && (photoByNlp || isPhotoRequest(text))) return [...out, await this.photo(s, text)];

    // Notas de voz, videos y stickers: respuesta amable (no se interpretan como texto).
    if (!value) {
      const media = this.mediaReply(s, ctx, text);
      if (media) return [...out, ...media];
    }

    // Estado actual con prioridad (respuestas esperadas).
    const stateful = await this.handleState(ctx, s, settings, value, text, intent);
    if (stateful) return [...out, ...stateful];

    // Opciones del menú.
    if (value) {
      const r = await this.handleValue(ctx, s, settings, value);
      if (r) return [...out, ...r];
    }

    const r = await this.handleIntent(ctx, s, settings, intent ?? detectIntent(text), text);
    return [...out, ...r];
  }

  // ───────────── Estados que esperan una respuesta ─────────────

  private async handleState(ctx: BotContext, s: Session, settings: BotSettings, value: string | undefined, text: string, intent: Intent | null): Promise<BotReplyOut[] | null> {
    switch (s.state) {
      case 'PICK_VARIANT': {
        if (!s.pending) break;
        const choice = value?.startsWith('attr:') ? value.slice(5) : null;
        if (choice) {
          const [name, val] = choice.split('=');
          s.pending.chosen[name] = val;
        } else if (intent === 'ORDER' || intent === 'CATALOG') {
          break; // el cliente cambió de tema
        } else {
          const item = await this.extractor.resolve({ qty: null, words: text }, s.pending.productId);
          if (item) Object.assign(s.pending.chosen, item.chosen);
        }
        return [await this.continuePending(ctx, s, settings)];
      }
      case 'ASK_QTY': {
        if (!s.pending) break;
        if (value?.startsWith('unit:')) {
          s.pending.saleUnitId = value.slice(5) === 'base' ? undefined : value.slice(5);
          return [await this.continuePending(ctx, s, settings)];
        }
        const q = value?.startsWith('qty:') ? Number(value.slice(4)) : parseQuantity(text);
        if (Number.isInteger(q) && q > 0 && q <= 9999) {
          s.pending.quantity = q;
          return [await this.continuePending(ctx, s, settings)];
        }
        if (intent === 'ORDER' || intent === 'CANCEL') break;
        return [this.reply(s, '¿Cuántas unidades? Escribe solo el número (ej. 2).', s.options)];
      }
      case 'ASK_NAME': {
        const name = text.trim().slice(0, 60);
        if (name.length < 2 || /\d{5,}/.test(name)) return [this.reply(s, '¿Me escribes tu nombre, por favor?')];
        s.customer = { ...s.customer, name };
        return [await this.nextCheckoutStep(ctx, s, settings)];
      }
      case 'ASK_PHONE': {
        const phone = normalizeColombianPhone(text);
        if (!phone) return [this.reply(s, 'Ese número no parece válido. Escribe tu celular de 10 dígitos (ej. 3001234567).')];
        s.customer = { ...s.customer, phone };
        return [await this.nextCheckoutStep(ctx, s, settings)];
      }
      case 'ASK_DELIVERY': {
        if (value === 'del:PICKUP' || /recog|tienda|paso por|voy por/.test(normalize(text))) {
          s.delivery = { type: 'PICKUP' };
          return [await this.nextCheckoutStep(ctx, s, settings)];
        }
        if (value === 'del:DELIVERY' || /domicilio|envio|lleven|traigan|manden/.test(normalize(text))) {
          s.delivery = { type: 'DELIVERY' };
          return [await this.nextCheckoutStep(ctx, s, settings)];
        }
        break;
      }
      case 'ASK_NEIGHBORHOOD': {
        const store = await this.availability.storeContext();
        let zone = value?.startsWith('zone:') ? store.zones.find((z) => z.id === value.slice(5)) ?? null : null;
        if (!zone) zone = this.availability.findZone(store, { neighborhood: text });
        if (!zone) {
          return [
            this.reply(s, `No tenemos cobertura en "${text.slice(0, 40)}" 😕. ¿Prefieres recoger en tienda o escribir otro barrio?`, [
              { value: 'del:PICKUP', label: 'Recoger en tienda' },
              ...store.zones.slice(0, 7).map((z) => ({ value: `zone:${z.id}`, label: z.name, description: `Envío ${formatCOP(z.cost)}` })),
            ]),
          ].map((r) => ((s.state = 'ASK_NEIGHBORHOOD'), r));
        }
        s.delivery = { type: 'DELIVERY', zoneId: zone.id, neighborhood: value?.startsWith('zone:') ? zone.neighborhoods[0] ?? zone.name : text.slice(0, 80) };
        if (value === 'del:PICKUP') s.delivery = { type: 'PICKUP' };
        return [await this.nextCheckoutStep(ctx, s, settings)];
      }
      case 'ASK_ADDRESS': {
        if (text.trim().length < 5) return [this.reply(s, 'Escribe la dirección completa (ej. Cra 13 # 57-20 apto 301).')];
        s.delivery = { ...(s.delivery ?? { type: 'DELIVERY' }), address: text.trim().slice(0, 200) };
        return [await this.nextCheckoutStep(ctx, s, settings)];
      }
      case 'ASK_PAYMENT': {
        if (value?.startsWith('pay:')) {
          s.paymentMethod = value.slice(4);
          return [await this.nextCheckoutStep(ctx, s, settings)];
        }
        const methods = await this.paymentMethods();
        const m = methods.find((x) => normalize(text).includes(normalize(PAYMENT_METHOD_LABELS[x.code as PaymentMethodCode] ?? x.code)) || (x.code === 'CASH_ON_DELIVERY' && /efectivo|contra/.test(normalize(text))));
        if (m) {
          s.paymentMethod = m.code;
          return [await this.nextCheckoutStep(ctx, s, settings)];
        }
        break;
      }
      case 'CONFIRM': {
        if (value === 'confirm' || intent === 'YES') return this.placeOrder(ctx, s, settings);
        if (value === 'edit' || value === 'cart') return [await this.showCart(s, settings)];
        if (value === 'cancel' || intent === 'NO' || intent === 'CANCEL') {
          s.state = 'IDLE';
          return [this.reply(s, 'Listo, no confirmé el pedido. Tu carrito sigue guardado por si cambias de opinión.', this.menuOptions(s))];
        }
        break;
      }
      case 'AFTER_ORDER': {
        if (value === 'mkt:yes' || (intent === 'YES' && s.options.some((o) => o.value === 'mkt:yes'))) {
          await this.marketingConsent(ctx, true);
          s.state = 'IDLE';
          return [this.reply(s, '¡Genial! Te avisaremos de ofertas y novedades. Puedes darte de baja cuando quieras escribiendo SALIR.')];
        }
        if (value === 'mkt:no' || (intent === 'NO' && s.options.some((o) => o.value === 'mkt:no'))) {
          s.state = 'IDLE';
          return [this.reply(s, 'Entendido, no te enviaremos promociones. ¡Gracias por tu compra!')];
        }
        if (this.isProof(ctx) || /^\[(imagen|documento)/i.test(text)) return [await this.receiveProof(ctx, s)];
        break;
      }
      default:
        break;
    }
    if (s.state !== 'IDLE' && this.isProof(ctx)) return [await this.receiveProof(ctx, s)];
    return null;
  }

  /** Solo fotos y documentos sirven como comprobante de pago. */
  private isProof(ctx: BotContext) {
    return !!ctx.mediaKey && (!ctx.mediaType || ctx.mediaType === 'IMAGE' || ctx.mediaType === 'DOCUMENT');
  }

  /** Respuesta a notas de voz, videos y stickers (el bot no los entiende; el asesor sí los ve). */
  private mediaReply(s: Session, ctx: BotContext, text: string): BotReplyOut[] | null {
    const kind = ctx.mediaType ?? (/^\[(nota de voz|audio)\]$/i.test(text) ? 'AUDIO' : /^\[video\]$/i.test(text) ? 'VIDEO' : /^\[sticker\]$/i.test(text) ? 'STICKER' : null);
    if (kind === 'STICKER') return []; // un sticker no necesita respuesta del bot
    if (kind !== 'AUDIO' && kind !== 'VIDEO') return null;
    const what = kind === 'AUDIO' ? '🎧 Recibí tu nota de voz' : '🎬 Recibí tu video';
    return [
      this.reply(s, `${what}. Por ahora no puedo escucharla ni verla: escríbeme lo que necesitas (ej. "audífonos") o te paso con un asesor.`, [
        { value: 'human', label: 'Hablar con un asesor' },
        { value: 'catalog', label: 'Ver catálogo' },
      ]),
    ];
  }

  /** Categoría que el cliente nombró ("teclados", "mouse"): se muestran sus productos. */
  private async categoryNamed(text: string) {
    const words = normalize(text).split(' ').filter(Boolean);
    if (!words.length || words.length > 4 || /\d/.test(text)) return null;
    const cats = await this.prisma.db.category.findMany({
      where: { deletedAt: null, products: { some: { deletedAt: null, status: { not: 'HIDDEN' }, channels: { has: 'BOT' } } } },
      select: { id: true, name: true },
      take: 100,
    });
    // Solo si no pide algo más específico ("mouse gamer" busca productos; "teclados" muestra la categoría).
    return (
      cats.find(
        (c) =>
          namesProduct(text, c.name) &&
          normalize(c.name).split(' ').every((w) => w.length < 3 || namesProduct(w, text)) &&
          !words.some((w) => namesProduct(w, w) && !namesProduct(w, c.name)),
      ) ?? null
    );
  }

  // ───────────── Opciones de botones / listas ─────────────

  private async handleValue(ctx: BotContext, s: Session, settings: BotSettings, value: string): Promise<BotReplyOut[] | null> {
    if (value === 'catalog') return [await this.categories(s)];
    if (value === 'search') {
      s.state = 'IDLE';
      return [this.reply(s, this.formal(settings) ? 'Escriba el producto que busca (ej. "arroz", "camiseta negra").' : 'Escríbeme qué buscas (ej. "arroz", "camiseta negra") 🔎')];
    }
    if (value === 'cart') return [await this.showCart(s, settings)];
    if (value === 'checkout') return [await this.startCheckout(ctx, s, settings)];
    if (value === 'clear') {
      s.cart = [];
      return [this.reply(s, 'Vacié tu carrito 🧹.', this.menuOptions(s))];
    }
    if (value === 'status') return [await this.orderStatusReply(ctx, s)];
    if (value === 'repeat') return [await this.repeatOrder(ctx, s, settings)];
    if (value === 'hours') return [this.reply(s, await this.hoursText(), [{ value: 'menu', label: 'Volver al menú' }])];
    if (value === 'payments') return [this.reply(s, await this.paymentsText(), [{ value: 'menu', label: 'Volver al menú' }])];
    if (value === 'delivery') return [this.reply(s, await this.deliveryText(), [{ value: 'menu', label: 'Volver al menú' }])];
    if (value === 'back') return [await this.menu(ctx, s, settings)];
    if (value.startsWith('cat:')) {
      s.categoryId = value.slice(4);
      s.page = 1;
      return [await this.products(s)];
    }
    if (value.startsWith('page:')) {
      s.page = Number(value.slice(5)) || 1;
      return [await this.products(s)];
    }
    if (value.startsWith('prod:')) {
      const item = await this.extractor.resolve({ qty: null, words: '' }, value.slice(5));
      if (!item) return [this.reply(s, 'Ese producto ya no está disponible.', this.menuOptions(s))];
      return [await this.startItem(ctx, s, settings, item)];
    }
    return null;
  }

  // ───────────── Intención en texto libre ─────────────

  private async handleIntent(ctx: BotContext, s: Session, settings: BotSettings, intent: Intent, text: string): Promise<BotReplyOut[]> {
    switch (intent) {
      case 'GREETING': {
        s.misses = 0;
        // "¿Qué tal?", "¿cómo estás?": se responde como persona, sin repetir el saludo completo.
        if (/\b(que tal|como esta|como vas|como va|te va|todo bien|que cuenta|que hubo|bien y)\b/.test(normalize(text))) {
          return [this.reply(s, this.formal(settings) ? 'Muy bien, gracias por preguntar. ¿En qué le puedo ayudar hoy?' : '¡Muy bien, gracias por preguntar! 😊 ¿En qué te ayudo hoy?', this.menuOptions(s))];
        }
        return [await this.menu(ctx, s, settings, true)];
      }
      case 'MENU':
        return [await this.menu(ctx, s, settings)];
      case 'THANKS':
        return [this.reply(s, this.formal(settings) ? 'Con gusto. ¡Que tenga un excelente día!' : '¡Con gusto! 🙌 Aquí estoy si necesitas algo más.')];
      case 'CATALOG':
        return [await this.categories(s)];
      case 'CART':
        return [await this.showCart(s, settings)];
      case 'CHECKOUT':
        return [await this.startCheckout(ctx, s, settings)];
      case 'CANCEL':
        s.cart = [];
        s.state = 'IDLE';
        return [this.reply(s, 'Listo, cancelé y vacié tu carrito.', this.menuOptions(s))];
      case 'ORDER_STATUS':
        return [await this.orderStatusReply(ctx, s)];
      case 'REPEAT_ORDER':
        return [await this.repeatOrder(ctx, s, settings)];
      case 'HOURS':
        return [this.reply(s, await this.hoursText())];
      case 'LOCATION':
        return [this.reply(s, await this.locationText())];
      case 'DELIVERY':
        return [this.reply(s, await this.deliveryText())];
      case 'PAYMENT':
        return [this.reply(s, await this.paymentsText())];
      case 'ORDER':
      case 'PRICE':
      case 'AVAILABILITY':
      case 'UNKNOWN':
      case 'YES':
      case 'NO': {
        const faq = intent === 'UNKNOWN' || intent === 'AVAILABILITY' ? await this.faq(text) : null;
        if (faq) return [this.reply(s, faq)];
        // "teclados", "mouse": si nombra una categoría, se muestra su lista de productos.
        const cat = intent === 'PRICE' ? null : await this.categoryNamed(text);
        if (cat) {
          s.misses = 0;
          s.categoryId = cat.id;
          s.page = 1;
          return [await this.products(s)];
        }
        const found = await this.extractor.extract(text);
        // Solo se toma como pedido lo que el cliente nombró; un parecido débil se ofrece como sugerencia.
        const items = found.filter((i) => i.confident);
        if (items.length) {
          s.misses = 0;
          if (intent === 'PRICE' || (intent === 'AVAILABILITY' && !items.some((i) => i.quantity))) return [await this.priceAnswer(s, items)];
          // Búsqueda general sin cantidad ("audífonos inalámbricos") con varios resultados: se muestra la lista.
          const one = items[0]!;
          if (items.length === 1 && !one.quantity && !one.variantId && one.alternatives.length) {
            const opts = [{ value: `prod:${one.productId}`, label: one.productName }, ...one.alternatives.slice(0, 9).map((a) => ({ value: `prod:${a.id}`, label: a.name }))];
            s.state = 'BROWSE_PRODUCTS';
            return [this.reply(s, '🔎 Encontré estos productos. Elige uno:', opts)];
          }
          return this.startItems(ctx, s, settings, items);
        }
        // "La quiero comprar", "me la llevo", "agrégala": se refiere al último producto que vio (foto, lista).
        if (s.lastProductId && (intent === 'ORDER' || intent === 'YES') && /\b(la|lo|las|los|esa|ese|esta|este|eso|esto)\b|\bcomprar(la|lo)?\b|agrega(la|lo)\b|llevo\b/.test(normalize(text))) {
          const item = await this.extractor.resolve({ qty: null, words: text }, s.lastProductId);
          if (item) {
            s.misses = 0;
            return [await this.startItem(ctx, s, settings, { ...item, quantity: item.quantity ?? null })];
          }
        }
        if (found.length && (intent === 'ORDER' || intent === 'PRICE' || intent === 'AVAILABILITY')) {
          const guess = found[0]!;
          return [
            this.reply(s, `No estoy seguro de qué producto buscas 🤔. ¿Te refieres a ${guess.productName}?`, [
              { value: `prod:${guess.productId}`, label: 'Sí, ese' },
              { value: 'catalog', label: 'Ver catálogo' },
              { value: 'human', label: 'Hablar con un asesor' },
            ]),
          ];
        }
        return this.notUnderstood(ctx, s, settings, text);
      }
      default:
        return this.notUnderstood(ctx, s, settings, text);
    }
  }

  private async notUnderstood(ctx: BotContext, s: Session, settings: BotSettings, text: string): Promise<BotReplyOut[]> {
    // Primero reglas y caché; la IA avanzada solo entra cuando el básico no resolvió (Distribuidor).
    if (this.ai && (await this.plans.hasFeature('ai')) && settings.aiEnabled !== false) {
      const r = await this.ai.tryHandle(ctx, s, this.tools()).catch((e) => {
        this.logger.warn(`IA no disponible: ${(e as Error).message}`);
        return null;
      });
      if (r?.length) {
        s.misses = 0;
        return r;
      }
    }
    s.misses += 1;
    if (s.misses >= 3) {
      s.misses = 0;
      return [{ text: 'Creo que no te estoy entendiendo bien 🙈. Te paso con un asesor para ayudarte mejor.', handoff: true }];
    }
    return [
      this.reply(s, ['ORDER', 'PRICE', 'AVAILABILITY'].includes(detectIntent(text)) ? `No encontré "${text.slice(0, 40)}" en el catálogo 🤔. Puedes escribirlo de otra forma o elegir una opción:` : 'No te entendí bien 🤔. Escríbeme el producto que buscas (ej. "audífonos") o elige una opción:', [
        { value: 'catalog', label: 'Ver catálogo' },
        { value: 'search', label: 'Buscar producto' },
        { value: 'human', label: 'Hablar con un asesor' },
      ]),
    ];
  }

  // ───────────── Catálogo ─────────────

  private async categories(s: Session): Promise<BotReplyOut> {
    const cats = await this.prisma.db.category.findMany({
      where: { deletedAt: null, products: { some: { deletedAt: null, status: { not: 'HIDDEN' }, channels: { has: 'BOT' } } } },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true },
      take: 20,
    });
    s.state = 'BROWSE_CATEGORIES';
    if (!cats.length) {
      s.categoryId = undefined;
      s.page = 1;
      return this.products(s);
    }
    return this.reply(s, '📂 Elige una categoría:', cats.map((c) => ({ value: `cat:${c.id}`, label: c.name })));
  }

  private async products(s: Session): Promise<BotReplyOut> {
    const page = s.page ?? 1;
    const where = { deletedAt: null, status: { notIn: ['HIDDEN'] }, channels: { has: 'BOT' }, ...(s.categoryId ? { categoryId: s.categoryId } : {}) };
    const [rows, total] = await Promise.all([
      this.prisma.db.product.findMany({
        where,
        orderBy: [{ featured: 'desc' }, { name: 'asc' }],
        skip: (page - 1) * PAGE,
        take: PAGE,
        select: { id: true, name: true, variants: { where: { deletedAt: null, active: true }, select: { price: true, salePrice: true, saleStartsAt: true, saleEndsAt: true, id: true } } },
      }),
      this.prisma.db.product.count({ where }),
    ]);
    s.state = 'BROWSE_PRODUCTS';
    const opts: Option[] = rows
      .filter((r) => r.variants.length)
      .map((r) => {
        const price = Math.min(...r.variants.map((v) => (saleActive(v) ? v.salePrice! : v.price)));
        return { value: `prod:${r.id}`, label: r.name, description: `${r.variants.length > 1 ? 'Desde ' : ''}${formatCOP(price)}` };
      });
    if (page * PAGE < total) opts.push({ value: `page:${page + 1}`, label: 'Ver más', description: `Página ${page + 1} de ${Math.ceil(total / PAGE)}` });
    if (!opts.length) return this.reply(s, 'No hay productos disponibles en esta categoría por ahora.', [{ value: 'catalog', label: 'Ver categorías' }]);
    return this.reply(s, '🛍️ Elige un producto:', opts);
  }

  private async priceAnswer(s: Session, items: ExtractedItem[]): Promise<BotReplyOut> {
    const lines: string[] = [];
    for (const it of items.slice(0, 3)) {
      const p = await this.prisma.db.product.findFirst({
        where: { id: it.productId },
        select: { name: true, variants: { where: { deletedAt: null, active: true }, select: { id: true, title: true, price: true, salePrice: true, saleStartsAt: true, saleEndsAt: true } }, saleUnits: { where: { deletedAt: null, factor: { gt: 1 } }, select: { name: true, price: true, factor: true } } },
      });
      if (!p) continue;
      const vs = it.variantId ? p.variants.filter((v) => v.id === it.variantId) : p.variants;
      const prices = [...new Set(vs.map((v) => (saleActive(v) ? v.salePrice! : v.price)))];
      const can = await this.availability.canSell({ variantId: vs[0].id, channel: 'BOT' });
      const avail = can.sellable ? (can.status === 'LAST_UNITS' ? '¡últimas unidades!' : 'disponible ✅') : 'agotado por ahora';
      lines.push(`• ${p.name}${it.variantTitle ? ` (${it.variantTitle})` : ''}: ${prices.length > 1 ? `desde ${formatCOP(Math.min(...prices))}` : formatCOP(prices[0])} — ${avail}`);
      for (const u of p.saleUnits) lines.push(`   ${u.name}: ${formatCOP(u.price ?? prices[0] * u.factor)}`);
    }
    const first = items[0];
    return this.reply(s, `${lines.join('\n')}\n\n¿Lo agrego a tu pedido?`, [
      { value: `prod:${first.productId}`, label: 'Sí, agregar' },
      { value: 'catalog', label: 'Ver catálogo' },
      { value: 'menu', label: 'Menú' },
    ]);
  }

  // ───────────── Ítems y carrito ─────────────

  private async startItems(ctx: BotContext, s: Session, settings: BotSettings, items: ExtractedItem[]): Promise<BotReplyOut[]> {
    const complete = items.filter((i) => i.variantId && i.quantity);
    const incomplete = items.filter((i) => !(i.variantId && i.quantity));
    const added: string[] = [];
    for (const it of complete) {
      const r = await this.addLine(s, it.variantId!, it.quantity!, it.saleUnit?.id);
      added.push(r);
    }
    const out: BotReplyOut[] = [];
    if (incomplete.length) {
      // Se resuelve uno a la vez preguntando con botones (talla, color, cantidad).
      const r = await this.startItem(ctx, s, settings, incomplete[0], added);
      out.push(r);
      return out;
    }
    out.push(await this.cartSummary(s, settings, added));
    return out;
  }

  private async startItem(ctx: BotContext, s: Session, settings: BotSettings, it: ExtractedItem, added: string[] = []): Promise<BotReplyOut> {
    s.pending = { productId: it.productId, productName: it.productName, chosen: { ...it.chosen }, variantId: it.variantId ?? undefined, saleUnitId: it.saleUnit?.id, quantity: it.quantity ?? undefined };
    const r = await this.continuePending(ctx, s, settings);
    if (added.length) r.text = `${added.map((a) => `✅ ${a}`).join('\n')}\n\n${r.text}`;
    return r;
  }

  /** Completa la variante (pregunta atributos con botones), la unidad y la cantidad. */
  private async continuePending(ctx: BotContext, s: Session, settings: BotSettings): Promise<BotReplyOut> {
    const r = await this.continuePendingInner(ctx, s, settings);
    // La primera vez que se elige un producto, se envía su foto junto con la pregunta.
    const p = s.pending;
    if (p && !p.photoSent && (s.state === 'PICK_VARIANT' || s.state === 'ASK_QTY')) {
      p.photoSent = true;
      const key = await this.productImageKey(p.productId);
      if (key) r.imageKey = key;
    }
    return r;
  }

  private async continuePendingInner(ctx: BotContext, s: Session, settings: BotSettings): Promise<BotReplyOut> {
    const p = s.pending!;
    s.lastProductId = p.productId;
    const item = await this.extractor.resolve({ qty: p.quantity ?? null, words: Object.values(p.chosen).join(' ') }, p.productId);
    if (!item) {
      s.pending = undefined;
      return this.reply(s, 'Ese producto ya no está disponible.', this.menuOptions(s));
    }
    Object.assign(p.chosen, item.chosen);
    if (!p.variantId) p.variantId = item.variantId ?? undefined;
    if (!p.variantId && item.missing.length) {
      const m = item.missing[0];
      s.state = 'PICK_VARIANT';
      return this.reply(
        s,
        `${p.productName}${Object.keys(p.chosen).length ? ` (${Object.values(p.chosen).join(' / ')})` : ''}\n¿Cuál ${m.name.toLowerCase()}?`,
        m.values.slice(0, 10).map((v) => ({ value: `attr:${m.name}=${v}`, label: v })),
      );
    }
    if (!p.variantId) {
      s.pending = undefined;
      return this.reply(s, `No encontré esa combinación de ${p.productName}. ¿Quieres ver las opciones disponibles?`, [{ value: `prod:${p.productId}`, label: 'Ver opciones' }, { value: 'menu', label: 'Menú' }]);
    }
    if (!p.quantity) {
      const stock = await this.availability.canSell({ variantId: p.variantId, quantity: 1, channel: 'BOT' });
      if (!stock.sellable) return this.soldOut(s, p.productName, stock.reason);
      s.state = 'ASK_QTY';
      const units = await this.prisma.db.saleUnit.findMany({ where: { productId: p.productId, deletedAt: null, factor: { gt: 1 } }, select: { id: true, name: true } });
      const opts: Option[] = [1, 2, 3].map((q) => ({ value: `qty:${q}`, label: String(q) }));
      if (units.length && !p.saleUnitId) for (const u of units.slice(0, 5)) opts.push({ value: `unit:${u.id}`, label: u.name });
      const v = await this.prisma.db.variant.findFirst({ where: { id: p.variantId }, select: { title: true } });
      return this.reply(s, `${p.productName}${v && v.title !== 'Única' ? ` · ${v.title}` : ''}\n¿Cuántas ${p.saleUnitId ? 'unidades de esa presentación' : 'unidades'} quieres? (escribe el número)`, opts);
    }
    const line = await this.addLine(s, p.variantId, p.quantity, p.saleUnitId);
    const name = p.productName;
    s.pending = undefined;
    if (line.includes('⚠️')) {
      const stock = await this.availability.canSell({ variantId: p.variantId, quantity: 1, channel: 'BOT' });
      if (!stock.sellable) return this.soldOut(s, name, stock.reason);
      return this.reply(s, `😕 No tenemos esa cantidad de ${name}. ${line.split('⚠️')[1]?.trim() ?? ''}\n¿Quieres pedir menos unidades?`, [{ value: `prod:${p.productId}`, label: 'Elegir otra cantidad' }, ...this.continueOptions(s)]);
    }
    return this.cartSummary(s, settings, [line]);
  }

  /** Producto agotado: lo dice claro y ofrece seguir comprando (nunca un carrito vacío para "finalizar"). */
  private soldOut(s: Session, name: string, reason?: string): BotReplyOut {
    s.pending = undefined;
    s.state = 'IDLE';
    const why = reason && !/agotad/i.test(reason) ? ` (${reason})` : '';
    return this.reply(s, `😕 ${name} está agotado por ahora${why}. Te muestro otras opciones 👇`, [
      ...(s.categoryId ? [{ value: `cat:${s.categoryId}`, label: 'Ver otros productos' }] : [{ value: 'catalog', label: 'Ver catálogo' }]),
      ...this.continueOptions(s),
    ]);
  }

  private continueOptions(s: Session): Option[] {
    const o: Option[] = [];
    if (s.cart.length) o.push({ value: 'cart', label: `Mi carrito (${s.cart.length})` });
    o.push({ value: 'human', label: 'Hablar con un asesor' });
    return o;
  }

  private async productImageKey(productId: string): Promise<string | null> {
    const img = await this.prisma.db.productImage.findFirst({ where: { productId }, orderBy: { sortOrder: 'asc' }, select: { key: true } });
    return img?.key ?? null;
  }

  /** Foto de un producto: el que nombra el cliente, el que está eligiendo o el último que vio. */
  private async photo(s: Session, text: string): Promise<BotReplyOut> {
    const words = normalize(text).replace(PHOTO_WORDS, ' ').replace(/\s+/g, ' ').trim();
    let productId: string | undefined;
    if (words.length >= 3) {
      const found = await this.search.search(words, 1, { channel: 'BOT' }).catch(() => []);
      productId = found[0]?.id;
    }
    productId ??= s.pending?.productId ?? s.lastProductId;
    const keep = s.options;
    if (!productId) return this.reply(s, '¿De qué producto quieres ver la foto? Escríbeme el nombre 📷', keep);
    const [prod, key] = await Promise.all([this.prisma.db.product.findFirst({ where: { id: productId, deletedAt: null }, select: { name: true } }), this.productImageKey(productId)]);
    if (!prod) return this.reply(s, 'No encontré ese producto. ¿Me escribes el nombre?', keep);
    s.lastProductId = productId;
    const follow = s.state === 'ASK_QTY' ? '\n¿Cuántas unidades quieres? (escribe el número)' : keep.length ? '\nElige una opción 👇' : '';
    if (!key) return this.reply(s, `🙈 ${prod.name} todavía no tiene foto. Si quieres, un asesor te la envía.${follow}`, keep.length ? keep : [{ value: 'human', label: 'Hablar con un asesor' }]);
    return { ...this.reply(s, `📷 ${prod.name}${follow}`, keep), imageKey: key };
  }

  private async addLine(s: Session, variantId: string, quantity: number, saleUnitId?: string): Promise<string> {
    const [v, su] = await Promise.all([
      this.prisma.db.variant.findFirst({ where: { id: variantId }, select: { title: true, product: { select: { name: true } } } }),
      saleUnitId ? this.prisma.db.saleUnit.findFirst({ where: { id: saleUnitId }, select: { name: true, factor: true } }) : null,
    ]);
    const factor = su?.factor ?? 1;
    const can = await this.availability.canSell({ variantId, quantity: quantity * factor, channel: 'BOT' });
    const label = `${quantity} × ${v?.product.name ?? 'Producto'}${v && v.title !== 'Única' ? ` · ${v.title}` : ''}${su ? ` (${su.name})` : ''}`;
    if (!can.sellable) return `${label} — ⚠️ ${can.reason ?? 'no disponible'}`;
    const existing = s.cart.find((l) => l.variantId === variantId && l.saleUnitId === saleUnitId);
    if (existing) {
      existing.quantity += quantity;
      existing.label = `${existing.quantity} × ${label.split(' × ')[1]}`;
    } else s.cart.push({ variantId, saleUnitId, quantity, label });
    return label;
  }

  private async cartSummary(s: Session, settings: BotSettings, added: string[]): Promise<BotReplyOut> {
    s.state = 'CART';
    const quote = s.cart.length ? await this.orders.quote(s.cart.map((c) => ({ variantId: c.variantId, saleUnitId: c.saleUnitId, quantity: c.quantity })), undefined, 'BOT') : null;
    const lines = added.map((a) => (a.includes('⚠️') ? a : `✅ Agregado: ${a}`));
    if (quote) lines.push('', `🛒 Tu carrito: ${s.cart.length} producto(s) — Subtotal ${formatCOP(quote.subtotal)}`);
    return this.reply(s, lines.join('\n'), [
      { value: 'checkout', label: 'Finalizar pedido' },
      { value: 'catalog', label: 'Seguir comprando' },
      { value: 'cart', label: 'Ver carrito' },
    ]);
  }

  private async showCart(s: Session, settings: BotSettings): Promise<BotReplyOut> {
    if (!s.cart.length) {
      s.state = 'IDLE';
      return this.reply(s, 'Tu carrito está vacío 🛒. ¿Qué quieres pedir?', [{ value: 'catalog', label: 'Ver catálogo' }, { value: 'search', label: 'Buscar producto' }]);
    }
    const q = await this.orders.quote(s.cart.map((c) => ({ variantId: c.variantId, saleUnitId: c.saleUnitId, quantity: c.quantity })), undefined, 'BOT');
    s.state = 'CART';
    const lines = q.lines.map((l) => `• ${l.quantity} × ${l.productName}${l.variantTitle !== 'Única' ? ` · ${l.variantTitle}` : ''}${l.factor > 1 ? ` (${l.saleUnitName})` : ''} — ${formatCOP(l.total)}${l.available ? '' : ' ⚠️'}`);
    return this.reply(s, `🛒 Tu carrito:\n${lines.join('\n')}\n\nSubtotal: ${formatCOP(q.subtotal)}`, [
      { value: 'checkout', label: 'Finalizar pedido' },
      { value: 'catalog', label: 'Seguir comprando' },
      { value: 'clear', label: 'Vaciar carrito' },
    ]);
  }

  // ───────────── Checkout ─────────────

  private async startCheckout(ctx: BotContext, s: Session, settings: BotSettings): Promise<BotReplyOut> {
    if (!s.cart.length) return this.showCart(s, settings);
    s.delivery = undefined;
    s.paymentMethod = undefined;
    if (ctx.contactPhone) s.customer = { phone: ctx.contactPhone, name: s.customer?.name ?? ctx.contactName ?? undefined };
    return this.nextCheckoutStep(ctx, s, settings);
  }

  private async paymentMethods() {
    const m = await this.prisma.db.merchant.findFirstOrThrow({ select: { paymentMethods: true } });
    return (m.paymentMethods as Array<{ code: string; enabled: boolean; accountName?: string; accountKey?: string; instructions?: string }>).filter((p) => p.enabled && p.code !== 'ONLINE');
  }

  private async nextCheckoutStep(ctx: BotContext, s: Session, settings: BotSettings): Promise<BotReplyOut> {
    if (!s.customer?.name || s.customer.name === 'Visitante web') {
      s.state = 'ASK_NAME';
      return this.reply(s, '¿A nombre de quién va el pedido?');
    }
    if (!s.customer.phone) {
      s.state = 'ASK_PHONE';
      return this.reply(s, '¿Cuál es tu número de celular? (para avisarte del pedido)');
    }
    const store = await this.availability.storeContext();
    if (!s.delivery) {
      s.state = 'ASK_DELIVERY';
      if (!store.zones.length) {
        s.delivery = { type: 'PICKUP' };
        return this.nextCheckoutStep(ctx, s, settings);
      }
      return this.reply(s, '¿Cómo quieres recibir tu pedido?', [
        { value: 'del:DELIVERY', label: '🛵 Domicilio' },
        { value: 'del:PICKUP', label: '🏪 Recoger en tienda' },
      ]);
    }
    if (s.delivery.type === 'DELIVERY' && !s.delivery.zoneId) {
      s.state = 'ASK_NEIGHBORHOOD';
      return this.reply(
        s,
        '¿En qué barrio estás? Escríbelo o elige tu zona:',
        store.zones.slice(0, 9).map((z) => ({ value: `zone:${z.id}`, label: z.name, description: `Envío ${formatCOP(z.cost)} · ${z.etaMinutes < 1440 ? `${z.etaMinutes} min` : 'al día siguiente'}` })),
      );
    }
    if (s.delivery.type === 'DELIVERY' && !s.delivery.address) {
      s.state = 'ASK_ADDRESS';
      return this.reply(s, '📍 Escribe la dirección de entrega (con apto, torre o referencias):');
    }
    if (!s.paymentMethod) {
      const methods = await this.paymentMethods();
      s.state = 'ASK_PAYMENT';
      if (methods.length === 1) {
        s.paymentMethod = methods[0].code;
        return this.nextCheckoutStep(ctx, s, settings);
      }
      return this.reply(s, '¿Cómo vas a pagar?', methods.map((m) => ({ value: `pay:${m.code}`, label: PAYMENT_METHOD_LABELS[m.code as PaymentMethodCode] ?? m.code })));
    }
    // Resumen con precios recalculados en el backend + aviso de tratamiento de datos.
    const q = await this.orders.quote(s.cart.map((c) => ({ variantId: c.variantId, saleUnitId: c.saleUnitId, quantity: c.quantity })), { type: s.delivery.type, zoneId: s.delivery.zoneId, neighborhood: s.delivery.neighborhood, address: s.delivery.address }, 'BOT');
    if (q.issues.length) {
      s.state = 'CART';
      return this.reply(s, `⚠️ ${q.issues.join('\n⚠️ ')}`, [{ value: 'cart', label: 'Ver carrito' }, { value: 'human', label: 'Hablar con un asesor' }]);
    }
    s.state = 'CONFIRM';
    const merchant = await this.prisma.db.merchant.findFirstOrThrow({ select: { slug: true } });
    const lines = q.lines.map((l) => `• ${l.quantity} × ${l.productName}${l.variantTitle !== 'Única' ? ` · ${l.variantTitle}` : ''} — ${formatCOP(l.total)}`);
    const text = [
      '📝 Resumen de tu pedido:',
      ...lines,
      `Envío: ${formatCOP(q.deliveryCost)}`,
      `*Total: ${formatCOP(q.total)}*`,
      s.delivery.type === 'DELIVERY' ? `Entrega: ${s.delivery.address}, ${s.delivery.neighborhood}` : 'Entrega: recoges en tienda',
      `Pago: ${PAYMENT_METHOD_LABELS[s.paymentMethod as PaymentMethodCode] ?? s.paymentMethod}`,
      q.scheduled ? '🕒 Estamos cerrados: tu pedido quedará programado para la apertura.' : '',
      '',
      `Al confirmar autorizas el tratamiento de tus datos personales para gestionar tu pedido (Ley 1581 de 2012). Política: ${env().STOREFRONT_URL}/t/${merchant.slug}#datos`,
    ].filter((l) => l !== '');
    return this.reply(s, text.join('\n'), [
      { value: 'confirm', label: '✅ Confirmar pedido' },
      { value: 'edit', label: 'Modificar carrito' },
      { value: 'cancel', label: 'Cancelar' },
    ]);
  }

  /** Crear pedido: reserva stock con el motor de inventario y SIEMPRE tras confirmación del cliente. */
  private async placeOrder(ctx: BotContext, s: Session, settings: BotSettings): Promise<BotReplyOut[]> {
    const cartHash = createHash('sha1').update(JSON.stringify(s.cart)).digest('hex').slice(0, 12);
    try {
      const { order } = await this.orders.create({
        items: s.cart.map((c) => ({ variantId: c.variantId, saleUnitId: c.saleUnitId, quantity: c.quantity })),
        customer: { name: s.customer!.name!, phone: s.customer!.phone! },
        delivery: { type: s.delivery!.type, zoneId: s.delivery!.zoneId, neighborhood: s.delivery!.neighborhood, address: s.delivery!.address },
        channel: ctx.channelType === 'WEBCHAT' ? 'CHAT' : 'WHATSAPP',
        paymentMethod: s.paymentMethod,
        conversationId: ctx.conversationId,
        idempotencyKey: `bot:${ctx.conversationId}:${cartHash}`,
        consents: { dataPolicy: true, source: ctx.channelType === 'WEBCHAT' ? 'WEBCHAT' : 'WHATSAPP' },
        availabilityChannel: 'BOT',
        maxPendingPerPhone: 5,
      });
      await this.prisma.db.conversation.updateMany({ where: { id: ctx.conversationId }, data: { customerId: order.customerId } });
      s.cart = [];
      s.lastOrderId = order.id;
      s.state = 'AFTER_ORDER';
      const methods = await this.paymentMethods();
      const m = methods.find((x) => x.code === s.paymentMethod);
      const confirmation = renderTemplate(settings.orderConfirmation ?? '✅ ¡Pedido #{pedido} recibido! Total: {total}.', {
        pedido: order.number,
        total: formatCOP(order.total),
        nombre: s.customer?.name?.split(' ')[0] ?? '',
      });
      const pay =
        m && ['BRE_B', 'NEQUI', 'DAVIPLATA', 'TRANSFER'].includes(m.code)
          ? `\n\n💳 Paga ${formatCOP(order.total)} por ${PAYMENT_METHOD_LABELS[m.code as PaymentMethodCode]}${m.accountKey ? ` a: *${m.accountKey}*` : ''}${m.accountName ? ` (${m.accountName})` : ''}.\n📸 Envíanos la foto del comprobante por aquí y un asesor lo confirma.`
          : '\n\nPagas al recibir. ¡Gracias!';
      return [
        this.reply(s, `${confirmation}${pay}\n\n¿Quieres recibir ofertas y novedades por WhatsApp? (puedes darte de baja escribiendo SALIR)`, [
          { value: 'mkt:yes', label: 'Sí, quiero ofertas' },
          { value: 'mkt:no', label: 'No, gracias' },
        ]),
      ];
    } catch (e) {
      const err = e as { response?: { message?: string | string[]; code?: string } };
      const msg = err.response?.message;
      s.state = 'CART';
      return [this.reply(s, `No pude crear el pedido 😕\n${Array.isArray(msg) ? msg.join('\n') : msg ?? 'Intenta de nuevo.'}`, [{ value: 'cart', label: 'Ver carrito' }, { value: 'human', label: 'Hablar con un asesor' }])];
    }
  }

  private async marketingConsent(ctx: BotContext, granted: boolean) {
    const conv = await this.prisma.db.conversation.findFirst({ where: { id: ctx.conversationId }, select: { customerId: true } });
    if (!conv?.customerId) return;
    await this.prisma.db.consent.create({
      data: {
        customerId: conv.customerId,
        type: 'MARKETING',
        granted,
        source: ctx.channelType === 'WEBCHAT' ? 'WEBCHAT' : 'WHATSAPP',
        text: 'Acepto recibir ofertas y novedades del comercio por WhatsApp. Puedo darme de baja escribiendo SALIR.',
      } as never,
    });
  }

  /** Comprobante: queda adjunto al pedido y un agente lo confirma (sin lectura automática en este plan). */
  private async receiveProof(ctx: BotContext, s: Session): Promise<BotReplyOut> {
    const orderId = s.lastOrderId;
    if (!orderId) return this.reply(s, 'Recibimos tu archivo. Un asesor lo revisará.', [], { handoff: false });
    const o = await this.prisma.db.order.findFirst({ where: { id: orderId }, select: { total: true, paidTotal: true, paymentMethod: true } });
    if (!o) return this.reply(s, 'Recibimos tu archivo.');
    const p = await this.prisma.db.payment.create({
      data: { orderId, method: o.paymentMethod ?? 'TRANSFER', amount: Math.max(o.total - o.paidTotal, 1), status: 'PENDING', proofKey: ctx.mediaKey ?? null, reference: 'Comprobante enviado por el chat' } as never,
    });
    s.state = 'IDLE';
    return this.reply(s, `📩 ¡Recibimos tu comprobante! Un asesor lo confirma en breve y te avisamos. (Ref. ${p.id.slice(0, 8)})`);
  }

  // ───────────── Respuestas automáticas desde la configuración ─────────────

  private async offHours(settings: BotSettings) {
    const store = await this.availability.storeContext();
    if (settings.botHours) {
      const now = new Date(Date.now() - 5 * 3600_000);
      const m = now.getUTCHours() * 60 + now.getUTCMinutes();
      if (m < settings.botHours.from || m >= settings.botHours.to) return true;
    }
    return !this.availability.storeOpen(store);
  }

  private async hoursText() {
    const store = await this.availability.storeContext();
    const days = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
    const fmt = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    const lines = store.locations
      .filter((l) => l.sellsToPublic)
      .map((l) => {
        const byDay = [1, 2, 3, 4, 5, 6, 0]
          .map((d) => {
            const sch = l.schedules.filter((x) => x.weekday === d);
            return `${days[d]} ${sch.length ? sch.map((x) => `${fmt(x.opensAt)}-${fmt(x.closesAt)}`).join(', ') : 'cerrado'}`;
          })
          .join('\n');
        return `🏪 *${l.name}*\n${byDay}${l.openOnHolidays ? '\nFestivos: abierto' : '\nFestivos: cerrado'}`;
      });
    const open = this.availability.storeOpen(store);
    const next = colombianHolidays(new Date().getFullYear()).find((h) => h.date >= new Date().toISOString().slice(0, 10));
    return `🕒 Horarios ${open ? '(ahora estamos ABIERTOS ✅)' : '(ahora estamos cerrados)'}\n\n${lines.join('\n\n')}${next ? `\n\nPróximo festivo: ${next.name} (${next.date.split('-').reverse().join('/')})` : ''}\n\n${await this.locationText()}`;
  }

  private async locationText() {
    const locs = await this.prisma.db.location.findMany({ where: { deletedAt: null, active: true, sellsToPublic: true }, select: { name: true, address: true, neighborhood: true, city: true } });
    if (!locs.length) return 'Por ahora atendemos solo a domicilio.';
    return `📍 Dónde estamos:\n${locs.map((l) => `• ${l.name}: ${[l.address, l.neighborhood, l.city].filter(Boolean).join(', ')}`).join('\n')}`;
  }

  private async deliveryText() {
    const store = await this.availability.storeContext();
    if (!store.zones.length) return '🏪 Por ahora solo entregas para recoger en tienda.';
    return `🛵 Hacemos domicilios a estas zonas:\n${store.zones
      .map((z) => `• ${z.name}: ${z.cost ? formatCOP(z.cost) : 'gratis'}${z.minOrder ? ` (pedido mínimo ${formatCOP(z.minOrder)})` : ''} · ${z.etaMinutes < 1440 ? `${z.etaMinutes} min aprox.` : 'entrega al día siguiente'}${z.neighborhoods.length ? `\n  Barrios: ${z.neighborhoods.slice(0, 8).join(', ')}` : ''}`)
      .join('\n')}\n\nFuera de estas zonas puedes recoger en tienda.`;
  }

  private async paymentsText() {
    const methods = await this.paymentMethods();
    if (!methods.length) return 'Pregúntanos por los medios de pago disponibles.';
    return `💳 Medios de pago:\n${methods.map((m) => `• ${PAYMENT_METHOD_LABELS[m.code as PaymentMethodCode] ?? m.code}${m.accountKey ? `: ${m.accountKey}` : ''}${m.accountName ? ` (${m.accountName})` : ''}`).join('\n')}`;
  }

  /** Preguntas frecuentes por similitud de trigramas (pregunta + variantes). */
  async faq(text: string): Promise<string | null> {
    const t = normalize(text);
    if (t.length < 4) return null;
    const rows = await this.prisma.tx((tx) =>
      tx.$queryRaw<Array<{ answer: string; score: number }>>`
        SELECT f.answer, GREATEST(
          word_similarity(f_unaccent(lower(f.question)), ${t}),
          similarity(f_unaccent(lower(f.question)), ${t}),
          COALESCE((SELECT MAX(GREATEST(similarity(f_unaccent(lower(v)), ${t}), word_similarity(f_unaccent(lower(v)), ${t}))) FROM unnest(f.variants) v), 0)
        )::float AS score
        FROM "BotFaq" f WHERE f.active = true ORDER BY score DESC LIMIT 1`,
    );
    return rows[0] && rows[0].score >= 0.5 ? rows[0].answer : null;
  }

  private async customerFor(ctx: BotContext) {
    const conv = await this.prisma.db.conversation.findFirst({ where: { id: ctx.conversationId }, select: { customerId: true, contactPhone: true } });
    if (conv?.customerId) return conv.customerId;
    const phone = normalizeColombianPhone(ctx.contactPhone ?? conv?.contactPhone ?? '');
    if (!phone) return null;
    return (await this.prisma.db.customer.findFirst({ where: { phone, deletedAt: null }, select: { id: true } }))?.id ?? null;
  }

  private async orderStatusText(ctx: BotContext) {
    const customerId = await this.customerFor(ctx);
    if (!customerId) return 'No encontré pedidos asociados a este número. Si hiciste el pedido con otro celular, escríbenos el número del pedido.';
    const orders = await this.prisma.db.order.findMany({ where: { customerId }, orderBy: { createdAt: 'desc' }, take: 3, select: { number: true, status: true, total: true, createdAt: true } });
    if (!orders.length) return 'Aún no tienes pedidos con nosotros.';
    const { ORDER_STATUS_LABELS } = await import('@vendeya/shared');
    return `📦 Tus últimos pedidos:\n${orders.map((o) => `• #${o.number} — ${ORDER_STATUS_LABELS[o.status as keyof typeof ORDER_STATUS_LABELS] ?? o.status} — ${formatCOP(o.total)}`).join('\n')}`;
  }

  private async orderStatusReply(ctx: BotContext, s: Session) {
    return this.reply(s, await this.orderStatusText(ctx), [{ value: 'menu', label: 'Menú' }, { value: 'human', label: 'Hablar con un asesor' }]);
  }

  private async repeatOrder(ctx: BotContext, s: Session, settings: BotSettings): Promise<BotReplyOut> {
    const customerId = await this.customerFor(ctx);
    const last = customerId
      ? await this.prisma.db.order.findFirst({ where: { customerId, status: { notIn: ['CANCELLED', 'DRAFT'] } }, orderBy: { createdAt: 'desc' }, include: { items: true } })
      : null;
    if (!last) return this.reply(s, 'No encontré un pedido anterior para repetir. ¿Qué quieres pedir hoy?', [{ value: 'catalog', label: 'Ver catálogo' }]);
    const added: string[] = [];
    for (const i of last.items) added.push(await this.addLine(s, i.variantId, i.quantity, i.saleUnitId ?? undefined));
    return this.cartSummary(s, settings, added);
  }

  // ───────────── Herramientas para la IA (mínimo privilegio) ─────────────

  tools(): AssistantTools {
    return {
      searchProducts: async (q) => {
        const found = await this.search.search(q.slice(0, 80), 5, { channel: 'BOT' });
        const out = [];
        for (const f of found) {
          const v = await this.prisma.db.variant.findFirst({ where: { productId: f.id, deletedAt: null, active: true }, select: { id: true, price: true, salePrice: true, saleStartsAt: true, saleEndsAt: true } });
          if (!v) continue;
          const can = await this.availability.canSell({ variantId: v.id, channel: 'BOT' });
          out.push({ id: f.id, name: f.name, price: saleActive(v) ? v.salePrice! : v.price, available: can.sellable });
        }
        return out;
      },
      availability: (variantId, qty) => this.availability.canSell({ variantId, quantity: qty, channel: 'BOT' }),
      quoteDelivery: async (neighborhood) => {
        const store = await this.availability.storeContext();
        const z = this.availability.findZone(store, { neighborhood });
        return z ? { covered: true, cost: z.cost, minOrder: z.minOrder, etaMinutes: z.etaMinutes } : { covered: false };
      },
      addToCart: (session, variantId, quantity, saleUnitId) => this.addLine(session, variantId, quantity, saleUnitId),
      viewCart: async (session) => (await this.showCart(session, {})).text,
      orderStatus: (ctx) => this.orderStatusText(ctx),
    };
  }

  // ───────────── Simulador (probar el bot sin teléfono) ─────────────

  async simulate(userId: string, text: string, opts: { phone?: string; name?: string; reset?: boolean; channel?: 'WHATSAPP' | 'WEBCHAT' }) {
    const merchantId = requireMerchantId();
    const key = `sim-conv:${merchantId}:${userId}`;
    let convId = await this.redis.client.get(key);
    if (opts.reset && convId) {
      await this.redis.del(this.key(convId));
      convId = null;
    }
    if (!convId || !(await this.prisma.db.conversation.findFirst({ where: { id: convId } }))) {
      const channel = await this.prisma.db.channel.findFirstOrThrow({ where: { type: 'WEBCHAT', deletedAt: null } });
      const conv = await this.prisma.db.conversation.create({
        data: { channelId: channel.id, contactName: opts.name ?? 'Simulador', contactPhone: opts.channel === 'WEBCHAT' ? null : normalizeColombianPhone(opts.phone ?? '3000000001'), tags: ['simulador'], status: 'RESOLVED' } as never,
      });
      convId = conv.id;
      await this.redis.client.set(key, convId, 'EX', 7 * 86_400);
    }
    const conv = await this.prisma.db.conversation.findFirstOrThrow({ where: { id: convId } });
    const replies = await runAsMerchant(merchantId, () =>
      this.handle({
        merchantId,
        conversationId: convId!,
        channelType: opts.channel === 'WEBCHAT' ? 'WEBCHAT' : 'WHATSAPP',
        provider: 'SIMULATOR',
        text,
        contactName: conv.contactName,
        contactPhone: conv.contactPhone,
      }),
    );
    const session = await this.loadSession(convId);
    return { conversationId: convId, replies, state: session.state, cart: session.cart };
  }
}
