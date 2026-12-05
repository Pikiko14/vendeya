import { canSend, canTransition, defaultValidUntil, effectiveStatus, isExpired, parseValidUntil, priceChanges, quoteTotals, shareText } from './quote-rules';

describe('vigencia de la cotización', () => {
  const now = new Date('2026-12-05T15:00:00Z'); // 10:00 a. m. en Bogotá

  it('por defecto vence al final del día 15 días después (hora de Colombia)', () => {
    expect(defaultValidUntil(now).toISOString()).toBe('2026-12-21T04:59:59.999Z'); // 20/12 23:59:59 Bogotá
  });

  it('a las 9 p. m. de Bogotá (ya es otro día en UTC) cuenta desde el día de Colombia', () => {
    expect(defaultValidUntil(new Date('2026-12-06T02:00:00Z')).toISOString()).toBe('2026-12-21T04:59:59.999Z');
  });

  it('acepta hoy, rechaza fechas pasadas, inválidas o de más de un año', () => {
    expect(parseValidUntil('2026-12-05', now)).toEqual(new Date('2026-12-06T04:59:59.999Z'));
    expect(parseValidUntil('2026-12-04', now)).toMatch(/ya pasó/);
    expect(parseValidUntil('2026-13-40', now)).toMatch(/no es válida/);
    expect(parseValidUntil('2028-01-01', now)).toMatch(/un año/);
    expect(parseValidUntil(undefined, now)).toEqual(defaultValidUntil(now));
  });

  it('solo se vencen las abiertas (borrador y enviada)', () => {
    const past = new Date('2026-12-01T00:00:00Z');
    expect(isExpired({ status: 'SENT', validUntil: past }, now)).toBe(true);
    expect(isExpired({ status: 'DRAFT', validUntil: past }, now)).toBe(true);
    expect(isExpired({ status: 'ACCEPTED', validUntil: past }, now)).toBe(false);
    expect(isExpired({ status: 'CONVERTED', validUntil: past }, now)).toBe(false);
    expect(isExpired({ status: 'SENT', validUntil: new Date('2026-12-31T00:00:00Z') }, now)).toBe(false);
    expect(effectiveStatus({ status: 'SENT', validUntil: past }, now)).toBe('EXPIRED');
  });
});

describe('estados', () => {
  it('permite el flujo normal y bloquea lo que no tiene sentido', () => {
    expect(canTransition('DRAFT', 'SENT')).toBe(true);
    expect(canTransition('SENT', 'ACCEPTED')).toBe(true);
    expect(canTransition('ACCEPTED', 'CONVERTED')).toBe(true);
    expect(canTransition('EXPIRED', 'CONVERTED')).toBe(false);
    expect(canTransition('CONVERTED', 'VOIDED')).toBe(false);
    expect(canTransition('VOIDED', 'SENT')).toBe(false);
    expect(canSend('EXPIRED')).toBe(false);
    expect(canSend('ACCEPTED')).toBe(true);
  });
});

describe('totales y precios', () => {
  it('suma en enteros con el IVA incluido y el domicilio aparte', () => {
    expect(quoteTotals([{ total: 11_900 }, { total: 5_000 }], 1_900, 4_000)).toEqual({ subtotal: 16_900, taxTotal: 1_900, deliveryCost: 4_000, total: 20_900 });
  });

  it('detecta cambios de precio por variante y unidad de venta', () => {
    const quoted = [
      { variantId: 'v1', saleUnitId: null, unitPrice: 1000, productName: 'Arroz', variantTitle: 'Única', saleUnitName: 'Unidad' },
      { variantId: 'v1', saleUnitId: 'caja', unitPrice: 11000, productName: 'Arroz', variantTitle: 'Única', saleUnitName: 'Caja' },
    ];
    expect(priceChanges(quoted, [{ variantId: 'v1', saleUnitId: null, unitPrice: 1000 }, { variantId: 'v1', saleUnitId: 'caja', unitPrice: 11000 }])).toEqual([]);
    expect(priceChanges(quoted, [{ variantId: 'v1', saleUnitId: null, unitPrice: 1000 }, { variantId: 'v1', saleUnitId: 'caja', unitPrice: 12000 }])).toEqual([
      { productName: 'Arroz', variantTitle: 'Única', saleUnitName: 'Caja', before: 11000, after: 12000 },
    ]);
  });

  it('arma el texto para compartir con pesos y fecha de Colombia', () => {
    const t = shareText({ merchantName: 'Tienda Ana', number: 7, customerName: 'Pedro Pérez', total: 125000, validUntil: new Date('2026-12-21T04:59:59.999Z'), link: 'https://x/y' });
    expect(t).toBe('Hola Pedro, te comparto la cotización No. 7 de Tienda Ana por $125.000, válida hasta el 20/12/2026. Puedes verla aquí: https://x/y');
  });
});
