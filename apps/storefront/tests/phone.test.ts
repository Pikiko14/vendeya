import { describe, expect, it } from 'vitest';
import { checkColombianMobile, formatMobile } from '../utils/phone';
import { waLink } from '../utils/whatsapp';
import { availabilityLabel } from '../utils/availability';
import { bogotaLocalToIso, minutesToTime } from '../utils/schedule';

describe('celular colombiano', () => {
  it.each(['3001234567', '300 123 4567', '+57 300 123 4567', '57 3001234567', '(300) 123-4567'])('acepta %s', (v) => {
    const r = checkColombianMobile(v);
    expect(r.ok).toBe(true);
    expect(r.normalized).toBe('573001234567');
  });

  it.each(['', '123', '6012345678', '2001234567', '30012345678', 'abc3001234567', '+1 415 555 0100'])('rechaza %s', (v) => {
    const r = checkColombianMobile(v);
    expect(r.ok).toBe(false);
    expect(r.error).toBeTruthy();
  });

  it('formatea para mostrar', () => {
    expect(formatMobile('573001234567')).toBe('300 123 4567');
  });
});

describe('utilidades', () => {
  it('arma enlaces wa.me con texto codificado', () => {
    expect(waLink('573001112233', 'Hola & chao')).toBe('https://wa.me/573001112233?text=Hola%20%26%20chao');
    expect(waLink('', 'x')).toBeNull();
  });

  it('nunca muestra stock exacto', () => {
    expect(availabilityLabel('LAST_UNITS')).toBe('¡Últimas unidades!');
    expect(availabilityLabel('ON_DEMAND', 3)).toBe('Bajo pedido (3 días)');
    expect(availabilityLabel('SOLD_OUT')).toBe('Agotado');
  });

  it('horas en formato colombiano y conversión desde hora de Bogotá', () => {
    expect(minutesToTime(600)).toBe('10:00 a. m.');
    expect(minutesToTime(1200)).toBe('8:00 p. m.');
    expect(minutesToTime(720)).toBe('12:00 p. m.');
    expect(bogotaLocalToIso('2026-12-01T14:30')).toBe('2026-12-01T19:30:00.000Z');
    expect(bogotaLocalToIso('mañana')).toBeNull();
  });
});
