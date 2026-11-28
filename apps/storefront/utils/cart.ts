import { z } from 'zod';
import { LIMITS } from '@vendeya/shared';

/**
 * Carrito persistido en localStorage. SOLO guarda referencias (variante, unidad de venta y
 * cantidad): los precios y totales se recalculan SIEMPRE con POST /cart/quote.
 */
export interface CartLine {
  variantId: string;
  saleUnitId: string | null;
  quantity: number;
}

const lineSchema = z.object({
  variantId: z.string().uuid(),
  saleUnitId: z.string().uuid().nullable().optional(),
  quantity: z.number().int().min(1).max(LIMITS.maxQtyPerItem),
});

const storedSchema = z.object({ v: z.literal(1), lines: z.array(z.unknown()).max(200) });

export const MAX_QTY = LIMITS.maxQtyPerItem;
export const MAX_LINES = LIMITS.maxItemsPerOrder;

export const cartStorageKey = (slug: string) => `vendeya:cart:${slug}`;

export const lineKey = (l: Pick<CartLine, 'variantId' | 'saleUnitId'>) => `${l.variantId}|${l.saleUnitId ?? ''}`;

const clampQty = (q: number) => Math.max(1, Math.min(MAX_QTY, Math.floor(Number.isFinite(q) ? q : 1)));

/** Agrega (o suma a la línea existente con la misma variante y unidad de venta). */
export function addLine(lines: CartLine[], line: CartLine): CartLine[] {
  const key = lineKey(line);
  const qty = clampQty(line.quantity);
  const idx = lines.findIndex((l) => lineKey(l) === key);
  if (idx >= 0) {
    return lines.map((l, i) => (i === idx ? { ...l, quantity: clampQty(l.quantity + qty) } : l));
  }
  if (lines.length >= MAX_LINES) return lines;
  return [...lines, { variantId: line.variantId, saleUnitId: line.saleUnitId ?? null, quantity: qty }];
}

/** Fija la cantidad; 0 o menos elimina la línea. */
export function setLineQty(lines: CartLine[], key: string, quantity: number): CartLine[] {
  if (!Number.isFinite(quantity) || quantity <= 0) return removeLine(lines, key);
  return lines.map((l) => (lineKey(l) === key ? { ...l, quantity: clampQty(quantity) } : l));
}

export function removeLine(lines: CartLine[], key: string): CartLine[] {
  return lines.filter((l) => lineKey(l) !== key);
}

/** Combina dos carritos (p. ej. otra pestaña) sumando cantidades por línea. */
export function mergeCarts(a: CartLine[], b: CartLine[]): CartLine[] {
  return b.reduce((acc, l) => addLine(acc, l), a.slice());
}

export function countItems(lines: CartLine[]): number {
  return lines.reduce((s, l) => s + l.quantity, 0);
}

/** Lee lo guardado descartando cualquier cosa inválida o manipulada. */
export function parseStoredCart(raw: string | null | undefined): CartLine[] {
  if (!raw) return [];
  try {
    const parsed = storedSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return [];
    let lines: CartLine[] = [];
    for (const item of parsed.data.lines) {
      const l = lineSchema.safeParse(item);
      if (l.success) lines = addLine(lines, { variantId: l.data.variantId, saleUnitId: l.data.saleUnitId ?? null, quantity: l.data.quantity });
    }
    return lines;
  } catch {
    return [];
  }
}

export function serializeCart(lines: CartLine[]): string {
  return JSON.stringify({ v: 1, lines: lines.map(({ variantId, saleUnitId, quantity }) => ({ variantId, saleUnitId, quantity })) });
}

/** Ítems para el API (sin saleUnitId nulo). */
export function toApiItems(lines: CartLine[]) {
  return lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity, ...(l.saleUnitId ? { saleUnitId: l.saleUnitId } : {}) }));
}
