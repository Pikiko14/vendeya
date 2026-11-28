import { Injectable } from '@nestjs/common';
import { bogotaParts } from '@vendeya/shared';
import { requireMerchantId } from '../common/context';
import { RedisService } from '../common/redis.service';
import { distanceKm, isOpenAt, normalizeText } from '../merchants/schedule.util';
import { PrismaService } from '../prisma/prisma.service';

export type AvailabilityStatus = 'AVAILABLE' | 'LAST_UNITS' | 'SOLD_OUT' | 'ON_DEMAND' | 'PRESALE' | 'CLOSED' | 'UNAVAILABLE';

export type CanSellInput = {
  variantId: string;
  quantity?: number;
  channel: 'CATALOG' | 'BOT' | 'B2B';
  at?: Date;
  locationId?: string;
  zoneId?: string;
  neighborhood?: string;
  lat?: number;
  lng?: number;
};

export type CanSellResult = {
  sellable: boolean;
  status: AvailabilityStatus;
  reason?: string;
  locationId?: string;
  scheduled?: boolean;
  onDemandDays?: number | null;
  pickupOnly?: boolean;
};

type StoreContext = {
  locations: Array<{
    id: string;
    name: string;
    lat: number | null;
    lng: number | null;
    sellsToPublic: boolean;
    active: boolean;
    openOnHolidays: boolean;
    schedules: Array<{ weekday: number; opensAt: number; closesAt: number }>;
    closures: Array<{ startsAt: Date; endsAt: Date }>;
  }>;
  zones: Array<{ id: string; locationId: string | null; type: string; neighborhoods: string[]; centerLat: number | null; centerLng: number | null; radiusKm: number | null; cost: number; minOrder: number; etaMinutes: number; name: string }>;
  closedBehavior: string;
  lowStockThreshold: number;
};

/**
 * Motor de reglas de disponibilidad: "¿se puede vender X, aquí y ahora?".
 * Usado por catálogo, bot y preventa (mismas reglas para todos los canales).
 */
@Injectable()
export class AvailabilityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async storeContext(): Promise<StoreContext> {
    const merchantId = requireMerchantId();
    const ctxData = await this.redis.cached(`store:${merchantId}:availability-ctx`, 120, async () => {
      const [locations, zones, merchant] = await Promise.all([
        this.prisma.db.location.findMany({
          where: { deletedAt: null, active: true },
          select: {
            id: true,
            name: true,
            lat: true,
            lng: true,
            sellsToPublic: true,
            active: true,
            openOnHolidays: true,
            schedules: { select: { weekday: true, opensAt: true, closesAt: true } },
            closures: { where: { endsAt: { gte: new Date() } }, select: { startsAt: true, endsAt: true } },
          },
        }),
        this.prisma.db.deliveryZone.findMany({ where: { deletedAt: null, active: true } }),
        this.prisma.db.merchant.findFirstOrThrow({ select: { settings: true } }),
      ]);
      const s = merchant.settings as { closedBehavior?: string; lowStockThreshold?: number };
      return { locations, zones, closedBehavior: s.closedBehavior ?? 'SCHEDULED', lowStockThreshold: s.lowStockThreshold ?? 3 };
    });
    // Las fechas vuelven de Redis como string.
    for (const l of ctxData.locations) l.closures = l.closures.map((c) => ({ startsAt: new Date(c.startsAt), endsAt: new Date(c.endsAt) }));
    return ctxData;
  }

  /** Zona que cubre una dirección (por barrio o por radio). */
  findZone(store: StoreContext, q: { zoneId?: string; neighborhood?: string; lat?: number; lng?: number }) {
    if (q.zoneId) return store.zones.find((z) => z.id === q.zoneId) ?? null;
    if (q.neighborhood) {
      const n = normalizeText(q.neighborhood);
      const z = store.zones.find((zz) => zz.type === 'NEIGHBORHOODS' && zz.neighborhoods.some((x) => normalizeText(x) === n));
      if (z) return z;
    }
    if (q.lat !== undefined && q.lng !== undefined) {
      return (
        store.zones.find(
          (z) => z.type === 'RADIUS' && z.centerLat !== null && z.centerLng !== null && z.radiusKm !== null && distanceKm(q.lat!, q.lng!, z.centerLat, z.centerLng) <= z.radiusKm,
        ) ?? null
      );
    }
    return null;
  }

  storeOpen(store: StoreContext, at = new Date()) {
    return store.locations.some((l) => l.sellsToPublic && isOpenAt(l, l.schedules, l.closures, at).open);
  }

  async canSell(input: CanSellInput): Promise<CanSellResult> {
    const at = input.at ?? new Date();
    const qty = input.quantity ?? 1;
    const variant = await this.prisma.db.variant.findFirst({
      where: { id: input.variantId, deletedAt: null },
      select: {
        active: true,
        product: {
          select: {
            status: true,
            deletedAt: true,
            channels: true,
            availableDays: true,
            availableFrom: true,
            availableTo: true,
            locationIds: true,
            onDemandDays: true,
            presaleUntil: true,
            lowStockThreshold: true,
          },
        },
        stockLevels: { select: { locationId: true, onHand: true, reserved: true } },
      },
    });
    if (!variant || !variant.active || variant.product.deletedAt) return { sellable: false, status: 'UNAVAILABLE', reason: 'Producto no disponible' };
    const p = variant.product;
    if (p.status === 'HIDDEN') return { sellable: false, status: 'UNAVAILABLE', reason: 'Producto no disponible' };
    if (!p.channels.includes(input.channel)) return { sellable: false, status: 'UNAVAILABLE', reason: 'No disponible en este canal' };
    if (p.status === 'SOLD_OUT') return { sellable: false, status: 'SOLD_OUT', reason: 'Agotado' };

    const t = bogotaParts(at);
    if (p.availableDays.length && !p.availableDays.includes(t.weekday)) return { sellable: false, status: 'UNAVAILABLE', reason: 'No disponible hoy' };
    if (p.availableFrom !== null && p.availableTo !== null && (t.minutes < p.availableFrom || t.minutes >= p.availableTo)) {
      return { sellable: false, status: 'UNAVAILABLE', reason: 'Disponible en otro horario' };
    }

    const store = await this.storeContext();
    let candidates = store.locations.filter((l) => l.sellsToPublic || input.channel === 'B2B');
    if (p.locationIds.length) candidates = candidates.filter((l) => p.locationIds.includes(l.id));
    if (input.locationId) candidates = candidates.filter((l) => l.id === input.locationId);
    if (!candidates.length) return { sellable: false, status: 'UNAVAILABLE', reason: 'No disponible en esta sede' };

    const zone = this.findZone(store, input);
    const pickupOnly = (input.neighborhood !== undefined || input.zoneId !== undefined || input.lat !== undefined) && !zone;

    // Preventa y bajo pedido no requieren stock.
    if (p.status === 'PRESALE') {
      if (p.presaleUntil && p.presaleUntil < at) return { sellable: false, status: 'UNAVAILABLE', reason: 'La preventa terminó' };
      return { sellable: true, status: 'PRESALE', locationId: this.pickLocation(candidates, zone, input)?.id, pickupOnly };
    }
    if (p.status === 'ON_DEMAND') {
      return { sellable: true, status: 'ON_DEMAND', onDemandDays: p.onDemandDays, locationId: this.pickLocation(candidates, zone, input)?.id, pickupOnly };
    }

    const stockBy = new Map(variant.stockLevels.map((s) => [s.locationId, s.onHand - s.reserved]));
    const withStock = candidates.filter((l) => (stockBy.get(l.id) ?? 0) >= qty);
    const totalAvailable = candidates.reduce((s, l) => s + Math.max(stockBy.get(l.id) ?? 0, 0), 0);
    if (!withStock.length) return { sellable: false, status: 'SOLD_OUT', reason: totalAvailable > 0 ? 'No hay suficientes unidades' : 'Agotado' };

    const chosen = this.pickLocation(withStock, zone, input, stockBy)!;
    const open = isOpenAt(chosen, chosen.schedules, chosen.closures, at);
    const threshold = p.lowStockThreshold ?? store.lowStockThreshold;
    const status: AvailabilityStatus = totalAvailable <= threshold ? 'LAST_UNITS' : 'AVAILABLE';
    if (!open.open) {
      if (store.closedBehavior === 'SCHEDULED') return { sellable: true, status, locationId: chosen.id, scheduled: true, reason: open.reason, pickupOnly };
      return { sellable: false, status: 'CLOSED', reason: open.reason ?? 'Cerrado' };
    }
    return { sellable: true, status, locationId: chosen.id, pickupOnly };
  }

  /** Sede que atiende: la de la zona, o la más cercana, o la de más stock. */
  private pickLocation<T extends StoreContext['locations'][number]>(
    candidates: T[],
    zone: StoreContext['zones'][number] | null,
    q: { lat?: number; lng?: number },
    stockBy?: Map<string, number>,
  ): T | undefined {
    if (zone?.locationId) {
      const z = candidates.find((c) => c.id === zone.locationId);
      if (z) return z;
    }
    if (q.lat !== undefined && q.lng !== undefined) {
      const withCoords = candidates.filter((c) => c.lat !== null && c.lng !== null);
      if (withCoords.length) return withCoords.sort((a, b) => distanceKm(q.lat!, q.lng!, a.lat!, a.lng!) - distanceKm(q.lat!, q.lng!, b.lat!, b.lng!))[0];
    }
    if (stockBy) return [...candidates].sort((a, b) => (stockBy.get(b.id) ?? 0) - (stockBy.get(a.id) ?? 0))[0];
    return candidates[0];
  }

  /** Estado público agregado de un producto (nunca expone stock exacto). */
  publicStatus(
    product: { status: string; lowStockThreshold: number | null; presaleUntil: Date | null },
    available: number,
    defaultThreshold: number,
  ): AvailabilityStatus {
    if (product.status === 'PRESALE') return product.presaleUntil && product.presaleUntil < new Date() ? 'UNAVAILABLE' : 'PRESALE';
    if (product.status === 'ON_DEMAND') return 'ON_DEMAND';
    if (product.status === 'SOLD_OUT' || available <= 0) return 'SOLD_OUT';
    return available <= (product.lowStockThreshold ?? defaultThreshold) ? 'LAST_UNITS' : 'AVAILABLE';
  }
}
