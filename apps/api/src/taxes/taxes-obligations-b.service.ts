import { Injectable, Logger } from '@nestjs/common';
import { daysBetween, dueInText, fiscalDeepLink, municipalDueDate, parseTaxPeriod, TAX_B_MESSAGES, TAX_OBLIGATIONS, taxPeriodEnded, taxPeriodsOfYear, type TaxObligation } from '@vendeya/shared';
import { FiscalProfileService } from '../fiscal/fiscal-profile.service';
import { PrismaService } from '../prisma/prisma.service';
import type { Obligation } from './taxes-calendar.service';
import { TaxIncService } from './taxes-inc.service';
import { TaxLocalService } from './taxes-local.service';
import { TaxParamsService } from './taxes-params.service';
import type { ResolvedTaxProfile } from './taxes-profile.service';
import { TaxSimpleService } from './taxes-simple.service';
import { periodDates } from './taxes.util';

export const B_OBLIGATIONS: TaxObligation[] = ['ICA', 'RETEICA', 'INC', 'SIMPLE_ANTICIPO', 'SIMPLE_ANUAL'];

/** Enlace del panel para una obligación (IVA y retención: los de la parte A). */
export function obligationLink(obligation: TaxObligation, period: string, jurisdiction?: string | null) {
  switch (obligation) {
    case 'IVA':
      return `/impuestos/iva/${period}`;
    case 'RETENCION':
      return `/impuestos/retenciones/${period}`;
    case 'ICA':
      return `/impuestos/ica/${jurisdiction}/${period}`;
    case 'RETEICA':
      return `/impuestos/reteica/${jurisdiction}/${period}`;
    case 'INC':
      return `/impuestos/consumo/${period}`;
    default:
      return `/impuestos/simple/${period}`;
  }
}

/** Frase para avisos y pendientes («la declaración de ICA de Bogotá D.C. de noviembre-diciembre de 2026»). */
export function obligationPhrase(o: { obligation: TaxObligation; periodLabel: string; jurisdictionName?: string | null }) {
  switch (o.obligation) {
    case 'IVA':
      return `la declaración de IVA de ${o.periodLabel}`;
    case 'RETENCION':
      return `la declaración de retenciones de ${o.periodLabel}`;
    case 'ICA':
      return `la declaración de ICA de ${o.jurisdictionName ?? ''} de ${o.periodLabel}`.replace('  ', ' ');
    case 'RETEICA':
      return `la declaración de ReteICA de ${o.jurisdictionName ?? ''} de ${o.periodLabel}`.replace('  ', ' ');
    case 'INC':
      return `la declaración del impuesto al consumo (310) de ${o.periodLabel}`;
    case 'SIMPLE_ANTICIPO':
      return `el anticipo del SIMPLE de ${o.periodLabel}`;
    default:
      return `la declaración anual del SIMPLE del ${o.periodLabel}`;
  }
}

/**
 * Obligaciones de la parte B para el calendario, el inicio, los avisos y los pendientes del inicio contable:
 * ICA por ciudad (según régimen y periodicidad), ReteICA por ciudad (si practica ReteICA en Compras), impuesto al
 * consumo (responsable o con bolsas) y SIMPLE (anticipos y anual). Lo que el SIMPLE reemplaza no se lista.
 */
@Injectable()
export class TaxObligationsBService {
  private readonly logger = new Logger('TaxesB');

  constructor(
    private readonly prisma: PrismaService,
    private readonly params: TaxParamsService,
    private readonly local: TaxLocalService,
    private readonly inc: TaxIncService,
    private readonly simple: TaxSimpleService,
    private readonly fiscal: FiscalProfileService,
  ) {}

  /** Meses con movimientos de ingresos, ReteICA practicada e impuesto al consumo. */
  private async activity(year: number) {
    const r = periodDates({ from: `${year}-01-01`, toExclusive: `${year + 1}-01-01` });
    const rows = await this.prisma.tx((tx) =>
      tx.$queryRaw<Array<{ month: string; ret: bigint; inc: bigint }>>`
        SELECT to_char(e.date - interval '5 hours', 'YYYY-MM') AS month,
               count(*) FILTER (WHERE a.code LIKE '2368%')::bigint AS ret,
               count(*) FILTER (WHERE a.code LIKE '249505%')::bigint AS inc
        FROM "AccountingEntry" e JOIN "AccountingVoucher" v ON v.id = e."voucherId" JOIN "AccountingAccount" a ON a.id = e."accountId"
        WHERE e."merchantId" = current_setting('app.merchant_id')::uuid AND v.status = 'POSTED' AND e.date >= ${r.gte} AND e.date < ${r.lt}
          AND coalesce(v."sourceType", '') <> 'TAX_DECLARATION' AND (a.code LIKE '2368%' OR a.code LIKE '249505%')
        GROUP BY 1`,
    );
    return new Map(rows.map((x) => [x.month, { ret: Number(x.ret), inc: Number(x.inc) }]));
  }

  async list(year: number, profile: ResolvedTaxProfile, today: string): Promise<Obligation[]> {
    const [b, purchase, ests, pb] = await Promise.all([this.fiscal.business(), this.prisma.db.purchaseSettings.findFirst(), this.local.establishmentRows(), this.inc.profileB(year)]);
    const isSimple = b.taxRegime === 'SIMPLE';
    const decls = await this.prisma.db.taxDeclaration.findMany({ where: { obligation: { in: B_OBLIGATIONS }, OR: [{ period: { startsWith: `${year}-` } }, { period: String(year) }] } });
    const activity = await this.activity(year);
    const out: Obligation[] = [];
    const push = (o: { obligation: TaxObligation; period: string; jurisdiction?: string | null; jurisdictionName?: string | null; due: { dueDate: string; verified: boolean } | null; required: (ended: boolean, ops: number, hasDecl: boolean) => boolean; ops: (months: string[]) => number; calendarMissingMessage?: string }) => {
      const p = parseTaxPeriod(o.period)!;
      const d = decls.find((x) => x.obligation === o.obligation && x.period === o.period && x.jurisdiction === (o.jurisdiction ?? ''));
      const ended = taxPeriodEnded(o.period, today);
      const daysLeft = o.due ? daysBetween(today, o.due.dueDate) : null;
      out.push({
        obligation: o.obligation,
        obligationLabel: TAX_OBLIGATIONS[o.obligation].label,
        form: TAX_OBLIGATIONS[o.obligation].form,
        period: o.period,
        periodLabel: p.label,
        jurisdiction: o.jurisdiction ?? null,
        jurisdictionName: o.jurisdictionName ?? null,
        dueDate: o.due?.dueDate ?? null,
        dueDateVerified: o.due?.verified ?? false,
        daysLeft,
        dueText: daysLeft === null ? null : dueInText(daysLeft),
        calendarMissing: !o.due,
        calendarMessage: o.due ? null : (o.calendarMissingMessage ?? null),
        ended,
        required: o.required(ended, o.ops(p.months), !!d),
        status: (d?.status as Obligation['status']) ?? 'PENDING',
        amountDue: d && d.status !== 'PENDING' ? d.amountDue : null,
        declarationId: d?.id ?? null,
        link: obligationLink(o.obligation, o.period, o.jurisdiction),
      });
    };
    const cities = [...new Set(ests.map((e) => e.cityCode))];
    // ICA por ciudad (el SIMPLE lo integra: no hay declaración municipal).
    if (!isSimple)
      for (const city of cities) {
        const reg = await this.local.cityRegime(city, year, profile);
        if (!reg.files) continue;
        const cfg = reg.cfg;
        const name = cfg?.name ?? (await this.params.cityName(city));
        const incomeUvt = reg.uvtPrevYear ? reg.prevYear.amount / reg.uvtPrevYear : null;
        for (const k of taxPeriodsOfYear('ICA', year, reg.periodicity)) {
          const code = parseTaxPeriod(k)!.code;
          const due = cfg ? municipalDueDate(cfg.calendar, 'ICA', code, profile.nit, { periodicity: reg.periodicity, incomeUvt }) : null;
          push({ obligation: 'ICA', period: k, jurisdiction: city, jurisdictionName: name, due, required: () => true, ops: () => 0, calendarMissingMessage: TAX_B_MESSAGES.CITY_CALENDAR_MISSING });
        }
      }
    // ReteICA practicada (agente: tarifa de ReteICA en Compras).
    if (Number(purchase?.reteIcaPerMil ?? 0) > 0)
      for (const city of cities.length ? cities : []) {
        const cfg = await this.params.municipal(city, year);
        const name = cfg?.name ?? (await this.params.cityName(city));
        const per = cfg?.reteIca?.periodicity ?? 'BIMESTRAL';
        for (const k of taxPeriodsOfYear('RETEICA', year, per === 'MENSUAL' ? 'MENSUAL' : 'BIMESTRAL')) {
          const due = cfg ? municipalDueDate(cfg.calendar, 'RETEICA', parseTaxPeriod(k)!.code, profile.nit) : null;
          push({ obligation: 'RETEICA', period: k, jurisdiction: city, jurisdictionName: name, due, required: (ended, ops, hasDecl) => !ended || ops > 0 || hasDecl, ops: (ms) => ms.reduce((s, m) => s + (activity.get(m)?.ret ?? 0), 0), calendarMissingMessage: TAX_B_MESSAGES.CITY_CALENDAR_MISSING });
        }
      }
    // Impuesto al consumo y bolsas (formulario 310; mismas fechas que el IVA bimestral).
    if ((pb.incResponsible && !isSimple) || pb.plasticBagsEnabled)
      for (const k of taxPeriodsOfYear('INC', year)) {
        const due = await this.params.dueDate('INC', k, profile);
        push({ obligation: 'INC', period: k, due, required: (ended, ops, hasDecl) => !ended || ops > 0 || hasDecl, ops: (ms) => ms.reduce((s, m) => s + (activity.get(m)?.inc ?? 0), 0) });
      }
    // SIMPLE: anticipos (salvo exonerados) y declaración anual.
    if (isSimple) {
      if (!pb.simple.exemptFromAnticipos)
        for (const k of taxPeriodsOfYear('SIMPLE_ANTICIPO', year)) {
          const due = await this.params.dueDate('SIMPLE_ANTICIPO', k, profile);
          push({ obligation: 'SIMPLE_ANTICIPO', period: k, due, required: () => true, ops: () => 0 });
        }
      const due = await this.params.dueDate('SIMPLE_ANUAL', String(year), profile);
      push({ obligation: 'SIMPLE_ANUAL', period: String(year), due, required: () => true, ops: () => 0 });
    }
    return out;
  }

  /** Valor estimado (borrador actual) de una obligación de la parte B. */
  async estimate(obligation: TaxObligation, period: string, jurisdiction?: string | null): Promise<number | null> {
    try {
      if (obligation === 'ICA') return (await this.local.icaLiquidation(jurisdiction!, period)).result.toPay;
      if (obligation === 'RETEICA') return (await this.local.reteIcaLiquidation(jurisdiction!, period)).result.toPay;
      if (obligation === 'INC') return (await this.inc.liquidation(period)).result.toPay;
      if (obligation === 'SIMPLE_ANTICIPO' || obligation === 'SIMPLE_ANUAL') return (await this.simple.liquidation(period)).result.toPay;
      return null;
    } catch (e) {
      this.logger.warn(`No se pudo estimar ${obligation} ${period}: ${(e as Error).message}`);
      return null;
    }
  }

  /** Tarjetas del inicio de Impuestos para la parte B (periodo actual). */
  async cards(profile: ResolvedTaxProfile, today: string, upcoming: Obligation[]) {
    const cards: Array<Record<string, unknown>> = [];
    const year = Number(today.slice(0, 4));
    const isSimple = (await this.fiscal.business()).taxRegime === 'SIMPLE';
    const pb = await this.inc.profileB(year);
    const current = (list: Obligation[], obligation: TaxObligation, jurisdiction?: string | null) => list.find((o) => o.obligation === obligation && (o.jurisdiction ?? null) === (jurisdiction ?? null) && !o.ended) ?? list.find((o) => o.obligation === obligation && (o.jurisdiction ?? null) === (jurisdiction ?? null) && o.status !== 'PAID');
    const all = await this.list(year, profile, today);
    const fmt = (n: number) => `$${n.toLocaleString('es-CO')}`;
    for (const city of [...new Set(all.filter((o) => o.obligation === 'ICA').map((o) => o.jurisdiction!))]) {
      const o = current([...upcoming, ...all], 'ICA', city);
      if (!o) continue;
      const l = await this.local.icaLiquidation(city, o.period).catch(() => null);
      if (!l) continue;
      cards.push({ kind: 'ICA', period: o.period, periodLabel: o.periodLabel, jurisdiction: city, jurisdictionName: o.jurisdictionName, title: `ICA de ${o.jurisdictionName}`, text: `${fmt(l.result.toPay)} a pagar${o.dueText ? ` · ${o.dueText}` : ' · sin fecha cargada'}`, amount: l.result.toPay, estimated: l.estimated, dueDate: o.dueDate, daysLeft: o.daysLeft, status: o.status, warnings: l.messages, link: o.link });
    }
    const inc = current([...upcoming, ...all], 'INC');
    if (inc) {
      const l = await this.inc.liquidation(inc.period);
      cards.push({ kind: 'INC', period: inc.period, periodLabel: inc.periodLabel, title: isSimple ? 'Bolsas plásticas de este bimestre' : 'Impuesto al consumo de este bimestre', text: `${fmt(l.result.toPay)} a pagar${inc.dueText ? ` · ${inc.dueText}` : ''}`, amount: l.result.toPay, bags: l.totals.bags, estimated: l.estimated, dueDate: inc.dueDate, daysLeft: inc.daysLeft, status: inc.status, warnings: l.messages, link: inc.link });
    }
    if (isSimple) {
      const a = current([...upcoming, ...all], 'SIMPLE_ANTICIPO');
      if (a) {
        const l = await this.simple.anticipo(a.period);
        cards.push({ kind: 'SIMPLE', period: a.period, periodLabel: a.periodLabel, title: 'Anticipo del SIMPLE de este bimestre', text: `${fmt(l.result.toPay)} a pagar${a.dueText ? ` · ${a.dueText}` : ''}`, amount: l.result.toPay, estimated: l.estimated, dueDate: a.dueDate, daysLeft: a.daysLeft, status: a.status, warnings: l.messages, link: a.link });
      } else if (pb.simple.exemptFromAnticipos) cards.push({ kind: 'SIMPLE', title: 'Régimen SIMPLE', text: TAX_B_MESSAGES.SIMPLE_EXEMPT, amount: 0, link: `/impuestos/simple/${year}` });
    }
    return cards;
  }

  /** Pasos de configuración pendientes de la parte B (los datos fiscales se completan en Configuración). */
  async setup(): Promise<Array<{ kind: string; message: string; action: { label: string; to: string } }>> {
    const [ests, b, accounting, locations] = await Promise.all([this.local.establishmentRows(), this.fiscal.business(), this.prisma.db.accountingSettings.findFirst({ select: { configured: true } }), this.prisma.db.location.findMany({ where: { deletedAt: null, active: true }, orderBy: { createdAt: 'asc' }, select: { id: true } })]);
    const out: Array<{ kind: string; message: string; action: { label: string; to: string } }> = [];
    if (accounting?.configured && !ests.length) out.push({ kind: 'ESTABLISHMENTS', message: TAX_B_MESSAGES.NO_ESTABLISHMENTS, action: { label: 'Completar sedes', to: fiscalDeepLink('cityCode', locations[0]?.id ?? null) } });
    const year = Number(new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 4));
    for (const city of [...new Set(ests.map((e) => e.cityCode))]) {
      const cfg = await this.params.municipal(city, year);
      if (!cfg || !cfg.researched) out.push({ kind: 'CITY_NOT_LOADED', message: `${cfg?.name ?? (await this.params.cityName(city))}: ${TAX_B_MESSAGES.CITY_NOT_LOADED}`, action: { label: 'Ver establecimientos', to: '/impuestos/configuracion' } });
    }
    const noActivity = ests.find((e) => !e.ciiu && e.icaRateOverridePerMil === null);
    if (noActivity) out.push({ kind: 'ACTIVITY', message: TAX_B_MESSAGES.ACTIVITY_REQUIRED, action: { label: 'Completar actividad', to: fiscalDeepLink('ciiu', noActivity.locationId) } });
    if (b.taxRegime === 'SIMPLE' && !b.simpleGroup) out.push({ kind: 'SIMPLE_GROUP', message: TAX_B_MESSAGES.SIMPLE_GROUP_REQUIRED, action: { label: 'Elegir actividad', to: fiscalDeepLink('simpleGroup') } });
    return out;
  }
}
