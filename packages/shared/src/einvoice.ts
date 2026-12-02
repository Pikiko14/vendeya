import { z } from 'zod';

/**
 * Facturación electrónica DIAN — núcleo determinístico (sin IA, sin red, sin fechas implícitas).
 *
 * Referencia normativa (validar con el proveedor tecnológico antes de producción):
 *  - Resolución DIAN 000165 de 2023 y su Anexo Técnico de Factura Electrónica de Venta v1.9 (UBL 2.1).
 *  - Códigos de tributos (lista 13.2.2 del anexo): 01 IVA · 04 INC · 05 ReteIVA · 06 ReteRenta · 07 ReteICA.
 *  - Tipos de documento de identificación (lista 13.2.1): 13 CC · 31 NIT · 22 CE · 41 Pasaporte ·
 *    42 Doc. extranjero · 11 Registro civil · 12 Tarjeta de identidad · 47 PEP · 48 PPT.
 * Todos los valores se manejan en CENTAVOS enteros: nada de flotantes en dinero.
 * Las tarifas de retención, bases en UVT y el valor de la UVT viven en una tabla por año (BD), nunca aquí.
 */

// ───────────────────────── Identificación ─────────────────────────

export const ID_TYPES = {
  CC: { code: '13', label: 'Cédula de ciudadanía' },
  NIT: { code: '31', label: 'NIT' },
  CE: { code: '22', label: 'Cédula de extranjería' },
  PASAPORTE: { code: '41', label: 'Pasaporte' },
  DOC_EXTRANJERO: { code: '42', label: 'Documento de identificación extranjero' },
  TI: { code: '12', label: 'Tarjeta de identidad' },
  RC: { code: '11', label: 'Registro civil' },
  PEP: { code: '47', label: 'Permiso especial de permanencia (PEP)' },
  PPT: { code: '48', label: 'Permiso por protección temporal (PPT)' },
} as const;
export type IdType = keyof typeof ID_TYPES;
export const ID_TYPE_KEYS = Object.keys(ID_TYPES) as [IdType, ...IdType[]];

/** Consumidor final (DIAN): identificación genérica 222222222222 con tipo CC. */
export const FINAL_CONSUMER = { idType: 'CC' as IdType, idNumber: '222222222222', name: 'Consumidor final' };

/**
 * Dígito de verificación del NIT (algoritmo DIAN, módulo 11 con pesos primos).
 * Recibe solo los dígitos del NIT sin DV.
 */
export function nitCheckDigit(nit: string): number {
  const digits = nit.replace(/\D/g, '');
  if (!digits || digits.length > 15) throw new Error('NIT inválido');
  const weights = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    sum += Number(digits[digits.length - 1 - i]) * weights[i]!;
  }
  const r = sum % 11;
  return r > 1 ? 11 - r : r;
}

// ───────────────────────── Responsabilidades y régimen ─────────────────────────

/** Responsabilidades fiscales del RUT (casilla 53) admitidas en la factura (anexo, lista 13.2.6.1). */
export const FISCAL_RESPONSIBILITIES = {
  'O-13': 'Gran contribuyente',
  'O-15': 'Autorretenedor',
  'O-23': 'Agente de retención IVA',
  'O-47': 'Régimen simple de tributación',
  'R-99-PN': 'No aplica – Otros',
} as const;
export type FiscalResponsibility = keyof typeof FISCAL_RESPONSIBILITIES;
export const FISCAL_RESPONSIBILITY_KEYS = Object.keys(FISCAL_RESPONSIBILITIES) as [FiscalResponsibility, ...FiscalResponsibility[]];

export const TAX_REGIMES = { RESPONSABLE_IVA: 'Responsable de IVA', NO_RESPONSABLE_IVA: 'No responsable de IVA', SIMPLE: 'Régimen simple de tributación' } as const;
export type TaxRegime = keyof typeof TAX_REGIMES;
export const PERSON_TYPES = { NATURAL: 'Persona natural', JURIDICA: 'Persona jurídica' } as const;
export type PersonType = keyof typeof PERSON_TYPES;

// ───────────────────────── Impuestos ─────────────────────────

/** Tributos DIAN (lista 13.2.2). */
export const TAX_SCHEMES = { IVA: '01', INC: '04', RETEIVA: '05', RETEFUENTE: '06', RETEICA: '07' } as const;

/**
 * Tratamiento tributario de un producto. Los precios de venta en VendeYa INCLUYEN el impuesto,
 * así que la base se obtiene descontándolo: base = bruto × 100 / (100 + tarifa).
 *  - IVA_19 / IVA_5: gravados. IVA_0: exento (tarifa 0 %, se reporta el IVA en 0).
 *  - EXCLUIDO: no causa IVA (no se reporta línea de IVA).
 *  - INC_8: impuesto nacional al consumo (restaurantes, bares). No es IVA.
 */
export const TAX_CODES = {
  IVA_19: { scheme: 'IVA', rate: 19, label: 'IVA 19 %' },
  IVA_5: { scheme: 'IVA', rate: 5, label: 'IVA 5 %' },
  IVA_0: { scheme: 'IVA', rate: 0, label: 'Exento de IVA (0 %)' },
  EXCLUIDO: { scheme: null, rate: 0, label: 'Excluido de IVA' },
  INC_8: { scheme: 'INC', rate: 8, label: 'Impuesto al consumo (INC) 8 %' },
} as const;
export type TaxCode = keyof typeof TAX_CODES;
export const TAX_CODE_KEYS = Object.keys(TAX_CODES) as [TaxCode, ...TaxCode[]];

/** Tarifa histórica del producto (taxRate entero) → código tributario. 8 % solo existe como INC. */
export function taxCodeFromRate(rate: number, inc = false): TaxCode {
  if (inc || rate === 8) return 'INC_8';
  if (rate >= 19) return 'IVA_19';
  if (rate === 5) return 'IVA_5';
  return 'EXCLUIDO';
}

// ───────────────────────── Parámetros por año (tabla en BD) ─────────────────────────

/** Valores tributarios de un año. Se guardan en la BD (FiscalYearParams) y se editan en plataforma. */
export const fiscalYearParamsSchema = z
  .object({
    year: z.number().int().min(2020).max(2100),
    /** Valor de la UVT en pesos (entero). */
    uvt: z.number().int().positive(),
    /** Retención en la fuente por compras (declarantes): tarifa en puntos básicos (250 = 2,5 %) y base mínima en UVT. */
    retefuenteRateBp: z.number().int().min(0).max(10000),
    retefuenteBaseUvt: z.number().min(0),
    /** ReteIVA: porcentaje del IVA (en puntos básicos; 1500 = 15 %). */
    reteivaRateBp: z.number().int().min(0).max(10000),
    reteivaBaseUvt: z.number().min(0),
    /** Fuente oficial del dato (resolución) y si ya se verificó contra ella. */
    source: z.string().max(200),
    verified: z.boolean(),
  })
  .strict();
export type FiscalYearParams = z.infer<typeof fiscalYearParamsSchema>;

// ───────────────────────── Cálculo ─────────────────────────

export interface InvoiceLineInput {
  description: string;
  /** Cantidad en unidades (entero; las fracciones se expresan con la unidad de venta). */
  quantity: number;
  /** Precio unitario CON impuesto, en centavos. */
  unitPriceGross: number;
  /** Descuento total de la línea CON impuesto, en centavos (≥ 0). */
  discountGross?: number;
  taxCode: TaxCode;
  sku?: string;
}

export interface RetentionInput {
  /** Retención en la fuente: tarifa en puntos básicos (250 = 2,5 %). */
  retefuenteBp?: number;
  /** ReteIVA sobre el IVA (puntos básicos; 1500 = 15 %). */
  reteivaBp?: number;
  /** ReteICA: tarifa por mil en milésimas (9660 = 9,66 ‰). */
  reteicaPerMilThousandths?: number;
}

export interface InvoiceLineResult extends InvoiceLineInput {
  lineNumber: number;
  /** Bruto de la línea (con impuesto, después del descuento). */
  gross: number;
  /** Base gravable / valor de la línea sin impuesto (LineExtensionAmount). */
  base: number;
  tax: number;
  scheme: 'IVA' | 'INC' | null;
  rate: number;
}

export interface TaxSubtotal {
  scheme: 'IVA' | 'INC';
  schemeCode: string;
  rate: number;
  base: number;
  tax: number;
}

export interface WithholdingResult {
  scheme: 'RETEFUENTE' | 'RETEIVA' | 'RETEICA';
  schemeCode: string;
  base: number;
  /** Tarifa expresada para mostrar (ej. "2,5 %", "9,66 ‰"). */
  rateLabel: string;
  amount: number;
}

export interface InvoiceTotals {
  lines: InvoiceLineResult[];
  taxSubtotals: TaxSubtotal[];
  withholdings: WithholdingResult[];
  /** Suma de bases (LineExtensionAmount). */
  lineExtension: number;
  /** Bases de las líneas que causan impuesto (TaxExclusiveAmount). */
  taxExclusive: number;
  /** Base + impuestos (TaxInclusiveAmount). */
  taxInclusive: number;
  taxTotal: number;
  ivaTotal: number;
  incTotal: number;
  /** Valor a pagar (PayableAmount). Las retenciones son informativas: las aplica el comprador. */
  payable: number;
  withholdingTotal: number;
  /** Neto que recibiría el vendedor si el comprador practica las retenciones. */
  netAfterWithholdings: number;
}

/** Redondeo al entero más cercano, mitades hacia arriba (determinístico, sin flotantes en el resultado). */
function roundHalfUp(numerator: bigint, denominator: bigint): number {
  const q = numerator / denominator;
  const r = numerator % denominator;
  return Number(r * 2n >= denominator ? q + 1n : q);
}

/**
 * Calcula una factura a partir de precios CON impuesto (centavos enteros).
 * Garantías: base + impuesto = bruto en cada línea (cuadra al centavo con el pedido) y los
 * totales son la suma exacta de las líneas. Las retenciones se calculan solo si superan la base
 * mínima del año (en UVT) y son informativas.
 */
export function computeInvoice(
  input: InvoiceLineInput[],
  opts: { retentions?: RetentionInput; params?: Pick<FiscalYearParams, 'uvt' | 'retefuenteBaseUvt' | 'reteivaBaseUvt'> } = {},
): InvoiceTotals {
  if (!input.length) throw new Error('La factura debe tener al menos una línea');
  if (input.length > 500) throw new Error('Demasiadas líneas');
  const lines: InvoiceLineResult[] = input.map((l, i) => {
    if (!Number.isInteger(l.quantity) || l.quantity <= 0) throw new Error(`Línea ${i + 1}: cantidad inválida`);
    if (!Number.isInteger(l.unitPriceGross) || l.unitPriceGross < 0) throw new Error(`Línea ${i + 1}: precio inválido`);
    const discount = l.discountGross ?? 0;
    if (!Number.isInteger(discount) || discount < 0) throw new Error(`Línea ${i + 1}: descuento inválido`);
    const gross = l.unitPriceGross * l.quantity - discount;
    if (gross < 0) throw new Error(`Línea ${i + 1}: el descuento supera el valor`);
    const t = TAX_CODES[l.taxCode];
    if (!t) throw new Error(`Línea ${i + 1}: tratamiento tributario inválido`);
    const base = t.rate > 0 ? roundHalfUp(BigInt(gross) * 100n, BigInt(100 + t.rate)) : gross;
    return { ...l, discountGross: discount, lineNumber: i + 1, gross, base, tax: gross - base, scheme: t.scheme, rate: t.rate };
  });

  const groups = new Map<string, TaxSubtotal>();
  for (const l of lines) {
    if (!l.scheme) continue;
    const key = `${l.scheme}:${l.rate}`;
    const g = groups.get(key) ?? { scheme: l.scheme, schemeCode: TAX_SCHEMES[l.scheme], rate: l.rate, base: 0, tax: 0 };
    g.base += l.base;
    g.tax += l.tax;
    groups.set(key, g);
  }
  const taxSubtotals = [...groups.values()].sort((a, b) => a.schemeCode.localeCompare(b.schemeCode) || b.rate - a.rate);
  const lineExtension = lines.reduce((s, l) => s + l.base, 0);
  const taxTotal = lines.reduce((s, l) => s + l.tax, 0);
  const ivaTotal = taxSubtotals.filter((t) => t.scheme === 'IVA').reduce((s, t) => s + t.tax, 0);
  const incTotal = taxSubtotals.filter((t) => t.scheme === 'INC').reduce((s, t) => s + t.tax, 0);
  const taxExclusive = taxSubtotals.reduce((s, t) => s + t.base, 0);
  const payable = lineExtension + taxTotal;

  const withholdings: WithholdingResult[] = [];
  const r = opts.retentions ?? {};
  const uvtCents = opts.params ? opts.params.uvt * 100 : null;
  const meetsBase = (baseUvt: number | undefined, amount: number) => uvtCents === null || baseUvt === undefined || amount >= Math.ceil(baseUvt * uvtCents);
  if (r.retefuenteBp && r.retefuenteBp > 0 && meetsBase(opts.params?.retefuenteBaseUvt, lineExtension)) {
    withholdings.push({ scheme: 'RETEFUENTE', schemeCode: TAX_SCHEMES.RETEFUENTE, base: lineExtension, rateLabel: `${(r.retefuenteBp / 100).toLocaleString('es-CO')} %`, amount: roundHalfUp(BigInt(lineExtension) * BigInt(r.retefuenteBp), 10000n) });
  }
  if (r.reteivaBp && r.reteivaBp > 0 && ivaTotal > 0 && meetsBase(opts.params?.reteivaBaseUvt, lineExtension)) {
    withholdings.push({ scheme: 'RETEIVA', schemeCode: TAX_SCHEMES.RETEIVA, base: ivaTotal, rateLabel: `${(r.reteivaBp / 100).toLocaleString('es-CO')} %`, amount: roundHalfUp(BigInt(ivaTotal) * BigInt(r.reteivaBp), 10000n) });
  }
  if (r.reteicaPerMilThousandths && r.reteicaPerMilThousandths > 0) {
    withholdings.push({ scheme: 'RETEICA', schemeCode: TAX_SCHEMES.RETEICA, base: lineExtension, rateLabel: `${(r.reteicaPerMilThousandths / 1000).toLocaleString('es-CO')} ‰`, amount: roundHalfUp(BigInt(lineExtension) * BigInt(r.reteicaPerMilThousandths), 1000000n) });
  }
  const withholdingTotal = withholdings.reduce((s, w) => s + w.amount, 0);
  return { lines, taxSubtotals, withholdings, lineExtension, taxExclusive, taxInclusive: payable, taxTotal, ivaTotal, incTotal, payable, withholdingTotal, netAfterWithholdings: payable - withholdingTotal };
}

// ───────────────────────── Documentos y estados ─────────────────────────

export const DOCUMENT_TYPES = {
  INVOICE: { code: '01', label: 'Factura electrónica de venta' },
  CREDIT_NOTE: { code: '91', label: 'Nota crédito' },
  DEBIT_NOTE: { code: '92', label: 'Nota débito' },
  POS: { code: '20', label: 'Documento equivalente POS electrónico' },
  /** Documento soporte en adquisiciones a no obligados a facturar (Resolución DIAN 000167 de 2021). */
  SUPPORT_DOCUMENT: { code: '05', label: 'Documento soporte' },
  /** Nota de ajuste al documento soporte. */
  SUPPORT_ADJUSTMENT_NOTE: { code: '95', label: 'Nota de ajuste al documento soporte' },
} as const;
export type EDocumentType = keyof typeof DOCUMENT_TYPES;
/** Tipos del documento soporte (compras a no obligados): no son ventas ni cuentan en los reportes de facturación. */
export const SUPPORT_DOCUMENT_TYPES = ['SUPPORT_DOCUMENT', 'SUPPORT_ADJUSTMENT_NOTE'] as const;
export type SupportDocumentType = (typeof SUPPORT_DOCUMENT_TYPES)[number];
export const isSupportDocumentType = (t: string): t is SupportDocumentType => (SUPPORT_DOCUMENT_TYPES as readonly string[]).includes(t);

export const EDOC_STATUSES = ['DRAFT', 'QUEUED', 'SENT', 'ACCEPTED', 'REJECTED', 'VOIDED'] as const;
export type EDocStatus = (typeof EDOC_STATUSES)[number];
export const EDOC_STATUS_LABELS: Record<EDocStatus, string> = {
  DRAFT: 'Borrador',
  QUEUED: 'En cola',
  SENT: 'Enviada',
  ACCEPTED: 'Aceptada por la DIAN',
  REJECTED: 'Rechazada',
  VOIDED: 'Anulada (nota crédito)',
};

/** Conceptos de corrección de nota crédito (anexo, lista 13.2.4). */
export const CREDIT_NOTE_REASONS = {
  '1': 'Devolución parcial de los bienes y/o no aceptación parcial del servicio',
  '2': 'Anulación de factura electrónica',
  '3': 'Rebaja o descuento parcial o total',
  '4': 'Ajuste de precio',
  '5': 'Descuento comercial por pronto pago',
  '6': 'Descuento comercial por volumen de ventas',
} as const;
/** Conceptos de corrección de nota débito (lista 13.2.5). */
export const DEBIT_NOTE_REASONS = {
  '1': 'Intereses',
  '2': 'Gastos por cobrar',
  '3': 'Cambio del valor',
  '4': 'Otros',
} as const;

/** Pasos del asistente de habilitación. */
export const ENABLEMENT_STEPS = ['RUT', 'DIAN_ENABLEMENT', 'PROVIDER', 'TEST_SET', 'PRODUCTION'] as const;
export type EnablementStep = (typeof ENABLEMENT_STEPS)[number];

// ───────────────────────── Validaciones de entrada ─────────────────────────

const plain = (max: number) => z.string().trim().min(1).max(max).refine((v) => !/[<>]/.test(v), 'Texto inválido');
/** Código DANE de municipio: 5 dígitos (2 del departamento + 3 del municipio). */
export const daneCodeSchema = z.string().regex(/^\d{5}$/, 'Código DANE inválido (5 dígitos)');

export const fiscalPartySchema = z
  .object({
    personType: z.enum(['NATURAL', 'JURIDICA']),
    idType: z.enum(ID_TYPE_KEYS),
    idNumber: z.string().trim().regex(/^[0-9A-Za-z-]{3,20}$/, 'Número de documento inválido'),
    /** DV: requerido para NIT; si viene, debe coincidir con el calculado. */
    dv: z.number().int().min(0).max(9).optional(),
    name: plain(200),
    tradeName: plain(200).optional(),
    regime: z.enum(['RESPONSABLE_IVA', 'NO_RESPONSABLE_IVA', 'SIMPLE']).optional(),
    responsibilities: z.array(z.enum(FISCAL_RESPONSIBILITY_KEYS)).max(5).default(['R-99-PN']),
    email: z.string().trim().email().max(200),
    address: plain(200).optional(),
    cityCode: daneCodeSchema.optional(),
    phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/).optional(),
  })
  .strict()
  .superRefine((p, ctx) => {
    if (p.idType === 'NIT') {
      if (!/^\d{5,15}$/.test(p.idNumber)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['idNumber'], message: 'El NIT debe tener solo dígitos (sin DV)' });
      else if (p.dv !== undefined && p.dv !== nitCheckDigit(p.idNumber)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['dv'], message: 'El dígito de verificación no coincide con el NIT' });
    }
  });
export type FiscalParty = z.infer<typeof fiscalPartySchema>;

export const numberingResolutionSchema = z
  .object({
    documentType: z.enum(['INVOICE', 'CREDIT_NOTE', 'DEBIT_NOTE', 'POS', 'SUPPORT_DOCUMENT', 'SUPPORT_ADJUSTMENT_NOTE']),
    resolutionNumber: z.string().trim().regex(/^\d{6,20}$/, 'Número de resolución inválido'),
    prefix: z.string().trim().regex(/^[A-Z0-9]{0,4}$/, 'Prefijo: hasta 4 letras o números en mayúscula'),
    rangeFrom: z.number().int().min(1),
    rangeTo: z.number().int().min(1),
    validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    validTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    /** Clave técnica de la resolución (se guarda cifrada; nunca se devuelve). */
    technicalKey: z.string().trim().min(8).max(200).optional(),
  })
  .strict()
  .superRefine((r, ctx) => {
    if (r.rangeTo < r.rangeFrom) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['rangeTo'], message: 'El rango final debe ser mayor o igual al inicial' });
    if (r.validTo < r.validFrom) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['validTo'], message: 'La vigencia final debe ser posterior a la inicial' });
    if (r.documentType === 'INVOICE' && !r.technicalKey) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['technicalKey'], message: 'La factura requiere la clave técnica de la resolución' });
  });
export type NumberingResolutionInput = z.infer<typeof numberingResolutionSchema>;

/** Umbrales de alerta: rango usado ≥ 90 % y resolución que vence en ≤ 30 días. */
export const NUMBERING_ALERT_USED_PCT = 90;
export const RESOLUTION_ALERT_DAYS = 30;
