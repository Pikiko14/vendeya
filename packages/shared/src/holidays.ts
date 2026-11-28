/**
 * Festivos de Colombia (Ley 51 de 1983, "Ley Emiliani").
 * Algunos festivos se trasladan al lunes siguiente.
 */
function easterSunday(year: number): Date {
  // Algoritmo anónimo gregoriano (Meeus/Jones/Butcher).
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

function addDays(d: Date, n: number) {
  return new Date(d.getTime() + n * 86_400_000);
}

function nextMonday(d: Date) {
  const wd = d.getUTCDay();
  if (wd === 1) return d;
  return addDays(d, (8 - wd) % 7);
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

export type Holiday = { date: string; name: string };

const cache = new Map<number, Holiday[]>();

export function colombianHolidays(year: number): Holiday[] {
  const hit = cache.get(year);
  if (hit) return hit;
  const fixed = (m: number, d: number) => new Date(Date.UTC(year, m - 1, d));
  const easter = easterSunday(year);
  const list: Holiday[] = [
    { date: iso(fixed(1, 1)), name: 'Año Nuevo' },
    { date: iso(nextMonday(fixed(1, 6))), name: 'Día de los Reyes Magos' },
    { date: iso(nextMonday(fixed(3, 19))), name: 'Día de San José' },
    { date: iso(addDays(easter, -3)), name: 'Jueves Santo' },
    { date: iso(addDays(easter, -2)), name: 'Viernes Santo' },
    { date: iso(fixed(5, 1)), name: 'Día del Trabajo' },
    { date: iso(nextMonday(addDays(easter, 39))), name: 'Ascensión del Señor' },
    { date: iso(nextMonday(addDays(easter, 60))), name: 'Corpus Christi' },
    { date: iso(nextMonday(addDays(easter, 68))), name: 'Sagrado Corazón' },
    { date: iso(nextMonday(fixed(6, 29))), name: 'San Pedro y San Pablo' },
    { date: iso(fixed(7, 20)), name: 'Día de la Independencia' },
    { date: iso(fixed(8, 7)), name: 'Batalla de Boyacá' },
    { date: iso(nextMonday(fixed(8, 15))), name: 'Asunción de la Virgen' },
    { date: iso(nextMonday(fixed(10, 12))), name: 'Día de la Raza' },
    { date: iso(nextMonday(fixed(11, 1))), name: 'Todos los Santos' },
    { date: iso(nextMonday(fixed(11, 11))), name: 'Independencia de Cartagena' },
    { date: iso(fixed(12, 8)), name: 'Inmaculada Concepción' },
    { date: iso(fixed(12, 25)), name: 'Navidad' },
  ].sort((x, y) => x.date.localeCompare(y.date));
  cache.set(year, list);
  return list;
}

export function isColombianHoliday(isoDate: string): Holiday | undefined {
  const year = Number(isoDate.slice(0, 4));
  return colombianHolidays(year).find((h) => h.date === isoDate);
}
