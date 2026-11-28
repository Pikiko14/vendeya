import { bogotaParts } from '@vendeya/shared';
import type { Schedule, StoreLocation } from '~/types/api';

export const WEEKDAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

/** 600 → "10:00 a. m." (formato colombiano). */
export function minutesToTime(min: number): string {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  const h24 = Math.floor(m / 60);
  const mm = String(m % 60).padStart(2, '0');
  const suffix = h24 < 12 ? 'a. m.' : 'p. m.';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${mm} ${suffix}`;
}

export function rangesFor(schedules: Schedule[], weekday: number): Schedule[] {
  return schedules.filter((s) => s.weekday === weekday).sort((a, b) => a.opensAt - b.opensAt);
}

export function dayLabel(schedules: Schedule[], weekday: number): string {
  const r = rangesFor(schedules, weekday);
  if (!r.length) return 'Cerrado';
  return r.map((s) => `${minutesToTime(s.opensAt)} – ${minutesToTime(s.closesAt)}`).join(', ');
}

/** Semana empezando el lunes. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

export interface OpenState {
  open: boolean;
  text: string;
}

/** Estado de apertura combinado (el API ya calcula openNow por sede, incluyendo festivos y cierres). */
export function storeOpenState(locations: StoreLocation[], now: Date = new Date()): OpenState | null {
  if (!locations.length) return null;
  const { weekday, minutes } = bogotaParts(now);
  const open = locations.some((l) => l.openNow);
  const all = locations.flatMap((l) => l.schedules);
  if (open) {
    const closing = all
      .filter((s) => s.weekday === weekday && s.opensAt <= minutes && s.closesAt > minutes)
      .map((s) => s.closesAt)
      .sort((a, b) => b - a)[0];
    return { open: true, text: closing !== undefined ? `Abierto ahora · cierra a las ${minutesToTime(closing)}` : 'Abierto ahora' };
  }
  for (let i = 0; i < 7; i++) {
    const day = (weekday + i) % 7;
    const next = all
      .filter((s) => s.weekday === day && (i > 0 || s.opensAt > minutes))
      .map((s) => s.opensAt)
      .sort((a, b) => a - b)[0];
    if (next !== undefined) {
      const when = i === 0 ? 'hoy' : i === 1 ? 'mañana' : `el ${WEEKDAYS[day].toLowerCase()}`;
      return { open: false, text: `Cerrado · abre ${when} a las ${minutesToTime(next)}` };
    }
  }
  return { open: false, text: 'Cerrado por ahora' };
}

export const todayWeekday = () => bogotaParts().weekday;

/** "2026-11-28T14:30" (hora de Bogotá en un input datetime-local) → ISO UTC. */
export function bogotaLocalToIso(local: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return null;
  const d = new Date(`${local}:00-05:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Valor mínimo para datetime-local en hora de Bogotá (ahora + margen). */
export function bogotaLocalNow(offsetMinutes = 60): string {
  const d = new Date(Date.now() + offsetMinutes * 60_000 - 5 * 3600_000);
  return d.toISOString().slice(0, 16);
}
