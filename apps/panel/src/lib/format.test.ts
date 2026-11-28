import { formatCOP, formatDate, formatDateTime } from '@vendeya/shared';
import { describe, expect, it } from 'vitest';
import { toApiError } from './errors';
import { summarizeSchedule } from './schedule';
import { decodeJwtPayload, describeUserAgent, minutesToTime, timeToMinutes } from './utils';
import { passwordSchema, paymentMethodsError } from './validation';

describe('formatos colombianos (paquete compartido)', () => {
  it('moneda COP con punto de miles y sin decimales', () => {
    expect(formatCOP(1234567)).toBe('$1.234.567');
    expect(formatCOP(0)).toBe('$0');
    expect(formatCOP(-5000)).toBe('-$5.000');
    expect(formatCOP('39900')).toBe('$39.900');
  });

  it('fechas DD/MM/AAAA en hora de Bogotá', () => {
    // 03:00 UTC del 2 de enero = 22:00 del 1 de enero en Bogotá.
    expect(formatDate('2026-01-02T03:00:00Z')).toBe('01/01/2026');
    expect(formatDateTime('2026-07-20T17:30:00Z')).toBe('20/07/2026 12:30');
  });
});

describe('utilidades del panel', () => {
  it('convierte minutos y horas', () => {
    expect(minutesToTime(510)).toBe('08:30');
    expect(timeToMinutes('18:45')).toBe(1125);
  });

  it('resume horarios agrupando días consecutivos', () => {
    const items = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, opensAt: 480, closesAt: 1080 }));
    items.push({ weekday: 6, opensAt: 540, closesAt: 780 });
    expect(summarizeSchedule(items)).toBe('Lun–Vie 08:00–18:00 · Sáb 09:00–13:00');
    expect(summarizeSchedule([])).toBe('Sin horario');
  });

  it('lee el sid del JWT sin verificarlo y tolera tokens inválidos', () => {
    const payload = btoa(JSON.stringify({ sid: 'abc', sub: 'u1' })).replace(/=+$/, '');
    expect(decodeJwtPayload(`h.${payload}.s`)?.sid).toBe('abc');
    expect(decodeJwtPayload('basura')).toBeNull();
    expect(decodeJwtPayload(null)).toBeNull();
  });

  it('describe el dispositivo de una sesión', () => {
    expect(describeUserAgent('Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36')).toBe('Chrome en Windows');
    expect(describeUserAgent(null)).toBe('Dispositivo desconocido');
  });

  it('aplica la misma regla de contraseña que el backend', () => {
    expect(passwordSchema.safeParse('corta1').success).toBe(false);
    expect(passwordSchema.safeParse('solamenteletras').success).toBe(false);
    expect(passwordSchema.safeParse('VendeYa-Demo-2026').success).toBe(true);
  });

  it('exige datos de cuenta en métodos de pago activos', () => {
    expect(paymentMethodsError([{ code: 'NEQUI', enabled: true }])).toMatch(/Completa/);
    expect(paymentMethodsError([{ code: 'NEQUI', enabled: false }])).toMatch(/al menos un método/);
    expect(paymentMethodsError([{ code: 'CASH_ON_DELIVERY', enabled: true }])).toBeNull();
  });

  it('normaliza errores del API con message string o string[]', () => {
    const fake = (data: unknown, status = 400) => Object.assign(new Error('x'), { isAxiosError: true, response: { status, data } });
    const e1 = toApiError(fake({ statusCode: 403, code: 'PLAN_LIMIT_REACHED', message: 'Llegaste al límite', requestId: 'r1' }));
    expect(e1.code).toBe('PLAN_LIMIT_REACHED');
    expect(e1.messages).toEqual(['Llegaste al límite']);
    const e2 = toApiError(fake({ statusCode: 400, code: 'VALIDATION_ERROR', message: ['a', 'b'] }));
    expect(e2.messages).toEqual(['a', 'b']);
    expect(toApiError(Object.assign(new Error('net'), { isAxiosError: true })).code).toBe('NETWORK_ERROR');
  });
});
