import { BadRequestException, Injectable } from '@nestjs/common';
import { formatCOP, LIMITS } from '@vendeya/shared';
import { AvailabilityService } from '../availability/availability.service';
import { PrismaService } from '../prisma/prisma.service';
import { saleUnitPrice, taxIncluded, unitPrice } from '../products/pricing';
import { DeliveryDto, OrderItemDto } from './orders.dto';

export type QuoteLine = {
  variantId: string;
  productId: string;
  productName: string;
  variantTitle: string;
  saleUnitId: string | null;
  saleUnitName: string;
  factor: number;
  quantity: number;
  baseQuantity: number;
  unitPrice: number;
  taxRate: number;
  total: number;
  costAtSale: number;
  needsStock: boolean;
  available: boolean;
  availability: string;
  issue?: string;
};

export type Quote = {
  lines: QuoteLine[];
  subtotal: number;
  taxTotal: number;
  deliveryCost: number;
  total: number;
  locationId: string | null;
  zoneId: string | null;
  scheduled: boolean;
  pickupOnly: boolean;
  minOrder: number;
  issues: string[];
  priceListId: string | null;
};

/**
 * Cotización: precios, impuestos, envío y disponibilidad SIEMPRE recalculados en el backend
 * desde la base de datos (nunca se confía en valores del cliente).
 */
@Injectable()
export class OrderPricingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly availability: AvailabilityService,
  ) {}

  async quote(
    items: OrderItemDto[],
    opts: { delivery?: DeliveryDto; channel: 'CATALOG' | 'BOT' | 'B2B'; priceListId?: string | null; at?: Date },
  ): Promise<Quote> {
    // Agrupa líneas repetidas (misma variante y unidad).
    const merged = new Map<string, OrderItemDto>();
    for (const i of items) {
      const key = `${i.variantId}:${i.saleUnitId ?? ''}`;
      const prev = merged.get(key);
      merged.set(key, { ...i, quantity: (prev?.quantity ?? 0) + i.quantity });
    }
    const list = [...merged.values()];
    const variantIds = [...new Set(list.map((i) => i.variantId))];
    const variants = await this.prisma.db.variant.findMany({
      where: { id: { in: variantIds }, deletedAt: null, active: true, product: { deletedAt: null } },
      select: {
        id: true,
        title: true,
        price: true,
        salePrice: true,
        saleStartsAt: true,
        saleEndsAt: true,
        cost: true,
        productId: true,
        product: { select: { name: true, taxRate: true, status: true, saleUnits: { where: { deletedAt: null }, select: { id: true, name: true, factor: true, price: true } } } },
        stockLevels: { select: { locationId: true, avgCost: true } },
      },
    });
    if (variants.length !== variantIds.length) throw new BadRequestException('Uno o más productos ya no están disponibles');
    const listPrices = opts.priceListId
      ? new Map(
          (await this.prisma.db.price.findMany({ where: { priceListId: opts.priceListId, variantId: { in: variantIds } } })).map((p) => [p.variantId, p.price]),
        )
      : new Map<string, number>();
    const vmap = new Map(variants.map((v) => [v.id, v]));
    const store = await this.availability.storeContext();
    const zone = opts.delivery?.type === 'DELIVERY' ? this.availability.findZone(store, opts.delivery) : null;
    const issues: string[] = [];
    const lines: QuoteLine[] = [];
    let preferredLocation = opts.delivery?.locationId ?? zone?.locationId ?? undefined;
    let scheduled = false;

    for (const item of list) {
      const v = vmap.get(item.variantId)!;
      const su = item.saleUnitId ? v.product.saleUnits.find((s) => s.id === item.saleUnitId) : null;
      if (item.saleUnitId && !su) throw new BadRequestException('Unidad de venta inválida');
      const factor = su?.factor ?? 1;
      const baseQuantity = item.quantity * factor;
      const unit = saleUnitPrice(unitPrice(v, listPrices.get(v.id)), su ?? null);
      const total = unit * item.quantity;
      const can = await this.availability.canSell({
        variantId: v.id,
        quantity: baseQuantity,
        channel: opts.channel,
        at: opts.at,
        locationId: preferredLocation,
      });
      // Si la sede preferida no tiene, intenta cualquier sede que sí tenga.
      const final = !can.sellable && preferredLocation && !opts.delivery?.locationId
        ? await this.availability.canSell({ variantId: v.id, quantity: baseQuantity, channel: opts.channel, at: opts.at })
        : can;
      if (final.sellable && final.locationId && !preferredLocation) preferredLocation = final.locationId;
      if (final.scheduled) scheduled = true;
      const avg = v.stockLevels.find((s) => s.locationId === (final.locationId ?? preferredLocation))?.avgCost;
      lines.push({
        variantId: v.id,
        productId: v.productId,
        productName: v.product.name,
        variantTitle: v.title,
        saleUnitId: su?.id ?? null,
        saleUnitName: su?.name ?? 'Unidad',
        factor,
        quantity: item.quantity,
        baseQuantity,
        unitPrice: unit,
        taxRate: v.product.taxRate,
        total,
        costAtSale: Number(avg ?? v.cost ?? 0) * baseQuantity,
        needsStock: final.status !== 'ON_DEMAND' && final.status !== 'PRESALE',
        available: final.sellable,
        availability: final.status,
        issue: final.sellable ? undefined : `${v.product.name}${v.title !== 'Única' ? ` (${v.title})` : ''}: ${final.reason ?? 'no disponible'}`,
      });
      if (!final.sellable) issues.push(lines[lines.length - 1].issue!);
    }

    // Todas las líneas con stock deben salir de la misma sede.
    if (preferredLocation && !issues.length) {
      const stock = await this.prisma.db.stockLevel.findMany({
        where: { locationId: preferredLocation, variantId: { in: lines.filter((l) => l.needsStock).map((l) => l.variantId) } },
        select: { variantId: true, onHand: true, reserved: true },
      });
      const smap = new Map(stock.map((s) => [s.variantId, s.onHand - s.reserved]));
      const need = new Map<string, number>();
      for (const l of lines.filter((x) => x.needsStock)) need.set(l.variantId, (need.get(l.variantId) ?? 0) + l.baseQuantity);
      for (const [vid, qty] of need) {
        if ((smap.get(vid) ?? 0) < qty) {
          const l = lines.find((x) => x.variantId === vid)!;
          l.available = false;
          l.issue = `${l.productName}: no hay suficientes unidades en la sede que atiende tu pedido`;
          issues.push(l.issue);
        }
      }
    }

    const subtotal = lines.reduce((s, l) => s + l.total, 0);
    const taxTotal = lines.reduce((s, l) => s + taxIncluded(l.total, l.taxRate), 0);
    let deliveryCost = 0;
    let pickupOnly = false;
    if (opts.delivery?.type === 'DELIVERY') {
      if (!zone) {
        pickupOnly = true;
        issues.push('Tu dirección está fuera de nuestras zonas de entrega. Puedes recoger en tienda.');
      } else {
        deliveryCost = zone.cost;
        if (subtotal < zone.minOrder) issues.push(`El pedido mínimo para ${zone.name} es ${formatCOP(zone.minOrder)}`);
      }
    }
    const total = subtotal + deliveryCost;
    if (total > LIMITS.maxOrderTotalCOP) issues.push('El total supera el máximo permitido por pedido');
    return {
      lines,
      subtotal,
      taxTotal,
      deliveryCost,
      total,
      locationId: preferredLocation ?? null,
      zoneId: zone?.id ?? null,
      scheduled,
      pickupOnly,
      minOrder: zone?.minOrder ?? 0,
      issues,
      priceListId: opts.priceListId ?? null,
    };
  }

  /** Vista pública de la cotización (sin costos). */
  static publicView(q: Quote) {
    return {
      ...q,
      lines: q.lines.map(({ costAtSale: _c, needsStock: _n, ...l }) => l),
    };
  }
}
