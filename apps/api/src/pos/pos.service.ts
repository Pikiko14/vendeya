import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { normalizeColombianPhone, POS_CASH_DIFF_SUPERVISOR_THRESHOLD, POS_DISCOUNT_SUPERVISOR_PCT } from '@vendeya/shared';
import { createHash, randomUUID } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { ctx, requireMerchantId } from '../common/context';
import { assertLocationAccess, locationFilter } from '../common/location-scope';
import { CustomersService } from '../customers/customers.service';
import { EInvoicingService } from '../einvoicing/einvoicing.service';
import { FiscalProfileService } from '../fiscal/fiscal-profile.service';
import { PlansService } from '../plans/plans.service';
import { PrismaService } from '../prisma/prisma.service';
import { saleUnitPrice, unitPrice } from '../products/pricing';
import { processImage } from '../storage/images';
import { StorageService } from '../storage/storage.service';
import { customerCreateSchema, isSupervisorRole, posConflict, posSettingsSchema, registerCreateSchema, registerUpdateSchema } from './pos.schemas';

export type PosSettings = { discountSupervisorPct: number; defaultDocument: 'POS' | 'NONE'; receiptFooter: string; allowOversell: boolean; cashDiffSupervisorThreshold: number };

/** Cajas, configuración y catálogo offline del punto de venta. */
@Injectable()
export class PosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly plans: PlansService,
    private readonly storage: StorageService,
    private readonly einvoicing: EInvoicingService,
    private readonly customersSvc: CustomersService,
    private readonly fiscal: FiscalProfileService,
  ) {}

  /** Foto del comprobante de un movimiento de caja: mismo pipeline seguro (magic bytes + sharp, sin metadatos). */
  async uploadReceipt(file: Buffer | undefined) {
    await this.assertPlan();
    if (!file?.length) throw new BadRequestException('Adjunta una imagen');
    const img = await processImage(file, 1600);
    const key = `m/${requireMerchantId()}/pos/${randomUUID()}.webp`;
    await this.storage.put(key, img.main, 'image/webp');
    return { key, url: await this.storage.signedUrl(key, 'private') };
  }

  assertPlan() {
    return this.plans.assertFeature('pos');
  }

  // ───────────── Configuración ─────────────

  async settings(): Promise<PosSettings> {
    const m = await this.prisma.db.merchant.findFirstOrThrow({ select: { settings: true } });
    const pos = ((m.settings as { pos?: Partial<PosSettings> }).pos ?? {}) as Partial<PosSettings>;
    return {
      discountSupervisorPct: pos.discountSupervisorPct ?? POS_DISCOUNT_SUPERVISOR_PCT,
      defaultDocument: pos.defaultDocument ?? 'POS',
      receiptFooter: pos.receiptFooter ?? 'Gracias por tu compra',
      allowOversell: pos.allowOversell ?? false,
      cashDiffSupervisorThreshold: pos.cashDiffSupervisorThreshold ?? POS_CASH_DIFF_SUPERVISOR_THRESHOLD,
    };
  }

  async settingsView() {
    const [s, readiness] = await Promise.all([this.settings(), this.einvoicing.posReadiness('POS')]);
    return { ...s, einvoicingReady: readiness.ready, einvoicingIssues: readiness.issues };
  }

  async updateSettings(body: unknown) {
    const dto = posSettingsSchema.parse(body);
    const merchantId = requireMerchantId();
    const m = await this.prisma.db.merchant.findFirstOrThrow({ select: { settings: true } });
    const current = (m.settings ?? {}) as Record<string, unknown>;
    const before = (current.pos ?? {}) as Record<string, unknown>;
    const next = { ...before, ...dto };
    await this.prisma.db.merchant.update({ where: { id: merchantId }, data: { settings: { ...current, pos: next } as never } });
    await this.audit.log('pos.settings', 'Merchant', merchantId, before, next);
    return this.settingsView();
  }

  // ───────────── Cajas ─────────────

  async userNames(ids: string[]) {
    const uniq = [...new Set(ids.filter(Boolean))];
    if (!uniq.length) return new Map<string, string>();
    const users = await this.prisma.db.user.findMany({ where: { id: { in: uniq } }, select: { id: true, name: true } });
    return new Map(users.map((u) => [u.id, u.name]));
  }

  async listRegisters() {
    const role = ctx().role;
    const admin = isSupervisorRole(role);
    const rows = await this.prisma.db.cashRegister.findMany({
      where: { ...locationFilter(), ...(admin ? {} : { active: true }) },
      orderBy: [{ locationId: 'asc' }, { name: 'asc' }],
    });
    const [locations, open] = await Promise.all([
      this.prisma.db.location.findMany({ where: { id: { in: rows.map((r) => r.locationId) } }, select: { id: true, name: true } }),
      this.prisma.db.cashSession.findMany({ where: { status: 'OPEN', registerId: { in: rows.map((r) => r.id) } }, select: { id: true, clientId: true, registerId: true, userId: true, openedAt: true, deviceId: true } }),
    ]);
    const names = await this.userNames(open.map((s) => s.userId));
    const locMap = new Map(locations.map((l) => [l.id, l.name]));
    const me = ctx().userId;
    return rows.map((r) => {
      const s = open.find((x) => x.registerId === r.id);
      // Solo el dueño del turno o un supervisor ven el detalle de la sesión abierta.
      const visible = s && (admin || s.userId === me);
      return {
        id: r.id,
        name: r.name,
        locationId: r.locationId,
        locationName: locMap.get(r.locationId) ?? '',
        active: r.active,
        busy: !!s,
        openSession: visible ? { id: s.id, clientId: s.clientId, cashierName: names.get(s.userId) ?? '', openedAt: s.openedAt, deviceId: s.deviceId, mine: s.userId === me } : null,
      };
    });
  }

  async createRegister(body: unknown) {
    await this.assertPlan();
    const dto = registerCreateSchema.parse(body);
    assertLocationAccess(dto.locationId);
    const loc = await this.prisma.db.location.findFirst({ where: { id: dto.locationId, deletedAt: null } });
    if (!loc) throw new NotFoundException('Sede no encontrada');
    try {
      const r = await this.prisma.db.cashRegister.create({ data: { name: dto.name, locationId: dto.locationId } as never });
      await this.audit.log('pos.register.create', 'CashRegister', r.id, null, dto);
      return { ...r, locationName: loc.name };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') posConflict(`Ya existe una caja llamada "${dto.name}" en esta sede`, 'REGISTER_EXISTS');
      throw e;
    }
  }

  async updateRegister(id: string, body: unknown) {
    const dto = registerUpdateSchema.parse(body);
    const r = await this.prisma.db.cashRegister.findFirst({ where: { id } });
    if (!r) throw new NotFoundException('Caja no encontrada');
    assertLocationAccess(r.locationId);
    if (dto.active === false && (await this.prisma.db.cashSession.count({ where: { registerId: id, status: 'OPEN' } }))) {
      posConflict('La caja tiene un turno abierto: ciérralo antes de desactivarla', 'REGISTER_BUSY');
    }
    try {
      const updated = await this.prisma.db.cashRegister.update({ where: { id }, data: { name: dto.name, active: dto.active } });
      await this.audit.log('pos.register.update', 'CashRegister', id, { name: r.name, active: r.active }, dto);
      return updated;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') posConflict(`Ya existe una caja llamada "${dto.name}" en esta sede`, 'REGISTER_EXISTS');
      throw e;
    }
  }

  // ───────────── Catálogo offline ─────────────

  /** Precios de mostrador: lista por defecto del comercio → oferta vigente → precio base. */
  async defaultListPrices(variantIds?: string[]) {
    const list = await this.prisma.db.priceList.findFirst({ where: { isDefault: true, deletedAt: null }, select: { id: true } });
    if (!list) return new Map<string, number>();
    const prices = await this.prisma.db.price.findMany({ where: { priceListId: list.id, ...(variantIds ? { variantId: { in: variantIds } } : {}) }, select: { variantId: true, price: true } });
    return new Map(prices.map((p) => [p.variantId, p.price]));
  }

  /**
   * Instantánea del catálogo para trabajar sin conexión. Nunca incluye costos. `version` cambia solo
   * si cambian los datos (hash), para que el dispositivo descargue únicamente cuando haga falta.
   */
  async catalog(locationId: string) {
    await this.assertPlan();
    assertLocationAccess(locationId);
    const location = await this.prisma.db.location.findFirst({ where: { id: locationId, deletedAt: null }, select: { id: true, name: true } });
    if (!location) throw new NotFoundException('Sede no encontrada');
    const [products, categories, settings, readiness] = await Promise.all([
      this.prisma.db.product.findMany({
        where: { deletedAt: null },
        select: {
          id: true,
          locationIds: true,
          name: true,
          taxCode: true,
          categoryId: true,
          status: true,
          variants: { where: { deletedAt: null, active: true }, select: { id: true, sku: true, barcode: true, title: true, price: true, salePrice: true, saleStartsAt: true, saleEndsAt: true }, orderBy: { createdAt: 'asc' } },
          saleUnits: { where: { deletedAt: null }, select: { id: true, name: true, factor: true, price: true } },
          images: { select: { thumbKey: true }, orderBy: { sortOrder: 'asc' }, take: 1 },
        },
        orderBy: { name: 'asc' },
      }),
      this.prisma.db.category.findMany({ where: { deletedAt: null }, select: { id: true, name: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }),
      this.settings(),
      this.einvoicing.posReadiness('POS'),
    ]);
    const variantIds = products.flatMap((p) => p.variants.map((v) => v.id));
    const [listPrices, stock] = await Promise.all([
      this.defaultListPrices(variantIds),
      this.prisma.db.stockLevel.findMany({ where: { locationId, variantId: { in: variantIds } }, select: { variantId: true, onHand: true, reserved: true } }),
    ]);
    const smap = new Map(stock.map((s) => [s.variantId, Math.max(0, s.onHand - s.reserved)]));
    const now = new Date();
    const items = [];
    for (const p of products) {
      // Sin sedes asignadas (vacío o NULL) = se vende en todas.
      if (p.locationIds?.length && !p.locationIds.includes(locationId)) continue;
      const imageUrl = p.images[0] ? await this.storage.signedUrl(p.images[0].thumbKey, 'public') : null;
      for (const v of p.variants) {
        const price = unitPrice(v, listPrices.get(v.id), now);
        items.push({
          productId: p.id,
          variantId: v.id,
          name: p.name,
          variantTitle: v.title,
          sku: v.sku,
          barcode: v.barcode,
          price,
          saleUnits: p.saleUnits.map((su) => ({ id: su.id, name: su.name, factor: su.factor, price: saleUnitPrice(price, su) })),
          taxCode: p.taxCode,
          categoryId: p.categoryId,
          imageUrl,
          stock: smap.get(v.id) ?? 0,
          /** Bajo pedido: no controla stock (se puede vender sin existencias). */
          onDemand: p.status === 'ON_DEMAND',
        });
      }
    }
    // Impuesto a las bolsas plásticas: la caja muestra el contador solo si el comercio lo activó (datos fiscales unificados).
    const plasticBagsEnabled = (await this.fiscal.business()).plasticBagsEnabled;
    let plasticBagRate: number | null = null;
    if (plasticBagsEnabled) {
      const year = Number(new Date(now.getTime() - 5 * 3600_000).toISOString().slice(0, 4));
      const row = await this.prisma.system.taxNationalParams.findUnique({ where: { year } }).catch(() => null);
      plasticBagRate = (row?.config as { plasticBag?: { rate?: number | null } } | undefined)?.plasticBag?.rate ?? null;
    }
    const posSettings = { discountSupervisorPct: settings.discountSupervisorPct, defaultDocument: settings.defaultDocument, einvoicingReady: readiness.ready, receiptFooter: settings.receiptFooter, allowOversell: settings.allowOversell, cashDiffSupervisorThreshold: settings.cashDiffSupervisorThreshold, plasticBagsEnabled, plasticBagRate };
    const version = createHash('sha256')
      .update(JSON.stringify({ items: items.map(({ imageUrl: _i, ...x }) => x), categories, posSettings }))
      .digest('hex')
      .slice(0, 16);
    return { version, generatedAt: now.toISOString(), location, categories, products: items, settings: posSettings };
  }

  /** Búsqueda liviana de clientes para la factura de mostrador (sin datos sensibles). */
  async customers(q?: string) {
    const term = (q ?? '').trim().slice(0, 60);
    if (term.length < 2) return [];
    const digits = term.replace(/\D/g, '');
    const rows = await this.prisma.db.customer.findMany({
      where: { deletedAt: null, anonymizedAt: null, OR: [{ name: { contains: term, mode: 'insensitive' } }, ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : [])] },
      select: { id: true, name: true, phone: true, email: true },
      take: 20,
      orderBy: { name: 'asc' },
    });
    const fiscal = await this.prisma.db.customerFiscal.findMany({ where: { customerId: { in: rows.map((r) => r.id) } }, select: { customerId: true } });
    const has = new Set(fiscal.map((f) => f.customerId));
    return rows.map((r) => ({ ...r, hasFiscalData: has.has(r.id) }));
  }

  /** Alta rápida de cliente desde la caja. Si el celular ya existe, devuelve ese cliente. */
  async createCustomer(body: unknown) {
    const dto = customerCreateSchema.parse(body);
    const phone = normalizeColombianPhone(dto.phone);
    const existing = phone ? await this.prisma.db.customer.findFirst({ where: { phone, deletedAt: null, anonymizedAt: null }, select: { id: true } }) : null;
    const id = existing?.id ?? (await this.customersSvc.create({ name: dto.name, phone: dto.phone, email: dto.email, document: dto.document } as never)).id;
    const c = await this.prisma.db.customer.findFirstOrThrow({ where: { id }, select: { id: true, name: true, phone: true, email: true } });
    const fiscal = await this.prisma.db.customerFiscal.count({ where: { customerId: id } });
    return { ...c, hasFiscalData: fiscal > 0, existing: !!existing };
  }
}
