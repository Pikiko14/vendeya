import { countCash, expectedCash, formatCOP, POS_PAYMENT_METHODS, type DenominationCount, type PlanFeature, type PosPaymentMethod, type Role } from '@vendeya/shared';
import { http } from '@/lib/api';

/**
 * Punto de venta (POS) — lado del panel (planes Pro y Distribuidor).
 * Contrato: prefijo `/api/pos`. Todo el dinero viaja en PESOS enteros.
 * La venta de mostrador ocurre en la app de operación (`/ops/pos`), que funciona sin conexión.
 */

// ───────────────────────── Roles y acceso ─────────────────────────

/** Administran cajas, PIN de supervisor y configuración. */
export const POS_MANAGERS: Role[] = ['OWNER', 'ADMIN'];
/** Consultan turnos, arqueos y reportes. */
export const POS_VIEWERS: Role[] = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'READONLY'];
/** Venden en el POS (abren la app de caja). */
export const POS_SELLERS: Role[] = ['OWNER', 'ADMIN', 'SELLER', 'CASHIER'];
/** Ven el módulo en el panel (al menos la portada). */
export const POS_ROLES: Role[] = [...new Set([...POS_VIEWERS, ...POS_SELLERS])];

/** hidden: no aparece · locked: fuera del plan · manage: administra · view: solo consulta · sell: solo abre el POS. */
export type PosAccess = 'hidden' | 'locked' | 'manage' | 'view' | 'sell';

export function posAccess(role: Role | null | undefined, features: readonly PlanFeature[] | null | undefined): PosAccess {
  if (!role || !POS_ROLES.includes(role)) return 'hidden';
  if (!features?.includes('pos')) return 'locked';
  if (POS_MANAGERS.includes(role)) return 'manage';
  if (POS_VIEWERS.includes(role)) return 'view';
  return 'sell';
}

/** Dirección de la app de caja (misma origen, publicada bajo /ops/). */
export const POS_APP_URL: string = `${String(import.meta.env.VITE_OPS_URL ?? '/ops').replace(/\/$/, '')}/pos`;

export function openPosApp() {
  window.open(POS_APP_URL, '_blank', 'noopener');
}

// ───────────────────────── Tipos del contrato ─────────────────────────

export interface CashRegister {
  id: string;
  name: string;
  locationId: string;
  locationName?: string;
  active: boolean;
  busy?: boolean;
  openSession?: { id: string; clientId?: string; cashierName: string; openedAt: string; deviceId?: string; mine?: boolean } | null;
}

export type MethodAmounts = Partial<Record<PosPaymentMethod | string, number>>;

export interface PosSession {
  id: string;
  registerId?: string;
  registerName: string;
  locationName?: string;
  cashierId?: string;
  cashierName: string;
  openedAt: string;
  closedAt: string | null;
  status: 'OPEN' | 'CLOSED' | string;
  openingFloat: number;
  expectedByMethod: MethodAmounts | null;
  countedByMethod: MethodAmounts | null;
  differenceByMethod: MethodAmounts | null;
  cashDifference: number | null;
  salesCount: number;
  total: number;
  /** Opcionales: si el backend los envía se muestra el detalle del efectivo. */
  cashSales?: number;
  cashRefunds?: number;
  ins?: number;
  outs?: number;
  withdrawals?: number;
  countedDenominations?: Partial<DenominationCount> | null;
  closedWithPending?: boolean;
  notes?: string | null;
  voidedCount?: number;
}

export interface PosGroupRow {
  id?: string | null;
  name?: string | null;
  sales?: number;
  salesCount?: number;
  total: number;
  cashDifference?: number;
}

export interface PosReport {
  byRegister: (PosGroupRow & { registerId?: string; registerName?: string })[];
  byCashier: (PosGroupRow & { cashierId?: string; cashierName?: string })[];
  byMethod: { method: PosPaymentMethod | string; total: number; count?: number }[] | MethodAmounts;
  byHour: { hour: number; total: number; salesCount?: number; count?: number }[];
  sessions: PosSession[];
  totals: { total: number; salesCount: number; avgTicket?: number; cashDifference?: number; shortages?: number; overages?: number; voided?: number; voidedTotal?: number; discounts?: number };
}

export interface ReportFilters {
  from: string;
  to: string;
  registerId?: string;
  cashierId?: string;
}

export interface PosSettings {
  discountSupervisorPct: number;
  defaultDocument: 'POS' | 'NONE';
  receiptFooter: string;
  /** Permitir vender sin stock (sobreventa marcada). Por defecto apagado. */
  allowOversell?: boolean;
  /** Diferencia de efectivo (pesos) desde la cual cerrar caja exige PIN de supervisor y motivo. 0 = siempre. */
  cashDiffSupervisorThreshold?: number;
  einvoicingReady?: boolean;
  einvoicingIssues?: string[];
}

const clean = (f: ReportFilters) => Object.fromEntries(Object.entries(f).filter(([, v]) => v !== '' && v !== undefined && v !== null));

export const posApi = {
  registers: () => http.get<CashRegister[]>('/pos/registers'),
  createRegister: (b: { name: string; locationId: string }) => http.post<CashRegister>('/pos/registers', b),
  updateRegister: (id: string, b: { name?: string; active?: boolean }) => http.patch<CashRegister>(`/pos/registers/${id}`, b),
  report: (f: ReportFilters) => http.get<PosReport>('/pos/reports', { params: clean(f) }),
  zReport: (sessionId: string) => http.get<{ url: string }>(`/pos/sessions/${sessionId}/z-report`),
  setPin: (pin: string) => http.post<{ ok: boolean }>('/pos/supervisor/pin', { pin }),
  settings: () => http.get<PosSettings>('/pos/settings', { silent: true }),
  updateSettings: (b: Partial<Pick<PosSettings, 'discountSupervisorPct' | 'defaultDocument' | 'receiptFooter' | 'allowOversell' | 'cashDiffSupervisorThreshold'>>) => http.patch<PosSettings>('/pos/settings', b),
};

// ───────────────────────── Formularios ─────────────────────────

/** Mismas reglas que el API: 4–6 dígitos y nada trivial (1111, 1234, 4321…). */
export function pinError(pin: string): string | null {
  if (!/^\d{4,6}$/.test(pin)) return 'El PIN debe tener entre 4 y 6 dígitos';
  if (/^(\d)\1+$/.test(pin) || '0123456789'.includes(pin) || '9876543210'.includes(pin)) return 'El PIN es demasiado fácil de adivinar';
  return null;
}

export function pinFormErrors(f: { pin: string; confirm: string }): Record<string, string> {
  const e: Record<string, string> = {};
  const err = pinError(f.pin);
  if (err) e.pin = err;
  if (!f.confirm) e.confirm = 'Confirma el PIN';
  else if (f.confirm !== f.pin) e.confirm = 'Los PIN no coinciden';
  return e;
}

export function registerFormErrors(f: { name: string; locationId: string }, existing: Pick<CashRegister, 'id' | 'name' | 'locationId'>[] = [], editingId?: string): Record<string, string> {
  const e: Record<string, string> = {};
  const name = f.name.trim();
  if (name.length < 2) e.name = 'Escribe un nombre de al menos 2 caracteres';
  else if (name.length > 60) e.name = 'Máximo 60 caracteres';
  else if (/[<>]/.test(name)) e.name = 'El nombre no puede tener < ni >';
  else if (existing.some((r) => r.id !== editingId && r.locationId === f.locationId && r.name.trim().toLowerCase() === name.toLowerCase())) e.name = 'Ya existe una caja con ese nombre en esta sede';
  if (!f.locationId) e.locationId = 'Elige la sede de la caja';
  return e;
}

// ───────────────────────── Arqueo ─────────────────────────

export const methodLabel = (m: string) => POS_PAYMENT_METHODS[m as PosPaymentMethod] ?? m;

export type DiffKind = 'shortage' | 'overage' | 'even';
/** Diferencia = contado − esperado: negativa es faltante, positiva es sobrante. */
export const diffKind = (d: number | null | undefined): DiffKind => (!d ? 'even' : d < 0 ? 'shortage' : 'overage');
export const DIFF_LABELS: Record<DiffKind, string> = { shortage: 'Faltante', overage: 'Sobrante', even: 'Cuadra' };
export const diffTone = (d: number | null | undefined) => ({ shortage: 'text-danger', overage: 'text-warning', even: 'text-success' })[diffKind(d)];
/** "Faltante $5.000" / "Sobrante $2.000" / "Cuadra". */
export function diffText(d: number | null | undefined): string {
  const k = diffKind(d);
  return k === 'even' ? 'Cuadra' : `${DIFF_LABELS[k]} ${formatCOP(Math.abs(d!))}`;
}

export interface MethodRow {
  method: string;
  label: string;
  expected: number;
  counted: number | null;
  difference: number | null;
}

/** Filas esperado / contado / diferencia por medio de pago (efectivo primero). */
export function methodRows(s: Pick<PosSession, 'expectedByMethod' | 'countedByMethod' | 'differenceByMethod'>): MethodRow[] {
  const keys = new Set([...Object.keys(s.expectedByMethod ?? {}), ...Object.keys(s.countedByMethod ?? {}), ...Object.keys(s.differenceByMethod ?? {})]);
  const order = Object.keys(POS_PAYMENT_METHODS);
  return [...keys]
    .sort((a, b) => (order.indexOf(a) === -1 ? 99 : order.indexOf(a)) - (order.indexOf(b) === -1 ? 99 : order.indexOf(b)))
    .map((m) => {
      const expected = s.expectedByMethod?.[m] ?? 0;
      const counted = s.countedByMethod?.[m] ?? null;
      const difference = s.differenceByMethod?.[m] ?? (counted === null ? null : counted - expected);
      return { method: m, label: methodLabel(m), expected, counted, difference };
    })
    .filter((r) => r.expected || r.counted || r.difference);
}

/**
 * Detalle del efectivo del turno con las fórmulas compartidas: esperado = base + ventas − devoluciones
 * + ingresos − egresos − retiros; contado = suma de denominaciones.
 */
export function cashBreakdown(s: PosSession) {
  const expected =
    s.cashSales !== undefined
      ? expectedCash({ openingFloat: s.openingFloat, cashSales: s.cashSales, cashRefunds: s.cashRefunds, ins: s.ins, outs: s.outs, withdrawals: s.withdrawals })
      : (s.expectedByMethod?.CASH ?? null);
  const counted = s.countedDenominations ? countCash(s.countedDenominations) : (s.countedByMethod?.CASH ?? null);
  const difference = s.cashDifference ?? (expected !== null && counted !== null ? counted - expected : null);
  return { expected, counted, difference };
}

// ───────────────────────── Reportes ─────────────────────────

export function methodTotals(byMethod: PosReport['byMethod'] | null | undefined): { method: string; label: string; total: number; count?: number }[] {
  if (!byMethod) return [];
  const rows = Array.isArray(byMethod) ? byMethod : Object.entries(byMethod).map(([method, total]) => ({ method, total: total ?? 0 }));
  return rows.map((r) => ({ ...r, label: methodLabel(r.method) })).sort((a, b) => b.total - a.total);
}

/** Barras de las 24 horas (o el rango con ventas) con etiqueta "08h". */
export function hourSeries(byHour: PosReport['byHour'] | null | undefined) {
  const map = new Map((byHour ?? []).map((h) => [h.hour, h.total]));
  const hours = [...map.keys()].filter((h) => (map.get(h) ?? 0) > 0);
  if (!hours.length) return [];
  const from = Math.min(...hours, 8);
  const to = Math.max(...hours, 18);
  return Array.from({ length: to - from + 1 }, (_, i) => ({ label: `${String(from + i).padStart(2, '0')}h`, value: map.get(from + i) ?? 0 }));
}

export function reportKpis(r: PosReport) {
  const salesCount = r.totals.salesCount ?? 0;
  const avg = r.totals.avgTicket ?? (salesCount ? Math.round(r.totals.total / salesCount) : 0);
  const diff = r.totals.cashDifference ?? r.sessions.reduce((s, x) => s + (x.cashDifference ?? 0), 0);
  return { total: r.totals.total, salesCount, avgTicket: avg, cashDifference: diff };
}

/** "08:15" en hora de Colombia. */
export function hhmm(iso: string | null | undefined): string {
  if (!iso) return '';
  return new Intl.DateTimeFormat('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }).format(new Date(iso));
}

/** Sedes sin ninguna caja activa (requisito para vender en esa sede). */
export function locationsWithoutRegister(locations: { id: string; name: string }[], registers: Pick<CashRegister, 'locationId' | 'active'>[]) {
  return locations.filter((l) => !registers.some((r) => r.locationId === l.id && r.active));
}

export function registerStatus(r: CashRegister): string {
  if (!r.active) return 'Inactiva';
  if (r.openSession) return `Abierta por ${r.openSession.cashierName || 'un cajero'} desde las ${hhmm(r.openSession.openedAt)}`;
  if (r.busy) return 'Abierta';
  return 'Cerrada';
}
