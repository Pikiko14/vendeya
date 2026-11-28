import { bogotaParts, isColombianHoliday } from '@vendeya/shared';

type Sched = { weekday: number; opensAt: number; closesAt: number };
type Closure = { startsAt: Date; endsAt: Date };

/** ¿Está abierta la sede en el instante `at`? (horario semanal, festivos de Colombia y cierres). */
export function isOpenAt(
  location: { openOnHolidays: boolean; active: boolean },
  schedules: Sched[],
  closures: Closure[],
  at: Date = new Date(),
): { open: boolean; reason?: string } {
  if (!location.active) return { open: false, reason: 'Sede inactiva' };
  if (closures.some((c) => c.startsAt <= at && c.endsAt >= at)) return { open: false, reason: 'Cierre temporal' };
  const p = bogotaParts(at);
  const holiday = isColombianHoliday(p.isoDate);
  if (holiday && !location.openOnHolidays) return { open: false, reason: `Festivo: ${holiday.name}` };
  const open = schedules.some((s) => s.weekday === p.weekday && p.minutes >= s.opensAt && p.minutes < s.closesAt);
  return open ? { open: true } : { open: false, reason: 'Fuera de horario' };
}

/** Distancia Haversine en km (zonas por radio y sede más cercana). */
export function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number) {
  const R = 6371;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLng = ((bLng - aLng) * Math.PI) / 180;
  const x =
    Math.sin(dLat / 2) ** 2 + Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

export const normalizeText = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
