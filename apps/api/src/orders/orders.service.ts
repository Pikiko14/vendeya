import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { LIMITS, normalizeColombianPhone, ORDER_TRANSITIONS, type OrderStatus } from '@vendeya/shared';
import { randomBytes } from 'node:crypto';
import { AlertService, AuditService } from '../audit/audit.service';
import { ctx, requireMerchantId, runAsMerchant } from '../common/context';
import { EventBus } from '../common/events';
import { assertLocationAccess, locationFilter } from '../common/location-scope';
import { pageArgs, paged } from '../common/pagination';
import { RedisService } from '../common/redis.service';
import { StockEngine } from '../inventory/stock.engine';
import { storeCachePrefix } from '../merchants/merchants.service';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { PlansService } from '../plans/plans.service';
import { EInvoicingService } from '../einvoicing/einvoicing.service';
import { ModuleRef } from '@nestjs/core';
import { CreateOrderDto, DeliveryDto, OrderItemDto, OrderQueryDto } from './orders.dto';
import { OrderPricingService, Quote } from './order-pricing.service';
import { plasticBagTaxFor } from '../taxes/plastic-bags';

export const CONSENT_TEXT = {
  ORDER_DATA:
    'Autorizo el tratamiento de mis datos personales (nombre, celular y dirección) para gestionar mi pedido, conforme a la política de tratamiento de datos del comercio (Ley 1581 de 2012).',
  MARKETING: 'Acepto recibir ofertas y novedades del comercio por WhatsApp. Puedo darme de baja escribiendo SALIR.',
};

export type CreateOrderInput = {
  items: OrderItemDto[];
  customer?: { name: string; phone: string } | null;
  customerId?: string | null;
  delivery: DeliveryDto;
  channel: string;
  paymentMethod?: string | null;
  notes?: string;
  conversationId?: string | null;
  campaignId?: string | null;
  priceListId?: string | null;
  idempotencyKey?: string | null;
  consents?: { dataPolicy: boolean; marketing?: boolean; source: string; ip?: string } | null;
  confirmNow?: boolean;
  availabilityChannel: 'CATALOG' | 'BOT' | 'B2B';
  maxPendingPerPhone?: number;
  /** Bolsas plásticas entregadas (opcional; impuesto al consumo de bolsas, separado del ingreso al contabilizar). */
  plasticBags?: number;
};

const ORDER_INCLUDE = {
  items: true,
  history: { orderBy: { createdAt: 'asc' as const } },
  payments: { orderBy: { createdAt: 'asc' as const } },
};

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: OrderPricingService,
    private readonly engine: StockEngine,
    private readonly audit: AuditService,
    private readonly alerts: AlertService,
    private readonly events: EventBus,
    private readonly redis: RedisService,
    private readonly plans: PlansService,
    private readonly moduleRef: ModuleRef,
  ) {}

  /** Factura electrónica vigente por pedido (la resolución es perezosa: evita dependencia circular de módulos). */
  private async invoiceMap(orderIds: string[]) {
    const svc = this.moduleRef.get(EInvoicingService, { strict: false });
    return svc ? svc.invoicesForOrders(orderIds) : new Map<string, { invoiceId: string; invoiceStatus: string; invoiceNumber: string | null }>();
  }

  private invalidateCatalog() {
    return this.redis.delPrefix(storeCachePrefix(requireMerchantId()));
  }

  async reservationMinutes() {
    const m = await this.prisma.db.merchant.findFirstOrThrow({ select: { settings: true } });
    return Number((m.settings as { reservationMinutes?: number }).reservationMinutes ?? LIMITS.reservationMinutesDefault);
  }

  /** Busca o crea el cliente por celular (único por comercio). */
  async upsertCustomer(tx: Tx, name: string, rawPhone: string, extra: { neighborhood?: string; address?: string } = {}) {
    const phone = normalizeColombianPhone(rawPhone);
    if (!phone) throw new BadRequestException('Celular inválido');
    const existing = await tx.customer.findFirst({ where: { phone } });
    if (existing) {
      if (existing.anonymizedAt) throw new BadRequestException('Celular inválido');
      return existing;
    }
    return tx.customer.create({
      data: {
        name,
        phone,
        neighborhood: extra.neighborhood,
        addresses: extra.address ? [{ address: extra.address, neighborhood: extra.neighborhood ?? null }] : [],
      } as never,
    });
  }

  async create(input: CreateOrderInput) {
    const merchantId = requireMerchantId();
    if (input.idempotencyKey) {
      const prev = await this.prisma.db.order.findFirst({ where: { idempotencyKey: input.idempotencyKey } });
      if (prev) return { order: await this.get(prev.id, false), quote: null, replayed: true };
    }
    let priceListId = input.priceListId ?? null;
    if (!priceListId && input.customerId) {
      priceListId = (await this.prisma.db.customer.findFirst({ where: { id: input.customerId }, select: { priceListId: true } }))?.priceListId ?? null;
    }
    const quote = await this.pricing.quote(input.items, { delivery: input.delivery, channel: input.availabilityChannel, priceListId });
    if (quote.issues.length) {
      throw new ConflictException({ message: quote.issues, code: 'ORDER_NOT_AVAILABLE', quote: OrderPricingService.publicView(quote) });
    }
    if (!quote.locationId) throw new ConflictException({ message: 'No hay una sede disponible para tu pedido', code: 'ORDER_NOT_AVAILABLE' });
    const minutes = await this.reservationMinutes();
    const expiresAt = new Date(Date.now() + minutes * 60_000);
    const bagInfo = await plasticBagTaxFor(this.prisma.system, input.plasticBags, new Date(), quote.total - quote.deliveryCost);

    const order = await this.prisma.tx(async (tx) => {
      let customerId = input.customerId ?? null;
      if (customerId && !(await tx.customer.findFirst({ where: { id: customerId, deletedAt: null } }))) throw new BadRequestException('Cliente inválido');
      if (!customerId && input.customer) {
        const c = await this.upsertCustomer(tx, input.customer.name, input.customer.phone, { neighborhood: input.delivery.neighborhood, address: input.delivery.address });
        customerId = c.id;
        if (input.maxPendingPerPhone) {
          const pending = await tx.order.count({ where: { customerId, status: { in: ['PENDING', 'DRAFT'] } } });
          if (pending >= input.maxPendingPerPhone) {
            throw new ForbiddenException({ message: 'Tienes pedidos pendientes. Espera a que el comercio los confirme.', code: 'TOO_MANY_PENDING' });
          }
        }
      }
      if (customerId && input.consents) {
        const source = input.consents.source;
        await tx.consent.create({ data: { customerId, type: 'ORDER_DATA', granted: true, source, text: CONSENT_TEXT.ORDER_DATA, ip: input.consents.ip } as never });
        if (input.consents.marketing) {
          await tx.consent.create({ data: { customerId, type: 'MARKETING', granted: true, source, text: CONSENT_TEXT.MARKETING, ip: input.consents.ip } as never });
        }
      }
      const [{ orderSeq }] = await tx.$queryRaw<Array<{ orderSeq: number }>>`
        INSERT INTO "MerchantCounter" ("merchantId", "orderSeq") VALUES (${merchantId}::uuid, 1)
        ON CONFLICT ("merchantId") DO UPDATE SET "orderSeq" = "MerchantCounter"."orderSeq" + 1
        RETURNING "orderSeq"`;
      const status = input.confirmNow ? 'CONFIRMED' : 'PENDING';
      const created = await tx.order.create({
        data: {
          number: orderSeq,
          publicToken: randomBytes(18).toString('base64url'),
          channel: input.channel,
          status,
          customerId,
          locationId: quote.locationId!,
          sellerId: ctx().userId ?? null,
          conversationId: input.conversationId ?? null,
          campaignId: input.campaignId ?? null,
          deliveryType: input.delivery.type,
          zoneId: quote.zoneId,
          address: input.delivery.address,
          neighborhood: input.delivery.neighborhood,
          deliveryCost: quote.deliveryCost,
          subtotal: quote.subtotal,
          taxTotal: quote.taxTotal,
          total: quote.total,
          plasticBags: bagInfo.bags,
          plasticBagTax: bagInfo.tax,
          paymentMethod: input.paymentMethod ?? null,
          priceListId,
          notes: input.notes,
          scheduledFor: input.delivery.scheduledFor ?? null,
          idempotencyKey: input.idempotencyKey ?? null,
          reservationExpiresAt: input.confirmNow ? null : expiresAt,
          confirmedAt: input.confirmNow ? new Date() : null,
          items: {
            create: quote.lines.map((l) => ({
              merchantId,
              variantId: l.variantId,
              productName: l.productName,
              variantTitle: l.variantTitle,
              saleUnitId: l.saleUnitId,
              saleUnitName: l.saleUnitName,
              factor: l.factor,
              quantity: l.quantity,
              baseQuantity: l.baseQuantity,
              unitPrice: l.unitPrice,
              taxRate: l.taxRate,
              total: l.total,
              costAtSale: new Prisma.Decimal(l.costAtSale.toFixed(2)),
            })),
          },
          history: { create: [{ merchantId, fromStatus: null, toStatus: status, userId: ctx().userId ?? null, note: `Canal: ${input.channel}` }] },
        } as never,
      });
      // Pedido + reserva + movimiento en la MISMA transacción.
      const need = new Map<string, number>();
      for (const l of quote.lines.filter((x) => x.needsStock)) need.set(l.variantId, (need.get(l.variantId) ?? 0) + l.baseQuantity);
      for (const [variantId, qty] of need) {
        if (input.confirmNow) {
          await this.engine.issue(tx, { variantId, locationId: quote.locationId!, quantity: qty, type: 'SALE', referenceType: 'Order', referenceId: created.id });
        } else {
          await this.engine.reserve(tx, variantId, quote.locationId!, qty);
          await tx.reservation.create({ data: { orderId: created.id, variantId, locationId: quote.locationId!, quantity: qty, expiresAt } as never });
        }
      }
      if (input.confirmNow && customerId) await this.bumpCustomer(tx, customerId, quote.total);
      return created;
    });

    this.events.emit('order.created', { merchantId, orderId: order.id, channel: order.channel, conversationId: order.conversationId });
    await this.invalidateCatalog();
    if (input.channel === 'CATALOG') await this.alerts.track('orders.public_spike', merchantId, 200, 3600, merchantId);
    return { order: await this.get(order.id, false), quote, replayed: false };
  }

  private async bumpCustomer(tx: Tx, customerId: string, total: number) {
    await tx.customer.update({ where: { id: customerId }, data: { ordersCount: { increment: 1 }, totalSpent: { increment: total }, lastOrderAt: new Date() } });
  }

  async list(q: OrderQueryDto) {
    if (q.locationId) assertLocationAccess(q.locationId);
    const { skip, take, page, pageSize } = pageArgs(q);
    const where: Prisma.OrderWhereInput = {
      ...locationFilter(),
      ...(q.status ? { status: q.status } : {}),
      ...(q.channel ? { channel: q.channel } : {}),
      ...(q.locationId ? { locationId: q.locationId } : {}),
      ...(q.customerId ? { customerId: q.customerId } : {}),
      ...(q.from || q.to ? { createdAt: { gte: q.from, lte: q.to } } : {}),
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
      this.prisma.db.order.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          number: true,
          status: true,
          channel: true,
          total: true,
          paidTotal: true,
          paymentStatus: true,
          paymentMethod: true,
          deliveryType: true,
          createdAt: true,
          scheduledFor: true,
          reservationExpiresAt: true,
          locationId: true,
          customerId: true,
          _count: { select: { items: true } },
        },
      }),
      this.prisma.db.order.count({ where }),
    ]);
    const customers = await this.prisma.db.customer.findMany({
      where: { id: { in: rows.map((r) => r.customerId).filter((x): x is string => !!x) } },
      select: { id: true, name: true, phone: true },
    });
    const cmap = new Map(customers.map((c) => [c.id, c]));
    const inv = await this.invoiceMap(rows.map((r) => r.id));
    return paged(
      rows.map((r) => ({ ...r, customer: r.customerId ? cmap.get(r.customerId) ?? null : null, invoiceId: inv.get(r.id)?.invoiceId ?? null, invoiceStatus: inv.get(r.id)?.invoiceStatus ?? null, invoiceNumber: inv.get(r.id)?.invoiceNumber ?? null })),
      total,
      page,
      pageSize,
    );
  }

  async get(id: string, enforceLocation = true) {
    const o = await this.prisma.db.order.findFirst({ where: { id }, include: ORDER_INCLUDE });
    if (!o) throw new NotFoundException('Pedido no encontrado');
    if (enforceLocation) assertLocationAccess(o.locationId);
    const customer = o.customerId
      ? await this.prisma.db.customer.findFirst({ where: { id: o.customerId }, select: { id: true, name: true, phone: true, neighborhood: true, priceListId: true } })
      : null;
    const inv = (await this.invoiceMap([o.id])).get(o.id);
    return {
      ...o,
      invoiceId: inv?.invoiceId ?? null,
      invoiceStatus: inv?.invoiceStatus ?? null,
      invoiceNumber: inv?.invoiceNumber ?? null,
      customer,
      items: o.items.map((i) => ({ ...i, costAtSale: Number(i.costAtSale) })),
      balance: o.total - o.paidTotal,
    };
  }

  /** Transición de estado con efectos en inventario: reservar → descontar → liberar → reingresar. */
  async transition(id: string, to: OrderStatus, note?: string) {
    const o = await this.get(id);
    const from = o.status as OrderStatus;
    if (from === to) return o;
    if (!ORDER_TRANSITIONS[from]?.includes(to)) throw new BadRequestException(`No se puede pasar de ${from} a ${to}`);
    await this.prisma.tx(async (tx) => {
      const claimed = await tx.order.updateMany({ where: { id, status: from }, data: { status: to, ...(to === 'CONFIRMED' ? { confirmedAt: new Date(), reservationExpiresAt: null } : {}) } });
      if (claimed.count !== 1) throw new ConflictException('El pedido cambió mientras lo editabas. Recarga e intenta de nuevo.');
      const reservations = await tx.reservation.findMany({ where: { orderId: id } });
      const ref = { referenceType: 'Order', referenceId: id };
      if (to === 'CONFIRMED') {
        const active = reservations.filter((r) => r.status === 'ACTIVE');
        for (const r of active) {
          await this.engine.consume(tx, { variantId: r.variantId, locationId: r.locationId, quantity: r.quantity, ...ref });
          await tx.reservation.update({ where: { id: r.id }, data: { status: 'CONSUMED' } });
        }
        // Si la reserva ya había vencido, se intenta descontar del disponible actual.
        for (const r of reservations.filter((x) => x.status === 'RELEASED')) {
          await this.engine.issue(tx, { variantId: r.variantId, locationId: r.locationId, quantity: r.quantity, type: 'SALE', ...ref });
          await tx.reservation.update({ where: { id: r.id }, data: { status: 'CONSUMED' } });
        }
        if (o.customerId) await this.bumpCustomer(tx, o.customerId, o.total);
      }
      if (to === 'CANCELLED') {
        for (const r of reservations.filter((x) => x.status === 'ACTIVE')) {
          await this.engine.release(tx, r.variantId, r.locationId, r.quantity);
          await tx.reservation.update({ where: { id: r.id }, data: { status: 'RELEASED' } });
        }
        if (['CONFIRMED', 'PREPARING', 'READY'].includes(from)) await this.restock(tx, o);
      }
      if (to === 'RETURNED') await this.restock(tx, o);
      await tx.orderStatusHistory.create({ data: { orderId: id, fromStatus: from, toStatus: to, userId: ctx().userId ?? null, note } as never });
    });
    await this.audit.log('order.status', 'Order', id, { status: from }, { status: to, note });
    this.events.emit('order.status', { merchantId: requireMerchantId(), orderId: id, from, to, conversationId: o.conversationId });
    await this.invalidateCatalog();
    return this.get(id);
  }

  /** Reingreso al inventario (cancelación tras confirmar o devolución), al costo de venta. */
  private async restock(tx: Tx, o: { id: string; locationId: string; items: Array<{ variantId: string; baseQuantity: number; costAtSale: number }> }) {
    const consumed = await tx.reservation.findMany({ where: { orderId: o.id, status: 'CONSUMED' } });
    const direct = await tx.inventoryMovement.findMany({ where: { referenceId: o.id, type: 'SALE' } });
    if (!consumed.length && !direct.length) return;
    for (const i of o.items) {
      const sold = direct.filter((m) => m.variantId === i.variantId).reduce((s, m) => s - m.quantity, 0);
      if (sold <= 0) continue;
      await this.engine.receive(tx, {
        variantId: i.variantId,
        locationId: o.locationId,
        quantity: sold,
        unitCost: i.baseQuantity ? Math.round((i.costAtSale / i.baseQuantity) * 100) / 100 : null,
        type: 'RETURN',
        referenceType: 'Order',
        referenceId: o.id,
      });
    }
  }

  /** Job: libera reservas vencidas y cancela pedidos pendientes cuya reserva expiró. */
  async expireReservations(now = new Date()) {
    const due = await this.prisma.system.reservation.findMany({
      where: { status: 'ACTIVE', expiresAt: { lt: now } },
      select: { merchantId: true },
      distinct: ['merchantId'],
      take: 500,
    });
    let released = 0;
    for (const { merchantId } of due) {
      released += await runAsMerchant(merchantId, async () => {
        const rows = await this.prisma.db.reservation.findMany({ where: { status: 'ACTIVE', expiresAt: { lt: now } }, take: 1000 });
        const orders = new Set<string>();
        await this.prisma.tx(async (tx) => {
          for (const r of rows) {
            const c = await tx.reservation.updateMany({ where: { id: r.id, status: 'ACTIVE' }, data: { status: 'RELEASED' } });
            if (c.count !== 1) continue;
            await this.engine.release(tx, r.variantId, r.locationId, r.quantity);
            orders.add(r.orderId);
          }
          for (const orderId of orders) {
            const left = await tx.reservation.count({ where: { orderId, status: 'ACTIVE' } });
            const o = await tx.order.findFirst({ where: { id: orderId }, select: { status: true, paidTotal: true } });
            if (!left && o?.status === 'PENDING' && o.paidTotal === 0) {
              await tx.order.update({ where: { id: orderId }, data: { status: 'CANCELLED' } });
              await tx.orderStatusHistory.create({ data: { orderId, fromStatus: 'PENDING', toStatus: 'CANCELLED', note: 'Reserva vencida' } as never });
            }
          }
        });
        for (const orderId of orders) this.events.emit('order.status', { merchantId, orderId, from: 'PENDING', to: 'CANCELLED' });
        await this.redis.delPrefix(storeCachePrefix(merchantId));
        return rows.length;
      });
    }
    return released;
  }

  async repeat(id: string) {
    const o = await this.get(id);
    return this.create({
      items: o.items.map((i) => ({ variantId: i.variantId, saleUnitId: i.saleUnitId ?? undefined, quantity: i.quantity })),
      customerId: o.customerId,
      delivery: { type: o.deliveryType as 'DELIVERY' | 'PICKUP', zoneId: o.zoneId ?? undefined, address: o.address ?? undefined, neighborhood: o.neighborhood ?? undefined, locationId: o.locationId },
      channel: o.channel,
      paymentMethod: o.paymentMethod,
      priceListId: o.priceListId,
      availabilityChannel: 'B2B',
    });
  }

  async createFromPanel(dto: CreateOrderDto, idempotencyKey?: string) {
    // Preventa sin conexión (app operativa): plan Distribuidor.
    if (dto.channel === 'PRESALE') await this.plans.assertFeature('offlinePresale');
    if (!dto.customerId && !dto.customer && dto.channel !== 'COUNTER') throw new BadRequestException('Indica el cliente');
    if (dto.delivery.locationId) assertLocationAccess(dto.delivery.locationId);
    return this.create({
      ...dto,
      availabilityChannel: dto.channel === 'PRESALE' ? 'B2B' : dto.channel === 'WHATSAPP' || dto.channel === 'CHAT' ? 'BOT' : 'CATALOG',
      consents: dto.customer ? { dataPolicy: true, source: 'PANEL' } : null,
      idempotencyKey: idempotencyKey ?? null,
    });
  }

  quote(items: OrderItemDto[], delivery: DeliveryDto | undefined, channel: 'CATALOG' | 'BOT' | 'B2B', priceListId?: string | null): Promise<Quote> {
    return this.pricing.quote(items, { delivery, channel, priceListId });
  }
}
