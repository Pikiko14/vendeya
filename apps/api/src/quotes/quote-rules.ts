import { formatCOP, formatDate } from '@vendeya/shared';

/** Estados de una cotización (en el panel: Borrador, Enviada, Aceptada, Rechazada, Vencida, Convertida, Anulada). */
export const QUOTE_STATUSES = ['DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'CONVERTED', 'VOIDED'] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

export const QUOTE_STATUS_LABELS: Record<QuoteStatus, string> = {
  DRAFT: 'Borrador',
  SENT: 'Enviada',
  ACCEPTED: 'Aceptada',
  REJECTED: 'Rechazada',
  EXPIRED: 'Vencida',
  CONVERTED: 'Convertida en pedido',
  VOIDED: 'Anulada',
};

/** Vigencia por defecto: 15 días. */
export const QUOTE_DEFAULT_VALID_DAYS = 15;
export const QUOTE_MAX_VALID_DAYS = 365;

/** Colombia no tiene horario de verano: UTC−5 todo el año. */
const BOGOTA_OFFSET_MS = -5 * 3600_000;

/** Fecha (AAAA-MM-DD) en Bogotá de un instante. */
export function bogotaDay(d: Date): string {
  return new Date(d.getTime() + BOGOTA_OFFSET_MS).toISOString().slice(0, 10);
}

/** Último instante (23:59:59.999 hora de Colombia) de un día AAAA-MM-DD. */
export function endOfBogotaDay(day: string): Date {
  return new Date(`${day}T23:59:59.999-05:00`);
}

/** Vence al final del día, `days` días después de hoy (hora de Colombia). */
export function defaultValidUntil(now = new Date(), days = QUOTE_DEFAULT_VALID_DAYS): Date {
  const base = new Date(`${bogotaDay(now)}T12:00:00-05:00`);
  base.setUTCDate(base.getUTCDate() + days);
  return endOfBogotaDay(bogotaDay(base));
}

/**
 * Fecha de vencimiento elegida por el comercio (AAAA-MM-DD). Debe ser hoy o después y como máximo un año.
 * Devuelve un mensaje de error humano si no sirve.
 */
export function parseValidUntil(day: string | undefined, now = new Date()): Date | string {
  if (!day) return defaultValidUntil(now);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(new Date(`${day}T00:00:00-05:00`).getTime())) return 'La fecha de vencimiento no es válida';
  const end = endOfBogotaDay(day);
  if (end.getTime() < now.getTime()) return 'La fecha de vencimiento ya pasó: elige hoy o un día después';
  if (end.getTime() > defaultValidUntil(now, QUOTE_MAX_VALID_DAYS).getTime()) return 'La vigencia máxima es de un año';
  return end;
}

/** Solo las cotizaciones abiertas (borrador o enviada) se vencen solas. Una aceptada ya tiene la palabra del cliente. */
export const EXPIRABLE: QuoteStatus[] = ['DRAFT', 'SENT'];

export function isExpired(q: { status: string; validUntil: Date }, now = new Date()): boolean {
  return EXPIRABLE.includes(q.status as QuoteStatus) && q.validUntil.getTime() < now.getTime();
}

/** Estado que se muestra: si ya pasó la fecha, "Vencida" aunque el job aún no la haya marcado. */
export function effectiveStatus(q: { status: string; validUntil: Date }, now = new Date()): QuoteStatus {
  return isExpired(q, now) ? 'EXPIRED' : (q.status as QuoteStatus);
}

/** Cambios de estado permitidos (manuales). CONVERTED solo lo pone "Convertir en pedido". */
const TRANSITIONS: Record<QuoteStatus, QuoteStatus[]> = {
  DRAFT: ['SENT', 'ACCEPTED', 'REJECTED', 'VOIDED', 'CONVERTED'],
  SENT: ['ACCEPTED', 'REJECTED', 'VOIDED', 'CONVERTED'],
  ACCEPTED: ['REJECTED', 'VOIDED', 'CONVERTED'],
  REJECTED: ['ACCEPTED', 'VOIDED'],
  EXPIRED: ['VOIDED'],
  CONVERTED: [],
  VOIDED: [],
};

export function canTransition(from: QuoteStatus, to: QuoteStatus): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

/** Mensaje humano cuando no se puede cambiar de estado. */
export function transitionError(from: QuoteStatus, to: QuoteStatus): string {
  if (from === 'CONVERTED') return 'Esta cotización ya se convirtió en pedido: los cambios se hacen en el pedido.';
  if (from === 'VOIDED') return 'Esta cotización está anulada. Duplícala si necesitas usarla de nuevo.';
  if (from === 'EXPIRED') return 'Esta cotización venció. Duplícala para actualizar precios y vigencia.';
  if (to === 'CONVERTED') return 'Solo puedes convertir en pedido una cotización en borrador, enviada o aceptada.';
  return `No se puede pasar de "${QUOTE_STATUS_LABELS[from]}" a "${QUOTE_STATUS_LABELS[to]}".`;
}

/** Se puede enviar (correo o WhatsApp) mientras siga vigente y no esté anulada. */
export function canSend(status: QuoteStatus): boolean {
  return !['EXPIRED', 'VOIDED'].includes(status);
}

/** Totales de una cotización a partir de las líneas que calculó el servidor (enteros COP, IVA incluido en el precio). */
export function quoteTotals(lines: Array<{ total: number }>, taxTotal: number, deliveryCost: number) {
  const subtotal = lines.reduce((s, l) => s + l.total, 0);
  return { subtotal, taxTotal, deliveryCost, total: subtotal + deliveryCost };
}

export type PriceChange = { productName: string; variantTitle: string; saleUnitName: string; before: number; after: number };

/** Líneas cuyo precio unitario cambió entre la cotización y hoy (para avisar antes de crear el pedido). */
export function priceChanges(
  quoted: Array<{ variantId: string; saleUnitId: string | null; unitPrice: number; productName: string; variantTitle: string; saleUnitName: string }>,
  fresh: Array<{ variantId: string; saleUnitId: string | null; unitPrice: number }>,
): PriceChange[] {
  const now = new Map(fresh.map((l) => [`${l.variantId}:${l.saleUnitId ?? ''}`, l.unitPrice]));
  const out: PriceChange[] = [];
  for (const q of quoted) {
    const after = now.get(`${q.variantId}:${q.saleUnitId ?? ''}`);
    if (after !== undefined && after !== q.unitPrice) out.push({ productName: q.productName, variantTitle: q.variantTitle, saleUnitName: q.saleUnitName, before: q.unitPrice, after });
  }
  return out;
}

/** Texto para compartir la cotización (WhatsApp sin conversación, copiar y pegar). */
export function shareText(p: { merchantName: string; number: number; customerName: string; total: number; validUntil: Date; link: string }): string {
  const first = p.customerName.trim().split(/\s+/)[0] || 'cliente';
  return `Hola ${first}, te comparto la cotización No. ${p.number} de ${p.merchantName} por ${formatCOP(p.total)}, válida hasta el ${formatDate(p.validUntil)}. Puedes verla aquí: ${p.link}`;
}

/** Nombre del archivo PDF. */
export function quoteFilename(number: number): string {
  return `cotizacion-${number}.pdf`;
}
