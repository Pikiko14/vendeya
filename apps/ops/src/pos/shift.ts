import { POS_PAYMENT_KEYS, type PosPaymentMethod, type TaxCode } from '@vendeya/shared';
import { matches, normalize } from '@/lib/text';
import { emptyByMethod } from './logic';
import type { PosSaleRecord } from './types';

/**
 * "Ventas del turno": une las ventas que devuelve el servidor (GET /pos/sessions/:clientId/sales)
 * con las que siguen en la cola del equipo (sin sincronizar), sin duplicar (llave = clientId).
 * Lógica pura para poder probarla.
 */

export interface ShiftDoc {
  id?: string;
  fullNumber: string | null;
  status: string;
  type?: string;
  contingency?: boolean;
}

export interface ServerShiftItem {
  id: string;
  clientId: string;
  provisionalNumber: string;
  orderNumber: number | null;
  createdAt: string;
  customerName: string | null;
  total: number;
  change: number;
  methods: PosPaymentMethod[];
  byMethod: Partial<Record<PosPaymentMethod, number>>;
  status: 'COMPLETED' | 'VOIDED';
  offline: boolean;
  voidedAt: string | null;
  voidReason: string | null;
  document: ShiftDoc | null;
  creditNote: ShiftDoc | null;
  itemsCount: number;
}

export interface ServerShiftResponse {
  session: { id: string; clientId: string; status: string; registerId: string; openedAt: string };
  items: ServerShiftItem[];
  totals: { count: number; voided: number; net: number; netByMethod: Record<PosPaymentMethod, number> };
}

export type ShiftStatus = 'COMPLETED' | 'VOIDED' | 'PENDING';

export interface ShiftItem {
  clientId: string;
  /** Id del servidor (solo si ya sincronizó). */
  saleId: string | null;
  provisionalNumber: string;
  orderNumber: number | string | null;
  createdAt: string;
  customerName: string | null;
  total: number;
  change: number;
  methods: PosPaymentMethod[];
  byMethod: Record<PosPaymentMethod, number>;
  status: ShiftStatus;
  /** Documento pedido en la venta (para las pendientes, que aún no tienen documento). */
  documentKind: 'NONE' | 'POS' | 'INVOICE' | null;
  document: ShiftDoc | null;
  creditNote: ShiftDoc | null;
  voidReason: string | null;
  itemsCount: number;
  offline: boolean;
  /** Error de sincronización de una venta local fallida. */
  syncError: string | null;
}

function fullByMethod(b: Partial<Record<PosPaymentMethod, number>>): Record<PosPaymentMethod, number> {
  const out = emptyByMethod();
  for (const k of POS_PAYMENT_KEYS) out[k] = b[k] ?? 0;
  return out;
}

export function fromServer(s: ServerShiftItem, local?: PosSaleRecord): ShiftItem {
  const byMethod = fullByMethod(s.byMethod);
  return {
    clientId: s.clientId,
    saleId: s.id,
    provisionalNumber: s.provisionalNumber,
    orderNumber: s.orderNumber,
    createdAt: s.createdAt,
    customerName: s.customerName,
    total: s.total,
    change: s.change,
    methods: s.methods?.length ? s.methods : POS_PAYMENT_KEYS.filter((k) => byMethod[k] > 0),
    byMethod,
    status: s.status,
    documentKind: local?.document ?? (s.document ? (s.document.type === 'INVOICE' ? 'INVOICE' : 'POS') : 'NONE'),
    document: s.document,
    creditNote: s.creditNote,
    voidReason: s.voidReason,
    itemsCount: s.itemsCount,
    offline: s.offline,
    syncError: null,
  };
}

export function fromLocal(l: PosSaleRecord): ShiftItem {
  const byMethod = fullByMethod(l.byMethod);
  const synced = l.status === 'synced' || l.status === 'voided';
  return {
    clientId: l.clientId,
    saleId: l.result?.saleId ?? null,
    provisionalNumber: l.provisionalNumber,
    orderNumber: l.result?.orderNumber ?? null,
    createdAt: l.createdAt,
    customerName: l.customer?.name ?? null,
    total: l.totals.total,
    change: l.change,
    methods: POS_PAYMENT_KEYS.filter((k) => byMethod[k] > 0),
    byMethod,
    status: l.status === 'voided' ? 'VOIDED' : synced ? 'COMPLETED' : 'PENDING',
    documentKind: l.document,
    document: l.result?.document ? { id: l.result.document.id, fullNumber: l.result.document.fullNumber, status: l.result.document.status, type: l.result.document.type } : null,
    creditNote: null,
    voidReason: null,
    itemsCount: l.lines.reduce((s, x) => s + x.quantity, 0),
    offline: l.payload.offline,
    syncError: l.status === 'failed' ? (l.error ?? 'Error al sincronizar') : null,
  };
}

/**
 * Une servidor + equipo. El servidor manda para lo que ya tiene; lo local que aún no llegó (en cola
 * o con error) aparece como "pendiente". Sin datos del servidor (sin conexión) se usa lo local.
 * Orden: más reciente primero.
 */
export function mergeShiftSales(server: ServerShiftItem[] | null, local: PosSaleRecord[]): ShiftItem[] {
  const byId = new Map<string, ShiftItem>();
  const localById = new Map(local.map((l) => [l.clientId, l]));
  for (const l of local) byId.set(l.clientId, fromLocal(l));
  for (const s of server ?? []) byId.set(s.clientId, fromServer(s, localById.get(s.clientId)));
  return [...byId.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Búsqueda por número (provisional, de pedido o del documento) o cliente, y filtro por medio de pago. */
export function filterShiftSales(items: ShiftItem[], q: string, method: PosPaymentMethod | null): ShiftItem[] {
  const query = q.trim();
  return items.filter((it) => {
    if (method && !(it.byMethod[method] > 0)) return false;
    if (!query) return true;
    const hay = [it.provisionalNumber, it.orderNumber !== null ? String(it.orderNumber) : '', it.orderNumber !== null ? `#${it.orderNumber}` : '', it.document?.fullNumber ?? '', it.customerName ?? 'Consumidor final'].join(' ');
    return matches(normalize(hay), query);
  });
}

/**
 * Totales netos del turno: excluyen anuladas e incluyen las pendientes de sincronizar (ese dinero ya
 * está en la caja). Con la misma regla que `expectedCash`: efectivo esperado = base + neto en
 * efectivo + ingresos − egresos − retiros.
 */
export function shiftTotals(items: ShiftItem[]) {
  const netByMethod = emptyByMethod();
  let net = 0;
  let count = 0;
  let voided = 0;
  let pending = 0;
  for (const it of items) {
    if (it.status === 'VOIDED') {
      voided++;
      continue;
    }
    if (it.status === 'PENDING') pending++;
    count++;
    net += it.total;
    for (const k of POS_PAYMENT_KEYS) netByMethod[k] += it.byMethod[k];
  }
  return { count, voided, pending, net, netByMethod };
}

export type DianState = { label: string; tone: 'success' | 'warning' | 'danger' | 'muted' };

/** Estado DIAN legible: aceptado / en contingencia / rechazado / pendiente / sin documento. */
export function dianState(it: Pick<ShiftItem, 'document' | 'documentKind' | 'status' | 'offline'>): DianState {
  const d = it.document;
  if (!d) {
    if (!it.documentKind || it.documentKind === 'NONE') return { label: 'Sin documento', tone: 'muted' };
    return it.status === 'PENDING' || it.offline ? { label: 'En contingencia', tone: 'warning' } : { label: 'Pendiente', tone: 'warning' };
  }
  if (d.status === 'ACCEPTED') return { label: 'Aceptado', tone: 'success' };
  if (d.status === 'VOIDED') return { label: 'Anulado (nota crédito)', tone: 'muted' };
  if (d.status === 'REJECTED') return { label: 'Rechazado', tone: 'danger' };
  if (d.contingency) return { label: 'En contingencia', tone: 'warning' };
  return { label: 'Pendiente', tone: 'warning' };
}

export const SHIFT_STATUS_LABEL: Record<ShiftStatus, string> = { COMPLETED: 'Pagada', VOIDED: 'Anulada', PENDING: 'Pendiente de sincronizar' };

// ───────── Tirilla desde el servidor (ventas sincronizadas) ─────────

export interface ServerReceiptData {
  saleId: string;
  clientId: string;
  provisionalNumber: string;
  orderNumber: number | null;
  createdAt: string;
  offline: boolean;
  status: string;
  register?: { name: string };
  cashier?: string;
  customer: { name: string } | null;
  lines: Array<{ name: string; variantTitle: string | null; saleUnitName: string | null; quantity: number; unitPrice: number; discount: number; total: number; taxCode: TaxCode }>;
  subtotal: number;
  lineDiscounts: number;
  globalDiscount: number;
  total: number;
  taxes: Array<{ label: string; base: number; tax: number }>;
  payments: Array<{ method: PosPaymentMethod; amount: number; received: number | null; reference: string | null }>;
  change: number;
  document: { type: string; status: string; fullNumber: string | null; cufe: string | null; qrData: string | null } | null;
}

/** Convierte la tirilla del servidor al registro que dibuja `PosReceipt` (misma tirilla offline/online). */
export function receiptToRecord(r: ServerReceiptData, fallback?: PosSaleRecord | null): PosSaleRecord {
  const byMethod = emptyByMethod();
  for (const p of r.payments) byMethod[p.method] += p.amount;
  const docKind: PosSaleRecord['document'] = r.document ? (r.document.type === 'INVOICE' ? 'INVOICE' : 'POS') : (fallback?.document ?? 'NONE');
  return {
    clientId: r.clientId,
    sessionClientId: fallback?.sessionClientId ?? '',
    provisionalNumber: r.provisionalNumber,
    createdAt: r.createdAt,
    payload: fallback?.payload ?? ({ offline: r.offline } as PosSaleRecord['payload']),
    lines: r.lines.map((l) => ({ name: l.name, detail: [l.variantTitle, l.saleUnitName].filter(Boolean).join(' · ') || null, quantity: l.quantity, unitPrice: l.unitPrice, discount: l.discount, total: l.total, taxCode: l.taxCode })),
    totals: { lineGross: [], globalDiscountByLine: [], lineTotals: r.lines.map((l) => l.total), subtotal: r.subtotal, lineDiscounts: r.lineDiscounts, globalDiscount: r.globalDiscount, total: r.total },
    taxes: r.taxes,
    payments: r.payments.map((p) => ({ method: p.method, amount: p.amount, ...(p.received !== null ? { received: p.received } : {}), ...(p.reference ? { reference: p.reference } : {}) })),
    byMethod,
    change: r.change,
    customer: r.customer ? { id: '', name: r.customer.name, document: null } : null,
    document: docKind,
    cashierName: r.cashier ?? fallback?.cashierName ?? '',
    registerName: r.register?.name ?? fallback?.registerName ?? '',
    status: r.status === 'VOIDED' ? 'voided' : 'synced',
    result: {
      saleId: r.saleId,
      orderId: '',
      orderNumber: r.orderNumber ?? '',
      total: r.total,
      change: r.change,
      document: r.document ? { id: '', type: r.document.type, status: r.document.status, fullNumber: r.document.fullNumber, cufe: r.document.cufe, qrData: r.document.qrData } : null,
      receipt: r,
    },
  };
}
