import { z } from 'zod';

/**
 * Contabilidad fase 3 — Impuestos (núcleo compartido entre API y panel): periodos de IVA y de retención,
 * periodicidad sugerida, calendario tributario por último dígito del NIT, alertas de vencimiento,
 * liquidación de IVA, soporte válido del IVA descontable, formularios 300 y 350 como datos (casilla por
 * casilla) y contenido de los certificados de retención.
 *
 * Montos ENTEROS en pesos. NADA está fijo por año en el código: UVT (FiscalYearParams), umbral de
 * periodicidad, días de alerta, calendario y casillas de los formularios viven en la base (TaxYearParams,
 * TaxFormDefinition) sembrados desde `tax-defaults.ts` y editables por la plataforma con auditoría.
 */

// ───────────────────────── Textos ─────────────────────────

/** Aviso obligatorio en la pantalla de Impuestos, en los borradores y en los PDF. */
export const TAX_DISCLAIMER =
  'VendeYa prepara este borrador con lo que registraste para ayudarte. VendeYa no presenta la declaración: se presenta y se paga en el portal de la DIAN (MUISCA) con la firma electrónica del responsable. Tu contador debe revisarla antes de presentarla.';

/** Versión corta del aviso (tarjetas y correos). */
export const TAX_DISCLAIMER_SHORT = 'Borrador para revisar con tu contador. VendeYa no presenta la declaración: se presenta en el portal de la DIAN.';

export const TAX_MESSAGES = {
  PROFILE_REQUIRED: 'Primero completa tus datos tributarios (NIT y tipo de persona) en Impuestos → Configuración.',
  PERIODICITY_REQUIRED: 'Confirma con tu contador si declaras IVA cada dos meses (bimestral) o cada cuatro (cuatrimestral).',
  NOT_IVA_RESPONSIBLE: 'Tu negocio no está marcado como responsable de IVA: no tienes que declarar IVA.',
  NOT_WITHHOLDING_AGENT: 'Tu negocio no está marcado como agente de retención: no tienes que presentar el formulario 350.',
  INVALID_PERIOD: 'Periodo inválido. Usa AAAA-MM para la retención, AAAA-B1…B6 (bimestral) o AAAA-C1…C3 (cuatrimestral) para el IVA.',
  PERIOD_MISMATCH: 'Ese periodo no corresponde a tu periodicidad de IVA.',
  ALREADY_FILED: 'Esta declaración ya está registrada como presentada.',
  NOT_FILED: 'Primero registra la presentación de la declaración (número del formulario y fecha).',
  ALREADY_PAID: 'Esta declaración ya está registrada como pagada.',
  NOTHING_TO_PAY: 'Esta declaración no tiene valor a pagar (quedó con saldo a favor).',
  AMOUNT_MISMATCH: 'El valor pagado no coincide con el valor a pagar de la declaración más los intereses.',
  PERIOD_NOT_ENDED: 'El periodo aún no ha terminado: el valor es un estimado y puede cambiar.',
  NO_EMAIL: 'El proveedor no tiene correo. Escríbelo para enviarle el certificado.',
  FORM_NOT_FOUND: 'No hay una versión del formulario configurada para ese periodo.',
  CALENDAR_MISSING: 'Aún no está cargado el calendario tributario de ese año. Revisa la fecha en el portal de la DIAN.',
} as const;

// ───────────────────────── Obligaciones y estados ─────────────────────────

export const TAX_OBLIGATIONS = {
  IVA: { label: 'Declaración de IVA', friendly: 'IVA', form: '300', accountantLabel: 'Impuesto sobre las ventas — IVA (formulario 300)' },
  RETENCION: { label: 'Retención en la fuente', friendly: 'Retenciones', form: '350', accountantLabel: 'Retenciones en la fuente (formulario 350)' },
  // ── Parte B (municipales, consumo y SIMPLE) ──
  ICA: { label: 'Industria y comercio (ICA)', friendly: 'ICA', form: 'ICA', accountantLabel: 'Impuesto de industria y comercio, avisos y tableros y sobretasa bomberil (declaración municipal)' },
  RETEICA: { label: 'Retenciones de ICA (ReteICA)', friendly: 'ReteICA', form: 'RETEICA', accountantLabel: 'Retenciones de industria y comercio practicadas (declaración municipal)' },
  INC: { label: 'Impuesto al consumo', friendly: 'Impuesto al consumo', form: '310', accountantLabel: 'Impuesto nacional al consumo y bolsas plásticas (formulario 310)' },
  SIMPLE_ANTICIPO: { label: 'Anticipo del Régimen SIMPLE', friendly: 'Anticipo SIMPLE', form: '2593', accountantLabel: 'Recibo electrónico SIMPLE — anticipo bimestral (formulario 2593)' },
  SIMPLE_ANUAL: { label: 'Declaración anual del Régimen SIMPLE', friendly: 'SIMPLE del año', form: '260', accountantLabel: 'Declaración anual consolidada del SIMPLE (formulario 260)' },
} as const;
export type TaxObligation = keyof typeof TAX_OBLIGATIONS;
export const TAX_OBLIGATION_KEYS = Object.keys(TAX_OBLIGATIONS) as [TaxObligation, ...TaxObligation[]];

export const DECLARATION_STATUSES = {
  PENDING: { label: 'Pendiente', help: 'Aún no la has presentado.' },
  FILED: { label: 'Presentada', help: 'Ya la presentaste en la DIAN; falta registrar el pago.' },
  PAID: { label: 'Pagada', help: 'Presentada y pagada.' },
} as const;
export type DeclarationStatus = keyof typeof DECLARATION_STATUSES;

export const IVA_PERIODICITIES = {
  BIMESTRAL: { label: 'Bimestral', friendly: 'Cada dos meses', months: 2, prefix: 'B', count: 6 },
  CUATRIMESTRAL: { label: 'Cuatrimestral', friendly: 'Cada cuatro meses', months: 4, prefix: 'C', count: 3 },
} as const;
export type IvaPeriodicity = keyof typeof IVA_PERIODICITIES;
export const IVA_PERIODICITY_KEYS = Object.keys(IVA_PERIODICITIES) as [IvaPeriodicity, ...IvaPeriodicity[]];

/** Obligación del calendario (la del IVA depende de la periodicidad). */
export const CALENDAR_OBLIGATIONS = ['IVA_BIMESTRAL', 'IVA_CUATRIMESTRAL', 'RETENCION', 'IVA_ANUAL', 'SIMPLE_ANTICIPO', 'SIMPLE_ANUAL'] as const;
export type CalendarObligation = (typeof CALENDAR_OBLIGATIONS)[number];

/**
 * Entrada del calendario nacional de una obligación. El INC (y las bolsas plásticas) vence en las mismas fechas que
 * el IVA bimestral (calendario DIAN 2026); IVA anual: responsables de IVA del Régimen SIMPLE (art. 915 E.T.).
 * ICA y ReteICA usan el calendario de cada ciudad (MunicipalTaxParams).
 */
export function calendarObligation(obligation: TaxObligation, periodicity?: IvaPeriodicity | 'ANUAL' | null): CalendarObligation | null {
  if (obligation === 'RETENCION') return 'RETENCION';
  if (obligation === 'INC') return 'IVA_BIMESTRAL';
  if (obligation === 'SIMPLE_ANTICIPO') return 'SIMPLE_ANTICIPO';
  if (obligation === 'SIMPLE_ANUAL') return 'SIMPLE_ANUAL';
  if (obligation !== 'IVA' || !periodicity) return null;
  if (periodicity === 'ANUAL') return 'IVA_ANUAL';
  return periodicity === 'BIMESTRAL' ? 'IVA_BIMESTRAL' : 'IVA_CUATRIMESTRAL';
}

// ───────────────────────── Periodos ─────────────────────────

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const pad2 = (n: number) => String(n).padStart(2, '0');

export type TaxPeriod = {
  key: string;
  year: number;
  kind: 'MONTH' | 'BIMESTER' | 'QUADRIMESTER' | 'YEAR';
  /** Índice dentro del año (mes 1–12, bimestre 1–6, cuatrimestre 1–3; año: 1). */
  index: number;
  /** Código del periodo dentro del año en el calendario: '01'…'12', 'B1'…'B6', 'C1'…'C3', 'A' (año). */
  code: string;
  months: string[];
  /** Primer y último día (AAAA-MM-DD) y primer día del periodo siguiente (fin exclusivo). */
  from: string;
  to: string;
  toExclusive: string;
  label: string;
};

function lastDay(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** 'AAAA-MM' (retención mensual), 'AAAA-B1'…'B6' (bimestral), 'AAAA-C1'…'C3' (cuatrimestral) o 'AAAA' (anual). */
export function parseTaxPeriod(key: string): TaxPeriod | null {
  const y = /^(\d{4})$/.exec(String(key ?? '').trim());
  if (y) {
    const year = Number(y[1]);
    return { key: String(year), year, kind: 'YEAR', index: 1, code: 'A', months: Array.from({ length: 12 }, (_, i) => `${year}-${pad2(i + 1)}`), from: `${year}-01-01`, to: `${year}-12-31`, toExclusive: `${year + 1}-01-01`, label: `año ${year}` };
  }
  const m = /^(\d{4})-(?:(0[1-9]|1[0-2])|B([1-6])|C([1-3]))$/.exec(String(key ?? '').trim().toUpperCase());
  if (!m) return null;
  const year = Number(m[1]);
  let kind: TaxPeriod['kind'];
  let index: number;
  let size: number;
  if (m[2]) [kind, index, size] = ['MONTH', Number(m[2]), 1];
  else if (m[3]) [kind, index, size] = ['BIMESTER', Number(m[3]), 2];
  else [kind, index, size] = ['QUADRIMESTER', Number(m[4]), 4];
  const firstMonth = kind === 'MONTH' ? index : (index - 1) * size + 1;
  const months = Array.from({ length: size }, (_, i) => `${year}-${pad2(firstMonth + i)}`);
  const lastMonth = firstMonth + size - 1;
  const toExclusive = lastMonth === 12 ? `${year + 1}-01-01` : `${year}-${pad2(lastMonth + 1)}-01`;
  const code = kind === 'MONTH' ? pad2(index) : `${kind === 'BIMESTER' ? 'B' : 'C'}${index}`;
  const label = size === 1 ? `${MONTHS[firstMonth - 1]} de ${year}` : `${MONTHS[firstMonth - 1]}-${MONTHS[lastMonth - 1]} de ${year}`;
  return {
    key: kind === 'MONTH' ? `${year}-${pad2(index)}` : `${year}-${code}`,
    year,
    kind,
    index,
    code,
    months,
    from: `${year}-${pad2(firstMonth)}-01`,
    to: `${year}-${pad2(lastMonth)}-${pad2(lastDay(year, lastMonth))}`,
    toExclusive,
    label,
  };
}

/** Periodicidad de un periodo: mensual, bimestral, cuatrimestral o anual. */
export type PeriodFrequency = IvaPeriodicity | 'MENSUAL' | 'ANUAL';

function frequencyOf(obligation: TaxObligation, periodicity?: PeriodFrequency | null): PeriodFrequency {
  if (obligation === 'RETENCION') return 'MENSUAL';
  if (obligation === 'SIMPLE_ANUAL') return 'ANUAL';
  if (obligation === 'INC' || obligation === 'SIMPLE_ANTICIPO') return 'BIMESTRAL';
  return periodicity ?? 'BIMESTRAL';
}

/** Periodo de una obligación que contiene un día (AAAA-MM-DD). IVA, ICA y ReteICA: según `periodicity`. */
export function taxPeriodFor(obligation: TaxObligation, day: string, periodicity?: PeriodFrequency | null): string {
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  const f = frequencyOf(obligation, periodicity);
  if (f === 'MENSUAL') return `${year}-${pad2(month)}`;
  if (f === 'ANUAL') return String(year);
  const p = IVA_PERIODICITIES[f];
  return `${year}-${p.prefix}${Math.floor((month - 1) / p.months) + 1}`;
}

/** Todos los periodos del año de una obligación. */
export function taxPeriodsOfYear(obligation: TaxObligation, year: number, periodicity?: PeriodFrequency | null): string[] {
  const f = frequencyOf(obligation, periodicity);
  if (f === 'MENSUAL') return Array.from({ length: 12 }, (_, i) => `${year}-${pad2(i + 1)}`);
  if (f === 'ANUAL') return [String(year)];
  const p = IVA_PERIODICITIES[f];
  return Array.from({ length: p.count }, (_, i) => `${year}-${p.prefix}${i + 1}`);
}

/** Periodo anterior del mismo tipo (el anterior al primero del año es el último del año anterior). */
export function previousTaxPeriod(key: string): string | null {
  const p = parseTaxPeriod(key);
  if (!p) return null;
  if (p.kind === 'MONTH') return p.index === 1 ? `${p.year - 1}-12` : `${p.year}-${pad2(p.index - 1)}`;
  if (p.kind === 'YEAR') return String(p.year - 1);
  const prefix = p.kind === 'BIMESTER' ? 'B' : 'C';
  const count = p.kind === 'BIMESTER' ? 6 : 3;
  return p.index === 1 ? `${p.year - 1}-${prefix}${count}` : `${p.year}-${prefix}${p.index - 1}`;
}

/** ¿Ya terminó el periodo en este día? */
export function taxPeriodEnded(key: string, today: string): boolean {
  const p = parseTaxPeriod(key);
  return !!p && today >= p.toExclusive;
}

/** Días calendario entre dos días AAAA-MM-DD (to − from). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

// ───────────────────────── Periodicidad del IVA ─────────────────────────

export type PeriodicitySuggestion = {
  periodicity: IvaPeriodicity;
  reason: string;
  thresholdPesos: number;
  grossIncome: number;
};

/**
 * Art. 600 E.T.: bimestral para grandes contribuyentes y para quienes al 31 de diciembre del año anterior
 * tuvieron ingresos brutos iguales o superiores al umbral en UVT (dato del año, no del código); cuatrimestral
 * para los demás. El contador confirma (y puede corregir) la sugerencia.
 */
export function suggestIvaPeriodicity(i: { grossIncomePrevYear: number; uvtPrevYear: number; thresholdUvt: number; granContribuyente?: boolean | null }): PeriodicitySuggestion {
  const thresholdPesos = Math.ceil(i.uvtPrevYear * i.thresholdUvt);
  const fmt = (n: number) => `$${n.toLocaleString('es-CO')}`;
  if (i.granContribuyente) return { periodicity: 'BIMESTRAL', reason: 'Eres gran contribuyente: declaras IVA cada dos meses.', thresholdPesos, grossIncome: i.grossIncomePrevYear };
  if (i.grossIncomePrevYear >= thresholdPesos)
    return { periodicity: 'BIMESTRAL', reason: `Tus ingresos del año anterior (${fmt(i.grossIncomePrevYear)}) igualan o superan ${i.thresholdUvt.toLocaleString('es-CO')} UVT (${fmt(thresholdPesos)}): declaras cada dos meses.`, thresholdPesos, grossIncome: i.grossIncomePrevYear };
  return { periodicity: 'CUATRIMESTRAL', reason: `Tus ingresos del año anterior (${fmt(i.grossIncomePrevYear)}) son menores a ${i.thresholdUvt.toLocaleString('es-CO')} UVT (${fmt(thresholdPesos)}): declaras cada cuatro meses.`, thresholdPesos, grossIncome: i.grossIncomePrevYear };
}

// ───────────────────────── Calendario tributario ─────────────────────────

export type TaxpayerClass = 'ANY' | 'GRAN_CONTRIBUYENTE' | 'OTHER';

export type TaxCalendarEntry = {
  obligation: CalendarObligation;
  /** Código del periodo dentro del año: '01'…'12', 'B1'…'B6', 'C1'…'C3'. */
  period: string;
  /** Para quién aplica la fecha (ANY = todos). */
  taxpayerClass?: TaxpayerClass;
  /** Cuántos dígitos finales del NIT (sin DV) definen la fecha: 1 ('0'…'9') o 2 ('00'…'99'). */
  digits: 1 | 2;
  /** Último(s) dígito(s) → fecha AAAA-MM-DD. */
  dueDates: Record<string, string>;
  verified: boolean;
  source?: string;
};

export type TaxYearConfig = {
  year: number;
  /** Umbral de ingresos brutos del año anterior (en UVT) para declarar IVA bimestral (art. 600 E.T.). */
  ivaBimonthlyThresholdUvt: number;
  /** Días antes del vencimiento en que se avisa (p. ej. 10, 5 y 1). */
  alertDays: number[];
  calendar: TaxCalendarEntry[];
  source: string;
  verified: boolean;
  notes?: string | null;
};

/** Último(s) dígito(s) del NIT sin dígito de verificación. */
export function nitLastDigits(nit: string, digits: 1 | 2): string | null {
  const clean = String(nit ?? '').replace(/\D/g, '');
  if (clean.length < digits) return null;
  return clean.slice(-digits);
}

export type DueDateResult = { dueDate: string; verified: boolean; digits: string; source?: string };

/** Fecha de vencimiento de un periodo para un NIT según el calendario del año del periodo. */
export function dueDateFor(config: Pick<TaxYearConfig, 'calendar'> | null | undefined, obligation: CalendarObligation, periodKey: string, nit: string, granContribuyente = false): DueDateResult | null {
  const p = parseTaxPeriod(periodKey);
  if (!p || !config) return null;
  const klass: TaxpayerClass = granContribuyente ? 'GRAN_CONTRIBUYENTE' : 'OTHER';
  const candidates = config.calendar.filter((e) => e.obligation === obligation && e.period.toUpperCase() === p.code);
  const entry = candidates.find((e) => (e.taxpayerClass ?? 'ANY') === klass) ?? candidates.find((e) => (e.taxpayerClass ?? 'ANY') === 'ANY');
  if (!entry) return null;
  const d = nitLastDigits(nit, entry.digits);
  if (d === null) return null;
  const dueDate = entry.dueDates[d];
  if (!dueDate) return null;
  return { dueDate, verified: entry.verified, digits: d, source: entry.source };
}

/**
 * Umbral de aviso que corresponde a los días que faltan: el menor umbral ≥ días (10 → avisa entre 10 y 6
 * días; 5 → entre 5 y 2; 1 → el último día y el día del vencimiento). null si falta más o ya venció.
 */
export function alertThresholdFor(daysLeft: number, thresholds: number[]): number | null {
  if (daysLeft < 0) return null;
  const sorted = [...new Set(thresholds.filter((t) => Number.isInteger(t) && t >= 0))].sort((a, b) => a - b);
  return sorted.find((t) => daysLeft <= t) ?? null;
}

export function dueInText(daysLeft: number): string {
  if (daysLeft < 0) return `venció hace ${-daysLeft} día${daysLeft === -1 ? '' : 's'}`;
  if (daysLeft === 0) return 'vence hoy';
  if (daysLeft === 1) return 'vence mañana';
  return `vence en ${daysLeft} días`;
}

// ───────────────────────── Soporte válido del IVA descontable ─────────────────────────

/**
 * «Soporte válido» para tomar el IVA de una compra como descontable (arts. 771-2 y 616-1 E.T.; definición
 * operativa de VendeYa que el contador valida):
 *  - documento soporte electrónico aceptado por la DIAN (compras a no obligados a facturar), o
 *  - proveedor identificado con NIT (no «terceros varios») y número de factura o CUFE.
 * En caja menor no se guarda el número de la factura: vale si el proveedor tiene NIT y hay foto o PDF adjunto
 * del gasto (el contador debe verificar que sea factura electrónica).
 */
export type SupportInput = {
  source: 'PURCHASE' | 'PETTY_CASH';
  supplierDocType?: string | null;
  supplierDocNumber?: string | null;
  invoiceNumber?: string | null;
  cufe?: string | null;
  supportDocumentAccepted?: boolean;
  attachments?: number;
};

export function ivaSupportStatus(s: SupportInput): { valid: boolean; reason: string | null } {
  if (s.supportDocumentAccepted) return { valid: true, reason: null };
  const generic = !s.supplierDocNumber || s.supplierDocNumber === '222222222222';
  if (generic) return { valid: false, reason: 'Sin proveedor identificado (terceros varios): el IVA no se puede descontar sin factura a nombre de tu negocio.' };
  if (s.supplierDocType !== 'NIT') return { valid: false, reason: 'El proveedor no está identificado con NIT. Si es una persona natural no obligada a facturar, emite un documento soporte.' };
  if (s.source === 'PETTY_CASH') return (s.attachments ?? 0) > 0 ? { valid: true, reason: null } : { valid: false, reason: 'Gasto de caja menor sin foto o PDF de la factura.' };
  if (!s.invoiceNumber?.trim() && !s.cufe?.trim()) return { valid: false, reason: 'La compra no tiene número de factura ni CUFE.' };
  return { valid: true, reason: null };
}

// ───────────────────────── Liquidación del IVA ─────────────────────────

export type IvaTotalsInput = {
  /** IVA generado en ventas del periodo (sin devoluciones). */
  generated: number;
  /** IVA recuperado en devoluciones o notas crédito de proveedores (se suma al generado). */
  purchaseReturns: number;
  /** IVA descontable de compras y gastos con soporte válido (sin devoluciones). */
  deductible: number;
  /** IVA de devoluciones, anulaciones y notas crédito en ventas (se suma al descontable). */
  salesReturns: number;
  /** ReteIVA que te practicaron tus clientes en el periodo. */
  reteIvaSuffered: number;
  /** Saldo a favor del periodo anterior (declaración anterior). */
  previousBalance: number;
};

export type IvaTotals = IvaTotalsInput & {
  totalGenerated: number;
  totalDeductible: number;
  /** Impuesto del periodo (generado − descontable); negativo = saldo a favor del periodo. */
  periodNet: number;
  toPay: number;
  saldoAFavor: number;
};

/** Saldo a pagar o a favor: generado − descontable − ReteIVA que te practicaron − saldo a favor anterior. */
export function computeIvaTotals(i: IvaTotalsInput): IvaTotals {
  const totalGenerated = i.generated + i.purchaseReturns;
  const totalDeductible = i.deductible + i.salesReturns;
  const periodNet = totalGenerated - totalDeductible;
  const result = periodNet - i.reteIvaSuffered - i.previousBalance;
  return { ...i, totalGenerated, totalDeductible, periodNet, toPay: Math.max(0, result), saldoAFavor: Math.max(0, -result) };
}

/** Clasifica una tarifa de IVA en las columnas del formulario (5 %, general 19 % u otra). */
export function ivaRateBucket(rate: number): '5' | '19' | '0' | 'other' {
  if (rate === 19) return '19';
  if (rate === 5) return '5';
  if (rate === 0) return '0';
  return 'other';
}

/** Tarifa más probable a partir de base e IVA (documentos sin desglose): 19, 5 u `other`. */
export function inferIvaRate(base: number, iva: number): number | null {
  if (base <= 0 || iva <= 0) return null;
  const r = (iva * 100) / base;
  for (const known of [19, 5]) if (Math.abs(r - known) <= 0.6) return known;
  return Math.round(r * 100) / 100;
}

/**
 * Reparte `total` en partes enteras proporcionales a `weights` (mayor residuo), con el signo del total.
 * Se usa para ajustar el desglose por tarifa al valor exacto contabilizado.
 */
export function distributeExact(total: number, weights: number[]): number[] {
  if (!weights.length) return [];
  const sign = total < 0 ? -1 : 1;
  const abs = Math.abs(total);
  const w = weights.map((x) => Math.max(0, Math.abs(x)));
  const sum = w.reduce((a, b) => a + b, 0);
  if (sum <= 0) return w.map((_, i) => (i === 0 ? total : 0));
  const raw = w.map((x) => (abs * x) / sum);
  const out = raw.map((x) => Math.floor(x));
  let rest = abs - out.reduce((a, b) => a + b, 0);
  const order = raw.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0]);
  for (let k = 0; rest > 0; k = (k + 1) % order.length, rest--) {
    const idx = order[k]![1];
    out[idx] = (out[idx] ?? 0) + 1;
  }
  return out.map((x) => x * sign);
}

// ───────────────────────── Formularios como datos ─────────────────────────

/** Valores calculados que una casilla puede referenciar (`{ key }` o `{ keys }`). */
export const IVA_VALUE_KEYS = {
  'ingresos.gravados.5': 'Ingresos por operaciones gravadas al 5 %',
  'ingresos.gravados.19': 'Ingresos por operaciones gravadas a la tarifa general (19 %)',
  'ingresos.gravados.otras': 'Ingresos gravados a otras tarifas',
  'ingresos.exentos': 'Ingresos por operaciones exentas (IVA 0 %)',
  'ingresos.excluidos': 'Ingresos por operaciones excluidas o no gravadas (incluye domicilios sin IVA)',
  'ingresos.devoluciones': 'Devoluciones, anulaciones y rescisiones en ventas',
  'compras.bienes.5': 'Compras de bienes gravados al 5 %',
  'compras.bienes.19': 'Compras de bienes gravados a la tarifa general',
  'compras.servicios.5': 'Compras de servicios gravados al 5 %',
  'compras.servicios.19': 'Compras de servicios gravados a la tarifa general',
  'compras.exentas': 'Compras exentas (IVA 0 %)',
  'compras.excluidas': 'Compras excluidas o no gravadas',
  'compras.devoluciones': 'Devoluciones en compras',
  'iva.generado.5': 'IVA generado a la tarifa del 5 %',
  'iva.generado.19': 'IVA generado a la tarifa general',
  'iva.generado.otras': 'IVA generado a otras tarifas',
  'iva.recuperadoDevolucionesCompras': 'IVA recuperado en devoluciones en compras',
  'iva.descontable.bienes.5': 'IVA descontable por compras de bienes al 5 %',
  'iva.descontable.bienes.19': 'IVA descontable por compras de bienes a la tarifa general',
  'iva.descontable.servicios.5': 'IVA descontable por servicios al 5 %',
  'iva.descontable.servicios.19': 'IVA descontable por servicios a la tarifa general',
  'iva.descontable.otras': 'IVA descontable a otras tarifas',
  'iva.devolucionesVentas': 'IVA resultante por devoluciones en ventas',
  'iva.retencionesSufridas': 'Retenciones de IVA que te practicaron',
  'iva.saldoFavorAnterior': 'Saldo a favor del periodo anterior',
  'iva.saldoPagar': 'Saldo a pagar',
  'iva.saldoFavor': 'Saldo a favor',
} as const;

export const RETENTION_VALUE_KEYS_HELP =
  'Retención: `rf.<CONCEPTO>.base` y `rf.<CONCEPTO>.valor` (CONCEPTO de WITHHOLDING_CONCEPTS u OTROS), `rf.anuladas` (retenciones reversadas por notas crédito o anulaciones), `rf.total`, `reteiva.base`, `reteiva.responsables.valor`, `reteiva.anuladas`, `reteiva.total`, `total`.';

export type CasillaValue =
  /** Un valor calculado (se redondea al múltiplo del formulario; `noRound`: cantidades, p. ej. número de bolsas). */
  | { key: string; noRound?: boolean }
  /** Suma de valores calculados. */
  | { keys: string[] }
  /** Suma de casillas menos otras casillas; `floor0`: si es negativo, 0. */
  | { sum: number[]; minus?: number[]; floor0?: boolean }
  /** Valor fijo (casillas que VendeYa no calcula, p. ej. importaciones o sanciones: el contador las completa). */
  | { const: number };

export type FormCasilla = {
  number: number;
  label: string;
  section: string;
  value: CasillaValue;
  verified?: boolean;
  note?: string;
};

/** Formularios nacionales como datos: 300 (IVA), 350 (retención), 310 (consumo y bolsas), 2593 (anticipo SIMPLE), 260 (SIMPLE anual). */
export const TAX_FORMS = ['300', '350', '310', '2593', '260'] as const;
export type TaxFormCode = (typeof TAX_FORMS)[number];

export type TaxFormDefinition = {
  form: TaxFormCode;
  version: string;
  /** Primer periodo al que aplica (AAAA-MM). */
  validFrom: string;
  name: string;
  source: string;
  verified: boolean;
  notes?: string | null;
  /** Redondeo de cada casilla (la DIAN pide múltiplos de 1.000). 1 = sin redondeo. */
  rounding: number;
  casillas: FormCasilla[];
};

export type FilledCasilla = { number: number; label: string; section: string; value: number; verified: boolean; note?: string };

/** Redondea al múltiplo más cercano (mitad hacia arriba, simétrico para negativos). */
export function roundToMultiple(value: number, multiple: number): number {
  if (!multiple || multiple <= 1) return Math.round(value);
  const sign = value < 0 ? -1 : 1;
  return sign * Math.floor((Math.abs(value) + multiple / 2) / multiple) * multiple;
}

/**
 * Llena el formulario casilla por casilla. Las casillas `key`/`keys` toman los valores calculados (redondeados
 * al múltiplo del formulario); las fórmulas operan sobre casillas ya redondeadas, como el formulario de la DIAN.
 */
export function fillForm(def: Pick<TaxFormDefinition, 'casillas'> & { rounding?: number }, values: Record<string, number>): FilledCasilla[] {
  const byNumber = new Map(def.casillas.map((c) => [c.number, c]));
  const memo = new Map<number, number>();
  const stack = new Set<number>();
  const val = (key: string) => Math.round(values[key] ?? 0);
  const round = (n: number) => roundToMultiple(n, def.rounding ?? 1);
  const evalCasilla = (n: number): number => {
    if (memo.has(n)) return memo.get(n)!;
    const c = byNumber.get(n);
    if (!c) return 0;
    if (stack.has(n)) throw new Error(`La casilla ${n} tiene una referencia circular`);
    stack.add(n);
    const v = c.value;
    let out = 0;
    if ('key' in v) out = v.noRound ? val(v.key) : round(val(v.key));
    else if ('keys' in v) out = round(v.keys.reduce((s, k) => s + val(k), 0));
    else if ('sum' in v) {
      out = v.sum.reduce((s, x) => s + evalCasilla(x), 0) - (v.minus ?? []).reduce((s, x) => s + evalCasilla(x), 0);
      if (v.floor0) out = Math.max(0, out);
    } else if ('const' in v) out = v.const;
    stack.delete(n);
    memo.set(n, out);
    return out;
  };
  return [...def.casillas].sort((a, b) => a.number - b.number).map((c) => ({ number: c.number, label: c.label, section: c.section, value: evalCasilla(c.number), verified: c.verified ?? false, ...(c.note ? { note: c.note } : {}) }));
}

/** Versión vigente del formulario para un periodo (la de `validFrom` más reciente que no lo supere). */
export function formForPeriod<T extends Pick<TaxFormDefinition, 'form' | 'validFrom'>>(defs: T[], form: TaxFormCode, firstMonth: string): T | null {
  return defs.filter((d) => d.form === form && d.validFrom <= firstMonth).sort((a, b) => b.validFrom.localeCompare(a.validFrom))[0] ?? null;
}

// ───────────────────────── Retenciones ─────────────────────────

/** Clave del valor calculado de retención por concepto (formulario 350). */
export function retentionKey(concept: string | null | undefined, field: 'base' | 'valor'): string {
  return `rf.${concept ?? 'OTROS'}.${field}`;
}

/** Contenido mínimo de los certificados (DUR 1625 de 2016, arts. 1.6.1.12.12 y 1.6.1.12.13; art. 381 E.T.). */
export const CERTIFICATE_CONTENT = {
  RETEFUENTE: [
    'Año gravable y ciudad donde se consignó la retención',
    'Apellidos y nombre o razón social y NIT del retenedor',
    'Dirección del agente retenedor',
    'Apellidos y nombre o razón social y NIT de la persona o entidad a quien se le practicó la retención',
    'Monto total y concepto del pago sujeto a retención',
    'Valor retenido',
    'Fecha de expedición del certificado',
  ],
  RETEIVA: [
    'Periodo y año gravable, y ciudad donde se consignó la retención',
    'Apellidos y nombre o razón social y NIT del retenedor',
    'Dirección del agente retenedor',
    'Apellidos y nombre o razón social y NIT de la persona a quien se le practicó la retención',
    'Monto total de la operación y monto del IVA sobre el que se retuvo',
    'Tarifa y valor retenido',
    'Fecha de expedición del certificado',
  ],
} as const;
export type CertificateKind = keyof typeof CERTIFICATE_CONTENT;

/**
 * Expedición de certificados (datos, no código): ReteIVA es obligatorio y periódico — dentro de los 15 días
 * calendario siguientes al bimestre (art. 615 par. 2 E.T.; art. 1.6.1.13.2.42 DUR); retención en la fuente
 * (art. 381 E.T.) anual, a más tardar el último día hábil de marzo del año siguiente (art. 1.6.1.13.2.40 DUR).
 */
export const CERTIFICATE_ISSUE_RULES = {
  RETEIVA: { every: 'BIMESTER' as const, daysAfterPeriod: 15, source: 'Art. 615 par. 2 E.T.; art. 1.6.1.13.2.42 DUR 1625/2016 (mod. D. 1951/2017)' },
  RETEFUENTE: { every: 'YEAR' as const, deadline: 'último día hábil de marzo del año siguiente', deadlineMonth: 3, source: 'Art. 381 E.T.; art. 1.6.1.13.2.40 DUR 1625/2016 (D. 2229/2023)' },
};

/**
 * ReteIVA que te practicaron: se descuenta en el periodo en que te la practicaron o en cualquiera de los dos
 * siguientes (art. 1.6.1.6.6 DUR). Ventana en periodos de IVA.
 */
export const RETEIVA_SUFFERED_WINDOW = { followingPeriods: 2, source: 'Art. 1.6.1.6.6 DUR 1625/2016 (art. 31 D. 3050/1997)' };

/** Periodos (del más antiguo al actual) cuya ReteIVA sufrida aún se puede imputar en `key`. */
export function reteIvaWindow(key: string): string[] {
  const out = [key];
  let cur: string | null = key;
  for (let i = 0; i < RETEIVA_SUFFERED_WINDOW.followingPeriods; i++) {
    cur = cur ? previousTaxPeriod(cur) : null;
    if (cur) out.unshift(cur);
  }
  return out;
}

/** Leyenda de firma (los certificados pueden expedirse sin firma autógrafa: art. 10 del Decreto 836 de 1991, compilado en el DUR 1625 de 2016). */
export const CERTIFICATE_SIGNATURE_NOTE = 'Se expide sin firma autógrafa (artículo 1.6.1.12.12 del Decreto 1625 de 2016).';

/** Periodo de un certificado: año ('AAAA'), mes ('AAAA-MM') o bimestre ('AAAA-B1'…). */
export function certificateRange(period: string): { from: string; toExclusive: string; label: string; year: number } | null {
  if (/^\d{4}$/.test(period)) {
    const y = Number(period);
    return { from: `${y}-01-01`, toExclusive: `${y + 1}-01-01`, label: `año gravable ${y}`, year: y };
  }
  const p = parseTaxPeriod(period);
  if (!p || p.kind === 'QUADRIMESTER') return null;
  return { from: p.from, toExclusive: p.toExclusive, label: p.label, year: p.year };
}

// ───────────────────────── Esquemas ─────────────────────────

const text = (max: number) => z.string().trim().min(1).max(max).refine((v) => !/[<>]/.test(v), 'Texto inválido');
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)');
const money = z.number().int('Usa pesos enteros, sin decimales').min(0).max(2_000_000_000_000);

export const taxProfileSchema = z
  .object({
    personType: z.enum(['NATURAL', 'JURIDICA']).optional(),
    nit: z.string().trim().regex(/^\d{5,15}$/, 'El NIT debe tener solo dígitos (sin DV)').optional(),
    granContribuyente: z.boolean().optional(),
    responsableIva: z.boolean().optional(),
    /** Ciudad donde se consignan las retenciones (certificados). */
    /** Vacío o null la borra. */
    withholdingCity: z.union([text(80), z.literal(''), z.null()]).optional().transform((v) => (v === '' ? null : v)),
    /** Correos adicionales para los avisos de vencimiento. */
    notifyEmails: z.array(z.string().trim().email().max(200)).max(5).optional(),
    /** Expedir y enviar solos los certificados periódicos (ReteIVA bimestral, retención anual). */
    autoCertificates: z.boolean().optional(),
  })
  .strict();
export type TaxProfileInput = z.infer<typeof taxProfileSchema>;

export const periodicityConfirmSchema = z
  .object({
    periodicity: z.enum(IVA_PERIODICITY_KEYS),
    /** Año desde el que aplica (por defecto, el actual). */
    year: z.number().int().min(2020).max(2100).optional(),
    /** Ingresos brutos del año anterior si la contabilidad no tiene el año completo. */
    previousYearGrossIncome: money.optional(),
    reason: text(300).optional(),
  })
  .strict();

const casillaOverrides = z.record(z.string().regex(/^\d{1,4}$/), z.number().int().min(-2_000_000_000_000).max(2_000_000_000_000));

export const fileDeclarationSchema = z
  .object({
    /** Número del formulario que asigna la DIAN (MUISCA). */
    formNumber: z.string().trim().regex(/^[0-9]{6,20}$/, 'Número de formulario inválido (solo dígitos)'),
    filedAt: day,
    /** Valor a pagar que quedó en la declaración presentada (por defecto, el del borrador). */
    amountDue: money.optional(),
    /** Saldo a favor que quedó en la declaración presentada (IVA; por defecto, el del borrador). */
    saldoAFavor: money.optional(),
    /** Casillas que el contador cambió en la DIAN frente al borrador ({ "78": 120000 }). */
    casillas: casillaOverrides.optional(),
    /** IVA: periodos cuya ReteIVA sufrida se imputa (por defecto, la ventana completa no imputada). */
    reteIvaPeriods: z.array(z.string().regex(/^\d{4}(-(B[1-6]|C[1-3]))?$/)).max(3).optional(),
    notes: text(500).optional(),
  })
  .strict();
export type FileDeclarationInput = z.infer<typeof fileDeclarationSchema>;

export const payDeclarationSchema = z
  .object({
    paidAt: day,
    /** Total pagado (impuesto + intereses). */
    amount: money.refine((v) => v > 0, 'El pago debe ser mayor a $0'),
    /** Intereses de mora incluidos en el pago. */
    interest: money.optional(),
    fromAccountId: z.string().uuid().optional(),
    method: z.enum(['CASH', 'TRANSFER', 'CARD', 'NEQUI', 'DAVIPLATA', 'BRE_B']).optional(),
    reference: text(80).optional(),
  })
  .strict();
export type PayDeclarationInput = z.infer<typeof payDeclarationSchema>;

export const certificateSendSchema = z
  .object({
    thirdPartyId: z.string().uuid(),
    kind: z.enum(['RETEFUENTE', 'RETEIVA']),
    /** 'AAAA' (anual), 'AAAA-MM' o 'AAAA-B1'…'B6'. */
    period: z.string().regex(/^\d{4}(-(0[1-9]|1[0-2]|B[1-6]))?$/, 'Periodo inválido'),
    /** Correo de destino (por defecto, el del proveedor). */
    to: z.string().trim().email().max(200).optional(),
  })
  .strict();

export const taxCalendarEntrySchema = z
  .object({
    obligation: z.enum(CALENDAR_OBLIGATIONS),
    period: z.string().regex(/^(0[1-9]|1[0-2]|B[1-6]|C[1-3]|A)$/),
    taxpayerClass: z.enum(['ANY', 'GRAN_CONTRIBUYENTE', 'OTHER']).optional(),
    digits: z.union([z.literal(1), z.literal(2)]),
    dueDates: z.record(z.string().regex(/^\d{1,2}$/), day),
    verified: z.boolean(),
    source: z.string().max(500).optional(),
  })
  .strict()
  .superRefine((e, ctx) => {
    const n = e.digits === 1 ? 10 : 100;
    const keys = Object.keys(e.dueDates);
    if (keys.some((k) => k.length !== e.digits)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['dueDates'], message: `Cada clave debe tener ${e.digits} dígito(s)` });
    if (keys.length !== n) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['dueDates'], message: `Debe haber ${n} fechas (una por cada terminación del NIT)` });
  });

export const taxYearConfigSchema = z
  .object({
    ivaBimonthlyThresholdUvt: z.number().positive().max(10_000_000),
    alertDays: z.array(z.number().int().min(0).max(60)).min(1).max(6),
    calendar: z.array(taxCalendarEntrySchema).max(200),
    source: z.string().trim().min(3).max(1000),
    verified: z.boolean(),
    notes: z.string().max(2000).nullable().optional(),
  })
  .strict();

const casillaValueSchema: z.ZodType<CasillaValue> = z.union([
  z.object({ key: z.string().min(1).max(80), noRound: z.boolean().optional() }).strict(),
  z.object({ keys: z.array(z.string().min(1).max(80)).min(1).max(40) }).strict(),
  z.object({ sum: z.array(z.number().int().positive()).min(1).max(60), minus: z.array(z.number().int().positive()).max(30).optional(), floor0: z.boolean().optional() }).strict(),
  z.object({ const: z.number().int() }).strict(),
]);

export const taxFormDefinitionSchema = z
  .object({
    validFrom: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    name: z.string().trim().min(3).max(200),
    source: z.string().trim().min(3).max(1000),
    verified: z.boolean(),
    notes: z.string().max(2000).nullable().optional(),
    rounding: z.number().int().min(1).max(1_000_000),
    casillas: z
      .array(z.object({ number: z.number().int().positive().max(9999), label: z.string().trim().min(1).max(300), section: z.string().trim().min(1).max(120), value: casillaValueSchema, verified: z.boolean().optional(), note: z.string().max(500).optional() }).strict())
      .min(1)
      .max(300),
  })
  .strict()
  .superRefine((d, ctx) => {
    const numbers = d.casillas.map((c) => c.number);
    if (new Set(numbers).size !== numbers.length) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['casillas'], message: 'Hay casillas repetidas' });
    const known = new Set(numbers);
    for (const c of d.casillas) {
      const refs = 'sum' in c.value ? [...c.value.sum, ...(c.value.minus ?? [])] : [];
      for (const r of refs) if (!known.has(r)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['casillas'], message: `La casilla ${c.number} usa la casilla ${r}, que no existe` });
    }
    try {
      fillForm(d, {});
    } catch (e) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['casillas'], message: (e as Error).message });
    }
  });
