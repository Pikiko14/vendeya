import { Injectable } from '@nestjs/common';
import {
  AGING_BUCKETS,
  agingBucket,
  DUE_SOON_DAYS,
  formatCOP,
  PAYMENT_STATUSES,
  PURCHASE_MESSAGES,
  supplierPaymentSchema,
  voidSchema,
  type AgingBucket,
} from '@vendeya/shared';
import ExcelJS from 'exceljs';
import { AccountingPostingService } from '../accounting/accounting-posting.service';
import { payablesSnapshot } from '../accounting/accounting-purchases.plans';
import { bogotaDay, dayStart, safeCell } from '../accounting/accounting.util';
import { AuditService } from '../audit/audit.service';
import { ctx, requireMerchantId } from '../common/context';
import { PrismaService } from '../prisma/prisma.service';
import { PurchasesService } from './purchases.service';
import { badRequest, conflict, notFound } from './purchases.util';

const BUCKET_KEYS = Object.keys(AGING_BUCKETS) as AgingBucket[];

/** Cuentas por pagar a proveedores, pagos (comprobante de egreso) y antigüedad de saldos. */
@Injectable()
export class PayablesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly purchases: PurchasesService,
    private readonly posting: AccountingPostingService,
    private readonly audit: AuditService,
  ) {}

  /** Facturas y gastos con saldo (opcional: de un proveedor). */
  private async openInvoices(thirdPartyId?: string) {
    const rows = await this.prisma.db.purchaseInvoice.findMany({
      where: { status: { not: 'VOIDED' }, ...(thirdPartyId ? { thirdPartyId } : {}) },
      orderBy: [{ dueDate: 'asc' }, { issueDate: 'asc' }],
      select: { id: true, type: true, status: true, thirdPartyId: true, supplierInvoiceNumber: true, issueDate: true, dueDate: true, payable: true, paidTotal: true, creditedTotal: true, total: true, expenseCategory: true, locationId: true },
    });
    return rows.filter((r) => PurchasesService.balance(r) > 0);
  }

  private async parties(ids: string[]) {
    const tps = await this.prisma.db.accountingThirdParty.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true, docNumber: true, dv: true, docType: true } });
    return new Map(tps.map((t) => [t.id, { ...t, displayDocument: t.dv !== null ? `${t.docNumber}-${t.dv}` : t.docNumber }]));
  }

  /** Lo que debes por proveedor: saldo, lo que vence en los próximos 7 días y lo vencido. */
  async payables(q: Record<string, string | undefined>) {
    const rows = await this.openInvoices();
    const today = bogotaDay(new Date());
    const soon = bogotaDay(new Date(dayStart(today).getTime() + DUE_SOON_DAYS * 86_400_000));
    type Agg = { thirdPartyId: string; balance: number; dueThisWeek: number; overdue: number; invoices: number; nextDueDate: string | null };
    const by = new Map<string, Agg>();
    for (const r of rows) {
      const bal = PurchasesService.balance(r);
      const due = bogotaDay(r.dueDate);
      const a = by.get(r.thirdPartyId) ?? { thirdPartyId: r.thirdPartyId, balance: 0, dueThisWeek: 0, overdue: 0, invoices: 0, nextDueDate: null };
      a.balance += bal;
      a.invoices += 1;
      if (due < today) a.overdue += bal;
      else if (due <= soon) a.dueThisWeek += bal;
      if (due >= today && (!a.nextDueDate || due < a.nextDueDate)) a.nextDueDate = due;
      by.set(r.thirdPartyId, a);
    }
    const names = await this.parties([...by.keys()]);
    let suppliers = [...by.values()].map((a) => ({ ...a, supplier: names.get(a.thirdPartyId) ?? null, link: `/compras/por-pagar/${a.thirdPartyId}` }));
    if (q.estado === 'vencidas') suppliers = suppliers.filter((s) => s.overdue > 0);
    if (q.estado === 'por-vencer') suppliers = suppliers.filter((s) => s.dueThisWeek > 0);
    suppliers.sort((x, y) => y.overdue - x.overdue || y.dueThisWeek - x.dueThisWeek || y.balance - x.balance);
    const snap = await this.prisma.tx((tx) => payablesSnapshot(tx));
    return {
      date: today,
      totals: { total: snap.total, dueThisWeek: snap.dueThisWeek, overdue: snap.overdue, suppliers: snap.suppliers, invoices: snap.invoices },
      message: snap.dueThisWeek > 0 ? `Tienes ${formatCOP(snap.dueThisWeek)} por pagar a proveedores que vence esta semana.` : snap.total > 0 ? `Le debes ${formatCOP(snap.total)} a tus proveedores.` : 'No tienes cuentas por pagar.',
      suppliers,
    };
  }

  /** Detalle de un proveedor: facturas con saldo, pagos y notas crédito recientes. */
  async supplier(thirdPartyId: string) {
    const tp = await this.prisma.db.accountingThirdParty.findFirst({ where: { id: thirdPartyId } });
    if (!tp) notFound('Proveedor no encontrado', 'SUPPLIER_NOT_FOUND');
    const [open, payments, notes] = await Promise.all([
      this.openInvoices(thirdPartyId),
      this.prisma.db.supplierPayment.findMany({ where: { thirdPartyId }, orderBy: { date: 'desc' }, take: 50, include: { allocations: true } }),
      this.prisma.db.purchaseCreditNote.findMany({ where: { thirdPartyId }, orderBy: { issueDate: 'desc' }, take: 50 }),
    ]);
    const invoices = open.map((r) => {
      const ps = PurchasesService.paymentStatus(r);
      return { id: r.id, type: r.type, supplierInvoiceNumber: r.supplierInvoiceNumber, issueDate: bogotaDay(r.issueDate), dueDate: bogotaDay(r.dueDate), total: r.total, payable: r.payable, paid: r.paidTotal, credited: r.creditedTotal, balance: PurchasesService.balance(r), paymentStatus: ps, paymentStatusLabel: PAYMENT_STATUSES[ps] };
    });
    return {
      supplier: { id: tp!.id, name: tp!.name, docType: tp!.docType, displayDocument: tp!.dv !== null ? `${tp!.docNumber}-${tp!.dv}` : tp!.docNumber, email: tp!.email, phone: tp!.phone },
      balance: invoices.reduce((s, i) => s + i.balance, 0),
      invoices,
      payments: payments.map((p) => ({ id: p.id, date: bogotaDay(p.date), amount: p.amount, status: p.status, method: p.method, reference: p.reference, invoices: p.allocations.map((a) => ({ invoiceId: a.invoiceId, amount: a.amount })) })),
      creditNotes: notes.map((n) => ({ id: n.id, invoiceId: n.invoiceId, number: n.supplierNoteNumber, issueDate: bogotaDay(n.issueDate), total: n.total, payableReduction: n.payableReduction })),
    };
  }

  // ───────────── Pagos ─────────────

  /** Pago total o parcial a un proveedor; un pago puede cubrir varias facturas (sin `allocations`: las más antiguas primero). */
  async pay(body: unknown) {
    const dto = supplierPaymentSchema.parse(body);
    const tp = await this.prisma.db.accountingThirdParty.findFirst({ where: { id: dto.thirdPartyId } });
    if (!tp) notFound('Proveedor no encontrado', 'SUPPLIER_NOT_FOUND');
    if (dto.fromAccountId) await this.purchases.assertMoneyAccount(null, dto.fromAccountId);
    const open = await this.openInvoices(dto.thirdPartyId);
    let allocations: Array<{ invoiceId: string; amount: number }>;
    if (dto.allocations?.length) {
      const seen = new Set<string>();
      for (const a of dto.allocations) {
        if (seen.has(a.invoiceId)) badRequest('Una factura está repetida en el pago', 'DUPLICATE_ALLOCATION');
        seen.add(a.invoiceId);
        const inv = open.find((o) => o.id === a.invoiceId);
        if (!inv) conflict('Una de las facturas no es de este proveedor, está anulada o ya está pagada.', 'INVOICE_NOT_PAYABLE', { invoiceId: a.invoiceId });
        if (a.amount > PurchasesService.balance(inv!)) conflict(`${PURCHASE_MESSAGES.OVERPAY} Saldo: ${formatCOP(PurchasesService.balance(inv!))}.`, 'OVERPAY', { invoiceId: a.invoiceId });
      }
      allocations = dto.allocations;
      const sum = allocations.reduce((s, a) => s + a.amount, 0);
      if (dto.amount !== undefined && dto.amount !== sum) badRequest('El valor del pago no coincide con la suma de las facturas', 'AMOUNT_MISMATCH');
    } else {
      let rest = dto.amount!;
      allocations = [];
      for (const inv of open) {
        if (rest <= 0) break;
        const take = Math.min(rest, PurchasesService.balance(inv));
        allocations.push({ invoiceId: inv.id, amount: take });
        rest -= take;
      }
      if (rest > 0) conflict(`El pago supera lo que le debes a ${tp!.name} (${formatCOP(dto.amount! - rest)}).`, 'OVERPAY');
    }
    const amount = allocations.reduce((s, a) => s + a.amount, 0);
    const merchantId = requireMerchantId();
    const payment = await this.prisma.tx(
      async (tx) => {
        const p = await tx.supplierPayment.create({
          data: { thirdPartyId: dto.thirdPartyId, date: dayStart(dto.date), amount, method: dto.fromAccountId ? null : (dto.method ?? 'CASH'), fromAccountId: dto.fromAccountId ?? null, reference: dto.reference ?? null, notes: dto.notes ?? null, createdById: ctx().userId ?? null } as never,
        });
        for (const a of allocations) {
          // Condicional: dos pagos simultáneos no pueden pagar de más la misma factura.
          const ok = await tx.$queryRaw<Array<{ id: string }>>`
            UPDATE "PurchaseInvoice" SET "paidTotal" = "paidTotal" + ${a.amount}, "updatedAt" = now()
            WHERE id = ${a.invoiceId}::uuid AND "merchantId" = ${merchantId}::uuid AND status <> 'VOIDED' AND payable - "paidTotal" - "creditedTotal" >= ${a.amount}
            RETURNING id`;
          if (!ok.length) conflict(PURCHASE_MESSAGES.OVERPAY, 'OVERPAY', { invoiceId: a.invoiceId });
        }
        await tx.supplierPaymentAllocation.createMany({ data: allocations.map((a) => ({ merchantId, paymentId: p.id, invoiceId: a.invoiceId, amount: a.amount })) as never });
        return p;
      },
      { timeout: 30_000, maxWait: 20_000 },
    );
    await this.audit.log('purchases.payment.create', 'SupplierPayment', payment.id, null, { thirdPartyId: dto.thirdPartyId, amount, allocations });
    await this.posting.enqueue(merchantId, 'SUPPLIER_PAYMENT', payment.id, ['PAYMENT']).catch(() => 0);
    return this.payment(payment.id);
  }

  async payment(id: string) {
    const p = await this.prisma.db.supplierPayment.findFirst({ where: { id }, include: { allocations: true } });
    if (!p) notFound('Pago no encontrado', 'PAYMENT_NOT_FOUND');
    const log = await this.prisma.db.accountingSourceLog.findMany({ where: { sourceType: 'SUPPLIER_PAYMENT', sourceId: id }, select: { kind: true, status: true, voucherId: true, reason: true } });
    return { ...p!, date: bogotaDay(p!.date), accounting: log };
  }

  async payments(q: Record<string, string | undefined>) {
    const rows = await this.prisma.db.supplierPayment.findMany({ where: { ...(q.thirdPartyId ? { thirdPartyId: q.thirdPartyId } : {}) }, orderBy: { date: 'desc' }, take: 200, include: { allocations: true } });
    const names = await this.parties(rows.map((r) => r.thirdPartyId));
    return rows.map((p) => ({ ...p, date: bogotaDay(p.date), supplier: names.get(p.thirdPartyId) ?? null }));
  }

  /** Anula un pago (reverso del comprobante de egreso; las facturas vuelven a quedar por pagar). */
  async voidPayment(id: string, body: unknown) {
    const { reason } = voidSchema.parse(body);
    const p = await this.prisma.db.supplierPayment.findFirst({ where: { id }, include: { allocations: true } });
    if (!p) notFound('Pago no encontrado', 'PAYMENT_NOT_FOUND');
    const merchantId = requireMerchantId();
    await this.prisma.tx(async (tx) => {
      const claimed = await tx.supplierPayment.updateMany({ where: { id, status: 'POSTED' }, data: { status: 'VOIDED', voidedAt: new Date(), voidReason: reason } });
      if (claimed.count !== 1) conflict('Este pago ya está anulado.', 'PAYMENT_VOIDED');
      for (const a of p!.allocations) {
        await tx.$executeRaw`UPDATE "PurchaseInvoice" SET "paidTotal" = "paidTotal" - ${a.amount}, "updatedAt" = now() WHERE id = ${a.invoiceId}::uuid AND "merchantId" = ${merchantId}::uuid`;
      }
    });
    await this.audit.log('purchases.payment.void', 'SupplierPayment', id, { status: 'POSTED' }, { status: 'VOIDED', reason });
    await this.posting.enqueue(merchantId, 'SUPPLIER_PAYMENT', id, ['VOID']).catch(() => 0);
    return this.payment(id);
  }

  // ───────────── Antigüedad de saldos ─────────────

  /** Antigüedad por proveedor (días de vencida a la fecha de corte): por vencer, 0–30, 31–60, 61–90, más de 90. */
  async aging(q: Record<string, string | undefined>) {
    const date = q.date && /^\d{4}-\d{2}-\d{2}$/.test(q.date) ? q.date : bogotaDay(new Date());
    const rows = (await this.openInvoices()).filter((r) => bogotaDay(r.issueDate) <= date);
    const names = await this.parties(rows.map((r) => r.thirdPartyId));
    type Row = { thirdPartyId: string; supplier: string; document: string; total: number; invoices: number } & Record<AgingBucket, number>;
    const by = new Map<string, Row>();
    const empty = () => Object.fromEntries(BUCKET_KEYS.map((k) => [k, 0])) as Record<AgingBucket, number>;
    for (const r of rows) {
      const n = names.get(r.thirdPartyId);
      const row = by.get(r.thirdPartyId) ?? { thirdPartyId: r.thirdPartyId, supplier: n?.name ?? 'Proveedor', document: n?.displayDocument ?? '', total: 0, invoices: 0, ...empty() };
      const bal = PurchasesService.balance(r);
      row[agingBucket(bogotaDay(r.dueDate), date)] += bal;
      row.total += bal;
      row.invoices += 1;
      by.set(r.thirdPartyId, row);
    }
    const list = [...by.values()].sort((a, b) => b.total - a.total);
    const totals = { ...empty(), total: 0 };
    for (const r of list) {
      for (const k of BUCKET_KEYS) totals[k] += r[k];
      totals.total += r.total;
    }
    return { date, buckets: BUCKET_KEYS.map((k) => ({ key: k, label: AGING_BUCKETS[k] })), rows: list, totals };
  }

  async agingXlsx(q: Record<string, string | undefined>) {
    const data = await this.aging(q);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Por pagar');
    ws.addRow([safeCell(`Cuentas por pagar a proveedores — antigüedad al ${data.date}`)]);
    ws.addRow([]);
    const header = ws.addRow(['Proveedor', 'Documento', ...data.buckets.map((b) => b.label), 'Total']);
    header.font = { bold: true };
    for (const r of data.rows) ws.addRow([safeCell(r.supplier), safeCell(r.document), ...BUCKET_KEYS.map((k) => r[k]), r.total]);
    const t = ws.addRow(['Total', '', ...BUCKET_KEYS.map((k) => data.totals[k]), data.totals.total]);
    t.font = { bold: true };
    ws.columns.forEach((c, i) => {
      c.width = i === 0 ? 40 : 16;
      if (i >= 2) c.numFmt = '#,##0';
    });
    return { buffer: Buffer.from(await wb.xlsx.writeBuffer()), name: `cuentas-por-pagar-${data.date}` };
  }
}
