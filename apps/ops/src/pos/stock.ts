import type { CartLine, PosCatalog, PosProduct, PosSaleUnit } from './types';

/**
 * Control de existencias del POS (lógica pura). Todo se mide en UNIDADES BASE: una línea de
 * "Caja ×24" con cantidad 2 consume 48. Excepciones: productos bajo pedido (`onDemand`) y el ajuste
 * del comercio "Permitir vender sin stock" (`allowOversell`), que advierte en vez de bloquear.
 */

export interface StockRules {
  allowOversell: boolean;
}

/** ¿Este producto controla existencias en el POS? */
export function controlsStock(p: Pick<PosProduct, 'onDemand' | 'stock'>): boolean {
  return !p.onDemand && p.stock !== null && p.stock !== undefined;
}

/** Unidades base de una variante ya en el carrito (todas sus líneas y unidades de venta). */
export function cartBaseQty(lines: Pick<CartLine, 'variantId' | 'quantity' | 'factor'>[], variantId: string): number {
  return lines.reduce((s, l) => (l.variantId === variantId ? s + l.quantity * (l.factor ?? 1) : s), 0);
}

/** Disponible que queda para agregar (después de lo que ya está en el carrito). `null` = sin control. */
export function remainingFor(p: Pick<PosProduct, 'variantId' | 'onDemand' | 'stock'>, lines: Pick<CartLine, 'variantId' | 'quantity' | 'factor'>[]): number | null {
  if (!controlsStock(p)) return null;
  return (p.stock ?? 0) - cartBaseQty(lines, p.variantId);
}

export interface StockCheck {
  ok: boolean;
  /** Se permite pero con advertencia (sobreventa autorizada por el comercio). */
  warning: string | null;
  /** Bloqueado: mensaje para mostrar junto a la línea o el producto. */
  message: string | null;
  available: number | null;
  /** Unidades base que quedarían en el carrito para esa variante. */
  requested: number;
}

const units = (n: number) => `${n} ${n === 1 ? 'unidad' : 'unidades'}`;

/**
 * ¿Se puede llevar la variante a `newBaseQty` unidades base en total (sumando todas sus líneas)?
 * `product.stock` es el disponible actual de la sede (ya descontadas las ventas en cola del equipo).
 */
export function checkStock(p: Pick<PosProduct, 'name' | 'onDemand' | 'stock'>, newBaseQty: number, rules: StockRules): StockCheck {
  if (!controlsStock(p)) return { ok: true, warning: null, message: null, available: null, requested: newBaseQty };
  const available = Math.max(0, p.stock ?? 0);
  if (newBaseQty <= available) return { ok: true, warning: null, message: null, available, requested: newBaseQty };
  if (rules.allowOversell) {
    return { ok: true, warning: `Solo quedan ${units(available)} de ${p.name} en esta sede. Tu comercio permite vender sin stock: revisa el inventario después.`, message: null, available, requested: newBaseQty };
  }
  const message = available <= 0 ? `Agotado en esta sede: ${p.name}.` : `Solo quedan ${units(available)} de ${p.name} en esta sede.`;
  return { ok: false, warning: null, message, available, requested: newBaseQty };
}

/** Comprueba agregar `addQty` de una unidad de venta a lo que ya hay en el carrito. */
export function checkAdd(p: PosProduct, unit: Pick<PosSaleUnit, 'factor'> | null, addQty: number, lines: Pick<CartLine, 'variantId' | 'quantity' | 'factor'>[], rules: StockRules): StockCheck {
  return checkStock(p, cartBaseQty(lines, p.variantId) + addQty * (unit?.factor ?? 1), rules);
}

/** Máxima cantidad de una línea (en su unidad de venta) sin pasar el disponible. `null` = sin límite. */
export function maxLineQty(p: Pick<PosProduct, 'variantId' | 'onDemand' | 'stock'>, line: Pick<CartLine, 'key' | 'variantId' | 'factor'>, lines: Pick<CartLine, 'key' | 'variantId' | 'quantity' | 'factor'>[], rules: StockRules): number | null {
  if (!controlsStock(p) || rules.allowOversell) return null;
  const others = lines.reduce((s, l) => (l.variantId === line.variantId && l.key !== line.key ? s + l.quantity * (l.factor ?? 1) : s), 0);
  return Math.max(0, Math.floor(((p.stock ?? 0) - others) / (line.factor ?? 1)));
}

/** ¿El mosaico/variante se muestra "Agotado" (deshabilitado)? */
export function isSoldOut(p: Pick<PosProduct, 'onDemand' | 'stock'>, rules: StockRules, factor = 1): boolean {
  return controlsStock(p) && !rules.allowOversell && (p.stock ?? 0) < factor;
}

/** Texto de existencias: "quedan 30 und." o, con unidad de venta, "1 Caja (24) · quedan 30 und.". */
export function stockText(p: Pick<PosProduct, 'onDemand' | 'stock'>, remaining?: number | null, unit?: { name: string; factor: number; qty?: number } | null): string {
  if (p.onDemand) return 'Bajo pedido';
  if (!controlsStock(p)) return '';
  const left = remaining ?? p.stock ?? 0;
  const base = left <= 0 ? 'Agotado' : `quedan ${left} und.`;
  if (!unit || unit.factor === 1) return base;
  return `${unit.qty ?? 1} ${unit.name} (${unit.factor}) · ${base}`;
}

/** Unidades base por variante de unas líneas de venta (payload), con el factor de su unidad. */
export function baseQtyByVariant(lines: Array<{ variantId: string; saleUnitId?: string; quantity: number }>, catalog: Pick<PosCatalog, 'products'> | null): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of lines) {
    const factor = l.saleUnitId ? (catalog?.products.find((p) => p.variantId === l.variantId)?.saleUnits.find((u) => u.id === l.saleUnitId)?.factor ?? 1) : 1;
    out.set(l.variantId, (out.get(l.variantId) ?? 0) + l.quantity * factor);
  }
  return out;
}

/** Aplica un delta de existencias (− venta, + anulación) a la instantánea. */
export function applyStockDelta<C extends Pick<PosCatalog, 'products'>>(catalog: C, delta: Map<string, number>): C {
  if (!delta.size) return catalog;
  return { ...catalog, products: catalog.products.map((p) => (delta.has(p.variantId) && p.stock !== null ? { ...p, stock: p.stock + delta.get(p.variantId)! } : p)) };
}

/** Fija el disponible que informó el servidor (409 INSUFFICIENT_STOCK). */
export function setAvailable<C extends Pick<PosCatalog, 'products'>>(catalog: C, variantId: string, available: number): C {
  return { ...catalog, products: catalog.products.map((p) => (p.variantId === variantId ? { ...p, stock: available } : p)) };
}

export interface InsufficientStockDetails {
  variantId: string;
  name: string;
  requested: number;
  available: number;
}

/** Error de la venta en línea rechazada por falta de stock: el carrito se conserva. */
export class PosStockError extends Error {
  readonly details: InsufficientStockDetails | null;
  constructor(message: string, details: InsufficientStockDetails | null) {
    super(message);
    this.name = 'PosStockError';
    this.details = details;
  }
}
