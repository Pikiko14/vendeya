import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type BusinessFiscalProfile, type LocationFiscalProfile } from '@prisma/client';
import {
  einvoicingRegimeOf,
  FISCAL_BUSINESS_FIELDS,
  FISCAL_MESSAGES,
  FISCAL_PANEL_ROUTES,
  fiscalBusinessSchema,
  fiscalConflictsReviewSchema,
  fiscalDeepLink,
  fiscalLocationSchema,
  fiscalPartySchema,
  icaRateFor,
  MUNICIPALITIES,
  nitCheckDigit,
  normalizeCity,
  periodicityConfirmSchema,
  suggestIvaPeriodicity,
  TAX_B_MESSAGES,
  type FiscalMissingItem,
  type FiscalModule,
  type IcaPeriodicity,
  type IvaPeriodicity,
  type PeriodicitySuggestion,
} from '@vendeya/shared';
import { dayStart } from '../accounting/accounting.util';
import { AuditService } from '../audit/audit.service';
import { markRutDone } from '../einvoicing/einvoicing-enablement.util';
import { ctx, requireMerchantId } from '../common/context';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { TaxParamsService } from '../taxes/taxes-params.service';

/** Fuente de un dato al unificar. */
export type FiscalSource = 'EINVOICING' | 'TAXES' | 'ACCOUNTING' | 'PURCHASES' | 'MERCHANT' | 'USER' | 'WIZARD' | 'RUT';

export type MergeConflict = {
  id: string;
  field: string;
  label: string;
  chosen: unknown;
  chosenSource: string;
  values: Array<{ source: string; value: unknown; updatedAt: string | null }>;
  note?: string;
  reviewedAt: string | null;
  reviewedById?: string | null;
};

/** Datos fiscales del negocio ya resueltos (lo que leen todos los módulos). */
export type FiscalBusiness = {
  personType: 'NATURAL' | 'JURIDICA' | null;
  idType: string | null;
  nit: string | null;
  dv: number | null;
  legalName: string | null;
  tradeName: string | null;
  taxRegime: 'ORDINARIO' | 'SIMPLE' | null;
  /** ORDINARIO si no se ha indicado. */
  effectiveTaxRegime: 'ORDINARIO' | 'SIMPLE';
  simpleGroup: string | null;
  responsibilities: string[];
  granContribuyente: boolean;
  autorretenedor: boolean;
  responsableIva: boolean | null;
  /** Si no se ha indicado se asume responsable (como antes en Impuestos y Compras). */
  effectiveResponsableIva: boolean;
  einvoicingRegime: 'RESPONSABLE_IVA' | 'NO_RESPONSABLE_IVA' | 'SIMPLE';
  ivaPeriodicity: IvaPeriodicity | null;
  periodicityYear: number | null;
  periodicityConfirmedAt: Date | null;
  periodicityConfirmedById: string | null;
  periodicityBasis: unknown;
  billingEmail: string | null;
  address: string | null;
  cityCode: string | null;
  cityName: string | null;
  phone: string | null;
  accountingFramework: 'NIIF_PYMES' | 'MICRO' | null;
  businessType: string | null;
  withholdingAgent: boolean;
  reteIvaAgent: boolean;
  reteIvaAgentType: string | null;
  incResponsible: boolean | null;
  incFranchise: boolean;
  plasticBagsEnabled: boolean;
  wizardCompletedAt: Date | null;
  sources: Record<string, string>;
  mergedAt: Date | null;
  updatedAt: Date;
};

/** Establecimiento para el ICA: una sede con municipio (misma forma que el antiguo TaxEstablishment). */
export type EstablishmentRow = {
  /** = locationId */
  id: string;
  locationId: string;
  name: string;
  cityCode: string;
  ciiu: string | null;
  secondaryCiius: string[];
  activityLabel: string | null;
  icaGroup: string | null;
  isMain: boolean;
  hasAvisos: boolean;
  sellsWithInc: boolean;
  icaRegime: string | null;
  icaPeriodicity: string | null;
  bomberil: boolean | null;
  icaRateOverridePerMil: number | null;
  icaRateSource: string | null;
  /** Declara ICA en el municipio. */
  active: boolean;
  confirmedAt: Date | null;
  createdAt: Date;
};

type Party = { personType?: string; idType?: string; idNumber?: string; dv?: number; name?: string; tradeName?: string; address?: string; cityCode?: string; email?: string; phone?: string; regime?: string; responsibilities?: string[] };
type Cand = { source: FiscalSource; value: unknown; at: Date | null };

const BUSINESS_KEYS = Object.keys(FISCAL_BUSINESS_FIELDS) as Array<keyof typeof FISCAL_BUSINESS_FIELDS>;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const sortedResp = (r: unknown) => (Array.isArray(r) ? [...new Set(r.filter((x): x is string => typeof x === 'string'))].sort() : []);

export function matchCityCode(city: string | null | undefined): string | null {
  const n = normalizeCity(city);
  if (!n) return null;
  return MUNICIPALITIES.find((m) => m.aliases.includes(n) || normalizeCity(m.name) === n)?.code ?? null;
}

/**
 * Datos fiscales unificados (una sola fuente de verdad). Facturación electrónica, Contabilidad, Impuestos, Compras y
 * el POS leen de aquí; sus formularios anteriores escriben aquí (proxies por una versión). La primera lectura de un
 * comercio unifica los datos que había en cada módulo (gana el más reciente y las diferencias quedan auditadas).
 */
@Injectable()
export class FiscalProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly params: TaxParamsService,
  ) {}

  // ───────────── Unificación (una vez por comercio, idempotente) ─────────────

  /** Fila unificada del negocio; si no existe, unifica los datos de los módulos. */
  async ensure(): Promise<BusinessFiscalProfile> {
    const row = await this.prisma.db.businessFiscalProfile.findFirst();
    if (row) return row;
    try {
      return await this.merge();
    } catch (e) {
      // Otra petición unificó al mismo tiempo: se usa su resultado.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return (await this.prisma.db.businessFiscalProfile.findFirst())!;
      throw e;
    }
  }

  /**
   * Combina FiscalProfile (Facturación), TaxProfile y TaxEstablishment (Impuestos), AccountingSettings (Contabilidad)
   * y PurchaseSettings (Compras). En cada dato gana el valor más reciente (updatedAt de su fila); si los módulos
   * tenían valores distintos queda un registro `fiscal.merge_conflict` en la auditoría y en `mergeConflicts`.
   * Las tablas anteriores no se modifican.
   */
  private async merge(): Promise<BusinessFiscalProfile> {
    const merchantId = requireMerchantId();
    return this.prisma.tx(
      async (tx) => {
        const [fp, tp, acc, ps, ests, locations] = await Promise.all([
          tx.fiscalProfile.findFirst(),
          tx.taxProfile.findFirst(),
          tx.accountingSettings.findFirst(),
          tx.purchaseSettings.findFirst(),
          tx.taxEstablishment.findMany({ orderBy: [{ isMain: 'desc' }, { createdAt: 'asc' }] }),
          tx.location.findMany({ where: { deletedAt: null }, orderBy: { createdAt: 'asc' }, select: { id: true, name: true, city: true } }),
        ]);
        const party = (fp?.party ?? null) as Party | null;
        const pAt = fp?.updatedAt ?? null;
        const tAt = tp?.updatedAt ?? null;
        const cands: Record<string, Cand[]> = {};
        const add = (field: string, source: FiscalSource, value: unknown, at: Date | null) => {
          if (value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length)) return;
          (cands[field] ??= []).push({ source, value, at });
        };
        if (party) {
          add('personType', 'EINVOICING', party.personType, pAt);
          add('idType', 'EINVOICING', party.idType, pAt);
          add('nit', 'EINVOICING', party.idNumber, pAt);
          add('legalName', 'EINVOICING', party.name, pAt);
          add('tradeName', 'EINVOICING', party.tradeName, pAt);
          add('billingEmail', 'EINVOICING', party.email ?? fp?.billingEmail, pAt);
          add('address', 'EINVOICING', party.address, pAt);
          add('cityCode', 'EINVOICING', party.cityCode ?? fp?.cityCode, pAt);
          add('phone', 'EINVOICING', party.phone, pAt);
          const resp = sortedResp(party.responsibilities?.length ? party.responsibilities : fp?.responsibilities);
          add('responsibilities', 'EINVOICING', resp, pAt);
          add('granContribuyente', 'EINVOICING', resp.includes('O-13'), pAt);
          const regime = party.regime ?? fp?.regime;
          add('responsableIva', 'EINVOICING', regime === 'RESPONSABLE_IVA' ? true : regime === 'NO_RESPONSABLE_IVA' ? false : null, pAt);
          if (regime === 'SIMPLE' || resp.includes('O-47')) add('taxRegime', 'EINVOICING', 'SIMPLE', pAt);
        }
        if (tp) {
          add('personType', 'TAXES', tp.personType, tAt);
          if (tp.nit) {
            add('nit', 'TAXES', tp.nit, tAt);
            add('idType', 'TAXES', 'NIT', tAt);
          }
          add('granContribuyente', 'TAXES', tp.granContribuyente, tAt);
          add('responsableIva', 'TAXES', tp.responsableIva, tAt);
          add('cityName', 'TAXES', tp.withholdingCity, tAt);
          add('cityCode', 'TAXES', matchCityCode(tp.withholdingCity), tAt);
          add('taxRegime', 'TAXES', tp.taxRegime, tAt);
          add('simpleGroup', 'TAXES', tp.simpleGroup, tAt);
          add('incResponsible', 'TAXES', tp.incResponsible, tAt);
          add('incFranchise', 'TAXES', tp.incFranchise || null, tAt);
          add('plasticBagsEnabled', 'TAXES', tp.plasticBagsEnabled || null, tAt);
        }
        // Contabilidad: solo si el asistente se completó (antes los valores eran los de fábrica).
        if (acc?.configured) {
          add('accountingFramework', 'ACCOUNTING', acc.framework, acc.updatedAt);
          add('businessType', 'ACCOUNTING', acc.businessType, acc.updatedAt);
        }
        if (ps) {
          add('withholdingAgent', 'PURCHASES', ps.withholdingAgent || null, ps.updatedAt);
          add('reteIvaAgent', 'PURCHASES', ps.reteIvaAgent || null, ps.updatedAt);
          add('reteIvaAgentType', 'PURCHASES', ps.reteIvaAgentType, ps.updatedAt);
          // IVA descontable = responsable de IVA. «true» es el valor de fábrica: solo cuenta si se desmarcó.
          if (ps.ivaDeductible === false) add('responsableIva', 'PURCHASES', false, ps.updatedAt);
        }

        const data: Record<string, unknown> = {};
        const sources: Record<string, string> = {};
        const conflicts: MergeConflict[] = [];
        const chosen: Record<string, unknown> = {};
        for (const [field, list] of Object.entries(cands)) {
          const ordered = [...list].sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0));
          const win = ordered[0]!;
          chosen[field] = win.value;
          sources[field] = win.source;
          const distinct = ordered.filter((c, i) => ordered.findIndex((d) => same(d.value, c.value)) === i);
          if (distinct.length > 1) {
            conflicts.push({
              id: field,
              field,
              label: (FISCAL_BUSINESS_FIELDS as Record<string, string>)[field] ?? (field === 'granContribuyente' ? 'Gran contribuyente (O-13)' : field),
              chosen: win.value,
              chosenSource: win.source,
              values: ordered.map((c) => ({ source: c.source, value: c.value, updatedAt: c.at?.toISOString() ?? null })),
              reviewedAt: null,
            });
          }
        }
        for (const k of BUSINESS_KEYS) if (k in chosen && k !== 'dv') data[k] = chosen[k];
        // Gran contribuyente se guarda como la responsabilidad O-13 del RUT.
        let resp = sortedResp(chosen.responsibilities);
        if (chosen.granContribuyente === true && !resp.includes('O-13')) resp.push('O-13');
        if (chosen.granContribuyente === false) resp = resp.filter((r) => r !== 'O-13');
        if (chosen.taxRegime === 'SIMPLE' && !resp.includes('O-47')) resp.push('O-47');
        if (resp.length > 1) resp = resp.filter((r) => r !== 'R-99-PN');
        data.responsibilities = resp.sort();
        if (typeof data.nit === 'string') {
          const nit = data.nit;
          const isNit = (data.idType ?? 'NIT') === 'NIT';
          if (isNit) {
            data.nit = nit.replace(/\D/g, '');
            data.dv = /^\d{5,15}$/.test(data.nit as string) ? nitCheckDigit(data.nit as string) : null;
            data.idType = 'NIT';
          }
        }
        if (tp?.ivaPeriodicity) {
          Object.assign(data, { ivaPeriodicity: tp.ivaPeriodicity, periodicityYear: tp.periodicityYear, periodicityConfirmedAt: tp.periodicityConfirmedAt, periodicityConfirmedById: tp.periodicityConfirmedById, periodicityBasis: tp.periodicityBasis ?? Prisma.JsonNull });
          sources.ivaPeriodicity = 'TAXES';
        }

        // Sedes: cada establecimiento de Impuestos pasa a su sede.
        const taken = new Set<string>();
        const existing = await tx.locationFiscalProfile.findMany({ select: { locationId: true } });
        for (const e of existing) taken.add(e.locationId);
        const createdLocations: Array<{ locationId: string; establishmentId: string; how: string }> = [];
        for (const e of ests) {
          let target = e.locationId && locations.some((l) => l.id === e.locationId) ? e.locationId : null;
          let how = 'SEDE';
          if (!target) {
            target = locations.find((l) => !taken.has(l.id) && matchCityCode(l.city) === e.cityCode)?.id ?? null;
            how = 'CIUDAD';
          }
          if (!target || taken.has(target)) {
            conflicts.push({
              id: `establishment:${e.id}`,
              field: 'establishment',
              label: `Establecimiento «${e.name}» sin sede`,
              chosen: null,
              chosenSource: 'NONE',
              values: [{ source: 'TAXES', value: { name: e.name, cityCode: e.cityCode, ciiu: e.ciiu, hasAvisos: e.hasAvisos, active: e.active }, updatedAt: e.updatedAt.toISOString() }],
              note: 'No encontramos una sede libre para este establecimiento: crea la sede o completa sus datos fiscales en Configuración → Sedes.',
              reviewedAt: null,
            });
            continue;
          }
          taken.add(target);
          await tx.locationFiscalProfile.create({
            data: {
              locationId: target,
              cityCode: e.cityCode,
              ciiu: e.ciiu,
              activityLabel: e.activityLabel,
              icaGroup: e.icaGroup,
              declaresIca: e.active,
              hasAvisos: e.hasAvisos,
              isMain: e.isMain,
              icaRegime: e.icaRegime,
              icaPeriodicity: e.icaPeriodicity,
              bomberil: e.bomberil,
              confirmedAt: e.confirmedAt,
              confirmedById: e.confirmedById,
              legacyEstablishmentId: e.id,
            } as never,
          });
          createdLocations.push({ locationId: target, establishmentId: e.id, how });
        }

        const row = await tx.businessFiscalProfile.create({ data: { ...data, sources: sources as never, mergeConflicts: conflicts as never, mergedAt: new Date() } as never });
        if (Object.keys(data).length || createdLocations.length)
          await this.audit.log('fiscal.merge', 'BusinessFiscalProfile', merchantId, null, { fields: Object.keys(data), sources, locations: createdLocations, conflicts: conflicts.length }, tx);
        for (const c of conflicts) await this.audit.log('fiscal.merge_conflict', 'BusinessFiscalProfile', merchantId, { field: c.field, values: c.values }, { field: c.field, chosen: c.chosen, source: c.chosenSource, note: c.note ?? null }, tx);
        return row;
      },
      { timeout: 30_000, maxWait: 10_000 },
    );
  }

  // ───────────── Lectura ─────────────

  private resolve(r: BusinessFiscalProfile): FiscalBusiness {
    const resp = r.responsibilities ?? [];
    const known = r.cityCode ? MUNICIPALITIES.find((m) => m.code === r.cityCode)?.name : undefined;
    return {
      personType: (r.personType as FiscalBusiness['personType']) ?? null,
      idType: r.idType,
      nit: r.nit,
      dv: r.dv ?? (r.nit && (r.idType ?? 'NIT') === 'NIT' && /^\d{5,15}$/.test(r.nit) ? nitCheckDigit(r.nit) : null),
      legalName: r.legalName,
      tradeName: r.tradeName,
      taxRegime: (r.taxRegime as FiscalBusiness['taxRegime']) ?? null,
      effectiveTaxRegime: r.taxRegime === 'SIMPLE' ? 'SIMPLE' : 'ORDINARIO',
      simpleGroup: r.simpleGroup,
      responsibilities: resp,
      granContribuyente: resp.includes('O-13'),
      autorretenedor: resp.includes('O-15'),
      responsableIva: r.responsableIva,
      effectiveResponsableIva: r.responsableIva ?? true,
      einvoicingRegime: einvoicingRegimeOf(r),
      ivaPeriodicity: (r.ivaPeriodicity as IvaPeriodicity | null) ?? null,
      periodicityYear: r.periodicityYear,
      periodicityConfirmedAt: r.periodicityConfirmedAt,
      periodicityConfirmedById: r.periodicityConfirmedById,
      periodicityBasis: r.periodicityBasis ?? null,
      billingEmail: r.billingEmail,
      address: r.address,
      cityCode: r.cityCode,
      cityName: known ?? r.cityName,
      phone: r.phone,
      accountingFramework: (r.accountingFramework as FiscalBusiness['accountingFramework']) ?? null,
      businessType: r.businessType,
      withholdingAgent: r.withholdingAgent,
      reteIvaAgent: r.reteIvaAgent,
      reteIvaAgentType: r.reteIvaAgentType,
      incResponsible: r.incResponsible,
      incFranchise: r.incFranchise,
      plasticBagsEnabled: r.plasticBagsEnabled,
      wizardCompletedAt: r.wizardCompletedAt,
      sources: (r.sources ?? {}) as Record<string, string>,
      mergedAt: r.mergedAt,
      updatedAt: r.updatedAt,
    };
  }

  async business(): Promise<FiscalBusiness> {
    return this.resolve(await this.ensure());
  }

  /** Emisor para la factura electrónica (forma de fiscalPartySchema; si falta un dato obligatorio no valida). */
  einvoicingParty(b: FiscalBusiness): Record<string, unknown> | null {
    if (!b.nit && !b.legalName && !b.billingEmail && !b.personType) return null;
    const p: Record<string, unknown> = {
      personType: b.personType ?? undefined,
      idType: b.idType ?? (b.nit && /^\d+$/.test(b.nit) ? 'NIT' : undefined),
      idNumber: b.nit ?? undefined,
      name: b.legalName ?? undefined,
      regime: b.einvoicingRegime,
      responsibilities: b.responsibilities.length ? b.responsibilities.filter((x) => x !== 'O-47' || b.taxRegime === 'SIMPLE').slice(0, 5) : ['R-99-PN'],
      email: b.billingEmail ?? undefined,
    };
    if (p.idType === 'NIT' && b.dv !== null) p.dv = b.dv;
    if (b.tradeName) p.tradeName = b.tradeName;
    if (b.address) p.address = b.address;
    if (b.cityCode) p.cityCode = b.cityCode;
    if (b.phone) p.phone = b.phone;
    for (const k of Object.keys(p)) if (p[k] === undefined) delete p[k];
    return p;
  }

  /** Responsable de IVA dentro de una transacción (asientos de compras). Sin unificar aún: el dato anterior de Compras. */
  async responsableIvaTx(tx: Tx): Promise<boolean> {
    const r = await tx.businessFiscalProfile.findFirst({ select: { responsableIva: true } });
    if (r) return r.responsableIva ?? true;
    const s = await tx.purchaseSettings.findFirst({ select: { ivaDeductible: true } });
    return s?.ivaDeductible ?? true;
  }

  private async locationRows() {
    await this.ensure();
    const [locations, rows] = await Promise.all([
      this.prisma.db.location.findMany({ where: { deletedAt: null }, orderBy: { createdAt: 'asc' }, select: { id: true, name: true, type: true, sellsToPublic: true, city: true, address: true, active: true, createdAt: true } }),
      this.prisma.db.locationFiscalProfile.findMany(),
    ]);
    return locations.map((l) => ({ location: l, fiscal: rows.find((r) => r.locationId === l.id) ?? null }));
  }

  private toEstablishment(l: { id: string; name: string; createdAt: Date }, f: LocationFiscalProfile): EstablishmentRow {
    return {
      id: l.id,
      locationId: l.id,
      name: l.name,
      cityCode: f.cityCode!,
      ciiu: f.ciiu,
      secondaryCiius: f.secondaryCiius ?? [],
      activityLabel: f.activityLabel,
      icaGroup: f.icaGroup,
      isMain: f.isMain,
      hasAvisos: f.hasAvisos,
      sellsWithInc: f.sellsWithInc,
      icaRegime: f.icaRegime,
      icaPeriodicity: f.icaPeriodicity,
      bomberil: f.bomberil,
      icaRateOverridePerMil: f.icaRateOverridePerMil === null ? null : Number(f.icaRateOverridePerMil),
      icaRateSource: f.icaRateSource,
      active: f.declaresIca,
      confirmedAt: f.confirmedAt,
      createdAt: f.createdAt,
    };
  }

  /** Establecimientos para el ICA: sedes con municipio. `activeOnly`: solo las que declaran ICA allí. */
  async establishmentRows(activeOnly = true): Promise<EstablishmentRow[]> {
    const rows = (await this.locationRows()).filter((x) => x.fiscal?.cityCode).map((x) => this.toEstablishment(x.location, x.fiscal!));
    return rows.filter((r) => !activeOnly || r.active).sort((a, b) => Number(b.isMain) - Number(a.isMain) || a.createdAt.getTime() - b.createdAt.getTime());
  }

  /** Tarifa de ICA sugerida para una ciudad y actividad (datos del municipio del año). */
  async suggestedIcaRate(cityCode: string | null, ciiu: string | null, icaGroup: string | null, periodicity: string | null, year?: number) {
    if (!cityCode) return { cityName: null, cityLoaded: false, rate: null, message: 'Indica el municipio de la sede.' };
    const today = new Date(Date.now() - 5 * 3600_000).toISOString();
    const y = year ?? Number(today.slice(0, 4));
    const cfg = await this.params.municipal(cityCode, y);
    const per = (periodicity as IcaPeriodicity | null) ?? cfg?.ica.periodicity.default ?? 'ANUAL';
    const month = String(y) === today.slice(0, 4) ? today.slice(0, 7) : `${y}-01`;
    const rate = cfg ? icaRateFor(cfg.ica, ciiu, per === 'ANUAL' ? `${y}-01` : month, per, icaGroup as never) : null;
    const message = !cfg || !cfg.researched ? TAX_B_MESSAGES.CITY_NOT_LOADED : !ciiu ? TAX_B_MESSAGES.ACTIVITY_REQUIRED : !rate || rate.residual ? TAX_B_MESSAGES.ACTIVITY_RATE_MISSING : null;
    return {
      cityName: cfg?.name ?? (await this.params.cityName(cityCode)),
      cityLoaded: !!cfg && cfg.researched,
      rate: rate ? { perMil: rate.perMil, code: rate.code, label: rate.label, residual: rate.residual, verified: rate.verified, source: rate.source ?? null, note: rate.note ?? null } : null,
      message,
    };
  }

  private async locationView(x: { location: { id: string; name: string; type: string; sellsToPublic: boolean; city: string | null; address: string | null; active: boolean; createdAt: Date }; fiscal: LocationFiscalProfile | null }) {
    const f = x.fiscal;
    const suggestion = await this.suggestedIcaRate(f?.cityCode ?? null, f?.ciiu ?? null, f?.icaGroup ?? null, f?.icaPeriodicity ?? null);
    const override = f?.icaRateOverridePerMil === null || f?.icaRateOverridePerMil === undefined ? null : Number(f.icaRateOverridePerMil);
    return {
      locationId: x.location.id,
      name: x.location.name,
      type: x.location.type,
      active: x.location.active,
      city: x.location.city,
      address: x.location.address,
      configured: !!f?.cityCode,
      fiscal: {
        cityCode: f?.cityCode ?? null,
        cityName: suggestion.cityName,
        ciiu: f?.ciiu ?? null,
        activityLabel: f?.activityLabel ?? null,
        secondaryCiius: f?.secondaryCiius ?? [],
        icaGroup: f?.icaGroup ?? null,
        declaresIca: f?.declaresIca ?? true,
        icaRateOverridePerMil: override,
        icaRateSource: f?.icaRateSource ?? null,
        hasAvisos: f?.hasAvisos ?? false,
        sellsWithInc: f?.sellsWithInc ?? false,
        isMain: f?.isMain ?? false,
        icaRegime: f?.icaRegime ?? null,
        icaPeriodicity: f?.icaPeriodicity ?? null,
        bomberil: f?.bomberil ?? null,
        confirmedAt: f?.confirmedAt ?? null,
        updatedAt: f?.updatedAt ?? null,
      },
      ica: {
        cityLoaded: suggestion.cityLoaded,
        suggestedRate: suggestion.rate,
        effectiveRate: override !== null ? { perMil: override, source: f?.icaRateSource ?? null, kind: 'OVERRIDE' as const } : suggestion.rate ? { perMil: suggestion.rate.perMil, source: suggestion.rate.source, kind: 'CITY' as const } : null,
        message: override !== null ? null : suggestion.message,
      },
      suggestions: { cityCode: f?.cityCode ? null : matchCityCode(x.location.city) },
    };
  }

  async locations() {
    const rows = await this.locationRows();
    const out = [];
    for (const x of rows) out.push(await this.locationView(x));
    return out;
  }

  async location(id: string) {
    const x = (await this.locationRows()).find((r) => r.location.id === id);
    if (!x) throw new NotFoundException({ message: FISCAL_MESSAGES.NOT_FOUND_LOCATION, code: 'LOCATION_NOT_FOUND' });
    const view = await this.locationView(x);
    const missing = (await this.missing()).filter((i) => i.locationId === id);
    return { ...view, missing };
  }

  /** Vista del negocio para el panel: datos, sugerencias (del registro del comercio), asistente y pendientes. */
  async businessView() {
    const [b, merchant, missing] = await Promise.all([this.business(), this.prisma.db.merchant.findFirst({ select: { name: true, legalId: true, legalIdType: true, email: true, city: true, phone: true } }), this.missing()]);
    const row = await this.ensure();
    const conflicts = ((row.mergeConflicts ?? []) as MergeConflict[]).filter((c) => !c.reviewedAt);
    const legal = merchant?.legalId?.split('-')[0]?.replace(/\D/g, '') || null;
    return {
      ...b,
      suggestions: {
        nit: b.nit ? null : legal,
        idType: b.idType ? null : merchant?.legalId ? merchant.legalIdType : null,
        legalName: b.legalName ? null : (merchant?.name ?? null),
        billingEmail: b.billingEmail ? null : (merchant?.email ?? null),
        cityCode: b.cityCode ? null : matchCityCode(merchant?.city),
        cityName: b.cityName ? null : (merchant?.city ?? null),
        phone: b.phone ? null : (merchant?.phone ?? null),
      },
      wizard: { completedAt: b.wizardCompletedAt, offer: !b.wizardCompletedAt && missing.some((m) => m.severity === 'BLOCKING') },
      pendingConflicts: conflicts.length,
      missing,
    };
  }

  /** Resumen de solo lectura para los módulos (incluye el contacto del emisor: correo, dirección y teléfono). */
  async summary() {
    const [b, locs, missing] = await Promise.all([this.business(), this.locations(), this.missing()]);
    return {
      business: {
        nit: b.nit,
        dv: b.dv,
        idType: b.idType,
        personType: b.personType,
        legalName: b.legalName,
        tradeName: b.tradeName,
        taxRegime: b.effectiveTaxRegime,
        simpleGroup: b.simpleGroup,
        responsibilities: b.responsibilities,
        granContribuyente: b.granContribuyente,
        responsableIva: b.effectiveResponsableIva,
        ivaPeriodicity: b.ivaPeriodicity,
        periodicityConfirmed: !!b.periodicityConfirmedAt,
        cityCode: b.cityCode,
        cityName: b.cityName,
        billingEmail: b.billingEmail,
        address: b.address,
        phone: b.phone,
        accountingFramework: b.accountingFramework,
        businessType: b.businessType,
        withholdingAgent: b.withholdingAgent,
        reteIvaAgent: b.reteIvaAgent,
        incResponsible: b.incResponsible,
        incFranchise: b.incFranchise,
        plasticBagsEnabled: b.plasticBagsEnabled,
      },
      locations: locs.map((l) => ({ locationId: l.locationId, name: l.name, cityCode: l.fiscal.cityCode, cityName: l.fiscal.cityName, ciiu: l.fiscal.ciiu, declaresIca: l.fiscal.declaresIca, hasAvisos: l.fiscal.hasAvisos, sellsWithInc: l.fiscal.sellsWithInc, isMain: l.fiscal.isMain, icaRate: l.ica.effectiveRate })),
      wizardCompletedAt: b.wizardCompletedAt,
      complete: !missing.some((m) => m.severity === 'BLOCKING'),
      missingCount: missing.length,
      editUrl: FISCAL_PANEL_ROUTES.business,
    };
  }

  // ───────────── Datos que faltan ─────────────

  async missing(module?: FiscalModule): Promise<FiscalMissingItem[]> {
    const row = await this.ensure();
    const b = this.resolve(row);
    const items: FiscalMissingItem[] = [];
    const biz = (field: string, modules: FiscalModule[], severity: FiscalMissingItem['severity'], message: string, label = 'Completar') =>
      items.push({ scope: 'BUSINESS', field, modules, severity, message, action: { label, to: fiscalDeepLink(field) } });
    if (!b.personType) biz('personType', ['einvoicing', 'taxes'], 'BLOCKING', 'Indica si el negocio es persona natural o jurídica.');
    if (!b.nit) biz('nit', ['einvoicing', 'taxes', 'accounting', 'purchases'], 'BLOCKING', 'Falta el NIT (o documento) del negocio.');
    else if (!b.idType) biz('idType', ['einvoicing'], 'BLOCKING', 'Indica el tipo de documento del negocio (NIT, cédula…).');
    if (!b.legalName) biz('legalName', ['einvoicing', 'taxes'], 'BLOCKING', 'Falta la razón social (o el nombre completo) que aparece en el RUT.');
    if (!b.billingEmail) biz('billingEmail', ['einvoicing'], 'BLOCKING', 'Falta el correo de facturación electrónica.');
    if (!b.address) biz('address', ['einvoicing'], 'BLOCKING', 'Falta la dirección fiscal del negocio.');
    if (!b.cityCode) biz('cityCode', ['einvoicing', 'taxes'], 'BLOCKING', 'Falta el municipio principal del negocio (código DANE).');
    if (!b.responsibilities.length) biz('responsibilities', ['einvoicing', 'taxes'], 'SUGGESTED', 'Indica las responsabilidades de tu RUT (casilla 53). Si no tienes ninguna especial, marca «No aplica».');
    if (!b.taxRegime) biz('taxRegime', ['taxes'], 'SUGGESTED', 'Indica si estás en el régimen ordinario o en el Régimen SIMPLE.');
    if (b.taxRegime === 'SIMPLE' && !b.simpleGroup) biz('simpleGroup', ['taxes'], 'BLOCKING', TAX_B_MESSAGES.SIMPLE_GROUP_REQUIRED);
    if (b.responsableIva === null) biz('responsableIva', ['taxes', 'purchases', 'einvoicing'], 'SUGGESTED', 'Confirma si eres responsable de IVA (por ahora lo asumimos).');
    if (b.effectiveResponsableIva && b.effectiveTaxRegime !== 'SIMPLE' && !b.ivaPeriodicity) biz('ivaPeriodicity', ['taxes'], 'SUGGESTED', 'Confirma con tu contador si declaras IVA cada dos o cada cuatro meses.', 'Confirmar');
    if (!b.accountingFramework) biz('accountingFramework', ['accounting'], 'SUGGESTED', 'Elige el marco contable del negocio (Microempresas o NIIF para Pymes).');
    if (!b.businessType) biz('businessType', ['accounting', 'taxes'], 'SUGGESTED', 'Indica el tipo de negocio.');
    // Sedes que venden: municipio y actividad para el ICA.
    const locs = await this.locationRows();
    const hasFiscalLocations = locs.some((x) => x.fiscal?.cityCode);
    for (const { location: l, fiscal: f } of locs) {
      if (!l.active || (l.type !== 'STORE' && !l.sellsToPublic)) continue;
      const loc = (field: string, severity: FiscalMissingItem['severity'], message: string, modules: FiscalModule[] = ['taxes']) =>
        items.push({ scope: 'LOCATION', locationId: l.id, locationName: l.name, field, modules, severity, message, action: { label: 'Completar', to: fiscalDeepLink(field, l.id) } });
      if (!f?.cityCode) loc('cityCode', hasFiscalLocations ? 'BLOCKING' : 'SUGGESTED', `Para calcular el ICA de la sede ${l.name} falta su municipio.`);
      else if (f.declaresIca && !f.ciiu && f.icaRateOverridePerMil === null) loc('ciiu', 'BLOCKING', `Para calcular el ICA de la sede ${l.name} falta su actividad CIIU.`);
    }
    if (b.incResponsible && !locs.some((x) => x.fiscal?.sellsWithInc) && b.effectiveTaxRegime !== 'SIMPLE')
      biz('sellsWithInc', ['taxes'], 'SUGGESTED', 'Eres responsable del impuesto al consumo: marca en cada sede si vende comidas y bebidas (restaurante o bar).', 'Revisar sedes');
    const pending = ((row.mergeConflicts ?? []) as MergeConflict[]).filter((c) => !c.reviewedAt);
    if (pending.length)
      items.push({
        scope: 'BUSINESS',
        field: 'conflicts',
        modules: [...(['einvoicing', 'accounting', 'taxes', 'purchases'] as FiscalModule[])],
        severity: 'SUGGESTED',
        message: `Al unir los datos fiscales de los módulos encontramos ${pending.length} ${pending.length === 1 ? 'dato distinto' : 'datos distintos'}: revisa con tu contador el valor que quedó.`,
        action: { label: 'Revisar', to: FISCAL_PANEL_ROUTES.review },
      });
    return module ? items.filter((i) => i.modules.includes(module)) : items;
  }

  async conflicts() {
    const row = await this.ensure();
    return ((row.mergeConflicts ?? []) as MergeConflict[]).map((c) => ({ ...c, pending: !c.reviewedAt }));
  }

  /** El contador marca como revisadas las diferencias (todas o las indicadas). Auditado. */
  async reviewConflicts(body: unknown) {
    const dto = fiscalConflictsReviewSchema.parse(body ?? {});
    const row = await this.ensure();
    const now = new Date().toISOString();
    const list = ((row.mergeConflicts ?? []) as MergeConflict[]).map((c) => (!c.reviewedAt && (!dto.ids || dto.ids.includes(c.id)) ? { ...c, reviewedAt: now, reviewedById: ctx().userId ?? null } : c));
    const reviewed = list.filter((c, i) => c.reviewedAt !== ((row.mergeConflicts ?? []) as MergeConflict[])[i]?.reviewedAt).map((c) => c.id);
    await this.prisma.db.businessFiscalProfile.update({ where: { merchantId: requireMerchantId() }, data: { mergeConflicts: list as never } });
    if (reviewed.length) await this.audit.log('fiscal.conflicts_reviewed', 'BusinessFiscalProfile', requireMerchantId(), null, { ids: reviewed });
    return this.conflicts();
  }

  // ───────────── Escritura ─────────────

  /** `PUT /fiscal/business` (y los formularios anteriores de los módulos, que llegan aquí). Auditado por campo. */
  async updateBusiness(body: unknown, source: FiscalSource | string = 'USER') {
    const dto = fiscalBusinessSchema.parse(body);
    await this.patchBusiness(dto as Record<string, unknown>, source);
    await this.syncRutStep();
    return this.businessView();
  }

  /**
   * Habilitación de facturación electrónica: con el emisor completo (misma regla que el formulario anterior de
   * Facturación: el emisor valida contra `fiscalPartySchema`) el paso «RUT» queda hecho.
   */
  private async syncRutStep() {
    const party = this.einvoicingParty(await this.business());
    if (party && fiscalPartySchema.safeParse(party).success) await markRutDone(this.prisma);
  }

  /** Cambia datos del negocio ya validados. Normaliza NIT/DV, régimen SIMPLE ↔ O-47 y agentes de ReteIVA. */
  async patchBusiness(input: Record<string, unknown>, source: FiscalSource | string = 'USER') {
    const before = await this.ensure();
    const data: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input)) if (v !== undefined) data[k] = v;
    const idType = (data.idType !== undefined ? data.idType : before.idType) as string | null;
    const nit = (data.nit !== undefined ? data.nit : before.nit) as string | null;
    const isNit = (idType ?? (nit && /^\d+$/.test(nit) ? 'NIT' : null)) === 'NIT';
    if (data.nit !== undefined || data.idType !== undefined || data.dv !== undefined) {
      if (nit && isNit) {
        if (!/^\d{5,15}$/.test(nit)) throw new BadRequestException({ message: 'El NIT debe tener solo dígitos (sin DV)', code: 'INVALID_NIT' });
        const dv = nitCheckDigit(nit);
        if (typeof data.dv === 'number' && data.dv !== dv) throw new BadRequestException({ message: 'El dígito de verificación no coincide con el NIT', code: 'INVALID_DV' });
        data.dv = dv;
        if (!idType) data.idType = 'NIT';
      } else if (data.dv === undefined || !isNit) data.dv = null;
    }
    let resp = data.responsibilities !== undefined ? sortedResp(data.responsibilities) : [...(before.responsibilities ?? [])];
    const regime = (data.taxRegime !== undefined ? data.taxRegime : before.taxRegime) as string | null;
    if (data.taxRegime !== undefined || data.responsibilities !== undefined) {
      if (regime === 'SIMPLE' && !resp.includes('O-47')) resp.push('O-47');
      if (regime !== 'SIMPLE') resp = resp.filter((r) => r !== 'O-47');
      if (resp.length > 1) resp = resp.filter((r) => r !== 'R-99-PN');
      data.responsibilities = resp.sort();
    }
    if (data.taxRegime !== undefined && data.taxRegime !== 'SIMPLE' && data.simpleGroup === undefined) data.simpleGroup = null;
    if (data.reteIvaAgent === false) data.reteIvaAgentType = null;
    if (data.cityCode && data.cityName === undefined) data.cityName = MUNICIPALITIES.find((m) => m.code === data.cityCode)?.name ?? before.cityName;
    const changed = Object.keys(data).filter((k) => !same((before as Record<string, unknown>)[k], data[k]));
    if (!changed.length) return before;
    const sources = { ...((before.sources ?? {}) as Record<string, string>) };
    for (const k of changed) sources[k] = String(source);
    const after = await this.prisma.db.businessFiscalProfile.update({ where: { merchantId: requireMerchantId() }, data: { ...Object.fromEntries(changed.map((k) => [k, data[k]])), sources } as never });
    await this.audit.log(
      'fiscal.business_update',
      'BusinessFiscalProfile',
      requireMerchantId(),
      Object.fromEntries(changed.map((k) => [k, (before as Record<string, unknown>)[k] ?? null])),
      { ...Object.fromEntries(changed.map((k) => [k, data[k]])), source },
    );
    return after;
  }

  /** `PUT /fiscal/locations/:id`: datos fiscales de una sede. Auditado. */
  async updateLocation(locationId: string, body: unknown, source: FiscalSource | string = 'USER') {
    const dto = fiscalLocationSchema.parse(body);
    await this.patchLocation(locationId, dto as Record<string, unknown>, source);
    return this.location(locationId);
  }

  async patchLocation(locationId: string, input: Record<string, unknown>, source: FiscalSource | string = 'USER') {
    await this.ensure();
    const loc = await this.prisma.db.location.findFirst({ where: { id: locationId, deletedAt: null }, select: { id: true } });
    if (!loc) throw new NotFoundException({ message: FISCAL_MESSAGES.NOT_FOUND_LOCATION, code: 'LOCATION_NOT_FOUND' });
    const before = await this.prisma.db.locationFiscalProfile.findFirst({ where: { locationId } });
    const data: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input)) if (v !== undefined) data[k] = v;
    if (data.icaRateOverridePerMil === null) data.icaRateSource = null;
    if (data.icaRateOverridePerMil !== undefined && data.icaRateOverridePerMil !== null) {
      if (!data.icaRateSource && !before?.icaRateSource) throw new BadRequestException({ message: 'Indica de dónde sale la tarifa (acuerdo municipal o concepto de tu contador)', code: 'ICA_RATE_SOURCE_REQUIRED' });
      data.icaRateOverridePerMil = new Prisma.Decimal(data.icaRateOverridePerMil as number);
    }
    if (data.icaRegime !== undefined || data.icaPeriodicity !== undefined) Object.assign(data, { confirmedAt: new Date(), confirmedById: ctx().userId ?? null });
    // La primera sede con municipio queda como principal (recibe los ingresos sin sede).
    if (data.isMain === undefined && data.cityCode && !before?.isMain) {
      const main = await this.prisma.db.locationFiscalProfile.count({ where: { isMain: true, cityCode: { not: null } } });
      if (!main) data.isMain = true;
    }
    const plain = (v: unknown) => (v instanceof Prisma.Decimal ? Number(v) : v);
    const changed = Object.keys(data).filter((k) => !same(plain((before as Record<string, unknown> | null)?.[k] ?? null), plain(data[k])));
    if (!changed.length && before) return before;
    const row = await this.prisma.tx(async (tx) => {
      if (data.isMain === true) await tx.locationFiscalProfile.updateMany({ where: { isMain: true, locationId: { not: locationId } }, data: { isMain: false } });
      return tx.locationFiscalProfile.upsert({ where: { locationId }, create: { locationId, ...data } as never, update: data as never });
    });
    await this.audit.log(
      'fiscal.location_update',
      'LocationFiscalProfile',
      locationId,
      before ? Object.fromEntries(changed.map((k) => [k, plain((before as Record<string, unknown>)[k]) ?? null])) : null,
      { ...Object.fromEntries(changed.map((k) => [k, plain(data[k])])), source },
    );
    return row;
  }

  /** El asistente fiscal se ofrece una sola vez y lo reutilizan todos los módulos. */
  async completeWizard() {
    await this.ensure();
    const at = new Date();
    await this.prisma.db.businessFiscalProfile.update({ where: { merchantId: requireMerchantId() }, data: { wizardCompletedAt: at, wizardCompletedById: ctx().userId ?? null } });
    await this.audit.log('fiscal.wizard_completed', 'BusinessFiscalProfile', requireMerchantId(), null, { completedAt: at.toISOString() });
    await this.syncRutStep();
    return this.businessView();
  }

  // ───────────── Periodicidad del IVA (antes en Impuestos) ─────────────

  /** Ingresos brutos de un año según la contabilidad (cuentas 41 sin 4175 devoluciones). */
  async grossIncome(year: number) {
    const m = requireMerchantId();
    const gte = dayStart(`${year}-01-01`);
    const lt = dayStart(`${year + 1}-01-01`);
    const [[row], settings] = await Promise.all([
      this.prisma.tx((tx) =>
        tx.$queryRaw<Array<{ t: bigint | null }>>`
          SELECT coalesce(sum(e.credit - e.debit), 0)::bigint AS t
          FROM "AccountingEntry" e JOIN "AccountingVoucher" v ON v.id = e."voucherId" JOIN "AccountingAccount" a ON a.id = e."accountId"
          WHERE e."merchantId" = ${m}::uuid AND v.status = 'POSTED' AND e.date >= ${gte} AND e.date < ${lt}
            AND a.code LIKE '41%' AND a.code NOT LIKE '4175%'`,
      ),
      this.prisma.db.accountingSettings.findFirst({ select: { startDate: true } }),
    ]);
    const complete = !!settings?.startDate && settings.startDate <= gte;
    return { year, amount: Number(row?.t ?? 0), complete };
  }

  /** Periodicidad sugerida para un año: ingresos del año anterior vs. umbral (UVT del año anterior). */
  async suggestion(yearParam?: number, override?: number): Promise<PeriodicitySuggestion & { year: number; uvt: number | null; thresholdUvt: number | null; incomeComplete: boolean; incomeSource: 'ACCOUNTING' | 'ACCOUNTANT'; verified: boolean }> {
    const year = yearParam ?? Number(new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 4));
    const [cfg, uvt, income, b] = await Promise.all([this.params.yearConfig(year), this.params.uvt(year - 1), this.grossIncome(year - 1), this.business()]);
    const gran = b.granContribuyente;
    const thresholdUvt = cfg?.ivaBimonthlyThresholdUvt ?? null;
    const grossIncomePrevYear = override ?? income.amount;
    const s = thresholdUvt && uvt ? suggestIvaPeriodicity({ grossIncomePrevYear, uvtPrevYear: uvt, thresholdUvt, granContribuyente: gran }) : ({ periodicity: gran ? 'BIMESTRAL' : 'CUATRIMESTRAL', reason: 'Faltan la UVT o el umbral del año: se sugiere según si eres gran contribuyente. Confírmalo con tu contador.', thresholdPesos: 0, grossIncome: grossIncomePrevYear } as PeriodicitySuggestion);
    return { ...s, year, uvt, thresholdUvt, incomeComplete: override !== undefined || income.complete, incomeSource: override !== undefined ? 'ACCOUNTANT' : 'ACCOUNTING', verified: !!cfg?.verified };
  }

  /** El contador confirma (o cambia) la periodicidad del IVA. Auditado con la base del cálculo. */
  async confirmPeriodicity(body: unknown, action = 'fiscal.periodicity') {
    const dto = periodicityConfirmSchema.parse(body);
    const s = await this.suggestion(dto.year, dto.previousYearGrossIncome);
    const before = await this.ensure();
    const basis = { suggested: s.periodicity, grossIncome: s.grossIncome, uvt: s.uvt, thresholdUvt: s.thresholdUvt, thresholdPesos: s.thresholdPesos, incomeSource: s.incomeSource, reason: dto.reason ?? null, suggestionReason: s.reason } as Prisma.InputJsonValue;
    const data = { ivaPeriodicity: dto.periodicity, periodicityYear: s.year, periodicityConfirmedAt: new Date(), periodicityConfirmedById: ctx().userId ?? null, periodicityBasis: basis };
    await this.prisma.db.businessFiscalProfile.update({ where: { merchantId: requireMerchantId() }, data: { ...data, sources: { ...((before.sources ?? {}) as Record<string, string>), ivaPeriodicity: 'USER' } } });
    await this.audit.log(action, 'BusinessFiscalProfile', requireMerchantId(), { ivaPeriodicity: before.ivaPeriodicity, periodicityYear: before.periodicityYear }, { ...data, differsFromSuggestion: dto.periodicity !== s.periodicity });
    return { periodicity: dto.periodicity, year: s.year, suggestion: s };
  }

  // ───────────── Actividades CIIU ─────────────

  /** Actividades (CIIU o códigos municipales) de los municipios cargados, con la tarifa si se indica la ciudad. */
  async ciiu(q?: string, cityCode?: string, year?: number) {
    const y = year ?? Number(new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 4));
    const cities = cityCode && /^\d{5}$/.test(cityCode) ? [cityCode] : (await this.params.municipalities(y)).map((c) => c.cityCode);
    const norm = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
    const term = norm(q ?? '');
    const out = new Map<string, { code: string; label: string; perMil: number | null; cityCode: string | null; residual: boolean; verified: boolean }>();
    for (const c of cities) {
      const cfg = await this.params.municipal(c, y);
      if (!cfg) continue;
      for (const a of cfg.ica.activities) {
        if (a.residual && !cityCode) continue;
        if (term && !a.code.toLowerCase().startsWith(term) && !norm(a.label).includes(term)) continue;
        const key = cityCode ? `${a.code}|${a.from ?? ''}` : a.code;
        if (!out.has(key)) out.set(key, { code: a.code, label: a.label, perMil: cityCode ? a.perMil : null, cityCode: cityCode ?? null, residual: !!a.residual, verified: a.verified });
      }
    }
    return [...out.values()].sort((a, b) => Number(a.residual) - Number(b.residual) || a.code.localeCompare(b.code)).slice(0, 100);
  }
}
