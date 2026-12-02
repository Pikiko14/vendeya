import {
  formatCOP,
  ICA_GROUPS,
  plasticBagTax,
  SIMPLE_GROUPS,
  TAX_B_MESSAGES,
  taxPeriodFor,
  type DeclarationStatus,
  type IcaGroup,
  type IcaPeriodicity,
  type IcaRegimeKey,
  type MunicipalTaxConfig,
  type SimpleGroup,
  type TaxEstablishmentInput,
  type TaxProfileBInput,
} from '@vendeya/shared';
import { http } from '@/lib/api';
import { downloadFile } from '@/lib/download';
import { todayISO, type DeclarationBrief, type FormDraft, type TaxLinks } from './api';

/**
 * Impuestos parte B — ICA y ReteICA por municipio, impuesto al consumo (310), bolsas plásticas y Régimen SIMPLE
 * (2593 / 260). Contrato `impuestos-api-B.md` (base `/api/taxes`, pesos enteros, mismos roles y plan que la parte A).
 */

// ───────────────────────── Tipos del contrato ─────────────────────────

export type TaxRegime = 'ORDINARIO' | 'SIMPLE';

export interface TaxProfileB {
  year: number;
  taxRegime: TaxRegime;
  simpleGroup: SimpleGroup | null;
  simpleGroupLabel?: string | null;
  /** Efectivo: lo confirmado o la sugerencia (si vende productos con INC del 8 %). */
  incResponsible: boolean;
  incResponsibleConfirmed: boolean;
  incFranchise: boolean;
  plasticBagsEnabled: boolean;
  sellsIncProducts: boolean;
  prevYearIncome: { year: number; amount: number; complete: boolean; source: 'ACCOUNTING' | 'ACCOUNTANT' };
  incSuggestion: { responsible: boolean; reason: string; thresholdPesos: number | null; thresholdUvt: number };
  simple: { exemptFromAnticipos: boolean; exemptUpToUvt: number; thresholdPesos: number | null; groups?: Record<string, { label: string; article: string }> };
  bagRate: { year: number; rate: number | null; verified: boolean; source?: string | null };
  notices: string[];
}

export interface CityRow {
  cityCode: string;
  year: number;
  name: string;
  department: string;
  researched: boolean;
  verified: boolean;
  activities: number;
  calendarEntries: number;
  reteIca: { mode: 'FLAT' | 'ACTIVITY'; flatPerMil?: number | null; periodicity: 'BIMESTRAL' | 'MENSUAL' } | null;
  source?: string | null;
  notes?: string | null;
  updatedAt?: string | null;
}

export interface EstablishmentRate {
  perMil: number;
  code: string;
  label: string;
  residual: boolean;
  verified: boolean;
  source?: string | null;
  note?: string | null;
}

export interface RegimeSuggestion {
  regime: IcaRegimeKey;
  periodicity: IcaPeriodicity;
  files: boolean;
  reason: string;
  fixedAnnual?: number | null;
  verified: boolean;
}

export interface Establishment {
  id: string;
  locationId: string | null;
  location: { id: string; name: string; city: string | null } | null;
  name: string;
  cityCode: string;
  cityName: string;
  cityLoaded: boolean;
  cityVerified: boolean;
  ciiu: string | null;
  activityLabel: string | null;
  icaGroup: IcaGroup | null;
  isMain: boolean;
  hasAvisos: boolean;
  bomberil: boolean | null;
  active: boolean;
  rate: EstablishmentRate | null;
  rateMessage: string | null;
  icaRegime: IcaRegimeKey | null;
  icaPeriodicity: IcaPeriodicity | null;
  confirmed: boolean;
  confirmedAt: string | null;
  suggestion: RegimeSuggestion;
  effective: { regime: IcaRegimeKey; periodicity: IcaPeriodicity; files: boolean };
  /** Datos fiscales unificados: tarifa propia de la sede (por mil), si vende con impuesto al consumo y dónde se edita. */
  rateOverride?: { perMil: number; source: string | null } | number | null;
  sellsWithInc?: boolean;
  editUrl?: string | null;
}

export interface Municipality {
  code: string;
  name: string;
  department: string;
}

export interface EstablishmentsView {
  year: number;
  attribution: string;
  municipalities: Municipality[];
  unassignedLocations: { id: string; name: string; city: string | null; suggestedCityCode: string | null }[];
  establishments: Establishment[];
}

export interface IcaEstablishmentLine {
  establishmentId: string;
  name: string;
  locationId: string | null;
  ciiu: string | null;
  isMain: boolean;
  avisos: boolean;
  income: number;
  returns: number;
  base: number;
  rate: Omit<EstablishmentRate, 'note'> | null;
}

export interface IcaLiquidation {
  obligation: 'ICA';
  jurisdiction: string;
  jurisdictionName: string;
  period: string;
  label: string;
  from: string;
  to: string;
  periodicity: IcaPeriodicity;
  matchesProfile: boolean;
  regime: { key: IcaRegimeKey; files: boolean; confirmed: boolean; suggestion: RegimeSuggestion };
  required: boolean;
  ended: boolean;
  estimated: boolean;
  estimatedNote?: string | null;
  dueDate: string | null;
  dueDateVerified?: boolean;
  calendarMessage: string | null;
  city: { loaded: boolean; verified: boolean; source: string | null; notes: string | null };
  totals: { base: number; ica: number; avisos: number; bomberil: number; totalCargo: number; retenciones: number; previousBalance: number; toPay: number; saldoAFavor: number };
  result: { toPay: number; saldoAFavor: number };
  values: Record<string, number>;
  bomberil: { pct: number | null; applies: boolean };
  establishments: IcaEstablishmentLine[];
  attribution: { explanation: string; unassignedIncome: number; notAttributed: number };
  reteIcaSuffered: { thirdPartyId: string | null; amount: number }[];
  previousBalance: { period: string | null; amount: number; source: 'DECLARATION' | 'NONE' };
  form: FormDraft | null;
  messages: string[];
  declaration: DeclarationBrief | null;
  disclaimer: string;
}

export interface ReteIcaRule {
  ok: boolean;
  message: string;
  suggestedPerMil: number | null;
  mode: 'FLAT' | 'ACTIVITY' | null;
  flatPerMil: number | null;
  minBaseUvt: number | null;
  agents: string | null;
  verified: boolean;
  source: string | null;
  merchantPerMil: number;
}

export interface ReteIcaLiquidation {
  obligation: 'RETEICA';
  jurisdiction: string;
  jurisdictionName: string;
  period: string;
  label: string;
  from: string;
  to: string;
  periodicity: 'BIMESTRAL' | 'MENSUAL';
  agent: boolean;
  required: boolean;
  ended: boolean;
  estimated: boolean;
  estimatedNote?: string | null;
  dueDate: string | null;
  dueDateVerified?: boolean;
  calendarMessage: string | null;
  rule: ReteIcaRule;
  totals: { base: number; practiced: number; annulled: number; total: number };
  result: { toPay: number };
  values: Record<string, number>;
  details: { kind: 'RETEICA'; label: string; base: number; rate: number | null; amount: number; annulled?: boolean; voucherId: string; voucher: string; date: string; thirdPartyId: string | null; thirdPartyName: string | null; links?: TaxLinks }[];
  liabilities: { accountId: string; thirdPartyId: string | null; amount: number }[];
  reconciliation: { ledger: number; liquidation: number; unexplained: number; balanced: boolean };
  form: FormDraft | null;
  messages: string[];
  declaration: DeclarationBrief | null;
  disclaimer: string;
}

export interface AlignResult {
  cityCode: string;
  cityName: string;
  reteIcaPerMil: number;
  reteIcaMinGoodsUvt: number;
  reteIcaMinServicesUvt: number;
  source: string | null;
}

export interface IncDetail {
  voucherId: string;
  voucher: string;
  date: string;
  description: string;
  sourceType?: string | null;
  sourceId?: string | null;
  reversal?: boolean;
  inc: number;
  bagsTax: number;
  base: number;
  bags: number;
  documentInc?: number | null;
  difference?: number | null;
  warnings?: string[];
  links?: TaxLinks;
}

export interface IncLiquidation {
  obligation: 'INC';
  period: string;
  label: string;
  from: string;
  to: string;
  responsible: boolean;
  plasticBagsEnabled: boolean;
  taxRegime: TaxRegime;
  required: boolean;
  ended: boolean;
  estimated: boolean;
  estimatedNote?: string | null;
  dueDate: string | null;
  dueDateVerified?: boolean;
  totals: { base: number; inc: number; incLedger: number; bags: number; bagRate: number | null; bagsTax: number; bagsComputed: number; total: number };
  result: { toPay: number };
  values: Record<string, number>;
  form: FormDraft | null;
  details: IncDetail[];
  reconciliation: { ledger: { inc: number; bags: number }; liquidation: { inc: number; bags: number }; documentDifferences: { voucherId: string; voucher: string; description: string; document: number; ledger: number; difference: number; links?: TaxLinks }[]; balanced: boolean };
  messages: string[];
  declaration: DeclarationBrief | null;
  profile?: { nit: string | null; dv: string | number | null; name: string };
  disclaimer: string;
}

export interface SimpleAnticipo {
  obligation: 'SIMPLE_ANTICIPO';
  period: string;
  label: string;
  from: string;
  to: string;
  taxRegime: TaxRegime;
  group: SimpleGroup | null;
  groupLabel: string | null;
  exempt: boolean;
  required: boolean;
  ended: boolean;
  estimated: boolean;
  estimatedNote?: string | null;
  dueDate: string | null;
  dueDateVerified?: boolean;
  totals: { income: number; incomeUvt: number; uvt: number | null; ratePct: number | null; range: { fromUvt: number; toUvt: number | null; verified: boolean } | null; simple: number; icaTotal: number; national: number; inc: number; total: number };
  ica: { cityCode: string; name: string; income: number; perMil: number | null; amount: number }[];
  result: { toPay: number };
  values: Record<string, number>;
  form: FormDraft | null;
  messages: string[];
  declaration: DeclarationBrief | null;
  disclaimer: string;
}

export interface SimpleAnnual {
  obligation: 'SIMPLE_ANUAL';
  period: string;
  label: string;
  from: string;
  to: string;
  taxRegime: TaxRegime;
  group: SimpleGroup | null;
  groupLabel: string | null;
  required: boolean;
  ended: boolean;
  estimated: boolean;
  estimatedNote?: string | null;
  dueDate: string | null;
  dueDateVerified?: boolean;
  totals: { income: number; incomeUvt: number; uvt: number | null; ratePct: number | null; simple: number; inc: number; total: number; anticipos: number; toPay: number; saldoAFavor: number };
  anticipos: { period: string; status: DeclarationStatus; amount: number }[];
  result: { toPay: number; saldoAFavor: number };
  values: Record<string, number>;
  form: FormDraft | null;
  messages: string[];
  declaration: DeclarationBrief | null;
  disclaimer: string;
}

export type SimpleLiquidation = SimpleAnticipo | SimpleAnnual;

// ───────────────────────── Llamadas ─────────────────────────

const T = '/taxes';
const enc = encodeURIComponent;
const yearParams = (year?: number) => (year ? { params: { year } } : undefined);

export const taxesBApi = {
  profileB: (year?: number) => (year ? http.get<TaxProfileB>(`${T}/profile/b`, yearParams(year)) : http.get<TaxProfileB>(`${T}/profile/b`)),
  saveProfileB: (b: TaxProfileBInput) => http.put<TaxProfileB>(`${T}/profile/b`, b),
  cities: (year?: number) => (year ? http.get<CityRow[]>(`${T}/cities`, yearParams(year)) : http.get<CityRow[]>(`${T}/cities`)),
  city: (cityCode: string, year?: number) => (year ? http.get<MunicipalTaxConfig>(`${T}/cities/${enc(cityCode)}`, yearParams(year)) : http.get<MunicipalTaxConfig>(`${T}/cities/${enc(cityCode)}`)),
  establishments: (year?: number) => (year ? http.get<EstablishmentsView>(`${T}/establishments`, yearParams(year)) : http.get<EstablishmentsView>(`${T}/establishments`)),
  createEstablishment: (b: TaxEstablishmentInput) => http.post<Establishment>(`${T}/establishments`, b),
  updateEstablishment: (id: string, b: Partial<TaxEstablishmentInput>) => http.put<Establishment>(`${T}/establishments/${enc(id)}`, b),
  syncEstablishments: () => http.post<{ created: number; skipped: { locationId: string; name: string; city: string | null; reason: string }[]; establishments: Establishment[] }>(`${T}/establishments/sync`, {}),
  ica: (cityCode: string, period: string) => http.get<IcaLiquidation>(`${T}/ica/${enc(cityCode)}/${enc(period)}`),
  reteica: (cityCode: string, period: string) => http.get<ReteIcaLiquidation>(`${T}/reteica/${enc(cityCode)}/${enc(period)}`),
  alignReteIca: (cityCode: string) => http.post<AlignResult>(`${T}/reteica/${enc(cityCode)}/align`, {}),
  inc: (period: string) => http.get<IncLiquidation>(`${T}/inc/${enc(period)}`),
  simple: (period: string) => http.get<SimpleLiquidation>(`${T}/simple/${enc(period)}`),

  downloadIca: (cityCode: string, period: string) => downloadFile(`${T}/ica/${enc(cityCode)}/${enc(period)}`, `ica-${cityCode}-${period}.pdf`, { format: 'pdf' }),
  downloadReteIca: (cityCode: string, period: string) => downloadFile(`${T}/reteica/${enc(cityCode)}/${enc(period)}`, `reteica-${cityCode}-${period}.pdf`, { format: 'pdf' }),
  downloadInc: (period: string) => downloadFile(`${T}/inc/${enc(period)}`, `consumo-formulario-310-${period}.pdf`, { format: 'pdf' }),
  downloadSimple: (period: string) => downloadFile(`${T}/simple/${enc(period)}`, `simple-${/^\d{4}$/.test(period) ? '260' : '2593'}-${period}.pdf`, { format: 'pdf' }),
};

// ───────────────────────── Textos y ayudas ─────────────────────────

/** Etiqueta de los datos que no se han confirmado contra la norma oficial. */
export const UNVERIFIED_LABEL = 'Por validar con tu contador';

export const ICA_REGIME_LABELS: Record<IcaRegimeKey, { friendly: string; technical: string }> = {
  COMUN: { friendly: 'Declaras ICA', technical: 'Régimen común' },
  SIMPLIFICADO: { friendly: 'Régimen simplificado', technical: 'Régimen simplificado' },
  PREFERENCIAL: { friendly: 'Cuota fija (régimen preferencial)', technical: 'Régimen preferencial' },
  NO_DECLARANTE: { friendly: 'No declaras (solo te retienen)', technical: 'No declarante' },
};

export const ICA_GROUP_OPTIONS = (Object.keys(ICA_GROUPS) as IcaGroup[]).map((k) => ({ value: k, label: ICA_GROUPS[k] }));
export const SIMPLE_GROUP_OPTIONS = (Object.keys(SIMPLE_GROUPS) as SimpleGroup[]).map((k) => ({ value: k, label: `Grupo ${k} · ${SIMPLE_GROUPS[k].label}` }));

/** Lo que no presentas en el Régimen SIMPLE (y por qué), en lenguaje sencillo. */
export const SIMPLE_HIDDEN: { key: string; title: string; text: string }[] = [
  { key: 'RETENCION', title: 'Retención en la fuente (formulario 350)', text: TAX_B_MESSAGES.SIMPLE_NO_RETENTION },
  { key: 'ICA', title: 'Declaración de ICA en cada ciudad', text: TAX_B_MESSAGES.SIMPLE_NO_ICA },
  { key: 'INC', title: 'Impuesto al consumo de comidas y bebidas en el 310', text: 'El impuesto al consumo de restaurantes y bares se suma al anticipo del SIMPLE (formulario 2593). Las bolsas plásticas sí se siguen declarando en el 310.' },
  { key: 'IVA', title: 'IVA cada dos o cuatro meses', text: TAX_B_MESSAGES.SIMPLE_IVA_ANNUAL },
];

/** «12 × $73 = $876»: texto del impuesto de bolsas. */
export function bagsText(count: number, rate: number | null | undefined): string {
  if (!rate) return `${count} bolsa${count === 1 ? '' : 's'} (falta la tarifa del año)`;
  return `${count.toLocaleString('es-CO')} × ${formatCOP(rate)} = ${formatCOP(plasticBagTax(count, rate))}`;
}

// ───────────────────────── Periodos ─────────────────────────

/** Bimestre que contiene hoy (INC, bolsas y anticipo SIMPLE). */
export const currentBimester = (today = todayISO()) => taxPeriodFor('INC', today);

/** Periodo de ICA por defecto: bimestre actual o, si la ciudad es anual, el año anterior (el que toca declarar). */
export function defaultIcaPeriod(periodicity: IcaPeriodicity | null | undefined, today = todayISO(), startDate?: string | null): string {
  if (periodicity !== 'ANUAL') return taxPeriodFor('ICA', today, 'BIMESTRAL');
  // Anual: el año anterior (el que se declara este año), salvo que sea anterior a cuando empezó en VendeYa.
  const prev = Number(today.slice(0, 4)) - 1;
  return startDate && startDate > `${prev}-12-31` ? String(prev + 1) : String(prev);
}

/** Periodo de ReteICA por defecto (bimestral o mensual según la ciudad). */
export const defaultReteIcaPeriod = (periodicity: 'BIMESTRAL' | 'MENSUAL' | null | undefined, today = todayISO()) => taxPeriodFor('RETEICA', today, periodicity ?? 'BIMESTRAL');

/** Ciudades (código → nombre) que tienen establecimientos activos, la principal primero. */
export function establishmentCities(list: Establishment[]): { code: string; name: string; periodicity: IcaPeriodicity; loaded: boolean; verified: boolean }[] {
  const out: { code: string; name: string; periodicity: IcaPeriodicity; loaded: boolean; verified: boolean }[] = [];
  const sorted = [...list].filter((e) => e.active).sort((a, b) => Number(b.isMain) - Number(a.isMain));
  for (const e of sorted) {
    if (out.some((c) => c.code === e.cityCode)) continue;
    out.push({ code: e.cityCode, name: e.cityName, periodicity: e.effective.periodicity, loaded: e.cityLoaded, verified: e.cityVerified });
  }
  return out;
}

// ───────────────────────── Formularios del perfil parte B ─────────────────────────

export interface ProfileBForm {
  taxRegime: TaxRegime;
  simpleGroup: SimpleGroup | null;
  /** null = según la sugerencia. */
  incResponsible: boolean | null;
  incFranchise: boolean;
  plasticBagsEnabled: boolean;
  prevYearIncome: number | null;
}

export function profileBForm(p: TaxProfileB): ProfileBForm {
  return {
    taxRegime: p.taxRegime ?? 'ORDINARIO',
    simpleGroup: p.simpleGroup ?? null,
    incResponsible: p.incResponsibleConfirmed ? p.incResponsible : null,
    incFranchise: !!p.incFranchise,
    plasticBagsEnabled: !!p.plasticBagsEnabled,
    prevYearIncome: p.prevYearIncome?.source === 'ACCOUNTANT' ? p.prevYearIncome.amount : null,
  };
}

export function profileBErrors(f: ProfileBForm): Partial<Record<keyof ProfileBForm, string>> {
  const e: Partial<Record<keyof ProfileBForm, string>> = {};
  if (f.taxRegime === 'SIMPLE' && !f.simpleGroup) e.simpleGroup = 'Elige la actividad del SIMPLE (grupo del art. 908)';
  if (f.prevYearIncome !== null && (!Number.isInteger(f.prevYearIncome) || f.prevYearIncome < 0)) e.prevYearIncome = 'Usa pesos enteros, sin decimales';
  return e;
}

export function profileBPayload(f: ProfileBForm, incomeYear: number | null): TaxProfileBInput {
  return {
    taxRegime: f.taxRegime,
    simpleGroup: f.taxRegime === 'SIMPLE' ? f.simpleGroup : null,
    incResponsible: f.incResponsible,
    incFranchise: f.incFranchise,
    plasticBagsEnabled: f.plasticBagsEnabled,
    ...(f.prevYearIncome !== null && incomeYear ? { prevYearIncome: { year: incomeYear, amount: f.prevYearIncome } } : {}),
  };
}

/**
 * Lo único que se edita en Impuestos de la parte B: los ingresos del año anterior escritos por el contador. Régimen,
 * grupo SIMPLE, impuesto al consumo, franquicia y bolsas son datos fiscales (Configuración › Datos fiscales).
 */
export function prevYearIncomePayload(amount: number | null, incomeYear: number | null): TaxProfileBInput | null {
  return amount !== null && incomeYear ? { prevYearIncome: { year: incomeYear, amount } } : null;
}

// ───────────────────────── Formulario de establecimiento ─────────────────────────

export interface EstablishmentForm {
  locationId: string | null;
  name: string;
  cityCode: string;
  ciiu: string;
  activityLabel: string;
  icaGroup: IcaGroup | null;
  isMain: boolean;
  hasAvisos: boolean;
  /** 'AUTO' = según el umbral de la ciudad. */
  bomberil: 'AUTO' | 'YES' | 'NO';
  /** El contador confirmó el régimen y la periodicidad de ICA en esta ciudad. */
  confirm: boolean;
  icaRegime: IcaRegimeKey | null;
  icaPeriodicity: IcaPeriodicity | null;
  active: boolean;
}

export function emptyEstablishmentForm(over: Partial<EstablishmentForm> = {}): EstablishmentForm {
  return { locationId: null, name: '', cityCode: '', ciiu: '', activityLabel: '', icaGroup: null, isMain: false, hasAvisos: false, bomberil: 'AUTO', confirm: false, icaRegime: null, icaPeriodicity: null, active: true, ...over };
}

export function establishmentForm(e: Establishment): EstablishmentForm {
  return {
    locationId: e.locationId,
    name: e.name,
    cityCode: e.cityCode,
    ciiu: e.ciiu ?? '',
    activityLabel: e.activityLabel ?? '',
    icaGroup: e.icaGroup,
    isMain: e.isMain,
    hasAvisos: e.hasAvisos,
    bomberil: e.bomberil === null || e.bomberil === undefined ? 'AUTO' : e.bomberil ? 'YES' : 'NO',
    confirm: e.confirmed,
    icaRegime: e.icaRegime ?? e.suggestion?.regime ?? null,
    icaPeriodicity: e.icaPeriodicity ?? e.suggestion?.periodicity ?? null,
    active: e.active,
  };
}

const unsafe = (v: string) => /[<>]/.test(v);

export function establishmentErrors(f: EstablishmentForm): Partial<Record<keyof EstablishmentForm, string>> {
  const e: Partial<Record<keyof EstablishmentForm, string>> = {};
  if (!f.name.trim()) e.name = 'Escribe el nombre del establecimiento';
  else if (f.name.trim().length > 120 || unsafe(f.name)) e.name = 'Máximo 120 caracteres, sin < ni >';
  if (!/^\d{5}$/.test(f.cityCode)) e.cityCode = 'Elige la ciudad';
  if (f.ciiu.trim() && !/^[0-9A-Z]{3,6}$/i.test(f.ciiu.trim())) e.ciiu = 'Código de actividad de 3 a 6 caracteres (p. ej. 4771)';
  if (f.activityLabel.length > 200 || unsafe(f.activityLabel)) e.activityLabel = 'Máximo 200 caracteres, sin < ni >';
  if (f.confirm && (!f.icaRegime || !f.icaPeriodicity)) e.icaRegime = 'Elige el régimen y la periodicidad que confirmó tu contador';
  return e;
}

/** Cuerpo de `POST/PUT /taxes/establishments`: el régimen y la periodicidad solo van si el contador los confirmó. */
export function establishmentPayload(f: EstablishmentForm, opts: { edit?: boolean } = {}): TaxEstablishmentInput {
  const ciiu = f.ciiu.trim().toUpperCase();
  return {
    locationId: f.locationId,
    name: f.name.trim(),
    cityCode: f.cityCode,
    ciiu: ciiu || null,
    activityLabel: f.activityLabel.trim() || null,
    icaGroup: f.icaGroup,
    isMain: f.isMain,
    hasAvisos: f.hasAvisos,
    bomberil: f.bomberil === 'AUTO' ? null : f.bomberil === 'YES',
    ...(f.confirm ? { icaRegime: f.icaRegime, icaPeriodicity: f.icaPeriodicity } : opts.edit ? { icaRegime: null, icaPeriodicity: null } : {}),
    ...(opts.edit ? { active: f.active } : {}),
  };
}
