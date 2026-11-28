import type { ScheduleItem } from './types';
import { minutesToTime } from './utils';

const SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const ORDER = [1, 2, 3, 4, 5, 6, 0];

const fmt = (m: number) => (m >= 1440 ? '24:00' : minutesToTime(m));

/** Resume un horario semanal: "Lun–Vie 08:00–18:00 · Sáb 09:00–13:00". */
export function summarizeSchedule(items: Pick<ScheduleItem, 'weekday' | 'opensAt' | 'closesAt'>[]): string {
  if (!items.length) return 'Sin horario';
  const byDay = new Map<number, string>();
  for (const wd of ORDER) {
    const ranges = items
      .filter((i) => i.weekday === wd)
      .sort((a, b) => a.opensAt - b.opensAt)
      .map((r) => `${fmt(r.opensAt)}–${fmt(r.closesAt)}`)
      .join(', ');
    if (ranges) byDay.set(wd, ranges);
  }
  const groups: { from: number; to: number; ranges: string }[] = [];
  for (const wd of ORDER) {
    const r = byDay.get(wd);
    if (!r) continue;
    const last = groups[groups.length - 1];
    const prevIdx = last ? ORDER.indexOf(last.to) : -2;
    if (last && last.ranges === r && ORDER.indexOf(wd) === prevIdx + 1) last.to = wd;
    else groups.push({ from: wd, to: wd, ranges: r });
  }
  return groups.map((g) => `${SHORT[g.from]}${g.from !== g.to ? `–${SHORT[g.to]}` : ''} ${g.ranges}`).join(' · ');
}
