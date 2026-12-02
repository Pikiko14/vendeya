import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type AccountingAccount } from '@prisma/client';
import { ACCOUNTING_CSV_COLUMNS, ACCOUNTING_MESSAGES, balanceByNature, formatCOP, voucherDisplayNumber, type AccountNature, type VoucherType } from '@vendeya/shared';
import ExcelJS from 'exceljs';
import { requireMerchantId } from '../common/context';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { payablesSnapshot, unlinkedEntriesCount } from './accounting-purchases.plans';
import { AccountingSetupService } from './accounting-setup.service';
import { bogotaDay, csvCell, dayRange, monthName, normalizePeriod, periodRange, safeCell } from './accounting.util';

type Sums = { debit: number; credit: number };

export type SummaryItem = { kind: string; message: string; action: { label: string; to: string } };

/**
 * Pendientes que otros módulos agregan al inicio contable (p. ej. vencimientos de Impuestos), sin crear
 * dependencias circulares: cada módulo registra su función al iniciar.
 */
@Injectable()
export class AccountingSummaryHooks {
  private readonly hooks: Array<() => Promise<SummaryItem[]>> = [];
  register(fn: () => Promise<SummaryItem[]>) {
    this.hooks.push(fn);
  }
  async items(): Promise<SummaryItem[]> {
    const out: SummaryItem[] = [];
    for (const h of this.hooks) out.push(...(await h().catch(() => [])));
    return out;
  }
}
type EntryRow = {
  id: string;
  voucherId: string;
  lineNo: number;
  accountId: string;
  thirdPartyId: string | null;
  costCenterId: string | null;
  debit: number;
  credit: number;
  description: string | null;
  date: Date;
  vType: string;
  vNumber: number | null;
  vDescription: string;
};

/** Consultas: inicio, libro diario, mayor, auxiliar por tercero, balance de prueba y exportaciones. */
@Injectable()
export class AccountingReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly setup: AccountingSetupService,
    private readonly hooks: AccountingSummaryHooks,
  ) {}

  private read<T>(fn: (tx: Tx) => Promise<T>) {
    return this.prisma.tx(fn, { timeout: 60_000 });
  }

  /** Sumas por cuenta de los comprobantes contabilizados en un rango (fin exclusivo). */
  private async sums(tx: Tx, f: { gte?: Date; lt: Date; costCenterId?: string; thirdPartyId?: string }) {
    const m = requireMerchantId();
    const rows = await tx.$queryRaw<Array<{ accountId: string; d: bigint; c: bigint }>>`
      SELECT e."accountId", coalesce(sum(e.debit), 0)::bigint AS d, coalesce(sum(e.credit), 0)::bigint AS c
      FROM "AccountingEntry" e JOIN "AccountingVoucher" v ON v.id = e."voucherId"
      WHERE e."merchantId" = ${m}::uuid AND v.status = 'POSTED' AND e.date < ${f.lt}
        ${f.gte ? Prisma.sql`AND e.date >= ${f.gte}` : Prisma.empty}
        ${f.costCenterId ? Prisma.sql`AND e."costCenterId" = ${f.costCenterId}::uuid` : Prisma.empty}
        ${f.thirdPartyId ? Prisma.sql`AND e."thirdPartyId" = ${f.thirdPartyId}::uuid` : Prisma.empty}
      GROUP BY e."accountId"`;
    return new Map<string, Sums>(rows.map((r) => [r.accountId, { debit: Number(r.d), credit: Number(r.c) }]));
  }

  private async entries(tx: Tx, f: { gte: Date; lt: Date; accountIds?: string[]; thirdPartyId?: string; limit?: number }): Promise<EntryRow[]> {
    const m = requireMerchantId();
    return tx.$queryRaw<EntryRow[]>`
      SELECT e.id, e."voucherId", e."lineNo", e."accountId", e."thirdPartyId", e."costCenterId", e.debit, e.credit, e.description, e.date,
             v.type AS "vType", v.number AS "vNumber", v.description AS "vDescription"
      FROM "AccountingEntry" e JOIN "AccountingVoucher" v ON v.id = e."voucherId"
      WHERE e."merchantId" = ${m}::uuid AND v.status = 'POSTED' AND e.date >= ${f.gte} AND e.date < ${f.lt}
        ${f.accountIds ? Prisma.sql`AND e."accountId" = ANY(${f.accountIds}::uuid[])` : Prisma.empty}
        ${f.thirdPartyId ? Prisma.sql`AND e."thirdPartyId" = ${f.thirdPartyId}::uuid` : Prisma.empty}
      ORDER BY e.date ASC, v.type ASC, v.number ASC, e."lineNo" ASC
      LIMIT ${f.limit ?? 20_000}`;
  }

  private async names(tx: Tx, rows: EntryRow[]) {
    const tpIds = [...new Set(rows.map((r) => r.thirdPartyId).filter((x): x is string => !!x))];
    const ccIds = [...new Set(rows.map((r) => r.costCenterId).filter((x): x is string => !!x))];
    const [accounts, tps, ccs] = await Promise.all([
      tx.accountingAccount.findMany(),
      tpIds.length ? tx.accountingThirdParty.findMany({ where: { id: { in: tpIds } }, select: { id: true, name: true, docNumber: true } }) : [],
      ccIds.length ? tx.accountingCostCenter.findMany({ where: { id: { in: ccIds } }, select: { id: true, code: true, name: true } }) : [],
    ]);
    return { accounts: new Map(accounts.map((a) => [a.id, a])), tps: new Map(tps.map((t) => [t.id, t])), ccs: new Map(ccs.map((c) => [c.id, c])) };
  }

  // ───────────── Inicio ─────────────

  async summary(monthParam?: string) {
    const month = monthParam ? normalizePeriod(monthParam) : bogotaDay(new Date()).slice(0, 7);
    const r = periodRange(month);
    const settings = await this.setup.settingsRow();
    const configured = !!settings?.configured;
    const data = await this.read(async (tx) => {
      const [inMonth, toDate, accounts, pendingCount, drafts, adjCost, bySource, spent, supplierPayables, unlinkedEntries] = await Promise.all([
        this.sums(tx, { gte: r.gte, lt: r.lt }),
        this.sums(tx, { lt: r.lt }),
        tx.accountingAccount.findMany({ select: { id: true, code: true, name: true, friendlyName: true } }),
        tx.accountingSourceLog.count({ where: { status: 'PENDING' } }),
        tx.accountingVoucher.count({ where: { status: 'DRAFT' } }),
        this.inventoryAdjustmentCost(tx, r),
        this.salesBySource(tx, r),
        this.spent(tx, r),
        payablesSnapshot(tx),
        configured ? unlinkedEntriesCount(tx) : Promise.resolve(0),
      ]);
      const code = new Map(accounts.map((a) => [a.id, a.code]));
      const byId = new Map(accounts.map((a) => [a.id, a]));
      const net = (map: Map<string, Sums>, prefix: string, nature: AccountNature) => {
        let t = 0;
        for (const [id, s] of map) if (code.get(id)?.startsWith(prefix)) t += balanceByNature(nature, s.debit, s.credit);
        return t;
      };
      const sales = net(inMonth, '41', 'CREDIT');
      const otherIncome = net(inMonth, '42', 'CREDIT');
      const costOfSales = net(inMonth, '6', 'DEBIT') + net(inMonth, '7', 'DEBIT');
      const expenses = net(inMonth, '5', 'DEBIT');
      const iva = net(inMonth, '240801', 'CREDIT');
      const inc = net(inMonth, '249505', 'CREDIT');
      // Otros ingresos y gastos, una línea por cuenta (con enlace a sus movimientos del mes).
      const from = bogotaDay(r.gte);
      const to = bogotaDay(new Date(r.lt.getTime() - 1));
      const others: Array<{ accountId: string; code: string; name: string; friendlyName: string; kind: 'INCOME' | 'EXPENSE'; amount: number; to: string }> = [];
      for (const [id, sm] of inMonth) {
        const a = byId.get(id);
        if (!a) continue;
        const income = a.code.startsWith('42');
        if (!income && !a.code.startsWith('5')) continue;
        const amount = balanceByNature(income ? 'CREDIT' : 'DEBIT', sm.debit, sm.credit);
        if (!amount) continue;
        others.push({ accountId: id, code: a.code, name: a.name, friendlyName: a.friendlyName ?? a.name, kind: income ? 'INCOME' : 'EXPENSE', amount, to: `/contabilidad/informes?vista=mayor&cuenta=${a.code}&desde=${from}&hasta=${to}` });
      }
      others.sort((x, y) => (x.kind === y.kind ? Math.abs(y.amount) - Math.abs(x.amount) : x.kind === 'INCOME' ? -1 : 1));
      const prev = month.endsWith('-01') ? `${Number(month.slice(0, 4)) - 1}-12` : `${month.slice(0, 4)}-${String(Number(month.slice(5, 7)) - 1).padStart(2, '0')}`;
      const [prevPeriod, prevVouchers] = await Promise.all([
        tx.accountingPeriod.findFirst({ where: { period: prev } }),
        tx.accountingVoucher.count({ where: { period: prev, status: 'POSTED' } }),
      ]);
      return {
        sales,
        iva,
        inc,
        costOfSales,
        adjCost,
        bySource,
        others,
        from,
        to,
        grossProfit: sales - costOfSales,
        expenses,
        otherIncome,
        profit: sales - costOfSales - expenses + otherIncome,
        cash: net(toDate, '1105', 'DEBIT'),
        banks: net(toDate, '1110', 'DEBIT') + net(toDate, '1120', 'DEBIT'),
        receivables: net(toDate, '1305', 'DEBIT'),
        payables: net(toDate, '22', 'CREDIT'),
        pendingCount,
        drafts,
        prev,
        prevOpenWithVouchers: prevVouchers > 0 && prevPeriod?.status !== 'CLOSED',
        spent,
        supplierPayables,
        unlinkedEntries,
      };
    });
    const items: Array<{ kind: string; message: string; action: { label: string; to: string } }> = [];
    if (!configured) items.push({ kind: 'SETUP', message: ACCOUNTING_MESSAGES.NOT_CONFIGURED, action: { label: 'Configurar ahora', to: '/contabilidad/configuracion' } });
    if (data.pendingCount)
      items.push({
        kind: 'PENDING_POSTINGS',
        message: `${data.pendingCount === 1 ? 'Hay 1 movimiento que no se pudo' : `Hay ${data.pendingCount} movimientos que no se pudieron`} contabilizar solo${data.pendingCount === 1 ? '' : 's'}. Revisa el motivo y reintenta.`,
        action: { label: 'Revisar pendientes', to: '/contabilidad/pendientes' },
      });
    if (data.drafts) items.push({ kind: 'DRAFT_VOUCHERS', message: `Tienes ${data.drafts} movimiento(s) en borrador que aún no cuentan en tus informes.`, action: { label: 'Ver borradores', to: '/contabilidad/comprobantes?status=DRAFT' } });
    if (data.prevOpenWithVouchers) items.push({ kind: 'CLOSE_PERIOD', message: `El mes de ${monthName(data.prev)} sigue abierto. Ciérralo cuando tu contador lo revise para que nadie lo cambie por error.`, action: { label: 'Ir a cierres', to: '/contabilidad/periodos' } });
    if (data.supplierPayables.dueThisWeek > 0)
      items.push({ kind: 'PAYABLES_DUE', message: `Tienes ${formatCOP(data.supplierPayables.dueThisWeek)} por pagar a proveedores que vence esta semana.`, action: { label: 'Ver cuentas por pagar', to: '/compras/por-pagar' } });
    if (data.supplierPayables.overdue > 0)
      items.push({ kind: 'PAYABLES_OVERDUE', message: `Tienes ${formatCOP(data.supplierPayables.overdue)} vencido con proveedores. Págalo o acuerda una nueva fecha.`, action: { label: 'Ver vencidas', to: '/compras/por-pagar?estado=vencidas' } });
    if (data.unlinkedEntries > 0)
      items.push({
        kind: 'UNLINKED_ENTRIES',
        message: `${data.unlinkedEntries === 1 ? 'Hay 1 entrada de mercancía' : `Hay ${data.unlinkedEntries} entradas de mercancía`} contabilizada${data.unlinkedEntries === 1 ? '' : 's'} sin factura de compra. Conviértela${data.unlinkedEntries === 1 ? '' : 's'} en factura para registrar el IVA, las retenciones y lo que debes al proveedor.`,
        action: { label: 'Convertir en factura', to: '/compras/entradas-sin-factura' },
      });
    if (configured) items.push(...(await this.hooks.items()));
    if (data.cash < 0) items.push({ kind: 'NEGATIVE_CASH', message: 'Tu efectivo quedó en negativo: puede faltar registrar una entrada de dinero o una base de caja.', action: { label: 'Ver movimientos de caja', to: '/contabilidad/informes?vista=mayor&cuenta=1105' } });
    return {
      month,
      monthLabel: monthName(month),
      configured,
      sales: data.sales,
      /** Lo que recibiste: ventas sin IVA + IVA + INC (cuadra con el total de los pedidos). */
      salesWithTax: data.sales + data.iva + data.inc,
      salesTaxes: { iva: data.iva, inc: data.inc },
      /** De dónde salen las ventas con impuestos (para cuadrarlas con pedidos y facturas). */
      salesBreakdown: data.bySource,
      costOfSales: data.costOfSales,
      /** De ese costo, cuánto viene de ajustes de inventario (negativo = sobrantes que lo bajaron). */
      costBreakdown: { merchandise: data.costOfSales - data.adjCost, inventoryAdjustments: data.adjCost },
      /** Ganancia de tus ventas: ventas sin IVA − costo de lo vendido (con los ajustes de inventario). */
      salesProfit: data.sales - data.costOfSales,
      otherLines: data.others,
      links: {
        sales: `/contabilidad/movimientos?type=SALE&from=${data.from}&to=${data.to}`,
        cost: `/contabilidad/informes?vista=mayor&cuenta=61359501&desde=${data.from}&hasta=${data.to}`,
        adjustments: `/contabilidad/movimientos?type=ADJUSTMENT&from=${data.from}&to=${data.to}`,
      },
      grossProfit: data.grossProfit,
      expenses: data.expenses,
      otherIncome: data.otherIncome,
      profit: data.profit,
      cash: data.cash,
      banks: data.banks,
      receivables: data.receivables,
      payables: data.payables,
      /**
       * Lo que gastaste en el mes (con IVA, según la fecha del documento): gastos registrados, servicios y
       * gastos incluidos en facturas de compra (líneas que no son mercancía) y gastos de caja menor. No
       * incluye la mercancía para vender (eso es inventario) ni descuenta notas crédito.
       */
      spent: data.spent.total,
      spentBreakdown: data.spent,
      /** Cuentas por pagar a proveedores (saldo de facturas y gastos a crédito) con lo que vence esta semana y lo vencido. */
      payablesDetail: { total: data.supplierPayables.total, dueThisWeek: data.supplierPayables.dueThisWeek, overdue: data.supplierPayables.overdue, link: '/compras/por-pagar' },
      pending: { count: items.length, postings: data.pendingCount, items },
    };
  }

  /** Gasto del mes desde Compras (ver `spent` en el resumen). */
  private async spent(tx: Tx, r: { gte: Date; lt: Date }) {
    const m = requireMerchantId();
    const [row] = await tx.$queryRaw<Array<{ expenses: bigint; services: bigint; petty: bigint }>>`
      SELECT
        (SELECT coalesce(sum(total), 0) FROM "PurchaseInvoice" WHERE "merchantId" = ${m}::uuid AND type = 'EXPENSE' AND status <> 'VOIDED' AND "issueDate" >= ${r.gte} AND "issueDate" < ${r.lt})::bigint AS expenses,
        (SELECT coalesce(sum(l.total), 0) FROM "PurchaseInvoiceLine" l JOIN "PurchaseInvoice" p ON p.id = l."invoiceId"
          WHERE p."merchantId" = ${m}::uuid AND p.type = 'INVOICE' AND p.status <> 'VOIDED' AND l."variantId" IS NULL AND p."issueDate" >= ${r.gte} AND p."issueDate" < ${r.lt})::bigint AS services,
        (SELECT coalesce(sum(amount), 0) FROM "PettyCashMovement" WHERE "merchantId" = ${m}::uuid AND type = 'EXPENSE' AND date >= ${r.gte} AND date < ${r.lt})::bigint AS petty`;
    const expenses = Number(row?.expenses ?? 0);
    const services = Number(row?.services ?? 0);
    const pettyCash = Number(row?.petty ?? 0);
    return { total: expenses + services + pettyCash, expenses, services, pettyCash, link: '/compras/gastos' };
  }

  /**
   * Ventas con impuestos del rango según su origen: pedidos y ventas POS (por la fecha en que se pagan o
   * entregan), facturas electrónicas directas (sin pedido), devoluciones/anulaciones/notas crédito
   * (negativo) y movimientos manuales. La suma es igual a las ventas con impuestos del resumen.
   */
  private async salesBySource(tx: Tx, r: { gte: Date; lt: Date }) {
    const m = requireMerchantId();
    const rows = await tx.$queryRaw<Array<{ k: string; t: bigint | null }>>`
      SELECT CASE
               WHEN v."reversalOfId" IS NOT NULL OR v."sourceKind" IN ('REVERSAL', 'CREDIT_NOTE') THEN 'returns'
               WHEN v."sourceType" = 'ORDER' THEN 'orders'
               WHEN v."sourceType" = 'EDOC' THEN 'invoices'
               ELSE 'other'
             END AS k,
             coalesce(sum(e.credit - e.debit), 0)::bigint AS t
      FROM "AccountingEntry" e
      JOIN "AccountingVoucher" v ON v.id = e."voucherId"
      JOIN "AccountingAccount" a ON a.id = e."accountId"
      WHERE e."merchantId" = ${m}::uuid AND v.status = 'POSTED' AND e.date >= ${r.gte} AND e.date < ${r.lt}
        AND (a.code LIKE '41%' OR a.code LIKE '240801%' OR a.code LIKE '249505%')
      GROUP BY 1`;
    const out = { orders: 0, invoices: 0, returns: 0, other: 0 };
    for (const row of rows) out[row.k as keyof typeof out] = Number(row.t ?? 0);
    return out;
  }

  /** Parte del costo de ventas (clases 6 y 7) que viene de ajustes de inventario en el rango. */
  private async inventoryAdjustmentCost(tx: Tx, r: { gte: Date; lt: Date }) {
    const m = requireMerchantId();
    const [row] = await tx.$queryRaw<Array<{ t: bigint | null }>>`
      SELECT coalesce(sum(e.debit - e.credit), 0)::bigint AS t
      FROM "AccountingEntry" e
      JOIN "AccountingVoucher" v ON v.id = e."voucherId"
      JOIN "AccountingAccount" a ON a.id = e."accountId"
      WHERE e."merchantId" = ${m}::uuid AND v.status = 'POSTED' AND v."sourceType" = 'STOCK_ADJUSTMENT'
        AND e.date >= ${r.gte} AND e.date < ${r.lt} AND (a.code LIKE '6%' OR a.code LIKE '7%')`;
    return Number(row?.t ?? 0);
  }

  // ───────────── Libro diario ─────────────

  async journal(q: { from?: string; to?: string }) {
    const r = dayRange(q.from, q.to);
    return this.read(async (tx) => {
      const rows = await this.entries(tx, { gte: r.gte, lt: r.lt });
      const n = await this.names(tx, rows);
      const vouchers: Array<{ id: string; displayNumber: string; type: string; date: string; description: string; totalDebit: number; totalCredit: number; lines: unknown[] }> = [];
      const byId = new Map<string, (typeof vouchers)[number]>();
      for (const e of rows) {
        let v = byId.get(e.voucherId);
        if (!v) {
          v = { id: e.voucherId, displayNumber: voucherDisplayNumber(e.vType as VoucherType, e.vNumber), type: e.vType, date: bogotaDay(e.date), description: e.vDescription, totalDebit: 0, totalCredit: 0, lines: [] };
          byId.set(e.voucherId, v);
          vouchers.push(v);
        }
        v.totalDebit += e.debit;
        v.totalCredit += e.credit;
        v.lines.push(this.lineView(e, n));
      }
      const totals = vouchers.reduce((s, v) => ({ debit: s.debit + v.totalDebit, credit: s.credit + v.totalCredit }), { debit: 0, credit: 0 });
      return { from: r.from, to: r.to, vouchers, totals };
    });
  }

  private lineView(e: EntryRow, n: Awaited<ReturnType<AccountingReportsService['names']>>) {
    const a = n.accounts.get(e.accountId);
    const t = e.thirdPartyId ? n.tps.get(e.thirdPartyId) : undefined;
    const c = e.costCenterId ? n.ccs.get(e.costCenterId) : undefined;
    return {
      date: bogotaDay(e.date),
      voucherId: e.voucherId,
      voucher: voucherDisplayNumber(e.vType as VoucherType, e.vNumber),
      voucherDescription: e.vDescription,
      accountId: e.accountId,
      accountCode: a?.code ?? '',
      accountName: a?.name ?? '',
      friendlyName: a?.friendlyName ?? a?.name ?? '',
      thirdPartyId: e.thirdPartyId,
      thirdPartyName: t?.name ?? null,
      thirdPartyDocument: t?.docNumber ?? null,
      costCenterCode: c?.code ?? null,
      costCenterName: c?.name ?? null,
      debit: e.debit,
      credit: e.credit,
      description: e.description,
    };
  }

  // ───────────── Mayor por cuenta ─────────────

  async ledger(q: { accountId?: string; from?: string; to?: string }) {
    if (!q.accountId || !/^[0-9a-f-]{36}$/i.test(q.accountId)) throw new BadRequestException({ message: 'Elige una cuenta', code: 'ACCOUNT_REQUIRED' });
    const r = dayRange(q.from, q.to);
    return this.read(async (tx) => {
      const account = await tx.accountingAccount.findFirst({ where: { id: q.accountId } });
      if (!account) throw new NotFoundException({ message: 'Cuenta no encontrada', code: 'ACCOUNT_NOT_FOUND' });
      const ids = account.postable ? [account.id] : (await tx.accountingAccount.findMany({ where: { postable: true, code: { startsWith: account.code } }, select: { id: true } })).map((a) => a.id);
      const before = await this.sums(tx, { lt: r.gte });
      let od = 0;
      let oc = 0;
      for (const id of ids) {
        const s = before.get(id);
        if (s) {
          od += s.debit;
          oc += s.credit;
        }
      }
      const nature = account.nature as AccountNature;
      const opening = balanceByNature(nature, od, oc);
      const rows = ids.length ? await this.entries(tx, { gte: r.gte, lt: r.lt, accountIds: ids }) : [];
      const n = await this.names(tx, rows);
      let balance = opening;
      const movements = rows.map((e) => {
        balance += balanceByNature(nature, e.debit, e.credit);
        return { ...this.lineView(e, n), balance };
      });
      const totals = rows.reduce((s, e) => ({ debit: s.debit + e.debit, credit: s.credit + e.credit }), { debit: 0, credit: 0 });
      return { account: this.setup.accountView(account, rows.length > 0), from: r.from, to: r.to, opening, movements, totals, closing: balance };
    });
  }

  // ───────────── Auxiliar por tercero ─────────────

  async thirdParty(q: { thirdPartyId?: string; from?: string; to?: string }) {
    if (!q.thirdPartyId || !/^[0-9a-f-]{36}$/i.test(q.thirdPartyId)) throw new BadRequestException({ message: 'Elige un tercero', code: 'THIRD_PARTY_REQUIRED' });
    const r = dayRange(q.from, q.to);
    return this.read(async (tx) => {
      const tp = await tx.accountingThirdParty.findFirst({ where: { id: q.thirdPartyId } });
      if (!tp) throw new NotFoundException({ message: 'Tercero no encontrado', code: 'THIRD_PARTY_NOT_FOUND' });
      const before = await this.sums(tx, { lt: r.gte, thirdPartyId: tp.id });
      const rows = await this.entries(tx, { gte: r.gte, lt: r.lt, thirdPartyId: tp.id });
      const n = await this.names(tx, rows);
      const accIds = new Set([...before.keys(), ...rows.map((e) => e.accountId)]);
      const byAccount = [...accIds].map((id) => {
        const a = n.accounts.get(id)!;
        const o = before.get(id) ?? { debit: 0, credit: 0 };
        const mv = rows.filter((e) => e.accountId === id).reduce((s, e) => ({ debit: s.debit + e.debit, credit: s.credit + e.credit }), { debit: 0, credit: 0 });
        const nature = a.nature as AccountNature;
        const opening = balanceByNature(nature, o.debit, o.credit);
        return { accountId: id, code: a.code, name: a.name, friendlyName: a.friendlyName ?? a.name, nature, opening, debit: mv.debit, credit: mv.credit, closing: opening + balanceByNature(nature, mv.debit, mv.credit) };
      }).sort((a, b) => a.code.localeCompare(b.code));
      const movements = rows.map((e) => this.lineView(e, n));
      return { thirdParty: this.setup.thirdPartyView(tp), from: r.from, to: r.to, byAccount, movements, totals: rows.reduce((s, e) => ({ debit: s.debit + e.debit, credit: s.credit + e.credit }), { debit: 0, credit: 0 }) };
    });
  }

  // ───────────── Balance de prueba ─────────────

  async trialBalance(q: { period?: string; costCenterId?: string }) {
    const period = q.period ? normalizePeriod(q.period) : bogotaDay(new Date()).slice(0, 7);
    const costCenterId = q.costCenterId && /^[0-9a-f-]{36}$/i.test(q.costCenterId) ? q.costCenterId : undefined;
    const r = periodRange(period);
    return this.read(async (tx) => {
      const [before, during, accounts] = await Promise.all([this.sums(tx, { lt: r.gte, costCenterId }), this.sums(tx, { gte: r.gte, lt: r.lt, costCenterId }), tx.accountingAccount.findMany({ orderBy: { code: 'asc' } })]);
      const byCode = new Map(accounts.map((a) => [a.code, a]));
      type Row = { opening: number; debit: number; credit: number };
      const agg = new Map<string, Row>();
      const add = (a: AccountingAccount, o: number, d: number, c: number) => {
        let code: string | null = a.code;
        while (code) {
          const row = agg.get(code) ?? { opening: 0, debit: 0, credit: 0 };
          row.opening += o;
          row.debit += d;
          row.credit += c;
          agg.set(code, row);
          code = byCode.get(code)?.parentCode ?? null;
        }
      };
      for (const a of accounts) {
        if (!a.postable) continue;
        const b = before.get(a.id);
        const m = during.get(a.id);
        if (!b && !m) continue;
        // Saldo inicial con signo: débito positivo, crédito negativo.
        add(a, (b?.debit ?? 0) - (b?.credit ?? 0), m?.debit ?? 0, m?.credit ?? 0);
      }
      const rows = [...agg.entries()]
        .map(([code, v]) => {
          const a = byCode.get(code)!;
          const closing = v.opening + v.debit - v.credit;
          return {
            accountId: a.id,
            code,
            name: a.name,
            friendlyName: a.friendlyName ?? a.name,
            level: a.level,
            nature: a.nature,
            postable: a.postable,
            openingDebit: Math.max(0, v.opening),
            openingCredit: Math.max(0, -v.opening),
            debit: v.debit,
            credit: v.credit,
            closingDebit: Math.max(0, closing),
            closingCredit: Math.max(0, -closing),
          };
        })
        .filter((x) => x.openingDebit || x.openingCredit || x.debit || x.credit || x.closingDebit || x.closingCredit)
        .sort((a, b) => a.code.localeCompare(b.code));
      const leaf = rows.filter((x) => x.postable);
      const totals = leaf.reduce(
        (s, x) => ({ openingDebit: s.openingDebit + x.openingDebit, openingCredit: s.openingCredit + x.openingCredit, debit: s.debit + x.debit, credit: s.credit + x.credit, closingDebit: s.closingDebit + x.closingDebit, closingCredit: s.closingCredit + x.closingCredit }),
        { openingDebit: 0, openingCredit: 0, debit: 0, credit: 0, closingDebit: 0, closingCredit: 0 },
      );
      return {
        period,
        periodLabel: monthName(period),
        costCenterId: costCenterId ?? null,
        rows,
        totals,
        difference: totals.debit - totals.credit,
        balanced: totals.debit === totals.credit && totals.openingDebit === totals.openingCredit && totals.closingDebit === totals.closingCredit,
      };
    });
  }

  // ───────────── Exportaciones ─────────────

  private async workbook(sheets: Array<{ name: string; title?: string; header: string[]; rows: unknown[][]; widths?: number[] }>) {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'VendeYa';
    for (const s of sheets) {
      const ws = wb.addWorksheet(s.name.slice(0, 31));
      if (s.title) {
        ws.addRow([safeCell(s.title)]).font = { bold: true, size: 13 };
        ws.addRow(['Valores en pesos colombianos. Validar con un contador público.']);
        ws.addRow([]);
      }
      ws.addRow(s.header).font = { bold: true };
      for (const r of s.rows) ws.addRow(r.map(safeCell));
      s.header.forEach((_, i) => (ws.getColumn(i + 1).width = s.widths?.[i] ?? 16));
    }
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  async journalXlsx(q: { from?: string; to?: string }) {
    const j = await this.journal(q);
    const rows = j.vouchers.flatMap((v) => (v.lines as Array<ReturnType<AccountingReportsService['lineView']>>).map((l) => [l.date, v.displayNumber, v.description, l.accountCode, l.accountName, l.thirdPartyDocument ?? '', l.thirdPartyName ?? '', l.costCenterCode ?? '', l.debit, l.credit, l.description ?? '']));
    rows.push(['', '', 'Totales', '', '', '', '', '', j.totals.debit, j.totals.credit, '']);
    return { buffer: await this.workbook([{ name: 'Libro diario', title: `Libro diario ${j.from} a ${j.to}`, header: ['Fecha', 'Comprobante', 'Concepto', 'Cuenta', 'Nombre de la cuenta', 'Documento tercero', 'Tercero', 'Centro de costo', 'Débito', 'Crédito', 'Detalle'], rows, widths: [12, 12, 36, 12, 32, 16, 28, 12, 14, 14, 30] }]), name: `libro-diario-${j.from}-${j.to}` };
  }

  async ledgerXlsx(q: { accountId?: string; from?: string; to?: string }) {
    const l = await this.ledger(q);
    const rows: unknown[][] = [['', '', 'Saldo inicial', '', '', '', '', l.opening]];
    for (const m of l.movements) rows.push([m.date, m.voucher, m.voucherDescription, m.accountCode, m.thirdPartyName ?? '', m.debit, m.credit, m.balance]);
    rows.push(['', '', 'Totales y saldo final', '', '', l.totals.debit, l.totals.credit, l.closing]);
    return { buffer: await this.workbook([{ name: 'Mayor', title: `Mayor ${l.account.code} ${l.account.name} — ${l.from} a ${l.to}`, header: ['Fecha', 'Comprobante', 'Concepto', 'Cuenta', 'Tercero', 'Débito', 'Crédito', 'Saldo'], rows, widths: [12, 12, 40, 12, 28, 14, 14, 14] }]), name: `mayor-${l.account.code}-${l.from}-${l.to}` };
  }

  async thirdPartyXlsx(q: { thirdPartyId?: string; from?: string; to?: string }) {
    const t = await this.thirdParty(q);
    return {
      buffer: await this.workbook([
        { name: 'Resumen', title: `Auxiliar de ${t.thirdParty.name} (${t.thirdParty.displayDocument}) — ${t.from} a ${t.to}`, header: ['Cuenta', 'Nombre', 'Saldo inicial', 'Débitos', 'Créditos', 'Saldo final'], rows: t.byAccount.map((a) => [a.code, a.name, a.opening, a.debit, a.credit, a.closing]), widths: [12, 36, 14, 14, 14, 14] },
        { name: 'Movimientos', header: ['Fecha', 'Comprobante', 'Concepto', 'Cuenta', 'Débito', 'Crédito', 'Detalle'], rows: t.movements.map((m) => [m.date, m.voucher, m.voucherDescription, m.accountCode, m.debit, m.credit, m.description ?? '']), widths: [12, 12, 40, 12, 14, 14, 30] },
      ]),
      name: `tercero-${t.thirdParty.docNumber}-${t.from}-${t.to}`,
    };
  }

  async trialBalanceXlsx(q: { period?: string; costCenterId?: string }) {
    const b = await this.trialBalance(q);
    const rows: unknown[][] = b.rows.map((x) => [x.code, x.name, x.openingDebit, x.openingCredit, x.debit, x.credit, x.closingDebit, x.closingCredit]);
    rows.push(['', 'Totales (auxiliares)', b.totals.openingDebit, b.totals.openingCredit, b.totals.debit, b.totals.credit, b.totals.closingDebit, b.totals.closingCredit]);
    return { buffer: await this.workbook([{ name: 'Balance de prueba', title: `Balance de prueba ${b.periodLabel}`, header: ['Cuenta', 'Nombre', 'Saldo inicial débito', 'Saldo inicial crédito', 'Débitos', 'Créditos', 'Saldo final débito', 'Saldo final crédito'], rows, widths: [12, 40, 16, 16, 14, 14, 16, 16] }]), name: `balance-prueba-${b.period}` };
  }

  /** CSV genérico importable: fecha,comprobante,cuenta,tercero,centro_costo,debito,credito,detalle. */
  async vouchersCsv(q: { from?: string; to?: string }) {
    const r = dayRange(q.from, q.to);
    return this.read(async (tx) => {
      const rows = await this.entries(tx, { gte: r.gte, lt: r.lt, limit: 200_000 });
      const n = await this.names(tx, rows);
      const lines = [ACCOUNTING_CSV_COLUMNS.join(',')];
      for (const e of rows) {
        const l = this.lineView(e, n);
        lines.push([l.date, l.voucher, l.accountCode, l.thirdPartyDocument ?? '', l.costCenterCode ?? '', l.debit, l.credit, l.description ?? e.vDescription].map(csvCell).join(','));
      }
      return { csv: `${lines.join('\r\n')}\r\n`, name: `comprobantes-${r.from}-${r.to}` };
    });
  }
}
