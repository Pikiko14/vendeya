import { z } from 'zod';
import { TAX_CODES, type TaxCode } from './einvoice';

/**
 * Contabilidad fase 2 — Compras y gastos (núcleo compartido entre API y panel).
 *
 * Montos ENTEROS en pesos. Tarifas de retención en PORCENTAJE con hasta 3 decimales (2,5 · 0,966 · 15);
 * todos los cálculos se hacen con enteros escalando la tarifa a milésimas de punto porcentual.
 *
 * IMPORTANTE: los conceptos, bases y tarifas por defecto son una propuesta razonable y están marcados
 * «por validar»: un contador público debe confirmarlos (ver docs/contabilidad.md, fase 2).
 */

// ───────────────────────── Impuestos de las compras ─────────────────────────

/** Tratamiento del IVA en una línea de compra. EXENTO = IVA 0 %. INC (restaurantes) no es descontable. */
export const PURCHASE_TAX_CODES = {
  IVA_19: { label: 'IVA 19 %', rate: 19, scheme: 'IVA' },
  IVA_5: { label: 'IVA 5 %', rate: 5, scheme: 'IVA' },
  IVA_0: { label: 'IVA 0 %', rate: 0, scheme: 'IVA' },
  EXENTO: { label: 'Exento de IVA', rate: 0, scheme: 'IVA' },
  EXCLUIDO: { label: 'Excluido de IVA', rate: 0, scheme: null },
  INC_8: { label: 'Impuesto al consumo 8 % (no descontable)', rate: 8, scheme: 'INC' },
} as const;
export type PurchaseTaxCode = keyof typeof PURCHASE_TAX_CODES;
export const PURCHASE_TAX_CODE_KEYS = Object.keys(PURCHASE_TAX_CODES) as [PurchaseTaxCode, ...PurchaseTaxCode[]];

/** Código de la facturación electrónica (TAX_CODES) equivalente. */
export function purchaseTaxToEinvoice(code: PurchaseTaxCode): TaxCode {
  return code === 'EXENTO' ? 'IVA_0' : (code as TaxCode) in TAX_CODES ? (code as TaxCode) : 'EXCLUIDO';
}

// ───────────────────────── Retenciones que practicas ─────────────────────────

/**
 * Conceptos de retención en la fuente: papel (rol) de la regla contable y naturaleza (`kind`: bienes o
 * servicios; decide la base mínima de la ReteIVA y de la ReteICA). `aiu`: la retención va sobre el AIU
 * (administración, imprevistos y utilidad), no sobre todo el valor.
 */
export const WITHHOLDING_CONCEPTS = {
  COMPRAS: { label: 'Compras', role: 'purchases', kind: 'goods', aiu: false, help: 'Mercancía y bienes en general.' },
  AGRICOLAS: { label: 'Compras agrícolas o pecuarias sin procesar', role: 'purchases', kind: 'goods', aiu: false, help: 'Productos del campo sin procesamiento industrial (a campesinos o productores).' },
  SERVICIOS: { label: 'Servicios en general', role: 'services', kind: 'services', aiu: false, help: 'Mantenimiento, publicidad y otros servicios.' },
  HONORARIOS: { label: 'Honorarios y comisiones', role: 'fees', kind: 'services', aiu: false, help: 'Contador, abogado y otros profesionales.' },
  ARRENDAMIENTOS: { label: 'Arrendamiento de inmuebles', role: 'rent', kind: 'services', aiu: false, help: 'Arriendo del local o bodega.' },
  ARRENDAMIENTO_MUEBLES: { label: 'Arrendamiento de bienes muebles', role: 'rent', kind: 'services', aiu: false, help: 'Alquiler de equipos, maquinaria o vehículos.' },
  TRANSPORTE: { label: 'Transporte de carga terrestre', role: 'transport', kind: 'services', aiu: false, help: 'Fletes y acarreos.' },
  TRANSPORTE_AEREO_MARITIMO: { label: 'Transporte de carga aéreo o marítimo', role: 'transport', kind: 'services', aiu: false, help: 'Envíos por avión o barco.' },
  TRANSPORTE_PASAJEROS: { label: 'Transporte de pasajeros terrestre', role: 'services', kind: 'services', aiu: false, help: 'Buses, vans o taxis contratados.' },
  RESTAURANTES: { label: 'Hoteles y restaurantes', role: 'services', kind: 'services', aiu: false, help: 'Alimentación y hospedaje.' },
  VIGILANCIA_ASEO: { label: 'Vigilancia y aseo (sobre el AIU)', role: 'services', kind: 'services', aiu: true, help: 'Empresas de vigilancia o de aseo: se retiene sobre el AIU.' },
  TEMPORALES: { label: 'Servicios temporales (sobre el AIU)', role: 'services', kind: 'services', aiu: true, help: 'Empresas de servicios temporales: se retiene sobre el AIU.' },
  NINGUNO: { label: 'Sin retención', role: null, kind: 'services', aiu: false, help: 'No aplica retención en la fuente.' },
} as const;
export type WithholdingConcept = keyof typeof WITHHOLDING_CONCEPTS;
export const WITHHOLDING_CONCEPT_KEYS = Object.keys(WITHHOLDING_CONCEPTS) as [WithholdingConcept, ...WithholdingConcept[]];

export type ConceptParams = {
  concept: WithholdingConcept;
  /** Base mínima en UVT (desde la cual se retiene; 0 = sin base). */
  baseUvt: number;
  /** Tarifa general en % (declarantes; personas jurídicas en honorarios), p. ej. 2.5. */
  rate: number;
  /** Tarifa para personas naturales, si es distinta (honorarios 10 %). */
  naturalRate?: number;
  /** Tarifa para proveedores NO declarantes de renta (compras 3,5 %, servicios 6 %). */
  nonDeclarantRate?: number;
  /** Personas naturales: si los pagos del año al mismo proveedor superan estas UVT, se usa highAmountRate. */
  highAmountUvt?: number;
  highAmountRate?: number;
  verified: boolean;
};

/** Vigencia de bases y tarifas (por fecha del pago o abono en cuenta = fecha de la factura). */
export type WithholdingPeriod = {
  /** Desde (AAAA-MM-DD, inclusive). Rige hasta el día anterior al siguiente periodo. */
  from: string;
  label: string;
  source: string;
  verified: boolean;
  concepts: ConceptParams[];
};

/** Bases y tarifas del DUR 1625 de 2016 antes del Decreto 0572 de 2025 (27 UVT bienes / 4 UVT servicios). */
const DUR_BASES: ConceptParams[] = [
  { concept: 'COMPRAS', baseUvt: 27, rate: 2.5, nonDeclarantRate: 3.5, verified: true },
  { concept: 'AGRICOLAS', baseUvt: 92, rate: 1.5, verified: true },
  { concept: 'SERVICIOS', baseUvt: 4, rate: 4, nonDeclarantRate: 6, verified: true },
  { concept: 'HONORARIOS', baseUvt: 0, rate: 11, naturalRate: 10, highAmountUvt: 3300, highAmountRate: 11, verified: true },
  { concept: 'ARRENDAMIENTOS', baseUvt: 27, rate: 3.5, verified: true },
  { concept: 'ARRENDAMIENTO_MUEBLES', baseUvt: 0, rate: 4, verified: true },
  { concept: 'TRANSPORTE', baseUvt: 4, rate: 1, verified: true },
  { concept: 'TRANSPORTE_AEREO_MARITIMO', baseUvt: 4, rate: 1, verified: true },
  { concept: 'TRANSPORTE_PASAJEROS', baseUvt: 27, rate: 3.5, verified: false },
  { concept: 'RESTAURANTES', baseUvt: 4, rate: 3.5, verified: true },
  { concept: 'VIGILANCIA_ASEO', baseUvt: 4, rate: 2, verified: true },
  { concept: 'TEMPORALES', baseUvt: 4, rate: 1, verified: true },
];

/** Decreto 0572 de 2025: bienes 10 UVT, servicios 2 UVT, agrícolas 70 UVT (tarifas iguales). */
const D572_BASES: ConceptParams[] = DUR_BASES.map((c) => {
  const base: Partial<Record<WithholdingConcept, number>> = { COMPRAS: 10, AGRICOLAS: 70, SERVICIOS: 2, ARRENDAMIENTOS: 10, TRANSPORTE: 2, TRANSPORTE_AEREO_MARITIMO: 2, RESTAURANTES: 2, VIGILANCIA_ASEO: 2, TEMPORALES: 2 };
  return { ...c, baseUvt: base[c.concept] ?? c.baseUvt };
});

/**
 * Línea de tiempo de bases (semilla del código; la plataforma la reemplaza por año en
 * FiscalYearParams.withholdingConcepts = { periods: [...] }). Fuentes en docs/contabilidad.md.
 */
export const WITHHOLDING_PERIODS: WithholdingPeriod[] = [
  { from: '2025-01-01', label: 'DUR 1625 de 2016 (antes del Decreto 0572)', source: 'DUR 1625 de 2016; Concepto DIAN 008536 de 2025', verified: true, concepts: DUR_BASES },
  { from: '2025-06-01', label: 'Decreto 0572 de 2025', source: 'Decreto 0572 de 2025, art. 9 (rige desde el 1 de junio de 2025)', verified: true, concepts: D572_BASES },
  { from: '2026-05-08', label: 'Decreto 0572 suspendido (vuelven 27 y 4 UVT)', source: 'Auto Consejo de Estado 7 may 2026 (exp. 30229); Comunicado de Prensa DIAN 070 de 2026', verified: true, concepts: DUR_BASES },
  { from: '2026-07-01', label: 'Decreto 0572 reactivado', source: 'Auto Consejo de Estado 2 jun 2026 (revoca la suspensión); fecha 1 jul 2026 según asesores: la DIAN no fija la fecha exacta', verified: false, concepts: D572_BASES },
];

/** Periodos guardados por la plataforma para un año: `{ periods: [...] }` o, formato anterior, la lista de conceptos del año. */
export function storedWithholdingPeriods(year: number, stored: unknown): WithholdingPeriod[] | null {
  const asPeriods = z.object({ periods: z.array(withholdingPeriodSchema).min(1) }).safeParse(stored);
  if (asPeriods.success) return [...(asPeriods.data.periods as WithholdingPeriod[])].sort((a, b) => a.from.localeCompare(b.from));
  const asList = z.array(conceptParamsSchema).min(1).safeParse(stored);
  if (asList.success) return [{ from: `${year}-01-01`, label: `Parámetros ${year}`, source: 'Plataforma', verified: asList.data.every((c) => c.verified), concepts: asList.data as ConceptParams[] }];
  return null;
}

/**
 * Periodo vigente en una fecha (AAAA-MM-DD): el último que empieza en o antes de la fecha entre los
 * guardados por la plataforma para ese año y la semilla del código.
 */
export function withholdingPeriodFor(day: string, stored?: unknown): WithholdingPeriod {
  const year = Number(day.slice(0, 4));
  const custom = stored === undefined ? null : storedWithholdingPeriods(year, stored);
  // Los periodos de la plataforma reemplazan los de la semilla del mismo año desde su primera fecha.
  const seed = custom ? WITHHOLDING_PERIODS.filter((p) => !(p.from.slice(0, 4) === String(year) && p.from >= custom[0]!.from)) : WITHHOLDING_PERIODS;
  const all = [...seed, ...(custom ?? [])].sort((a, b) => a.from.localeCompare(b.from));
  let found = all[0]!;
  for (const p of all) if (p.from <= day) found = p;
  return found;
}

/** Compatibilidad: conceptos vigentes el 1 de enero del año (o los guardados). */
export function retefuenteConceptsFor(year: number, stored?: unknown): ConceptParams[] {
  return withholdingPeriodFor(`${year}-01-01`, stored).concepts;
}

/** Tarifa ReteIVA por defecto (% del IVA). */
export const RETEIVA_DEFAULT_RATE = 15;

/** Retención = base × tarifa % (redondeo al peso, mitad hacia arriba), con enteros. */
export function withholdingAmount(base: number, ratePct: number): number {
  if (!Number.isSafeInteger(base) || base <= 0 || !(ratePct > 0)) return 0;
  const milli = Math.round(ratePct * 1000); // 2,5 % → 2500 milésimas de punto
  return Math.floor((base * milli + 50_000) / 100_000);
}

/** Retención de ICA con tarifa por mil (p. ej. 9,66 ‰). */
export function reteIcaAmount(base: number, perMil: number): number {
  return withholdingAmount(base, perMil / 10);
}

/** Parte proporcional entera de `amount` (redondeo mitad hacia arriba). */
export function proportional(amount: number, part: number, whole: number): number {
  if (whole <= 0 || amount <= 0 || part <= 0) return 0;
  if (part >= whole) return amount;
  return Math.floor((amount * part * 2 + whole) / (whole * 2));
}

export const WITHHOLDING_KINDS = { RETEFUENTE: 'Retención en la fuente', RETEIVA: 'ReteIVA', RETEICA: 'ReteICA' } as const;
export type WithholdingKind = keyof typeof WITHHOLDING_KINDS;

export type PurchaseWithholding = {
  kind: WithholdingKind;
  concept: WithholdingConcept | null;
  label: string;
  base: number;
  rate: number;
  amount: number;
};

export type SupplierTaxProfile = {
  personType?: string | null;
  regime?: string | null;
  responsibilities?: string[] | null;
  /** Tipo de documento (NIT_EXT = proveedor del exterior). */
  docType?: string | null;
  /** Declara renta. null/undefined = no sabemos (se usa la tarifa de declarantes). */
  declarant?: boolean | null;
};

export type MerchantWithholdingSettings = {
  /** El comercio es agente de retención en la fuente. */
  withholdingAgent: boolean;
  /** El comercio practica ReteIVA (gran contribuyente, agente designado o entidad del Estado). */
  reteIvaAgent: boolean;
  /** Por qué practica ReteIVA (decide a quién se le retiene). Sin valor = agente designado. */
  reteIvaAgentType?: ReteIvaAgentType | null;
  /** El comercio es responsable de IVA (obligado a retener IVA al Régimen Simple, Art. 437-2 num. 9). */
  ivaResponsible?: boolean;
  /** Tarifa de ReteICA por mil (0 = no practica). */
  reteIcaPerMil: number;
  /** Bases mínimas municipales de ReteICA en UVT (bienes y servicios; 0 = sin base). Ej. Bogotá 27 y 4. */
  reteIcaMinGoodsUvt?: number;
  reteIcaMinServicesUvt?: number;
};

// ───────────────────────── ReteIVA: quién le retiene a quién ─────────────────────────

/** Por qué el comercio practica ReteIVA como agente (Art. 437-2 E.T.). */
export const RETEIVA_AGENT_TYPES = {
  GRAN_CONTRIBUYENTE: { label: 'Gran contribuyente', help: 'La DIAN te calificó como gran contribuyente (O-13 en el RUT).' },
  DESIGNATED: { label: 'Agente de retención de IVA designado', help: 'La DIAN te designó por resolución como agente de retención de IVA (O-23 en el RUT).' },
  STATE: { label: 'Entidad del Estado', help: 'Entidades estatales: retienen IVA a todos los responsables.' },
} as const;
export type ReteIvaAgentType = keyof typeof RETEIVA_AGENT_TYPES;
export const RETEIVA_AGENT_TYPE_KEYS = Object.keys(RETEIVA_AGENT_TYPES) as [ReteIvaAgentType, ...ReteIvaAgentType[]];

/** Clase del proveedor frente a la ReteIVA. */
export const SUPPLIER_IVA_CLASSES = {
  GRAN_CONTRIBUYENTE: 'Gran contribuyente (O-13)',
  AGENTE_RETENEDOR_IVA: 'Agente de retención de IVA (O-23)',
  SIMPLE: 'Régimen Simple de Tributación',
  RESPONSABLE: 'Responsable de IVA',
  NO_RESPONSABLE: 'No responsable de IVA',
  EXTERIOR: 'Proveedor del exterior',
  DESCONOCIDO: 'Régimen sin definir',
} as const;
export type SupplierIvaClass = keyof typeof SUPPLIER_IVA_CLASSES;

/**
 * Clase del proveedor: del exterior (NIT_EXT); no responsable (NO_RESPONSABLE_IVA); Régimen Simple
 * (SIMPLE u O-47: solo hay IVA que retener si lo cobra); gran contribuyente (O-13) o agente de retención
 * de IVA (O-23) si es responsable; responsable (RESPONSABLE_IVA); sin régimen = desconocido.
 */
export function supplierIvaClass(s: SupplierTaxProfile): SupplierIvaClass {
  if (s.docType === 'NIT_EXT') return 'EXTERIOR';
  const resp = new Set((s.responsibilities ?? []).map((r) => r.toUpperCase()));
  if (s.regime === 'NO_RESPONSABLE_IVA') return 'NO_RESPONSABLE';
  if (s.regime === 'SIMPLE' || resp.has('O-47')) return 'SIMPLE';
  if (s.regime !== 'RESPONSABLE_IVA') return 'DESCONOCIDO';
  if (resp.has('O-13')) return 'GRAN_CONTRIBUYENTE';
  if (resp.has('O-23')) return 'AGENTE_RETENEDOR_IVA';
  return 'RESPONSABLE';
}

/** Comprador en una regla: tipo de agente o «cualquier responsable de IVA» (num. 9). */
export type ReteIvaBuyer = ReteIvaAgentType | 'IVA_RESPONSIBLE';

export type ReteIvaRule = {
  id: string;
  /** Compradores a los que aplica ('*' = cualquiera). */
  buyer: ReadonlyArray<ReteIvaBuyer> | '*';
  supplier: ReadonlyArray<SupplierIvaClass>;
  retains: boolean;
  reason: string;
  source: string;
  verified: boolean;
};

/**
 * Reglas de ReteIVA (la primera que coincide manda), según el Art. 437-2 del E.T.: retienen los grandes
 * contribuyentes, los agentes designados por la DIAN y las entidades del Estado cuando le compran a un
 * responsable de IVA; cualquier responsable de IVA le retiene al Régimen Simple (num. 9); no se retiene
 * entre agentes de retención de IVA. Fuera de alcance (se registran a mano): servicios del exterior
 * (100 % del IVA, num. 3), chatarra, tabaco y demás casos especiales.
 */
export const RETEIVA_RULES: ReadonlyArray<ReteIvaRule> = [
  { id: 'NO_RESPONSABLE', buyer: '*', supplier: ['NO_RESPONSABLE'], retains: false, reason: 'El proveedor no es responsable de IVA: no te cobra IVA que retener.', source: 'Art. 437-2 E.T.', verified: true },
  { id: 'DESCONOCIDO', buyer: '*', supplier: ['DESCONOCIDO'], retains: false, reason: 'No sabemos si el proveedor es responsable de IVA: completa su régimen (está en el RUT) para sugerir la ReteIVA.', source: '—', verified: true },
  { id: 'EXTERIOR', buyer: '*', supplier: ['EXTERIOR'], retains: false, reason: 'Proveedor del exterior: la ReteIVA de servicios del exterior es del 100 % del IVA; regístrala a mano.', source: 'Art. 437-2 num. 3 E.T.', verified: true },
  { id: 'SIMPLE', buyer: ['GRAN_CONTRIBUYENTE', 'DESIGNATED', 'STATE', 'IVA_RESPONSIBLE'], supplier: ['SIMPLE'], retains: true, reason: 'El proveedor es del Régimen Simple: como responsable de IVA le retienes parte del IVA que te cobra.', source: 'Art. 437-2 num. 9 E.T.; Oficio DIAN 015296 de 2026', verified: true },
  { id: 'ESTADO', buyer: ['STATE'], supplier: ['GRAN_CONTRIBUYENTE', 'AGENTE_RETENEDOR_IVA', 'RESPONSABLE'], retains: true, reason: 'Las entidades del Estado le retienen IVA a los responsables de IVA.', source: 'Art. 437-2 num. 1 E.T. (por validar frente a grandes contribuyentes)', verified: false },
  { id: 'ENTRE_AGENTES', buyer: ['GRAN_CONTRIBUYENTE', 'DESIGNATED'], supplier: ['GRAN_CONTRIBUYENTE', 'AGENTE_RETENEDOR_IVA'], retains: false, reason: 'El proveedor también es agente de retención de IVA (gran contribuyente o designado): no se le practica ReteIVA.', source: 'Art. 437-2 E.T.', verified: true },
  { id: 'AGENTE_A_RESPONSABLE', buyer: ['GRAN_CONTRIBUYENTE', 'DESIGNATED'], supplier: ['RESPONSABLE'], retains: true, reason: 'Practicas ReteIVA y el proveedor es responsable de IVA: le retienes parte del IVA.', source: 'Art. 437-2 num. 1 y 2 E.T.', verified: true },
];

export type ReteIvaDecision = { retains: boolean; ruleId: string; reason: string; supplierClass: SupplierIvaClass; source: string };

/** ¿Se le practica ReteIVA a este proveedor? */
export function reteIvaDecision(buyer: { agentType: ReteIvaAgentType | null | undefined; ivaResponsible?: boolean }, supplier: SupplierTaxProfile): ReteIvaDecision {
  const supplierClass = supplierIvaClass(supplier);
  const matches = (r: ReteIvaRule) => r.buyer === '*' || (!!buyer.agentType && r.buyer.includes(buyer.agentType)) || (!!buyer.ivaResponsible && r.buyer.includes('IVA_RESPONSIBLE'));
  const rule = RETEIVA_RULES.find((r) => matches(r) && r.supplier.includes(supplierClass));
  if (rule) return { retains: rule.retains, ruleId: rule.id, reason: rule.reason, supplierClass, source: rule.source };
  if (!buyer.agentType) return { retains: false, ruleId: 'NOT_AGENT', reason: 'No practicas ReteIVA (actívalo en Compras → Configuración si eres gran contribuyente o agente designado).', supplierClass, source: '—' };
  return { retains: false, ruleId: 'NO_RULE', reason: 'Este caso no tiene regla: si aplica ReteIVA, escríbela a mano.', supplierClass, source: '—' };
}

/** Tipo de agente de ReteIVA efectivo: el configurado o, si no, el del RUT del comercio (O-13 → gran contribuyente). */
export function effectiveReteIvaAgentType(m: { reteIvaAgent: boolean; reteIvaAgentType?: ReteIvaAgentType | null }, merchantResponsibilities?: string[] | null): ReteIvaAgentType | null {
  if (!m.reteIvaAgent) return null;
  if (m.reteIvaAgentType) return m.reteIvaAgentType;
  return (merchantResponsibilities ?? []).map((r) => r.toUpperCase()).includes('O-13') ? 'GRAN_CONTRIBUYENTE' : 'DESIGNATED';
}

export type YearWithholdingParams = { uvt: number; reteivaRate: number; concepts: ConceptParams[] };

export type WithholdingLine = {
  concept: WithholdingConcept | null;
  /** Base sin IVA (neta de descuento). */
  base: number;
  /** IVA de la línea (para la ReteIVA). */
  iva: number;
  /** Conceptos sobre el AIU (vigilancia, aseo, temporales): valor del AIU de la línea. */
  aiuBase?: number | null;
};

export type WithholdingContext = {
  /** Base ya pagada en el año al mismo proveedor por concepto (honorarios > 3.300 UVT). */
  yearToDate?: Partial<Record<WithholdingConcept, number>>;
};

export type WithholdingSuggestion = { withholdings: PurchaseWithholding[]; notes: string[]; reteIva: ReteIvaDecision };

/**
 * Retenciones sugeridas para una compra (la persona siempre puede cambiarlas). Reglas:
 *  - Retefuente: si el comercio es agente; no a autorretenedores (O-15) ni al Régimen Simple; por concepto
 *    cuando la base alcanza la base mínima en UVT del periodo vigente; tarifa de no declarantes si el
 *    proveedor no declara renta (sin dato = declarante, con aviso); honorarios: jurídicas 11 %, naturales
 *    10 % u 11 % si los pagos del año superan 3.300 UVT (tabla del art. 383 E.T.: a mano).
 *    Conceptos sobre el AIU solo con `aiuBase`.
 *  - ReteIVA: según RETEIVA_RULES (agente/responsable vs. clase del proveedor), sobre el IVA de los
 *    conceptos cuya base alcanza la base mínima de bienes o de servicios del periodo.
 *  - ReteICA: tarifa por mil del comercio sobre la base sin IVA; con bases mínimas municipales opcionales.
 */
export function computeSuggestedWithholdings(lines: WithholdingLine[], supplier: SupplierTaxProfile, merchant: MerchantWithholdingSettings, params: YearWithholdingParams, ctx: WithholdingContext = {}): WithholdingSuggestion {
  const out: PurchaseWithholding[] = [];
  const notes: string[] = [];
  const resp = new Set((supplier.responsibilities ?? []).map((r) => r.toUpperCase()));
  const simple = supplier.regime === 'SIMPLE' || resp.has('O-47');
  const selfWithholder = resp.has('O-15');
  const natural = supplier.personType === 'NATURAL';
  const byConcept = new Map<WithholdingConcept, { base: number; iva: number; whBase: number }>();
  let missingAiu = false;
  for (const l of lines) {
    if (!l.concept || l.concept === 'NINGUNO') continue;
    const def = WITHHOLDING_CONCEPTS[l.concept];
    const g = byConcept.get(l.concept) ?? { base: 0, iva: 0, whBase: 0 };
    g.base += Math.max(0, l.base);
    g.iva += Math.max(0, l.iva);
    if (def.aiu) {
      if (l.aiuBase === undefined || l.aiuBase === null) missingAiu = true;
      else g.whBase += Math.max(0, Math.min(l.aiuBase, l.base));
    } else g.whBase += Math.max(0, l.base);
    byConcept.set(l.concept, g);
  }
  const param = (c: WithholdingConcept) => params.concepts.find((x) => x.concept === c);
  const minPesos = (uvt: number | undefined) => Math.ceil((uvt ?? 0) * params.uvt);
  /** Base mínima de bienes o servicios (ReteIVA y ReteICA siguen las de compras y servicios). */
  const kindMin = (c: WithholdingConcept) => minPesos(param(WITHHOLDING_CONCEPTS[c].kind === 'goods' ? 'COMPRAS' : 'SERVICIOS')?.baseUvt);

  if (merchant.withholdingAgent && !simple && !selfWithholder) {
    let declarantNote = false;
    for (const [concept, g] of byConcept) {
      const p = param(concept);
      if (!p || g.whBase < minPesos(p.baseUvt)) continue;
      let rate = p.rate;
      if (natural && p.naturalRate !== undefined) {
        rate = p.naturalRate;
        const ytd = ctx.yearToDate?.[concept] ?? 0;
        if (p.highAmountUvt && p.highAmountRate !== undefined && ytd + g.whBase > minPesos(p.highAmountUvt)) rate = p.highAmountRate;
        if (concept === 'HONORARIOS') notes.push('Honorarios de persona natural: si no contrató 2 o más trabajadores, la retención va por la tabla del art. 383 E.T.; escríbela a mano en la compra.');
      }
      if (p.nonDeclarantRate !== undefined) {
        if (supplier.declarant === false) rate = p.nonDeclarantRate;
        else if (supplier.declarant === undefined || supplier.declarant === null) declarantNote = true;
      }
      const amount = withholdingAmount(g.whBase, rate);
      if (amount > 0) out.push({ kind: 'RETEFUENTE', concept, label: `Retención en la fuente · ${WITHHOLDING_CONCEPTS[concept].label}`, base: g.whBase, rate, amount });
    }
    if (declarantNote) notes.push('No sabemos si el proveedor declara renta: usamos la tarifa de declarantes. Si no declara (compras 3,5 %, servicios 6 %), márcalo en el proveedor.');
    if (missingAiu) notes.push('Vigilancia, aseo y servicios temporales: la retención va sobre el AIU. Escribe el valor del AIU de la línea para sugerirla.');
  }

  const reteIva = reteIvaDecision({ agentType: merchant.reteIvaAgent ? (merchant.reteIvaAgentType ?? 'DESIGNATED') : null, ivaResponsible: !!merchant.ivaResponsible }, supplier);
  if (reteIva.retains) {
    let ivaBase = 0;
    for (const [concept, g] of byConcept) if (g.base >= kindMin(concept)) ivaBase += g.iva;
    const amount = withholdingAmount(ivaBase, params.reteivaRate);
    if (amount > 0) out.push({ kind: 'RETEIVA', concept: null, label: 'ReteIVA', base: ivaBase, rate: params.reteivaRate, amount });
  }

  if (merchant.reteIcaPerMil > 0) {
    let goods = 0;
    let services = 0;
    for (const l of lines) {
      const kind = l.concept ? WITHHOLDING_CONCEPTS[l.concept].kind : 'services';
      if (kind === 'goods') goods += Math.max(0, l.base);
      else services += Math.max(0, l.base);
    }
    const base = (goods >= minPesos(merchant.reteIcaMinGoodsUvt) ? goods : 0) + (services >= minPesos(merchant.reteIcaMinServicesUvt) ? services : 0);
    const amount = reteIcaAmount(base, merchant.reteIcaPerMil);
    if (amount > 0) out.push({ kind: 'RETEICA', concept: null, label: `ReteICA (${merchant.reteIcaPerMil.toLocaleString('es-CO')} por mil)`, base, rate: merchant.reteIcaPerMil / 10, amount });
  }
  return { withholdings: out, notes, reteIva };
}

/** Retenciones sugeridas (solo la lista). */
export function suggestWithholdings(lines: WithholdingLine[], supplier: SupplierTaxProfile, merchant: MerchantWithholdingSettings, params: YearWithholdingParams, ctx: WithholdingContext = {}): PurchaseWithholding[] {
  return computeSuggestedWithholdings(lines, supplier, merchant, params, ctx).withholdings;
}

// ───────────────────────── Cantidades y unidades de compra ─────────────────────────

/** Máximo de decimales de una cantidad de compra (kg, litros, metros). */
export const MAX_QUANTITY_DECIMALS = 3;

/** Cantidad en milésimas (entero) o null si no es positiva o tiene más de 3 decimales. */
export function quantityMilli(q: number): number | null {
  if (typeof q !== 'number' || !Number.isFinite(q) || q <= 0) return null;
  const m = Math.round(q * 1000);
  if (Math.abs(q * 1000 - m) > 1e-6 || m <= 0 || !Number.isSafeInteger(m)) return null;
  return m;
}

/** Unidades del inventario (enteras) = cantidad × factor de la unidad de compra; null si no da entero. */
export function baseQuantity(q: number, factor = 1): number | null {
  const m = quantityMilli(q);
  if (m === null || !Number.isSafeInteger(factor) || factor < 1) return null;
  const t = m * factor;
  return Number.isSafeInteger(t) && t % 1000 === 0 ? t / 1000 : null;
}

/** 12.5 → «12,5» (hasta 3 decimales, formato colombiano). */
export function formatQuantity(q: number): string {
  return q.toLocaleString('es-CO', { maximumFractionDigits: MAX_QUANTITY_DECIMALS });
}

/** Mensaje cuando la cantidad en la unidad de compra no da unidades enteras de inventario. */
export function fractionalQuantityMessage(q: number, unitName: string | null | undefined, factor = 1): string {
  const m = quantityMilli(q);
  if (m === null) return 'La cantidad debe ser mayor que 0 y tener máximo 3 decimales';
  if (factor <= 1) return `${formatQuantity(q)} ${unitName || 'unidades'} no es una cantidad entera de inventario: elige la unidad de compra (kg, litro, metro…) o escribe unidades enteras`;
  return `${formatQuantity(q)} ${unitName || 'unidades'} da ${formatQuantity((m * factor) / 1000)} unidades de inventario y deben ser enteras: usa una unidad que cuadre`;
}

/** Valor bruto de la línea = cantidad (hasta 3 decimales) × costo, redondeado al peso una sola vez (mitad hacia arriba). */
export function lineGross(quantity: number, unitCost: number): number {
  const m = quantityMilli(quantity);
  if (m === null) throw new Error('Cantidad inválida (mayor que 0 y máximo 3 decimales)');
  if (m % 1000 === 0) return (m / 1000) * unitCost;
  return Number((BigInt(m) * BigInt(unitCost) * 2n + 1000n) / 2000n);
}

// ───────────────────────── Líneas y totales ─────────────────────────

export type PurchaseLineInput = {
  /** Cantidad en la unidad de compra (hasta 3 decimales). */
  quantity: number;
  /** Costo por unidad ANTES de IVA, en pesos enteros. */
  unitCost: number;
  /** Descuento total de la línea (pesos). */
  discount?: number;
  taxCode: PurchaseTaxCode;
  /** IVA escrito a mano (p. ej. gasto rápido con el IVA del recibo). */
  taxOverride?: number | null;
};

export type PurchaseLineResult = { base: number; tax: number; deductibleIva: number; nonDeductibleTax: number; total: number };

/**
 * Totales de una línea de compra con enteros: base = cantidad × costo (la cantidad admite 3 decimales;
 * se redondea al peso una sola vez) − descuento; impuesto =
 * base × tarifa (redondeo al peso). El IVA es descontable si el comercio es responsable de IVA; si no, y
 * siempre el INC, suma al costo o al gasto.
 */
export function computePurchaseLine(l: PurchaseLineInput, ivaDeductible: boolean): PurchaseLineResult {
  if (quantityMilli(l.quantity) === null) throw new Error('Cantidad inválida (mayor que 0 y máximo 3 decimales)');
  if (!Number.isSafeInteger(l.unitCost) || l.unitCost < 0) throw new Error('Costo inválido');
  const discount = l.discount ?? 0;
  if (!Number.isSafeInteger(discount) || discount < 0) throw new Error('Descuento inválido');
  const base = lineGross(l.quantity, l.unitCost) - discount;
  if (base < 0) throw new Error('El descuento supera el valor de la línea');
  const t = PURCHASE_TAX_CODES[l.taxCode];
  if (!t) throw new Error('Impuesto inválido');
  const tax = l.taxOverride !== undefined && l.taxOverride !== null ? l.taxOverride : t.rate > 0 ? Math.floor((base * t.rate * 2 + 100) / 200) : 0;
  if (!Number.isSafeInteger(tax) || tax < 0) throw new Error('Impuesto inválido');
  const deductible = t.scheme === 'IVA' && ivaDeductible ? tax : 0;
  return { base, tax, deductibleIva: deductible, nonDeductibleTax: tax - deductible, total: base + tax };
}

export type PurchaseTotals = { subtotal: number; discount: number; tax: number; deductibleIva: number; nonDeductibleTax: number; total: number; withholding: number; payable: number };

export function purchaseTotals(lines: Array<PurchaseLineResult & { discount?: number }>, withholdings: Array<{ amount: number }>): PurchaseTotals {
  const sum = (f: (l: PurchaseLineResult & { discount?: number }) => number) => lines.reduce((s, l) => s + f(l), 0);
  const total = sum((l) => l.total);
  const withholding = withholdings.reduce((s, w) => s + w.amount, 0);
  return {
    subtotal: sum((l) => l.base),
    discount: sum((l) => l.discount ?? 0),
    tax: sum((l) => l.tax),
    deductibleIva: sum((l) => l.deductibleIva),
    nonDeductibleTax: sum((l) => l.nonDeductibleTax),
    total,
    withholding,
    payable: total - withholding,
  };
}

// ───────────────────────── Gastos ─────────────────────────

/** Categorías amigables de gasto: cada una con su papel en la regla contable (evento EXPENSE) y su cuenta PUC por defecto. */
export const EXPENSE_CATEGORIES = {
  RENT: { label: 'Arriendo', role: 'rent', account: '51201001', concept: 'ARRENDAMIENTOS' },
  UTILITIES: { label: 'Servicios públicos', role: 'utilities', account: '51359501', concept: 'NINGUNO' },
  INTERNET_PHONE: { label: 'Internet y teléfono', role: 'internet', account: '51353501', concept: 'NINGUNO' },
  ADVERTISING: { label: 'Publicidad', role: 'advertising', account: '52356001', concept: 'SERVICIOS' },
  TRANSPORT: { label: 'Transporte', role: 'transport', account: '52355001', concept: 'TRANSPORTE' },
  MAINTENANCE: { label: 'Mantenimiento', role: 'maintenance', account: '51451001', concept: 'SERVICIOS' },
  FEES: { label: 'Honorarios', role: 'fees', account: '51109501', concept: 'HONORARIOS' },
  STATIONERY: { label: 'Papelería', role: 'stationery', account: '51953001', concept: 'COMPRAS' },
  CLEANING: { label: 'Aseo', role: 'cleaning', account: '51952501', concept: 'COMPRAS' },
  OTHER: { label: 'Otros', role: 'other', account: '51959599', concept: 'NINGUNO' },
} as const satisfies Record<string, { label: string; role: string; account: string; concept: WithholdingConcept }>;
export type ExpenseCategory = keyof typeof EXPENSE_CATEGORIES;
export const EXPENSE_CATEGORY_KEYS = Object.keys(EXPENSE_CATEGORIES) as [ExpenseCategory, ...ExpenseCategory[]];

export const PURCHASE_INVOICE_TYPES = { INVOICE: 'Factura de compra', EXPENSE: 'Gasto' } as const;
export type PurchaseInvoiceType = keyof typeof PURCHASE_INVOICE_TYPES;

export const PURCHASE_INVOICE_STATUSES = {
  REGISTERED: 'Registrada',
  PENDING_RECEPTION: 'Mercancía por recibir',
  VOIDED: 'Anulada',
} as const;
export type PurchaseInvoiceStatus = keyof typeof PURCHASE_INVOICE_STATUSES;

/** Estado de pago (derivado del saldo y la fecha de vencimiento). */
export const PAYMENT_STATUSES = { PAID: 'Pagada', DUE_SOON: 'Por vencer', OVERDUE: 'Vencida', OPEN: 'Por pagar' } as const;
export type PaymentStatus = keyof typeof PAYMENT_STATUSES;

/** Días de «por vencer». */
export const DUE_SOON_DAYS = 7;

/** Tramos de antigüedad de cartera por pagar (días de vencida). */
export const AGING_BUCKETS = {
  notDue: 'Por vencer',
  d0_30: '0 a 30 días',
  d31_60: '31 a 60 días',
  d61_90: '61 a 90 días',
  d90plus: 'Más de 90 días',
} as const;
export type AgingBucket = keyof typeof AGING_BUCKETS;

/** Tramo según días entre el vencimiento y la fecha de corte (AAAA-MM-DD). Vence hoy = 0 días (0 a 30). */
export function agingBucket(dueDay: string, today: string): AgingBucket {
  const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${dueDay}T00:00:00Z`)) / 86_400_000);
  if (days < 0) return 'notDue';
  if (days <= 30) return 'd0_30';
  if (days <= 60) return 'd31_60';
  if (days <= 90) return 'd61_90';
  return 'd90plus';
}

/** ¿Se sugiere documento soporte? Proveedor persona natural no responsable de IVA y sin factura electrónica (CUFE). */
export function suggestSupportDocument(supplier: SupplierTaxProfile, cufe?: string | null): boolean {
  if (cufe) return false;
  if (supplier.personType !== 'NATURAL') return false;
  const resp = new Set((supplier.responsibilities ?? []).map((r) => r.toUpperCase()));
  if (supplier.regime === 'RESPONSABLE_IVA' || supplier.regime === 'SIMPLE' || resp.has('O-47')) return false;
  return true;
}

export const PURCHASE_MESSAGES = {
  NOT_FOUND: 'No encontramos esa compra.',
  VOIDED: 'Esta compra está anulada.',
  OVERPAY: 'El pago supera lo que le debes al proveedor en esa factura.',
  PENDING_RECEPTION: 'Primero confirma que recibiste la mercancía.',
  CUSTODIAN_ONLY: 'Solo la persona responsable de la caja menor (o un administrador) puede registrar estos gastos.',
  AI_REQUIRED: 'Leer el recibo con IA está en el plan Distribuidor. Puedes registrar el gasto escribiendo los datos.',
} as const;

// ───────────────────────── Esquemas (API y panel) ─────────────────────────

const text = (max: number) => z.string().trim().min(1).max(max).refine((v) => !/[<>]/.test(v), 'Texto inválido');
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)');
const money = z.number().int('Usa pesos enteros, sin decimales').min(0).max(2_000_000_000);
const qty = z
  .number()
  .positive('La cantidad debe ser mayor que 0')
  .max(1_000_000)
  .refine((v) => quantityMilli(v) !== null, 'La cantidad admite máximo 3 decimales');
const ratePct = z.number().min(0).max(100).refine((v) => Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-6, 'Máximo tres decimales');

export const conceptParamsSchema = z
  .object({
    concept: z.enum(WITHHOLDING_CONCEPT_KEYS),
    baseUvt: z.number().min(0).max(10_000),
    rate: ratePct,
    naturalRate: ratePct.optional(),
    nonDeclarantRate: ratePct.optional(),
    highAmountUvt: z.number().min(0).max(1_000_000).optional(),
    highAmountRate: ratePct.optional(),
    verified: z.boolean().default(false),
  })
  .strict();

/** Periodo de bases y tarifas (lo edita la plataforma por año). */
export const withholdingPeriodSchema = z
  .object({
    from: day,
    label: z.string().trim().min(1).max(120),
    source: z.string().trim().min(1).max(300),
    verified: z.boolean().default(false),
    concepts: z.array(conceptParamsSchema).min(1).max(40),
  })
  .strict();
export const withholdingPeriodsSchema = z
  .object({ periods: z.array(withholdingPeriodSchema).min(1).max(12) })
  .strict()
  .superRefine((v, ctx) => {
    const years = new Set(v.periods.map((p) => p.from.slice(0, 4)));
    if (years.size > 1) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['periods'], message: 'Todos los periodos deben ser del mismo año' });
    if (new Set(v.periods.map((p) => p.from)).size !== v.periods.length) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['periods'], message: 'Hay dos periodos con la misma fecha de inicio' });
  });

/** Proveedor rápido (se crea o se reutiliza como tercero con rol Proveedor). */
export const quickSupplierSchema = z
  .object({
    docType: z.enum(['CC', 'NIT', 'CE', 'PP', 'NIT_EXT', 'PEP', 'PPT', 'TI', 'RC']),
    docNumber: z.string().trim().regex(/^[0-9A-Za-z-]{3,20}$/, 'Número de documento inválido'),
    name: text(200),
    personType: z.enum(['NATURAL', 'JURIDICA']).optional(),
    regime: z.enum(['RESPONSABLE_IVA', 'NO_RESPONSABLE_IVA', 'SIMPLE']).optional(),
    responsibilities: z.array(z.string().regex(/^[A-Z0-9-]{2,10}$/)).max(6).optional(),
    email: z.string().trim().email().max(200).optional(),
    phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Teléfono inválido').optional(),
    /** Declara renta (null = no sabemos: se usa la tarifa de declarantes). */
    declarant: z.boolean().nullable().optional(),
  })
  .strict();

export const withholdingOverrideSchema = z
  .object({
    kind: z.enum(['RETEFUENTE', 'RETEIVA', 'RETEICA']),
    concept: z.enum(WITHHOLDING_CONCEPT_KEYS).nullable().optional(),
    base: money,
    rate: ratePct,
  })
  .strict();

export const purchaseLineSchema = z
  .object({
    /** Producto del catálogo (mercancía que entra al inventario) o línea libre (gasto/servicio). */
    variantId: z.string().uuid().optional(),
    description: text(200).optional(),
    /** Línea libre: categoría amigable de gasto o cuenta PUC específica (auxiliar de 8 dígitos). */
    expenseCategory: z.enum(EXPENSE_CATEGORY_KEYS).optional(),
    accountId: z.string().uuid().optional(),
    /** Cantidad en la unidad de compra (hasta 3 decimales: 12,5 kg). Sin `saleUnitId`, en unidades del inventario. */
    quantity: qty,
    /** Unidad de compra del producto (SaleUnit con su factor). Unidades de inventario = cantidad × factor (enteras). */
    saleUnitId: z.string().uuid().optional(),
    /** Costo por unidad de compra, sin IVA. */
    unitCost: money,
    discount: money.default(0),
    taxCode: z.enum(PURCHASE_TAX_CODE_KEYS).default('EXCLUIDO'),
    /** Concepto de retención (por defecto: compras para mercancía; el de la categoría para gastos). */
    withholdingConcept: z.enum(WITHHOLDING_CONCEPT_KEYS).optional(),
    /** Valor del AIU de la línea (vigilancia, aseo, servicios temporales): base de la retención. */
    aiuBase: money.optional(),
    supplierCode: z.string().trim().regex(/^[0-9A-Za-z._\-/ ]{1,40}$/, 'Código del proveedor inválido').optional(),
    barcode: z.string().trim().regex(/^[0-9A-Za-z-]{4,30}$/, 'Código de barras inválido').optional(),
  })
  .strict()
  .superRefine((l, ctx) => {
    if (!l.variantId && !l.description) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['description'], message: 'Escribe qué compraste' });
    if (!l.variantId && !l.expenseCategory && !l.accountId) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['expenseCategory'], message: 'Elige la categoría del gasto' });
    if (l.saleUnitId && !l.variantId) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['saleUnitId'], message: 'La unidad de compra solo aplica a productos del catálogo' });
    if (!l.variantId && !Number.isInteger(l.quantity)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['quantity'], message: 'En gastos o servicios la cantidad va entera: escribe 1 y el valor total' });
    if (l.aiuBase !== undefined && quantityMilli(l.quantity) !== null && l.aiuBase > lineGross(l.quantity, l.unitCost)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['aiuBase'], message: 'El AIU no puede superar el valor de la línea' });
    if (quantityMilli(l.quantity) !== null && l.discount > lineGross(l.quantity, l.unitCost)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['discount'], message: 'El descuento supera el valor de la línea' });
  });
export type PurchaseLineDto = z.infer<typeof purchaseLineSchema>;

export const purchaseInvoiceSchema = z
  .object({
    thirdPartyId: z.string().uuid().optional(),
    supplier: quickSupplierSchema.optional(),
    supplierInvoiceNumber: z.string().trim().regex(/^[0-9A-Za-z\-/ .]{1,40}$/, 'Número de factura inválido'),
    issueDate: day,
    dueDate: day.optional(),
    locationId: z.string().uuid(),
    cufe: z.string().trim().regex(/^[0-9a-fA-F]{40,128}$/, 'CUFE inválido').optional(),
    /** Factura electrónica recibida (Agente C): se vincula con el evento `einvoice.received.linked`. */
    receivedDocumentId: z.string().uuid().optional(),
    /** La mercancía aún no llegó: el bodeguero confirma la recepción después. */
    pendingReception: z.boolean().default(false),
    notes: text(500).optional(),
    lines: z.array(purchaseLineSchema).min(1, 'Agrega al menos una línea').max(300),
    /** Retenciones a mano (reemplazan las sugeridas). [] = sin retenciones. */
    withholdings: z.array(withholdingOverrideSchema).max(10).optional(),
  })
  .strict()
  .superRefine((p, ctx) => {
    if (!p.thirdPartyId && !p.supplier) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['thirdPartyId'], message: 'Elige o crea el proveedor' });
    if (p.dueDate && p.dueDate < p.issueDate) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['dueDate'], message: 'El vencimiento no puede ser antes de la fecha de la factura' });
  });
export type PurchaseInvoiceDto = z.infer<typeof purchaseInvoiceSchema>;

/** Convertir una entrada de mercancía de la fase 1 en factura de compra (no mueve inventario). */
export const convertEntrySchema = z
  .object({
    thirdPartyId: z.string().uuid().optional(),
    supplier: quickSupplierSchema.optional(),
    supplierInvoiceNumber: z.string().trim().regex(/^[0-9A-Za-z\-/ .]{1,40}$/, 'Número de factura inválido'),
    issueDate: day.optional(),
    dueDate: day.optional(),
    cufe: z.string().trim().regex(/^[0-9a-fA-F]{40,128}$/, 'CUFE inválido').optional(),
    /** IVA por producto (por defecto EXCLUIDO: el costo de la entrada se toma sin IVA). */
    taxes: z.array(z.object({ variantId: z.string().uuid(), taxCode: z.enum(PURCHASE_TAX_CODE_KEYS) }).strict()).max(500).optional(),
    withholdings: z.array(withholdingOverrideSchema).max(10).optional(),
    notes: text(500).optional(),
  })
  .strict()
  .superRefine((p, ctx) => {
    if (!p.thirdPartyId && !p.supplier) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['thirdPartyId'], message: 'Elige o crea el proveedor' });
  });

export const voidSchema = z.object({ reason: text(300).refine((v) => v.length >= 5, 'Escribe el motivo (mínimo 5 caracteres)') }).strict();

export const creditNoteSchema = z
  .object({
    invoiceId: z.string().uuid(),
    supplierNoteNumber: z.string().trim().regex(/^[0-9A-Za-z\-/ .]{1,40}$/, 'Número inválido'),
    issueDate: day,
    reason: text(300),
    cufe: z.string().trim().regex(/^[0-9a-fA-F]{40,128}$/, 'CUFE inválido').optional(),
    /** Devolver al proveedor la mercancía (sale del inventario). false = solo descuento en precio. */
    returnStock: z.boolean().default(true),
    lines: z
      .array(
        z
          .object({
            invoiceLineId: z.string().uuid(),
            /** Cantidad devuelta en la unidad de compra de la línea (hasta 3 decimales). */
            quantity: qty.optional(),
            /** Valor sin IVA a descontar (descuentos o líneas de gasto). */
            amount: money.optional(),
          })
          .strict()
          .refine((l) => l.quantity !== undefined || (l.amount ?? 0) > 0, 'Indica unidades o valor'),
      )
      .min(1)
      .max(300),
  })
  .strict();

export const PAYMENT_METHODS_OUT = ['CASH', 'TRANSFER', 'CARD', 'NEQUI', 'DAVIPLATA', 'BRE_B'] as const;
export type PaymentMethodOut = (typeof PAYMENT_METHODS_OUT)[number];

/** De dónde sale el dinero: una cuenta de caja/banco/billetera (11…) o un medio (usa las cuentas de Contabilidad → Reglas). */
const paidFromShape = { fromAccountId: z.string().uuid().optional(), method: z.enum(PAYMENT_METHODS_OUT).optional() };

export const supplierPaymentSchema = z
  .object({
    thirdPartyId: z.string().uuid(),
    date: day,
    ...paidFromShape,
    reference: text(80).optional(),
    notes: text(300).optional(),
    /** Total pagado. Sin `allocations` se reparte entre las facturas más antiguas. */
    amount: money.refine((v) => v > 0, 'El pago debe ser mayor a $0').optional(),
    allocations: z.array(z.object({ invoiceId: z.string().uuid(), amount: money.refine((v) => v > 0, 'Valor inválido') }).strict()).min(1).max(200).optional(),
  })
  .strict()
  .refine((p) => p.amount !== undefined || p.allocations?.length, { message: 'Indica el valor del pago o las facturas que pagas', path: ['amount'] });

export const expenseSchema = z
  .object({
    date: day,
    category: z.enum(EXPENSE_CATEGORY_KEYS),
    /** Lo que pagaste o debes, IVA incluido. */
    amount: money.refine((v) => v > 0, 'El gasto debe ser mayor a $0'),
    /** IVA incluido en el valor (si el recibo lo discrimina). */
    iva: money.optional(),
    description: text(200),
    thirdPartyId: z.string().uuid().optional(),
    supplier: quickSupplierSchema.optional(),
    supplierInvoiceNumber: z.string().trim().regex(/^[0-9A-Za-z\-/ .]{1,40}$/).optional(),
    locationId: z.string().uuid().optional(),
    accountId: z.string().uuid().optional(),
    /** Pagado ya (de caja, banco o billetera) o a crédito (queda por pagar al proveedor). */
    onCredit: z.boolean().default(false),
    dueDate: day.optional(),
    ...paidFromShape,
    withholdings: z.array(withholdingOverrideSchema).max(10).optional(),
  })
  .strict()
  .superRefine((e, ctx) => {
    if ((e.iva ?? 0) >= e.amount) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['iva'], message: 'El IVA debe ser menor que el valor del gasto' });
    if (e.onCredit && !e.thirdPartyId && !e.supplier) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['thirdPartyId'], message: 'Para dejarlo por pagar, indica a quién le debes' });
  });

export const purchaseSettingsSchema = z
  .object({
    withholdingAgent: z.boolean().optional(),
    reteIvaAgent: z.boolean().optional(),
    /** Por qué practicas ReteIVA (null = según el RUT del comercio). */
    reteIvaAgentType: z.enum(RETEIVA_AGENT_TYPE_KEYS).nullable().optional(),
    reteIcaPerMil: z.number().min(0).max(30).refine((v) => Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-6, 'Máximo tres decimales').optional(),
    ivaDeductible: z.boolean().optional(),
    /** Bases mínimas municipales de ReteICA en UVT (0 = sin base). Ej. Bogotá: 27 bienes, 4 servicios. */
    reteIcaMinGoodsUvt: z.number().min(0).max(1000).refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'Máximo dos decimales').optional(),
    reteIcaMinServicesUvt: z.number().min(0).max(1000).refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'Máximo dos decimales').optional(),
    expenseAccounts: z.array(z.object({ category: z.enum(EXPENSE_CATEGORY_KEYS), accountId: z.string().uuid() }).strict()).max(20).optional(),
  })
  .strict();

export const pettyCashFundSchema = z
  .object({
    locationId: z.string().uuid(),
    name: text(80),
    custodianUserId: z.string().uuid(),
    amount: money.refine((v) => v > 0, 'El fondo debe ser mayor a $0'),
    date: day.optional(),
    ...paidFromShape,
  })
  .strict();

export const pettyCashFundUpdateSchema = z.object({ name: text(80).optional(), custodianUserId: z.string().uuid().optional(), active: z.boolean().optional() }).strict();

export const pettyCashExpenseSchema = z
  .object({
    date: day,
    category: z.enum(EXPENSE_CATEGORY_KEYS),
    amount: money.refine((v) => v > 0, 'El gasto debe ser mayor a $0'),
    iva: money.optional(),
    description: text(200),
    thirdPartyId: z.string().uuid().optional(),
  })
  .strict()
  .refine((e) => (e.iva ?? 0) < e.amount, { message: 'El IVA debe ser menor que el valor del gasto', path: ['iva'] });

export const pettyCashReimburseSchema = z.object({ date: day.optional(), ...paidFromShape }).strict();
export const pettyCashCountSchema = z.object({ counted: money, date: day.optional(), notes: text(300).optional() }).strict();
