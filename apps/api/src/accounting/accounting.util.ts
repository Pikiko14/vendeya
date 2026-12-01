import { BadRequestException, ConflictException } from '@nestjs/common';
import { ACCOUNTING_MESSAGES, type Role } from '@vendeya/shared';

/** Roles con acceso de lectura y de escritura a la contabilidad. */
export const READ_ROLES: Role[] = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'READONLY'];
export const WRITE_ROLES: Role[] = ['OWNER', 'ADMIN', 'ACCOUNTANT'];
/** Reabrir un mes cerrado: solo dueño y contador. */
export const REOPEN_ROLES: Role[] = ['OWNER', 'ACCOUNTANT'];

/**
 * Falta una regla o una cuenta (o está inactiva): el documento de origen queda PENDIENTE con este
 * motivo legible, nunca se pierde y se puede reintentar desde el panel.
 */
export class AccountingPendingError extends Error {}

export function accountingConflict(message: string, code: string, details?: Record<string, unknown>): never {
  throw new ConflictException({ message, code, ...(details ? { details } : {}) });
}

export function accountingBadRequest(message: string | string[], code: string): never {
  throw new BadRequestException({ message, code });
}

export function periodClosed(): never {
  accountingConflict(ACCOUNTING_MESSAGES.PERIOD_CLOSED, 'PERIOD_CLOSED');
}

export const isPeriodClosedError = (e: unknown) =>
  e instanceof ConflictException && (e.getResponse() as { code?: string })?.code === 'PERIOD_CLOSED';

/** Día en Colombia (UTC-5) como AAAA-MM-DD. */
export const bogotaDay = (d: Date) => new Date(d.getTime() - 5 * 3600_000).toISOString().slice(0, 10);
/** Periodo AAAA-MM de una fecha (hora de Colombia). */
export const periodOf = (d: Date) => bogotaDay(d).slice(0, 7);
/** Inicio del día de Colombia en UTC. */
export const dayStart = (day: string) => new Date(`${day}T05:00:00.000Z`);
/** Fecha contable: el día de Colombia (se guarda al inicio de ese día). */
export const accountingDate = (d: Date) => dayStart(bogotaDay(d));

/** Acepta "AAAA-MM" o "AAAAMM". */
export function normalizePeriod(p: string): string {
  const m = /^(\d{4})-?(0[1-9]|1[0-2])$/.exec(String(p ?? '').trim());
  if (!m) accountingBadRequest('Mes inválido: usa el formato AAAA-MM', 'INVALID_PERIOD');
  return `${m[1]}-${m[2]}`;
}

/** Rango [inicio, fin) en UTC de un periodo AAAA-MM. */
export function periodRange(period: string) {
  const [y, m] = period.split('-').map(Number) as [number, number];
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  return { gte: dayStart(`${period}-01`), lt: dayStart(`${next}-01`) };
}

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const monthName = (period: string) => `${MONTHS[Number(period.slice(5, 7)) - 1]} de ${period.slice(0, 4)}`;

/** Rango de fechas (AAAA-MM-DD) con valores por defecto: mes actual. Máximo 2 años. */
export function dayRange(from?: string, to?: string) {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  const today = bogotaDay(new Date());
  const f = from && re.test(from) ? from : `${today.slice(0, 7)}-01`;
  const t = to && re.test(to) ? to : today;
  if (t < f) accountingBadRequest('La fecha final debe ser posterior a la inicial', 'INVALID_RANGE');
  if ((dayStart(t).getTime() - dayStart(f).getTime()) / 86_400_000 > 731) accountingBadRequest('El rango máximo es de dos años', 'INVALID_RANGE');
  return { from: f, to: t, gte: dayStart(f), lt: new Date(dayStart(t).getTime() + 86_400_000) };
}

/** Neutraliza fórmulas en celdas (CSV/Excel injection), igual que las demás exportaciones. */
export function safeCell(v: unknown) {
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(v)) return `'${v}`;
  return v;
}

/** Celda CSV: sanitizada contra fórmulas y entre comillas si hace falta. */
export function csvCell(v: unknown): string {
  const s = String(safeCell(v ?? ''));
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Reparte `total` proporcionalmente a `weights` (mayor residuo; enteros que suman exacto). */
export function distribute(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!weights.length) return [];
  if (sum <= 0) return weights.map((_, i) => (i === 0 ? total : 0));
  const raw = weights.map((w) => (total * w) / sum);
  const out = raw.map((x) => Math.floor(x));
  let rest = total - out.reduce((a, b) => a + b, 0);
  const order = raw.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0]);
  for (let k = 0; rest > 0; k = (k + 1) % order.length, rest--) {
    const idx = order[k]![1];
    out[idx] = (out[idx] ?? 0) + 1;
  }
  return out;
}
