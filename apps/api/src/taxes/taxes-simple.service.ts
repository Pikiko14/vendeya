import { Injectable } from '@nestjs/common';
import {
  computeSimpleAnnual,
  computeSimpleAnticipo,
  fillForm,
  formatCOP,
  SIMPLE_GROUPS,
  TAX_B_MESSAGES,
  TAX_DISCLAIMER,
  TAX_MESSAGES,
  taxPeriodEnded,
  type SimpleGroup,
} from '@vendeya/shared';
import { bogotaDay } from '../accounting/accounting.util';
import { requireMerchantId } from '../common/context';
import { PdfService } from '../orders/pdf.service';
import { PrismaService } from '../prisma/prisma.service';
import { formHtml, formLines, renderPdf } from './taxes-docs';
import { TaxIncService } from './taxes-inc.service';
import { TaxLocalService, type PaymentLinesData } from './taxes-local.service';
import { TaxParamsService } from './taxes-params.service';
import { TaxProfileService } from './taxes-profile.service';
import { dbDay, periodDates, periodOrFail } from './taxes.util';

/** Lo que guarda la declaración anual del SIMPLE para su asiento (pesos exactos). */
export type SimpleAnnualSettlementData = { simple: number; inc: number; anticiposApplied: number };

/**
 * Régimen SIMPLE: anticipo bimestral (recibo 2593: ingresos × tarifa consolidada del grupo según el rango de ingresos
 * del bimestre en UVT, con el ICA consolidado por municipio integrado y el 8 % del INC adicionado) y declaración anual
 * (260: tarifa anual + INC − anticipos). Personas naturales con ingresos del año anterior ≤ 3.500 UVT: sin anticipos.
 */
@Injectable()
export class TaxSimpleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly params: TaxParamsService,
    private readonly profile: TaxProfileService,
    private readonly local: TaxLocalService,
    private readonly inc: TaxIncService,
    private readonly pdf: PdfService,
  ) {}

  /** INC del rango en el libro (24950501, crédito − débito; sin declaraciones). */
  private async incOf(from: string, toExclusive: string) {
    const m = requireMerchantId();
    const r = periodDates({ from, toExclusive });
    const [row] = await this.prisma.tx((tx) =>
      tx.$queryRaw<Array<{ t: bigint | null }>>`
        SELECT coalesce(sum(e.credit - e.debit), 0)::bigint AS t
        FROM "AccountingEntry" e JOIN "AccountingVoucher" v ON v.id = e."voucherId" JOIN "AccountingAccount" a ON a.id = e."accountId"
        WHERE e."merchantId" = ${m}::uuid AND v.status = 'POSTED' AND e.date >= ${r.gte} AND e.date < ${r.lt}
          AND coalesce(v."sourceType", '') <> 'TAX_DECLARATION' AND a.code LIKE '249505%' AND a.code NOT LIKE '24950502%'`,
    );
    return Number(row?.t ?? 0);
  }

  /** Anticipo bimestral (`AAAA-B1`…`B6`) o declaración anual (`AAAA`). */
  async liquidation(key: string) {
    const p = periodOrFail(key, ['BIMESTER', 'YEAR']);
    return p.kind === 'YEAR' ? this.annual(p.key) : this.anticipo(p.key);
  }

  private async base(key: string) {
    const p = periodOrFail(key, ['BIMESTER', 'YEAR']);
    const [profile, pb, nat, uvt] = await Promise.all([this.profile.resolved(), this.inc.profileB(p.year), this.params.national(p.year), this.params.uvt(p.year)]);
    const attr = await this.local.attribution(p.from, p.toExclusive);
    const income = attr.total.income - attr.total.returns;
    const incAmount = await this.incOf(p.from, p.toExclusive);
    const group = pb.simpleGroup;
    const messages: string[] = [];
    if (pb.taxRegime !== 'SIMPLE') messages.push(TAX_B_MESSAGES.NOT_SIMPLE);
    if (!group) messages.push(TAX_B_MESSAGES.SIMPLE_GROUP_REQUIRED);
    if (!uvt) messages.push(`Falta la UVT de ${p.year}: pídele a la plataforma que la cargue.`);
    if (!nat) messages.push(`Faltan las tablas del SIMPLE de ${p.year}: pídele a la plataforma que las cargue.`);
    else if (!nat.simple.verified) messages.push(`Las tablas del SIMPLE de ${p.year} están por validar.`);
    if (attr.total.unassigned) messages.push(`${formatCOP(attr.total.unassigned)} de ingresos no están asignados a ningún municipio (registra tus establecimientos).`);
    return { p, profile, pb, nat, uvt, attr, income, incAmount, group, messages };
  }

  async anticipo(key: string) {
    const { p, profile, pb, nat, uvt, attr, income, incAmount, group, messages } = await this.base(key);
    const icaByCity: Array<{ cityCode: string; name: string; income: number; perMil: number | null }> = [];
    for (const [cityCode, b] of attr.byCity) {
      const cfg = await this.params.municipal(cityCode, p.year);
      const perMil = group ? (cfg?.ica.simpleConsolidated?.find((x) => x.group === group)?.perMil ?? null) : null;
      icaByCity.push({ cityCode, name: cfg?.name ?? (await this.params.cityName(cityCode)), income: b.income - b.returns, perMil });
    }
    const comp = computeSimpleAnticipo({ income, uvt: uvt ?? 0, group: (group ?? '2') as SimpleGroup, table: nat?.simple.anticipo ?? [], inc: incAmount, icaByCity });
    if (comp.rate && !comp.rate.verified) messages.push(`Tarifa por validar: ${comp.rate.note ?? 'rango sin confirmar en la norma.'}`);
    messages.push(...comp.warnings);
    const exempt = pb.simple.exemptFromAnticipos;
    if (exempt) messages.push(TAX_B_MESSAGES.SIMPLE_EXEMPT);
    const values: Record<string, number> = { 'simple.ingresos': income, 'simple.impuesto': group ? comp.simple : 0, 'simple.ica': group ? comp.icaTotal : 0, 'simple.inc': comp.inc };
    const def = await this.params.formFor('2593', p.months[0]!);
    const casillas = fillForm(def, values);
    const c = (n: number) => casillas.find((x) => x.number === n)?.value ?? 0;
    const ended = taxPeriodEnded(p.key, bogotaDay(new Date()));
    const declaration = await this.prisma.db.taxDeclaration.findFirst({ where: { obligation: 'SIMPLE_ANTICIPO', period: p.key, jurisdiction: '' } });
    const due = await this.params.dueDate('SIMPLE_ANTICIPO', p.key, profile);
    const toPay = c(30);
    const payment: PaymentLinesData = { lines: toPay ? [{ role: 'simpleAdvance', thirdPartyId: null, amount: toPay }] : [] };
    return {
      obligation: 'SIMPLE_ANTICIPO' as const,
      period: p.key,
      label: p.label,
      from: p.from,
      to: p.to,
      taxRegime: pb.taxRegime,
      group,
      groupLabel: group ? SIMPLE_GROUPS[group].label : null,
      exempt,
      required: pb.taxRegime === 'SIMPLE' && !exempt,
      ended,
      estimated: !ended,
      estimatedNote: ended ? null : TAX_MESSAGES.PERIOD_NOT_ENDED,
      dueDate: due?.dueDate ?? null,
      dueDateVerified: due?.verified ?? false,
      totals: { income, incomeUvt: comp.incomeUvt, uvt, ratePct: comp.rate?.ratePct ?? null, range: comp.rate ? { fromUvt: comp.rate.fromUvt, toUvt: comp.rate.toUvt, verified: comp.rate.verified } : null, simple: comp.simple, icaTotal: comp.icaTotal, national: comp.national, inc: comp.inc, total: comp.total },
      ica: comp.ica,
      result: { toPay },
      values,
      form: { form: '2593', version: def.version, name: def.name, verified: def.verified, rounding: def.rounding, source: def.source, notes: def.notes ?? null, casillas },
      messages,
      payment,
      declaration: declaration ? { id: declaration.id, status: declaration.status, formNumber: declaration.formNumber, filedAt: dbDay(declaration.filedAt), amountDue: declaration.amountDue, paidAt: dbDay(declaration.paidAt) } : null,
      profile: { nit: profile.nit, dv: profile.dv, name: profile.name },
      disclaimer: TAX_DISCLAIMER,
    };
  }

  async annual(key: string) {
    const { p, profile, pb, nat, uvt, income, incAmount, group, messages } = await this.base(key);
    const anticipoRows = await this.prisma.db.taxDeclaration.findMany({ where: { obligation: 'SIMPLE_ANTICIPO', period: { startsWith: `${p.year}-` }, status: { in: ['FILED', 'PAID'] } } });
    const anticipos = anticipoRows.reduce((s, d) => s + d.amountDue, 0);
    const comp = computeSimpleAnnual({ income, uvt: uvt ?? 0, group: (group ?? '2') as SimpleGroup, table: nat?.simple.annual ?? [], inc: incAmount, anticipos });
    const values: Record<string, number> = { 'simple.ingresos': income, 'simple.impuesto': group ? comp.simple : 0, 'simple.inc': comp.inc, 'simple.anticipos': anticipos };
    const def = await this.params.formFor('260', p.months[0]!);
    const casillas = fillForm(def, values);
    const c = (n: number) => casillas.find((x) => x.number === n)?.value ?? 0;
    const ended = taxPeriodEnded(p.key, bogotaDay(new Date()));
    const declaration = await this.prisma.db.taxDeclaration.findFirst({ where: { obligation: 'SIMPLE_ANUAL', period: p.key, jurisdiction: '' } });
    const due = await this.params.dueDate('SIMPLE_ANUAL', p.key, profile);
    if (!due) messages.push(TAX_MESSAGES.CALENDAR_MISSING);
    const total = (group ? comp.simple : 0) + comp.inc;
    const settlement: SimpleAnnualSettlementData = { simple: group ? comp.simple : 0, inc: comp.inc, anticiposApplied: Math.min(anticipos, total) };
    return {
      obligation: 'SIMPLE_ANUAL' as const,
      period: p.key,
      label: p.label,
      from: p.from,
      to: p.to,
      taxRegime: pb.taxRegime,
      group,
      groupLabel: group ? SIMPLE_GROUPS[group].label : null,
      required: pb.taxRegime === 'SIMPLE',
      ended,
      estimated: !ended,
      estimatedNote: ended ? null : TAX_MESSAGES.PERIOD_NOT_ENDED,
      dueDate: due?.dueDate ?? null,
      dueDateVerified: due?.verified ?? false,
      totals: { income, incomeUvt: comp.incomeUvt, uvt, ratePct: comp.rate?.ratePct ?? null, simple: comp.simple, inc: comp.inc, total, anticipos, toPay: comp.toPay, saldoAFavor: comp.saldoAFavor },
      anticipos: anticipoRows.map((d) => ({ period: d.period, status: d.status, amount: d.amountDue })),
      result: { toPay: c(40), saldoAFavor: c(41) },
      values,
      form: { form: '260', version: def.version, name: def.name, verified: def.verified, rounding: def.rounding, source: def.source, notes: def.notes ?? null, casillas },
      messages,
      settlement,
      declaration: declaration ? { id: declaration.id, status: declaration.status, formNumber: declaration.formNumber, filedAt: dbDay(declaration.filedAt), amountDue: declaration.amountDue, saldoAFavor: declaration.saldoAFavor, paidAt: dbDay(declaration.paidAt) } : null,
      profile: { nit: profile.nit, dv: profile.dv, name: profile.name },
      disclaimer: TAX_DISCLAIMER,
    };
  }

  async pdfFile(key: string) {
    const l = await this.liquidation(key);
    const h = { title: `${l.form.name} — ${l.label}`, subtitle: `${l.profile.name} · NIT ${l.profile.nit ?? 'sin NIT'}${l.profile.dv !== null ? `-${l.profile.dv}` : ''}`, rows: [['Vence', l.dueDate ?? 'Sin fecha en el calendario'], ['Valor a pagar', formatCOP(l.result.toPay)]] as Array<[string, string]> };
    const notes = [...(l.form.notes ? [l.form.notes] : []), ...l.messages];
    return { buffer: await renderPdf(this.pdf, formHtml(h, l.form.casillas, notes), formLines(h, l.form.casillas, notes)), name: `simple-${l.form.form}-${l.period}` };
  }
}
