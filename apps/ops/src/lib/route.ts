import { bogotaParts } from '@vendeya/shared';

export const WEEKDAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'] as const;
export const WEEKDAYS_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'] as const;

/** Día de la semana en America/Bogota (0 = domingo), sin depender de la zona horaria del equipo. */
export function bogotaWeekday(at: Date = new Date()): number {
  return bogotaParts(at).weekday;
}

/** Clientes cuya ruta incluye el día de hoy en Bogotá, ordenados por nombre. */
export function routeOfDay<T extends { visitDays: number[]; name: string }>(customers: T[], at: Date = new Date()): T[] {
  const day = bogotaWeekday(at);
  return customers
    .filter((c) => Array.isArray(c.visitDays) && c.visitDays.includes(day))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
}
