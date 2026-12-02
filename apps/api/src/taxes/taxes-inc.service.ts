import { Injectable } from '@nestjs/common';
import {
  computeInvoice,
  FISCAL_PANEL_ROUTES,
  fillForm,
  formatCOP,
  incResponsibility,
  plasticBagTax,
  SIMPLE_GROUPS,
  simpleAnticipoExempt,
  TAX_B_MESSAGES,
  TAX_CODES,
  TAX_DISCLAIMER,
  TAX_MESSAGES,
  taxPeriodEnded,
  taxProfileBSchema,
  taxCodeFromRate,
  voucherDisplayNumber,
  type SimpleGroup,
  type TaxCode,
  type VoucherType,
} from '@vendeya/shared';
import { bogotaDay, distribute } from '../accounting/accounting.util';
import { AuditService } from '../audit/audit.service';
import { requireMerchantId } from '../common/context';
import { FiscalProfileService } from '../fiscal/fiscal-profile.service';
import { PdfService } from '../orders/pdf.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { formHtml, formLines, renderPdf } from './taxes-docs';
import type { PaymentLinesData } from './taxes-local.service';
import { TaxLedgerService } from './taxes-ledger.service';
import { TaxParamsService } from './taxes-params.service';
import { TaxProfileService } from './taxes-profile.service';
import { dbDay, periodDates, periodOrFail, sourceLink, voucherLink } from './taxes.util';

const pesos = (cents: bigint | number) => Math.round(Number(cents) / 100);

export type IncItem = {
  voucherId: string;
  voucher: string;
  date: string;
  description: string;
  sourceType: string | null;
  sourceId: string | null;
  reversal: boolean;
  /** INC y bolsas en el libro (24950501 y 24950502, crédito − débito). */
  inc: number;
  bagsTax: number;
  /** Base del 8 % y bolsas según el documento (pedido, venta POS o factura electrónica). */
  base: number;
  bags: number;
  documentInc: number | null;
  difference: number;
  warnings: string[];
  links: { voucher: string; source: string | null };
};

/**
 * Impuesto nacional al consumo (restaurantes, cafeterías y bares, 8 %) y a las bolsas plásticas: perfil de la parte B
 * (régimen, grupo SIMPLE, responsable del INC, franquicia, bolsas), sugerencia de responsabilidad (3.500 UVT) y
 * liquidación bimestral desde el libro (24950501 y 24950502) con el borrador del formulario 310.
 */
@Injectable()
export class TaxIncService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly params: TaxParamsService,
    private readonly profile: TaxProfileService,
    private readonly ledger: TaxLedgerService,
    private readonly audit: AuditService,
    private readonly pdf: PdfService,
    private readonly fiscal: FiscalProfileService,
  ) {}

  private read<T>(fn: (tx: Tx) => Promise<T>) {
    return this.prisma.tx(fn, { timeout: 60_000, maxWait: 20_000 });
  }

  /** Ingresos brutos del año (contabilidad) o los que escribió el contador. */
  async yearIncome(year: number) {
    const tp = await this.prisma.db.taxProfile.findFirst({ select: { prevYearIncome: true } });
    const typed = (tp?.prevYearIncome ?? {}) as Record<string, number>;
    if (typed[String(year)] !== undefined) return { amount: Number(typed[String(year)]), complete: true, source: 'ACCOUNTANT' as const };
    const g = await this.profile.grossIncome(year);
    return { amount: g.amount, complete: g.complete, source: 'ACCOUNTING' as const };
  }

  /**
   * Perfil de la parte B con las sugerencias (INC y exoneración de anticipos del SIMPLE). Régimen, grupo SIMPLE,
   * impuesto al consumo y bolsas salen de los datos fiscales unificados; los ingresos escritos por el contador siguen
   * en TaxProfile.
   */
  async profileB(yearParam?: number) {
    const year = yearParam ?? Number(bogotaDay(new Date()).slice(0, 4));
    const [b, p, nat, natPrev, uvtPrev, prev, ests, incProducts] = await Promise.all([
      this.fiscal.business(),
      this.profile.resolved(),
      this.params.national(year),
      this.params.national(year - 1),
      this.params.uvt(year - 1),
      this.yearIncome(year - 1),
      this.fiscal.establishmentRows(),
      this.prisma.db.product.count({ where: { taxCode: 'INC_8', deletedAt: null } as never }),
    ]);
    const thresholdUvt = nat?.inc.nonResponsibleUvt ?? natPrev?.inc.nonResponsibleUvt ?? 3500;
    // Establecimientos para el INC: las sedes que venden comidas y bebidas (o todas las que declaran ICA).
    const incLocations = ests.filter((e) => e.sellsWithInc).length;
    const inc = incResponsibility({ personType: p.personType, prevYearIncome: prev.complete ? prev.amount : null, uvtPrevYear: uvtPrev, thresholdUvt, establishments: Math.max(1, incLocations || ests.length), franchise: b.incFranchise });
    const sellsInc = incProducts > 0 || incLocations > 0;
    const incResponsible = b.incResponsible ?? (sellsInc && inc.responsible);
    const taxRegime = b.effectiveTaxRegime;
    const exemptUvt = nat?.simple.exemptAnticipoUvt ?? 3500;
    const exempt = simpleAnticipoExempt({ personType: p.personType, prevYearIncome: prev.complete ? prev.amount : null, uvtPrevYear: uvtPrev, exemptUpToUvt: exemptUvt });
    const notices: string[] = [];
    if (taxRegime === 'SIMPLE') {
      notices.push(TAX_B_MESSAGES.SIMPLE_NO_ICA, TAX_B_MESSAGES.SIMPLE_NO_RETENTION);
      if (p.responsableIva) notices.push(TAX_B_MESSAGES.SIMPLE_IVA_ANNUAL);
      if (!b.simpleGroup) notices.push(TAX_B_MESSAGES.SIMPLE_GROUP_REQUIRED);
      if (exempt) notices.push(TAX_B_MESSAGES.SIMPLE_EXEMPT);
      if (incResponsible) notices.push('En el SIMPLE el impuesto al consumo se paga con el anticipo bimestral (se suma el 8 %) y la declaración anual del SIMPLE, no en el formulario 310.');
    }
    if (b.incFranchise) notices.push(TAX_B_MESSAGES.INC_FRANCHISE);
    return {
      year,
      taxRegime,
      simpleGroup: (b.simpleGroup as SimpleGroup | null) ?? null,
      simpleGroupLabel: b.simpleGroup ? SIMPLE_GROUPS[b.simpleGroup as SimpleGroup]?.label ?? null : null,
      incResponsible,
      incResponsibleConfirmed: b.incResponsible !== null,
      incFranchise: b.incFranchise,
      plasticBagsEnabled: b.plasticBagsEnabled,
      sellsIncProducts: sellsInc,
      incLocations,
      prevYearIncome: { year: year - 1, ...prev },
      incSuggestion: { ...inc, thresholdUvt },
      simple: { exemptFromAnticipos: exempt, exemptUpToUvt: exemptUvt, thresholdPesos: uvtPrev ? Math.round(exemptUvt * uvtPrev) : null, groups: SIMPLE_GROUPS },
      bagRate: nat ? { year, rate: nat.plasticBag.rate, verified: nat.plasticBag.verified, source: nat.plasticBag.source } : { year, rate: null, verified: false, source: TAX_B_MESSAGES.BAG_RATE_MISSING },
      notices,
      /** Régimen, SIMPLE, impuesto al consumo y bolsas se editan en Configuración → Datos fiscales. */
      fiscalEditUrl: FISCAL_PANEL_ROUTES.business,
    };
  }

  /**
   * Formulario anterior de la parte B (compatibilidad por una versión): régimen, grupo SIMPLE, INC y bolsas van a
   * los datos fiscales unificados; los ingresos del año anterior escritos por el contador quedan en Impuestos.
   */
  async updateProfileB(body: unknown) {
    const dto = taxProfileBSchema.parse(body);
    const { prevYearIncome, ...rest } = dto;
    const fiscal: Record<string, unknown> = { ...rest };
    if (dto.taxRegime === 'ORDINARIO' && dto.simpleGroup === undefined) fiscal.simpleGroup = null;
    const before = await this.prisma.db.taxProfile.findFirst({ select: { prevYearIncome: true } });
    if (Object.keys(fiscal).length) await this.fiscal.patchBusiness(fiscal, 'TAXES');
    if (prevYearIncome) {
      const data = { prevYearIncome: { ...((before?.prevYearIncome ?? {}) as Record<string, number>), [String(prevYearIncome.year)]: prevYearIncome.amount } };
      await this.prisma.db.taxProfile.upsert({ where: { merchantId: requireMerchantId() }, create: data as never, update: data as never });
    }
    // Rastro del formulario de Impuestos (el cambio de cada dato fiscal queda además en fiscal.business_update).
    await this.audit.log('taxes.profile_b', 'TaxProfile', requireMerchantId(), before ? { prevYearIncome: before.prevYearIncome } : null, dto);
    return this.profileB();
  }

  /** Tarifa por bolsa del año (null si no está cargada). */
  async bagRate(year: number) {
    return (await this.params.national(year))?.plasticBag.rate ?? null;
  }

  // ───────────── Detalle por comprobante ─────────────

  private async orderInc(tx: Tx, orderId: string) {
    const o = await tx.order.findFirst({ where: { id: orderId }, include: { items: true } });
    if (!o) return null;
    const pos = await tx.posSale.findFirst({ where: { orderId } });
    const raw = pos
      ? (pos.lines as Array<{ total: number; taxCode: TaxCode }>).map((l) => ({ gross: l.total, taxCode: (l.taxCode in TAX_CODES ? l.taxCode : 'EXCLUIDO') as TaxCode }))
      : o.items.map((i) => ({ gross: i.total, taxCode: taxCodeFromRate(i.taxRate) }));
    const goods = o.total - (pos ? 0 : o.deliveryCost);
    const gross = raw.length ? distribute(Math.max(0, goods), raw.map((l) => Math.max(0, l.gross))) : [];
    const lines = raw.map((l, i) => ({ ...l, gross: gross[i]! })).filter((l) => l.gross > 0);
    const inv = lines.length ? computeInvoice(lines.map((l) => ({ description: 'x', quantity: 1, unitPriceGross: l.gross, taxCode: l.taxCode }))) : null;
    const incLines = inv ? inv.lines.filter((l) => TAX_CODES[l.taxCode as TaxCode]?.scheme === 'INC') : [];
    return { base: incLines.reduce((s, l) => s + l.base, 0), inc: incLines.reduce((s, l) => s + l.tax, 0), bags: o.plasticBags };
  }

  private async edocInc(tx: Tx, documentId: string) {
    const d = await tx.electronicDocument.findFirst({ where: { id: documentId } });
    if (!d) return null;
    const subs = ((d.taxSubtotals ?? []) as Array<{ scheme: string; base: number; tax: number }>).filter((s) => s.scheme === 'INC');
    return { base: subs.reduce((s, x) => s + pesos(x.base), 0), inc: subs.reduce((s, x) => s + pesos(x.tax), 0) || pesos(d.incTotal), bags: 0 };
  }

  async items(tx: Tx, gte: Date, lt: Date, ratePct: number): Promise<IncItem[]> {
    const groups = await this.ledger.rows(tx, gte, lt, ['249505']);
    const out: IncItem[] = [];
    for (const g of groups) {
      let inc = 0;
      let bagsTax = 0;
      for (const e of g.entries) {
        if (e.code.startsWith('24950502')) bagsTax += e.credit - e.debit;
        else if (e.code.startsWith('249505')) inc += e.credit - e.debit;
      }
      const warnings: string[] = [];
      const sign = g.reversal || g.sourceKind === 'CREDIT_NOTE' ? -1 : 1;
      let doc: { base: number; inc: number; bags: number } | null = null;
      if (g.sourceType === 'ORDER' && g.sourceId) doc = await this.orderInc(tx, g.sourceId);
      else if (g.sourceType === 'EDOC' && g.sourceId) doc = await this.edocInc(tx, g.sourceId);
      if (!g.sourceType) warnings.push('Movimiento manual que afecta el impuesto al consumo: revisa que deba ir en la declaración.');
      const base = doc ? sign * doc.base : ratePct ? Math.round((inc * 100) / ratePct) : 0;
      const documentInc = doc ? sign * doc.inc : null;
      const difference = documentInc === null ? 0 : inc - documentInc;
      if (difference) warnings.push(`El impuesto al consumo contabilizado difiere del documento en ${formatCOP(Math.abs(difference))}.`);
      out.push({
        voucherId: g.voucherId,
        voucher: voucherDisplayNumber(g.type as VoucherType, g.number),
        date: g.date,
        description: g.description,
        sourceType: g.sourceType,
        sourceId: g.sourceId,
        reversal: g.reversal,
        inc,
        bagsTax,
        base,
        bags: doc ? sign * doc.bags : 0,
        documentInc,
        difference,
        warnings,
        links: { voucher: voucherLink(g.voucherId), source: sourceLink(g.sourceType, g.sourceId) },
      });
    }
    return out;
  }

  // ───────────── Liquidación bimestral (formulario 310) ─────────────

  async liquidation(key: string) {
    const p = periodOrFail(key, ['BIMESTER']);
    const [profile, pb, nat] = await Promise.all([this.profile.resolved(), this.profileB(p.year), this.params.national(p.year)]);
    const r = periodDates(p);
    const ratePct = nat?.inc.restaurantRatePct ?? 8;
    const items = await this.read((tx) => this.items(tx, r.gte, r.lt, ratePct));
    const simple = pb.taxRegime === 'SIMPLE';
    const incLedger = items.reduce((s, i) => s + i.inc, 0);
    const bagsLedger = items.reduce((s, i) => s + i.bagsTax, 0);
    const bags = items.reduce((s, i) => s + i.bags, 0);
    const base = items.reduce((s, i) => s + i.base, 0);
    const bagRate = nat?.plasticBag.rate ?? null;
    const bagsComputed = bagRate === null ? null : plasticBagTax(bags, bagRate);
    // En el SIMPLE el INC de comidas y bebidas va en el anticipo 2593 y en la declaración anual (DUR 1.6.1.13.2.50 par. 2).
    const incDeclared = simple ? 0 : incLedger;
    const values: Record<string, number> = {
      'inc.base.8': simple ? 0 : base,
      'inc.impuesto.8': incDeclared,
      'bolsas.cantidad.plena': bags,
      'bolsas.impuesto.plena': bagsLedger,
    };
    const def = await this.params.formFor('310', p.months[0]!);
    const casillas = fillForm(def, values);
    const c = (n: number) => casillas.find((x) => x.number === n)?.value ?? 0;
    const messages: string[] = [];
    if (!pb.incResponsible && incLedger) messages.push(`Cobraste ${formatCOP(incLedger)} de impuesto al consumo, pero tu negocio no está marcado como responsable: revisa la configuración con tu contador.`);
    if (pb.incFranchise && incLedger) messages.push(TAX_B_MESSAGES.INC_FRANCHISE);
    if (simple && incLedger) messages.push(`Régimen SIMPLE: los ${formatCOP(incLedger)} de impuesto al consumo se pagan con el anticipo bimestral (formulario 2593), no en el 310.`);
    if (bags && bagRate === null) messages.push(TAX_B_MESSAGES.BAG_RATE_MISSING);
    if (bagsComputed !== null && bagsComputed !== bagsLedger) messages.push(`Bolsas: ${bags} × ${formatCOP(bagRate!)} = ${formatCOP(bagsComputed)}, pero en la contabilidad hay ${formatCOP(bagsLedger)} (ventas de otro año o tarifa cambiada): revísalo.`);
    if (nat && !nat.plasticBag.verified && bags) messages.push(`La tarifa por bolsa de ${p.year} está por validar (${nat.plasticBag.source}).`);
    const docDifferences = items.filter((i) => i.difference !== 0);
    if (docDifferences.length) messages.push(`${docDifferences.length} comprobante(s) tienen un impuesto al consumo distinto al de su documento.`);
    const ended = taxPeriodEnded(p.key, bogotaDay(new Date()));
    const declaration = await this.prisma.db.taxDeclaration.findFirst({ where: { obligation: 'INC', period: p.key, jurisdiction: '' } });
    const due = await this.params.dueDate('INC', p.key, profile);
    const payment: PaymentLinesData = { lines: [...(incDeclared ? [{ role: 'incPayable', thirdPartyId: null, amount: incDeclared }] : []), ...(bagsLedger ? [{ role: 'bagsPayable', thirdPartyId: null, amount: bagsLedger }] : [])] };
    const ops = items.some((i) => (simple ? i.bagsTax : i.inc || i.bagsTax));
    return {
      obligation: 'INC' as const,
      period: p.key,
      label: p.label,
      from: p.from,
      to: p.to,
      responsible: pb.incResponsible,
      plasticBagsEnabled: pb.plasticBagsEnabled,
      taxRegime: pb.taxRegime,
      required: !ended ? pb.incResponsible || pb.plasticBagsEnabled : ops || !!declaration,
      ended,
      estimated: !ended,
      estimatedNote: ended ? null : TAX_MESSAGES.PERIOD_NOT_ENDED,
      dueDate: due?.dueDate ?? null,
      dueDateVerified: due?.verified ?? false,
      totals: { base: values['inc.base.8'], inc: incDeclared, incLedger, bags, bagRate, bagsTax: bagsLedger, bagsComputed, total: incDeclared + bagsLedger },
      result: { toPay: c(52) },
      values,
      form: { form: '310', version: def.version, name: def.name, verified: def.verified, rounding: def.rounding, source: def.source, notes: def.notes ?? null, casillas },
      details: items,
      reconciliation: { ledger: { inc: incLedger, bags: bagsLedger }, liquidation: { inc: incDeclared, bags: bagsLedger }, documentDifferences: docDifferences.map((i) => ({ voucherId: i.voucherId, voucher: i.voucher, document: i.documentInc, ledger: i.inc, difference: i.difference, links: i.links })), balanced: true },
      messages,
      payment,
      declaration: declaration ? { id: declaration.id, status: declaration.status, formNumber: declaration.formNumber, filedAt: dbDay(declaration.filedAt), amountDue: declaration.amountDue, paidAt: dbDay(declaration.paidAt) } : null,
      profile: { nit: profile.nit, dv: profile.dv, name: profile.name },
      disclaimer: TAX_DISCLAIMER,
    };
  }

  async pdfFile(key: string) {
    const l = await this.liquidation(key);
    const h = { title: `Formulario 310 — Impuesto al consumo ${l.label}`, subtitle: `${l.profile.name} · NIT ${l.profile.nit ?? 'sin NIT'}${l.profile.dv !== null ? `-${l.profile.dv}` : ''}`, rows: [['Vence', l.dueDate ?? 'Sin fecha en el calendario'], ['Total saldo a pagar (casilla 52)', formatCOP(l.result.toPay)]] as Array<[string, string]> };
    const notes = [...l.messages, ...(l.estimatedNote ? [l.estimatedNote] : [])];
    return { buffer: await renderPdf(this.pdf, formHtml(h, l.form.casillas, notes), formLines(h, l.form.casillas, notes)), name: `formulario-310-${l.period}` };
  }
}
