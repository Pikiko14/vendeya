import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { colombianHolidays } from '@vendeya/shared';
import { AuditService } from '../audit/audit.service';
import { requireMerchantId } from '../common/context';
import { CryptoService } from '../common/crypto.service';
import { allowedLocations, assertLocationAccess } from '../common/location-scope';
import { RedisService } from '../common/redis.service';
import { PlansService } from '../plans/plans.service';
import { PrismaService } from '../prisma/prisma.service';
import { RESERVED_SLUGS } from '../auth/auth.service';
import {
  ClosureDto,
  LocationDto,
  MerchantSettingsDto,
  PaymentGatewayDto,
  PaymentMethodsDto,
  SchedulesDto,
  UpdateMerchantDto,
  ZoneDto,
} from './merchants.dto';
import { isOpenAt } from './schedule.util';

export const storeCachePrefix = (merchantId: string) => `store:${merchantId}:`;

const MERCHANT_SELECT = {
  id: true,
  name: true,
  slug: true,
  legalIdType: true,
  legalId: true,
  businessType: true,
  logoKey: true,
  phone: true,
  email: true,
  whatsappPhone: true,
  city: true,
  status: true,
  onboardingStep: true,
  onboardingDone: true,
  paymentMethods: true,
  settings: true,
  customDomain: true,
  customDomainVerified: true,
  paymentGatewayEnc: true,
  createdAt: true,
} as const;

@Injectable()
export class MerchantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
    private readonly plans: PlansService,
    private readonly crypto: CryptoService,
  ) {}

  async invalidateStore() {
    const id = requireMerchantId();
    await this.redis.delPrefix(storeCachePrefix(id));
    const slug = (await this.prisma.db.merchant.findFirst({ select: { slug: true } }))?.slug;
    if (slug) await this.redis.del(`store-slug:${slug}`);
  }

  async get() {
    const m = await this.prisma.db.merchant.findFirstOrThrow({ select: MERCHANT_SELECT });
    const { paymentGatewayEnc, ...rest } = m;
    let gateway: { provider: string; publicKey: string } | null = null;
    if (paymentGatewayEnc) {
      const g = JSON.parse(this.crypto.decrypt(paymentGatewayEnc) ?? '{}');
      gateway = { provider: g.provider, publicKey: g.publicKey };
    }
    return { ...rest, paymentGateway: gateway };
  }

  async update(dto: UpdateMerchantDto) {
    const before = await this.prisma.db.merchant.findFirstOrThrow({ select: MERCHANT_SELECT });
    if (dto.slug && dto.slug !== before.slug) {
      if (RESERVED_SLUGS.has(dto.slug)) throw new BadRequestException('Esa dirección está reservada');
      const taken = await this.prisma.system.merchant.findUnique({ where: { slug: dto.slug }, select: { id: true } });
      if (taken) throw new ConflictException('Esa dirección ya está en uso');
      await this.redis.del(`store-slug:${before.slug}`);
    }
    const after = await this.prisma.db.merchant.update({ where: { id: before.id }, data: dto, select: MERCHANT_SELECT });
    await this.audit.log('merchant.update', 'Merchant', before.id, pick(before, dto), pick(after, dto));
    await this.invalidateStore();
    return this.get();
  }

  async setPaymentMethods(dto: PaymentMethodsDto) {
    const online = dto.methods.find((m) => m.code === 'ONLINE' && m.enabled);
    if (online) await this.plans.assertFeature('onlinePayments');
    const id = requireMerchantId();
    const before = await this.prisma.db.merchant.findFirstOrThrow({ select: { paymentMethods: true } });
    await this.prisma.db.merchant.update({ where: { id }, data: { paymentMethods: dto.methods as never } });
    await this.audit.log('merchant.payment_methods', 'Merchant', id, before.paymentMethods, dto.methods);
    await this.invalidateStore();
    return dto.methods;
  }

  async setSettings(dto: MerchantSettingsDto) {
    const id = requireMerchantId();
    const m = await this.prisma.db.merchant.findFirstOrThrow({ select: { settings: true } });
    const settings = { ...(m.settings as object), ...dto };
    await this.prisma.db.merchant.update({ where: { id }, data: { settings } });
    await this.audit.log('merchant.settings', 'Merchant', id, m.settings, settings);
    return settings;
  }

  async setPaymentGateway(dto: PaymentGatewayDto) {
    await this.plans.assertFeature('onlinePayments');
    if (dto.provider === 'WOMPI' && !dto.integritySecret) throw new BadRequestException('Wompi requiere el secreto de integridad');
    const id = requireMerchantId();
    await this.prisma.db.merchant.update({
      where: { id },
      data: { paymentGatewayEnc: this.crypto.encrypt(JSON.stringify(dto)) },
    });
    await this.audit.log('merchant.payment_gateway', 'Merchant', id, null, { provider: dto.provider });
    return { provider: dto.provider, publicKey: dto.publicKey };
  }

  // ───────────── Sedes ─────────────

  listLocations() {
    const allowed = allowedLocations();
    return this.prisma.db.location.findMany({
      where: { deletedAt: null, ...(allowed ? { id: { in: allowed } } : {}) },
      include: { schedules: { orderBy: [{ weekday: 'asc' }, { opensAt: 'asc' }] }, closures: { where: { endsAt: { gte: new Date() } } } },
      orderBy: { createdAt: 'asc' },
    });
  }

  async getLocation(id: string) {
    assertLocationAccess(id);
    const loc = await this.prisma.db.location.findFirst({
      where: { id, deletedAt: null },
      include: { schedules: true, closures: { where: { endsAt: { gte: new Date() } } } },
    });
    if (!loc) throw new NotFoundException('Sede no encontrada');
    return { ...loc, status: isOpenAt(loc, loc.schedules, loc.closures) };
  }

  async createLocation(dto: LocationDto) {
    await this.plans.assertLimit('locations');
    const loc = await this.prisma.db.location.create({ data: dto as never });
    await this.audit.log('location.create', 'Location', loc.id, null, loc);
    await this.invalidateStore();
    return loc;
  }

  async updateLocation(id: string, dto: Partial<LocationDto>) {
    const before = await this.getLocation(id);
    const loc = await this.prisma.db.location.update({ where: { id }, data: dto });
    await this.audit.log('location.update', 'Location', id, before, loc);
    await this.invalidateStore();
    return loc;
  }

  async deleteLocation(id: string) {
    await this.getLocation(id);
    const remaining = await this.prisma.db.location.count({ where: { deletedAt: null, id: { not: id } } });
    if (!remaining) throw new BadRequestException('Debes tener al menos una sede');
    const stock = await this.prisma.db.stockLevel.aggregate({ where: { locationId: id }, _sum: { onHand: true } });
    if ((stock._sum.onHand ?? 0) > 0) throw new BadRequestException('La sede tiene inventario. Trasládalo antes de eliminarla.');
    await this.prisma.db.location.update({ where: { id }, data: { deletedAt: new Date(), active: false } });
    await this.audit.log('location.delete', 'Location', id);
    await this.invalidateStore();
  }

  async setSchedules(locationId: string, dto: SchedulesDto) {
    await this.getLocation(locationId);
    for (const s of dto.items) if (s.closesAt <= s.opensAt) throw new BadRequestException('La hora de cierre debe ser posterior a la de apertura');
    await this.prisma.tx(async (tx) => {
      await tx.schedule.deleteMany({ where: { locationId } });
      if (dto.items.length) await tx.schedule.createMany({ data: dto.items.map((i) => ({ ...i, locationId })) as never });
    });
    await this.audit.log('location.schedules', 'Location', locationId, null, dto.items);
    await this.invalidateStore();
    return this.getLocation(locationId);
  }

  async addClosure(locationId: string, dto: ClosureDto) {
    await this.getLocation(locationId);
    if (dto.endsAt <= dto.startsAt) throw new BadRequestException('Rango de fechas inválido');
    const c = await this.prisma.db.locationClosure.create({ data: { ...dto, locationId } as never });
    await this.invalidateStore();
    return c;
  }

  async removeClosure(locationId: string, closureId: string) {
    await this.getLocation(locationId);
    await this.prisma.db.locationClosure.deleteMany({ where: { id: closureId, locationId } });
    await this.invalidateStore();
  }

  holidays(year: number) {
    return colombianHolidays(year);
  }

  // ───────────── Zonas de entrega ─────────────

  listZones() {
    return this.prisma.db.deliveryZone.findMany({ where: { deletedAt: null }, orderBy: { name: 'asc' } });
  }

  private validateZone(dto: Partial<ZoneDto>) {
    if (dto.type === 'RADIUS' && (dto.centerLat === undefined || dto.centerLng === undefined || !dto.radiusKm)) {
      throw new BadRequestException('Las zonas por radio requieren centro y radio');
    }
    if (dto.type === 'NEIGHBORHOODS' && !dto.neighborhoods?.length) {
      throw new BadRequestException('Agrega al menos un barrio');
    }
  }

  async createZone(dto: ZoneDto) {
    this.validateZone(dto);
    if (dto.locationId) await this.getLocation(dto.locationId);
    const z = await this.prisma.db.deliveryZone.create({ data: dto as never });
    await this.audit.log('zone.create', 'DeliveryZone', z.id, null, z);
    await this.invalidateStore();
    return z;
  }

  async updateZone(id: string, dto: Partial<ZoneDto>) {
    const before = await this.prisma.db.deliveryZone.findFirst({ where: { id, deletedAt: null } });
    if (!before) throw new NotFoundException('Zona no encontrada');
    this.validateZone({ ...before, ...dto } as ZoneDto);
    const z = await this.prisma.db.deliveryZone.update({ where: { id }, data: dto });
    await this.audit.log('zone.update', 'DeliveryZone', id, before, z);
    await this.invalidateStore();
    return z;
  }

  async deleteZone(id: string) {
    const z = await this.prisma.db.deliveryZone.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: new Date(), active: false } });
    if (!z.count) throw new NotFoundException('Zona no encontrada');
    await this.audit.log('zone.delete', 'DeliveryZone', id);
    await this.invalidateStore();
  }
}

function pick(obj: Record<string, unknown>, keysFrom: object) {
  return Object.fromEntries(Object.keys(keysFrom).map((k) => [k, obj[k]]));
}
