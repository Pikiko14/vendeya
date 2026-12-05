import { describe, expect, it } from 'vitest';
import { defaultValidDay, quoteActions, quoteStatusVariant, todayBogota } from './quotes';

describe('cotizaciones en el panel', () => {
  it('vence por defecto 15 días después, contando el día de Colombia', () => {
    expect(defaultValidDay(15, new Date('2026-12-05T15:00:00Z'))).toBe('2026-12-20');
    // 9 p. m. del 5 en Bogotá ya es 6 en UTC: sigue contando desde el 5.
    expect(defaultValidDay(15, new Date('2026-12-06T02:00:00Z'))).toBe('2026-12-20');
    expect(todayBogota(new Date('2026-12-06T02:00:00Z'))).toBe('2026-12-05');
  });

  it('muestra solo las acciones que tienen sentido', () => {
    expect(quoteActions('DRAFT')).toEqual({ send: true, convert: true, accept: true, reject: true, void: true });
    expect(quoteActions('EXPIRED')).toMatchObject({ send: false, convert: false, void: true });
    expect(quoteActions('CONVERTED')).toEqual({ send: false, convert: false, accept: false, reject: false, void: false });
    expect(quoteActions('REJECTED')).toMatchObject({ accept: true, convert: false });
  });

  it('colores de estado', () => {
    expect(quoteStatusVariant('CONVERTED')).toBe('success');
    expect(quoteStatusVariant('VOIDED')).toBe('danger');
    expect(quoteStatusVariant('EXPIRED')).toBe('warning');
  });
});
