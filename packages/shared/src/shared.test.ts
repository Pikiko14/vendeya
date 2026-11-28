import { describe, expect, it } from 'vitest';
import {
  colombianHolidays,
  contrastRatio,
  derivePalette,
  ensureContrast,
  formatCOP,
  formatDate,
  normalizeColombianPhone,
  themeTokensSchema,
} from './index';

describe('formatos colombianos', () => {
  it('formatea COP', () => {
    expect(formatCOP(1234567)).toBe('$1.234.567');
    expect(formatCOP(0)).toBe('$0');
    expect(formatCOP(-5000)).toBe('-$5.000');
  });
  it('fecha DD/MM/AAAA en Bogotá', () => {
    expect(formatDate('2026-01-02T03:00:00Z')).toBe('01/01/2026');
  });
  it('normaliza celulares', () => {
    expect(normalizeColombianPhone('300 123 4567')).toBe('573001234567');
    expect(normalizeColombianPhone('+57 300-123-4567')).toBe('573001234567');
    expect(normalizeColombianPhone('12')).toBeNull();
  });
});

describe('festivos de Colombia', () => {
  it('2026 incluye festivos trasladados', () => {
    const dates = colombianHolidays(2026).map((h) => h.date);
    expect(dates).toContain('2026-01-12'); // Reyes trasladado a lunes
    expect(dates).toContain('2026-04-03'); // Viernes Santo
    expect(dates).toContain('2026-07-20');
    expect(dates).toHaveLength(18);
  });
});

describe('tema', () => {
  it('rechaza CSS arbitrario', () => {
    expect(() => themeTokensSchema.parse({ primary: 'red; background:url(x)' })).toThrow();
    expect(() => themeTokensSchema.parse({ customCss: 'body{}' })).toThrow();
  });
  it('garantiza contraste AA', () => {
    const fixed = ensureContrast('#ffff00', '#ffffff');
    expect(contrastRatio(fixed, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    const p = derivePalette(themeTokensSchema.parse({ primary: '#fde047' }));
    expect(contrastRatio(p.primaryText, p.background)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(p.onPrimary, p.primary)).toBeGreaterThanOrEqual(3);
  });
});
