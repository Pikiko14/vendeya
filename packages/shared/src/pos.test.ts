import { describe, expect, it } from 'vitest';
import { computePosTotals, countCash, expectedCash, posSaleSchema, settlePayments } from './index';

describe('POS: arqueo por denominaciones colombianas', () => {
  it('suma billetes y monedas', () => {
    expect(countCash({ bills: { '100000': 2, '50000': 1, '20000': 3, '2000': 4 }, coins: { '1000': 3, '500': 5, '200': 2, '100': 1, '50': 3 } })).toBe(200_000 + 50_000 + 60_000 + 8_000 + 3_000 + 2_500 + 400 + 100 + 150);
    expect(countCash({})).toBe(0);
  });
  it('efectivo esperado y diferencia', () => {
    const exp = expectedCash({ openingFloat: 150_000, cashSales: 1_230_000, cashRefunds: 30_000, ins: 20_000, outs: 15_000, withdrawals: 1_000_000 });
    expect(exp).toBe(355_000);
    const contado = countCash({ bills: { '100000': 3, '50000': 1 }, coins: { '1000': 4 } });
    expect(contado - exp).toBe(-1_000); // faltante
  });
});

describe('POS: totales con descuento global repartido', () => {
  it('reparte el descuento exacto y determinístico (mayor residuo)', () => {
    const t = computePosTotals([{ unitPrice: 10_000, quantity: 1 }, { unitPrice: 10_000, quantity: 1 }, { unitPrice: 10_000, quantity: 1 }], 100);
    expect(t.globalDiscountByLine.reduce((s, x) => s + x, 0)).toBe(100);
    expect(t.globalDiscountByLine).toEqual([34, 33, 33]);
    expect(t.total).toBe(29_900);
  });
  it('descuentos por línea y validaciones', () => {
    const t = computePosTotals([{ unitPrice: 4_500, quantity: 3, discount: 500 }, { unitPrice: 1_200, quantity: 2 }], 1_000);
    expect(t.subtotal).toBe(15_900);
    expect(t.lineDiscounts).toBe(500);
    expect(t.total).toBe(14_400);
    expect(t.lineTotals.every((x) => x >= 0)).toBe(true);
    expect(() => computePosTotals([{ unitPrice: 1_000, quantity: 1 }], 2_000)).toThrow();
    expect(() => computePosTotals([{ unitPrice: 1_000, quantity: 0 }])).toThrow();
    expect(() => computePosTotals([{ unitPrice: 10.5, quantity: 1 }])).toThrow();
  });
});

describe('POS: pagos, cambio y pago mixto', () => {
  it('efectivo con cambio', () => {
    expect(settlePayments(37_500, [{ method: 'CASH', amount: 37_500, received: 50_000 }])).toMatchObject({ change: 12_500, cashIn: 37_500 });
  });
  it('pago mixto: datáfono + Nequi + efectivo', () => {
    const r = settlePayments(100_000, [
      { method: 'CARD', amount: 60_000, reference: '123456' },
      { method: 'NEQUI', amount: 30_000 },
      { method: 'CASH', amount: 10_000, received: 20_000 },
    ]);
    expect(r.byMethod).toMatchObject({ CARD: 60_000, NEQUI: 30_000, CASH: 10_000 });
    expect(r.change).toBe(10_000);
  });
  it('rechaza pagos incompletos, excedidos o cambio fuera del efectivo', () => {
    expect(() => settlePayments(10_000, [{ method: 'CARD', amount: 9_000 }])).toThrow(/Falta/);
    expect(() => settlePayments(10_000, [{ method: 'CARD', amount: 11_000 }])).toThrow(/superan/);
    expect(() => settlePayments(10_000, [{ method: 'CARD', amount: 10_000, received: 20_000 }])).toThrow();
    expect(() => settlePayments(10_000, [{ method: 'CASH', amount: 10_000, received: 5_000 }])).toThrow();
    expect(() => settlePayments(10_000, [])).toThrow();
  });
});

describe('POS: venta offline (idempotente por clientId)', () => {
  const sale = {
    clientId: '7d9b8c34-8d0e-4c50-9a4c-6a1f2f6b1a11',
    sessionClientId: '5b1d8b9a-1c11-4f52-8a2c-0f1e2d3c4b5a',
    provisionalNumber: 'C1-000123',
    createdAt: '2026-12-01T15:00:00.000Z',
    lines: [{ variantId: '9c1f0f7e-2b3a-4c5d-8e9f-1a2b3c4d5e6f', quantity: 2, unitPrice: 4_500 }],
    payments: [{ method: 'CASH', amount: 9_000, received: 10_000 }],
  };
  it('valida la venta y aplica valores por defecto', () => {
    const r = posSaleSchema.parse(sale);
    expect(r.document).toBe('POS');
    expect(r.globalDiscount).toBe(0);
  });
  it('rechaza ids no UUID, montos negativos y campos extra', () => {
    expect(posSaleSchema.safeParse({ ...sale, clientId: '1' }).success).toBe(false);
    expect(posSaleSchema.safeParse({ ...sale, lines: [{ ...sale.lines[0], unitPrice: -1 }] }).success).toBe(false);
    expect(posSaleSchema.safeParse({ ...sale, costTotal: 1 }).success).toBe(false);
    expect(posSaleSchema.safeParse({ ...sale, provisionalNumber: '<x>' }).success).toBe(false);
  });
});
