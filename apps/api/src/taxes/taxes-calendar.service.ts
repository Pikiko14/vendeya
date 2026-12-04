import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Worker } from 'bullmq';
import {
  fiscalDeepLink,
  alertThresholdFor,
  daysBetween,
  dueInText,
  formatCOP,
  IVA_PERIODICITIES,
  parseTaxPeriod,
  TAX_DISCLAIMER,
  TAX_DISCLAIMER_SHORT,
  TAX_MESSAGES,
  TAX_OBLIGATIONS,
  taxPeriodEnded,
  taxPeriodFor,
  taxPeriodsOfYear,
  type TaxObligation,
} from '@vendeya/shared';
import { AccountingSummaryHooks } from '../accounting/accounting-reports.service';
import { bogotaDay } from '../accounting/accounting.util';
import { runAsMerchant } from '../common/context';
import { QUEUES, QueueService, type redisConnection } from '../common/queues';
import { env } from '../config/env';
import { MailService } from '../mail/mail.service';
import { PlansService } from '../plans/plans.service';
import { FiscalProfileService } from '../fiscal/fiscal-profile.service';
import { PrismaService } from '../prisma/prisma.service';
import type { WorkerExtension } from '../worker/worker-extensions';
import { TaxIvaService } from './taxes-iva.service';
import { obligationLink, obligationPhrase, TaxObligationsBService } from './taxes-obligations-b.service';
import { TaxParamsService } from './taxes-params.service';
import { TaxProfileService, type ResolvedTaxProfile } from './taxes-profile.service';
import { TaxWithholdingService } from './taxes-withholding.service';
import { dbDay, periodDates, toDbDate } from './taxes.util';

export type Obligation = {
  obligation: TaxObligation;
  obligationLabel: string;
  form: string;
  period: string;
  periodLabel: string;
  /** Municipio (código DANE) de ICA y ReteICA; null en las nacionales. */
  jurisdiction?: string | null;
  jurisdictionName?: string | null;
  dueDate: string | null;
  dueDateVerified: boolean;
  /** No hay fecha cargada para ese periodo (ciudad o año sin calendario). */
  calendarMissing?: boolean;
  calendarMessage?: string | null;
  daysLeft: number | null;
  dueText: string | null;
  ended: boolean;
  /** false = el periodo terminó sin operaciones: no hay que presentarla (DUR 1.6.1.13.2.30/33). */
  required: boolean;
  /** El periodo terminó antes de la fecha de inicio de la contabilidad en VendeYa (no se lleva aquí ni se avisa). */
  beforeStart?: boolean;
  status: 'PENDING' | 'FILED' | 'PAID';
  amountDue: number | null;
  declarationId: string | null;
  link: string;
};

/**
 * Calendario tributario del comercio (obligaciones con vencimiento por último dígito del NIT desde la base),
 * inicio de Impuestos, avisos de vencimiento a 10, 5 y 1 días (panel y correo, idempotentes) y pendientes
 * del inicio contable.
 */
@Injectable()
export class TaxCalendarService implements OnModuleInit {
  private readonly logger = new Logger('Taxes');

  constructor(
    private readonly prisma: PrismaService,
    private readonly params: TaxParamsService,
    private readonly profile: TaxProfileService,
    private readonly iva: TaxIvaService,
    private readonly withholding: TaxWithholdingService,
    private readonly mail: MailService,
    private readonly plans: PlansService,
    private readonly hooks: AccountingSummaryHooks,
    private readonly b: TaxObligationsBService,
    private readonly fiscal: FiscalProfileService,
  ) {}

  onModuleInit() {
    this.hooks.register(() => this.summaryItems());
  }

  /** Meses con movimientos de IVA (2408/135517) y de retención (2365/2367) en un rango, para saber si hubo operaciones. */
  private async activity(from: string, toExclusive: string) {
    const r = periodDates({ from, toExclusive });
    const rows = await this.prisma.tx((tx) =>
      tx.$queryRaw<Array<{ month: string; iva: bigint; ret: bigint }>>`
        SELECT to_char(e.date - interval '5 hours', 'YYYY-MM') AS month,
               count(*) FILTER (WHERE a.code LIKE '2408%' OR a.code LIKE '135517%')::bigint AS iva,
               count(*) FILTER (WHERE a.code LIKE '2365%' OR a.code LIKE '2367%')::bigint AS ret
        FROM "AccountingEntry" e JOIN "AccountingVoucher" v ON v.id = e."voucherId" JOIN "AccountingAccount" a ON a.id = e."accountId"
        WHERE e."merchantId" = current_setting('app.merchant_id')::uuid AND v.status = 'POSTED' AND e.date >= ${r.gte} AND e.date < ${r.lt}
          AND coalesce(v."sourceType", '') <> 'TAX_DECLARATION'
        GROUP BY 1`,
    );
    return new Map(rows.map((x) => [x.month, { iva: Number(x.iva), ret: Number(x.ret) }]));
  }

  /** Obligaciones del comercio para los periodos de un año (IVA según periodicidad; retención si es agente). */
  async obligations(year: number, profileIn?: ResolvedTaxProfile, today = bogotaDay(new Date())): Promise<Obligation[]> {
    const profile = profileIn ?? (await this.profile.resolved());
    const keys: Array<{ obligation: TaxObligation; period: string }> = [];
    // Régimen SIMPLE: IVA una vez al año (art. 915 E.T.) y sin retención en la fuente (art. 911 E.T.).
    const isSimple = (await this.fiscal.business()).taxRegime === 'SIMPLE';
    if (profile.responsableIva && isSimple) keys.push({ obligation: 'IVA', period: String(year) });
    else if (profile.responsableIva && profile.periodicity) for (const k of taxPeriodsOfYear('IVA', year, profile.periodicity)) keys.push({ obligation: 'IVA', period: k });
    if ((profile.withholdingAgent || profile.reteIvaAgent) && !isSimple) for (const k of taxPeriodsOfYear('RETENCION', year)) keys.push({ obligation: 'RETENCION', period: k });
    const partB = await this.b.list(year, profile, today);
    if (!keys.length) return this.markBeforeStart(partB).then((x) => x.sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999')));
    const [decls, activity] = await Promise.all([this.prisma.db.taxDeclaration.findMany({ where: { obligation: { in: ['IVA', 'RETENCION'] }, OR: [{ period: { startsWith: `${year}-` } }, { period: String(year) }] } }), this.activity(`${year}-01-01`, `${year + 1}-01-01`)]);
    const out: Obligation[] = [];
    for (const k of keys) {
      const p = parseTaxPeriod(k.period)!;
      const due = await this.params.dueDate(k.obligation, k.period, profile);
      const d = decls.find((x) => x.obligation === k.obligation && x.period === k.period);
      const ended = taxPeriodEnded(k.period, today);
      const ops = p.months.reduce((s, m) => s + (k.obligation === 'IVA' ? (activity.get(m)?.iva ?? 0) : (activity.get(m)?.ret ?? 0)), 0);
      const daysLeft = due ? daysBetween(today, due.dueDate) : null;
      out.push({
        obligation: k.obligation,
        obligationLabel: TAX_OBLIGATIONS[k.obligation].label,
        form: TAX_OBLIGATIONS[k.obligation].form,
        period: k.period,
        periodLabel: p.label,
        dueDate: due?.dueDate ?? null,
        dueDateVerified: due?.verified ?? false,
        daysLeft,
        dueText: daysLeft === null ? null : dueInText(daysLeft),
        ended,
        required: !ended || ops > 0 || !!d,
        status: (d?.status as Obligation['status']) ?? 'PENDING',
        amountDue: d && d.status !== 'PENDING' ? d.amountDue : null,
        declarationId: d?.id ?? null,
        link: obligationLink(k.obligation, k.period),
      });
    }
    return (await this.markBeforeStart([...out, ...partB])).sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'));
  }

  /**
   * Periodos que terminaron antes de que el comercio empezara a llevar la contabilidad en VendeYa (fecha de inicio) y
   * sin declaración registrada: no se tratan como pendientes ni vencidos (no generan avisos); se informan como
   * «anteriores a VendeYa». Sin fecha de inicio no se marca nada.
   */
  private async markBeforeStart(list: Obligation[]): Promise<Obligation[]> {
    const s = await this.prisma.db.accountingSettings.findFirst({ select: { startDate: true } });
    if (!s?.startDate) return list;
    const start = bogotaDay(s.startDate);
    return list.map((o) => {
      const p = parseTaxPeriod(o.period);
      if (!p || o.declarationId || p.toExclusive > start) return o;
      return { ...o, required: false, beforeStart: true, dueText: 'Anterior a cuando empezaste con VendeYa' };
    });
  }

  async calendar(yearParam?: string) {
    const year = /^\d{4}$/.test(yearParam ?? '') ? Number(yearParam) : Number(bogotaDay(new Date()).slice(0, 4));
    const profile = await this.profile.resolved();
    const cfg = await this.params.yearConfig(year);
    const obligations = await this.obligations(year, profile);
    return {
      year,
      nit: profile.nit,
      lastDigit: profile.nit ? profile.nit.slice(-1) : null,
      calendarLoaded: !!cfg?.calendar.length,
      calendarSource: cfg?.source ?? null,
      calendarVerified: cfg?.verified ?? false,
      message: !profile.nit ? TAX_MESSAGES.PROFILE_REQUIRED : !cfg?.calendar.length ? TAX_MESSAGES.CALENDAR_MISSING : null,
      obligations,
      /** Obligaciones sin fecha cargada (ciudad o año sin calendario): «carga el calendario». */
      missingCalendars: [...new Map(obligations.filter((o) => o.calendarMissing).map((o) => [`${o.obligation}|${o.jurisdiction ?? ''}`, { obligation: o.obligation, jurisdiction: o.jurisdiction ?? null, jurisdictionName: o.jurisdictionName ?? null, message: o.calendarMessage ?? TAX_MESSAGES.CALENDAR_MISSING }])).values()],
    };
  }

  /** Obligaciones con vencimiento entre hace 30 días y dentro de `days` (años del periodo actual y anterior). */
  async upcoming(days = 60, profileIn?: ResolvedTaxProfile, today = bogotaDay(new Date())) {
    const profile = profileIn ?? (await this.profile.resolved());
    const y = Number(today.slice(0, 4));
    const all = [...(await this.obligations(y - 1, profile, today)), ...(await this.obligations(y, profile, today))];
    return all.filter((o) => o.dueDate && o.daysLeft !== null && o.daysLeft <= days && (o.daysLeft >= 0 || o.status !== 'PAID') && o.daysLeft >= -30 && o.required);
  }

  /** Valor estimado a pagar (borrador actual) de una obligación. */
  async estimate(obligation: TaxObligation, period: string, jurisdiction?: string | null): Promise<number | null> {
    if (obligation !== 'IVA' && obligation !== 'RETENCION') return this.b.estimate(obligation, period, jurisdiction);
    try {
      if (obligation === 'IVA') return (await this.iva.liquidation(period)).result.toPay;
      return (await this.withholding.liquidation(period)).result.toPay;
    } catch (e) {
      this.logger.warn(`No se pudo estimar ${obligation} ${period}: ${(e as Error).message}`);
      return null;
    }
  }

  /** Inicio de Impuestos: tarjetas, estado de las declaraciones y próximos vencimientos. */
  async home() {
    const profile = await this.profile.resolved();
    const today = bogotaDay(new Date());
    const cards: Array<Record<string, unknown>> = [];
    const setup: Array<{ kind: string; message: string; action: { label: string; to: string } }> = [];
    if (!profile.complete) setup.push({ kind: 'PROFILE', message: TAX_MESSAGES.PROFILE_REQUIRED, action: { label: 'Completar datos', to: fiscalDeepLink(profile.missing[0] ?? 'nit') } });
    const isSimple = (await this.fiscal.business()).taxRegime === 'SIMPLE';
    if (profile.responsableIva && !profile.periodicityConfirmed && !isSimple) setup.push({ kind: 'PERIODICITY', message: TAX_MESSAGES.PERIODICITY_REQUIRED, action: { label: 'Confirmar periodicidad', to: fiscalDeepLink('ivaPeriodicity') } });
    // Pasos de la parte B (establecimientos, ciudad sin cargar, actividad, grupo SIMPLE) en una lista aparte.
    const setupB = await this.b.setup();
    const upcoming = profile.nit ? await this.upcoming(60, profile, today) : [];
    if (profile.responsableIva && (profile.periodicity || isSimple)) {
      const current = isSimple ? today.slice(0, 4) : taxPeriodFor('IVA', today, profile.periodicity);
      const l = await this.iva.liquidation(current);
      const prev = upcoming.find((o) => o.obligation === 'IVA' && o.ended && o.status !== 'PAID');
      const prevL = prev ? await this.iva.liquidation(prev.period) : null;
      for (const [x, o] of [[l, upcoming.find((u) => u.obligation === 'IVA' && u.period === current)], [prevL, prev]] as const) {
        if (!x) continue;
        const due = o?.dueDate ?? x.dueDate;
        const daysLeft = due ? daysBetween(today, due) : null;
        const word = x.periodicity === 'ANUAL' ? 'año' : IVA_PERIODICITIES[x.periodicity].label === 'Bimestral' ? 'bimestre' : 'cuatrimestre';
        const amountText = x.result.toPay > 0 ? `${formatCOP(x.result.toPay)} a pagar` : x.result.saldoAFavor > 0 ? `${formatCOP(x.result.saldoAFavor)} a favor` : 'sin valor a pagar';
        cards.push({
          kind: 'IVA',
          period: x.period,
          periodLabel: x.label,
          title: x.ended ? `IVA del ${word} ${x.label}` : `IVA de este ${word}`,
          text: `${amountText}${daysLeft !== null ? ` · ${dueInText(daysLeft)}` : ''}`,
          amount: x.result.toPay,
          saldoAFavor: x.result.saldoAFavor,
          estimated: x.estimated,
          dueDate: due,
          daysLeft,
          status: x.declaration?.status ?? 'PENDING',
          reconciled: x.reconciliation.balanced,
          warnings: x.reconciliation.messages,
          link: `/impuestos/iva/${x.period}`,
        });
      }
    }
    if ((profile.withholdingAgent || profile.reteIvaAgent) && !isSimple) {
      const month = today.slice(0, 7);
      const prevMonth = parseTaxPeriod(month)!.index === 1 ? `${Number(month.slice(0, 4)) - 1}-12` : `${month.slice(0, 4)}-${String(Number(month.slice(5, 7)) - 1).padStart(2, '0')}`;
      for (const key of [prevMonth, month]) {
        const l = await this.withholding.liquidation(key);
        if (!l.required && l.ended) continue;
        const due = l.dueDate;
        const daysLeft = due ? daysBetween(today, due) : null;
        if (l.ended && l.declaration?.status === 'PAID') continue;
        cards.push({
          kind: 'RETENCION',
          period: l.period,
          periodLabel: l.label,
          title: l.ended ? `Retenciones de ${l.label}` : 'Retenciones de este mes',
          text: `${formatCOP(l.result.toPay)} a pagar${daysLeft !== null ? ` · ${dueInText(daysLeft)}` : ''}`,
          amount: l.result.toPay,
          estimated: l.estimated,
          dueDate: due,
          daysLeft,
          status: l.declaration?.status ?? 'PENDING',
          reconciled: l.reconciliation.balanced,
          warnings: l.reconciliation.messages,
          link: `/impuestos/retenciones/${l.period}`,
        });
      }
    }
    if (profile.nit) cards.push(...(await this.b.cards(profile, today, upcoming)));
    const suffered = await this.withholding.suffered(today.slice(0, 4));
    cards.push({ kind: 'SUFFERED', title: 'Retenciones que te hicieron este año', text: `${formatCOP(suffered.totals.total)} a tu favor (anticipo de impuestos)`, amount: suffered.totals.total, totals: suffered.totals, link: `/impuestos/retenciones-sufridas?periodo=${today.slice(0, 4)}` });
    const alerts = await this.prisma.db.taxDeadlineAlert.findMany({ orderBy: { createdAt: 'desc' }, take: 10 });
    const declarations = await this.prisma.db.taxDeclaration.findMany({ orderBy: { updatedAt: 'desc' }, take: 12 });
    return {
      disclaimer: TAX_DISCLAIMER,
      disclaimerShort: TAX_DISCLAIMER_SHORT,
      profile: { nit: profile.nit, dv: profile.dv, name: profile.name, personType: profile.personType, responsableIva: profile.responsableIva, withholdingAgent: profile.withholdingAgent, reteIvaAgent: profile.reteIvaAgent, granContribuyente: profile.granContribuyente, periodicity: profile.periodicity, periodicityConfirmed: profile.periodicityConfirmed, complete: profile.complete },
      setup,
      setupB,
      /** Datos fiscales que faltan para Impuestos (negocio y sedes), con el enlace para completarlos. */
      fiscalMissing: await this.fiscal.missing('taxes'),
      cards,
      upcoming: upcoming.filter((o) => o.status !== 'PAID').slice(0, 8),
      declarations: declarations.map((d) => ({ id: d.id, obligation: d.obligation, period: d.period, periodLabel: parseTaxPeriod(d.period)?.label ?? d.period, jurisdiction: d.jurisdiction || null, status: d.status, amountDue: d.amountDue, saldoAFavor: d.saldoAFavor, formNumber: d.formNumber, filedAt: dbDay(d.filedAt), paidAt: dbDay(d.paidAt), link: obligationLink(d.obligation as TaxObligation, d.period, d.jurisdiction) })),
      alerts: alerts.map((a) => ({ id: a.id, obligation: a.obligation, period: a.period, jurisdiction: a.jurisdiction || null, threshold: a.threshold, dueDate: dbDay(a.dueDate), daysLeft: a.daysLeft, estimatedAmount: a.estimatedAmount, message: a.message, createdAt: a.createdAt })),
      regime: isSimple ? 'SIMPLE' : 'ORDINARIO',
    };
  }

  async alerts() {
    const rows = await this.prisma.db.taxDeadlineAlert.findMany({ orderBy: { createdAt: 'desc' }, take: 50 });
    return rows.map((a) => ({ ...a, dueDate: dbDay(a.dueDate) }));
  }

  /** Pendientes del inicio contable: vencimientos de los próximos días. */
  async summaryItems() {
    if (!(await this.plans.hasFeature('accounting').catch(() => false))) return [];
    const profile = await this.profile.resolved();
    if (!profile.nit) return [];
    const cfg = await this.params.yearConfig(Number(bogotaDay(new Date()).slice(0, 4)));
    const horizon = Math.max(...(cfg?.alertDays ?? [10]));
    const list = (await this.upcoming(horizon, profile)).filter((o) => o.status !== 'PAID' && o.ended);
    const alerts = list.length ? await this.prisma.db.taxDeadlineAlert.findMany({ where: { OR: list.map((o) => ({ obligation: o.obligation, period: o.period, jurisdiction: o.jurisdiction ?? '' })) }, orderBy: { createdAt: 'desc' } }) : [];
    return list.map((o) => {
      const est = alerts.find((a) => a.obligation === o.obligation && a.period === o.period && a.jurisdiction === (o.jurisdiction ?? ''))?.estimatedAmount;
      const phrase = obligationPhrase(o);
      const what = phrase.charAt(0).toUpperCase() === 'L' ? `Tu ${phrase.replace(/^la /, '')}` : `Tu ${phrase.replace(/^el /, '')}`;
      return { kind: 'TAX_DEADLINE', message: `${what} ${o.dueText}${est ? ` (estimado ${formatCOP(est)} a pagar)` : ''}${o.status === 'FILED' ? ': ya la presentaste, falta registrar el pago' : ''}.`, action: { label: 'Ir a impuestos', to: '/impuestos' } };
    });
  }

  // ───────────── Avisos de vencimiento (trabajo del worker) ─────────────

  private async recipients(merchantId: string, extra: string[]) {
    const members = await this.prisma.system.membership.findMany({ where: { merchantId, active: true, role: { in: ['OWNER', 'ADMIN', 'ACCOUNTANT'] } }, select: { user: { select: { email: true, deletedAt: true } } } });
    return [...new Set([...members.filter((m) => !m.user.deletedAt).map((m) => m.user.email), ...extra])];
  }

  /**
   * Avisos a 10, 5 y 1 días (días del año en TaxYearParams.alertDays). Uno por obligación, periodo y umbral:
   * `INSERT … ON CONFLICT DO NOTHING` (TaxDeadlineAlert) hace que repetir el trabajo no duplique avisos ni correos.
   */
  async runAlertsForMerchant(merchantId: string, now = new Date()) {
    return runAsMerchant(merchantId, async () => {
      const profile = await this.profile.resolved();
      if (!profile.nit) return { sent: 0 };
      const today = bogotaDay(now);
      const cfg = await this.params.yearConfig(Number(today.slice(0, 4)));
      const thresholds = cfg?.alertDays ?? [10, 5, 1];
      const list = (await this.upcoming(Math.max(...thresholds), profile, today)).filter((o) => o.ended && (o.status === 'PENDING' || (o.status === 'FILED' && (o.amountDue ?? 0) > 0)));
      let sent = 0;
      for (const o of list) {
        const threshold = alertThresholdFor(o.daysLeft!, thresholds);
        if (threshold === null || !o.dueDate) continue;
        const estimated = o.status === 'FILED' ? o.amountDue : await this.estimate(o.obligation, o.period, o.jurisdiction);
        const what = obligationPhrase(o);
        const message = `${o.status === 'FILED' ? `Falta pagar ${what}` : `Presenta y paga ${what}`}: ${o.dueText} (${o.dueDate}).${estimated ? ` Valor estimado: ${formatCOP(estimated)}.` : ''}`;
        const jurisdiction = o.jurisdiction ?? '';
        const created = await this.prisma.db.taxDeadlineAlert.createMany({
          data: [{ obligation: o.obligation, period: o.period, jurisdiction, threshold, dueDate: toDbDate(o.dueDate), daysLeft: o.daysLeft!, estimatedAmount: estimated, message } as never],
          skipDuplicates: true,
        });
        if (!created.count) continue;
        const to = await this.recipients(merchantId, profile.notifyEmails);
        const content = {
          title: o.status === 'FILED' ? `Falta pagar ${what}` : `Se acerca: ${what}`,
          preheader: `${what} ${o.dueText}.`,
          paragraphs: [
            o.status === 'FILED'
              ? 'Ya presentaste la declaración, pero el pago sigue pendiente. Págalo a tiempo para evitar intereses y sanciones.'
              : 'Te recordamos esta obligación para que la presentes y pagues a tiempo y evites intereses y sanciones.',
          ],
          callout: { tone: 'warning' as const, text: `Vence ${o.dueText} (${o.dueDate}).` },
          details: [{ label: 'Obligación', value: what }, { label: 'Fecha límite', value: o.dueDate }, ...(estimated ? [{ label: 'Valor estimado', value: formatCOP(estimated) }] : [])],
          action: { url: `${env().PANEL_URL}/impuestos`, label: 'Ver mis impuestos' },
          note: TAX_DISCLAIMER_SHORT,
        };
        for (const email of to) await this.mail.send(email, `Impuestos: ${what} ${o.dueText}`, content);
        await this.prisma.db.taxDeadlineAlert.updateMany({ where: { obligation: o.obligation, period: o.period, jurisdiction, threshold }, data: { emailedTo: to } });
        sent++;
      }
      return { sent };
    });
  }

  /** Trabajo diario: avisos de vencimiento y certificados automáticos para cada comercio con la función. */
  async daily(now = new Date()) {
    const rows = await this.prisma.system.accountingSettings.findMany({ where: { configured: true }, select: { merchantId: true } });
    let alerts = 0;
    let certificates = 0;
    for (const r of rows) {
      if (!(await this.plans.hasFeature('accounting', r.merchantId).catch(() => false))) continue;
      try {
        alerts += (await this.runAlertsForMerchant(r.merchantId, now)).sent;
        certificates += (await runAsMerchant(r.merchantId, () => this.withholding.autoCertificates(now))).sent;
      } catch (e) {
        this.logger.warn(`Impuestos de ${r.merchantId}: ${(e as Error).message}`);
      }
    }
    return { alerts, certificates };
  }
}

/** Consumidor de la cola `taxes` con el trabajo repetible diario (7:00 a. m. hora de Colombia). */
@Injectable()
export class TaxesWorkerExtension implements WorkerExtension {
  private readonly logger = new Logger('TaxesWorker');

  constructor(
    private readonly calendar: TaxCalendarService,
    private readonly queues: QueueService,
  ) {}

  workers(connection: ReturnType<typeof redisConnection>) {
    void this.queues
      .queue(QUEUES.taxes)
      .add('daily', {}, { repeat: { pattern: '0 7 * * *', tz: 'America/Bogota' }, jobId: 'taxes-daily', removeOnComplete: 50, removeOnFail: 50 })
      .catch((e: Error) => this.logger.warn(`No se pudo programar el trabajo de impuestos: ${(e as Error).message}`));
    return [new Worker(QUEUES.taxes, async (job) => (job.name === 'daily' ? this.calendar.daily() : undefined), { connection, concurrency: 1 })];
  }
}
