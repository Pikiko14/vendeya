import type { TaxCode } from '@vendeya/shared';
import { pesosToCents, type InvoiceLineDraft } from './api';

/** Línea tal como la escribe la persona: precios en PESOS (con impuesto incluido). */
export interface LineForm {
  key: number;
  description: string;
  quantity: number | null;
  unitPrice: number | null;
  discount: number | null;
  taxCode: TaxCode;
  sku: string;
  /** Variante del catálogo de la que salió la línea (para sumar cantidad al escanear de nuevo). */
  variantId?: string;
}

let seq = 0;
export const blankLine = (taxCode: TaxCode = 'IVA_19'): LineForm => ({ key: ++seq, description: '', quantity: 1, unitPrice: null, discount: null, taxCode, sku: '' });

/** Pesos → centavos y limpieza de campos opcionales. */
export function toDraftLine(l: LineForm): InvoiceLineDraft {
  const out: InvoiceLineDraft = {
    description: l.description.trim(),
    quantity: Math.floor(Number(l.quantity ?? 0)),
    unitPriceGross: pesosToCents(l.unitPrice),
    taxCode: l.taxCode,
  };
  const discount = pesosToCents(l.discount);
  if (discount > 0) out.discountGross = discount;
  if (l.sku.trim()) out.sku = l.sku.trim();
  return out;
}

export type LineField = 'description' | 'quantity' | 'unitPrice' | 'discount';

/** Errores por campo de una línea (para marcar el campo exacto en la tabla). */
export function lineFieldErrors(l: LineForm): Partial<Record<LineField, string>> {
  const e: Partial<Record<LineField, string>> = {};
  if (!l.description.trim()) e.description = 'Escribe la descripción';
  if (!Number.isInteger(Number(l.quantity)) || Number(l.quantity) < 1) e.quantity = 'Cantidad entera mayor que 0';
  if (l.unitPrice === null || Number(l.unitPrice) < 0 || !Number.isFinite(Number(l.unitPrice))) e.unitPrice = 'Escribe el precio';
  if (l.discount && (Number(l.discount) < 0 || pesosToCents(l.discount) > pesosToCents(l.unitPrice) * Number(l.quantity ?? 0))) e.discount = 'Supera el valor de la línea';
  return e;
}

/** Errores legibles de las líneas (vacío = todo bien). */
export function lineErrors(lines: LineForm[]): string[] {
  const errs: string[] = [];
  if (!lines.length) errs.push('Agrega al menos una línea.');
  lines.forEach((l, i) => {
    const n = i + 1;
    if (!l.description.trim()) errs.push(`Línea ${n}: escribe la descripción.`);
    if (!Number.isInteger(Number(l.quantity)) || Number(l.quantity) < 1) errs.push(`Línea ${n}: la cantidad debe ser un entero mayor que 0.`);
    if (l.unitPrice === null || Number(l.unitPrice) < 0) errs.push(`Línea ${n}: escribe el precio unitario.`);
    if (l.discount && pesosToCents(l.discount) > pesosToCents(l.unitPrice) * Number(l.quantity ?? 0)) errs.push(`Línea ${n}: el descuento supera el valor de la línea.`);
  });
  return errs;
}
