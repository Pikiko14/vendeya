import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AlertService, AuditService } from '../audit/audit.service';
import { ctx, requireMerchantId } from '../common/context';
import { EventBus } from '../common/events';
import { assertLocationAccess, locationFilter } from '../common/location-scope';
import { pageArgs, paged } from '../common/pagination';
import { RedisService } from '../common/redis.service';
import { storeCachePrefix } from '../merchants/merchants.service';
import { PlansService } from '../plans/plans.service';
import { nitDigits, SupplierDirectoryService } from '../suppliers/supplier-directory.service';
import { PrismaService, Tx } from '../prisma/prisma.service';
import {
  AdjustmentDto,
  CountCreateDto,
  CountItemsDto,
  EntryDto,
  MovementQueryDto,
  StockQueryDto,
  SupplierDto,
  TransferDto,
} from './inventory.dto';
import { StockEngine } from './stock.engine';

const VARIANT_INFO = { id: true, sku: true, title: true, barcode: true, product: { select: { id: true, name: true } } } as const;

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly engine: StockEngine,
    private readonly audit: AuditService,
    private readonly alertSvc: AlertService,
    private readonly plans: PlansService,
    private readonly redis: RedisService,
    private readonly events: EventBus,
    private readonly directory: SupplierDirectoryService,
  ) {}

  private invalidate() {
    return this.redis.delPrefix(storeCachePrefix(requireMerchantId()));
  }

  private async assertLocation(id: string) {
    assertLocationAccess(id);
    const l = await this.prisma.db.location.findFirst({ where: { id, deletedAt: null }, select: { id: true } });
    if (!l) throw new BadRequestException('Sede inválida');
  }

  private async assertVariants(ids: string[]) {
    const unique = [...new Set(ids)];
    const n = await this.prisma.db.variant.count({ where: { id: { in: unique }, deletedAt: null } });
    if (n !== unique.length) throw new BadRequestException('Producto o variante inválida');
  }

  // ───────────── Consultas ─────────────

  async stock(q: StockQueryDto) {
    if (q.locationId) assertLocationAccess(q.locationId);
    const { skip, take, page, pageSize } = pageArgs(q);
    const where: Prisma.StockLevelWhereInput = {
      ...locationFilter(),
      ...(q.locationId ? { locationId: q.locationId } : {}),
      variant: {
        deletedAt: null,
        ...(q.q
          ? { OR: [{ sku: { contains: q.q, mode: 'insensitive' } }, { barcode: q.q }, { product: { name: { contains: q.q, mode: 'insensitive' } } }] }
          : {}),
      },
    };
    if (q.lowOnly === 'true') {
      // Filtro por columna: onHand - reserved <= minStock (vía consulta parametrizada).
      const ids = await this.prisma.tx((tx) =>
        tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "StockLevel" WHERE "minStock" > 0 AND "onHand" - reserved <= "minStock"`,
      );
      where.id = { in: ids.map((r) => r.id) };
    }
    const [rows, total] = await Promise.all([
      this.prisma.db.stockLevel.findMany({
        where,
        skip,
        take,
        orderBy: { updatedAt: 'desc' },
        include: { variant: { select: VARIANT_INFO } },
      }),
      this.prisma.db.stockLevel.count({ where }),
    ]);
    const items = rows.map((r) => ({
      ...r,
      avgCost: Number(r.avgCost),
      available: r.onHand - r.reserved,
      value: Math.round(r.onHand * Number(r.avgCost)),
      low: r.minStock > 0 && r.onHand - r.reserved <= r.minStock,
    }));
    return paged(items, total, page, pageSize);
  }

  async setMinStock(variantId: string, locationId: string, minStock: number) {
    await this.assertLocation(locationId);
    await this.assertVariants([variantId]);
    await this.prisma.tx(async (tx) => {
      await this.engine.ensureLevel(tx, variantId, locationId);
      await tx.stockLevel.updateMany({ where: { variantId, locationId }, data: { minStock } });
    });
    return { variantId, locationId, minStock };
  }

  async movements(q: MovementQueryDto) {
    if (q.locationId) assertLocationAccess(q.locationId);
    const { skip, take, page, pageSize } = pageArgs(q);
    const where: Prisma.InventoryMovementWhereInput = {
      ...locationFilter(),
      ...(q.locationId ? { locationId: q.locationId } : {}),
      ...(q.variantId ? { variantId: q.variantId } : {}),
      ...(q.type ? { type: q.type } : {}),
      ...(q.from || q.to ? { createdAt: { gte: q.from, lte: q.to } } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.db.inventoryMovement.findMany({ where, skip, take, orderBy: { createdAt: 'desc' } }),
      this.prisma.db.inventoryMovement.count({ where }),
    ]);
    const variants = await this.prisma.db.variant.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.variantId))] } },
      select: VARIANT_INFO,
    });
    const vmap = new Map(variants.map((v) => [v.id, v]));
    return paged(
      rows.map((r) => ({ ...r, unitCost: r.unitCost ? Number(r.unitCost) : null, variant: vmap.get(r.variantId) })),
      total,
      page,
      pageSize,
    );
  }

  /** Búsqueda por código de barras / SKU (escáner con cámara). */
  async lookup(code: string) {
    const v = await this.prisma.db.variant.findFirst({
      where: { deletedAt: null, OR: [{ barcode: code }, { sku: code }] },
      select: { ...VARIANT_INFO, price: true, stockLevels: { where: locationFilter(), select: { locationId: true, onHand: true, reserved: true } } },
    });
    if (v) return { variant: v, saleUnit: null };
    const su = await this.prisma.db.saleUnit.findFirst({
      where: { barcode: code, deletedAt: null },
      include: { product: { select: { id: true, name: true, variants: { where: { deletedAt: null }, select: VARIANT_INFO, take: 1 } } } },
    });
    if (!su) throw new NotFoundException('Código no encontrado');
    return { variant: su.product.variants[0], saleUnit: { id: su.id, name: su.name, factor: su.factor } };
  }

  // ───────────── Proveedores ─────────────

  // Una sola lista con Compras y gastos → Proveedores (ver SupplierDirectoryService).
  async suppliers() {
    await this.directory.sync();
    const rows = await this.prisma.db.supplier.findMany({ where: { deletedAt: null }, orderBy: { name: 'asc' }, take: 500 });
    const linked = await this.prisma.db.accountingThirdParty.findMany({ where: { supplierId: { in: rows.map((r) => r.id) } }, select: { id: true, supplierId: true, regime: true } });
    const byId = new Map(linked.map((t) => [t.supplierId!, t]));
    // fiscalReady: tiene tercero contable (NIT) para usarlo en facturas de compra y retenciones.
    return rows.map((r) => ({ ...r, thirdPartyId: byId.get(r.id)?.id ?? null, fiscalReady: byId.has(r.id) }));
  }

  async createSupplier(dto: SupplierDto) {
    const nit = nitDigits(dto.nit);
    if (nit.length >= 5) {
      const dup = await this.prisma.db.accountingThirdParty.findFirst({ where: { docType: 'NIT', docNumber: nit, supplierId: { not: null } }, select: { name: true } });
      if (dup) throw new BadRequestException(`Ya tienes a ${dup.name} con ese NIT en tus proveedores.`);
    }
    const s = await this.prisma.db.supplier.create({ data: dto as never });
    await this.directory.fromSupplier(s.id);
    return s;
  }

  async updateSupplier(id: string, dto: Partial<SupplierDto>) {
    const r = await this.prisma.db.supplier.updateMany({ where: { id, deletedAt: null }, data: dto });
    if (!r.count) throw new NotFoundException('Proveedor no encontrado');
    await this.directory.fromSupplier(id);
    return this.prisma.db.supplier.findFirst({ where: { id } });
  }

  async deleteSupplier(id: string) {
    const r = await this.prisma.db.supplier.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: new Date() } });
    if (!r.count) throw new NotFoundException('Proveedor no encontrado');
    await this.directory.fromSupplier(id);
  }

  // ───────────── Entradas de mercancía ─────────────

  async createEntry(dto: EntryDto) {
    await this.assertLocation(dto.locationId);
    await this.assertVariants(dto.items.map((i) => i.variantId));
    if (dto.supplierId && !(await this.prisma.db.supplier.findFirst({ where: { id: dto.supplierId, deletedAt: null } }))) {
      throw new BadRequestException('Proveedor inválido');
    }
    const total = dto.items.reduce((s, i) => s + i.quantity * i.unitCost, 0);
    const entry = await this.prisma.tx(async (tx) => {
      const e = await tx.stockEntry.create({
        data: { locationId: dto.locationId, supplierId: dto.supplierId, reference: dto.reference, notes: dto.notes, total, userId: ctx().userId } as never,
      });
      const merchantId = requireMerchantId();
      for (const i of dto.items) {
        await tx.stockEntryItem.create({
          data: { merchantId, entryId: e.id, variantId: i.variantId, quantity: i.quantity, unitCost: i.unitCost, lot: i.lot, expiresAt: i.expiresAt } as never,
        });
        await this.engine.receive(tx, {
          variantId: i.variantId,
          locationId: dto.locationId,
          quantity: i.quantity,
          unitCost: i.unitCost,
          type: 'PURCHASE',
          referenceType: 'StockEntry',
          referenceId: e.id,
          lot: i.lot,
          lotExpiresAt: i.expiresAt,
        });
      }
      return e;
    });
    await this.audit.log('inventory.entry', 'StockEntry', entry.id, null, { locationId: dto.locationId, items: dto.items.length, total });
    this.events.emit('accounting.source', { merchantId: requireMerchantId(), sourceType: 'STOCK_ENTRY', sourceId: entry.id });
    await this.invalidate();
    return this.getEntry(entry.id);
  }

  async entries(q: { page?: number; pageSize?: number }) {
    const { skip, take, page, pageSize } = pageArgs(q);
    const where = locationFilter();
    const [items, total] = await Promise.all([
      this.prisma.db.stockEntry.findMany({ where, skip, take, orderBy: { createdAt: 'desc' }, include: { _count: { select: { items: true } } } }),
      this.prisma.db.stockEntry.count({ where }),
    ]);
    return paged(items, total, page, pageSize);
  }

  async getEntry(id: string) {
    const e = await this.prisma.db.stockEntry.findFirst({ where: { id, ...locationFilter() }, include: { items: true } });
    if (!e) throw new NotFoundException('Entrada no encontrada');
    return e;
  }

  // ───────────── Ajustes con aprobación ─────────────

  async createAdjustment(dto: AdjustmentDto) {
    await this.assertLocation(dto.locationId);
    await this.assertVariants([dto.variantId]);
    if (dto.type === 'INITIAL' && dto.quantity <= 0) throw new BadRequestException('El inventario inicial suma mercancía: escribe una cantidad positiva');
    if (dto.unitCost !== undefined && dto.quantity < 0) throw new BadRequestException('El costo por unidad solo aplica cuando entra mercancía');
    if (dto.type === 'INITIAL' && dto.unitCost === undefined) {
      // Sin costo, el inventario inicial no tendría valor en la contabilidad: se toma el del producto.
      const v = await this.prisma.db.variant.findFirst({ where: { id: dto.variantId }, select: { cost: true } });
      if (v?.cost != null) dto.unitCost = Math.round(Number(v.cost));
    }
    const merchant = await this.prisma.db.merchant.findFirstOrThrow({ select: { settings: true } });
    const threshold = Number((merchant.settings as { adjustmentApprovalThreshold?: number }).adjustmentApprovalThreshold ?? 20);
    const role = ctx().role;
    const privileged = role === 'OWNER' || role === 'ADMIN';
    const needsApproval = !privileged && Math.abs(dto.quantity) > threshold;
    const adj = await this.prisma.db.stockAdjustment.create({
      data: { ...dto, status: needsApproval ? 'PENDING' : 'APPROVED', requestedById: ctx().userId, approvedById: needsApproval ? null : ctx().userId, decidedAt: needsApproval ? null : new Date() } as never,
    });
    if (!needsApproval) await this.applyAdjustment(adj.id);
    if (Math.abs(dto.quantity) >= Math.max(threshold * 5, 100)) {
      await this.alertSvc.raise('inventory.large_adjustment', 'MEDIUM', { quantity: dto.quantity, adjustmentId: adj.id }, requireMerchantId());
    }
    await this.audit.log('inventory.adjustment', 'StockAdjustment', adj.id, null, { ...dto, status: adj.status });
    return this.prisma.db.stockAdjustment.findFirst({ where: { id: adj.id } });
  }

  private async applyAdjustment(id: string) {
    const adj = await this.prisma.db.stockAdjustment.findFirstOrThrow({ where: { id } });
    await this.prisma.tx(async (tx) => this.applyInTx(tx, adj));
    this.events.emit('accounting.source', { merchantId: requireMerchantId(), sourceType: 'STOCK_ADJUSTMENT', sourceId: id });
    await this.invalidate();
  }

  private async applyInTx(tx: Tx, adj: { id: string; variantId: string; locationId: string; quantity: number; type: string; reason: string; unitCost?: Prisma.Decimal | number | null }) {
    const ref = { referenceType: 'StockAdjustment', referenceId: adj.id, note: adj.reason };
    if (adj.quantity > 0) {
      const unitCost = adj.unitCost === null || adj.unitCost === undefined ? undefined : Number(adj.unitCost);
      await this.engine.receive(tx, { variantId: adj.variantId, locationId: adj.locationId, quantity: adj.quantity, type: adj.type, unitCost, ...ref });
    } else {
      await this.engine.issue(tx, { variantId: adj.variantId, locationId: adj.locationId, quantity: -adj.quantity, type: adj.type, ...ref });
    }
  }

  adjustments(status?: string) {
    return this.prisma.db.stockAdjustment.findMany({
      where: { ...(status ? { status } : {}), ...locationFilter() },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async decideAdjustment(id: string, approve: boolean) {
    const adj = await this.prisma.db.stockAdjustment.findFirst({ where: { id, status: 'PENDING' } });
    if (!adj) throw new NotFoundException('Ajuste pendiente no encontrado');
    if (adj.requestedById === ctx().userId && ctx().role !== 'OWNER') throw new ForbiddenException('Otra persona debe aprobar tu ajuste');
    const claimed = await this.prisma.db.stockAdjustment.updateMany({
      where: { id, status: 'PENDING' },
      data: { status: approve ? 'APPROVED' : 'REJECTED', approvedById: ctx().userId, decidedAt: new Date() },
    });
    if (claimed.count !== 1) throw new BadRequestException('El ajuste ya fue procesado');
    if (approve) await this.applyAdjustment(id);
    await this.audit.log(approve ? 'inventory.adjustment_approved' : 'inventory.adjustment_rejected', 'StockAdjustment', id);
    return this.prisma.db.stockAdjustment.findFirst({ where: { id } });
  }

  // ───────────── Traslados ─────────────

  async createTransfer(dto: TransferDto) {
    await this.plans.assertFeature('transfers');
    if (dto.fromLocationId === dto.toLocationId) throw new BadRequestException('Origen y destino deben ser distintos');
    await this.assertLocation(dto.fromLocationId);
    const dest = await this.prisma.db.location.findFirst({ where: { id: dto.toLocationId, deletedAt: null } });
    if (!dest) throw new BadRequestException('Sede destino inválida');
    await this.assertVariants(dto.items.map((i) => i.variantId));
    const t = await this.prisma.tx(async (tx) => {
      const transfer = await tx.transfer.create({
        data: { fromLocationId: dto.fromLocationId, toLocationId: dto.toLocationId, notes: dto.notes, createdById: ctx().userId } as never,
      });
      const merchantId = requireMerchantId();
      for (const i of dto.items) {
        await tx.transferItem.create({ data: { merchantId, transferId: transfer.id, variantId: i.variantId, quantity: i.quantity } as never });
        await this.engine.issue(tx, {
          variantId: i.variantId,
          locationId: dto.fromLocationId,
          quantity: i.quantity,
          type: 'TRANSFER_OUT',
          referenceType: 'Transfer',
          referenceId: transfer.id,
        });
      }
      return transfer;
    });
    await this.audit.log('inventory.transfer', 'Transfer', t.id, null, dto);
    await this.invalidate();
    return this.getTransfer(t.id);
  }

  async transfers(status?: string) {
    return this.prisma.db.transfer.findMany({
      where: { ...(status ? { status } : {}) },
      include: { items: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async getTransfer(id: string) {
    const t = await this.prisma.db.transfer.findFirst({ where: { id }, include: { items: true } });
    if (!t) throw new NotFoundException('Traslado no encontrado');
    return t;
  }

  /** Recibir: entra a destino al costo con que salió del origen. */
  async receiveTransfer(id: string) {
    const t = await this.getTransfer(id);
    assertLocationAccess(t.toLocationId);
    if (t.status !== 'IN_TRANSIT') throw new BadRequestException('El traslado no está en tránsito');
    await this.prisma.tx(async (tx) => {
      const claimed = await tx.transfer.updateMany({ where: { id, status: 'IN_TRANSIT' }, data: { status: 'RECEIVED', receivedById: ctx().userId, receivedAt: new Date() } });
      if (claimed.count !== 1) throw new BadRequestException('El traslado ya fue procesado');
      for (const i of t.items) {
        const out = await tx.inventoryMovement.findFirst({ where: { referenceId: id, variantId: i.variantId, type: 'TRANSFER_OUT' } });
        await this.engine.receive(tx, {
          variantId: i.variantId,
          locationId: t.toLocationId,
          quantity: i.quantity,
          unitCost: out?.unitCost ? Number(out.unitCost) : null,
          type: 'TRANSFER_IN',
          referenceType: 'Transfer',
          referenceId: id,
        });
      }
    });
    await this.audit.log('inventory.transfer_received', 'Transfer', id);
    await this.invalidate();
    return this.getTransfer(id);
  }

  async cancelTransfer(id: string) {
    const t = await this.getTransfer(id);
    assertLocationAccess(t.fromLocationId);
    if (t.status !== 'IN_TRANSIT') throw new BadRequestException('Solo se cancelan traslados en tránsito');
    await this.prisma.tx(async (tx) => {
      const claimed = await tx.transfer.updateMany({ where: { id, status: 'IN_TRANSIT' }, data: { status: 'CANCELLED' } });
      if (claimed.count !== 1) throw new BadRequestException('El traslado ya fue procesado');
      for (const i of t.items) {
        const out = await tx.inventoryMovement.findFirst({ where: { referenceId: id, variantId: i.variantId, type: 'TRANSFER_OUT' } });
        await this.engine.receive(tx, {
          variantId: i.variantId,
          locationId: t.fromLocationId,
          quantity: i.quantity,
          unitCost: out?.unitCost ? Number(out.unitCost) : null,
          type: 'TRANSFER_IN',
          referenceType: 'TransferCancel',
          referenceId: id,
        });
      }
    });
    await this.audit.log('inventory.transfer_cancelled', 'Transfer', id);
    await this.invalidate();
    return this.getTransfer(id);
  }

  // ───────────── Conteos ─────────────

  async createCount(dto: CountCreateDto) {
    await this.plans.assertFeature('stockCounts');
    await this.assertLocation(dto.locationId);
    const levels = await this.prisma.db.stockLevel.findMany({
      where: { locationId: dto.locationId, variant: { deletedAt: null }, ...(dto.variantIds?.length ? { variantId: { in: dto.variantIds } } : {}) },
      select: { variantId: true, onHand: true },
    });
    if (!levels.length) throw new BadRequestException('No hay productos con inventario en esa sede');
    const count = await this.prisma.tx(async (tx) => {
      const c = await tx.stockCount.create({ data: { locationId: dto.locationId, notes: dto.notes, createdById: ctx().userId } as never });
      await tx.stockCountItem.createMany({
        data: levels.map((l) => ({ countId: c.id, variantId: l.variantId, expected: l.onHand })) as never,
      });
      return c;
    });
    return this.getCount(count.id);
  }

  counts() {
    return this.prisma.db.stockCount.findMany({ where: locationFilter(), orderBy: { createdAt: 'desc' }, take: 100, include: { _count: { select: { items: true } } } });
  }

  async getCount(id: string) {
    const c = await this.prisma.db.stockCount.findFirst({ where: { id, ...locationFilter() }, include: { items: true } });
    if (!c) throw new NotFoundException('Conteo no encontrado');
    const variants = await this.prisma.db.variant.findMany({ where: { id: { in: c.items.map((i) => i.variantId) } }, select: VARIANT_INFO });
    const vmap = new Map(variants.map((v) => [v.id, v]));
    return {
      ...c,
      items: c.items.map((i) => ({ ...i, variant: vmap.get(i.variantId), difference: i.counted === null ? null : i.counted - i.expected })),
    };
  }

  async setCountItems(id: string, dto: CountItemsDto) {
    const c = await this.getCount(id);
    if (c.status !== 'OPEN') throw new BadRequestException('El conteo está cerrado');
    await this.prisma.tx(async (tx) => {
      for (const i of dto.items) await tx.stockCountItem.updateMany({ where: { countId: id, variantId: i.variantId }, data: { counted: i.counted } });
    });
    return this.getCount(id);
  }

  /** Cerrar: genera ajustes por diferencias (aprobados si quien cierra es owner/admin). */
  async closeCount(id: string) {
    const c = await this.getCount(id);
    if (c.status !== 'OPEN') throw new BadRequestException('El conteo ya está cerrado');
    const privileged = ['OWNER', 'ADMIN'].includes(ctx().role ?? '');
    const diffs = c.items.filter((i) => i.counted !== null && i.counted !== i.expected);
    const created: string[] = [];
    for (const d of diffs) {
      // La diferencia se calcula contra el físico actual (pudo haber ventas durante el conteo).
      const delta = d.counted! - d.expected;
      const adj = await this.prisma.db.stockAdjustment.create({
        data: {
          locationId: c.locationId,
          variantId: d.variantId,
          quantity: delta,
          type: 'ADJUSTMENT',
          reason: `Conteo físico ${id.slice(0, 8)}`,
          countId: id,
          status: privileged ? 'APPROVED' : 'PENDING',
          requestedById: ctx().userId,
          approvedById: privileged ? ctx().userId : null,
          decidedAt: privileged ? new Date() : null,
        } as never,
      });
      created.push(adj.id);
      if (privileged) await this.applyAdjustment(adj.id);
    }
    await this.prisma.db.stockCount.update({ where: { id }, data: { status: 'CLOSED', closedAt: new Date() } });
    await this.audit.log('inventory.count_closed', 'StockCount', id, null, { differences: diffs.length });
    return { ...(await this.getCount(id)), adjustments: created };
  }

  // ───────────── Alertas y reposición (reglas, sin IA) ─────────────

  async alerts() {
    const merchant = await this.prisma.db.merchant.findFirstOrThrow({ select: { settings: true } });
    const defaultThreshold = Number((merchant.settings as { lowStockThreshold?: number }).lowStockThreshold ?? 3);
    const since = new Date(Date.now() - 30 * 86_400_000);
    const rows = await this.prisma.tx((tx) =>
      tx.$queryRaw<Array<{ variantId: string; locationId: string; onHand: number; reserved: number; minStock: number; sold30: number | null }>>`
        SELECT s."variantId", s."locationId", s."onHand", s.reserved, s."minStock",
          (SELECT COALESCE(-SUM(m.quantity), 0)::int FROM "InventoryMovement" m
            WHERE m."variantId" = s."variantId" AND m."locationId" = s."locationId" AND m.type = 'SALE' AND m."createdAt" >= ${since}) AS sold30
        FROM "StockLevel" s JOIN "Variant" v ON v.id = s."variantId" AND v."deletedAt" IS NULL
        WHERE s."onHand" - s.reserved <= GREATEST(s."minStock", ${defaultThreshold})
        ORDER BY (s."onHand" - s.reserved) ASC LIMIT 500`,
    );
    const allowed = locationFilter().locationId as { in: string[] } | undefined;
    const filtered = allowed ? rows.filter((r) => allowed.in.includes(r.locationId)) : rows;
    const variants = await this.prisma.db.variant.findMany({ where: { id: { in: filtered.map((r) => r.variantId) } }, select: VARIANT_INFO });
    const vmap = new Map(variants.map((v) => [v.id, v]));
    return filtered.map((r) => {
      const available = r.onHand - r.reserved;
      const daily = (r.sold30 ?? 0) / 30;
      // Reposición sugerida: cubrir 14 días de venta promedio o el doble del mínimo.
      const target = Math.max(Math.ceil(daily * 14), r.minStock * 2, defaultThreshold * 2);
      return { ...r, available, variant: vmap.get(r.variantId), soldLast30: r.sold30 ?? 0, suggestedReorder: Math.max(target - available, 0), status: available <= 0 ? 'OUT' : 'LOW' };
    });
  }

  async expiringLots(days = 30) {
    return this.prisma.db.stockLot.findMany({
      where: { quantity: { gt: 0 }, expiresAt: { lte: new Date(Date.now() + days * 86_400_000) }, ...locationFilter() },
      orderBy: { expiresAt: 'asc' },
      take: 200,
    });
  }

  /** Conciliación: stock físico vs. suma del kardex. Usada por el job nocturno. */
  async reconcile() {
    return this.prisma.tx((tx) =>
      tx.$queryRaw<Array<{ variantId: string; locationId: string; onHand: number; kardex: number }>>`
        SELECT s."variantId", s."locationId", s."onHand", COALESCE(k.total, 0)::int AS kardex
        FROM "StockLevel" s
        LEFT JOIN (SELECT "variantId", "locationId", SUM(quantity) AS total FROM "InventoryMovement" GROUP BY 1, 2) k
          ON k."variantId" = s."variantId" AND k."locationId" = s."locationId"
        WHERE s."onHand" <> COALESCE(k.total, 0)`,
    );
  }
}
