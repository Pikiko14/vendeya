import { describe, expect, it } from 'vitest';
import { bogotaWeekday, routeOfDay } from './route';

const customers = [
  { name: 'Tienda La Esquina', visitDays: [1, 4] }, // lunes y jueves
  { name: 'Granero El Paisa', visitDays: [0] }, // domingo
  { name: 'Autoservicio Sur', visitDays: [] as number[] },
  { name: 'Abarrotes Don Pedro', visitDays: [1] },
];

describe('ruta del día (America/Bogota)', () => {
  it('usa el día de Bogotá aunque en UTC ya sea el día siguiente', () => {
    // Lunes 30/11/2026 23:30 en Bogotá = martes 01/12/2026 04:30 UTC.
    const at = new Date('2026-12-01T04:30:00Z');
    expect(at.getUTCDay()).toBe(2);
    expect(bogotaWeekday(at)).toBe(1);
    expect(routeOfDay(customers, at).map((c) => c.name)).toEqual(['Abarrotes Don Pedro', 'Tienda La Esquina']);
  });

  it('a las 00:30 de Bogotá ya es el nuevo día', () => {
    // Domingo 29/11/2026 00:30 Bogotá = 05:30 UTC (en UTC-0 ya era domingo; a las 04:59 UTC aún sábado en Bogotá).
    expect(bogotaWeekday(new Date('2026-11-29T04:59:00Z'))).toBe(6);
    const at = new Date('2026-11-29T05:30:00Z');
    expect(bogotaWeekday(at)).toBe(0);
    expect(routeOfDay(customers, at).map((c) => c.name)).toEqual(['Granero El Paisa']);
  });

  it('ignora clientes sin días de visita', () => {
    const at = new Date('2026-12-02T15:00:00Z'); // miércoles
    expect(routeOfDay(customers, at)).toEqual([]);
  });
});
