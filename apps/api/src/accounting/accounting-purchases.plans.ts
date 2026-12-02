import { Injectable } from '@nestjs/common';
import type { AccountingAccount, PurchaseInvoice, PurchaseInvoiceLine } from '@prisma/client';
import {
  EXPENSE_CATEGORIES,
  formatCOP,
  WITHHOLDING_CONCEPTS,
  type AccountingMethod,
  type ExpenseCategory,
  type PurchaseWithholding,
  type SourceKind,
  type SourceType,
  type VoucherType,
} from '@vendeya/shared';
import { requireMerchantId } from '../common/context';
import { FiscalProfileService } from '../fiscal/fiscal-profile.service';
import type { Tx } from '../prisma/prisma.service';
import { AccountingCoreService, type LineSpec } from './accounting-core.service';
import type { Plan } from './accounting-posting.service';
import { AccountingPendingError, bogotaDay, dayStart } from './accounting.util';

type Inv = PurchaseInvoice & { lines: PurchaseInvoiceLine[] };

const NOT_READY: Plan = { state: 'NOT_READY' };

/** Rol de la regla de retenciones practicadas según el tipo y el concepto. */
export function withholdingRole(w: Pick<PurchaseWithholding, 'kind' | 'concept'>): string {
  if (w.kind === 'RETEIVA') return 'reteiva';
  if (w.kind === 'RETEICA') return 'reteica';
  const c = w.concept ? WITHHOLDING_CONCEPTS[w.concept] : null;
  return c?.role ?? 'purchases';
}

/** Rol de la regla de gastos de una categoría amigable. */
export function expenseRole(category: string | null | undefined): string {
  return (EXPENSE_CATEGORIES[(category ?? 'OTHER') as ExpenseCategory] ?? EXPENSE_CATEGORIES.OTHER).role;
}

/**
 * Asientos de Compras y gastos (fase 2): factura de compra, recepción de mercancía en tránsito, reverso
 * del asiento provisional de una entrada convertida, anulaciones, notas crédito de proveedor, pagos
 * (comprobante de egreso), gastos y caja menor. Todo dentro de la transacción de processSource
 * (idempotente por AccountingSourceLog).
 */
@Injectable()
export class PurchasePostingPlans {
  constructor(
    private readonly core: AccountingCoreService,
    private readonly fiscal: FiscalProfileService,
  ) {}

  private logOf(tx: Tx, sourceType: SourceType, sourceId: string, kind: SourceKind) {
    return tx.accountingSourceLog.findFirst({ where: { sourceType, sourceId, kind } });
  }

  /** Reverso enlazado del comprobante de un documento (o SKIP si nunca se contabilizó). */
  private async reverseOf(tx: Tx, sourceType: SourceType, sourceId: string, kind: SourceKind, reason: string, date: Date, notPosted: string): Promise<Plan> {
    const log = await this.logOf(tx, sourceType, sourceId, kind);
    if (!log || log.status === 'SKIPPED') return { state: 'SKIP', reason: notPosted, date };
    if (log.status !== 'POSTED' || !log.voucherId) return NOT_READY;
    const v = await tx.accountingVoucher.findFirst({ where: { id: log.voucherId }, select: { reversedById: true } });
    if (v?.reversedById) return { state: 'SKIP', reason: 'El comprobante ya estaba reversado', date };
    return { state: 'REVERSE', voucherId: log.voucherId, reason, date };
  }

  private async ivaDeductible(tx: Tx) {
    // Responsable de IVA (datos fiscales unificados) = el IVA de las compras es descontable.
    return this.fiscal.responsableIvaTx(tx);
  }

  /** Cuenta de donde sale el dinero: la elegida (11…) o la del medio de pago (reglas de recaudo). */
  async moneyAccount(tx: Tx, fromAccountId: string | null | undefined, method: string | null | undefined, fallback?: { event: 'PETTY_CASH'; role: string }): Promise<AccountingAccount> {
    if (fromAccountId) {
      const a = await tx.accountingAccount.findFirst({ where: { id: fromAccountId } });
      if (!a) throw new AccountingPendingError('La cuenta de donde salió el dinero ya no existe. Revisa el pago.');
      return a;
    }
    if (!method && fallback) return this.core.ruleAccount(tx, fallback.event, fallback.role);
    return this.core.ruleAccount(tx, 'RECEIPT', 'payment', { method: (method ?? 'CASH') as AccountingMethod });
  }

  /** Cuenta de la línea libre (cuenta elegida o la de la categoría de gasto). */
  private async freeLineAccount(tx: Tx, l: { accountId: string | null; expenseCategory: string | null }) {
    if (l.accountId) {
      const a = await tx.accountingAccount.findFirst({ where: { id: l.accountId } });
      if (a) return a.id;
    }
    return (await this.core.ruleAccount(tx, 'EXPENSE', expenseRole(l.expenseCategory))).id;
  }

  private async payableAccount(tx: Tx, inv: { type: string }) {
    return inv.type === 'EXPENSE' ? this.core.ruleAccount(tx, 'EXPENSE', 'payable') : this.core.ruleAccount(tx, 'PURCHASE', 'payable');
  }

  /** Suma por cuenta (menos líneas en el comprobante). */
  private group(lines: LineSpec[]): LineSpec[] {
    const map = new Map<string, LineSpec>();
    for (const l of lines) {
      const k = `${l.accountId}|${l.thirdPartyId ?? ''}|${l.costCenterId ?? ''}|${l.debit > 0 ? 'D' : 'C'}`;
      const prev = map.get(k);
      if (prev) {
        prev.debit += l.debit;
        prev.credit += l.credit;
      } else map.set(k, { ...l });
    }
    return [...map.values()];
  }

  private label(inv: PurchaseInvoice, tpName: string) {
    if (inv.type === 'EXPENSE') return `Gasto ${EXPENSE_CATEGORIES[(inv.expenseCategory ?? 'OTHER') as ExpenseCategory]?.label ?? ''}: ${tpName}`.slice(0, 200);
    return `Compra ${inv.supplierInvoiceNumber ?? ''} ${tpName}`.replace(/\s+/g, ' ').trim().slice(0, 200);
  }

  private async partyName(tx: Tx, id: string) {
    return (await tx.accountingThirdParty.findFirst({ where: { id }, select: { name: true } }))?.name ?? 'proveedor';
  }

  // ───────────── Factura de compra y gasto ─────────────

  /**
   * Compra: Db inventario (mercancía, sin IVA descontable) o gasto (líneas libres), Db IVA descontable;
   * Cr retenciones practicadas, Cr proveedores (o gastos por pagar; o caja/banco si el gasto ya se pagó).
   * Si la mercancía aún no llega, Db mercancía en tránsito (1465) y la recepción la pasa al inventario.
   */
  async invoice(tx: Tx, id: string): Promise<Plan> {
    const inv = (await tx.purchaseInvoice.findFirst({ where: { id }, include: { lines: true } })) as Inv | null;
    if (!inv) return NOT_READY;
    const date = inv.issueDate;
    if (inv.status === 'VOIDED') return { state: 'SKIP', reason: 'La compra se anuló antes de contabilizarse', date };
    if (inv.total <= 0) return { state: 'SKIP', reason: 'Compra en $0: no requiere asiento', date };
    const hasGoods = inv.lines.some((l) => l.variantId);
    const inTransit = hasGoods && inv.status === 'PENDING_RECEPTION';
    if (inv.inTransitPosted !== inTransit) await tx.purchaseInvoice.update({ where: { id }, data: { inTransitPosted: inTransit } });
    const cc = await this.core.costCenterForLocation(tx, inv.locationId);
    const extra = { thirdPartyId: inv.thirdPartyId, costCenterId: cc };
    const lines: LineSpec[] = [];
    const goodsAcc = hasGoods ? (await this.core.ruleAccount(tx, 'PURCHASE', inTransit ? 'inTransit' : 'inventory')).id : null;
    for (const l of inv.lines) {
      const amount = l.base + l.nonDeductibleTax;
      if (amount <= 0) continue;
      const accountId = l.variantId ? goodsAcc! : await this.freeLineAccount(tx, l);
      lines.push({ accountId, debit: amount, credit: 0, description: l.description.slice(0, 200), ...extra });
    }
    if (inv.deductibleIva > 0) lines.push({ accountId: (await this.core.ruleAccount(tx, 'PURCHASE', 'iva')).id, debit: inv.deductibleIva, credit: 0, description: 'IVA descontable', ...extra });
    for (const w of (inv.withholdings ?? []) as PurchaseWithholding[]) {
      if (!w.amount) continue;
      lines.push({ accountId: (await this.core.ruleAccount(tx, 'WITHHOLDING_PRACTICED', withholdingRole(w))).id, debit: 0, credit: w.amount, description: w.label.slice(0, 200), ...extra });
    }
    const name = await this.partyName(tx, inv.thirdPartyId);
    const paidNow = inv.paidAtRegistration;
    const credit = paidNow ? await this.moneyAccount(tx, inv.paidFromAccountId, inv.paidMethod) : await this.payableAccount(tx, inv);
    lines.push({ accountId: credit.id, debit: 0, credit: inv.payable, description: paidNow ? 'Pagado' : `Por pagar a ${name}`.slice(0, 200), ...extra });
    const type: VoucherType = paidNow ? 'DISBURSEMENT' : 'NOTE';
    return { state: 'POST', voucher: { type, date, description: `${this.label(inv, name)}${inTransit ? ' (mercancía en tránsito)' : ''}`, lines: this.group(lines) } };
  }

  /** Recepción de mercancía que se contabilizó en tránsito: Db inventario, Cr mercancía en tránsito. */
  async reception(tx: Tx, id: string): Promise<Plan> {
    const inv = (await tx.purchaseInvoice.findFirst({ where: { id }, include: { lines: true } })) as Inv | null;
    if (!inv) return NOT_READY;
    const purchase = await this.logOf(tx, 'PURCHASE_INVOICE', id, 'PURCHASE');
    if (!purchase || purchase.status === 'PENDING') return NOT_READY;
    const date = inv.receivedAt ?? inv.updatedAt;
    if (purchase.status === 'SKIPPED' || !inv.inTransitPosted) return { state: 'SKIP', reason: 'La compra se contabilizó con la mercancía ya recibida', date };
    if (!inv.receivedAt) return NOT_READY;
    const amount = inv.lines.filter((l) => l.variantId).reduce((s, l) => s + l.base + l.nonDeductibleTax, 0);
    if (amount <= 0) return { state: 'SKIP', reason: 'Sin valor de mercancía', date };
    const cc = await this.core.costCenterForLocation(tx, inv.locationId);
    const extra = { thirdPartyId: inv.thirdPartyId, costCenterId: cc };
    return {
      state: 'POST',
      voucher: {
        type: 'NOTE',
        date,
        description: `Recepción de mercancía compra ${inv.supplierInvoiceNumber ?? ''}`.trim(),
        lines: [
          { accountId: (await this.core.ruleAccount(tx, 'PURCHASE', 'inventory')).id, debit: amount, credit: 0, description: 'Entra al inventario', ...extra },
          { accountId: (await this.core.ruleAccount(tx, 'PURCHASE', 'inTransit')).id, debit: 0, credit: amount, description: 'Sale de mercancía en tránsito', ...extra },
        ],
      },
    };
  }

  /** Entrada de la fase 1 convertida en factura: reverso del asiento provisional (nunca se edita). */
  async entryReversal(tx: Tx, id: string): Promise<Plan> {
    const inv = await tx.purchaseInvoice.findFirst({ where: { id }, select: { convertedFromEntry: true, stockEntryId: true, issueDate: true, status: true } });
    if (!inv) return NOT_READY;
    if (!inv.convertedFromEntry || !inv.stockEntryId) return { state: 'SKIP', reason: 'La compra no viene de una entrada anterior', date: inv.issueDate };
    return this.reverseOf(tx, 'STOCK_ENTRY', inv.stockEntryId, 'PURCHASE', 'Conversión de la entrada de mercancía en factura de compra', inv.issueDate, 'La entrada no tenía asiento provisional');
  }

  async invoiceVoid(tx: Tx, id: string, kind: 'PURCHASE' | 'RECEPTION'): Promise<Plan> {
    const inv = await tx.purchaseInvoice.findFirst({ where: { id }, select: { status: true, voidedAt: true, voidReason: true, updatedAt: true } });
    if (!inv || inv.status !== 'VOIDED') return NOT_READY;
    const date = inv.voidedAt ?? inv.updatedAt;
    return this.reverseOf(tx, 'PURCHASE_INVOICE', id, kind, `Compra anulada: ${inv.voidReason ?? ''}`.slice(0, 300), date, kind === 'PURCHASE' ? 'La compra no alcanzó a contabilizarse' : 'La recepción no tenía asiento propio');
  }

  // ───────────── Nota crédito / devolución a proveedor ─────────────

  /** Nota crédito: Db proveedores (lo que dejas de deber) y retenciones reversadas; Cr inventario o gasto e IVA descontable. */
  async creditNote(tx: Tx, id: string): Promise<Plan> {
    const cn = await tx.purchaseCreditNote.findFirst({ where: { id }, include: { lines: true } });
    if (!cn) return NOT_READY;
    const inv = (await tx.purchaseInvoice.findFirst({ where: { id: cn.invoiceId }, include: { lines: true } })) as Inv | null;
    if (!inv) return NOT_READY;
    const date = cn.issueDate;
    if (cn.total <= 0) return { state: 'SKIP', reason: 'Nota crédito en $0', date };
    const cc = await this.core.costCenterForLocation(tx, inv.locationId);
    const extra = { thirdPartyId: cn.thirdPartyId, costCenterId: cc };
    const byLine = new Map(inv.lines.map((l) => [l.id, l]));
    const lines: LineSpec[] = [];
    const inventory = (await this.core.ruleAccount(tx, 'PURCHASE', 'inventory')).id;
    for (const l of cn.lines) {
      const il = byLine.get(l.invoiceLineId);
      const amount = l.base + l.nonDeductibleTax;
      if (!il || amount <= 0) continue;
      const accountId = il.variantId ? inventory : await this.freeLineAccount(tx, il);
      const desc = `${cn.returnStock && il.variantId ? 'Devolución' : 'Descuento'}: ${il.description}`.slice(0, 200);
      if (il.variantId && l.quantity > 0 && l.costValue !== null) {
        // La mercancía salió del kardex al costo promedio (costValue): el inventario se acredita por ese
        // valor y la diferencia con el precio de compra va a la regla «Diferencia en devoluciones».
        if (l.costValue > 0) lines.push({ accountId: inventory, debit: 0, credit: l.costValue, description: desc, ...extra });
        const diff = amount - l.costValue;
        if (diff !== 0) {
          const acc = (await this.core.ruleAccount(tx, 'PURCHASE', 'returnDifference')).id;
          lines.push({ accountId: acc, debit: diff < 0 ? -diff : 0, credit: diff > 0 ? diff : 0, description: `Diferencia costo promedio vs. precio de compra: ${il.description}`.slice(0, 200), ...extra });
        }
        continue;
      }
      lines.push({ accountId, debit: 0, credit: amount, description: desc, ...extra });
    }
    if (cn.deductibleIva > 0) lines.push({ accountId: (await this.core.ruleAccount(tx, 'PURCHASE', 'iva')).id, debit: 0, credit: cn.deductibleIva, description: 'Reverso IVA descontable', ...extra });
    for (const w of (cn.withholdings ?? []) as PurchaseWithholding[]) {
      if (!w.amount) continue;
      lines.push({ accountId: (await this.core.ruleAccount(tx, 'WITHHOLDING_PRACTICED', withholdingRole(w))).id, debit: w.amount, credit: 0, description: `Reverso ${w.label}`.slice(0, 200), ...extra });
    }
    lines.push({ accountId: (await this.payableAccount(tx, inv)).id, debit: cn.payableReduction, credit: 0, description: `Nota crédito ${cn.supplierNoteNumber}`.slice(0, 200), ...extra });
    return { state: 'POST', voucher: { type: 'NOTE', date, description: `Nota crédito proveedor ${cn.supplierNoteNumber} (compra ${inv.supplierInvoiceNumber ?? ''})`.trim(), lines: this.group(lines) } };
  }

  // ───────────── Pagos a proveedores ─────────────

  /** Pago (comprobante de egreso): Db proveedores / gastos por pagar; Cr caja, banco o billetera. */
  async payment(tx: Tx, id: string): Promise<Plan> {
    const p = await tx.supplierPayment.findFirst({ where: { id }, include: { allocations: true } });
    if (!p) return NOT_READY;
    const invoices = await tx.purchaseInvoice.findMany({ where: { id: { in: p.allocations.map((a) => a.invoiceId) } }, select: { id: true, type: true, supplierInvoiceNumber: true, locationId: true } });
    const byId = new Map(invoices.map((i) => [i.id, i]));
    const lines: LineSpec[] = [];
    for (const a of p.allocations) {
      const inv = byId.get(a.invoiceId);
      if (!inv) continue;
      lines.push({ accountId: (await this.payableAccount(tx, inv)).id, debit: a.amount, credit: 0, description: `Pago ${inv.supplierInvoiceNumber ? `factura ${inv.supplierInvoiceNumber}` : 'gasto'}`.slice(0, 200), thirdPartyId: p.thirdPartyId, costCenterId: await this.core.costCenterForLocation(tx, inv.locationId) });
    }
    const money = await this.moneyAccount(tx, p.fromAccountId, p.method);
    lines.push({ accountId: money.id, debit: 0, credit: p.amount, description: (p.reference ? `Pago ref. ${p.reference}` : 'Pago a proveedor').slice(0, 200), thirdPartyId: p.thirdPartyId });
    const name = await this.partyName(tx, p.thirdPartyId);
    return { state: 'POST', voucher: { type: 'DISBURSEMENT', date: p.date, description: `Pago a ${name} ${formatCOP(p.amount)}`.slice(0, 300), lines: this.group(lines) } };
  }

  async paymentVoid(tx: Tx, id: string): Promise<Plan> {
    const p = await tx.supplierPayment.findFirst({ where: { id }, select: { status: true, voidedAt: true, voidReason: true, date: true } });
    if (!p || p.status !== 'VOIDED') return NOT_READY;
    return this.reverseOf(tx, 'SUPPLIER_PAYMENT', id, 'PAYMENT', `Pago anulado: ${p.voidReason ?? ''}`.slice(0, 300), p.voidedAt ?? p.date, 'El pago no alcanzó a contabilizarse');
  }

  // ───────────── Caja menor ─────────────

  /** Auxiliar 110510xx del fondo: la del fondo, o 11051001 si está libre, o la siguiente (se crea si falta). */
  async fundAccount(tx: Tx, fund: { id: string; name: string; accountCode: string | null }): Promise<AccountingAccount> {
    if (fund.accountCode) {
      const a = await tx.accountingAccount.findFirst({ where: { code: fund.accountCode } });
      if (a) return a;
    }
    const parent = await tx.accountingAccount.findFirst({ where: { code: '110510' } });
    if (!parent) throw new AccountingPendingError('Falta la subcuenta 110510 (Cajas menores) en el plan de cuentas. Revisa la configuración de la contabilidad.');
    const used = new Set((await tx.pettyCashFund.findMany({ where: { id: { not: fund.id }, accountCode: { not: null } }, select: { accountCode: true } })).map((f) => f.accountCode!));
    const siblings = await tx.accountingAccount.findMany({ where: { parentCode: '110510' }, select: { code: true } });
    const existing = new Set(siblings.map((s) => s.code));
    let code = fund.accountCode;
    if (!code) {
      for (let i = 1; i <= 99; i++) {
        const c = `110510${String(i).padStart(2, '0')}`;
        if (used.has(c)) continue;
        // 11051001 (semilla) se reutiliza para el primer fondo; las demás deben estar libres.
        if (existing.has(c) && c !== '11051001') continue;
        code = c;
        break;
      }
    }
    if (!code) throw new AccountingPendingError('La subcuenta de cajas menores ya tiene 99 auxiliares.');
    const merchantId = requireMerchantId();
    await tx.$executeRaw`
      INSERT INTO "AccountingAccount" (id, "merchantId", code, name, "friendlyName", level, nature, "parentCode", postable, active, "requiresThirdParty", "requiresCostCenter", custom, "createdAt", "updatedAt")
      VALUES (gen_random_uuid(), ${merchantId}::uuid, ${code}, ${`Caja menor ${fund.name}`.slice(0, 120)}, ${`Caja menor ${fund.name}`.slice(0, 120)}, 5, 'DEBIT', '110510', true, true, false, false, true, now(), now())
      ON CONFLICT ("merchantId", code) DO NOTHING`;
    if (fund.accountCode !== code) await tx.pettyCashFund.update({ where: { id: fund.id }, data: { accountCode: code } });
    return (await tx.accountingAccount.findFirst({ where: { code } }))!;
  }

  async pettyCash(tx: Tx, id: string, kind: SourceKind): Promise<Plan> {
    const m = await tx.pettyCashMovement.findFirst({ where: { id } });
    if (!m) return NOT_READY;
    const expectedKinds: Record<string, SourceKind[]> = { OPENING: ['OPEN'], REIMBURSEMENT: ['LEGALIZE', 'REPLENISH'], COUNT: ['COUNT'] };
    if (!(expectedKinds[m.type] ?? []).includes(kind)) return NOT_READY;
    const fund = await tx.pettyCashFund.findFirst({ where: { id: m.fundId } });
    if (!fund) return NOT_READY;
    const cc = await this.core.costCenterForLocation(tx, fund.locationId);
    const fundAcc = (await this.fundAccount(tx, fund)).id;
    const date = m.date;
    if (kind === 'OPEN' || kind === 'REPLENISH') {
      if (m.amount <= 0) return { state: 'SKIP', reason: 'Sin valor', date };
      const source = await this.moneyAccount(tx, m.fromAccountId, m.method, { event: 'PETTY_CASH', role: 'source' });
      return {
        state: 'POST',
        voucher: {
          type: 'DISBURSEMENT',
          date,
          description: `${kind === 'OPEN' ? 'Constitución' : 'Reembolso'} de la caja menor ${fund.name}`.slice(0, 300),
          lines: [
            { accountId: fundAcc, debit: m.amount, credit: 0, description: 'Entra a la caja menor', costCenterId: cc },
            { accountId: source.id, debit: 0, credit: m.amount, description: 'Sale para la caja menor', costCenterId: cc },
          ],
        },
      };
    }
    if (kind === 'LEGALIZE') {
      const expenses = await tx.pettyCashMovement.findMany({ where: { reimbursementId: m.id, type: 'EXPENSE' }, orderBy: { date: 'asc' } });
      const total = expenses.reduce((s, e) => s + e.amount, 0);
      if (total <= 0) return { state: 'SKIP', reason: 'Sin gastos para legalizar', date };
      const deductible = await this.ivaDeductible(tx);
      const generic = await this.core.genericThirdParty(tx);
      const lines: LineSpec[] = [];
      const ivaAcc = (await this.core.ruleAccount(tx, 'PURCHASE', 'iva')).id;
      for (const e of expenses) {
        const tp = e.thirdPartyId ?? generic;
        const iva = deductible ? e.iva : 0;
        const acc = (await this.core.ruleAccount(tx, 'EXPENSE', expenseRole(e.category))).id;
        lines.push({ accountId: acc, debit: e.amount - iva, credit: 0, description: (e.description ?? 'Gasto de caja menor').slice(0, 200), thirdPartyId: tp, costCenterId: cc });
        if (iva > 0) lines.push({ accountId: ivaAcc, debit: iva, credit: 0, description: 'IVA descontable', thirdPartyId: tp, costCenterId: cc });
      }
      lines.push({ accountId: fundAcc, debit: 0, credit: total, description: `Legalización de ${expenses.length} gasto(s)`, costCenterId: cc });
      return { state: 'POST', voucher: { type: 'NOTE', date, description: `Legalización de la caja menor ${fund.name}`.slice(0, 300), lines: this.group(lines) } };
    }
    // Arqueo: faltante (gasto) o sobrante (otro ingreso).
    const diff = (m.counted ?? 0) - (m.expected ?? 0);
    if (!diff) return { state: 'SKIP', reason: 'El arqueo cuadró: sin diferencia', date };
    const other = (await this.core.ruleAccount(tx, 'PETTY_CASH', diff < 0 ? 'shortage' : 'overage')).id;
    const amount = Math.abs(diff);
    const lines: LineSpec[] =
      diff < 0
        ? [
            { accountId: other, debit: amount, credit: 0, description: `Faltante en arqueo ${formatCOP(amount)}`, costCenterId: cc },
            { accountId: fundAcc, debit: 0, credit: amount, description: 'Sale de la caja menor', costCenterId: cc },
          ]
        : [
            { accountId: fundAcc, debit: amount, credit: 0, description: 'Entra a la caja menor', costCenterId: cc },
            { accountId: other, debit: 0, credit: amount, description: `Sobrante en arqueo ${formatCOP(amount)}`, costCenterId: cc },
          ];
    return { state: 'POST', voucher: { type: 'ADJUSTMENT', date, description: `Arqueo de la caja menor ${fund.name} (${diff < 0 ? 'faltante' : 'sobrante'})`, lines } };
  }

  // ───────────── Candidatos del barrido y cuentas por pagar ─────────────

  async candidates(db: Tx, since: Date, take: number) {
    const [invoices, notes, payments, petty] = await Promise.all([
      db.purchaseInvoice.findMany({ where: { updatedAt: { gte: since } }, select: { id: true, status: true, receivedAt: true, convertedFromEntry: true }, take }),
      db.purchaseCreditNote.findMany({ where: { createdAt: { gte: since } }, select: { id: true }, take }),
      db.supplierPayment.findMany({ where: { OR: [{ createdAt: { gte: since } }, { voidedAt: { gte: since } }] }, select: { id: true, status: true }, take }),
      db.pettyCashMovement.findMany({ where: { createdAt: { gte: since }, type: { in: ['OPENING', 'REIMBURSEMENT', 'COUNT'] } }, select: { id: true, type: true }, take }),
    ]);
    const refs: Array<{ sourceType: SourceType; sourceId: string; kind: SourceKind }> = [];
    for (const i of invoices) {
      refs.push({ sourceType: 'PURCHASE_INVOICE', sourceId: i.id, kind: 'PURCHASE' });
      if (i.receivedAt) refs.push({ sourceType: 'PURCHASE_INVOICE', sourceId: i.id, kind: 'RECEPTION' });
      if (i.convertedFromEntry) refs.push({ sourceType: 'PURCHASE_INVOICE', sourceId: i.id, kind: 'ENTRY_REVERSAL' });
      if (i.status === 'VOIDED') refs.push({ sourceType: 'PURCHASE_INVOICE', sourceId: i.id, kind: 'VOID' }, { sourceType: 'PURCHASE_INVOICE', sourceId: i.id, kind: 'RECEPTION_VOID' });
    }
    for (const n of notes) refs.push({ sourceType: 'PURCHASE_CREDIT_NOTE', sourceId: n.id, kind: 'CREDIT_NOTE' });
    for (const p of payments) {
      refs.push({ sourceType: 'SUPPLIER_PAYMENT', sourceId: p.id, kind: 'PAYMENT' });
      if (p.status === 'VOIDED') refs.push({ sourceType: 'SUPPLIER_PAYMENT', sourceId: p.id, kind: 'VOID' });
    }
    for (const m of petty) {
      const kinds: SourceKind[] = m.type === 'OPENING' ? ['OPEN'] : m.type === 'COUNT' ? ['COUNT'] : ['LEGALIZE', 'REPLENISH'];
      for (const kind of kinds) refs.push({ sourceType: 'PETTY_CASH', sourceId: m.id, kind });
    }
    return refs;
  }
}

/** Lo que se debe a proveedores: total, lo que vence en los próximos 7 días y lo vencido (pesos). */
export async function payablesSnapshot(tx: Tx, now = new Date()) {
  const merchantId = requireMerchantId();
  const today = dayStart(bogotaDay(now));
  const week = new Date(today.getTime() + 8 * 86_400_000);
  const [row] = await tx.$queryRaw<Array<{ total: bigint; due: bigint; overdue: bigint; suppliers: bigint; invoices: bigint }>>`
    SELECT coalesce(sum(payable - "paidTotal" - "creditedTotal"), 0)::bigint AS total,
           coalesce(sum(CASE WHEN "dueDate" >= ${today} AND "dueDate" < ${week} THEN payable - "paidTotal" - "creditedTotal" ELSE 0 END), 0)::bigint AS due,
           coalesce(sum(CASE WHEN "dueDate" < ${today} THEN payable - "paidTotal" - "creditedTotal" ELSE 0 END), 0)::bigint AS overdue,
           count(DISTINCT "thirdPartyId")::bigint AS suppliers,
           count(*)::bigint AS invoices
    FROM "PurchaseInvoice"
    WHERE "merchantId" = ${merchantId}::uuid AND status <> 'VOIDED' AND payable - "paidTotal" - "creditedTotal" > 0`;
  return { total: Number(row?.total ?? 0), dueThisWeek: Number(row?.due ?? 0), overdue: Number(row?.overdue ?? 0), suppliers: Number(row?.suppliers ?? 0), invoices: Number(row?.invoices ?? 0) };
}

/** Entradas de mercancía de la fase 1 contabilizadas contra la cuenta por pagar provisional y aún sin factura de compra. */
export async function unlinkedEntriesCount(tx: Tx) {
  const merchantId = requireMerchantId();
  const [row] = await tx.$queryRaw<Array<{ n: bigint }>>`
    SELECT count(*)::bigint AS n FROM "AccountingSourceLog" l
    WHERE l."merchantId" = ${merchantId}::uuid AND l."sourceType" = 'STOCK_ENTRY' AND l.kind = 'PURCHASE' AND l.status = 'POSTED'
      AND NOT EXISTS (SELECT 1 FROM "PurchaseInvoice" p WHERE p."merchantId" = l."merchantId" AND p."stockEntryId"::text = l."sourceId" AND p.status <> 'VOIDED')`;
  return Number(row?.n ?? 0);
}
