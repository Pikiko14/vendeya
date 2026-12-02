import { Injectable } from '@nestjs/common';
import type { TaxDeclaration } from '@prisma/client';
import { parseTaxPeriod, type SourceKind } from '@vendeya/shared';
import type { Tx } from '../prisma/prisma.service';
import { AccountingCoreService, type LineSpec } from './accounting-core.service';
import type { Plan } from './accounting-posting.service';
import { PurchasePostingPlans } from './accounting-purchases.plans';
import { AccountingPendingError, dayStart } from './accounting.util';

const NOT_READY: Plan = { state: 'NOT_READY' };

/** NIT de la DIAN (tercero de las cuentas por pagar de impuestos). */
export const DIAN_PARTY = { docType: 'NIT' as const, docNumber: '800197268', name: 'DIAN — U.A.E. Dirección de Impuestos y Aduanas Nacionales', personType: 'JURIDICA' as const };

/** Lo que guarda la declaración presentada para su cierre contable (pesos exactos del libro). */
export type IvaSettlementData = {
  /** IVA generado neto de devoluciones en ventas (saldo del periodo en 240801). */
  generated: number;
  /** IVA descontable con soporte válido, neto de devoluciones en compras (240802). */
  deductible: number;
  /** ReteIVA que te practicaron e imputas, por cliente (135517). */
  reteIva: Array<{ thirdPartyId: string; amount: number }>;
  /** Saldo a favor del periodo anterior que se imputa (13552001). */
  previousBalance: number;
};

/** Pasivos de retención del mes (saldo crédito por cuenta y proveedor) que se pagan. */
export type RetentionPaymentData = { lines: Array<{ accountId: string; thirdPartyId: string | null; amount: number }> };

/**
 * Asientos de Impuestos (fase 3), idempotentes por AccountingSourceLog (`TAX_DECLARATION`):
 *  - SETTLEMENT (IVA presentado): Db IVA generado; Cr IVA descontable, ReteIVA que te hicieron (por cliente) y saldo a
 *    favor anterior; Cr IVA por pagar según declaración (o Db saldo a favor que pasa al siguiente periodo); el
 *    redondeo a miles de la DIAN va a «ajuste al peso».
 *  - TAX_PAYMENT: IVA → Db IVA por pagar según declaración (+ intereses), Cr banco. Retención → Db cada pasivo
 *    2365/2367 del mes por proveedor (+ intereses), Cr banco; redondeo a «ajuste al peso».
 */
@Injectable()
export class TaxPostingPlans {
  constructor(
    private readonly core: AccountingCoreService,
    private readonly purchases: PurchasePostingPlans,
  ) {}

  private async dian(tx: Tx) {
    return this.core.upsertThirdParty(tx, DIAN_PARTY, 'OTHER');
  }

  private async rounding(tx: Tx, lines: LineSpec[], dian: string): Promise<LineSpec[]> {
    const diff = lines.reduce((s, l) => s + l.debit - l.credit, 0);
    if (diff === 0) return lines;
    if (Math.abs(diff) > 5_000) throw new AccountingPendingError(`La declaración no cuadra con la contabilidad por ${Math.abs(diff)} pesos (más que el redondeo a miles). Revisa los valores registrados.`);
    const role = diff > 0 ? 'roundingIncome' : 'roundingExpense';
    const acc = await this.core.ruleAccount(tx, 'TAX_SETTLEMENT', role);
    return [...lines, { accountId: acc.id, debit: diff < 0 ? -diff : 0, credit: diff > 0 ? diff : 0, description: 'Ajuste al peso (la DIAN pide valores en miles)', thirdPartyId: dian }];
  }

  async plan(tx: Tx, id: string, kind: SourceKind): Promise<Plan> {
    const d = await tx.taxDeclaration.findFirst({ where: { id } });
    if (!d) return NOT_READY;
    if (kind === 'SETTLEMENT') return this.settlement(tx, d);
    if (kind === 'TAX_PAYMENT') return this.payment(tx, d);
    return NOT_READY;
  }

  private label(d: TaxDeclaration) {
    return parseTaxPeriod(d.period)?.label ?? d.period;
  }

  private async settlement(tx: Tx, d: TaxDeclaration): Promise<Plan> {
    if (d.obligation !== 'IVA' || d.status === 'PENDING' || !d.filedAt) return NOT_READY;
    const filedAt = dbDay(d.filedAt);
    const s = (d.values as { settlement?: IvaSettlementData }).settlement;
    if (!s) return { state: 'SKIP', reason: 'La declaración no tiene datos para el cierre del IVA', date: filedAt };
    const dian = await this.dian(tx);
    const acc = async (role: string) => (await this.core.ruleAccount(tx, 'TAX_SETTLEMENT', role)).id;
    const lines: LineSpec[] = [];
    if (s.generated) lines.push({ accountId: await acc('ivaGenerated'), debit: s.generated, credit: 0, description: 'Cierre del IVA generado', thirdPartyId: dian });
    if (s.deductible) lines.push({ accountId: await acc('ivaDeductible'), debit: 0, credit: s.deductible, description: 'Cierre del IVA descontable', thirdPartyId: dian });
    const rete = await acc('reteIvaSuffered');
    for (const r of s.reteIva) if (r.amount) lines.push({ accountId: rete, debit: 0, credit: r.amount, description: 'ReteIVA que te practicaron (imputada en la declaración)', thirdPartyId: r.thirdPartyId });
    const favor = await acc('ivaFavor');
    if (s.previousBalance) lines.push({ accountId: favor, debit: 0, credit: s.previousBalance, description: 'Saldo a favor del periodo anterior', thirdPartyId: dian });
    if (d.amountDue) lines.push({ accountId: await acc('ivaPayable'), debit: 0, credit: d.amountDue, description: `IVA por pagar declaración ${d.formNumber ?? ''}`.trim(), thirdPartyId: dian });
    if (d.saldoAFavor) lines.push({ accountId: favor, debit: d.saldoAFavor, credit: 0, description: 'Saldo a favor para el siguiente periodo', thirdPartyId: dian });
    const all = await this.rounding(tx, lines, dian);
    if (!all.some((l) => l.debit || l.credit)) return { state: 'SKIP', reason: 'Declaración en ceros: no requiere asiento', date: filedAt };
    return { state: 'POST', voucher: { type: 'NOTE', date: filedAt, description: `Cierre del IVA ${this.label(d)} — formulario ${d.formNumber ?? ''}`.trim(), lines: all } };
  }

  private async payment(tx: Tx, d: TaxDeclaration): Promise<Plan> {
    if (d.status !== 'PAID' || !d.paidAt || !d.paidAmount) return NOT_READY;
    const date = dbDay(d.paidAt);
    if (d.obligation === 'IVA') {
      const settlement = await tx.accountingSourceLog.findFirst({ where: { sourceType: 'TAX_DECLARATION', sourceId: d.id, kind: 'SETTLEMENT' } });
      if (!settlement || settlement.status === 'PENDING') return NOT_READY;
    }
    const dian = await this.dian(tx);
    const money = await this.purchases.moneyAccount(tx, d.paidFromAccountId, d.paidMethod ?? 'TRANSFER');
    const lines: LineSpec[] = [];
    if (d.obligation === 'IVA') {
      lines.push({ accountId: (await this.core.ruleAccount(tx, 'TAX_SETTLEMENT', 'ivaPayable')).id, debit: d.amountDue, credit: 0, description: `Pago IVA ${this.label(d)}`, thirdPartyId: dian });
    } else {
      const data = (d.values as { payment?: RetentionPaymentData }).payment;
      if (!data) return { state: 'SKIP', reason: 'La declaración no tiene el detalle de las retenciones por pagar', date };
      for (const l of data.lines) if (l.amount) lines.push({ accountId: l.accountId, debit: l.amount > 0 ? l.amount : 0, credit: l.amount < 0 ? -l.amount : 0, description: `Pago retenciones ${this.label(d)}`, thirdPartyId: l.thirdPartyId ?? dian });
    }
    if (d.interest) lines.push({ accountId: (await this.core.ruleAccount(tx, 'TAX_SETTLEMENT', 'interest')).id, debit: d.interest, credit: 0, description: 'Intereses de mora', thirdPartyId: dian });
    lines.push({ accountId: money.id, debit: 0, credit: d.paidAmount, description: `Pago a la DIAN formulario ${d.formNumber ?? ''}`.trim(), thirdPartyId: dian });
    const all = await this.rounding(tx, lines, dian);
    return { state: 'POST', voucher: { type: 'DISBURSEMENT', date, description: `Pago ${d.obligation === 'IVA' ? 'IVA' : 'retención en la fuente'} ${this.label(d)} — formulario ${d.formNumber ?? ''}`.trim(), lines: all } };
  }
}

/** Las fechas @db.Date llegan a medianoche UTC: se pasan al inicio del día en Colombia. */
const dbDay = (d: Date) => dayStart(d.toISOString().slice(0, 10));
