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

/** Conceptos de retención en la fuente y el papel (rol) de la regla contable de cada uno. */
export const WITHHOLDING_CONCEPTS = {
  COMPRAS: { label: 'Compras', role: 'purchases', help: 'Mercancía y bienes en general.' },
  SERVICIOS: { label: 'Servicios en general', role: 'services', help: 'Mantenimiento, aseo, publicidad, otros servicios.' },
  HONORARIOS: { label: 'Honorarios', role: 'fees', help: 'Contador, abogado y otros profesionales.' },
  ARRENDAMIENTOS: { label: 'Arrendamiento de inmuebles', role: 'rent', help: 'Arriendo del local o bodega.' },
  TRANSPORTE: { label: 'Transporte de carga', role: 'transport', help: 'Fletes y acarreos.' },
  RESTAURANTES: { label: 'Hoteles y restaurantes', role: 'services', help: 'Alimentación y hospedaje.' },
  NINGUNO: { label: 'Sin retención', role: null, help: 'No aplica retención en la fuente.' },
} as const;
export type WithholdingConcept = keyof typeof WITHHOLDING_CONCEPTS;
export const WITHHOLDING_CONCEPT_KEYS = Object.keys(WITHHOLDING_CONCEPTS) as [WithholdingConcept, ...WithholdingConcept[]];

export type ConceptParams = {
  concept: WithholdingConcept;
  /** Base mínima en UVT (desde la cual se retiene). */
  baseUvt: number;
  /** Tarifa general en %, p. ej. 2.5. */
  rate: number;
  /** Tarifa para personas naturales, si es distinta (p. ej. honorarios 10 %). */
  naturalRate?: number;
  verified: boolean;
};

/**
 * Bases y tarifas por año (POR VALIDAR con el contador). 2025: valores generales históricos (DUR 1625 de
 * 2016). 2026: bases mínimas de compras (10 UVT) y servicios (2 UVT) según el Decreto 0572 de 2025 —
 * confirmar tarifas y bases con la norma vigente antes de producción.
 */
export const RETEFUENTE_DEFAULTS: Record<number, ConceptParams[]> = {
  2025: [
    { concept: 'COMPRAS', baseUvt: 27, rate: 2.5, verified: false },
    { concept: 'SERVICIOS', baseUvt: 4, rate: 4, naturalRate: 6, verified: false },
    { concept: 'HONORARIOS', baseUvt: 0, rate: 11, naturalRate: 10, verified: false },
    { concept: 'ARRENDAMIENTOS', baseUvt: 27, rate: 3.5, verified: false },
    { concept: 'TRANSPORTE', baseUvt: 4, rate: 1, verified: false },
    { concept: 'RESTAURANTES', baseUvt: 4, rate: 3.5, verified: false },
  ],
  2026: [
    { concept: 'COMPRAS', baseUvt: 10, rate: 2.5, verified: false },
    { concept: 'SERVICIOS', baseUvt: 2, rate: 4, naturalRate: 6, verified: false },
    { concept: 'HONORARIOS', baseUvt: 0, rate: 11, naturalRate: 10, verified: false },
    { concept: 'ARRENDAMIENTOS', baseUvt: 10, rate: 3.5, verified: false },
    { concept: 'TRANSPORTE', baseUvt: 2, rate: 1, verified: false },
    { concept: 'RESTAURANTES', baseUvt: 2, rate: 3.5, verified: false },
  ],
};

/** Conceptos de un año: los guardados en FiscalYearParams o la semilla del año (o del más cercano anterior). */
export function retefuenteConceptsFor(year: number, stored?: unknown): ConceptParams[] {
  const parsed = z.array(conceptParamsSchema).safeParse(stored);
  if (parsed.success && parsed.data.length) return parsed.data as ConceptParams[];
  const years = Object.keys(RETEFUENTE_DEFAULTS).map(Number).sort((a, b) => a - b);
  const y = [...years].reverse().find((x) => x <= year) ?? years[0]!;
  return RETEFUENTE_DEFAULTS[y]!;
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
};

export type MerchantWithholdingSettings = {
  /** El comercio es agente de retención en la fuente. */
  withholdingAgent: boolean;
  /** El comercio practica ReteIVA (gran contribuyente o agente designado). */
  reteIvaAgent: boolean;
  /** Tarifa de ReteICA por mil (0 = no practica). */
  reteIcaPerMil: number;
};

export type YearWithholdingParams = { uvt: number; reteivaRate: number; concepts: ConceptParams[] };

/**
 * Retenciones sugeridas para una compra. Reglas (propuesta, ver docs):
 *  - Retefuente: si el comercio es agente; no a autorretenedores (O-15) ni al Régimen Simple; por
 *    concepto cuando la base del concepto alcanza la base mínima en UVT.
 *  - ReteIVA: si el comercio la practica, el proveedor es responsable de IVA, hay IVA y la base de la
 *    compra alcanza la base mínima del concepto principal.
 *  - ReteICA: si el comercio configuró una tarifa por mil (sobre la base sin IVA).
 */
export function suggestWithholdings(
  lines: Array<{ concept: WithholdingConcept | null; base: number; iva: number }>,
  supplier: SupplierTaxProfile,
  merchant: MerchantWithholdingSettings,
  params: YearWithholdingParams,
): PurchaseWithholding[] {
  const out: PurchaseWithholding[] = [];
  const resp = new Set((supplier.responsibilities ?? []).map((r) => r.toUpperCase()));
  const simple = supplier.regime === 'SIMPLE' || resp.has('O-47');
  const selfWithholder = resp.has('O-15');
  const natural = supplier.personType === 'NATURAL';
  const byConcept = new Map<WithholdingConcept, { base: number; iva: number }>();
  for (const l of lines) {
    if (!l.concept || l.concept === 'NINGUNO') continue;
    const g = byConcept.get(l.concept) ?? { base: 0, iva: 0 };
    g.base += Math.max(0, l.base);
    g.iva += Math.max(0, l.iva);
    byConcept.set(l.concept, g);
  }
  const meets = (concept: WithholdingConcept, base: number) => {
    const p = params.concepts.find((c) => c.concept === concept);
    return p ? base >= Math.ceil(p.baseUvt * params.uvt) : false;
  };
  if (merchant.withholdingAgent && !simple && !selfWithholder) {
    for (const [concept, g] of byConcept) {
      const p = params.concepts.find((c) => c.concept === concept);
      if (!p || !meets(concept, g.base)) continue;
      const rate = natural && p.naturalRate !== undefined ? p.naturalRate : p.rate;
      const amount = withholdingAmount(g.base, rate);
      if (amount > 0) out.push({ kind: 'RETEFUENTE', concept, label: `Retención en la fuente · ${WITHHOLDING_CONCEPTS[concept].label}`, base: g.base, rate, amount });
    }
  }
  const responsible = supplier.regime === 'RESPONSABLE_IVA';
  if (merchant.reteIvaAgent && responsible) {
    let ivaBase = 0;
    for (const [concept, g] of byConcept) if (meets(concept, g.base)) ivaBase += g.iva;
    const amount = withholdingAmount(ivaBase, params.reteivaRate);
    if (amount > 0) out.push({ kind: 'RETEIVA', concept: null, label: 'ReteIVA', base: ivaBase, rate: params.reteivaRate, amount });
  }
  if (merchant.reteIcaPerMil > 0) {
    const base = lines.reduce((s, l) => s + Math.max(0, l.base), 0);
    const amount = reteIcaAmount(base, merchant.reteIcaPerMil);
    if (amount > 0) out.push({ kind: 'RETEICA', concept: null, label: `ReteICA (${merchant.reteIcaPerMil} por mil)`, base, rate: merchant.reteIcaPerMil / 10, amount });
  }
  return out;
}

// ───────────────────────── Líneas y totales ─────────────────────────

export type PurchaseLineInput = {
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
 * Totales de una línea de compra con enteros: base = cantidad × costo − descuento; impuesto =
 * base × tarifa (redondeo al peso). El IVA es descontable si el comercio es responsable de IVA; si no, y
 * siempre el INC, suma al costo o al gasto.
 */
export function computePurchaseLine(l: PurchaseLineInput, ivaDeductible: boolean): PurchaseLineResult {
  if (!Number.isSafeInteger(l.quantity) || l.quantity <= 0) throw new Error('Cantidad inválida');
  if (!Number.isSafeInteger(l.unitCost) || l.unitCost < 0) throw new Error('Costo inválido');
  const discount = l.discount ?? 0;
  if (!Number.isSafeInteger(discount) || discount < 0) throw new Error('Descuento inválido');
  const base = l.quantity * l.unitCost - discount;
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
const ratePct = z.number().min(0).max(100).refine((v) => Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-6, 'Máximo tres decimales');

export const conceptParamsSchema = z
  .object({
    concept: z.enum(WITHHOLDING_CONCEPT_KEYS),
    baseUvt: z.number().min(0).max(10_000),
    rate: ratePct,
    naturalRate: ratePct.optional(),
    verified: z.boolean().default(false),
  })
  .strict();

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
    quantity: z.number().int().min(1).max(1_000_000),
    unitCost: money,
    discount: money.default(0),
    taxCode: z.enum(PURCHASE_TAX_CODE_KEYS).default('EXCLUIDO'),
    /** Concepto de retención (por defecto: compras para mercancía; el de la categoría para gastos). */
    withholdingConcept: z.enum(WITHHOLDING_CONCEPT_KEYS).optional(),
    supplierCode: z.string().trim().regex(/^[0-9A-Za-z._\-/ ]{1,40}$/, 'Código del proveedor inválido').optional(),
    barcode: z.string().trim().regex(/^[0-9A-Za-z-]{4,30}$/, 'Código de barras inválido').optional(),
  })
  .strict()
  .superRefine((l, ctx) => {
    if (!l.variantId && !l.description) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['description'], message: 'Escribe qué compraste' });
    if (!l.variantId && !l.expenseCategory && !l.accountId) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['expenseCategory'], message: 'Elige la categoría del gasto' });
    if (l.discount > l.quantity * l.unitCost) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['discount'], message: 'El descuento supera el valor de la línea' });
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
            /** Unidades devueltas (líneas de mercancía). */
            quantity: z.number().int().min(1).max(1_000_000).optional(),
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
    reteIcaPerMil: z.number().min(0).max(30).refine((v) => Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-6, 'Máximo tres decimales').optional(),
    ivaDeductible: z.boolean().optional(),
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
