import { ForbiddenException, Inject, Injectable, Optional } from '@nestjs/common';
import type { Conversation } from '@prisma/client';
import { PlansService } from '../plans/plans.service';
import { PrismaService } from '../prisma/prisma.service';
import { AI_BOT_FALLBACK, AssistantService } from './assistant.service';
import { detectIntent } from './nlu';
import { OrderExtractor } from './order-extractor';

export type DraftItem = { productId: string; variantId: string; saleUnitId: string | null; quantity: number; label: string };
export type OrderDraftFromChat = {
  mode: 'auto' | 'ai';
  /** De dónde salió: carrito del bot, mensajes del cliente o IA. */
  source: 'BOT_CART' | 'MESSAGES' | 'LAST_PRODUCT' | 'AI' | 'NONE';
  items: DraftItem[];
  customer: { customerId: string | null; name: string; phone: string };
  delivery: { type: 'DELIVERY' | 'PICKUP' | null; address: string | null; neighborhood: string | null };
  paymentMethod: string | null;
  notes: string | null;
  warnings: string[];
};

type AiOrder = { orderFromText(text: string): Promise<{ items: Array<{ productId: string; quantity: number; note?: string | null }> }> };

const PLACEHOLDER = /^\[(imagen|audio|nota de voz|video|sticker|documento[^\]]*)\]$/i;

/**
 * Arma un pedido a partir de la conversación del Chat Center para que el asesor lo revise y lo cree.
 *  - auto (todos los planes, $0): carrito del bot; si está vacío, productos que el cliente nombró en sus
 *    mensajes; si solo dijo "sí / lo quiero", el último producto que vio.
 *  - ai (plan Distribuidor, créditos): la IA lee la conversación completa y devuelve productos y cantidades.
 * Cliente y entrega salen del contacto y de lo que el bot ya le preguntó. Nunca crea el pedido solo.
 */
@Injectable()
export class ChatOrderDraftService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly assistant: AssistantService,
    private readonly extractor: OrderExtractor,
    private readonly plans: PlansService,
    @Optional() @Inject(AI_BOT_FALLBACK) private readonly ai?: unknown,
  ) {}

  async build(conv: Conversation, mode: 'auto' | 'ai'): Promise<OrderDraftFromChat> {
    const session = await this.assistant.loadSession(conv.id);
    const warnings: string[] = [];
    const msgs = await this.prisma.db.message.findMany({
      where: { conversationId: conv.id, direction: { in: ['IN', 'OUT'] }, senderType: { not: 'SYSTEM' } },
      orderBy: { createdAt: 'desc' },
      take: 40,
      select: { direction: true, senderType: true, content: true },
    });
    msgs.reverse();
    let items: DraftItem[] = [];
    let source: OrderDraftFromChat['source'] = 'NONE';

    if (mode === 'ai') {
      if (!(await this.plans.hasFeature('ai')) || !this.ai) throw new ForbiddenException({ message: 'Armar pedidos con IA está disponible en el plan Distribuidor', code: 'AI_NOT_ALLOWED' });
      const transcript = msgs
        .filter((m) => !PLACEHOLDER.test(m.content.trim()))
        .map((m) => `${m.direction === 'IN' ? 'Cliente' : m.senderType === 'BOT' ? 'Bot del negocio' : 'Asesor del negocio'}: ${m.content.replace(/\s+/g, ' ').slice(0, 300)}`)
        .join('\n')
        .slice(-6000);
      const r = await (this.ai as AiOrder).orderFromText(`Conversación de WhatsApp. Arma el pedido final que el cliente quiere (lo último que confirmó):\n${transcript}`);
      for (const it of r.items) await this.push(items, it.productId, Math.max(1, Math.round(it.quantity || 1)), it.note ?? '', warnings);
      source = 'AI';
    } else {
      // 1) Carrito del bot.
      if (session.cart.length) {
        const variants = await this.prisma.db.variant.findMany({ where: { id: { in: session.cart.map((c) => c.variantId) } }, select: { id: true, productId: true } });
        const byId = new Map(variants.map((v) => [v.id, v.productId]));
        items = session.cart.filter((c) => byId.has(c.variantId)).map((c) => ({ productId: byId.get(c.variantId)!, variantId: c.variantId, saleUnitId: c.saleUnitId ?? null, quantity: c.quantity, label: c.label.replace(/^\d+ × /, '') }));
        source = 'BOT_CART';
      }
      // 2) Productos que el cliente nombró (el último que menciona manda la cantidad).
      if (!items.length) {
        for (const m of msgs.filter((x) => x.direction === 'IN' && !PLACEHOLDER.test(x.content.trim()))) {
          const found = (await this.extractor.extract(m.content.slice(0, 500))).filter((i) => i.confident);
          for (const f of found) await this.push(items, f.productId, f.quantity ?? 1, f.chunk.words, warnings, f.variantId ?? undefined, f.saleUnit?.id);
        }
        if (items.length) source = 'MESSAGES';
      }
      // 3) "Sí", "lo quiero" sobre el último producto que vio.
      if (!items.length && session.lastProductId) {
        const lastIn = [...msgs].reverse().find((m) => m.direction === 'IN');
        const intent = lastIn ? detectIntent(lastIn.content) : null;
        if (intent === 'YES' || intent === 'ORDER') {
          await this.push(items, session.lastProductId, 1, '', warnings);
          if (items.length) source = 'LAST_PRODUCT';
        }
      }
      if (!items.length) warnings.push('No encontré productos en la conversación. Agrégalos a mano o usa "Armar con IA".');
    }

    const customer = conv.customerId ? await this.prisma.db.customer.findFirst({ where: { id: conv.customerId }, select: { name: true, phone: true } }) : null;
    return {
      mode,
      source,
      items,
      customer: {
        customerId: conv.customerId ?? null,
        name: customer?.name ?? session.customer?.name ?? conv.contactName ?? '',
        phone: customer?.phone ?? session.customer?.phone ?? conv.contactPhone ?? '',
      },
      delivery: { type: session.delivery?.type ?? null, address: session.delivery?.address ?? null, neighborhood: session.delivery?.neighborhood ?? null },
      paymentMethod: session.paymentMethod ?? null,
      notes: source === 'AI' ? 'Pedido armado con IA desde el chat: revisado por el asesor.' : null,
      warnings,
    };
  }

  /** Agrega (o actualiza) un producto: variante elegida o, si faltan datos, la primera activa con aviso. */
  private async push(items: DraftItem[], productId: string, quantity: number, words: string, warnings: string[], variantId?: string, saleUnitId?: string) {
    const item = await this.extractor.resolve({ qty: quantity, words }, productId);
    if (!item) return;
    let vId = variantId ?? item.variantId ?? null;
    let title: string | null = item.variantTitle;
    if (!vId) {
      const v = await this.prisma.db.variant.findFirst({ where: { productId, deletedAt: null, active: true }, orderBy: { createdAt: 'asc' }, select: { id: true, title: true } });
      if (!v) return;
      vId = v.id;
      title = v.title;
      if (item.missing.length) warnings.push(`Revisa ${item.missing.map((m) => m.name.toLowerCase()).join(' y ')} de ${item.productName}: elegí la primera opción.`);
    }
    const label = `${item.productName}${title && title !== 'Única' ? ` · ${title}` : ''}`;
    const existing = items.find((i) => i.variantId === vId);
    if (existing) existing.quantity = quantity;
    else items.push({ productId, variantId: vId, saleUnitId: saleUnitId ?? item.saleUnit?.id ?? null, quantity, label });
  }
}
