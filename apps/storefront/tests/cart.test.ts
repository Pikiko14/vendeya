import { describe, expect, it } from 'vitest';
import { addLine, countItems, lineKey, mergeCarts, parseStoredCart, removeLine, serializeCart, setLineQty, toApiItems, MAX_LINES, MAX_QTY, type CartLine } from '../utils/cart';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const U = '33333333-3333-4333-8333-333333333333';

describe('carrito', () => {
  it('suma cantidades de la misma variante y unidad de venta', () => {
    let lines: CartLine[] = [];
    lines = addLine(lines, { variantId: A, saleUnitId: null, quantity: 2 });
    lines = addLine(lines, { variantId: A, saleUnitId: null, quantity: 3 });
    expect(lines).toEqual([{ variantId: A, saleUnitId: null, quantity: 5 }]);
  });

  it('separa líneas por unidad de venta (Unidad vs Paca x25)', () => {
    let lines: CartLine[] = [];
    lines = addLine(lines, { variantId: A, saleUnitId: null, quantity: 1 });
    lines = addLine(lines, { variantId: A, saleUnitId: U, quantity: 1 });
    expect(lines).toHaveLength(2);
    expect(countItems(lines)).toBe(2);
  });

  it('limita cantidades y número de líneas', () => {
    let lines = addLine([], { variantId: A, saleUnitId: null, quantity: MAX_QTY });
    lines = addLine(lines, { variantId: A, saleUnitId: null, quantity: 10 });
    expect(lines[0]!.quantity).toBe(MAX_QTY);
    let many: CartLine[] = [];
    for (let i = 0; i < MAX_LINES + 5; i++) many = addLine(many, { variantId: `${String(i).padStart(8, '0')}-1111-4111-8111-111111111111`, saleUnitId: null, quantity: 1 });
    expect(many).toHaveLength(MAX_LINES);
  });

  it('fija cantidad y elimina con 0 o con removeLine', () => {
    let lines = addLine([], { variantId: A, saleUnitId: null, quantity: 1 });
    lines = addLine(lines, { variantId: B, saleUnitId: U, quantity: 1 });
    lines = setLineQty(lines, lineKey({ variantId: A, saleUnitId: null }), 7);
    expect(lines[0]!.quantity).toBe(7);
    lines = setLineQty(lines, lineKey({ variantId: A, saleUnitId: null }), 0);
    expect(lines.map((l) => l.variantId)).toEqual([B]);
    lines = removeLine(lines, lineKey({ variantId: B, saleUnitId: U }));
    expect(lines).toEqual([]);
  });

  it('combina carritos sumando por línea', () => {
    const a = [{ variantId: A, saleUnitId: null, quantity: 1 }];
    const b = [
      { variantId: A, saleUnitId: null, quantity: 2 },
      { variantId: B, saleUnitId: null, quantity: 1 },
    ];
    expect(mergeCarts(a, b)).toEqual([
      { variantId: A, saleUnitId: null, quantity: 3 },
      { variantId: B, saleUnitId: null, quantity: 1 },
    ]);
  });

  it('persiste solo referencias y descarta datos manipulados', () => {
    const lines = addLine([], { variantId: A, saleUnitId: U, quantity: 2 });
    const raw = serializeCart(lines);
    expect(raw).not.toContain('price');
    expect(parseStoredCart(raw)).toEqual(lines);
    const tampered = JSON.stringify({ v: 1, lines: [{ variantId: A, quantity: 2, price: 1 }, { variantId: 'x', quantity: 1 }, { variantId: B, quantity: -3 }] });
    expect(parseStoredCart(tampered)).toEqual([{ variantId: A, saleUnitId: null, quantity: 2 }]);
    expect(parseStoredCart('no-json')).toEqual([]);
    expect(parseStoredCart(null)).toEqual([]);
  });

  it('arma ítems para el API sin saleUnitId nulo', () => {
    expect(toApiItems([{ variantId: A, saleUnitId: null, quantity: 1 }, { variantId: B, saleUnitId: U, quantity: 2 }])).toEqual([
      { variantId: A, quantity: 1 },
      { variantId: B, quantity: 2, saleUnitId: U },
    ]);
  });
});
