import { computeInvoice, TAX_CODE_KEYS, taxCodeFromRate, type FiscalParty, type IdType, type InvoiceTotals, type PersonType, type RetentionInput, type TaxCode, type TaxSubtotal, type WithholdingResult } from '@vendeya/shared';
import type { RouteLocationRaw } from 'vue-router';
import type { ProductListItem } from '@/modules/products/api';
import { pesosToCents } from './api';
import { emptyDraft, validateDraft } from './fiscal';
import { blankLine, lineFieldErrors, toDraftLine, type LineForm } from './lines';

/**
 * Lógica pura de la factura manual (sin Vue): estimado con el MISMO motor del servidor
 * (`computeInvoice`), catálogo → líneas, lector de código de barras, atajos y alta rápida de clientes.
 */

// ───────────────────────── Impuestos ─────────────────────────

/** Etiquetas cortas para la tabla (la completa va en el `title`). */
export const TAX_SHORT_LABELS: Record<TaxCode, string> = {
  IVA_19: 'IVA 19 %',
  IVA_5: 'IVA 5 %',
  IVA_0: 'Exento',
  EXCLUIDO: 'Excluido',
  INC_8: 'INC 8 %',
};
export const TAX_OPTIONS = TAX_CODE_KEYS.map((k) => ({ value: k, label: TAX_SHORT_LABELS[k] }));

export const taxSubtotalLabel = (t: Pick<TaxSubtotal, 'scheme' | 'rate'>) => (t.scheme === 'INC' ? `INC ${t.rate} %` : t.rate ? `IVA ${t.rate} %` : 'IVA 0 % (exento)');

const WITHHOLDING_LABELS: Record<WithholdingResult['scheme'], string> = { RETEFUENTE: 'Retención en la fuente', RETEIVA: 'ReteIVA', RETEICA: 'ReteICA' };

// ───────────────────────── Estimado local ─────────────────────────

export const isLineComplete = (l: LineForm) => Object.keys(lineFieldErrors(l)).length === 0;
/** Línea recién creada y sin tocar (se reemplaza al agregar un producto). */
export const isPristine = (l: LineForm) => !l.description.trim() && (l.unitPrice === null || l.unitPrice === undefined) && !l.discount && !l.variantId;

export interface InvoiceEstimate {
  /** Salida exacta de `computeInvoice` para las líneas completas. */
  totals: InvoiceTotals;
  /** `key` de cada línea incluida, en el mismo orden que `totals.lines`. */
  keys: number[];
  /** Líneas aún incompletas (no entran al estimado). */
  skipped: number;
}

/**
 * Estimado instantáneo: las líneas completas pasan por `toDraftLine` (pesos → centavos) y por el motor
 * compartido, igual que en el servidor. Nunca reemplaza la vista previa del servidor.
 */
export function estimateInvoice(lines: LineForm[], retentions?: RetentionInput): InvoiceEstimate | null {
  const included = lines.filter(isLineComplete);
  if (!included.length) return null;
  try {
    const totals = computeInvoice(included.map(toDraftLine), { retentions });
    return { totals, keys: included.map((l) => l.key), skipped: lines.length - included.length };
  } catch {
    return null;
  }
}

/** Lo mínimo para resumir un estimado o una vista previa del servidor (ambos traen líneas y subtotales). */
export interface TotalsLike {
  lines: { unitPriceGross: number; quantity: number; discountGross?: number }[];
  taxSubtotals: TaxSubtotal[];
  withholdings?: WithholdingResult[];
  lineExtension: number;
  taxTotal: number;
  payable: number;
  withholdingTotal?: number;
  netAfterWithholdings?: number;
}

export interface SummaryAmount {
  id: string;
  label: string;
  detail?: string;
  base: number;
  amount: number;
}

export interface InvoiceSummary {
  /** Valor de los productos con impuesto, antes de descuentos. */
  gross: number;
  discounts: number;
  /** Subtotal sin impuestos (suma de bases). */
  lineExtension: number;
  taxes: SummaryAmount[];
  taxTotal: number;
  payable: number;
  withholdings: SummaryAmount[];
  withholdingTotal: number;
  netAfterWithholdings: number;
}

export function summarize(t: TotalsLike): InvoiceSummary {
  const gross = t.lines.reduce((s, l) => s + l.unitPriceGross * l.quantity, 0);
  const discounts = t.lines.reduce((s, l) => s + (l.discountGross ?? 0), 0);
  const withholdings = (t.withholdings ?? []).map((w) => ({ id: w.scheme, label: WITHHOLDING_LABELS[w.scheme], detail: w.rateLabel, base: w.base, amount: w.amount }));
  const withholdingTotal = t.withholdingTotal ?? withholdings.reduce((s, w) => s + w.amount, 0);
  return {
    gross,
    discounts,
    lineExtension: t.lineExtension,
    taxes: t.taxSubtotals.map((x) => ({ id: `${x.scheme}-${x.rate}`, label: taxSubtotalLabel(x), base: x.base, amount: x.tax })),
    taxTotal: t.taxTotal,
    payable: t.payable,
    withholdings,
    withholdingTotal,
    netAfterWithholdings: t.netAfterWithholdings ?? t.payable - withholdingTotal,
  };
}

export interface SummaryDiff {
  label: string;
  estimate: number;
  server: number;
}

/** Diferencias entre el estimado local y la vista previa del servidor (vacío = coinciden al centavo). */
export function summaryDiff(estimate: InvoiceSummary, server: InvoiceSummary): SummaryDiff[] {
  const out: SummaryDiff[] = [];
  const cmp = (label: string, a: number, b: number) => a !== b && out.push({ label, estimate: a, server: b });
  cmp('Descuentos', estimate.discounts, server.discounts);
  cmp('Subtotal sin impuestos', estimate.lineExtension, server.lineExtension);
  const ids = (a: SummaryAmount[], b: SummaryAmount[]) => [...new Set([...a, ...b].map((x) => x.id))];
  for (const id of ids(estimate.taxes, server.taxes)) {
    const a = estimate.taxes.find((x) => x.id === id);
    const b = server.taxes.find((x) => x.id === id);
    cmp((a ?? b)!.label, a?.amount ?? 0, b?.amount ?? 0);
  }
  cmp('Total', estimate.payable, server.payable);
  for (const id of ids(estimate.withholdings, server.withholdings)) {
    const a = estimate.withholdings.find((x) => x.id === id);
    const b = server.withholdings.find((x) => x.id === id);
    cmp((a ?? b)!.label, a?.amount ?? 0, b?.amount ?? 0);
  }
  return out;
}

/** Valor bruto de una línea en centavos (precio × cantidad − descuento), o null si está incompleta. */
export function lineGross(l: LineForm): number | null {
  if (!isLineComplete(l)) return null;
  const d = toDraftLine(l);
  return d.unitPriceGross * d.quantity - (d.discountGross ?? 0);
}

// ───────────────────────── Catálogo ─────────────────────────

export type CatalogProduct = ProductListItem & { taxCode?: TaxCode | null };

export interface CatalogOption {
  /** Id de la variante. */
  id: string;
  productId: string;
  name: string;
  variantTitle: string | null;
  /** Texto que va a la factura. */
  description: string;
  sku: string;
  barcode: string | null;
  /** Precio con impuesto, en centavos. */
  priceCents: number;
  taxCode: TaxCode;
  available: number | null;
  thumbUrl: string | null;
}

const GENERIC_TITLES = /^(default|default title|única|unica|por defecto|estándar|estandar)$/i;

/** Aplana productos → variantes vendibles, con el precio (imp. incluido) convertido a centavos. */
export function catalogOptions(products: CatalogProduct[]): CatalogOption[] {
  return products.flatMap((p) => {
    const variants = p.variants.filter((v) => v.active !== false);
    const taxCode = p.taxCode ?? taxCodeFromRate(p.taxRate);
    return variants.map((v) => {
      const title = v.title?.trim();
      const variantTitle = title && variants.length > 1 && title !== p.name && !GENERIC_TITLES.test(title) ? title : null;
      return {
        id: v.id,
        productId: p.id,
        name: p.name,
        variantTitle,
        description: (variantTitle ? `${p.name} - ${variantTitle}` : p.name).slice(0, 300),
        sku: v.sku,
        barcode: v.barcode,
        priceCents: pesosToCents(v.price),
        taxCode,
        available: typeof v.available === 'number' ? v.available : null,
        thumbUrl: p.thumbUrl,
      };
    });
  });
}

/** Coincidencia EXACTA por código de barras o SKU (lo que escribe un lector + Enter). */
export function exactCodeMatch(options: CatalogOption[], code: string): CatalogOption | null {
  const c = code.trim();
  if (!c) return null;
  const lower = c.toLowerCase();
  return options.find((o) => o.barcode === c) ?? options.find((o) => o.sku.toLowerCase() === lower) ?? null;
}

export function lineFromOption(o: CatalogOption): LineForm {
  return { ...blankLine(o.taxCode), description: o.description, quantity: 1, unitPrice: o.priceCents / 100, sku: o.sku, variantId: o.id };
}

/** Agrega la variante como línea nueva, o suma 1 a la cantidad si ya está en la factura. */
export function addCatalogLine(lines: LineForm[], o: CatalogOption): { lines: LineForm[]; key: number; incremented: boolean } {
  const existing = lines.find((l) => l.variantId === o.id);
  if (existing) {
    const next = lines.map((l) => (l.key === existing.key ? { ...l, quantity: Math.max(0, Math.floor(Number(l.quantity ?? 0))) + 1 } : l));
    return { lines: next, key: existing.key, incremented: true };
  }
  const line = lineFromOption(o);
  return { lines: [...lines.filter((l) => !isPristine(l)), line], key: line.key, incremented: false };
}

/** Línea libre (servicio o producto fuera del catálogo). Reutiliza una línea vacía si ya hay una. */
export function addFreeLine(lines: LineForm[], description = '', taxCode?: TaxCode): { lines: LineForm[]; key: number } {
  const desc = description.trim().slice(0, 300);
  const empty = lines.find(isPristine);
  if (empty) return { lines: lines.map((l) => (l.key === empty.key ? { ...l, description: desc } : l)), key: empty.key };
  const line = { ...blankLine(taxCode ?? lines.at(-1)?.taxCode), description: desc };
  return { lines: [...lines, line], key: line.key };
}

export function duplicateLine(lines: LineForm[], key: number): { lines: LineForm[]; key: number } {
  const i = lines.findIndex((l) => l.key === key);
  if (i < 0) return { lines, key };
  const copy = { ...blankLine(), ...lines[i]!, key: blankLine().key, variantId: undefined };
  return { lines: [...lines.slice(0, i + 1), copy, ...lines.slice(i + 1)], key: copy.key };
}

// ───────────────────────── Habilitación ─────────────────────────

export interface ReadinessStep {
  text: string;
  label: string;
  to: RouteLocationRaw;
}

/** Cada pendiente de `readinessIssues` con el enlace a la pantalla exacta donde se resuelve. */
export function readinessSteps(issues: string[]): ReadinessStep[] {
  return issues.map((text) => {
    const t = text.toLowerCase();
    if (/resoluci|clave técnica|numeraci/.test(t)) return { text, label: 'Ir a Resoluciones', to: { name: 'einvoicing-resolutions' } };
    if (/proveedor|credenciales/.test(t)) return { text, label: 'Ir a Configuración', to: { name: 'einvoicing-settings' } };
    // Los datos del emisor viven en Configuración › Datos fiscales (una sola fuente).
    if (/municipio|dane/.test(t)) return { text, label: 'Completar en Datos fiscales', to: { name: 'settings-fiscal', query: { campo: 'cityCode' } } };
    if (/dirección|direccion/.test(t)) return { text, label: 'Completar en Datos fiscales', to: { name: 'settings-fiscal', query: { campo: 'address' } } };
    if (/datos fiscales/.test(t)) return { text, label: 'Completar en Datos fiscales', to: { name: 'settings-fiscal', query: { campo: 'nit' } } };
    return { text, label: 'Ir a Habilitación', to: { name: 'einvoicing-enablement' } };
  });
}

// ───────────────────────── Atajos de teclado ─────────────────────────

export type ShortcutAction = 'add-line' | 'focus-search' | 'emit' | 'escape';
type KeyLike = Pick<KeyboardEvent, 'key' | 'code' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'target'>;

const asEl = (t: EventTarget | null) => (t && typeof (t as HTMLElement).tagName === 'string' ? (t as HTMLElement) : null);

/** ¿El foco está en un campo donde la tecla escribe texto? */
export function isTypingTarget(t: EventTarget | null): boolean {
  const el = asEl(t);
  if (!el) return false;
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
}

/**
 * Traduce una tecla a una acción de la página.
 *  - `/` enfoca el buscador de productos (no mientras se escribe).
 *  - `Alt+N` agrega una línea (no dentro de áreas de texto, donde Alt puede escribir caracteres).
 *  - `Ctrl/⌘+Enter` vista previa → emitir (en el buscador de productos lo maneja el buscador: agrega línea).
 *  - `Esc` cierra ventanas emergentes.
 */
export function resolveShortcut(e: KeyLike): ShortcutAction | null {
  const el = asEl(e.target);
  if (e.key === 'Escape') return 'escape';
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key === 'Enter') {
    if (el?.closest?.('[data-shortcut-scope="product-search"]')) return null;
    return 'emit';
  }
  if (e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'KeyN' || e.key.toLowerCase() === 'n')) {
    if (el && (el.isContentEditable || el.tagName === 'TEXTAREA')) return null;
    return 'add-line';
  }
  if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) return isTypingTarget(e.target) ? null : 'focus-search';
  return null;
}

// ───────────────────────── Alta rápida de cliente ─────────────────────────

export interface QuickCustomerForm {
  idType: IdType;
  idNumber: string;
  personType: PersonType;
  name: string;
  email: string;
  phone: string;
  cityCode: string;
}

export const emptyQuickCustomer = (name = ''): QuickCustomerForm => ({ idType: 'CC', idNumber: '', personType: 'NATURAL', name, email: '', phone: '', cityCode: '' });

const PHONE_RE = /^\+?[0-9 ()-]{7,20}$/;
const DOCUMENT_RE = /^[0-9A-Za-z.-]{5,20}$/;

export type QuickCustomerResult =
  | { ok: true; customer: { name: string; phone: string; email: string; document?: string }; fiscal: FiscalParty }
  | { ok: false; errors: Record<string, string> };

/** Valida el alta rápida con el esquema fiscal compartido (DV del NIT incluido) y las reglas de Clientes. */
export function validateQuickCustomer(f: QuickCustomerForm): QuickCustomerResult {
  const draft = emptyDraft({
    personType: f.personType,
    idType: f.idType,
    idNumber: f.idNumber.trim(),
    name: f.name.trim(),
    email: f.email.trim(),
    cityCode: f.cityCode.trim(),
    phone: f.phone.trim(),
  });
  const r = validateDraft(draft);
  const errors: Record<string, string> = r.ok ? {} : { ...r.errors };
  if (errors.dv && !errors.idNumber) errors.idNumber = errors.dv;
  delete errors.dv;
  const name = f.name.trim();
  if (name.length < 2 || name.length > 80) errors.name ??= 'Escribe el nombre o la razón social (2 a 80 caracteres)';
  if (!PHONE_RE.test(f.phone.trim())) errors.phone = 'Escribe un celular válido';
  else delete errors.phone;
  if (Object.keys(errors).length || !r.ok) return { ok: false, errors };
  const idNumber = f.idNumber.trim();
  return {
    ok: true,
    customer: { name, phone: f.phone.trim(), email: f.email.trim(), ...(DOCUMENT_RE.test(idNumber) ? { document: idNumber } : {}) },
    fiscal: r.data,
  };
}
