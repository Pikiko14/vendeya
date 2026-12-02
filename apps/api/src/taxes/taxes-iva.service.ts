import { Injectable } from '@nestjs/common';
import type { TaxDeclaration } from '@prisma/client';
import {
  computeIvaTotals,
  distributeExact,
  fillForm,
  formatCOP,
  inferIvaRate,
  IVA_PERIODICITIES,
  previousTaxPeriod,
  PURCHASE_TAX_CODES,
  reteIvaWindow,
  TAX_DISCLAIMER,
  TAX_MESSAGES,
  taxPeriodEnded,
  type PurchaseTaxCode,
} from '@vendeya/shared';
import type { IvaSettlementData } from '../accounting/accounting-taxes.plans';
import { bogotaDay, dayStart } from '../accounting/accounting.util';
import { PdfService } from '../orders/pdf.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { formHtml, formLines, renderPdf, workbook } from './taxes-docs';
import { TaxLedgerService, type IvaItem } from './taxes-ledger.service';
import { TaxParamsService } from './taxes-params.service';
import { TaxProfileService } from './taxes-profile.service';
import { dbDay, periodDates, periodOrFail } from './taxes.util';

const GOODS_CONCEPTS = new Set(['COMPRAS', 'AGRICOLAS']);
const SALE_KEYS: Record<string, { income: string; iva?: string }> = {
  '19': { income: 'ingresos.gravados.19', iva: 'iva.generado.19' },
  '5': { income: 'ingresos.gravados.5', iva: 'iva.generado.5' },
  otras: { income: 'ingresos.gravados.otras', iva: 'iva.generado.otras' },
  exentos: { income: 'ingresos.exentos' },
  excluidos: { income: 'ingresos.excluidos' },
  noGravados: { income: 'ingresos.noGravados' },
};

type ReteIvaWindowRow = { period: string; suffered: number; appliedElsewhere: number; available: number; included: boolean; reason: string; byCustomer: Array<{ thirdPartyId: string; amount: number }> };

/**
 * Liquidación del IVA por periodo (bimestral o cuatrimestral) desde el libro contable, borrador del formulario 300
 * casilla por casilla (datos de TaxFormDefinition), conciliación con el libro y exportaciones (JSON, PDF, Excel).
 */
@Injectable()
export class TaxIvaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: TaxLedgerService,
    private readonly params: TaxParamsService,
    private readonly profile: TaxProfileService,
    private readonly pdf: PdfService,
  ) {}

  private read<T>(fn: (tx: Tx) => Promise<T>) {
    return this.prisma.tx(fn, { timeout: 60_000, maxWait: 20_000 });
  }

  private async filed(obligation: 'IVA' | 'RETENCION') {
    return this.prisma.db.taxDeclaration.findMany({ where: { obligation, status: { in: ['FILED', 'PAID'] } } });
  }

  /** Bases de compras (casillas 50–57) desde los documentos del periodo. */
  private async purchaseBases(tx: Tx, gte: Date, lt: Date, values: Record<string, number>) {
    const add = (k: string, v: number) => (values[k] = (values[k] ?? 0) + v);
    const invoices = await tx.purchaseInvoice.findMany({ where: { status: { not: 'VOIDED' }, issueDate: { gte, lt } }, include: { lines: true } });
    for (const inv of invoices)
      for (const l of inv.lines) {
        const t = PURCHASE_TAX_CODES[l.taxCode as PurchaseTaxCode];
        const goods = !!l.variantId || GOODS_CONCEPTS.has(l.withholdingConcept ?? '');
        if (t?.scheme === 'IVA' && t.rate > 0) add(`compras.${goods ? 'bienes' : 'servicios'}.${t.rate === 5 ? '5' : '19'}`, l.base);
        else if (t?.scheme === 'IVA') add('compras.exentas', l.base);
        else add('compras.excluidas', l.base);
      }
    const notes = await tx.purchaseCreditNote.findMany({ where: { issueDate: { gte, lt } }, select: { subtotal: true } });
    add('compras.devoluciones', notes.reduce((s, n) => s + n.subtotal, 0));
    const petty = await tx.pettyCashMovement.findMany({ where: { type: 'EXPENSE', date: { gte, lt } }, select: { amount: true, iva: true } });
    for (const e of petty) {
      const rate = inferIvaRate(e.amount - e.iva, e.iva);
      if (rate === 19 || rate === 5) add(`compras.servicios.${rate}`, e.amount - e.iva);
      else add('compras.excluidas', e.amount - e.iva);
    }
  }

  /** ReteIVA sufrida imputable: el periodo y los dos anteriores (art. 1.6.1.6.6 DUR) sin imputar en otra declaración. */
  private async reteIvaWindowRows(key: string, only: string[] | undefined, filed: TaxDeclaration[]): Promise<ReteIvaWindowRow[]> {
    const applied = new Map<string, number>();
    for (const d of filed) {
      if (d.period === key) continue;
      for (const [p, v] of Object.entries(((d.values ?? {}) as { reteIvaApplied?: Record<string, number> }).reteIvaApplied ?? {})) applied.set(p, (applied.get(p) ?? 0) + Number(v));
    }
    const filedPeriods = new Set(filed.map((d) => d.period));
    const out: ReteIvaWindowRow[] = [];
    for (const q of reteIvaWindow(key)) {
      const p = periodOrFail(q);
      const r = periodDates(p);
      const byCustomer = (await this.read((tx) => this.ledger.reteIvaByCustomer(tx, r.gte, r.lt))).filter((x): x is { thirdPartyId: string; amount: number } => !!x.thirdPartyId);
      const suffered = byCustomer.reduce((s, x) => s + x.amount, 0);
      const appliedElsewhere = applied.get(q) ?? 0;
      let available = Math.max(0, suffered - appliedElsewhere);
      let reason = q === key ? 'ReteIVA que te practicaron en este periodo.' : 'Saldo no imputado de un periodo anterior (puedes imputarlo hasta dos periodos después).';
      if (q !== key && !filedPeriods.has(q)) {
        available = 0;
        reason = 'Se imputa en la declaración de su propio periodo (aún no registrada como presentada).';
      }
      const included = available > 0 && (!only || only.includes(q));
      out.push({ period: q, suffered, appliedElsewhere, available, included, reason, byCustomer });
    }
    return out;
  }

  /** Saldo a favor del periodo anterior: casilla 93 de la declaración presentada o, si no está, el calculado. */
  private async previousBalance(key: string, filed: TaxDeclaration[], depth: number): Promise<{ period: string | null; amount: number; source: 'DECLARATION' | 'COMPUTED' | 'NONE' }> {
    const prev = previousTaxPeriod(key);
    if (!prev) return { period: null, amount: 0, source: 'NONE' };
    const d = filed.find((x) => x.period === prev);
    if (d) {
      const c93 = ((d.values ?? {}) as { casillas?: Array<{ number: number; value: number }> }).casillas?.find((c) => c.number === 93)?.value;
      return { period: prev, amount: c93 ?? d.saldoAFavor, source: 'DECLARATION' };
    }
    const settings = await this.prisma.db.accountingSettings.findFirst({ select: { startDate: true } });
    const p = periodOrFail(prev);
    if (depth >= 6 || !settings?.startDate || dayStart(p.toExclusive) <= settings.startDate) return { period: prev, amount: 0, source: 'NONE' };
    const l = await this.liquidation(prev, { depth: depth + 1 });
    return { period: prev, amount: l.result.saldoAFavor, source: 'COMPUTED' };
  }

  async liquidation(key: string, opts: { reteIvaPeriods?: string[]; depth?: number } = {}) {
    // Anual (`AAAA`): responsables de IVA del Régimen SIMPLE (art. 915 E.T.).
    const p = periodOrFail(key, ['BIMESTER', 'QUADRIMESTER', 'YEAR']);
    const profile = await this.profile.resolved();
    const r = periodDates(p);
    const today = bogotaDay(new Date());
    const [items, settings, filed] = await Promise.all([
      this.read((tx) => this.ledger.ivaItems(tx, r.gte, r.lt)),
      this.prisma.db.accountingSettings.findFirst({ select: { startDate: true } }),
      this.filed('IVA'),
    ]);
    const values: Record<string, number> = {};
    const add = (k: string, v: number) => (values[k] = (values[k] ?? 0) + v);
    let generated = 0;
    let salesReturns = 0;
    let deductible = 0;
    let purchaseReturns = 0;
    let excluded = 0;
    for (const it of items) {
      const saleParts = it.byRate.filter((b) => !b.bucket.startsWith('p:'));
      if (it.kind === 'SALE_RETURN') {
        add('ingresos.devoluciones', it.returnsBase);
        const iva = saleParts.reduce((s, b) => s + b.iva, 0);
        add('iva.devolucionesVentas', iva);
        salesReturns += iva;
      } else
        for (const b of saleParts) {
          const k = SALE_KEYS[b.bucket] ?? SALE_KEYS.otras!;
          add(k.income, b.base);
          if (b.iva) {
            add(k.iva ?? 'iva.generado.otras', b.iva);
            generated += b.iva;
          }
        }
      if (it.ivaDeductible !== 0) {
        excluded += it.excludedDeductible;
        const parts = it.byRate.filter((b) => b.bucket.startsWith('p:'));
        const included = it.includedDeductible;
        if (it.kind === 'PURCHASE_RETURN') {
          add('iva.recuperadoDevolucionesCompras', -included);
          purchaseReturns += -included;
        } else {
          const split = parts.length ? distributeExact(included, parts.map((b) => b.iva)) : [included];
          (parts.length ? parts : [{ bucket: 'p:otras' }]).forEach((b, i) => add(`iva.descontable.${b.bucket.slice(2)}`, split[i]!));
          deductible += included;
        }
      }
    }
    const [window, previous] = await Promise.all([this.reteIvaWindowRows(p.key, opts.reteIvaPeriods, filed), this.previousBalance(p.key, filed, opts.depth ?? 0)]);
    const reteIvaApplied = window.filter((w) => w.included).reduce((s, w) => s + w.available, 0);
    await this.read((tx) => this.purchaseBases(tx, r.gte, r.lt, values));
    values['iva.retencionesSufridas'] = reteIvaApplied;
    values['iva.saldoFavorAnterior'] = previous.amount;
    const totals = computeIvaTotals({ generated, purchaseReturns, deductible, salesReturns, reteIvaSuffered: reteIvaApplied, previousBalance: previous.amount });
    values['iva.saldoPagar'] = totals.toPay;
    values['iva.saldoFavor'] = totals.saldoAFavor;
    const def = await this.params.formFor('300', p.months[0]!);
    const casillas = fillForm(def, values);
    const c = (n: number) => casillas.find((x) => x.number === n)?.value ?? 0;
    const result = { toPay: c(88), saldoAFavor: c(93) || c(89) };

    // Conciliación con el libro (mismos comprobantes, sin las declaraciones).
    const ledgerGenerated = items.reduce((s, i) => s + i.ivaGenerated, 0);
    const ledgerDeductible = items.reduce((s, i) => s + i.ivaDeductible, 0);
    const current = window.find((w) => w.period === p.key)!;
    const gapsFrom = settings?.startDate && settings.startDate > r.gte ? settings.startDate : r.gte;
    const gaps = gapsFrom < r.lt ? await this.read((tx) => this.ledger.postingGaps(tx, gapsFrom, r.lt, 'IVA')) : { pendingPostings: 0, unpostedSalesDocuments: 0, unpostedPurchases: 0 };
    const excludedItems = items.filter((i) => i.excludedDeductible !== 0);
    const docDifferences = items.filter((i) => i.difference !== 0).map((i) => ({ voucherId: i.voucherId, voucher: i.voucher, description: i.description, document: i.documentIva, ledger: i.kind === 'PURCHASE' || i.kind === 'PURCHASE_RETURN' ? i.ivaDeductible : i.ivaGenerated, difference: i.difference, links: i.links }));
    const generatedDiff = ledgerGenerated - (generated - salesReturns);
    const deductibleDiff = ledgerDeductible - (deductible - purchaseReturns) - excluded;
    const messages: string[] = [];
    if (excluded) messages.push(`Hay ${formatCOP(excluded)} de IVA de compras en la contabilidad sin soporte válido: no se incluye en la declaración. Tu contador debe reclasificarlo al costo o gasto (o conseguir la factura).`);
    if (gaps.pendingPostings) messages.push(`${gaps.pendingPostings} movimiento(s) del periodo no se pudieron contabilizar: revísalos en Contabilidad → Pendientes antes de declarar.`);
    if (gaps.unpostedSalesDocuments) messages.push(`${gaps.unpostedSalesDocuments} factura(s) o nota(s) electrónica(s) aceptada(s) del periodo aún no están en la contabilidad.`);
    if (gaps.unpostedPurchases) messages.push(`${gaps.unpostedPurchases} compra(s) o gasto(s) del periodo aún no están en la contabilidad.`);
    if (docDifferences.length) messages.push(`${docDifferences.length} comprobante(s) tienen un IVA distinto al de su documento.`);
    if (items.some((i) => i.kind === 'MANUAL')) messages.push('Hay movimientos manuales que afectan el IVA: revisa que deban ir en la declaración.');
    const reconciliation = {
      ledger: { generated: ledgerGenerated, deductible: ledgerDeductible, reteIva: current.suffered },
      liquidation: { generated: generated - salesReturns, deductible: deductible - purchaseReturns, reteIva: current.included ? current.available : 0 },
      explained: { excludedDeductible: excluded, reteIvaFromOtherPeriods: reteIvaApplied - (current.included ? current.available : 0) },
      unexplained: { generated: generatedDiff, deductible: deductibleDiff },
      gaps,
      documentDifferences: docDifferences,
      /** El borrador cuadra con el libro (las únicas diferencias son las explicadas). */
      balanced: generatedDiff === 0 && deductibleDiff === 0,
      /** Además no hay pendientes, documentos sin contabilizar ni diferencias con los documentos. */
      complete: generatedDiff === 0 && deductibleDiff === 0 && !gaps.pendingPostings && !gaps.unpostedSalesDocuments && !gaps.unpostedPurchases && !docDifferences.length,
      messages,
    };
    const declaration = await this.prisma.db.taxDeclaration.findFirst({ where: { obligation: 'IVA', period: p.key, jurisdiction: '' } });
    const due = await this.params.dueDate('IVA', p.key, profile);
    const ended = taxPeriodEnded(p.key, today);
    const settlement: IvaSettlementData = {
      generated: generated - salesReturns,
      deductible: deductible - purchaseReturns,
      reteIva: (() => {
        const map = new Map<string, number>();
        for (const w of window.filter((x) => x.included)) {
          const parts = distributeExact(w.available, w.byCustomer.map((b) => Math.max(0, b.amount)));
          w.byCustomer.forEach((b, i) => map.set(b.thirdPartyId, (map.get(b.thirdPartyId) ?? 0) + parts[i]!));
        }
        return [...map.entries()].map(([thirdPartyId, amount]) => ({ thirdPartyId, amount })).filter((x) => x.amount);
      })(),
      previousBalance: previous.amount,
    };
    return {
      obligation: 'IVA' as const,
      period: p.key,
      label: p.label,
      from: p.from,
      to: p.to,
      periodicity: p.kind === 'BIMESTER' ? ('BIMESTRAL' as const) : p.kind === 'YEAR' ? ('ANUAL' as const) : ('CUATRIMESTRAL' as const),
      periodicityLabel: p.kind === 'YEAR' ? 'Una vez al año (Régimen SIMPLE)' : IVA_PERIODICITIES[p.kind === 'BIMESTER' ? 'BIMESTRAL' : 'CUATRIMESTRAL'].friendly,
      matchesProfile: p.kind === 'YEAR' || !profile.periodicity || IVA_PERIODICITIES[profile.periodicity].prefix === p.code[0],
      ended,
      estimated: !ended,
      estimatedNote: ended ? null : TAX_MESSAGES.PERIOD_NOT_ENDED,
      dueDate: due?.dueDate ?? null,
      dueDateVerified: due?.verified ?? false,
      totals,
      result,
      values,
      form: { form: '300', version: def.version, name: def.name, verified: def.verified, rounding: def.rounding, source: def.source, notes: def.notes ?? null, casillas },
      reteIvaWindow: window.map(({ byCustomer: _b, ...w }) => w),
      reteIvaApplied: Object.fromEntries(window.filter((w) => w.included).map((w) => [w.period, w.available])),
      previousBalance: previous,
      details: items,
      excluded: excludedItems.map((i) => ({ voucherId: i.voucherId, voucher: i.voucher, date: i.date, description: i.description, thirdPartyName: i.thirdPartyName, amount: i.excludedDeductible, reason: i.excludedReason, links: i.links })),
      reconciliation,
      settlement,
      declaration: declaration ? { id: declaration.id, status: declaration.status, formNumber: declaration.formNumber, filedAt: dbDay(declaration.filedAt), amountDue: declaration.amountDue, saldoAFavor: declaration.saldoAFavor, paidAt: dbDay(declaration.paidAt) } : null,
      profile: { nit: profile.nit, dv: profile.dv, name: profile.name, personType: profile.personType, periodicity: profile.periodicity, periodicityConfirmed: profile.periodicityConfirmed },
      disclaimer: TAX_DISCLAIMER,
    };
  }

  // ───── Exportaciones ─────

  private header(l: Awaited<ReturnType<TaxIvaService['liquidation']>>) {
    return {
      title: `Formulario 300 — IVA ${l.label}`,
      subtitle: `${l.profile.name} · NIT ${l.profile.nit ?? 'sin NIT'}${l.profile.dv !== null ? `-${l.profile.dv}` : ''} · ${l.periodicityLabel}`,
      rows: [
        ['Periodo', `${l.from} a ${l.to}`],
        ['Vence', l.dueDate ?? 'Sin fecha en el calendario'],
        ['Versión del formulario', `${l.form.version}${l.form.verified ? '' : ' (por validar)'}`],
        ['Estado', l.declaration ? l.declaration.status : 'PENDIENTE'],
        ['Total saldo a pagar (casilla 88)', formatCOP(l.result.toPay)],
        ['Saldo a favor (casilla 93)', formatCOP(l.result.saldoAFavor)],
      ] as Array<[string, string]>,
    };
  }

  async pdfFile(key: string) {
    const l = await this.liquidation(key);
    const h = this.header(l);
    const notes = [...l.reconciliation.messages, ...(l.estimatedNote ? [l.estimatedNote] : [])];
    const pdf = await renderPdf(this.pdf, formHtml(h, l.form.casillas, notes), formLines(h, l.form.casillas, notes));
    return { buffer: pdf, name: `formulario-300-${l.period}` };
  }

  async xlsxFile(key: string) {
    const l = await this.liquidation(key);
    const buffer = await workbook([
      { name: 'Formulario 300', title: `Formulario 300 — IVA ${l.label}`, header: ['Casilla', 'Sección', 'Concepto', 'Valor'], rows: l.form.casillas.map((c) => [c.number, c.section, c.label, c.value]), widths: [9, 26, 70, 18] },
      {
        name: 'Detalle',
        title: `Detalle por documento — ${l.label}`,
        header: ['Fecha', 'Comprobante', 'Tipo', 'Tercero', 'Descripción', 'IVA generado', 'IVA descontable', 'Excluido', 'Motivo', 'ReteIVA'],
        rows: l.details.map((i: IvaItem) => [i.date, i.voucher, i.kind, i.thirdPartyName ?? '', i.description, i.ivaGenerated, i.ivaDeductible, i.excludedDeductible, i.excludedReason ?? '', i.reteIva]),
        widths: [12, 12, 16, 30, 40, 16, 16, 14, 40, 14],
      },
      {
        name: 'Conciliación',
        header: ['Concepto', 'Libro', 'Liquidación', 'Explicado', 'Sin explicar'],
        rows: [
          ['IVA generado (neto de devoluciones)', l.reconciliation.ledger.generated, l.reconciliation.liquidation.generated, 0, l.reconciliation.unexplained.generated],
          ['IVA descontable (neto de devoluciones)', l.reconciliation.ledger.deductible, l.reconciliation.liquidation.deductible, l.reconciliation.explained.excludedDeductible, l.reconciliation.unexplained.deductible],
          ['ReteIVA que te practicaron (periodo)', l.reconciliation.ledger.reteIva, l.reconciliation.liquidation.reteIva, 0, 0],
          ...l.reconciliation.messages.map((m) => [m, '', '', '', '']),
        ],
        widths: [60, 16, 16, 16, 16],
      },
    ]);
    return { buffer, name: `formulario-300-${l.period}` };
  }
}
