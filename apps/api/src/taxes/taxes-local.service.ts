import { Injectable } from '@nestjs/common';
import {
  computeIca,
  fillForm,
  formatCOP,
  icaRateFor,
  fiscalDeepLink,
  MUNICIPALITIES,
  municipalDueDate,
  previousTaxPeriod,
  reteIcaRuleCheck,
  suggestIcaRegime,
  TAX_B_MESSAGES,
  TAX_DISCLAIMER,
  TAX_MESSAGES,
  FISCAL_MESSAGES,
  taxEstablishmentSchema,
  taxPeriodEnded,
  type IcaPeriodicity,
  type IcaRegimeKey,
  type MunicipalTaxConfig,
  type TaxPeriod,
} from '@vendeya/shared';
import { bogotaDay } from '../accounting/accounting.util';
import { AuditService } from '../audit/audit.service';
import { requireMerchantId } from '../common/context';
import { FiscalProfileService, matchCityCode, type EstablishmentRow } from '../fiscal/fiscal-profile.service';
import { PdfService } from '../orders/pdf.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { formHtml, formLines, renderPdf } from './taxes-docs';
import { TaxLedgerService } from './taxes-ledger.service';
import { TaxParamsService } from './taxes-params.service';
import { TaxProfileService, type ResolvedTaxProfile } from './taxes-profile.service';
import { dbDay, periodDates, periodOrFail, taxBad, taxNotFound } from './taxes.util';

/** Lo que guarda una declaración de ICA presentada para su asiento (pesos exactos del libro). */
export type IcaSettlementData = { ica: number; avisos: number; bomberil: number; reteIca: Array<{ thirdPartyId: string | null; amount: number }>; previousBalance: number };

/** Pasivos que se pagan con una declaración (por cuenta o por papel de la regla «ICA, impuesto al consumo y SIMPLE»). */
export type PaymentLinesData = { lines: Array<{ accountId?: string; role?: string; thirdPartyId: string | null; amount: number }> };

type AttrRow = { locationId: string | null; thirdPartyId: string | null; income: number; returns: number; reteica: number };
type CityBucket = { income: number; returns: number; reteIca: Map<string | null, number>; byEstablishment: Map<string, { income: number; returns: number }>; unassignedIncome: number };

const DIAN_EXPLAIN =
  'Cómo se atribuyen los ingresos: cada venta queda en la contabilidad con el centro de costo de su sede; la sede pertenece a un establecimiento y el establecimiento a una ciudad. Los ingresos sin sede (facturas electrónicas directas, movimientos manuales) y los de sedes sin establecimiento se asignan al establecimiento principal.';

/**
 * Impuestos municipales: establecimientos de comercio (sede → ciudad, actividad CIIU, avisos), régimen y periodicidad
 * sugeridos por ciudad (datos del año), liquidación del ICA (impuesto, avisos y tableros, sobretasa bomberil menos
 * ReteICA que te practicaron) y de la ReteICA practicada por ciudad, con borradores casilla por casilla (diseño
 * genérico como datos de cada ciudad).
 */
@Injectable()
export class TaxLocalService {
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

  // ───────────── Establecimientos ─────────────

  /** Establecimientos = sedes con municipio en los datos fiscales unificados (TaxEstablishment ya no se usa). */
  async establishmentRows(activeOnly = true): Promise<EstablishmentRow[]> {
    return this.fiscal.establishmentRows(activeOnly);
  }

  /** Tarifa de una sede en el periodo: la propia (con su fuente) o la de la ciudad por actividad CIIU. */
  private rateOf(cfg: MunicipalTaxConfig | null, e: EstablishmentRow, firstMonth: string, per: IcaPeriodicity) {
    if (e.icaRateOverridePerMil !== null) return { perMil: e.icaRateOverridePerMil, code: e.ciiu ?? 'PROPIA', label: 'Tarifa propia de la sede', residual: false, verified: true, source: e.icaRateSource ?? undefined, note: undefined as string | undefined };
    return cfg ? icaRateFor(cfg.ica, e.ciiu, firstMonth, per, e.icaGroup as never) : null;
  }

  /** Establecimiento principal (recibe los ingresos sin sede). */
  mainOf(rows: EstablishmentRow[]) {
    return rows.find((r) => r.isMain && r.active) ?? rows.find((r) => r.active) ?? null;
  }

  /** Ciudades con establecimientos activos (código → nombre). */
  async cities(): Promise<Array<{ cityCode: string; name: string }>> {
    const rows = await this.establishmentRows();
    const codes = [...new Set(rows.map((r) => r.cityCode))];
    return Promise.all(codes.map(async (c) => ({ cityCode: c, name: await this.params.cityName(c) })));
  }

  async establishments(yearParam?: string) {
    const year = /^\d{4}$/.test(yearParam ?? '') ? Number(yearParam) : Number(bogotaDay(new Date()).slice(0, 4));
    const rows = await this.establishmentRows(false);
    const profile = await this.profile.resolved();
    const locations = await this.prisma.db.location.findMany({ where: { deletedAt: null }, select: { id: true, name: true, city: true, active: true } });
    const out = [];
    for (const r of rows) {
      const cfg = await this.params.municipal(r.cityCode, year);
      const reg = await this.cityRegime(r.cityCode, year, profile);
      const per: IcaPeriodicity = (r.icaPeriodicity as IcaPeriodicity | null) ?? reg.periodicity;
      const firstMonth = per === 'ANUAL' ? `${year}-01` : bogotaDay(new Date()).slice(0, 4) === String(year) ? bogotaDay(new Date()).slice(0, 7) : `${year}-01`;
      const rate = this.rateOf(cfg, r, firstMonth, per);
      const loc = locations.find((l) => l.id === r.locationId);
      out.push({
        id: r.id,
        locationId: r.locationId,
        location: loc ? { id: loc.id, name: loc.name, city: loc.city } : null,
        name: r.name,
        cityCode: r.cityCode,
        cityName: cfg?.name ?? (await this.params.cityName(r.cityCode)),
        cityLoaded: !!cfg && cfg.researched,
        cityVerified: cfg?.verified ?? false,
        ciiu: r.ciiu,
        activityLabel: r.activityLabel,
        icaGroup: r.icaGroup,
        isMain: r.isMain,
        hasAvisos: r.hasAvisos,
        bomberil: r.bomberil,
        active: r.active,
        rate: rate ? { perMil: rate.perMil, code: rate.code, label: rate.label, residual: rate.residual, verified: rate.verified, source: rate.source ?? null, note: rate.note ?? null } : null,
        rateOverride: r.icaRateOverridePerMil !== null ? { perMil: r.icaRateOverridePerMil, source: r.icaRateSource } : null,
        sellsWithInc: r.sellsWithInc,
        editUrl: fiscalDeepLink('ciiu', r.locationId),
        rateMessage: r.icaRateOverridePerMil !== null ? null : !cfg || !cfg.researched ? TAX_B_MESSAGES.CITY_NOT_LOADED : !r.ciiu ? TAX_B_MESSAGES.ACTIVITY_REQUIRED : rate?.residual ? TAX_B_MESSAGES.ACTIVITY_RATE_MISSING : !rate ? TAX_B_MESSAGES.ACTIVITY_RATE_MISSING : null,
        icaRegime: r.icaRegime,
        icaPeriodicity: r.icaPeriodicity,
        confirmed: !!r.confirmedAt,
        confirmedAt: r.confirmedAt,
        suggestion: { regime: reg.suggested.regime, periodicity: reg.suggested.periodicity, files: reg.suggested.files, reason: reg.suggested.reason, fixedAnnual: reg.suggested.fixedAnnual, verified: reg.suggested.verified },
        effective: { regime: (r.icaRegime as IcaRegimeKey | null) ?? reg.regime, periodicity: per, files: reg.files },
      });
    }
    const unassignedLocations = locations.filter((l) => l.active && !rows.some((r) => r.locationId === l.id && r.active)).map((l) => ({ id: l.id, name: l.name, city: l.city, suggestedCityCode: this.matchCity(l.city) }));
    return { year, establishments: out, unassignedLocations, attribution: DIAN_EXPLAIN, municipalities: MUNICIPALITIES.map((m) => ({ code: m.code, name: m.name, department: m.department })) };
  }

  private matchCity(city: string | null | undefined): string | null {
    return matchCityCode(city);
  }

  private toFiscal(dto: Record<string, unknown>) {
    const out: Record<string, unknown> = {};
    for (const k of ['cityCode', 'ciiu', 'activityLabel', 'icaGroup', 'isMain', 'hasAvisos', 'icaRegime', 'icaPeriodicity', 'bomberil'] as const) if (dto[k] !== undefined) out[k] = dto[k];
    if (dto.active !== undefined) out.declaresIca = dto.active;
    return out;
  }

  private async establishmentOf(locationId: string) {
    return (await this.establishmentRows(false)).find((e) => e.locationId === locationId) ?? null;
  }

  /**
   * Formulario anterior de establecimientos (compatibilidad por una versión): escribe los datos fiscales de la sede
   * (`PUT /fiscal/locations/:id`). Sin sede ya no se puede: el establecimiento es la sede.
   */
  async createEstablishment(body: unknown) {
    const dto = taxEstablishmentSchema.parse(body);
    if (!dto.locationId) taxBad(FISCAL_MESSAGES.LOCATION_REQUIRED, 'LOCATION_REQUIRED');
    const current = await this.establishmentOf(dto.locationId);
    if (current) taxBad('Esa sede ya tiene un establecimiento registrado', 'ESTABLISHMENT_EXISTS');
    const any = (await this.establishmentRows()).length;
    await this.fiscal.patchLocation(dto.locationId, { ...this.toFiscal(dto), isMain: dto.isMain ?? any === 0, declaresIca: dto.active ?? true }, 'TAXES');
    const row = (await this.establishmentOf(dto.locationId))!;
    await this.audit.log('taxes.establishment', 'LocationFiscalProfile', row.locationId, null, dto);
    return row;
  }

  /** `id` es la sede (o el id del establecimiento anterior, que se traduce a su sede). */
  async updateEstablishment(id: string, body: unknown) {
    const dto = taxEstablishmentSchema.partial().parse(body);
    let locationId = id;
    let before = await this.establishmentOf(id);
    if (!before) {
      const legacy = await this.prisma.db.locationFiscalProfile.findFirst({ where: { legacyEstablishmentId: id }, select: { locationId: true } });
      if (legacy) {
        locationId = legacy.locationId;
        before = await this.establishmentOf(locationId);
      }
    }
    if (!before) taxNotFound('No encontramos ese establecimiento', 'ESTABLISHMENT_NOT_FOUND');
    if (dto.locationId !== undefined && dto.locationId !== locationId) taxBad('El establecimiento es la sede: para otra sede completa sus datos fiscales en Configuración → Sedes.', 'LOCATION_CHANGE_NOT_ALLOWED');
    await this.fiscal.patchLocation(locationId, this.toFiscal(dto), 'TAXES');
    await this.audit.log('taxes.establishment', 'LocationFiscalProfile', locationId, before, dto);
    return (await this.establishmentOf(locationId))!;
  }

  /** Completa el municipio de las sedes cuya ciudad reconocemos (la primera queda como principal). */
  async syncFromLocations() {
    const locations = await this.prisma.db.location.findMany({ where: { deletedAt: null, active: true }, orderBy: { createdAt: 'asc' }, select: { id: true, name: true, city: true } });
    const existing = await this.establishmentRows(false);
    const created: string[] = [];
    const skipped: Array<{ locationId: string; name: string; city: string | null; reason: string }> = [];
    let hasMain = existing.some((e) => e.isMain && e.active);
    for (const l of locations) {
      if (existing.some((e) => e.locationId === l.id)) continue;
      const code = this.matchCity(l.city);
      if (!code) {
        skipped.push({ locationId: l.id, name: l.name, city: l.city, reason: 'No reconocemos la ciudad de la sede: indica su municipio (código DANE) en Configuración → Sedes.' });
        continue;
      }
      await this.fiscal.patchLocation(l.id, { cityCode: code, isMain: !hasMain }, 'TAXES_SYNC');
      hasMain = true;
      created.push(l.id);
    }
    return { created: created.length, skipped, establishments: (await this.establishments()).establishments };
  }

  // ───────────── Régimen y periodicidad por ciudad ─────────────

  /** Atribución de ingresos y ReteICA sufrida por ciudad en un rango (ver DIAN_EXPLAIN). */
  async attribution(from: string, toExclusive: string, rowsIn?: EstablishmentRow[]) {
    const m = requireMerchantId();
    const r = periodDates({ from, toExclusive });
    const rows = await this.read((tx) =>
      tx.$queryRaw<Array<{ locationId: string | null; thirdPartyId: string | null; income: bigint; returns: bigint; reteica: bigint }>>`
        SELECT cc."locationId" AS "locationId", e."thirdPartyId",
               coalesce(sum(CASE WHEN a.code LIKE '41%' AND a.code NOT LIKE '4175%' THEN e.credit - e.debit ELSE 0 END), 0)::bigint AS income,
               coalesce(sum(CASE WHEN a.code LIKE '4175%' THEN e.debit - e.credit ELSE 0 END), 0)::bigint AS returns,
               coalesce(sum(CASE WHEN a.code LIKE '135518%' THEN e.debit - e.credit ELSE 0 END), 0)::bigint AS reteica
        FROM "AccountingEntry" e JOIN "AccountingVoucher" v ON v.id = e."voucherId" JOIN "AccountingAccount" a ON a.id = e."accountId"
        LEFT JOIN "AccountingCostCenter" cc ON cc.id = e."costCenterId"
        WHERE e."merchantId" = ${m}::uuid AND v.status = 'POSTED' AND e.date >= ${r.gte} AND e.date < ${r.lt}
          AND coalesce(v."sourceType", '') <> 'TAX_DECLARATION' AND (a.code LIKE '41%' OR a.code LIKE '135518%')
        GROUP BY 1, 2`,
    );
    const ests = rowsIn ?? (await this.establishmentRows());
    const main = this.mainOf(ests);
    const byCity = new Map<string, CityBucket>();
    const total = { income: 0, returns: 0, reteIca: 0, unassigned: 0 };
    const bucket = (city: string) => {
      let b = byCity.get(city);
      if (!b) byCity.set(city, (b = { income: 0, returns: 0, reteIca: new Map(), byEstablishment: new Map(), unassignedIncome: 0 }));
      return b;
    };
    for (const x of rows.map<AttrRow>((x) => ({ locationId: x.locationId, thirdPartyId: x.thirdPartyId, income: Number(x.income), returns: Number(x.returns), reteica: Number(x.reteica) }))) {
      total.income += x.income;
      total.returns += x.returns;
      total.reteIca += x.reteica;
      const est = (x.locationId ? ests.find((e) => e.locationId === x.locationId && e.active) : null) ?? main;
      if (!est) {
        total.unassigned += x.income - x.returns;
        continue;
      }
      const b = bucket(est.cityCode);
      b.income += x.income;
      b.returns += x.returns;
      if (x.reteica) b.reteIca.set(x.thirdPartyId, (b.reteIca.get(x.thirdPartyId) ?? 0) + x.reteica);
      const e = b.byEstablishment.get(est.id) ?? { income: 0, returns: 0 };
      e.income += x.income;
      e.returns += x.returns;
      b.byEstablishment.set(est.id, e);
      if (!x.locationId || !ests.some((y) => y.locationId === x.locationId && y.active)) b.unassignedIncome += x.income - x.returns;
    }
    return { byCity, total };
  }

  /** Ingresos del año anterior en la ciudad: de la contabilidad (si está completa) o los que escribió el contador. */
  private async prevYearCityIncome(cityCode: string, year: number) {
    const [settings, tp] = await Promise.all([this.prisma.db.accountingSettings.findFirst({ select: { startDate: true } }), this.prisma.db.taxProfile.findFirst({ select: { prevYearIncome: true } })]);
    const typed = (tp?.prevYearIncome ?? {}) as Record<string, number>;
    if (typed[String(year - 1)] !== undefined) return { amount: Number(typed[String(year - 1)]), complete: true, source: 'ACCOUNTANT' as const };
    const a = await this.attribution(`${year - 1}-01-01`, `${year}-01-01`);
    const b = a.byCity.get(cityCode);
    const complete = !!settings?.startDate && bogotaDay(settings.startDate) <= `${year - 1}-01-01`;
    return { amount: b ? b.income - b.returns : 0, complete, source: 'ACCOUNTING' as const };
  }

  /** Régimen y periodicidad efectivos de una ciudad: lo confirmado en el establecimiento o la sugerencia del año. */
  async cityRegime(cityCode: string, year: number, profileIn?: ResolvedTaxProfile) {
    const profile = profileIn ?? (await this.profile.resolved());
    const ests = (await this.establishmentRows()).filter((e) => e.cityCode === cityCode);
    const cfg = await this.params.municipal(cityCode, year);
    const prev = await this.prevYearCityIncome(cityCode, year);
    const uvt = await this.params.uvt(year - 1);
    let prevYearTax: number | null = null;
    if (cfg && prev.complete) {
      const ests0 = ests[0];
      const rate = ests0 ? this.rateOf(cfg, ests0, `${year - 1}-01`, 'ANUAL') : icaRateFor(cfg.ica, null, `${year - 1}-01`, 'ANUAL');
      prevYearTax = rate ? Math.round((prev.amount * rate.perMil) / 1000) : null;
    }
    const suggested = cfg
      ? suggestIcaRegime(cfg.ica, { personType: profile.personType, establishmentsInCity: ests.length, prevYearIncome: prev.complete ? prev.amount : null, prevYearTax, uvt })
      : { regime: 'COMUN' as IcaRegimeKey, periodicity: 'ANUAL' as IcaPeriodicity, files: true, reason: TAX_B_MESSAGES.CITY_NOT_LOADED, fixedAnnual: null, verified: false };
    const confirmed = ests.find((e) => e.icaRegime || e.icaPeriodicity);
    const regime = (confirmed?.icaRegime as IcaRegimeKey | null) ?? suggested.regime;
    const periodicity = (confirmed?.icaPeriodicity as IcaPeriodicity | null) ?? suggested.periodicity;
    const rule = cfg?.ica.regimes.find((r) => r.key === regime);
    const files = rule ? rule.files : regime === 'COMUN';
    return { regime, periodicity, files, confirmed: !!confirmed, suggested, prevYear: prev, uvtPrevYear: uvt, cfg };
  }

  // ───────────── ICA ─────────────

  async icaLiquidation(cityCode: string, key: string) {
    if (!/^\d{5}$/.test(cityCode)) taxBad(TAX_B_MESSAGES.JURISDICTION_REQUIRED, 'JURISDICTION_REQUIRED');
    const p = periodOrFail(key, ['BIMESTER', 'YEAR']);
    const profile = await this.profile.resolved();
    const tp = { taxRegime: (await this.fiscal.business()).taxRegime };
    const ests = await this.establishmentRows();
    const inCity = ests.filter((e) => e.cityCode === cityCode);
    if (!inCity.length) taxNotFound(TAX_B_MESSAGES.NO_ESTABLISHMENTS, 'ESTABLISHMENT_NOT_FOUND');
    const reg = await this.cityRegime(cityCode, p.year, profile);
    const cfg = reg.cfg;
    const name = cfg?.name ?? (await this.params.cityName(cityCode));
    const periodicity: IcaPeriodicity = reg.periodicity;
    const matchesProfile = (periodicity === 'ANUAL') === (p.kind === 'YEAR');
    const attr = await this.attribution(p.from, p.toExclusive, ests);
    const bucket = attr.byCity.get(cityCode);
    const warnings: string[] = [];
    const lines = inCity.map((e) => {
      const inc = bucket?.byEstablishment.get(e.id) ?? { income: 0, returns: 0 };
      const rate = this.rateOf(cfg, e, p.months[0]!, periodicity);
      if (cfg?.researched && !e.ciiu && e.icaRateOverridePerMil === null) warnings.push(`${e.name}: ${TAX_B_MESSAGES.ACTIVITY_REQUIRED}`);
      else if (cfg?.researched && (!rate || rate.residual)) warnings.push(`${e.name}: ${TAX_B_MESSAGES.ACTIVITY_RATE_MISSING}`);
      if (rate && !rate.verified) warnings.push(`${e.name}: la tarifa de ${rate.perMil.toLocaleString('es-CO')} por mil (${rate.label}) está por validar${rate.note ? ` — ${rate.note}` : ''}.`);
      return { establishmentId: e.id, name: e.name, locationId: e.locationId, ciiu: e.ciiu, isMain: e.isMain, avisos: e.hasAvisos, income: inc.income, returns: inc.returns, base: inc.income - inc.returns, rate: rate ? { perMil: rate.perMil, code: rate.code, label: rate.label, residual: rate.residual, verified: rate.verified, source: rate.source ?? null } : null };
    });
    // Sobretasa bomberil: marcada en el establecimiento o según el umbral de ingresos del año (si la ciudad tiene uno).
    let bomberilPct: number | null = null;
    let bomberilNote: string | null = null;
    const b = cfg?.ica.bomberil ?? null;
    if (b) {
      const flags = inCity.map((e) => e.bomberil);
      let subject: boolean;
      if (flags.some((f) => f === true)) subject = true;
      else if (flags.every((f) => f === false)) subject = false;
      else if (b.minIncomeUvt) {
        const uvt = await this.params.uvt(p.year);
        const yearAttr = await this.attribution(`${p.year}-01-01`, `${p.year + 1}-01-01`, ests);
        const yb = yearAttr.byCity.get(cityCode);
        const yearIncome = yb ? yb.income - yb.returns : 0;
        subject = !!uvt && yearIncome >= b.minIncomeUvt * uvt;
        bomberilNote = subject ? null : `Sobretasa bomberil: tus ingresos del año en ${name} no llegan a ${b.minIncomeUvt.toLocaleString('es-CO')} UVT, no aplica (marca el establecimiento si tu contador indica lo contrario).`;
      } else subject = true;
      const lastOk = !b.lastPeriodOnly || p.kind === 'YEAR' || p.index === 6;
      if (subject && !lastOk) bomberilNote = 'La sobretasa bomberil se liquida en la declaración del último bimestre del año.';
      bomberilPct = subject && lastOk ? b.pct : null;
    }
    const reteIcaByParty = [...(bucket?.reteIca ?? new Map<string | null, number>()).entries()].map(([thirdPartyId, amount]) => ({ thirdPartyId, amount })).filter((x) => x.amount);
    const retenciones = reteIcaByParty.reduce((s, x) => s + x.amount, 0);
    // Saldo a favor de la declaración anterior de la misma ciudad.
    const prevKey = previousTaxPeriod(p.key);
    const prevDecl = prevKey ? await this.prisma.db.taxDeclaration.findFirst({ where: { obligation: 'ICA', period: prevKey, jurisdiction: cityCode, status: { in: ['FILED', 'PAID'] } } }) : null;
    const previousBalance = prevDecl?.saldoAFavor ?? 0;
    const comp = computeIca({ lines: lines.map((l) => ({ base: l.base, perMil: l.rate?.perMil ?? 0, avisos: l.avisos })), avisosPct: cfg?.ica.avisos?.pct ?? null, bomberilPct, retenciones, previousBalance });
    const values: Record<string, number> = {
      'ica.ingresosBrutos': lines.reduce((s, l) => s + l.income, 0),
      'ica.devoluciones': lines.reduce((s, l) => s + l.returns, 0),
      'ica.base': comp.base,
      'ica.impuesto': comp.ica,
      'ica.avisos': comp.avisos,
      'ica.bomberil': comp.bomberil,
      'ica.retenciones': retenciones,
      'ica.saldoFavorAnterior': previousBalance,
    };
    const layout = cfg?.forms.ica;
    const casillas = layout ? fillForm(layout, values) : [];
    const c = (n: number) => casillas.find((x) => x.number === n)?.value ?? 0;
    const result = layout ? { toPay: c(40), saldoAFavor: c(41) } : { toPay: comp.toPay, saldoAFavor: comp.saldoAFavor };
    const messages: string[] = [];
    if (!cfg || !cfg.researched) messages.push(TAX_B_MESSAGES.CITY_NOT_LOADED);
    else if (!cfg.verified) messages.push(TAX_B_MESSAGES.CITY_UNVERIFIED);
    if (tp?.taxRegime === 'SIMPLE') messages.push(TAX_B_MESSAGES.SIMPLE_NO_ICA);
    if (!reg.files) messages.push(`Régimen ${reg.regime.toLowerCase()} en ${name}: no presentas declaración de ICA. ${reg.suggested.fixedAnnual ? `Cuota fija estimada del año: ${formatCOP(reg.suggested.fixedAnnual)}.` : ''}`.trim());
    if (!matchesProfile) messages.push(`En ${name} declaras ${periodicity === 'ANUAL' ? 'una vez al año (periodo AAAA)' : 'cada dos meses (periodo AAAA-B1…B6)'}: este periodo no corresponde a tu periodicidad.`);
    if (bucket?.unassignedIncome) messages.push(`${formatCOP(bucket.unassignedIncome)} de ingresos sin sede (o de sedes sin establecimiento) se asignaron al establecimiento principal.`);
    if (attr.total.unassigned) messages.push(`${formatCOP(attr.total.unassigned)} de ingresos no se pudieron asignar a ninguna ciudad: registra tus establecimientos.`);
    if (bomberilNote) messages.push(bomberilNote);
    messages.push(...warnings);
    const declaration = await this.prisma.db.taxDeclaration.findFirst({ where: { obligation: 'ICA', period: p.key, jurisdiction: cityCode } });
    const due = cfg ? municipalDueDate(cfg.calendar, 'ICA', p.code, profile.nit, { periodicity, incomeUvt: reg.uvtPrevYear ? reg.prevYear.amount / reg.uvtPrevYear : null }) : null;
    const ended = taxPeriodEnded(p.key, bogotaDay(new Date()));
    const settlement: IcaSettlementData = { ica: comp.ica, avisos: comp.avisos, bomberil: comp.bomberil, reteIca: reteIcaByParty, previousBalance };
    return {
      obligation: 'ICA' as const,
      jurisdiction: cityCode,
      jurisdictionName: name,
      period: p.key,
      label: p.label,
      from: p.from,
      to: p.to,
      periodicity,
      matchesProfile,
      regime: { key: reg.regime, files: reg.files, confirmed: reg.confirmed, suggestion: reg.suggested },
      required: reg.files && tp?.taxRegime !== 'SIMPLE',
      ended,
      estimated: !ended,
      estimatedNote: ended ? null : TAX_MESSAGES.PERIOD_NOT_ENDED,
      dueDate: due?.dueDate ?? null,
      dueDateVerified: due?.verified ?? false,
      calendarMessage: due ? null : TAX_B_MESSAGES.CITY_CALENDAR_MISSING,
      city: cfg ? { loaded: cfg.researched, verified: cfg.verified, source: cfg.source, notes: cfg.notes ?? null } : { loaded: false, verified: false, source: null, notes: null },
      totals: comp,
      result,
      values,
      bomberil: { pct: bomberilPct, applies: bomberilPct !== null },
      establishments: lines,
      attribution: { explanation: DIAN_EXPLAIN, unassignedIncome: bucket?.unassignedIncome ?? 0, notAttributed: attr.total.unassigned },
      reteIcaSuffered: reteIcaByParty,
      previousBalance: { period: prevKey, amount: previousBalance, source: prevDecl ? 'DECLARATION' : 'NONE' },
      form: layout ? { form: 'ICA', name: layout.name, note: layout.note, verified: layout.verified, rounding: layout.rounding, casillas } : null,
      messages,
      settlement,
      declaration: declaration ? { id: declaration.id, status: declaration.status, formNumber: declaration.formNumber, filedAt: dbDay(declaration.filedAt), amountDue: declaration.amountDue, saldoAFavor: declaration.saldoAFavor, paidAt: dbDay(declaration.paidAt) } : null,
      disclaimer: TAX_DISCLAIMER,
    };
  }

  // ───────────── ReteICA practicada ─────────────

  /** Periodicidad de la ReteICA en la ciudad (datos): bimestral o mensual. */
  async reteIcaPeriodicity(cityCode: string, year: number): Promise<'BIMESTRAL' | 'MENSUAL'> {
    return (await this.params.municipal(cityCode, year))?.reteIca?.periodicity ?? 'BIMESTRAL';
  }

  async reteIcaLiquidation(cityCode: string, key: string) {
    if (!/^\d{5}$/.test(cityCode)) taxBad(TAX_B_MESSAGES.JURISDICTION_REQUIRED, 'JURISDICTION_REQUIRED');
    const p0 = periodOrFail(key, ['BIMESTER', 'MONTH']);
    const cfg = await this.params.municipal(cityCode, p0.year);
    const periodicity = cfg?.reteIca?.periodicity ?? 'BIMESTRAL';
    const p: TaxPeriod = periodOrFail(key, [periodicity === 'MENSUAL' ? 'MONTH' : 'BIMESTER']);
    const name = cfg?.name ?? (await this.params.cityName(cityCode));
    const profile = await this.profile.resolved();
    const ests = await this.establishmentRows();
    const main = this.mainOf(ests);
    const r = periodDates(p);
    const m = requireMerchantId();
    const [items, entries, settings] = await Promise.all([
      this.read((tx) => this.ledger.withholdingItems(tx, r.gte, r.lt)),
      this.read((tx) =>
        tx.$queryRaw<Array<{ voucherId: string; accountId: string; thirdPartyId: string | null; locationId: string | null; t: bigint }>>`
          SELECT e."voucherId", e."accountId", e."thirdPartyId", cc."locationId" AS "locationId", coalesce(sum(e.credit - e.debit), 0)::bigint AS t
          FROM "AccountingEntry" e JOIN "AccountingVoucher" v ON v.id = e."voucherId" JOIN "AccountingAccount" a ON a.id = e."accountId"
          LEFT JOIN "AccountingCostCenter" cc ON cc.id = e."costCenterId"
          WHERE e."merchantId" = ${m}::uuid AND v.status = 'POSTED' AND e.date >= ${r.gte} AND e.date < ${r.lt}
            AND coalesce(v."sourceType", '') <> 'TAX_DECLARATION' AND a.code LIKE '2368%'
          GROUP BY 1, 2, 3, 4`,
      ),
      this.prisma.db.purchaseSettings.findFirst(),
    ]);
    const cityOf = (locationId: string | null) => ((locationId ? ests.find((e) => e.locationId === locationId) : null) ?? main)?.cityCode ?? null;
    const inCity = entries.filter((e) => cityOf(e.locationId) === cityCode);
    const vouchers = new Set(inCity.map((e) => e.voucherId));
    const mine = items.filter((i) => vouchers.has(i.voucherId) && i.ledger.reteica !== 0);
    const rows = mine.flatMap((i) => i.rows.filter((x) => x.kind === 'RETEICA').map((x) => ({ ...x, voucherId: i.voucherId, voucher: i.voucher, date: i.date, thirdPartyId: i.thirdPartyId, thirdPartyName: i.thirdPartyName, links: i.links })));
    const values: Record<string, number> = {
      'reteica.base': rows.filter((x) => x.amount > 0).reduce((s, x) => s + x.base, 0),
      'reteica.practicadas': rows.filter((x) => x.amount > 0).reduce((s, x) => s + x.amount, 0),
      'reteica.anuladas': -rows.filter((x) => x.amount < 0).reduce((s, x) => s + x.amount, 0),
    };
    const perMil = Number(settings?.reteIcaPerMil ?? 0);
    const rule = reteIcaRuleCheck(cfg?.reteIca ?? null, perMil, name);
    const messages: string[] = [];
    if (!cfg || !cfg.researched || !cfg.reteIca) messages.push(`No tenemos cargada la ReteICA de ${name}: confirma la tarifa y las fechas con tu contador.`);
    if (!rule.ok) messages.push(rule.message);
    if (cfg?.reteIca?.mode === 'FLAT') {
      const bad = rows.filter((x) => x.rate !== null && x.amount > 0 && Math.abs(x.rate * 10 - (cfg.reteIca!.flatPerMil ?? 0)) > 0.0005);
      if (bad.length) messages.push(`${bad.length} retención(es) se practicaron con una tarifa distinta a ${cfg.reteIca.flatPerMil} por mil (regla de ${name}): revísalas antes de declarar.`);
    }
    const liabilities = inCity.map((e) => ({ accountId: e.accountId, thirdPartyId: e.thirdPartyId, amount: Number(e.t) })).filter((x) => x.amount !== 0);
    const merged = new Map<string, { accountId: string; thirdPartyId: string | null; amount: number }>();
    for (const l of liabilities) {
      const k = `${l.accountId}|${l.thirdPartyId ?? ''}`;
      const x = merged.get(k) ?? { ...l, amount: 0 };
      x.amount += l.amount;
      merged.set(k, x);
    }
    const ledgerTotal = liabilities.reduce((s, l) => s + l.amount, 0);
    const liquidationTotal = values['reteica.practicadas']! - values['reteica.anuladas']!;
    const layout = cfg?.forms.reteIca;
    const casillas = layout ? fillForm(layout, values) : [];
    const c = (n: number) => casillas.find((x) => x.number === n)?.value ?? 0;
    const ended = taxPeriodEnded(p.key, bogotaDay(new Date()));
    const declaration = await this.prisma.db.taxDeclaration.findFirst({ where: { obligation: 'RETEICA', period: p.key, jurisdiction: cityCode } });
    const due = cfg ? municipalDueDate(cfg.calendar, 'RETEICA', p.code, profile.nit) : null;
    return {
      obligation: 'RETEICA' as const,
      jurisdiction: cityCode,
      jurisdictionName: name,
      period: p.key,
      label: p.label,
      from: p.from,
      to: p.to,
      periodicity,
      agent: perMil > 0,
      required: !ended || rows.length > 0 || !!declaration,
      ended,
      estimated: !ended,
      estimatedNote: ended ? null : TAX_MESSAGES.PERIOD_NOT_ENDED,
      dueDate: due?.dueDate ?? null,
      dueDateVerified: due?.verified ?? false,
      calendarMessage: due ? null : TAX_B_MESSAGES.CITY_CALENDAR_MISSING,
      rule: { ...rule, mode: cfg?.reteIca?.mode ?? null, flatPerMil: cfg?.reteIca?.flatPerMil ?? null, minBaseUvt: cfg?.reteIca?.minBaseUvt ?? null, agents: cfg?.reteIca?.agents ?? null, verified: cfg?.reteIca?.verified ?? false, source: cfg?.reteIca?.source ?? null, merchantPerMil: perMil },
      totals: { base: values['reteica.base'], practiced: values['reteica.practicadas'], annulled: values['reteica.anuladas'], total: liquidationTotal },
      result: { toPay: layout ? c(21) : liquidationTotal },
      values,
      details: rows,
      liabilities: [...merged.values()].filter((x) => x.amount !== 0),
      reconciliation: { ledger: ledgerTotal, liquidation: liquidationTotal, unexplained: ledgerTotal - liquidationTotal, balanced: ledgerTotal === liquidationTotal },
      form: layout ? { form: 'RETEICA', name: layout.name, note: layout.note, verified: layout.verified, rounding: layout.rounding, casillas } : null,
      messages,
      declaration: declaration ? { id: declaration.id, status: declaration.status, formNumber: declaration.formNumber, filedAt: dbDay(declaration.filedAt), amountDue: declaration.amountDue, paidAt: dbDay(declaration.paidAt) } : null,
      disclaimer: TAX_DISCLAIMER,
    };
  }

  /** Ajusta la tarifa de ReteICA de Compras a la regla fija de la ciudad (Medellín 1,8 ‰ y base de 15 UVT). Auditado. */
  async alignReteIca(cityCode: string) {
    const year = Number(bogotaDay(new Date()).slice(0, 4));
    const cfg: MunicipalTaxConfig | null = await this.params.municipal(cityCode, year);
    if (!cfg?.reteIca || cfg.reteIca.mode !== 'FLAT' || cfg.reteIca.flatPerMil === undefined) taxBad('Esta ciudad no tiene una tarifa fija de ReteICA: se usa la tarifa de la actividad del proveedor.', 'NO_FLAT_RATE');
    const before = await this.prisma.db.purchaseSettings.findFirst();
    const data = { reteIcaPerMil: cfg.reteIca.flatPerMil, reteIcaMinGoodsUvt: cfg.reteIca.minBaseUvt ?? 0, reteIcaMinServicesUvt: cfg.reteIca.minBaseUvt ?? 0 };
    await this.prisma.db.purchaseSettings.upsert({ where: { merchantId: requireMerchantId() }, create: data as never, update: data });
    await this.audit.log('taxes.reteica_align', 'PurchaseSettings', requireMerchantId(), before ? { reteIcaPerMil: Number(before.reteIcaPerMil), reteIcaMinGoodsUvt: Number(before.reteIcaMinGoodsUvt), reteIcaMinServicesUvt: Number(before.reteIcaMinServicesUvt) } : null, { cityCode, ...data });
    return { cityCode, cityName: cfg.name, ...data, source: cfg.reteIca.source ?? null };
  }

  // ───────────── PDF ─────────────

  async icaPdf(cityCode: string, key: string) {
    const l = await this.icaLiquidation(cityCode, key);
    const h = { title: `ICA ${l.jurisdictionName} — ${l.label}`, subtitle: `Borrador genérico · ${l.periodicity === 'ANUAL' ? 'Anual' : 'Bimestral'}`, rows: [['Vence', l.dueDate ?? 'Sin fecha en el calendario'], ['Saldo a pagar', formatCOP(l.result.toPay)], ['Saldo a favor', formatCOP(l.result.saldoAFavor)]] as Array<[string, string]> };
    const casillas = l.form?.casillas ?? [];
    const notes = [...(l.form ? [l.form.note] : []), ...l.messages];
    return { buffer: await renderPdf(this.pdf, formHtml(h, casillas, notes), formLines(h, casillas, notes)), name: `ica-${cityCode}-${l.period}` };
  }

  async reteIcaPdf(cityCode: string, key: string) {
    const l = await this.reteIcaLiquidation(cityCode, key);
    const h = { title: `ReteICA ${l.jurisdictionName} — ${l.label}`, subtitle: 'Borrador genérico', rows: [['Vence', l.dueDate ?? 'Sin fecha en el calendario'], ['Total a pagar', formatCOP(l.result.toPay)]] as Array<[string, string]> };
    const casillas = l.form?.casillas ?? [];
    const notes = [...(l.form ? [l.form.note] : []), ...l.messages];
    return { buffer: await renderPdf(this.pdf, formHtml(h, casillas, notes), formLines(h, casillas, notes)), name: `reteica-${cityCode}-${l.period}` };
  }
}
