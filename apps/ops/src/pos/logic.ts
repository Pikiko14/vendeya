import {
  computeInvoice,
  computePosTotals,
  expectedCash,
  POS_DISCOUNT_SUPERVISOR_PCT,
  POS_PAYMENT_KEYS,
  TAX_CODES,
  type PosPaymentMethod,
  type PosTotals,
} from '@vendeya/shared';
import { matches, normalize } from '@/lib/text';
import type { CartLine, PosCloseSummary, PosMovementRecord, PosProduct, PosRegister, PosSaleRecord, PosSaleUnit } from './types';

/**
 * Lógica pura del POS (sin Vue ni IndexedDB) para poder probarla. Los totales, pagos y efectivo
 * esperado se calculan SIEMPRE con las funciones de @vendeya/shared, las mismas que usa el API.
 */

// ───────────────────────── Numeración provisional ─────────────────────────

/** Código corto de la caja para el número provisional (p. ej. "1", "CAJA2"). */
export function registerShortCode(register: Pick<PosRegister, 'code' | 'name'>, index: number): string {
  const fromCode = (register.code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (fromCode) return fromCode.slice(0, 8);
  const digits = register.name.match(/\d+/)?.[0];
  return digits ? digits.slice(0, 6) : String(index + 1);
}

/** "C{caja}-{000123}": cumple el regex de `posSaleSchema.provisionalNumber`. */
export function provisionalNumber(registerShort: string, n: number): string {
  return `C${registerShort}-${String(n).padStart(6, '0')}`;
}

// ───────────────────────── Catálogo ─────────────────────────

export function productSearchText(p: PosProduct): string {
  return normalize([p.name, p.variantTitle, p.sku, p.barcode].filter(Boolean).join(' '));
}

/** Coincidencia EXACTA por código de barras o SKU (lector o Enter en el buscador). */
export function findExact(products: PosProduct[], raw: string): PosProduct | null {
  const code = raw.trim();
  if (!code) return null;
  const lower = code.toLowerCase();
  return products.find((p) => p.barcode === code) ?? products.find((p) => !!p.sku && p.sku.toLowerCase() === lower) ?? null;
}

export function searchProducts(products: PosProduct[], query: string, categoryId: string | null, limit = 120): PosProduct[] {
  const q = query.trim();
  const out: PosProduct[] = [];
  for (const p of products) {
    if (categoryId && p.categoryId !== categoryId) continue;
    if (q && !matches(productSearchText(p), q)) continue;
    out.push(p);
    if (out.length >= limit) break;
  }
  return out;
}

/** Precio de una unidad de venta: el propio o el base × factor. */
export function saleUnitPrice(p: PosProduct, u: PosSaleUnit | null | undefined): number {
  if (!u) return p.price;
  return u.price ?? p.price * u.factor;
}

export function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join('') || '?'
  );
}

// ───────────────────────── Carrito y descuentos ─────────────────────────

export function cartTotals(lines: CartLine[], globalDiscount: number): PosTotals {
  return computePosTotals(
    lines.map((l) => ({ unitPrice: l.unitPrice, quantity: l.quantity, discount: l.discount })),
    globalDiscount,
  );
}

/** Porcentaje total de descuento (líneas + global) sobre el subtotal. */
export function discountPct(t: Pick<PosTotals, 'subtotal' | 'lineDiscounts' | 'globalDiscount'>): number {
  if (!t.subtotal) return 0;
  return ((t.lineDiscounts + t.globalDiscount) * 100) / t.subtotal;
}

export interface DiscountCheck {
  discountTotal: number;
  pct: number;
  requiresApproval: boolean;
  /** Aprobación vigente cubre el descuento actual. */
  approved: boolean;
  /** Sin conexión y sobre el umbral: no se puede cobrar. */
  blocked: boolean;
  message: string | null;
}

/**
 * Descuentos sobre el umbral requieren aprobación del supervisor (token del API, solo en línea).
 * Sin conexión NO se puede pedir aprobación: la venta queda bloqueada hasta bajar el descuento.
 */
export function checkDiscount(
  t: Pick<PosTotals, 'subtotal' | 'lineDiscounts' | 'globalDiscount'>,
  opts: { thresholdPct?: number; online: boolean; approval?: { token: string; amount: number } | null },
): DiscountCheck {
  const threshold = opts.thresholdPct ?? POS_DISCOUNT_SUPERVISOR_PCT;
  const discountTotal = t.lineDiscounts + t.globalDiscount;
  const pct = discountPct(t);
  const requiresApproval = discountTotal > 0 && pct > threshold;
  const approved = requiresApproval && !!opts.approval && opts.approval.amount >= discountTotal;
  const blocked = requiresApproval && !approved && !opts.online;
  let message: string | null = null;
  if (blocked) message = `Sin conexión no se puede aprobar un descuento mayor al ${threshold} %. Baja el descuento o espera la conexión.`;
  else if (requiresApproval && !approved) message = `El descuento (${pct.toFixed(1)} %) supera el ${threshold} %: requiere aprobación del supervisor.`;
  return { discountTotal, pct, requiresApproval, approved, blocked, message };
}

/** Resumen de impuestos de la tirilla (base + impuesto por tarifa), con el mismo cálculo de la factura. */
export function taxSummary(lines: Array<{ taxCode: CartLine['taxCode'] }>, lineTotals: number[]): Array<{ label: string; base: number; tax: number }> {
  if (!lines.length) return [];
  const inv = computeInvoice(lines.map((l, i) => ({ description: `L${i + 1}`, quantity: 1, unitPriceGross: lineTotals[i] ?? 0, taxCode: l.taxCode })));
  const out = inv.taxSubtotals.map((s) => ({ label: s.scheme === 'INC' ? `INC ${s.rate} %` : `IVA ${s.rate} %`, base: s.base, tax: s.tax }));
  const exempt = lines.reduce((s, l, i) => (TAX_CODES[l.taxCode].scheme === null ? s + (lineTotals[i] ?? 0) : s), 0);
  if (exempt) out.push({ label: 'Excluido', base: exempt, tax: 0 });
  return out;
}

// ───────────────────────── Arqueo ─────────────────────────

export function emptyByMethod(): Record<PosPaymentMethod, number> {
  return Object.fromEntries(POS_PAYMENT_KEYS.map((k) => [k, 0])) as Record<PosPaymentMethod, number>;
}

/**
 * Esperado por medio de pago a partir de lo registrado en el dispositivo (en cola + sincronizado).
 * Efectivo = `expectedCash` (base + ventas − anuladas + ingresos − egresos − retiros).
 */
export function computeExpected(
  openingFloat: number,
  sales: Pick<PosSaleRecord, 'byMethod' | 'status'>[],
  movements: Pick<PosMovementRecord, 'type' | 'amount'>[],
): Record<PosPaymentMethod, number> {
  const out = emptyByMethod();
  let cashSales = 0;
  let cashRefunds = 0;
  for (const s of sales) {
    cashSales += s.byMethod.CASH;
    if (s.status === 'voided') {
      cashRefunds += s.byMethod.CASH;
      continue;
    }
    for (const k of POS_PAYMENT_KEYS) if (k !== 'CASH') out[k] += s.byMethod[k];
  }
  const sum = (t: PosMovementRecord['type']) => movements.filter((m) => m.type === t).reduce((a, m) => a + m.amount, 0);
  out.CASH = expectedCash({ openingFloat, cashSales, cashRefunds, ins: sum('IN'), outs: sum('OUT'), withdrawals: sum('WITHDRAWAL') });
  return out;
}

export function closeSummary(expected: Record<PosPaymentMethod, number>, countedCash: number, countedOther: Partial<Record<PosPaymentMethod, number>>): PosCloseSummary {
  const countedByMethod = emptyByMethod();
  const differenceByMethod = emptyByMethod();
  for (const k of POS_PAYMENT_KEYS) {
    countedByMethod[k] = k === 'CASH' ? countedCash : (countedOther[k] ?? 0);
    differenceByMethod[k] = countedByMethod[k] - expected[k];
  }
  return {
    expectedByMethod: { ...expected },
    countedByMethod,
    differenceByMethod,
    cashExpected: expected.CASH,
    cashCounted: countedCash,
    cashDifference: countedCash - expected.CASH,
  };
}

/** Lee un número de pesos escrito por el usuario ("20.000", "$ 20000"). */
export function parsePesos(v: string | number | null | undefined): number {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0;
  const digits = (v ?? '').replace(/[^0-9]/g, '');
  return digits ? Math.min(1_000_000_000, Number(digits)) : 0;
}
