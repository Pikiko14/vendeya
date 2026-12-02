import 'fake-indexeddb/auto';
import { posSaleSchema } from '@vendeya/shared';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearAll, getDb } from '@/db';
import { network } from '@/lib/network';
import { setPosSyncSender, usePosStore } from '@/stores/pos';
import { BAGS_DEVICE_KEY, bagRateFor, bagsCounterVisible, bagsTaxText, clampBags } from './logic';
import { listPosOps, type PosSyncSender } from './queue';
import type { CartLine, PosCatalog, PosRegister, PosSyncOpResult } from './types';

const V1 = '11111111-1111-4111-8111-111111111111';
const REG = '33333333-3333-4333-8333-333333333333';
const LOC = '55555555-5555-4555-8555-555555555555';
const register: PosRegister = { id: REG, name: 'Caja 1', code: '1', locationId: LOC, location: { id: LOC, name: 'Principal' } };
const line: CartLine = { key: V1, productId: V1, variantId: V1, name: 'Almuerzo', variantTitle: null, unitName: null, sku: null, factor: 1, unitPrice: 20_000, quantity: 1, discount: 0, taxCode: 'EXCLUIDO' };

/** Servidor falso de POST /pos/sync: guarda los cuerpos de las ventas recibidas. */
function fakeServer() {
  const received: Record<string, unknown>[] = [];
  const send: PosSyncSender = async (ops) =>
    ops.map((o): PosSyncOpResult => {
      if (o.kind === 'sale') {
        received.push(o.payload);
        return { seq: o.seq, ok: true, result: { saleId: 's1', orderId: 'o1', orderNumber: 1001, total: 20_000, change: 0, document: null, plasticBags: (o.payload as { plasticBags?: number }).plasticBags ?? 0 } };
      }
      return { seq: o.seq, ok: true, result: { id: `srv-${(o.payload as { clientId: string }).clientId}` } };
    });
  return { received, send };
}

beforeEach(async () => {
  await clearAll();
  localStorage.clear();
  network.simulatedOffline = false;
  network.browserOnline = true;
  setActivePinia(createPinia());
  setPosSyncSender(null);
});
afterEach(() => usePosStore().stopTimers());

describe('bolsas plásticas: reglas puras', () => {
  it('cantidad entera entre 0 y 500', () => {
    expect(clampBags(3)).toBe(3);
    expect(clampBags('7')).toBe(7);
    expect(clampBags(-2)).toBe(0);
    expect(clampBags(2.9)).toBe(2);
    expect(clampBags(9999)).toBe(500);
    expect(clampBags('x')).toBe(0);
  });

  it('el contador lo decide el comercio (catálogo) y, sin el dato, la preferencia del dispositivo', () => {
    expect(bagsCounterVisible({ plasticBagsEnabled: true }, false)).toBe(true);
    expect(bagsCounterVisible({ plasticBagsEnabled: false }, true)).toBe(false);
    expect(bagsCounterVisible({}, true)).toBe(true);
    expect(bagsCounterVisible(null, false)).toBe(false);
  });

  it('tarifa del catálogo o la nacional del año; texto «N × $73 = $X (formulario 310)»', () => {
    expect(bagRateFor({ plasticBagRate: 80 }, '2026-12-02')).toBe(80);
    expect(bagRateFor({}, '2026-12-02')).toBe(73);
    expect(bagRateFor({}, '1999-01-01')).toBeNull();
    expect(bagsTaxText(3, 73)).toBe('Impuesto de bolsas: 3 × $73 = $219 (se declara en el formulario 310)');
    expect(bagsTaxText(0, 73)).toBe('');
  });
});

describe('bolsas plásticas en la venta del POS', () => {
  async function openPos(catalogSettings: Partial<PosCatalog['settings']> = {}) {
    const pos = usePosStore();
    await pos.init();
    await pos.openSession({ register, openingFloat: 0 });
    pos.catalog = { version: 1, generatedAt: '', location: null, categories: [], products: [], settings: { discountSupervisorPct: 10, defaultDocument: 'POS', einvoicingReady: false, receiptFooter: null, ...catalogSettings }, locationId: LOC, savedAt: Date.now() };
    return pos;
  }

  it('sin conexión: la venta queda en la cola con `plasticBags` (válido para el API) y se envía al reconectar sin cambiar el total', async () => {
    const server = fakeServer();
    setPosSyncSender(server.send);
    network.simulatedOffline = true;
    const pos = await openPos({ plasticBagsEnabled: true });
    expect(pos.bagsEnabled).toBe(true);
    const sale = await pos.checkout({ lines: [line], globalDiscount: 0, payments: [{ method: 'CASH', amount: 20_000 }], customer: null, document: 'NONE', plasticBags: 2 });
    expect(sale.payload.plasticBags).toBe(2);
    expect(sale.payload.offline).toBe(true);
    expect(sale.totals.total).toBe(20_000);
    const op = (await listPosOps()).find((o) => o.kind === 'sale')!;
    expect(op.payload).toMatchObject({ plasticBags: 2 });
    expect(posSaleSchema.safeParse(op.payload).success).toBe(true);
    // Sobrevive en IndexedDB (recarga) con el campo.
    expect(((await (await getDb()).get('posOps', op.seq))!.payload as { plasticBags?: number }).plasticBags).toBe(2);

    network.simulatedOffline = false;
    await pos.sync();
    expect(server.received).toHaveLength(1);
    expect(server.received[0]).toMatchObject({ plasticBags: 2 });
  });

  it('sin bolsas no envía el campo (compatible con ventas y colas anteriores)', async () => {
    setPosSyncSender(fakeServer().send);
    network.simulatedOffline = true;
    const pos = await openPos();
    const sale = await pos.checkout({ lines: [line], globalDiscount: 0, payments: [{ method: 'CASH', amount: 20_000 }], customer: null, document: 'NONE', plasticBags: 0 });
    expect('plasticBags' in sale.payload).toBe(false);
    // Una venta encolada antes de este cambio (sin el campo) sigue siendo válida.
    const { plasticBags: _drop, ...old } = { ...sale.payload, plasticBags: undefined };
    expect(posSaleSchema.safeParse(old).success).toBe(true);
  });

  it('sin el dato en el catálogo el contador depende de la preferencia del dispositivo (Ajustes)', async () => {
    const pos = await openPos();
    expect(pos.bagsFlagFromServer).toBeNull();
    expect(pos.bagsEnabled).toBe(false);
    pos.setBagsDevicePref(true);
    expect(pos.bagsEnabled).toBe(true);
    expect(localStorage.getItem(BAGS_DEVICE_KEY)).toBe('1');
    pos.catalog = { ...pos.catalog!, settings: { ...pos.catalog!.settings, plasticBagsEnabled: false } };
    expect(pos.bagsEnabled).toBe(false);
  });
});
