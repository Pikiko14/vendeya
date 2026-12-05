import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { formatCOP, formatDate } from '@vendeya/shared';
import { AuditService } from '../audit/audit.service';
import { ChatService } from '../chat/chat.service';
import { ctx, requireMerchantId } from '../common/context';
import { CryptoService } from '../common/crypto.service';
import { pageArgs, paged } from '../common/pagination';
import { env } from '../config/env';
import { MailService } from '../mail/mail.service';
import { CONSENT_TEXT, OrdersService } from '../orders/orders.service';
import type { DeliveryDto, OrderItemDto } from '../orders/orders.dto';
import { OrderPricingService } from '../orders/order-pricing.service';
import { PrismaService } from '../prisma/prisma.service';
import { QuotePdfService, type QuoteForPdf } from './quote-pdf.service';
import {
  canSend,
  canTransition,
  effectiveStatus,
  EXPIRABLE,
  parseValidUntil,
  priceChanges,
  quoteFilename,
  quoteTotals,
  shareText,
  transitionError,
  type QuoteStatus,
} from './quote-rules';
import type { CreateQuoteDto, QuoteQueryDto } from './quotes.dto';

const INCLUDE = { items: { orderBy: { position: 'asc' as const } } };
const LINK_MAX_MS = 30 * 24 * 3600_000;
const LINK_GRACE_MS = 7 * 24 * 3600_000;

export type WhatsappSendResult =
  | { sent: true; conversationId: string; messageId: string }
  | { sent: false; reason: 'NO_CONVERSATION' | 'NOT_WHATSAPP' | 'WINDOW_CLOSED' | 'NOT_WRITTEN_FIRST' | 'CHANNEL_DOWN'; message: string; conversationId?: string; share: { text: string; link: string; waLink: string } };

/**
 * Cotizaciones: precios e IVA calculados por el servidor (mismo cálculo de pedidos), consecutivo propio por
 * comercio, vigencia, PDF con la marca del comercio, envío por correo o WhatsApp y conversión idempotente
 * en pedido (una cotización genera a lo sumo un pedido).
 */
@Injectable()
export class QuotesService {
  private readonly logger = new Logger(QuotesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: OrderPricingService,
    private readonly orders: OrdersService,
    private readonly pdf: QuotePdfService,
    private readonly mail: MailService,
    private readonly chat: ChatService,
    private readonly audit: AuditService,
    private readonly crypto: CryptoService,
  ) {}

  // ───────────── Consultas ─────────────

  /** Marca como vencidas las cotizaciones abiertas cuya fecha ya pasó (perezoso: al listar o abrir). */
  async expireDue(now = new Date()) {
    const r = await this.prisma.db.salesQuote.updateMany({ where: { status: { in: EXPIRABLE }, validUntil: { lt: now } }, data: { status: 'EXPIRED' } });
    return r.count;
  }

  async list(q: QuoteQueryDto) {
    await this.expireDue();
    const { skip, take, page, pageSize } = pageArgs(q);
    const where: Prisma.SalesQuoteWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.customerId ? { customerId: q.customerId } : {}),
    };
    if (q.q) {
      const n = Number(q.q.replace('#', ''));
      const customers = await this.prisma.db.customer.findMany({
        where: { OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { phone: { contains: q.q.replace(/\D/g, '') || '___' } }] },
        select: { id: true },
        take: 200,
      });
      where.OR = [...(Number.isInteger(n) && n > 0 ? [{ number: n }] : []), { customerId: { in: customers.map((c) => c.id) } }];
    }
    const [rows, total] = await Promise.all([
      this.prisma.db.salesQuote.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        select: { id: true, number: true, status: true, total: true, validUntil: true, createdAt: true, customerId: true, orderId: true, sentAt: true, sentVia: true, _count: { select: { items: true } } },
      }),
      this.prisma.db.salesQuote.count({ where }),
    ]);
    const customers = await this.prisma.db.customer.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.customerId))] } }, select: { id: true, name: true, phone: true } });
    const cmap = new Map(customers.map((c) => [c.id, c]));
    return paged(
      rows.map((r) => ({ ...r, status: effectiveStatus(r), customer: cmap.get(r.customerId) ?? null })),
      total,
      page,
      pageSize,
    );
  }

  async get(id: string) {
    await this.expireDue();
    const q = await this.prisma.db.salesQuote.findFirst({ where: { id }, include: INCLUDE });
    if (!q) throw new NotFoundException('Cotización no encontrada');
    const customer = await this.prisma.db.customer.findFirst({ where: { id: q.customerId }, select: { id: true, name: true, phone: true, email: true, priceListId: true } });
    const order = q.orderId ? await this.prisma.db.order.findFirst({ where: { id: q.orderId }, select: { id: true, number: true, status: true } }) : null;
    return { ...q, status: effectiveStatus(q), customer, order };
  }

  // ───────────── Crear y duplicar ─────────────

  async create(dto: CreateQuoteDto, opts: { duplicatedFromId?: string } = {}) {
    const merchantId = requireMerchantId();
    if (!dto.customerId && !dto.customer) throw new BadRequestException('Elige o crea el cliente de la cotización');
    const validUntil = parseValidUntil(dto.validUntil);
    if (typeof validUntil === 'string') throw new BadRequestException(validUntil);

    let priceListId = dto.priceListId ?? null;
    if (dto.customerId) {
      const c = await this.prisma.db.customer.findFirst({ where: { id: dto.customerId, deletedAt: null }, select: { priceListId: true } });
      if (!c) throw new BadRequestException('Cliente inválido');
      priceListId ??= c.priceListId;
    }
    // Precios, IVA y domicilio SIEMPRE del servidor. La disponibilidad no bloquea una cotización
    // (se puede cotizar algo sin existencias); se vuelve a validar al convertir en pedido.
    const quote = await this.pricing.quote(dto.items, { delivery: dto.delivery, channel: 'B2B', priceListId });
    const totals = quoteTotals(quote.lines, quote.taxTotal, quote.deliveryCost);

    const created = await this.prisma.tx(async (tx) => {
      let customerId = dto.customerId ?? null;
      if (!customerId && dto.customer) {
        const c = await this.orders.upsertCustomer(tx, dto.customer.name, dto.customer.phone, { neighborhood: dto.delivery?.neighborhood, address: dto.delivery?.address });
        customerId = c.id;
        if (dto.customer.email && !c.email) await tx.customer.update({ where: { id: c.id }, data: { email: dto.customer.email.toLowerCase() } });
        await tx.consent.create({ data: { customerId, type: 'ORDER_DATA', granted: true, source: 'PANEL', text: CONSENT_TEXT.ORDER_DATA } as never });
      }
      const [{ quoteSeq }] = await tx.$queryRaw<Array<{ quoteSeq: number }>>`
        INSERT INTO "MerchantCounter" ("merchantId", "quoteSeq") VALUES (${merchantId}::uuid, 1)
        ON CONFLICT ("merchantId") DO UPDATE SET "quoteSeq" = "MerchantCounter"."quoteSeq" + 1
        RETURNING "quoteSeq"`;
      return tx.salesQuote.create({
        data: {
          number: quoteSeq,
          status: 'DRAFT',
          customerId,
          priceListId,
          locationId: quote.locationId,
          sellerId: ctx().userId ?? null,
          conversationId: dto.conversationId ?? null,
          deliveryType: dto.delivery?.type ?? 'PICKUP',
          zoneId: quote.zoneId,
          address: dto.delivery?.type === 'DELIVERY' ? dto.delivery.address ?? null : null,
          neighborhood: dto.delivery?.type === 'DELIVERY' ? dto.delivery.neighborhood ?? null : null,
          ...totals,
          validUntil,
          notes: dto.notes || null,
          terms: dto.terms || null,
          duplicatedFromId: opts.duplicatedFromId ?? null,
          items: {
            create: quote.lines.map((l, i) => ({
              merchantId,
              position: i,
              variantId: l.variantId,
              productName: l.productName,
              variantTitle: l.variantTitle,
              saleUnitId: l.saleUnitId,
              saleUnitName: l.saleUnitName,
              factor: l.factor,
              quantity: l.quantity,
              unitPrice: l.unitPrice,
              taxRate: l.taxRate,
              total: l.total,
            })),
          },
        } as never,
      });
    });
    await this.audit.log('quote.create', 'SalesQuote', created.id, null, { number: created.number, total: created.total, duplicatedFromId: opts.duplicatedFromId ?? null });
    return this.get(created.id);
  }

  /** Copia productos, cliente, entrega, notas y condiciones con precios de HOY y vigencia nueva. */
  async duplicate(id: string) {
    const q = await this.get(id);
    return this.create(
      {
        items: q.items.map((i) => ({ variantId: i.variantId, saleUnitId: i.saleUnitId ?? undefined, quantity: i.quantity })),
        customerId: q.customerId,
        delivery: this.deliveryOf(q),
        notes: q.notes ?? undefined,
        terms: q.terms ?? undefined,
        conversationId: q.conversationId ?? undefined,
        priceListId: q.priceListId ?? undefined,
      },
      { duplicatedFromId: q.id },
    );
  }

  private deliveryOf(q: { deliveryType: string; zoneId: string | null; address: string | null; neighborhood: string | null; locationId: string | null }): DeliveryDto {
    return q.deliveryType === 'DELIVERY'
      ? { type: 'DELIVERY', zoneId: q.zoneId ?? undefined, address: q.address ?? undefined, neighborhood: q.neighborhood ?? undefined }
      : { type: 'PICKUP', locationId: q.locationId ?? undefined };
  }

  // ───────────── Estados ─────────────

  /** Cambio de estado con bloqueo optimista (solo si sigue en el estado que se leyó). */
  async setStatus(id: string, to: QuoteStatus) {
    const q = await this.get(id);
    const from = q.status as QuoteStatus;
    if (from === to) return q;
    if (!canTransition(from, to)) throw new ConflictException({ message: transitionError(from, to), code: 'QUOTE_INVALID_STATUS' });
    const now = new Date();
    const stamp = to === 'SENT' ? { sentAt: now } : to === 'ACCEPTED' ? { acceptedAt: now } : to === 'REJECTED' ? { rejectedAt: now } : to === 'VOIDED' ? { voidedAt: now } : {};
    const r = await this.prisma.db.salesQuote.updateMany({ where: { id, status: from, orderId: null }, data: { status: to, ...stamp } });
    if (r.count !== 1) throw new ConflictException('La cotización cambió mientras la editabas. Recarga e intenta de nuevo.');
    await this.audit.log('quote.status', 'SalesQuote', id, { status: from }, { status: to });
    return this.get(id);
  }

  void(id: string) {
    return this.setStatus(id, 'VOIDED');
  }

  // ───────────── Convertir en pedido ─────────────

  /**
   * Crea el pedido con los mismos productos, cliente y entrega. Idempotente: la clave del pedido es
   * `quote:<id>` (única por comercio), así que dos clics o dos asesores a la vez generan UN solo pedido.
   * Si los precios cambiaron desde la cotización, avisa y pide confirmar (acceptNewPrices).
   */
  async convert(id: string, opts: { acceptNewPrices?: boolean } = {}) {
    const q = await this.get(id);
    if (q.orderId) return { order: await this.orders.get(q.orderId, false), quote: q, replayed: true };
    const from = q.status as QuoteStatus;
    if (!canTransition(from, 'CONVERTED')) throw new ConflictException({ message: transitionError(from, 'CONVERTED'), code: 'QUOTE_INVALID_STATUS' });

    const items: OrderItemDto[] = q.items.map((i) => ({ variantId: i.variantId, saleUnitId: i.saleUnitId ?? undefined, quantity: i.quantity }));
    const delivery = this.deliveryOf(q);
    const fresh = await this.pricing.quote(items, { delivery, channel: 'B2B', priceListId: q.priceListId });
    const changes = priceChanges(q.items, fresh.lines);
    if (changes.length && !opts.acceptNewPrices) {
      throw new ConflictException({
        message: `Los precios cambiaron desde la cotización: antes ${formatCOP(q.total)}, hoy ${formatCOP(fresh.total)}. ¿Creamos el pedido con los precios de hoy?`,
        code: 'QUOTE_PRICES_CHANGED',
        details: { changes, before: q.total, after: fresh.total },
      });
    }

    const idempotencyKey = `quote:${q.id}`;
    let orderId: string;
    try {
      const r = await this.orders.create({
        items,
        customerId: q.customerId,
        delivery,
        channel: q.conversationId ? 'CHAT' : 'COUNTER',
        priceListId: q.priceListId,
        conversationId: q.conversationId,
        notes: `Desde la cotización No. ${q.number}${q.notes ? ` · ${q.notes}` : ''}`.slice(0, 300),
        idempotencyKey,
        availabilityChannel: 'B2B',
      });
      orderId = r.order.id;
    } catch (e) {
      // Carrera: otro asesor convirtió al mismo tiempo; la clave única garantiza un solo pedido.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const prev = await this.prisma.db.order.findFirst({ where: { idempotencyKey }, select: { id: true } });
        if (!prev) throw e;
        orderId = prev.id;
      } else throw e;
    }
    await this.prisma.db.salesQuote.updateMany({ where: { id: q.id, orderId: null }, data: { orderId, status: 'CONVERTED', convertedAt: new Date() } });
    await this.audit.log('quote.convert', 'SalesQuote', q.id, { status: from }, { status: 'CONVERTED', orderId });
    return { order: await this.orders.get(orderId, false), quote: await this.get(q.id), replayed: false };
  }

  // ───────────── PDF, enlace y envío ─────────────

  private pdfInput(q: Awaited<ReturnType<QuotesService['get']>>): QuoteForPdf {
    return { ...q, customer: q.customer ? { name: q.customer.name, phone: q.customer.phone, email: q.customer.email } : null };
  }

  async renderPdf(id: string) {
    const q = await this.get(id);
    return this.pdf.render(this.pdfInput(q));
  }

  private linkSecret() {
    return `${env().JWT_ACCESS_SECRET}:quote-link`;
  }

  /** Enlace firmado al PDF: vale hasta 7 días después del vencimiento (máximo 30 días). */
  linkToken(merchantId: string, quoteId: string, validUntil: Date, now = Date.now()) {
    const exp = Math.min(validUntil.getTime() + LINK_GRACE_MS, now + LINK_MAX_MS);
    const payload = Buffer.from(JSON.stringify({ m: merchantId, q: quoteId, e: exp })).toString('base64url');
    return `${payload}.${this.crypto.hmac(this.linkSecret(), payload)}`;
  }

  verifyLink(token: string, now = Date.now()): { merchantId: string; quoteId: string } | null {
    if (!/^[A-Za-z0-9_-]{20,400}\.[a-f0-9]{64}$/.test(token)) return null;
    const [payload, sig] = token.split('.') as [string, string];
    if (!this.crypto.safeEqual(sig, this.crypto.hmac(this.linkSecret(), payload))) return null;
    try {
      const p = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { m: string; q: string; e: number };
      if (typeof p.e !== 'number' || p.e < now || typeof p.m !== 'string' || typeof p.q !== 'string') return null;
      return { merchantId: p.m, quoteId: p.q };
    } catch {
      return null;
    }
  }

  /** Texto y enlace para compartir (copiar, o abrir WhatsApp con el mensaje listo). */
  async share(id: string) {
    const q = await this.get(id);
    return this.shareOf(q);
  }

  private async shareOf(q: Awaited<ReturnType<QuotesService['get']>>) {
    const m = await this.prisma.db.merchant.findFirstOrThrow({ select: { name: true } });
    const link = `${env().APP_URL}/api/public/quotes/${this.linkToken(requireMerchantId(), q.id, q.validUntil)}`;
    const text = shareText({ merchantName: m.name, number: q.number, customerName: q.customer?.name ?? '', total: q.total, validUntil: q.validUntil, link });
    const phone = (q.customer?.phone ?? '').replace(/\D/g, '');
    return { text, link, waLink: `https://wa.me/${phone}?text=${encodeURIComponent(text)}` };
  }

  private assertSendable(q: { status: string }) {
    if (!canSend(q.status as QuoteStatus)) throw new ConflictException({ message: transitionError(q.status as QuoteStatus, 'SENT'), code: 'QUOTE_INVALID_STATUS' });
  }

  /** Borrador → Enviada (las demás quedan igual) y registro de por dónde se envió. */
  private async markSent(id: string, via: 'EMAIL' | 'WHATSAPP') {
    const now = new Date();
    await this.prisma.db.salesQuote.updateMany({ where: { id, status: 'DRAFT' }, data: { status: 'SENT' } });
    await this.prisma.db.salesQuote.updateMany({ where: { id }, data: { sentAt: now, sentVia: via } });
  }

  /** Envía el PDF por correo con la marca del comercio. Si el cliente no tenía correo, se le guarda. */
  async sendEmail(id: string, opts: { email?: string; message?: string } = {}) {
    const q = await this.get(id);
    this.assertSendable(q);
    const to = (opts.email ?? q.customer?.email ?? '').trim().toLowerCase();
    if (!to) throw new BadRequestException({ message: 'El cliente no tiene correo. Escríbelo para enviarle la cotización.', code: 'NO_EMAIL' });
    const { info, brand } = await this.pdf.seller();
    const { pdf, filename } = await this.pdf.render(this.pdfInput(q), info);
    const first = q.customer?.name.split(' ')[0] ?? '';
    try {
      await this.mail.sendWithAttachments(
        to,
        `Cotización No. ${q.number} de ${info.name}`,
        {
          title: `Cotización No. ${q.number}`,
          preheader: `${info.name} te envía una cotización por ${formatCOP(q.total)}.`,
          greeting: first ? `Hola ${first},` : undefined,
          paragraphs: [opts.message?.trim() || `${info.name} te envía la cotización que pediste. La encuentras adjunta en PDF.`, 'Si estás de acuerdo, responde este correo o escríbenos y la convertimos en tu pedido.'],
          details: [
            { label: 'Cotización', value: `No. ${q.number}` },
            { label: 'Valor total', value: formatCOP(q.total) },
            { label: 'Válida hasta', value: formatDate(q.validUntil) },
          ],
          callout: { tone: 'info', text: `Los precios se mantienen hasta el ${formatDate(q.validUntil)}, sujetos a disponibilidad.` },
          sender: info.name,
          brand,
        },
        [{ filename, content: pdf, contentType: 'application/pdf' }],
      );
    } catch (e) {
      this.logger.warn(`Correo de la cotización ${q.number} falló: ${(e as Error).message}`);
      throw new ServiceUnavailableException({ message: 'No pudimos enviar el correo. Intenta de nuevo en unos minutos o envíala por WhatsApp.', code: 'EMAIL_FAILED' });
    }
    if (q.customer && !q.customer.email) await this.prisma.db.customer.update({ where: { id: q.customer.id }, data: { email: to } }).catch(() => undefined);
    await this.markSent(q.id, 'EMAIL');
    await this.audit.log('quote.send', 'SalesQuote', q.id, null, { via: 'EMAIL' });
    return { sent: true, to, quote: await this.get(q.id) };
  }

  /** Conversación más reciente con el cliente (la de la cotización, por cliente o por celular). */
  private async conversationFor(q: { conversationId: string | null; customerId: string; customer: { phone: string } | null }) {
    const select = { id: true, channelId: true, windowExpiresAt: true, lastInboundAt: true, contactPhone: true };
    if (q.conversationId) {
      const c = await this.prisma.db.conversation.findFirst({ where: { id: q.conversationId }, select });
      if (c) return c;
    }
    const phone = q.customer?.phone ?? null;
    return this.prisma.db.conversation.findFirst({
      where: { OR: [{ customerId: q.customerId }, ...(phone ? [{ contactPhone: phone }] : [])] },
      orderBy: { lastMessageAt: 'desc' },
      select,
    });
  }

  /**
   * Envía el PDF como documento por el Chat Center (WhatsApp por QR o Cloud API). Sin conversación, ventana
   * de 24 h cerrada (Cloud) o cliente que nunca escribió (QR): no envía y devuelve un mensaje humano con el
   * texto y el enlace para compartir por otro medio, o la sugerencia de enviarla por correo.
   */
  async sendWhatsapp(id: string, opts: { message?: string } = {}): Promise<WhatsappSendResult & { quote: Awaited<ReturnType<QuotesService['get']>> }> {
    const q = await this.get(id);
    this.assertSendable(q);
    const fail = async (reason: Exclude<WhatsappSendResult, { sent: true }>['reason'], message: string, conversationId?: string) => ({ sent: false as const, reason, message, conversationId, share: await this.shareOf(q), quote: q });
    const conv = await this.conversationFor(q);
    if (!conv) return fail('NO_CONVERSATION', 'Este cliente aún no te ha escrito por WhatsApp. Copia el enlace o ábrelo en tu WhatsApp, o envíala por correo.');
    const channel = await this.prisma.db.channel.findFirst({ where: { id: conv.channelId }, select: { type: true, provider: true, status: true } });
    if (!channel || channel.type !== 'WHATSAPP') return fail('NOT_WHATSAPP', 'La conversación con este cliente no es de WhatsApp. Copia el enlace o envíala por correo.', conv.id);
    if (channel.provider === 'CLOUD' && !(conv.windowExpiresAt && conv.windowExpiresAt.getTime() > Date.now())) {
      return fail(
        'WINDOW_CLOSED',
        'Pasaron más de 24 horas desde el último mensaje del cliente y WhatsApp no deja enviarle archivos. Envíala por correo, o escríbele con una plantilla aprobada y cuando te responda se la envías.',
        conv.id,
      );
    }
    if (channel.provider === 'BAILEYS') {
      if (!conv.lastInboundAt) return fail('NOT_WRITTEN_FIRST', 'Con WhatsApp por QR solo puedes enviar a clientes que te escribieron primero. Copia el enlace o envíala por correo.', conv.id);
      if (channel.status !== 'CONNECTED') return fail('CHANNEL_DOWN', 'Tu WhatsApp (QR) está desconectado. Vuelve a conectarlo en Configuración → WhatsApp, o envíala por correo.', conv.id);
    }
    const { pdf, filename } = await this.pdf.render(this.pdfInput(q));
    const caption = opts.message?.trim() || `Cotización No. ${q.number} por ${formatCOP(q.total)}, válida hasta el ${formatDate(q.validUntil)}.`;
    let messageId: string;
    try {
      messageId = (await this.chat.sendDocument(conv.id, pdf, filename ?? quoteFilename(q.number), caption)).id;
    } catch (e) {
      const code = (e as { response?: { code?: string } }).response?.code;
      if (code === 'WINDOW_CLOSED') return fail('WINDOW_CLOSED', 'Pasaron más de 24 horas desde el último mensaje del cliente y WhatsApp no deja enviarle archivos. Envíala por correo o usa una plantilla aprobada.', conv.id);
      throw e;
    }
    await this.markSent(q.id, 'WHATSAPP');
    await this.audit.log('quote.send', 'SalesQuote', q.id, null, { via: 'WHATSAPP', conversationId: conv.id });
    return { sent: true, conversationId: conv.id, messageId, quote: await this.get(q.id) };
  }
}
