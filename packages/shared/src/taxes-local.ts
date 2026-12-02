import { z } from 'zod';
import type { FormCasilla, TaxCalendarEntry } from './taxes';

/**
 * Contabilidad fase 3, parte B — ICA y ReteICA por municipio, impuesto nacional al consumo (INC, formulario 310),
 * impuesto a las bolsas plásticas y Régimen SIMPLE (anticipos 2593 y declaración anual 260).
 *
 * Cálculos PUROS (sin base de datos) y esquemas compartidos entre API y panel. Montos ENTEROS en pesos. Las tarifas,
 * umbrales, periodicidades, calendarios y casillas son DATOS por ciudad y año (MunicipalTaxParams) o por año
 * (TaxNationalParams), sembrados desde `tax-defaults-b.ts` y editables por la plataforma con auditoría.
 */

// ───────────────────────── Textos ─────────────────────────

export const TAX_B_MESSAGES = {
  CITY_NOT_LOADED: 'Aún no tenemos cargadas las tarifas de ICA de esta ciudad para ese año. Pídele a tu contador la tarifa de tu actividad y que la plataforma la cargue.',
  CITY_UNVERIFIED: 'Los datos de esta ciudad no se han verificado contra la norma oficial: tu contador debe confirmarlos antes de declarar.',
  CITY_CALENDAR_MISSING: 'Aún no está cargado el calendario de esta ciudad: carga las fechas o revísalas en la Secretaría de Hacienda del municipio.',
  NO_ESTABLISHMENTS: 'Registra tus establecimientos (sede, ciudad y actividad CIIU) en Impuestos → Configuración para calcular el ICA.',
  ACTIVITY_REQUIRED: 'Indica la actividad económica (código CIIU) del establecimiento para saber su tarifa de ICA.',
  ACTIVITY_RATE_MISSING: 'No encontramos la tarifa de esa actividad en la ciudad: se usó la tarifa de «demás actividades». Confírmala con tu contador.',
  NOT_INC_RESPONSIBLE: 'Tu negocio no está marcado como responsable del impuesto al consumo (restaurantes, cafeterías y bares).',
  INC_FRANCHISE: 'Las ventas de comidas y bebidas bajo franquicia no tienen impuesto al consumo: llevan IVA (art. 512-1 num. 3 E.T.).',
  NOT_SIMPLE: 'Tu negocio no está en el Régimen SIMPLE.',
  SIMPLE_GROUP_REQUIRED: 'Indica la actividad del Régimen SIMPLE (grupo del art. 908 E.T.) en Impuestos → Configuración.',
  SIMPLE_EXEMPT: 'Como persona natural con ingresos del año anterior de hasta 3.500 UVT no pagas anticipos bimestrales: solo la declaración anual (art. 910 par. 3 E.T.).',
  SIMPLE_NO_ICA: 'En el Régimen SIMPLE el ICA consolidado se paga dentro del anticipo y la declaración anual del SIMPLE: no presentas la declaración de ICA municipal.',
  SIMPLE_NO_RETENTION: 'En el Régimen SIMPLE no eres agente de retención en la fuente (salvo pagos laborales, art. 911 E.T.): no presentas el formulario 350.',
  SIMPLE_IVA_ANNUAL: 'En el Régimen SIMPLE, si eres responsable de IVA, lo declaras una vez al año (art. 915 E.T.).',
  BAGS_DISABLED: 'Activa el impuesto a las bolsas plásticas en Impuestos → Configuración si entregas bolsas plásticas a tus clientes.',
  BAG_RATE_MISSING: 'No está cargada la tarifa por bolsa de ese año: pídele a la plataforma que la cargue (certificación de la DIAN de diciembre).',
  JURISDICTION_REQUIRED: 'Indica la ciudad de la declaración (código DANE del municipio, p. ej. 11001 para Bogotá).',
} as const;

// ───────────────────────── Ciudades ─────────────────────────

/** Grupo de actividad residual del ICA (cuando la actividad no tiene tarifa propia). */
export const ICA_GROUPS = { COMERCIAL: 'Comercial', SERVICIOS: 'Servicios', INDUSTRIAL: 'Industrial', FINANCIERO: 'Financiero' } as const;
export type IcaGroup = keyof typeof ICA_GROUPS;

export type IcaPeriodicity = 'BIMESTRAL' | 'ANUAL';
export const ICA_PERIODICITIES = { BIMESTRAL: { label: 'Bimestral', friendly: 'Cada dos meses' }, ANUAL: { label: 'Anual', friendly: 'Una vez al año' } } as const;

/** Tarifa de ICA por mil de una actividad (CIIU o código municipal), con vigencia. */
export type IcaActivityRate = {
  /** CIIU de 4 o 5 dígitos (o código municipal de actividad). El más largo que coincida gana. */
  code: string;
  label: string;
  /** Tarifa por mil (p. ej. 11.04 = 11,04 ‰). */
  perMil: number;
  group?: IcaGroup;
  /** Tarifa residual del grupo («demás actividades …»). */
  residual?: boolean;
  /** Primer y último mes (AAAA-MM) en que aplica; sin valor = todo el año del parámetro. */
  from?: string;
  to?: string;
  /** A qué declarantes aplica según su periodicidad (transiciones como el Acuerdo 1084/2026 de Bogotá). */
  appliesTo?: 'ALL' | IcaPeriodicity;
  verified: boolean;
  source?: string;
  note?: string;
};

export type IcaRegimeKey = 'COMUN' | 'SIMPLIFICADO' | 'PREFERENCIAL' | 'NO_DECLARANTE';

/** Régimen municipal (simplificado, preferencial, no declarante…) con sus condiciones como datos. */
export type IcaRegimeRule = {
  key: IcaRegimeKey;
  label: string;
  help: string;
  /** ¿Presenta declaración? (false = paga cuota fija o solo le retienen). */
  files: boolean;
  personType?: 'NATURAL' | 'JURIDICA';
  maxEstablishments?: number;
  /** Ingresos del año anterior en la ciudad (UVT) estrictamente menores (o hasta, si `inclusive`). */
  maxIncomeUvt?: number;
  inclusive?: boolean;
  /** Cuota fija anual en UVT por rango de ingresos (régimen preferencial de Bucaramanga). */
  fixedAnnualUvt?: Array<{ upToIncomeUvt: number; uvt: number }>;
  periodicity?: IcaPeriodicity;
  verified: boolean;
  source?: string;
};

export type MunicipalIcaConfig = {
  activities: IcaActivityRate[];
  periodicity: {
    default: IcaPeriodicity;
    /** Bogotá: bimestral si el impuesto a cargo del año anterior supera este valor en UVT. */
    bimonthlyAboveTaxUvt?: number;
    note?: string;
    verified: boolean;
    source?: string;
  };
  regimes: IcaRegimeRule[];
  /** Avisos y tableros: % del ICA (solo con avisos visibles desde el espacio público). */
  avisos: { pct: number; verified: boolean; source?: string } | null;
  /** Sobretasa bomberil: % del ICA; `minIncomeUvt`: solo si los ingresos del año llegan a ese valor; `lastPeriodOnly`: bimestrales la liquidan en el último bimestre. */
  bomberil: { pct: number; minIncomeUvt?: number; lastPeriodOnly?: boolean; verified: boolean; source?: string; note?: string } | null;
  /** ICA consolidado del Régimen SIMPLE por grupo (por mil). */
  simpleConsolidated?: Array<{ group: SimpleGroup; perMil: number; verified: boolean; source?: string }>;
  /** Redondeo de los valores de la declaración (Bogotá pide miles). */
  rounding: number;
};

export type MunicipalReteIcaConfig = {
  /** FLAT: una sola tarifa (Medellín 1,8 ‰); ACTIVITY: la tarifa de la actividad del proveedor (Bogotá, Cali, Bucaramanga). */
  mode: 'FLAT' | 'ACTIVITY';
  flatPerMil?: number;
  /** Base mínima por pago en UVT (Medellín 15 UVT); sin valor = la que fije la ciudad. */
  minBaseUvt?: number;
  periodicity: 'BIMESTRAL' | 'MENSUAL';
  /** Quién es agente de retención (texto para el comercio). */
  agents: string;
  verified: boolean;
  source?: string;
  note?: string;
};

/** Entrada del calendario municipal: `digits` 0 = una fecha para todos (clave '*'); 1 = por último dígito del NIT. */
export type MunicipalCalendarEntry = {
  obligation: 'ICA' | 'RETEICA' | 'ICA_SIMPLIFICADO';
  /** Periodo dentro del año: 'B1'…'B6', '01'…'12' o 'A' (anual). */
  period: string;
  /** Periodicidad de los declarantes a los que aplica la fecha (ICA). */
  periodicity?: IcaPeriodicity;
  digits: 0 | 1;
  dueDates: Record<string, string>;
  /** Solo para contribuyentes con ingresos en este rango (UVT; Cali ICA anual). */
  incomeUvtFrom?: number;
  incomeUvtTo?: number;
  verified: boolean;
  source?: string;
};

export type MunicipalFormLayout = { name: string; note: string; rounding: number; verified: boolean; casillas: FormCasilla[] };

export type MunicipalTaxConfig = {
  cityCode: string;
  year: number;
  name: string;
  department: string;
  /** false = ciudad sin investigar (estructura vacía, todo por cargar). */
  researched: boolean;
  verified: boolean;
  source: string;
  notes?: string | null;
  ica: MunicipalIcaConfig;
  reteIca: MunicipalReteIcaConfig | null;
  calendar: MunicipalCalendarEntry[];
  forms: { ica: MunicipalFormLayout; reteIca: MunicipalFormLayout };
};

/** Normaliza el nombre de una ciudad para compararlo (sin tildes, minúsculas). */
export function normalizeCity(s: string | null | undefined): string {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/d\.?\s?c\.?$/, '')
    .replace(/[^a-z ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const appliesInPeriod = (r: { from?: string; to?: string; appliesTo?: 'ALL' | IcaPeriodicity }, firstMonth: string, periodicity: IcaPeriodicity) =>
  (!r.from || r.from <= firstMonth) && (!r.to || r.to >= firstMonth) && (!r.appliesTo || r.appliesTo === 'ALL' || r.appliesTo === periodicity);

export type IcaRateResult = { perMil: number; code: string; label: string; residual: boolean; verified: boolean; source?: string; note?: string };

/**
 * Tarifa de ICA de una actividad en el periodo: el código más largo que coincida con el CIIU (5 dígitos antes que
 * 4), vigente en el primer mes del periodo y para la periodicidad del declarante; si no hay, la residual del grupo.
 */
export function icaRateFor(ica: Pick<MunicipalIcaConfig, 'activities'>, ciiu: string | null | undefined, firstMonth: string, periodicity: IcaPeriodicity, group?: IcaGroup | null): IcaRateResult | null {
  const code = String(ciiu ?? '').trim().toUpperCase();
  const valid = ica.activities.filter((a) => appliesInPeriod(a, firstMonth, periodicity));
  if (code) {
    // Código más largo primero; a igual código, la tarifa con vigencia más reciente (transiciones).
    const matches = valid.filter((a) => !a.residual && code.startsWith(a.code.toUpperCase())).sort((a, b) => b.code.length - a.code.length || (b.from ?? '').localeCompare(a.from ?? ''));
    const m = matches[0];
    if (m) return { perMil: m.perMil, code: m.code, label: m.label, residual: false, verified: m.verified, source: m.source, note: m.note };
  }
  const g = group ?? (code.startsWith('47') || code.startsWith('46') || code.startsWith('45') ? 'COMERCIAL' : /^(1|2|3[0-3])/.test(code) ? 'INDUSTRIAL' : /^6[4-6]/.test(code) ? 'FINANCIERO' : code ? 'SERVICIOS' : null);
  const r = valid.filter((a) => a.residual && a.group === g).sort((a, b) => (b.from ?? '').localeCompare(a.from ?? ''))[0];
  return r ? { perMil: r.perMil, code: r.code, label: r.label, residual: true, verified: r.verified, source: r.source, note: r.note } : null;
}

/** ICA = base × tarifa por mil (redondeo al peso). */
export function icaAmount(base: number, perMil: number): number {
  return Math.round((Math.max(0, base) * perMil) / 1000);
}

export type IcaComputationInput = {
  /** Base gravable por actividad/establecimiento (ingresos netos del periodo en la ciudad) y su tarifa. */
  lines: Array<{ base: number; perMil: number; avisos: boolean }>;
  avisosPct: number | null;
  /** % de la sobretasa bomberil sobre el ICA (null = no aplica en la ciudad o en el periodo). */
  bomberilPct: number | null;
  /** Retenciones de ICA que te practicaron (anticipo). */
  retenciones: number;
  /** Saldo a favor de la declaración anterior de la misma ciudad. */
  previousBalance: number;
};

export type IcaComputation = { base: number; ica: number; avisos: number; bomberil: number; totalCargo: number; retenciones: number; previousBalance: number; toPay: number; saldoAFavor: number };

/** Liquidación del ICA: impuesto + avisos y tableros + sobretasa bomberil − retenciones − saldo a favor anterior. */
export function computeIca(i: IcaComputationInput): IcaComputation {
  let ica = 0;
  let icaWithAvisos = 0;
  let base = 0;
  for (const l of i.lines) {
    const v = icaAmount(l.base, l.perMil);
    base += Math.max(0, l.base);
    ica += v;
    if (l.avisos) icaWithAvisos += v;
  }
  const avisos = i.avisosPct ? Math.round((icaWithAvisos * i.avisosPct) / 100) : 0;
  const bomberil = i.bomberilPct ? Math.round((ica * i.bomberilPct) / 100) : 0;
  const totalCargo = ica + avisos + bomberil;
  const net = totalCargo - i.retenciones - i.previousBalance;
  return { base, ica, avisos, bomberil, totalCargo, retenciones: i.retenciones, previousBalance: i.previousBalance, toPay: Math.max(0, net), saldoAFavor: Math.max(0, -net) };
}

/**
 * Régimen y periodicidad sugeridos en una ciudad (datos del año). El primer régimen especial cuyas condiciones se
 * cumplen; si no, el común con la periodicidad por defecto (Bogotá: bimestral si el impuesto a cargo del año anterior
 * supera el umbral en UVT). El contador confirma.
 */
export function suggestIcaRegime(
  cfg: Pick<MunicipalIcaConfig, 'regimes' | 'periodicity'>,
  i: { personType: 'NATURAL' | 'JURIDICA' | null; establishmentsInCity: number; prevYearIncome: number | null; prevYearTax: number | null; uvt: number | null },
): { regime: IcaRegimeKey; periodicity: IcaPeriodicity; files: boolean; reason: string; fixedAnnual: number | null; verified: boolean } {
  const uvt = i.uvt ?? 0;
  for (const r of cfg.regimes) {
    if (r.key === 'COMUN') continue;
    if (r.personType && i.personType !== r.personType) continue;
    if (r.maxEstablishments && i.establishmentsInCity > r.maxEstablishments) continue;
    if (r.maxIncomeUvt !== undefined) {
      if (i.prevYearIncome === null || !uvt) continue;
      const limit = r.maxIncomeUvt * uvt;
      if (r.inclusive ? i.prevYearIncome > limit : i.prevYearIncome >= limit) continue;
    }
    const tier = r.fixedAnnualUvt?.find((t) => (i.prevYearIncome ?? 0) <= t.upToIncomeUvt * uvt);
    return { regime: r.key, periodicity: r.periodicity ?? 'ANUAL', files: r.files, reason: `${r.label}: ${r.help}`, fixedAnnual: tier && uvt ? Math.round(tier.uvt * uvt) : null, verified: r.verified };
  }
  const p = cfg.periodicity;
  if (p.bimonthlyAboveTaxUvt !== undefined && uvt && i.prevYearTax !== null) {
    const limit = Math.round(p.bimonthlyAboveTaxUvt * uvt);
    if (i.prevYearTax > limit) return { regime: 'COMUN', periodicity: 'BIMESTRAL', files: true, reason: `El ICA a cargo del año anterior ($${i.prevYearTax.toLocaleString('es-CO')}) supera ${p.bimonthlyAboveTaxUvt} UVT ($${limit.toLocaleString('es-CO')}): declaras cada dos meses.`, fixedAnnual: null, verified: p.verified };
    return { regime: 'COMUN', periodicity: 'ANUAL', files: true, reason: `El ICA a cargo del año anterior no supera ${p.bimonthlyAboveTaxUvt} UVT ($${limit.toLocaleString('es-CO')}): declaras una vez al año.`, fixedAnnual: null, verified: p.verified };
  }
  return { regime: 'COMUN', periodicity: p.default, files: true, reason: p.default === 'ANUAL' ? 'En esta ciudad el ICA se declara una vez al año.' : 'En esta ciudad el ICA se declara cada dos meses.', fixedAnnual: null, verified: p.verified };
}

/** ¿La tarifa de ReteICA de Compras sigue la regla de la ciudad? (Medellín: 1,8 ‰ fija; otras: la de la actividad del proveedor). */
export function reteIcaRuleCheck(rule: MunicipalReteIcaConfig | null, merchantPerMil: number, cityName: string): { ok: boolean; message: string; suggestedPerMil: number | null } {
  if (!rule) return { ok: true, message: `No tenemos cargada la regla de ReteICA de ${cityName}: confírmala con tu contador.`, suggestedPerMil: null };
  if (rule.mode === 'FLAT') {
    const ok = merchantPerMil === 0 || Math.abs(merchantPerMil - (rule.flatPerMil ?? 0)) < 0.0005;
    return {
      ok,
      message: ok ? `En ${cityName} la ReteICA es una tarifa fija de ${(rule.flatPerMil ?? 0).toLocaleString('es-CO')} por mil.` : `En ${cityName} la ReteICA es una tarifa fija de ${(rule.flatPerMil ?? 0).toLocaleString('es-CO')} por mil y en Compras tienes ${merchantPerMil.toLocaleString('es-CO')} por mil.`,
      suggestedPerMil: rule.flatPerMil ?? null,
    };
  }
  return { ok: true, message: `En ${cityName} la ReteICA se practica con la tarifa de la actividad del proveedor (si no la informa, la tarifa máxima). Revisa que la tarifa de Compras (${merchantPerMil.toLocaleString('es-CO')} por mil) corresponda a la actividad de cada proveedor.`, suggestedPerMil: null };
}

/** Vencimiento de una obligación municipal (por último dígito del NIT o fecha única; Cali: por rango de ingresos). */
export function municipalDueDate(calendar: MunicipalCalendarEntry[], obligation: MunicipalCalendarEntry['obligation'], periodCode: string, nit: string | null, opts: { periodicity?: IcaPeriodicity; incomeUvt?: number | null } = {}): { dueDate: string; verified: boolean; source?: string } | null {
  const candidates = calendar.filter((e) => e.obligation === obligation && e.period === periodCode && (!e.periodicity || !opts.periodicity || e.periodicity === opts.periodicity));
  const byIncome = candidates.filter((e) => e.incomeUvtFrom === undefined && e.incomeUvtTo === undefined ? true : opts.incomeUvt !== null && opts.incomeUvt !== undefined && opts.incomeUvt >= (e.incomeUvtFrom ?? 0) && (e.incomeUvtTo === undefined || opts.incomeUvt < e.incomeUvtTo));
  const list = byIncome.length ? byIncome : candidates.filter((e) => e.incomeUvtFrom === undefined || e.incomeUvtFrom === 0);
  for (const e of list) {
    const key = e.digits === 0 ? '*' : String(nit ?? '').replace(/\D/g, '').slice(-1);
    const d = e.dueDates[key];
    if (d) return { dueDate: d, verified: e.verified, source: e.source };
  }
  return null;
}

// ───────────────────────── Impuesto nacional al consumo ─────────────────────────

export type IncResponsibilityInput = { personType: 'NATURAL' | 'JURIDICA' | null; prevYearIncome: number | null; uvtPrevYear: number | null; thresholdUvt: number; establishments: number; franchise: boolean };

/**
 * ¿Responsable del INC de restaurantes y bares? (art. 512-13 E.T.): las personas naturales con ingresos brutos del
 * año anterior menores a 3.500 UVT (dato del año) y un solo establecimiento NO son responsables. Las franquicias no
 * causan INC (llevan IVA, art. 512-1 num. 3). El contador confirma.
 */
export function incResponsibility(i: IncResponsibilityInput): { responsible: boolean; reason: string; thresholdPesos: number | null } {
  const thresholdPesos = i.uvtPrevYear ? Math.round(i.thresholdUvt * i.uvtPrevYear) : null;
  if (i.franchise) return { responsible: false, reason: TAX_B_MESSAGES.INC_FRANCHISE, thresholdPesos };
  if (i.personType === 'JURIDICA') return { responsible: true, reason: 'Las personas jurídicas que venden comidas y bebidas preparadas son responsables del impuesto al consumo.', thresholdPesos };
  if (i.establishments > 1) return { responsible: true, reason: 'Tienes más de un establecimiento: eres responsable del impuesto al consumo.', thresholdPesos };
  if (thresholdPesos === null || i.prevYearIncome === null) return { responsible: true, reason: 'No tenemos tus ingresos del año anterior o la UVT: confirma con tu contador si eres responsable.', thresholdPesos };
  if (i.prevYearIncome < thresholdPesos) return { responsible: false, reason: `Tus ingresos del año anterior ($${i.prevYearIncome.toLocaleString('es-CO')}) son menores a ${i.thresholdUvt.toLocaleString('es-CO')} UVT ($${thresholdPesos.toLocaleString('es-CO')}) y tienes un solo local: no eres responsable del impuesto al consumo.`, thresholdPesos };
  return { responsible: true, reason: `Tus ingresos del año anterior ($${i.prevYearIncome.toLocaleString('es-CO')}) llegan a ${i.thresholdUvt.toLocaleString('es-CO')} UVT ($${thresholdPesos.toLocaleString('es-CO')}): eres responsable del impuesto al consumo.`, thresholdPesos };
}

/** Impuesto a las bolsas plásticas: cantidad × tarifa del año × % del nivel (100 % tarifa plena; 0/25/50/75 % niveles 1–4). */
export function plasticBagTax(count: number, ratePerBag: number, levelPct = 100): number {
  return Math.round((Math.max(0, Math.trunc(count)) * ratePerBag * levelPct) / 100);
}

// ───────────────────────── Régimen SIMPLE ─────────────────────────

/** Grupos de actividad del art. 908 E.T. (Ley 2277/2022; num. 3 de profesionales revivido por la Sent. C-540/2023). */
export const SIMPLE_GROUPS = {
  '1': { label: 'Tiendas pequeñas, minimercados, micromercados y peluquería', article: 'Art. 908 num. 1 E.T.' },
  '2': { label: 'Comercio al por mayor y al detal, servicios técnicos y mecánicos, construcción, industria y demás actividades', article: 'Art. 908 num. 2 E.T.' },
  '3': { label: 'Expendio de comidas y bebidas, y transporte', article: 'Art. 908 num. 3 E.T. (+8 % de impuesto al consumo si vendes comidas y bebidas)' },
  '3P': { label: 'Servicios profesionales, de consultoría y científicos (profesiones liberales)', article: 'Art. 908 num. 3 E.T. (revivido)' },
  '6': { label: 'Reciclaje y desperdicios (CIIU 4665, 3830, 3811)', article: 'Art. 908 num. 6 E.T.' },
} as const;
export type SimpleGroup = keyof typeof SIMPLE_GROUPS;
export const SIMPLE_GROUP_KEYS = Object.keys(SIMPLE_GROUPS) as [SimpleGroup, ...SimpleGroup[]];

/** Rango de una tabla SIMPLE: ingresos en UVT desde (incluido) hasta (excluido) → tarifa en %. */
export type SimpleRange = { group: SimpleGroup; fromUvt: number; toUvt: number | null; ratePct: number; verified: boolean; note?: string };

/** Tarifa SIMPLE para unos ingresos (en UVT) del grupo. null si no hay rango (p. ej. ingresos sobre el tope). */
export function simpleRateFor(table: SimpleRange[], group: SimpleGroup, incomeUvt: number): SimpleRange | null {
  return table.find((r) => r.group === group && incomeUvt >= r.fromUvt && (r.toUvt === null || incomeUvt < r.toUvt)) ?? null;
}

export type SimpleAnticipoInput = {
  /** Ingresos brutos del bimestre (netos de devoluciones). */
  income: number;
  uvt: number;
  group: SimpleGroup;
  table: SimpleRange[];
  /** INC del bimestre (8 % del expendio de comidas y bebidas: lo que se cobró y quedó en 24950501). */
  inc: number;
  /** Ingresos por ciudad y tarifa del ICA consolidado (por mil) para el componente territorial. */
  icaByCity: Array<{ cityCode: string; name: string; income: number; perMil: number | null }>;
};

export type SimpleAnticipoResult = {
  incomeUvt: number;
  rate: SimpleRange | null;
  /** Impuesto SIMPLE del bimestre (tarifa consolidada × ingresos): incluye el componente ICA. */
  simple: number;
  ica: Array<{ cityCode: string; name: string; income: number; perMil: number | null; amount: number }>;
  icaTotal: number;
  /** Componente nacional = SIMPLE − componente ICA (no negativo). */
  national: number;
  inc: number;
  total: number;
  warnings: string[];
};

/**
 * Anticipo bimestral del SIMPLE (formulario 2593): ingresos × tarifa consolidada del grupo según el rango de ingresos
 * del bimestre en UVT (art. 908 par. 4). El ICA consolidado se entiende integrado en esa tarifa (art. 907, 908 par.
 * 2-3): se informa por municipio y el resto es el componente nacional. Se adiciona el 8 % del INC (art. 908 par. 1 y
 * 4). Tratamiento del componente ICA marcado [INCIERTO]: el contador lo valida contra el recibo de la DIAN.
 */
export function computeSimpleAnticipo(i: SimpleAnticipoInput): SimpleAnticipoResult {
  const warnings: string[] = [];
  const incomeUvt = i.uvt ? Math.round((Math.max(0, i.income) / i.uvt) * 100) / 100 : 0;
  const rate = simpleRateFor(i.table, i.group, incomeUvt);
  if (!rate && i.income > 0) warnings.push('No hay tarifa SIMPLE para esos ingresos (revisa el grupo o el tope de ingresos del régimen).');
  const simple = rate ? Math.round((Math.max(0, i.income) * rate.ratePct) / 100) : 0;
  const ica = i.icaByCity.map((c) => {
    if (c.perMil === null) warnings.push(`No está cargada la tarifa del ICA consolidado del SIMPLE en ${c.name}: el componente ICA queda en $0 (confírmalo con tu contador).`);
    return { ...c, amount: c.perMil === null ? 0 : Math.round((Math.max(0, c.income) * c.perMil) / 1000) };
  });
  const icaTotal = ica.reduce((s, c) => s + c.amount, 0);
  if (icaTotal > simple) warnings.push('El componente ICA supera el impuesto SIMPLE del bimestre: revisa las tarifas con tu contador.');
  const national = Math.max(0, simple - icaTotal);
  return { incomeUvt, rate, simple, ica, icaTotal, national, inc: Math.max(0, i.inc), total: simple + Math.max(0, i.inc), warnings };
}

/** ¿Exonerado de anticipos? Personas naturales del SIMPLE con ingresos del año anterior de hasta 3.500 UVT (art. 910 par. 3). */
export function simpleAnticipoExempt(i: { personType: 'NATURAL' | 'JURIDICA' | null; prevYearIncome: number | null; uvtPrevYear: number | null; exemptUpToUvt: number }): boolean {
  if (i.personType !== 'NATURAL' || i.prevYearIncome === null || !i.uvtPrevYear) return false;
  return i.prevYearIncome <= i.exemptUpToUvt * i.uvtPrevYear;
}

/** Declaración anual del SIMPLE (formulario 260): ingresos del año × tarifa anual + INC del año − anticipos pagados. */
export function computeSimpleAnnual(i: { income: number; uvt: number; group: SimpleGroup; table: SimpleRange[]; inc: number; anticipos: number }) {
  const incomeUvt = i.uvt ? Math.round((Math.max(0, i.income) / i.uvt) * 100) / 100 : 0;
  const rate = simpleRateFor(i.table, i.group, incomeUvt);
  const simple = rate ? Math.round((Math.max(0, i.income) * rate.ratePct) / 100) : 0;
  const total = simple + Math.max(0, i.inc);
  const net = total - i.anticipos;
  return { incomeUvt, rate, simple, inc: Math.max(0, i.inc), total, anticipos: i.anticipos, toPay: Math.max(0, net), saldoAFavor: Math.max(0, -net) };
}

// ───────────────────────── Parámetros nacionales de la parte B (por año) ─────────────────────────

export type TaxNationalConfig = {
  year: number;
  /** Impuesto a las bolsas plásticas (art. 512-15 E.T.): pesos por bolsa, ajustado cada año por la DIAN. */
  plasticBag: { rate: number | null; levels: Array<{ level: 0 | 1 | 2 | 3 | 4; pct: number }>; verified: boolean; source: string };
  /** INC de restaurantes y bares (arts. 512-1, 512-9, 512-13 E.T.). */
  inc: { restaurantRatePct: number; nonResponsibleUvt: number; verified: boolean; source: string };
  /** Régimen SIMPLE (arts. 903–916 E.T.). */
  simple: { anticipo: SimpleRange[]; annual: SimpleRange[]; exemptAnticipoUvt: number; incAddPct: number; maxIncomeUvt: number; verified: boolean; source: string; notes?: string };
  /** Vencimientos nacionales nuevos (anticipo y anual del SIMPLE, IVA anual del SIMPLE). */
  calendar: TaxCalendarEntry[];
  source: string;
  verified: boolean;
  notes?: string | null;
};

// ───────────────────────── Valores calculados (casillas) ─────────────────────────

export const ICA_VALUE_KEYS = {
  'ica.ingresosBrutos': 'Ingresos brutos del periodo en la ciudad',
  'ica.devoluciones': 'Devoluciones, rebajas y descuentos',
  'ica.base': 'Base gravable (ingresos netos)',
  'ica.impuesto': 'Impuesto de industria y comercio',
  'ica.avisos': 'Avisos y tableros',
  'ica.bomberil': 'Sobretasa bomberil',
  'ica.retenciones': 'Retenciones de ICA que te practicaron',
  'ica.saldoFavorAnterior': 'Saldo a favor de la declaración anterior',
  'reteica.base': 'Base de las retenciones de ICA practicadas',
  'reteica.practicadas': 'Retenciones de ICA practicadas',
  'reteica.anuladas': 'Retenciones de ICA anuladas o devueltas',
} as const;

export const INC_VALUE_KEYS = {
  'inc.base.8': 'Base de los servicios de restaurante y bar gravados al 8 %',
  'inc.impuesto.8': 'Impuesto al consumo generado al 8 %',
  'bolsas.cantidad.plena': 'Bolsas plásticas a tarifa plena',
  'bolsas.cantidad.n1': 'Bolsas plásticas nivel 1 (0 %)',
  'bolsas.cantidad.n2': 'Bolsas plásticas nivel 2 (25 %)',
  'bolsas.cantidad.n3': 'Bolsas plásticas nivel 3 (50 %)',
  'bolsas.cantidad.n4': 'Bolsas plásticas nivel 4 (75 %)',
  'bolsas.impuesto.plena': 'Impuesto de bolsas a tarifa plena',
  'bolsas.impuesto.n1': 'Impuesto de bolsas nivel 1',
  'bolsas.impuesto.n2': 'Impuesto de bolsas nivel 2',
  'bolsas.impuesto.n3': 'Impuesto de bolsas nivel 3',
  'bolsas.impuesto.n4': 'Impuesto de bolsas nivel 4',
} as const;

export const SIMPLE_VALUE_KEYS = {
  'simple.ingresos': 'Ingresos brutos del periodo',
  'simple.impuesto': 'Impuesto SIMPLE (tarifa consolidada)',
  'simple.ica': 'Componente ICA consolidado (municipios)',
  'simple.inc': 'Impuesto al consumo (8 %)',
  'simple.anticipos': 'Anticipos pagados en el año',
} as const;

// ───────────────────────── Esquemas ─────────────────────────

const text = (max: number) => z.string().trim().min(1).max(max).refine((v) => !/[<>]/.test(v), 'Texto inválido');
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)');
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const cityCode = z.string().regex(/^\d{5}$/, 'Código DANE del municipio (5 dígitos)');

/** Establecimiento de comercio: sede → ciudad, actividad CIIU, avisos y régimen municipal confirmado. */
export const taxEstablishmentSchema = z
  .object({
    locationId: z.string().uuid().nullable().optional(),
    name: text(120),
    cityCode,
    /** Actividad económica CIIU (4 o 5 dígitos) o código municipal de actividad. */
    ciiu: z.string().trim().regex(/^[0-9A-Z]{3,6}$/i, 'Código de actividad inválido').nullable().optional(),
    activityLabel: text(200).nullable().optional(),
    /** Grupo residual si la actividad no tiene tarifa propia. */
    icaGroup: z.enum(['COMERCIAL', 'SERVICIOS', 'INDUSTRIAL', 'FINANCIERO']).nullable().optional(),
    /** Establecimiento principal: recibe los ingresos sin sede (facturas directas, movimientos manuales). */
    isMain: z.boolean().optional(),
    /** Tiene avisos o tableros visibles desde la calle (paga avisos y tableros). */
    hasAvisos: z.boolean().optional(),
    /** Régimen municipal y periodicidad confirmados por el contador (null = usar la sugerencia). */
    icaRegime: z.enum(['COMUN', 'SIMPLIFICADO', 'PREFERENCIAL', 'NO_DECLARANTE']).nullable().optional(),
    icaPeriodicity: z.enum(['BIMESTRAL', 'ANUAL']).nullable().optional(),
    /** Sujeto a la sobretasa bomberil (null = según el umbral de la ciudad). */
    bomberil: z.boolean().nullable().optional(),
    active: z.boolean().optional(),
  })
  .strict();
export type TaxEstablishmentInput = z.infer<typeof taxEstablishmentSchema>;

/** Datos de la parte B del perfil tributario. */
export const taxProfileBSchema = z
  .object({
    /** ORDINARIO o SIMPLE (Régimen Simple de Tributación). */
    taxRegime: z.enum(['ORDINARIO', 'SIMPLE']).optional(),
    simpleGroup: z.enum(SIMPLE_GROUP_KEYS).nullable().optional(),
    /** Responsable del impuesto al consumo (restaurantes, cafeterías, bares). null = según la sugerencia. */
    incResponsible: z.boolean().nullable().optional(),
    /** Vende comidas y bebidas bajo franquicia (no causa INC). */
    incFranchise: z.boolean().optional(),
    /** Entrega bolsas plásticas y cobra el impuesto (art. 512-15 E.T.). */
    plasticBagsEnabled: z.boolean().optional(),
    /** Ingresos brutos de un año que la contabilidad no tiene completo (los escribe el contador). */
    prevYearIncome: z.object({ year: z.number().int().min(2020).max(2100), amount: z.number().int().min(0).max(2_000_000_000_000) }).strict().optional(),
  })
  .strict();
export type TaxProfileBInput = z.infer<typeof taxProfileBSchema>;

const formCasillaSchema = z
  .object({
    number: z.number().int().positive().max(9999),
    label: z.string().trim().min(1).max(300),
    section: z.string().trim().min(1).max(120),
    value: z.union([
      z.object({ key: z.string().min(1).max(80), noRound: z.boolean().optional() }).strict(),
      z.object({ keys: z.array(z.string().min(1).max(80)).min(1).max(40) }).strict(),
      z.object({ sum: z.array(z.number().int().positive()).min(1).max(60), minus: z.array(z.number().int().positive()).max(30).optional(), floor0: z.boolean().optional() }).strict(),
      z.object({ const: z.number().int() }).strict(),
    ]),
    verified: z.boolean().optional(),
    note: z.string().max(500).optional(),
  })
  .strict();

const formLayoutSchema = z.object({ name: z.string().trim().min(3).max(200), note: z.string().max(1000), rounding: z.number().int().min(1).max(1_000_000), verified: z.boolean(), casillas: z.array(formCasillaSchema).max(200) }).strict();

const activitySchema = z
  .object({
    code: z.string().trim().min(1).max(20),
    label: z.string().trim().min(1).max(300),
    perMil: z.number().min(0).max(100),
    group: z.enum(['COMERCIAL', 'SERVICIOS', 'INDUSTRIAL', 'FINANCIERO']).optional(),
    residual: z.boolean().optional(),
    from: month.optional(),
    to: month.optional(),
    appliesTo: z.enum(['ALL', 'BIMESTRAL', 'ANUAL']).optional(),
    verified: z.boolean(),
    source: z.string().max(1000).optional(),
    note: z.string().max(1000).optional(),
  })
  .strict();

const regimeSchema = z
  .object({
    key: z.enum(['COMUN', 'SIMPLIFICADO', 'PREFERENCIAL', 'NO_DECLARANTE']),
    label: z.string().trim().min(1).max(120),
    help: z.string().trim().min(1).max(1000),
    files: z.boolean(),
    personType: z.enum(['NATURAL', 'JURIDICA']).optional(),
    maxEstablishments: z.number().int().positive().optional(),
    maxIncomeUvt: z.number().positive().optional(),
    inclusive: z.boolean().optional(),
    fixedAnnualUvt: z.array(z.object({ upToIncomeUvt: z.number().positive(), uvt: z.number().min(0) }).strict()).max(10).optional(),
    periodicity: z.enum(['BIMESTRAL', 'ANUAL']).optional(),
    verified: z.boolean(),
    source: z.string().max(1000).optional(),
  })
  .strict();

export const municipalCalendarEntrySchema = z
  .object({
    obligation: z.enum(['ICA', 'RETEICA', 'ICA_SIMPLIFICADO']),
    period: z.string().regex(/^(0[1-9]|1[0-2]|B[1-6]|A)$/),
    periodicity: z.enum(['BIMESTRAL', 'ANUAL']).optional(),
    digits: z.union([z.literal(0), z.literal(1)]),
    dueDates: z.record(z.string().regex(/^(\*|\d)$/), day),
    incomeUvtFrom: z.number().min(0).optional(),
    incomeUvtTo: z.number().positive().optional(),
    verified: z.boolean(),
    source: z.string().max(1000).optional(),
  })
  .strict()
  .superRefine((e, ctx) => {
    const keys = Object.keys(e.dueDates);
    if (e.digits === 0 && (keys.length !== 1 || keys[0] !== '*')) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['dueDates'], message: 'Con una fecha única usa la clave "*"' });
    if (e.digits === 1 && (keys.length !== 10 || keys.some((k) => !/^\d$/.test(k)))) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['dueDates'], message: 'Debe haber 10 fechas (una por cada último dígito del NIT)' });
  });

/** Parámetros de una ciudad y año (PUT de plataforma). */
export const municipalTaxConfigSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    department: z.string().trim().min(2).max(120),
    researched: z.boolean(),
    verified: z.boolean(),
    source: z.string().trim().min(3).max(2000),
    notes: z.string().max(4000).nullable().optional(),
    ica: z
      .object({
        activities: z.array(activitySchema).max(500),
        periodicity: z.object({ default: z.enum(['BIMESTRAL', 'ANUAL']), bimonthlyAboveTaxUvt: z.number().positive().optional(), note: z.string().max(1000).optional(), verified: z.boolean(), source: z.string().max(1000).optional() }).strict(),
        regimes: z.array(regimeSchema).max(10),
        avisos: z.object({ pct: z.number().min(0).max(100), verified: z.boolean(), source: z.string().max(1000).optional() }).strict().nullable(),
        bomberil: z.object({ pct: z.number().min(0).max(100), minIncomeUvt: z.number().positive().optional(), lastPeriodOnly: z.boolean().optional(), verified: z.boolean(), source: z.string().max(1000).optional(), note: z.string().max(1000).optional() }).strict().nullable(),
        simpleConsolidated: z.array(z.object({ group: z.enum(SIMPLE_GROUP_KEYS), perMil: z.number().min(0).max(200), verified: z.boolean(), source: z.string().max(1000).optional() }).strict()).max(10).optional(),
        rounding: z.number().int().min(1).max(1_000_000),
      })
      .strict(),
    reteIca: z
      .object({
        mode: z.enum(['FLAT', 'ACTIVITY']),
        flatPerMil: z.number().min(0).max(100).optional(),
        minBaseUvt: z.number().min(0).optional(),
        periodicity: z.enum(['BIMESTRAL', 'MENSUAL']),
        agents: z.string().trim().min(3).max(2000),
        verified: z.boolean(),
        source: z.string().max(1000).optional(),
        note: z.string().max(1000).optional(),
      })
      .strict()
      .nullable(),
    calendar: z.array(municipalCalendarEntrySchema).max(200),
    forms: z.object({ ica: formLayoutSchema, reteIca: formLayoutSchema }).strict(),
  })
  .strict();

const simpleRangeSchema = z.object({ group: z.enum(SIMPLE_GROUP_KEYS), fromUvt: z.number().min(0), toUvt: z.number().positive().nullable(), ratePct: z.number().min(0).max(100), verified: z.boolean(), note: z.string().max(500).optional() }).strict();

/** Parámetros nacionales de la parte B de un año (PUT de plataforma). El calendario usa el esquema de la parte A. */
export const taxNationalConfigSchema = z
  .object({
    plasticBag: z.object({ rate: z.number().int().min(0).max(100_000).nullable(), levels: z.array(z.object({ level: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4)]), pct: z.number().min(0).max(100) }).strict()).max(5), verified: z.boolean(), source: z.string().max(1000) }).strict(),
    inc: z.object({ restaurantRatePct: z.number().min(0).max(100), nonResponsibleUvt: z.number().positive(), verified: z.boolean(), source: z.string().max(1000) }).strict(),
    simple: z
      .object({ anticipo: z.array(simpleRangeSchema).max(60), annual: z.array(simpleRangeSchema).max(60), exemptAnticipoUvt: z.number().min(0), incAddPct: z.number().min(0).max(100), maxIncomeUvt: z.number().positive(), verified: z.boolean(), source: z.string().max(2000), notes: z.string().max(2000).optional() })
      .strict(),
    calendar: z.array(z.unknown()).max(100),
    source: z.string().trim().min(3).max(2000),
    verified: z.boolean(),
    notes: z.string().max(4000).nullable().optional(),
  })
  .strict();

export const bagLevelSchema = z.number().int().min(0).max(4);
export const plasticBagsCountSchema = z.number().int().min(0).max(500);

export { day as taxDaySchema };
