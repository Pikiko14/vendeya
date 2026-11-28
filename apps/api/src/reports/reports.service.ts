import { Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { AuditService } from '../audit/audit.service';
import { requireMerchantId, runAsMerchant } from '../common/context';
import { locationFilter } from '../common/location-scope';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../common/redis.service';

const SOLD = ['CONFIRMED', 'PREPARING', 'READY', 'SHIPPED', 'DELIVERED'];
const bogotaDate = (d: Date) => new Date(d.getTime() - 5 * 3600_000).toISOString().slice(0, 10);
const dayRange = (date: string) => ({ gte: new Date(`${date}T05:00:00.000Z`), lt: new Date(new Date(`${date}T05:00:00.000Z`).getTime() + 86_400_000) });

/** Reportes: resúmenes diarios precalculados (job nocturno) + consultas agregadas. */
@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
  ) {}

  /** Precalcula DailyStats de un día (por total, sede, canal, producto y vendedor). */
  async computeDaily(date: string, persist = true) {
    const merchantId = requireMerchantId();
    const orders = await this.prisma.db.order.findMany({
      where: { status: { in: SOLD }, confirmedAt: dayRange(date) },
      select: { id: true, total: true, locationId: true, channel: true, sellerId: true, items: { select: { variantId: true, productName: true, baseQuantity: true, costAtSale: true, total: true } } },
    });
    const acc = new Map<string, { dimension: string; key: string; label: string | null; orders: number; revenue: number; cost: number; units: number }>();
    const add = (dimension: string, key: string, label: string | null, rev: number, cost: number, units: number, countOrder: boolean) => {
      const k = `${dimension}:${key}`;
      const r = acc.get(k) ?? { dimension, key, label, orders: 0, revenue: 0, cost: 0, units: 0 };
      r.revenue += rev;
      r.cost += Math.round(cost);
      r.units += units;
      if (countOrder) r.orders += 1;
      acc.set(k, r);
    };
    const products = new Map<string, string>();
    for (const o of orders) {
      const cost = o.items.reduce((s, i) => s + Number(i.costAtSale), 0);
      const units = o.items.reduce((s, i) => s + i.baseQuantity, 0);
      add('TOTAL', 'ALL', null, o.total, cost, units, true);
      add('LOCATION', o.locationId, null, o.total, cost, units, true);
      add('CHANNEL', o.channel, o.channel, o.total, cost, units, true);
      add('SELLER', o.sellerId ?? 'none', null, o.total, cost, units, true);
      for (const i of o.items) {
        const v = await this.variantProduct(i.variantId, products);
        add('PRODUCT', v ?? i.variantId, i.productName, i.total, Number(i.costAtSale), i.baseQuantity, false);
      }
    }
    const rows = [...acc.values()].map((r) => ({ ...r, merchantId, date }));
    if (!persist) return rows;
    await this.prisma.tx(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`daily:${merchantId}:${date}`}))`;
      await tx.dailyStats.deleteMany({ where: { date } });
      if (rows.length) await tx.dailyStats.createMany({ data: rows as never });
    });
    return rows;
  }

  private async variantProduct(variantId: string, cache: Map<string, string>) {
    if (cache.has(variantId)) return cache.get(variantId)!;
    const v = await this.prisma.db.variant.findFirst({ where: { id: variantId }, select: { productId: true } });
    if (v) cache.set(variantId, v.productId);
    return v?.productId;
  }

  /** Job nocturno: recalcula ayer y hoy para todos los comercios. */
  async nightlyAll() {
    const merchants = await this.prisma.system.merchant.findMany({ where: { deletedAt: null }, select: { id: true } });
    const today = bogotaDate(new Date());
    const yesterday = bogotaDate(new Date(Date.now() - 86_400_000));
    for (const m of merchants) {
      await runAsMerchant(m.id, async () => {
        await this.computeDaily(yesterday);
        await this.computeDaily(today);
      });
    }
  }

  async sales(from: string, to: string, dimension: string) {
    const today = bogotaDate(new Date());
    // Días pasados: precalculados. Hoy: calculado en memoria (un GET nunca escribe), con caché corta.
    const stored = await this.prisma.db.dailyStats.findMany({ where: { date: { gte: from, lte: to < today ? to : bogotaDate(new Date(Date.now() - 86_400_000)) }, dimension }, orderBy: { date: 'asc' } });
    const live = to >= today ? (await this.todayLive()).filter((r) => r.dimension === dimension) : [];
    const rows = [...stored, ...live];
    if (dimension === 'TOTAL') {
      return rows.map((r) => ({ date: r.date, orders: r.orders, revenue: r.revenue, cost: r.cost, margin: r.revenue - r.cost, units: r.units, avgTicket: r.orders ? Math.round(r.revenue / r.orders) : 0 }));
    }
    const grouped = new Map<string, { key: string; label: string | null; orders: number; revenue: number; cost: number; units: number }>();
    for (const r of rows) {
      const g = grouped.get(r.key) ?? { key: r.key, label: r.label, orders: 0, revenue: 0, cost: 0, units: 0 };
      g.orders += r.orders;
      g.revenue += r.revenue;
      g.cost += r.cost;
      g.units += r.units;
      grouped.set(r.key, g);
    }
    const list = [...grouped.values()].map((g) => ({ ...g, margin: g.revenue - g.cost, marginPct: g.revenue ? Math.round(((g.revenue - g.cost) / g.revenue) * 1000) / 10 : 0 }));
    if (dimension === 'LOCATION') {
      const locs = await this.prisma.db.location.findMany({ select: { id: true, name: true } });
      list.forEach((l) => (l.label = locs.find((x) => x.id === l.key)?.name ?? l.label));
    }
    if (dimension === 'SELLER') {
      const members = await this.prisma.db.membership.findMany({ include: { user: { select: { id: true, name: true } } } });
      list.forEach((l) => (l.label = l.key === 'none' ? 'Catálogo / bot' : members.find((m) => m.userId === l.key)?.user.name ?? 'Usuario'));
    }
    return list.sort((a, b) => b.revenue - a.revenue);
  }

  private todayLive() {
    const merchantId = requireMerchantId();
    return this.redis.cached(`report-today:${merchantId}`, 20, () => this.computeDaily(bogotaDate(new Date()), false));
  }

  async noMovement(days: number) {
    const since = new Date(Date.now() - days * 86_400_000);
    const rows = await this.prisma.tx((tx) =>
      tx.$queryRaw<Array<{ id: string; name: string; onHand: number; value: number }>>`
        SELECT p.id, p.name, COALESCE(SUM(s."onHand"), 0)::int AS "onHand", COALESCE(SUM(s."onHand" * s."avgCost"), 0)::float AS value
        FROM "Product" p
        JOIN "Variant" v ON v."productId" = p.id AND v."deletedAt" IS NULL
        LEFT JOIN "StockLevel" s ON s."variantId" = v.id
        WHERE p."deletedAt" IS NULL AND NOT EXISTS (
          SELECT 1 FROM "InventoryMovement" m WHERE m."variantId" = v.id AND m.type = 'SALE' AND m."createdAt" >= ${since})
        GROUP BY p.id, p.name ORDER BY value DESC LIMIT 100`,
    );
    return rows.map((r) => ({ ...r, value: Math.round(r.value) }));
  }

  async valuation() {
    const levels = await this.prisma.db.stockLevel.findMany({ where: { ...locationFilter(), variant: { deletedAt: null } }, select: { locationId: true, onHand: true, avgCost: true } });
    const locs = await this.prisma.db.location.findMany({ where: { deletedAt: null }, select: { id: true, name: true } });
    const by = new Map<string, { locationId: string; name: string; units: number; value: number }>();
    for (const l of levels) {
      const r = by.get(l.locationId) ?? { locationId: l.locationId, name: locs.find((x) => x.id === l.locationId)?.name ?? '—', units: 0, value: 0 };
      r.units += l.onHand;
      r.value += l.onHand * Number(l.avgCost);
      by.set(l.locationId, r);
    }
    const list = [...by.values()].map((r) => ({ ...r, value: Math.round(r.value) }));
    return { locations: list, totalValue: list.reduce((s, r) => s + r.value, 0), totalUnits: list.reduce((s, r) => s + r.units, 0) };
  }

  async funnel(from: string, to: string) {
    const rows = await this.prisma.db.funnelDaily.findMany({ where: { date: { gte: from, lte: to } } });
    const orders = await this.prisma.db.order.count({ where: { channel: 'CATALOG', createdAt: { gte: new Date(`${from}T05:00:00Z`), lt: new Date(new Date(`${to}T05:00:00Z`).getTime() + 86_400_000) } } });
    const sum = (k: 'visits' | 'carts' | 'checkouts') => rows.reduce((s, r) => s + r[k], 0);
    const visits = sum('visits');
    return { visits, carts: sum('carts'), checkouts: sum('checkouts'), orders, conversionPct: visits ? Math.round((orders / visits) * 1000) / 10 : 0 };
  }

  async campaigns() {
    const list = await this.prisma.db.campaign.findMany({ where: { status: { in: ['SENT', 'SENDING'] } }, orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, name: true, recipientsCount: true, estimatedCost: true, sentAt: true } });
    const stats = await this.prisma.db.campaignRecipient.groupBy({ by: ['campaignId', 'status'], where: { campaignId: { in: list.map((c) => c.id) } }, _count: { _all: true } });
    return list.map((c) => ({ ...c, byStatus: Object.fromEntries(stats.filter((s) => s.campaignId === c.id).map((s) => [s.status, s._count._all])) }));
  }

  /** KPIs del inicio del panel. */
  async dashboard() {
    const today = bogotaDate(new Date());
    const range = dayRange(today);
    const [salesToday, pending, openChats, lowStock, ordersToday] = await Promise.all([
      this.prisma.db.order.aggregate({ where: { ...locationFilter(), status: { in: SOLD }, confirmedAt: range }, _sum: { total: true }, _count: { _all: true } }),
      this.prisma.db.order.count({ where: { ...locationFilter(), status: 'PENDING' } }),
      this.prisma.db.conversation.count({ where: { status: 'OPEN', botActive: false } }),
      this.prisma.tx((tx) => tx.$queryRaw<Array<{ n: number }>>`SELECT COUNT(*)::int AS n FROM "StockLevel" WHERE "minStock" > 0 AND "onHand" - reserved <= "minStock"`),
      this.prisma.db.order.count({ where: { ...locationFilter(), createdAt: range } }),
    ]);
    const last7 = await this.sales(bogotaDate(new Date(Date.now() - 6 * 86_400_000)), today, 'TOTAL');
    return {
      salesToday: salesToday._sum.total ?? 0,
      confirmedToday: salesToday._count._all,
      ordersToday,
      pendingOrders: pending,
      openConversations: openChats,
      lowStockItems: lowStock[0]?.n ?? 0,
      last7Days: last7,
    };
  }

  async exportExcel(title: string, rows: Array<Record<string, unknown>>) {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(title.slice(0, 30));
    if (rows.length) {
      ws.addRow(Object.keys(rows[0])).font = { bold: true };
      for (const r of rows) ws.addRow(Object.values(r).map((v) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v)));
    }
    ws.columns.forEach((c) => (c.width = 18));
    await this.audit.log('report.export', 'Report', null, null, { title, rows: rows.length });
    return Buffer.from(await wb.xlsx.writeBuffer());
  }
}
