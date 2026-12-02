import {
  ACCOUNTING_BUSINESS_TYPES,
  ACCOUNTING_FRAMEWORKS,
  fiscalBusinessSchema,
  fiscalLocationSchema,
  FISCAL_RESPONSIBILITIES,
  nitCheckDigit,
  type AccountingBusinessType,
  type AccountingFramework,
  type FiscalMissingItem,
  type FiscalModule,
  type FiscalResponsibility,
  type IdType,
  type IvaPeriodicity,
  type ReteIvaAgentType,
  type Role,
  type SimpleGroup,
} from '@vendeya/shared';
import type { RouteLocationRaw } from 'vue-router';
import { http } from '@/lib/api';

/**
 * Datos fiscales unificados (una sola fuente de verdad para Facturación, Contabilidad, Impuestos, Compras y el POS).
 * Se editan solo en Configuración › Datos fiscales (negocio) y Configuración › Sedes (cada sede).
 */

// ───────────────────────── Roles ─────────────────────────

/** Editan los datos fiscales (negocio y sección fiscal de las sedes). */
export const FISCAL_EDITORS: Role[] = ['OWNER', 'ADMIN', 'ACCOUNTANT'];
/** Ven las páginas fiscales de Configuración (solo lectura salvo los editores). */
export const FISCAL_VIEWERS: Role[] = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'READONLY'];

export type FiscalAccess = 'edit' | 'view' | 'hidden';
export function fiscalAccess(role: Role | null | undefined): FiscalAccess {
  if (!role || !FISCAL_VIEWERS.includes(role)) return 'hidden';
  return FISCAL_EDITORS.includes(role) ? 'edit' : 'view';
}

// ───────────────────────── Contrato ─────────────────────────

export type FiscalSource = 'EINVOICING' | 'TAXES' | 'ACCOUNTING' | 'PURCHASES' | 'USER' | 'MERCHANT' | string;

export interface PeriodicityBasis {
  suggested: IvaPeriodicity;
  grossIncome: number;
  uvt: number | null;
  thresholdUvt: number | null;
  thresholdPesos: number;
  incomeSource: string;
  reason: string | null;
  suggestionReason: string;
}

export interface FiscalBusinessView {
  personType: 'NATURAL' | 'JURIDICA' | null;
  idType: IdType | null;
  nit: string | null;
  dv: number | null;
  legalName: string | null;
  tradeName: string | null;
  taxRegime: 'ORDINARIO' | 'SIMPLE' | null;
  effectiveTaxRegime: 'ORDINARIO' | 'SIMPLE';
  simpleGroup: SimpleGroup | null;
  responsibilities: FiscalResponsibility[];
  granContribuyente: boolean;
  autorretenedor: boolean;
  responsableIva: boolean | null;
  effectiveResponsableIva: boolean;
  einvoicingRegime: 'RESPONSABLE_IVA' | 'NO_RESPONSABLE_IVA' | 'SIMPLE';
  ivaPeriodicity: IvaPeriodicity | null;
  periodicityYear: number | null;
  periodicityConfirmedAt: string | null;
  periodicityConfirmedById?: string | null;
  periodicityBasis: PeriodicityBasis | null;
  billingEmail: string | null;
  address: string | null;
  cityCode: string | null;
  cityName: string | null;
  phone: string | null;
  accountingFramework: AccountingFramework | null;
  businessType: AccountingBusinessType | null;
  withholdingAgent: boolean;
  reteIvaAgent: boolean;
  reteIvaAgentType: ReteIvaAgentType | null;
  incResponsible: boolean | null;
  incFranchise: boolean;
  plasticBagsEnabled: boolean;
  wizardCompletedAt: string | null;
  sources: Record<string, FiscalSource>;
  mergedAt: string | null;
  updatedAt: string;
  suggestions: Partial<{ nit: string | null; idType: IdType | null; legalName: string | null; billingEmail: string | null; cityCode: string | null; cityName: string | null; phone: string | null }>;
  wizard: { completedAt: string | null; offer: boolean };
  pendingConflicts: number;
  missing: FiscalMissingItem[];
}

export interface PeriodicitySuggestion {
  periodicity: IvaPeriodicity;
  reason: string;
  thresholdPesos: number;
  grossIncome: number;
  year: number;
  uvt: number | null;
  thresholdUvt: number | null;
  incomeComplete: boolean;
  incomeSource: 'ACCOUNTING' | 'ACCOUNTANT';
  verified: boolean;
}

export type IcaRegime = 'COMUN' | 'SIMPLIFICADO' | 'PREFERENCIAL' | 'NO_DECLARANTE';
export type IcaGroupKey = 'COMERCIAL' | 'SERVICIOS' | 'INDUSTRIAL' | 'FINANCIERO';

export interface SuggestedIcaRate {
  perMil: number;
  code: string | null;
  label: string | null;
  residual: boolean;
  verified: boolean;
  source: string | null;
  note?: string | null;
}

export interface FiscalLocationData {
  cityCode: string | null;
  cityName: string | null;
  ciiu: string | null;
  activityLabel: string | null;
  secondaryCiius: string[];
  icaGroup: IcaGroupKey | null;
  declaresIca: boolean;
  icaRateOverridePerMil: number | null;
  icaRateSource: string | null;
  hasAvisos: boolean;
  sellsWithInc: boolean;
  isMain: boolean;
  icaRegime: IcaRegime | null;
  icaPeriodicity: 'BIMESTRAL' | 'ANUAL' | null;
  bomberil: boolean | null;
  confirmedAt: string | null;
  updatedAt: string | null;
}

export interface FiscalLocationView {
  locationId: string;
  name: string;
  type: 'STORE' | 'WAREHOUSE';
  active: boolean;
  city: string | null;
  address: string | null;
  configured: boolean;
  fiscal: FiscalLocationData;
  ica: {
    cityLoaded: boolean;
    suggestedRate: SuggestedIcaRate | null;
    effectiveRate: { perMil: number; source: string | null; kind: 'OVERRIDE' | 'CITY' } | null;
    message: string | null;
  };
  suggestions: { cityCode: string | null };
  missing?: FiscalMissingItem[];
}

export interface FiscalSummary {
  business: {
    nit: string | null;
    dv: number | null;
    idType: IdType | null;
    personType: 'NATURAL' | 'JURIDICA' | null;
    legalName: string | null;
    tradeName: string | null;
    taxRegime: 'ORDINARIO' | 'SIMPLE' | null;
    simpleGroup: SimpleGroup | null;
    responsibilities: FiscalResponsibility[];
    granContribuyente: boolean;
    responsableIva: boolean | null;
    ivaPeriodicity: IvaPeriodicity | null;
    periodicityConfirmed: boolean;
    cityCode: string | null;
    cityName: string | null;
    /** Contacto del emisor (factura electrónica). */
    billingEmail?: string | null;
    address?: string | null;
    phone?: string | null;
    accountingFramework: AccountingFramework | null;
    businessType: AccountingBusinessType | null;
    withholdingAgent: boolean;
    reteIvaAgent: boolean;
    incResponsible: boolean | null;
    incFranchise: boolean;
    plasticBagsEnabled: boolean;
  };
  locations: { locationId: string; name: string; cityCode: string | null; cityName: string | null; ciiu: string | null; declaresIca: boolean; hasAvisos: boolean; sellsWithInc: boolean; isMain: boolean; icaRate: number | null }[];
  wizardCompletedAt: string | null;
  complete: boolean;
  missingCount: number;
  editUrl: string;
}

export interface MergeConflict {
  id: string;
  field: string;
  label: string;
  chosen: unknown;
  chosenSource: FiscalSource;
  values: { source: FiscalSource; value: unknown; updatedAt: string | null }[];
  note?: string | null;
  reviewedAt: string | null;
  reviewedById?: string | null;
  pending: boolean;
}

export interface CiiuOption {
  code: string;
  label: string;
  perMil: number | null;
  cityCode: string | null;
  residual: boolean;
  verified: boolean;
}

export interface IcaRateResult {
  cityName: string | null;
  cityLoaded: boolean;
  rate: SuggestedIcaRate | null;
  message: string | null;
}

export type FiscalBusinessPatch = Record<string, unknown>;
export type FiscalLocationPatch = Record<string, unknown>;

const F = '/fiscal';
export const fiscalApi = {
  business: () => http.get<FiscalBusinessView>(`${F}/business`),
  saveBusiness: (b: FiscalBusinessPatch) => http.put<FiscalBusinessView>(`${F}/business`, b),
  periodicity: (year?: number) => http.get<PeriodicitySuggestion>(`${F}/business/periodicity`, { params: year ? { year } : undefined }),
  confirmPeriodicity: (b: { periodicity: IvaPeriodicity; year?: number; previousYearGrossIncome?: number; reason?: string }) => http.post<FiscalBusinessView>(`${F}/business/periodicity`, b),
  locations: () => http.get<FiscalLocationView[]>(`${F}/locations`),
  location: (id: string) => http.get<FiscalLocationView>(`${F}/locations/${encodeURIComponent(id)}`),
  saveLocation: (id: string, b: FiscalLocationPatch) => http.put<FiscalLocationView>(`${F}/locations/${encodeURIComponent(id)}`, b),
  summary: () => http.get<FiscalSummary>(`${F}/summary`, { silent: true }),
  missing: (module?: FiscalModule) => http.get<{ module: FiscalModule | null; items: FiscalMissingItem[] }>(`${F}/missing`, { params: module ? { module } : undefined, silent: true }),
  conflicts: () => http.get<MergeConflict[]>(`${F}/conflicts`),
  reviewConflicts: (ids?: string[]) => http.post<MergeConflict[]>(`${F}/conflicts/review`, ids ? { ids } : {}),
  completeWizard: () => http.post<FiscalBusinessView>(`${F}/wizard/complete`, {}),
  ciiu: (q: string, cityCode?: string | null) => http.get<CiiuOption[]>(`${F}/ciiu`, { params: { q, ...(cityCode ? { cityCode } : {}) }, silent: true }),
  icaRate: (cityCode: string, ciiu?: string | null) => http.get<IcaRateResult>(`${F}/ica-rate`, { params: { cityCode, ...(ciiu ? { ciiu } : {}) }, silent: true }),
};

// ───────────────────────── Enlaces ─────────────────────────

/** Ruta interna de un enlace «Completar» del API (`/configuracion/fiscal?campo=nit`). Rechaza enlaces externos. */
export function fiscalRoute(to: string | null | undefined): RouteLocationRaw | null {
  if (!to || typeof to !== 'string' || !to.startsWith('/') || to.startsWith('//') || to.startsWith('/\\')) return null;
  const [path = '', query = ''] = to.split('?');
  const q = Object.fromEntries(new URLSearchParams(query));
  if (path === '/configuracion/fiscal') return { name: 'settings-fiscal', query: q };
  const m = /^\/configuracion\/sedes\/([\w-]+)$/.exec(path);
  if (m) return { name: 'settings-location', params: { id: m[1]! }, query: { tab: 'fiscal', ...q } };
  if (path === '/configuracion/sedes') return { name: 'settings-locations' };
  return null;
}

/** Enlace para editar un dato del negocio o de una sede. */
export const editBusinessRoute = (campo?: string): RouteLocationRaw => ({ name: 'settings-fiscal', query: campo ? { campo } : {} });
export const editLocationRoute = (id: string, campo?: string): RouteLocationRaw => ({ name: 'settings-location', params: { id }, query: { tab: 'fiscal', ...(campo ? { campo } : {}) } });

// ───────────────────────── Etiquetas en lenguaje sencillo ─────────────────────────

export const SOURCE_TEXT: Record<string, string> = {
  EINVOICING: 'Facturación electrónica',
  TAXES: 'Impuestos',
  ACCOUNTING: 'Contabilidad',
  PURCHASES: 'Compras',
  USER: 'Datos fiscales',
  MERCHANT: 'el registro de tu negocio',
  WIZARD: 'el asistente',
};
export const sourceText = (s: string | null | undefined) => (s ? (SOURCE_TEXT[s] ?? s) : '—');

/** Explicación corta de cada responsabilidad del RUT (casilla 53). */
export const RESPONSIBILITY_HELP: Record<FiscalResponsibility, { title: string; text: string }> = {
  'O-13': { title: 'Gran contribuyente', text: 'La DIAN te calificó así por resolución. Declaras IVA cada dos meses y retienes IVA a tus proveedores.' },
  'O-15': { title: 'Autorretenedor', text: 'Tú mismo te practicas la retención en la fuente en tus ventas (los clientes no te la descuentan).' },
  'O-23': { title: 'Agente de retención de IVA', text: 'La DIAN te designó para descontar una parte del IVA a tus proveedores y pagarla tú.' },
  'O-47': { title: 'Régimen SIMPLE', text: 'Pagas un anticipo cada dos meses que incluye renta e ICA. Se marca solo al elegir el Régimen SIMPLE.' },
  'R-99-PN': { title: 'No aplica – Otros', text: 'No tienes ninguna de las responsabilidades anteriores. Es lo más común en negocios pequeños.' },
};
export const RESPONSIBILITY_KEYS = Object.keys(FISCAL_RESPONSIBILITIES) as FiscalResponsibility[];

export const FRAMEWORK_TEXT: Record<AccountingFramework, { label: string; text: string }> = {
  MICRO: { label: 'Microempresa (Grupo 3)', text: 'Contabilidad simplificada: hasta 10 empleados y activos por menos de 500 salarios mínimos. La más común en tiendas.' },
  NIIF_PYMES: { label: 'NIIF para Pymes (Grupo 2)', text: 'Para empresas medianas o que superan los topes de microempresa; la piden más los bancos e inversionistas.' },
};
export const BUSINESS_TYPE_OPTIONS = (Object.keys(ACCOUNTING_BUSINESS_TYPES) as AccountingBusinessType[]).map((k) => ({ value: k, label: ACCOUNTING_BUSINESS_TYPES[k] }));
export const FRAMEWORK_KEYS = Object.keys(ACCOUNTING_FRAMEWORKS) as AccountingFramework[];

export const ICA_REGIME_TEXT: Record<IcaRegime, { label: string; text: string }> = {
  COMUN: { label: 'Declaras ICA (régimen común)', text: 'Presentas la declaración de ICA en ese municipio.' },
  SIMPLIFICADO: { label: 'Régimen simplificado', text: 'Algunas ciudades tienen un régimen con menos obligaciones para negocios pequeños.' },
  PREFERENCIAL: { label: 'Cuota fija (régimen preferencial)', text: 'Pagas un valor fijo definido por el municipio.' },
  NO_DECLARANTE: { label: 'No declaras (solo te retienen)', text: 'No presentas declaración; tus clientes te practican ReteICA.' },
};

/** Términos tributarios explicados en una frase (ayudas «?»). */
export const TERMS = {
  regimen: { title: 'Régimen', text: 'Ordinario: declaras IVA, retenciones e ICA por separado. SIMPLE: un anticipo cada dos meses y una declaración al año que incluye el ICA.' },
  responsabilidades: { title: 'Responsabilidades del RUT', text: 'Son los códigos de la casilla 53 de tu RUT. Dicen qué obligaciones tienes con la DIAN.' },
  responsableIva: { title: 'Responsable de IVA', text: 'Cobras IVA en tus ventas y lo declaras (código 48 del RUT). Si no lo eres, no cobras IVA.' },
  agenteRetencion: { title: 'Agente de retención', text: 'Le descuentas a tus proveedores un porcentaje del pago y se lo pagas tú a la DIAN cada mes (formulario 350).' },
  reteIva: { title: 'Retención de IVA', text: 'Descuentas a tus proveedores una parte del IVA que te cobran. Solo grandes contribuyentes, agentes designados y entidades del Estado.' },
  periodicidad: { title: 'Periodicidad del IVA', text: 'Bimestral (cada dos meses) si eres gran contribuyente o tus ingresos del año anterior superan el tope en UVT; cuatrimestral (cada cuatro meses) en los demás casos.' },
  marco: { title: 'Marco contable', text: 'Las reglas con las que se lleva tu contabilidad. Tu contador lo define según el tamaño del negocio.' },
  inc: { title: 'Impuesto al consumo (INC)', text: 'Restaurantes, cafeterías y bares cobran 8 % de impuesto al consumo en lugar de IVA.' },
  franquicia: { title: 'Franquicia', text: 'Si vendes comida bajo una marca franquiciada, esas ventas llevan IVA en lugar de impuesto al consumo.' },
  bolsas: { title: 'Impuesto a las bolsas plásticas', text: 'Un valor fijo por cada bolsa plástica que entregas. Se declara cada dos meses en el formulario 310.' },
  ciiu: { title: 'Actividad CIIU', text: 'El código de lo que hace tu negocio (por ejemplo, 4711 comercio al por menor en supermercados). Está en tu RUT, casilla 46, y define la tarifa del ICA.' },
  ica: { title: 'ICA (industria y comercio)', text: 'Impuesto municipal sobre lo que vendes en cada ciudad. La tarifa es «por mil»: 9,66 por mil = $9.660 por cada millón vendido.' },
  avisos: { title: 'Avisos y tableros', text: 'Si tu local tiene un aviso visible desde la calle, pagas además 15 % del ICA por avisos y tableros.' },
  bomberil: { title: 'Sobretasa bomberil', text: 'Un porcentaje adicional sobre el ICA que cobran algunos municipios para los bomberos.' },
  dv: { title: 'Dígito de verificación (DV)', text: 'El número después del guion en tu NIT. Lo calculamos solos a partir del NIT.' },
  municipio: { title: 'Código DANE', text: 'Cada municipio tiene un código de 5 dígitos: 2 del departamento y 3 del municipio (11001 = Bogotá).' },
} as const;

// ───────────────────────── Formulario del negocio ─────────────────────────

export interface BusinessForm {
  personType: 'NATURAL' | 'JURIDICA' | null;
  idType: IdType | null;
  nit: string;
  legalName: string;
  tradeName: string;
  taxRegime: 'ORDINARIO' | 'SIMPLE' | null;
  simpleGroup: SimpleGroup | null;
  responsibilities: FiscalResponsibility[];
  responsableIva: boolean | null;
  billingEmail: string;
  address: string;
  cityCode: string;
  phone: string;
  accountingFramework: AccountingFramework | null;
  businessType: AccountingBusinessType | null;
  withholdingAgent: boolean;
  reteIvaAgent: boolean;
  reteIvaAgentType: ReteIvaAgentType | null;
  incResponsible: boolean | null;
  incFranchise: boolean;
  plasticBagsEnabled: boolean;
}

/** Formulario a partir de la vista (con `suggestions` del registro para los datos que faltan si `withSuggestions`). */
export function businessForm(v: FiscalBusinessView | null | undefined, withSuggestions = false): BusinessForm {
  const s = withSuggestions ? (v?.suggestions ?? {}) : {};
  return {
    personType: v?.personType ?? null,
    idType: v?.idType ?? s.idType ?? null,
    nit: v?.nit ?? s.nit ?? '',
    legalName: v?.legalName ?? s.legalName ?? '',
    tradeName: v?.tradeName ?? '',
    taxRegime: v?.taxRegime ?? null,
    simpleGroup: v?.simpleGroup ?? null,
    responsibilities: [...(v?.responsibilities ?? [])],
    responsableIva: v?.responsableIva ?? null,
    billingEmail: v?.billingEmail ?? s.billingEmail ?? '',
    address: v?.address ?? '',
    cityCode: v?.cityCode ?? s.cityCode ?? '',
    phone: v?.phone ?? s.phone ?? '',
    accountingFramework: v?.accountingFramework ?? null,
    businessType: v?.businessType ?? null,
    withholdingAgent: !!v?.withholdingAgent,
    reteIvaAgent: !!v?.reteIvaAgent,
    reteIvaAgentType: v?.reteIvaAgentType ?? null,
    incResponsible: v?.incResponsible ?? null,
    incFranchise: !!v?.incFranchise,
    plasticBagsEnabled: !!v?.plasticBagsEnabled,
  };
}

const txt = (v: string) => (v.trim() ? v.trim() : null);
const isNitType = (f: Pick<BusinessForm, 'idType' | 'nit'>) => f.idType === 'NIT' || (!f.idType && /^\d+$/.test(f.nit.trim()));

/** DV calculado en vivo (solo para NIT de 5 a 15 dígitos). */
export function liveNitDv(f: Pick<BusinessForm, 'idType' | 'nit'>): number | null {
  const n = f.nit.trim();
  return isNitType(f) && /^\d{5,15}$/.test(n) ? nitCheckDigit(n) : null;
}

/** Valores normalizados que viajan al API (vacío → null). */
function normalized(f: BusinessForm): Record<string, unknown> {
  const nit = txt(f.nit);
  const dv = liveNitDv(f);
  return {
    personType: f.personType,
    idType: f.idType,
    nit,
    ...(dv !== null ? { dv } : {}),
    legalName: txt(f.legalName),
    tradeName: txt(f.tradeName),
    taxRegime: f.taxRegime,
    simpleGroup: f.taxRegime === 'SIMPLE' ? f.simpleGroup : null,
    responsibilities: f.responsibilities,
    responsableIva: f.responsableIva,
    billingEmail: txt(f.billingEmail),
    address: txt(f.address),
    cityCode: txt(f.cityCode),
    phone: txt(f.phone),
    accountingFramework: f.accountingFramework,
    businessType: f.businessType,
    withholdingAgent: f.withholdingAgent,
    reteIvaAgent: f.reteIvaAgent,
    reteIvaAgentType: f.reteIvaAgent ? f.reteIvaAgentType : null,
    incResponsible: f.incResponsible,
    incFranchise: f.incFranchise,
    plasticBagsEnabled: f.plasticBagsEnabled,
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Cuerpo parcial de `PUT /fiscal/business`: solo lo que cambió respecto a `original` (todo si no hay original).
 * El DV viaja junto al NIT cuando cambia.
 */
export function businessPayload(f: BusinessForm, original?: FiscalBusinessView | null): FiscalBusinessPatch {
  const next = normalized(f);
  if (!original) return Object.fromEntries(Object.entries(next).filter(([, v]) => v !== null));
  const before = normalized(businessForm(original));
  const out: FiscalBusinessPatch = {};
  for (const [k, v] of Object.entries(next)) if (k !== 'dv' && !same(v, before[k])) out[k] = v;
  if ('nit' in out || 'idType' in out) {
    if (next.dv !== undefined) out.dv = next.dv;
  }
  return out;
}

const BUSINESS_MESSAGES: Record<string, string> = {
  nit: 'Revisa el número de documento: solo dígitos, sin puntos ni dígito de verificación',
  dv: 'El dígito de verificación no coincide con el NIT',
  legalName: 'Escribe la razón social o el nombre completo (sin < ni >)',
  tradeName: 'Nombre comercial inválido (sin < ni >)',
  billingEmail: 'Escribe un correo válido',
  address: 'Dirección inválida (sin < ni >)',
  cityCode: 'Elige el municipio (código DANE de 5 dígitos)',
  phone: 'Teléfono inválido: solo números, espacios, guiones o paréntesis',
  simpleGroup: 'Elige tu grupo de actividad del SIMPLE',
};

/** Errores por campo (en español) con el esquema compartido y las reglas del formulario. */
export function businessErrors(f: BusinessForm): Record<string, string> {
  const e: Record<string, string> = {};
  const r = fiscalBusinessSchema.safeParse(Object.fromEntries(Object.entries(normalized(f)).filter(([, v]) => v !== null)));
  if (!r.success) {
    for (const issue of r.error.issues) {
      const k = String(issue.path[0] ?? 'form');
      e[k] ??= issue.code === 'custom' ? issue.message : (BUSINESS_MESSAGES[k] ?? issue.message);
    }
  }
  if (f.taxRegime === 'SIMPLE' && !f.simpleGroup) e.simpleGroup ??= BUSINESS_MESSAGES.simpleGroup!;
  if (f.responsibilities.length > 5) e.responsibilities = 'Máximo 5 responsabilidades';
  return e;
}

/** Marca o desmarca una responsabilidad: «No aplica» (R-99-PN) excluye a las demás; O-47 sigue al régimen SIMPLE. */
export function toggleResponsibility(list: FiscalResponsibility[], k: FiscalResponsibility, on: boolean): FiscalResponsibility[] {
  const set = new Set(list);
  if (on) {
    if (k === 'R-99-PN') {
      for (const x of [...set]) if (x !== 'O-47') set.delete(x);
    } else {
      set.delete('R-99-PN');
    }
    set.add(k);
  } else {
    set.delete(k);
  }
  return RESPONSIBILITY_KEYS.filter((x) => set.has(x));
}

/** Al cambiar de régimen: SIMPLE agrega O-47 y ORDINARIO lo quita (igual que el API). */
export function regimeResponsibilities(list: FiscalResponsibility[], regime: 'ORDINARIO' | 'SIMPLE' | null): FiscalResponsibility[] {
  if (regime === 'SIMPLE') return toggleResponsibility(list, 'O-47', true);
  if (regime === 'ORDINARIO') return list.filter((x) => x !== 'O-47');
  return list;
}

// ───────────────────────── Formulario de la sede ─────────────────────────

export interface LocationForm {
  cityCode: string;
  ciiu: string;
  activityLabel: string;
  secondaryCiius: string[];
  icaGroup: IcaGroupKey | null;
  declaresIca: boolean;
  /** Usar una tarifa propia en lugar de la sugerida por la ciudad y la actividad. */
  override: boolean;
  icaRateOverridePerMil: number | null;
  icaRateSource: string;
  hasAvisos: boolean;
  sellsWithInc: boolean;
  isMain: boolean;
  icaRegime: IcaRegime | null;
  icaPeriodicity: 'BIMESTRAL' | 'ANUAL' | null;
  bomberil: boolean | null;
}

export function locationForm(v: FiscalLocationView | null | undefined): LocationForm {
  const f = v?.fiscal;
  return {
    cityCode: f?.cityCode ?? '',
    ciiu: f?.ciiu ?? '',
    activityLabel: f?.activityLabel ?? '',
    secondaryCiius: [...(f?.secondaryCiius ?? [])],
    icaGroup: f?.icaGroup ?? null,
    declaresIca: f ? f.declaresIca !== false : true,
    override: typeof f?.icaRateOverridePerMil === 'number',
    icaRateOverridePerMil: f?.icaRateOverridePerMil ?? null,
    icaRateSource: f?.icaRateSource ?? '',
    hasAvisos: !!f?.hasAvisos,
    sellsWithInc: !!f?.sellsWithInc,
    isMain: !!f?.isMain,
    icaRegime: f?.icaRegime ?? null,
    icaPeriodicity: f?.icaPeriodicity ?? null,
    bomberil: f?.bomberil ?? null,
  };
}

function normalizedLocation(f: LocationForm): Record<string, unknown> {
  return {
    cityCode: txt(f.cityCode),
    ciiu: txt(f.ciiu)?.toUpperCase() ?? null,
    activityLabel: txt(f.activityLabel),
    secondaryCiius: f.secondaryCiius,
    icaGroup: f.icaGroup,
    declaresIca: f.declaresIca,
    icaRateOverridePerMil: f.override ? f.icaRateOverridePerMil : null,
    icaRateSource: f.override ? txt(f.icaRateSource) : null,
    hasAvisos: f.hasAvisos,
    sellsWithInc: f.sellsWithInc,
    isMain: f.isMain,
    icaRegime: f.icaRegime,
    icaPeriodicity: f.icaPeriodicity,
    bomberil: f.bomberil,
  };
}

/** Cuerpo parcial de `PUT /fiscal/locations/:id`: solo lo que cambió. La tarifa propia viaja siempre con su fuente. */
export function locationPayload(f: LocationForm, original?: FiscalLocationView | null): FiscalLocationPatch {
  const next = normalizedLocation(f);
  const before = normalizedLocation(locationForm(original));
  const out: FiscalLocationPatch = {};
  for (const [k, v] of Object.entries(next)) if (!same(v, before[k])) out[k] = v;
  if ('icaRateOverridePerMil' in out || 'icaRateSource' in out) {
    out.icaRateOverridePerMil = next.icaRateOverridePerMil;
    out.icaRateSource = next.icaRateSource;
  }
  return out;
}

export function locationErrors(f: LocationForm): Record<string, string> {
  const e: Record<string, string> = {};
  if (f.override) {
    const v = f.icaRateOverridePerMil;
    if (v === null || Number.isNaN(v)) e.icaRate = 'Escribe la tarifa por mil (por ejemplo 9,66)';
    else if (v < 0 || v > 100 || Math.abs(v * 1000 - Math.round(v * 1000)) > 1e-6) e.icaRate = 'Entre 0 y 100 por mil, con máximo tres decimales';
    if (!f.icaRateSource.trim()) e.icaRateSource = 'Indica de dónde sale la tarifa (acuerdo municipal o concepto de tu contador)';
  }
  const r = fiscalLocationSchema.safeParse(Object.fromEntries(Object.entries(normalizedLocation(f)).filter(([, v]) => v !== null)));
  if (!r.success) {
    for (const issue of r.error.issues) {
      const k = String(issue.path[0] ?? 'form');
      const key = k === 'icaRateOverridePerMil' ? 'icaRate' : k;
      e[key] ??= key === 'cityCode' ? 'Elige el municipio (código DANE de 5 dígitos)' : key === 'ciiu' || key === 'secondaryCiius' ? 'Código de actividad inválido' : issue.message;
    }
  }
  return e;
}

// ───────────────────────── Enfocar un campo (enlaces «Completar») ─────────────────────────

/** Lleva la vista al bloque `[data-field="campo"]`, lo resalta y enfoca su primer control. Devuelve si lo encontró. */
export function focusField(root: ParentNode | null | undefined, field: string | null | undefined): boolean {
  if (!root || !field) return false;
  const safe = field.replace(/[^\w-]/g, '');
  const el = root.querySelector<HTMLElement>(`[data-field="${safe}"]`);
  if (!el) return false;
  el.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  el.classList.add('fiscal-highlight');
  setTimeout(() => el.classList.remove('fiscal-highlight'), 2500);
  // Un bloque con tabindex propio (sección o aviso) se enfoca entero.
  const control = el.matches('input,select,textarea,button') || el.hasAttribute('tabindex')
    ? el
    : (el.querySelector<HTMLElement>('input:not([type=hidden]):not([disabled]),select:not([disabled]),textarea:not([disabled]),button[role=switch]:not([disabled])') ??
      el.querySelector<HTMLElement>('button:not([disabled]),a[href],input,select,textarea'));
  (control ?? el).focus?.({ preventScroll: true });
  return true;
}

/** Texto del documento con DV: «900123456-7». */
export function docText(b: { nit: string | null; dv: number | null; idType?: IdType | null } | null | undefined): string {
  if (!b?.nit) return 'Sin definir';
  return b.idType === 'NIT' || (b.idType == null && b.dv != null) ? `${b.nit}-${b.dv ?? nitCheckDigit(b.nit)}` : b.nit;
}

export const yesNo = (v: boolean | null | undefined, unknown = 'Sin definir') => (v === true ? 'Sí' : v === false ? 'No' : unknown);

/** Clave de sesión para «Ahora no» en la invitación al asistente (por comercio). */
export const wizardDismissKey = (merchantId: string | null | undefined) => `vendeya:fiscal-wizard-dismissed:${merchantId ?? 'none'}`;
