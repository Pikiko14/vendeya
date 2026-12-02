import { z } from 'zod';
import { ACCOUNTING_BUSINESS_TYPES, ACCOUNTING_FRAMEWORKS, type AccountingBusinessType, type AccountingFramework } from './accounting';
import { FISCAL_RESPONSIBILITY_KEYS, ID_TYPE_KEYS, nitCheckDigit } from './einvoice';
import { RETEIVA_AGENT_TYPE_KEYS } from './purchases';
import { SIMPLE_GROUP_KEYS } from './taxes-local';

/**
 * Datos fiscales unificados: una sola fuente de verdad que leen Facturación electrónica, Contabilidad, Impuestos,
 * Compras y el POS. Datos del negocio (una vez por comercio) y datos fiscales de cada sede (municipio, actividad
 * CIIU, ICA, avisos, impuesto al consumo). Ver docs y el contrato fiscal-unificado-api.md.
 */

// ───────────────────────── Campos y etiquetas ─────────────────────────

export const FISCAL_BUSINESS_FIELDS = {
  personType: 'Tipo de persona',
  idType: 'Tipo de documento',
  nit: 'NIT o número de documento',
  dv: 'Dígito de verificación',
  legalName: 'Razón social o nombre completo',
  tradeName: 'Nombre comercial',
  taxRegime: 'Régimen (ordinario o SIMPLE)',
  simpleGroup: 'Grupo de actividad del SIMPLE',
  responsibilities: 'Responsabilidades del RUT',
  responsableIva: 'Responsable de IVA',
  ivaPeriodicity: 'Periodicidad del IVA',
  billingEmail: 'Correo de facturación electrónica',
  address: 'Dirección fiscal',
  cityCode: 'Municipio principal',
  cityName: 'Nombre del municipio principal',
  phone: 'Teléfono fiscal',
  accountingFramework: 'Marco contable',
  businessType: 'Tipo de negocio',
  withholdingAgent: 'Agente de retención en la fuente',
  reteIvaAgent: 'Agente de retención de IVA',
  reteIvaAgentType: 'Motivo de la retención de IVA',
  incResponsible: 'Responsable del impuesto al consumo',
  incFranchise: 'Vende bajo franquicia',
  plasticBagsEnabled: 'Cobra el impuesto a las bolsas plásticas',
} as const;
export type FiscalBusinessField = keyof typeof FISCAL_BUSINESS_FIELDS;

export const FISCAL_LOCATION_FIELDS = {
  cityCode: 'Municipio de la sede',
  ciiu: 'Actividad CIIU principal',
  secondaryCiius: 'Actividades CIIU secundarias',
  declaresIca: 'Declara ICA en ese municipio',
  icaRate: 'Tarifa de ICA',
  hasAvisos: 'Avisos y tableros',
  sellsWithInc: 'Vende con impuesto al consumo (restaurante o bar)',
  isMain: 'Sede principal',
  icaRegime: 'Régimen municipal de ICA',
  icaPeriodicity: 'Periodicidad del ICA',
  bomberil: 'Sobretasa bomberil',
} as const;
export type FiscalLocationField = keyof typeof FISCAL_LOCATION_FIELDS;

/** Módulos que leen los datos fiscales (filtro de `GET /fiscal/missing?module=`). */
export const FISCAL_MODULES = ['einvoicing', 'accounting', 'taxes', 'purchases', 'pos'] as const;
export type FiscalModule = (typeof FISCAL_MODULES)[number];

/** Rutas del panel para completar un dato (los módulos las usan en sus pendientes). */
export const FISCAL_PANEL_ROUTES = { business: '/configuracion/fiscal', location: (id: string) => `/configuracion/sedes/${id}`, review: '/configuracion/fiscal?seccion=revision' } as const;

export function fiscalDeepLink(field: string, locationId?: string | null): string {
  return locationId ? `${FISCAL_PANEL_ROUTES.location(locationId)}?campo=${encodeURIComponent(field)}` : `${FISCAL_PANEL_ROUTES.business}?campo=${encodeURIComponent(field)}`;
}

export type FiscalMissingItem = {
  scope: 'BUSINESS' | 'LOCATION';
  locationId?: string;
  locationName?: string;
  field: string;
  /** Módulos que necesitan el dato. */
  modules: FiscalModule[];
  /** BLOCKING: el módulo no puede calcular o emitir sin el dato. SUGGESTED: conviene revisarlo. */
  severity: 'BLOCKING' | 'SUGGESTED';
  message: string;
  action: { label: string; to: string };
};

/** Régimen de la factura electrónica (esquema tributario del emisor) a partir de los datos unificados. */
export function einvoicingRegimeOf(b: { responsableIva: boolean | null; taxRegime: string | null }): 'RESPONSABLE_IVA' | 'NO_RESPONSABLE_IVA' | 'SIMPLE' {
  if (b.responsableIva === true) return 'RESPONSABLE_IVA';
  if (b.taxRegime === 'SIMPLE') return 'SIMPLE';
  if (b.responsableIva === false) return 'NO_RESPONSABLE_IVA';
  return 'RESPONSABLE_IVA';
}

/** Tipo de negocio de la tienda (registro) → tipo de negocio contable (sugerencia inicial). */
export function accountingBusinessTypeFromStore(t: string | null | undefined): AccountingBusinessType | null {
  const map: Record<string, AccountingBusinessType> = { RETAIL: 'RETAIL', FASHION: 'RETAIL', RESTAURANT: 'RESTAURANT', DISTRIBUTOR: 'WHOLESALE', SERVICES: 'SERVICES', OTHER: 'OTHER' };
  return t ? (map[t] ?? null) : null;
}

// ───────────────────────── Esquemas ─────────────────────────

const text = (max: number) => z.string().trim().min(1).max(max).refine((v) => !/[<>]/.test(v), 'Texto inválido');
const nullable = <T extends z.ZodTypeAny>(s: T) => z.union([s, z.null()]).optional();
const cityCode = z.string().regex(/^\d{5}$/, 'Código DANE del municipio (5 dígitos)');
const ciiu = z.string().trim().regex(/^[0-9A-Z]{3,6}$/i, 'Código de actividad inválido').transform((v) => v.toUpperCase());

/** `PUT /fiscal/business`: cambio parcial; null borra el dato. La periodicidad del IVA va por su propio endpoint. */
export const fiscalBusinessSchema = z
  .object({
    personType: nullable(z.enum(['NATURAL', 'JURIDICA'])),
    idType: nullable(z.enum(ID_TYPE_KEYS)),
    nit: nullable(z.string().trim().regex(/^[0-9A-Za-z-]{3,20}$/, 'Número de documento inválido')),
    dv: nullable(z.number().int().min(0).max(9)),
    legalName: nullable(text(200)),
    tradeName: nullable(text(200)),
    taxRegime: nullable(z.enum(['ORDINARIO', 'SIMPLE'])),
    simpleGroup: nullable(z.enum(SIMPLE_GROUP_KEYS)),
    responsibilities: z.array(z.enum(FISCAL_RESPONSIBILITY_KEYS)).max(5).optional(),
    responsableIva: nullable(z.boolean()),
    billingEmail: nullable(z.string().trim().email().max(200)),
    address: nullable(text(200)),
    cityCode: nullable(cityCode),
    cityName: nullable(text(80)),
    phone: nullable(z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Teléfono inválido')),
    accountingFramework: nullable(z.enum(Object.keys(ACCOUNTING_FRAMEWORKS) as [AccountingFramework, ...AccountingFramework[]])),
    businessType: nullable(z.enum(Object.keys(ACCOUNTING_BUSINESS_TYPES) as [AccountingBusinessType, ...AccountingBusinessType[]])),
    withholdingAgent: z.boolean().optional(),
    reteIvaAgent: z.boolean().optional(),
    reteIvaAgentType: nullable(z.enum(RETEIVA_AGENT_TYPE_KEYS)),
    incResponsible: nullable(z.boolean()),
    incFranchise: z.boolean().optional(),
    plasticBagsEnabled: z.boolean().optional(),
  })
  .strict()
  .superRefine((b, ctx) => {
    const isNit = b.idType === 'NIT' || (b.idType === undefined && b.nit && /^\d+$/.test(b.nit));
    if (b.nit && isNit && !/^\d{5,15}$/.test(b.nit)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['nit'], message: 'El NIT debe tener solo dígitos (sin DV)' });
    else if (b.nit && isNit && typeof b.dv === 'number' && b.dv !== nitCheckDigit(b.nit)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['dv'], message: 'El dígito de verificación no coincide con el NIT' });
  });
export type FiscalBusinessInput = z.infer<typeof fiscalBusinessSchema>;

/** `PUT /fiscal/locations/:id`: datos fiscales de una sede (cambio parcial; null borra). */
export const fiscalLocationSchema = z
  .object({
    cityCode: nullable(cityCode),
    ciiu: nullable(ciiu),
    activityLabel: nullable(text(200)),
    secondaryCiius: z.array(ciiu).max(10).optional(),
    icaGroup: nullable(z.enum(['COMERCIAL', 'SERVICIOS', 'INDUSTRIAL', 'FINANCIERO'])),
    declaresIca: z.boolean().optional(),
    /** Tarifa propia por mil (p. ej. 11.04). null vuelve a la sugerida por la ciudad y la actividad. */
    icaRateOverridePerMil: nullable(z.number().min(0).max(100).refine((v) => Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-6, 'Máximo tres decimales')),
    /** De dónde sale la tarifa propia (acuerdo municipal, concepto del contador…). Obligatoria con la tarifa propia. */
    icaRateSource: nullable(text(300)),
    hasAvisos: z.boolean().optional(),
    sellsWithInc: z.boolean().optional(),
    isMain: z.boolean().optional(),
    icaRegime: nullable(z.enum(['COMUN', 'SIMPLIFICADO', 'PREFERENCIAL', 'NO_DECLARANTE'])),
    icaPeriodicity: nullable(z.enum(['BIMESTRAL', 'ANUAL'])),
    bomberil: nullable(z.boolean()),
  })
  .strict()
  .superRefine((l, ctx) => {
    if (typeof l.icaRateOverridePerMil === 'number' && !l.icaRateSource) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['icaRateSource'], message: 'Indica de dónde sale la tarifa (acuerdo municipal o concepto de tu contador)' });
  });
export type FiscalLocationInput = z.infer<typeof fiscalLocationSchema>;

export const fiscalConflictsReviewSchema = z.object({ ids: z.array(z.string().min(1).max(80)).max(200).optional() }).strict();

export const FISCAL_MESSAGES = {
  NOT_FOUND_LOCATION: 'No encontramos esa sede',
  LOCATION_REQUIRED: 'Los datos fiscales (municipio, actividad CIIU, ICA) ahora se guardan en cada sede: elige la sede en Configuración → Sedes.',
  READ_ONLY: 'Tu rol puede ver los datos fiscales, pero no cambiarlos.',
} as const;
