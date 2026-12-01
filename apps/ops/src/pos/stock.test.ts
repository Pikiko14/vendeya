import 'fake-indexeddb/auto';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAll, getDb } from '@/db';
import { network } from '@/lib/network';
import { setPosSyncSender, usePosStore } from '@/stores/pos';
import { applyStockDelta, baseQtyByVariant, cartBaseQty, checkAdd, checkStock, isSoldOut, maxLineQty, PosStockError, stockText } from './stock';
import type { PosCatalog, PosProduct, PosRegister, PosSyncOpResult } from './types';

const V1 = '11111111-1111-4111-8111-111111111111';
const V2 = '22222222-2222-4222-8222-222222222222';
const BOX = '66666666-6666-4666-8666-666666666666';
const LOC = '55555555-5555-4555-8555-555555555555';

const prod = (over: Partial<PosProduct> = {}): PosProduct => ({
  productId: V1,
  variantId: V1,
  name: 'Gaseosa',
  variantTitle: null,
  sku: 'GAS',
  barcode: null,
  price: 2_000,
  saleUnits: [{ id: BOX, name: 'Caja', factor: 24, price: 45_000 }],
  taxCode: 'IVA_19',
  categoryId: null,
  imageUrl: null,
  stock: 30,
  onDemand: false,
  ...over,
});
const strict = { allowOversell: false };

describe('reglas de existencias (unidades base)', () => {
  it('suma todas las líneas de la variante con su factor', () => {
    const lines = [
      { variantId: V1, quantity: 1, factor: 24 },
      { variantId: V1, quantity: 5, factor: 1 },
      { variantId: V2, quantity: 9, factor: 1 },
    ];
    expect(cartBaseQty(lines, V1)).toBe(29);
    expect(checkAdd(prod(), null, 1, lines, strict).ok).toBe(true); // 30
    const over = checkAdd(prod(), null, 2, lines, strict);
    expect(over).toMatchObject({ ok: false, available: 30, requested: 31 });
    expect(over.message).toBe('Solo quedan 30 unidades de Gaseosa en esta sede.');
    expect(checkAdd(prod(), { factor: 24 }, 1, lines, strict).ok).toBe(false); // 53 > 30
  });

  it('agotado: bloquea y se muestra deshabilitado; con sobreventa permitida solo advierte', () => {
    const p = prod({ stock: 0 });
    expect(isSoldOut(p, strict)).toBe(true);
    expect(checkStock(p, 1, strict)).toMatchObject({ ok: false });
    expect(checkStock(p, 1, strict).message).toBe('Agotado en esta sede: Gaseosa.');
    const allowed = checkStock(p, 1, { allowOversell: true });
    expect(allowed.ok).toBe(true);
    expect(allowed.warning).toContain('permite vender sin stock');
    expect(isSoldOut(p, { allowOversell: true })).toBe(false);
  });

  it('productos bajo pedido no controlan existencias', () => {
    const p = prod({ stock: 0, onDemand: true });
    expect(checkStock(p, 500, strict).ok).toBe(true);
    expect(isSoldOut(p, strict)).toBe(false);
    expect(stockText(p)).toBe('Bajo pedido');
  });

  it('máximo por línea y texto en la unidad de venta', () => {
    const lines = [
      { key: 'a', variantId: V1, quantity: 1, factor: 24 },
      { key: 'b', variantId: V1, quantity: 2, factor: 1 },
    ];
    expect(maxLineQty(prod(), lines[1]!, lines, strict)).toBe(6); // 30 − 24
    expect(maxLineQty(prod(), lines[0]!, lines, strict)).toBe(1); // (30 − 2) / 24
    expect(maxLineQty(prod(), lines[0]!, lines, { allowOversell: true })).toBeNull();
    expect(stockText(prod(), 30, { name: 'caja', factor: 24, qty: 1 })).toBe('1 caja (24) · quedan 30 und.');
    expect(stockText(prod(), 0)).toBe('Agotado');
  });

  it('delta de existencias por líneas de venta (con unidades) y su aplicación', () => {
    const catalog = { products: [prod(), prod({ variantId: V2, stock: 5 })] };
    const delta = baseQtyByVariant([{ variantId: V1, saleUnitId: BOX, quantity: 1 }, { variantId: V2, quantity: 2 }], catalog);
    expect([...delta]).toEqual([[V1, 24], [V2, 2]]);
    const next = applyStockDelta(catalog, new Map([...delta].map(([k, v]) => [k, -v])));
    expect(next.products.map((p) => p.stock)).toEqual([6, 3]);
  });
});

describe('store: existencias locales, sin conexión, anulación y 409 del servidor', () => {
  const register: PosRegister = { id: '33333333-3333-4333-8333-333333333333', name: 'Caja 1', code: '1', locationId: LOC };
  const snapshot = (stock: number): PosCatalog => ({
    locationId: LOC,
    savedAt: 1,
    version: 1,
    generatedAt: '',
    location: null,
    categories: [],
    products: [prod({ stock, saleUnits: [] })],
    settings: { discountSupervisorPct: 10, defaultDocument: 'POS', einvoicingReady: false, receiptFooter: null, allowOversell: false },
  });
  const cartLine = (quantity: number) => ({ key: V1, productId: V1, variantId: V1, factor: 1, name: 'Gaseosa', variantTitle: null, unitName: null, sku: 'GAS', unitPrice: 2_000, quantity, discount: 0, taxCode: 'IVA_19' as const });

  beforeEach(async () => {
    await clearAll();
    setActivePinia(createPinia());
    network.browserOnline = true;
    network.simulatedOffline = true;
    setPosSyncSender(null);
  });
  afterEach(() => usePosStore().stopTimers());

  async function openWithStock(stock: number) {
    const pos = usePosStore();
    await pos.init();
    await (await getDb()).put('posCatalog', snapshot(stock));
    await pos.openSession({ register, openingFloat: 0 });
    return pos;
  }

  it('sin conexión descuenta la existencia local con cada venta: no vende dos veces la última unidad', async () => {
    const pos = await openWithStock(1);
    await pos.checkout({ lines: [cartLine(1)], globalDiscount: 0, payments: [{ method: 'CASH', amount: 2_000 }], customer: null, document: 'NONE' });
    expect(pos.catalog!.products[0]!.stock).toBe(0);
    await expect(pos.checkout({ lines: [cartLine(1)], globalDiscount: 0, payments: [{ method: 'CASH', amount: 2_000 }], customer: null, document: 'NONE' })).rejects.toBeInstanceOf(PosStockError);
    expect(pos.sales).toHaveLength(1);
    // Persistido: una recarga no "devuelve" la unidad.
    expect((await (await getDb()).get('posCatalog', LOC))!.products[0]!.stock).toBe(0);
  });

  it('al refrescar del servidor sigue descontando las ventas en cola', async () => {
    const pos = await openWithStock(10);
    await pos.checkout({ lines: [cartLine(3)], globalDiscount: 0, payments: [{ method: 'CASH', amount: 6_000 }], customer: null, document: 'NONE' });
    const { posApi } = await import('./api');
    vi.spyOn(posApi, 'catalog').mockResolvedValue(snapshot(10));
    network.simulatedOffline = false;
    setPosSyncSender(async () => {
      throw new Error('red');
    });
    await pos.refreshCatalog();
    expect(pos.catalog!.products[0]!.stock).toBe(7);
  });

  it('una anulación exitosa devuelve la existencia local', async () => {
    const pos = await openWithStock(5);
    const sale = await pos.checkout({ lines: [cartLine(2)], globalDiscount: 0, payments: [{ method: 'CASH', amount: 4_000 }], customer: null, document: 'NONE' });
    expect(pos.catalog!.products[0]!.stock).toBe(3);
    network.simulatedOffline = false;
    const { posApi } = await import('./api');
    vi.spyOn(posApi, 'voidSale').mockResolvedValue({ saleId: 's', status: 'VOIDED', voidedAt: null, reason: 'x', creditNote: null, refunds: [{ method: 'CASH', amount: 4_000 }], refundSessionId: null, warnings: [], replayed: false });
    vi.spyOn(posApi, 'sessionSales').mockRejectedValue(new Error('x'));
    await pos.voidShiftSale({ saleId: 's', clientId: sale.clientId }, 'Cliente devolvió', 'tok');
    expect(pos.catalog!.products[0]!.stock).toBe(5);
    expect(pos.expected.CASH).toBe(0); // la devolución sale del efectivo esperado
  });

  it('409 INSUFFICIENT_STOCK en línea: deshace la venta, fija el disponible del servidor y conserva el carrito', async () => {
    const pos = await openWithStock(10);
    network.simulatedOffline = false;
    setPosSyncSender(async (ops) =>
      ops.map((o): PosSyncOpResult =>
        o.kind === 'sale'
          ? { seq: o.seq, ok: false, error: { status: 409, code: 'INSUFFICIENT_STOCK', message: 'No hay stock suficiente de Gaseosa: pediste 4 y hay 2 disponible(s) en esta sede.', retryable: false, details: { variantId: V1, name: 'Gaseosa', requested: 4, available: 2 } } }
          : { seq: o.seq, ok: true, result: { id: 'srv' } },
      ),
    );
    const err = await pos.checkout({ lines: [cartLine(4)], globalDiscount: 0, payments: [{ method: 'CASH', amount: 8_000 }], customer: null, document: 'NONE' }).catch((e) => e);
    expect(err).toBeInstanceOf(PosStockError);
    expect((err as PosStockError).details).toMatchObject({ available: 2 });
    expect(pos.sales).toHaveLength(0);
    expect((await (await getDb()).getAll('posSales')).length).toBe(0);
    expect(pos.ops.some((o) => o.kind === 'sale')).toBe(false);
    expect(pos.catalog!.products[0]!.stock).toBe(2);
  });
});
