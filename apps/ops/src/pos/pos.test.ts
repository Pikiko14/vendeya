import 'fake-indexeddb/auto';
import { countCash, posSaleSchema, settlePayments } from '@vendeya/shared';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import { clearAll, getDb, resetDbConnection, setMeta } from '@/db';
import { ApiError } from '@/lib/errors';
import { network } from '@/lib/network';
import { useAuthStore } from '@/stores/auth';
import { getDeviceId, setPosSyncSender, usePosStore } from '@/stores/pos';
import { cartTotals, checkDiscount, closeSummary, computeExpected, emptyByMethod, findExact, provisionalNumber, registerShortCode, taxSummary } from './logic';
import { enqueuePosOp, listPosOps, processPosQueue, recordOpenSession, recordSale, resetPosSending, type PosSyncSender } from './queue';
import type { CartLine, PosOpKind, PosProduct, PosRegister, PosSessionRecord, PosSyncOpResult } from './types';

const V1 = '11111111-1111-4111-8111-111111111111';
const V2 = '22222222-2222-4222-8222-222222222222';
const REG = '33333333-3333-4333-8333-333333333333';
const netError = () => new ApiError({ statusCode: 0, code: 'NETWORK_ERROR', message: 'Sin conexión' });

/** Servidor falso de POST /pos/sync: idempotente por clientId, como el API real. */
function fakeServer() {
  const sales = new Map<string, { orderNumber: number }>();
  const sessions = new Set<string>();
  const calls: Array<Array<{ seq: number; kind: PosOpKind }>> = [];
  let nextNumber = 1000;
  const send: PosSyncSender = async (ops) => {
    calls.push(ops.map((o) => ({ seq: o.seq, kind: o.kind })));
    return ops.map((o): PosSyncOpResult => {
      const p = o.payload as { clientId?: string; sessionClientId?: string };
      if (o.kind === 'openSession') {
        sessions.add(p.clientId!);
        return { seq: o.seq, ok: true, result: { id: `srv-${p.clientId}` } };
      }
      if (o.kind === 'sale') {
        if (!sessions.has(p.sessionClientId!)) return { seq: o.seq, ok: false, error: { code: 'SESSION_NOT_FOUND', message: 'Caja no abierta' } };
        const existing = sales.get(p.clientId!) ?? { orderNumber: ++nextNumber };
        sales.set(p.clientId!, existing);
        return { seq: o.seq, ok: true, result: { saleId: `s-${p.clientId}`, orderId: 'o', orderNumber: existing.orderNumber, total: 0, change: 0, document: null } };
      }
      return { seq: o.seq, ok: true, result: {} };
    });
  };
  return { sales, sessions, calls, send };
}

function session(over: Partial<PosSessionRecord> = {}): PosSessionRecord {
  return {
    clientId: '44444444-4444-4444-8444-444444444444',
    registerId: REG,
    registerName: 'Caja 1',
    registerShort: '1',
    locationId: '55555555-5555-4555-8555-555555555555',
    locationName: 'Principal',
    openingFloat: 100_000,
    openedAt: new Date().toISOString(),
    cashierName: 'Cajero',
    cashierEmail: 'cajero@x.co',
    deviceId: 'device-abcdef12',
    saleCounter: 0,
    status: 'OPEN',
    ...over,
  };
}

const line = (over: Partial<CartLine> = {}): CartLine => ({
  key: V1,
  productId: V1,
  variantId: V1,
  name: 'Camiseta',
  variantTitle: null,
  unitName: null,
  sku: 'CAM-01',
  factor: 1,
  unitPrice: 30_000,
  quantity: 1,
  discount: 0,
  taxCode: 'IVA_19',
  ...over,
});

beforeEach(async () => {
  await clearAll();
  network.simulatedOffline = false;
  network.browserOnline = true;
  setActivePinia(createPinia());
  setPosSyncSender(null);
});
afterEach(() => {
  usePosStore().stopTimers();
});

describe('cola POS: persistencia y sincronización ordenada', () => {
  it('sobrevive a una recarga (IndexedDB) y lo que quedó "enviando" vuelve a pendiente', async () => {
    const s = session();
    await recordOpenSession(s, { kind: 'openSession', refId: s.clientId, sessionClientId: s.clientId, payload: { clientId: s.clientId }, label: 'Apertura' });
    await enqueuePosOp({ kind: 'movement', refId: 'm1', sessionClientId: s.clientId, payload: { clientId: 'm1' }, label: 'Mov' });
    const db = await getDb();
    const first = (await db.get('posOps', 1))!;
    await db.put('posOps', { ...first, status: 'sending' });
    await resetDbConnection(); // "recarga"
    await resetPosSending();
    const ops = await listPosOps();
    expect(ops.map((o) => [o.seq, o.kind, o.status])).toEqual([
      [1, 'openSession', 'pending'],
      [2, 'movement', 'pending'],
    ]);
  });

  it('envía en orden de seq, se detiene sin red y reenvía sin duplicar (idempotente)', async () => {
    const server = fakeServer();
    const s = session();
    await recordOpenSession(s, { kind: 'openSession', refId: s.clientId, sessionClientId: s.clientId, payload: { clientId: s.clientId }, label: 'Apertura' });
    for (let i = 0; i < 2; i++) {
      await recordSale(s.clientId, (n, sess) => {
        const clientId = `sale-${n}`;
        return {
          sale: { clientId, sessionClientId: sess.clientId, provisionalNumber: provisionalNumber(sess.registerShort, n) } as never,
          op: { kind: 'sale', refId: clientId, sessionClientId: sess.clientId, payload: { clientId, sessionClientId: sess.clientId }, label: 'Venta' },
        };
      });
    }
    // 1) Sin red: nada se marca como enviado ni fallido.
    const r1 = await processPosQueue(async () => {
      throw netError();
    });
    expect(r1.stoppedByNetwork).toBe(true);
    expect((await listPosOps()).every((o) => o.status === 'pending' && o.attempts === 1)).toBe(true);

    // 2) El servidor procesa pero la respuesta se pierde: el lote se reenvía igual.
    const lost: PosSyncSender = async (ops) => {
      await server.send(ops);
      throw netError();
    };
    await processPosQueue(lost);
    expect(server.sales.size).toBe(2);

    // 3) Reenvío: mismo clientId → el servidor no duplica.
    const r3 = await processPosQueue(server.send);
    expect(r3.sent).toBe(3);
    expect(server.sales.size).toBe(2);
    for (const call of server.calls) expect(call.map((c) => c.seq)).toEqual([1, 2, 3]);
    expect(server.calls[0]!.map((c) => c.kind)).toEqual(['openSession', 'sale', 'sale']);
    expect((await listPosOps()).every((o) => o.status === 'synced')).toBe(true);
  });

  it('error de negocio por operación → failed con mensaje; las demás siguen', async () => {
    const server = fakeServer();
    await enqueuePosOp({ kind: 'sale', refId: 'x', sessionClientId: 'sin-abrir', payload: { clientId: 'x', sessionClientId: 'sin-abrir' }, label: 'Venta' });
    await enqueuePosOp({ kind: 'movement', refId: 'm', sessionClientId: 'sin-abrir', payload: { clientId: 'm' }, label: 'Mov' });
    const r = await processPosQueue(server.send);
    expect(r).toMatchObject({ sent: 1, failed: 1 });
    const ops = await listPosOps();
    expect(ops[0]).toMatchObject({ status: 'failed', lastError: 'Caja no abierta', errorCode: 'SESSION_NOT_FOUND' });
    expect(ops[1]!.status).toBe('synced');
  });
});

describe('numeración provisional', () => {
  it('formato C{caja}-{000123} válido para posSaleSchema', () => {
    expect(provisionalNumber('1', 123)).toBe('C1-000123');
    expect(posSaleSchema.shape.provisionalNumber.safeParse(provisionalNumber('CAJA2', 7)).success).toBe(true);
    expect(registerShortCode({ code: 'caja-2', name: 'x' }, 0)).toBe('CAJA2');
    expect(registerShortCode({ code: null, name: 'Caja 3' }, 0)).toBe('3');
    expect(registerShortCode({ name: 'Mostrador' }, 4)).toBe('5');
  });

  it('el contador se persiste por sesión de forma atómica', async () => {
    const s = session();
    await recordOpenSession(s, { kind: 'openSession', refId: s.clientId, sessionClientId: s.clientId, payload: {}, label: 'Apertura' });
    const numbers: string[] = [];
    for (let i = 0; i < 3; i++) {
      const { sale } = await recordSale(s.clientId, (n, sess) => {
        const num = provisionalNumber(sess.registerShort, n);
        numbers.push(num);
        return { sale: { clientId: `c${n}`, sessionClientId: sess.clientId, provisionalNumber: num } as never, op: { kind: 'sale', refId: `c${n}`, sessionClientId: sess.clientId, payload: {}, label: num } };
      });
      expect(sale.provisionalNumber).toBe(numbers[i]);
    }
    expect(numbers).toEqual(['C1-000001', 'C1-000002', 'C1-000003']);
    expect((await (await getDb()).get('posSessions', s.clientId))!.saleCounter).toBe(3);
  });
});

describe('totales, pagos y cambio (funciones compartidas)', () => {
  it('descuentos de línea y global, cambio en efectivo y pago mixto', () => {
    const t = cartTotals([line({ quantity: 2, discount: 5_000 }), line({ key: V2, variantId: V2, unitPrice: 12_500, taxCode: 'EXCLUIDO' })], 2_500);
    expect(t.subtotal).toBe(72_500);
    expect(t.total).toBe(65_000);
    expect(t.globalDiscountByLine.reduce((a, b) => a + b, 0)).toBe(2_500);
    expect(settlePayments(t.total, [{ method: 'CASH', amount: 65_000, received: 100_000 }]).change).toBe(35_000);
    const mixed = settlePayments(t.total, [
      { method: 'CARD', amount: 40_000, reference: '1234' },
      { method: 'CASH', amount: 25_000, received: 30_000 },
    ]);
    expect(mixed).toMatchObject({ change: 5_000, cashIn: 25_000 });
    expect(() => settlePayments(t.total, [{ method: 'NEQUI', amount: 60_000 }])).toThrow('Falta dinero');
    const taxes = taxSummary([line(), line({ taxCode: 'EXCLUIDO' })], [11_900, 5_000]);
    expect(taxes).toEqual([
      { label: 'IVA 19 %', base: 10_000, tax: 1_900 },
      { label: 'Excluido', base: 5_000, tax: 0 },
    ]);
  });
});

describe('descuentos con supervisor', () => {
  const t = cartTotals([line({ unitPrice: 100_000, discount: 15_000 })], 0);
  it('sin conexión se bloquea un descuento sobre el umbral', () => {
    const d = checkDiscount(t, { thresholdPct: 10, online: false });
    expect(d).toMatchObject({ requiresApproval: true, approved: false, blocked: true });
    expect(d.message).toMatch(/Sin conexión/);
  });
  it('en línea pide aprobación y el token cubre solo el monto aprobado', () => {
    expect(checkDiscount(t, { thresholdPct: 10, online: true })).toMatchObject({ requiresApproval: true, blocked: false, approved: false });
    expect(checkDiscount(t, { thresholdPct: 10, online: true, approval: { token: 'x', amount: 15_000 } }).approved).toBe(true);
    expect(checkDiscount(t, { thresholdPct: 10, online: true, approval: { token: 'x', amount: 10_000 } }).approved).toBe(false);
  });
  it('bajo el umbral no requiere nada (también sin conexión)', () => {
    const small = cartTotals([line({ unitPrice: 100_000, discount: 10_000 })], 0);
    expect(checkDiscount(small, { thresholdPct: 10, online: false })).toMatchObject({ requiresApproval: false, blocked: false });
  });
});

describe('cierre de caja: esperado y diferencias', () => {
  it('efectivo = base + ventas − anuladas + ingresos − egresos − retiros; otros medios por separado', () => {
    const bm = (o: Partial<ReturnType<typeof emptyByMethod>>) => ({ ...emptyByMethod(), ...o });
    const expected = computeExpected(
      100_000,
      [
        { status: 'synced', byMethod: bm({ CASH: 65_000 }) },
        { status: 'queued', byMethod: bm({ CASH: 25_000, CARD: 40_000 }) },
        { status: 'voided', byMethod: bm({ CASH: 10_000, NEQUI: 5_000 }) },
      ],
      [
        { type: 'IN', amount: 20_000 },
        { type: 'OUT', amount: 15_000 },
        { type: 'WITHDRAWAL', amount: 50_000 },
      ],
    );
    expect(expected.CASH).toBe(100_000 + 65_000 + 25_000 + 20_000 - 15_000 - 50_000);
    expect(expected.CARD).toBe(40_000);
    expect(expected.NEQUI).toBe(0);
    const counted = countCash({ bills: { '100000': 1, '20000': 2, '2000': 1 }, coins: { '500': 6 } });
    expect(counted).toBe(145_000);
    const sum = closeSummary(expected, counted, { CARD: 38_000 });
    expect(sum.cashDifference).toBe(0);
    expect(sum.differenceByMethod.CARD).toBe(-2_000);
    expect(sum.countedByMethod.CASH).toBe(145_000);
  });
});

describe('lector de código de barras', () => {
  const p = (over: Partial<PosProduct>): PosProduct => ({
    productId: V1,
    variantId: V1,
    name: 'Arroz',
    variantTitle: null,
    sku: 'ARZ-500',
    barcode: '7701234567890',
    price: 3_200,
    saleUnits: [],
    taxCode: 'EXCLUIDO',
    categoryId: null,
    imageUrl: null,
    stock: 10,
    ...over,
  });
  const products = [p({}), p({ variantId: V2, sku: 'ARZ-5000', barcode: '7701234567891' })];
  it('coincidencia exacta por código de barras o SKU (sin mayúsculas), nunca parcial', () => {
    expect(findExact(products, '7701234567891')?.variantId).toBe(V2);
    expect(findExact(products, ' arz-500 ')?.variantId).toBe(V1);
    expect(findExact(products, '770123456789')).toBeNull();
    expect(findExact(products, 'ARZ')).toBeNull();
    expect(findExact(products, '')).toBeNull();
  });
});

describe('store POS de punta a punta (sin conexión → reconexión)', () => {
  const register: PosRegister = { id: REG, name: 'Caja 1', code: '1', locationId: '55555555-5555-4555-8555-555555555555', location: { id: 'l', name: 'Principal' } };

  it('abre caja y vende sin conexión; al reconectar sincroniza en orden y sin duplicados', async () => {
    const server = fakeServer();
    setPosSyncSender(server.send);
    network.simulatedOffline = true;
    const pos = usePosStore();
    await pos.init();
    await pos.openSession({ register, openingFloat: 50_000 });
    const s1 = await pos.checkout({ lines: [line()], globalDiscount: 0, payments: [{ method: 'CASH', amount: 30_000, received: 50_000 }], customer: null, document: 'POS' });
    const s2 = await pos.checkout({
      lines: [line({ quantity: 2 })],
      globalDiscount: 0,
      payments: [
        { method: 'CASH', amount: 20_000, received: 20_000 },
        { method: 'NEQUI', amount: 40_000, reference: 'N1' },
      ],
      customer: null,
      document: 'POS',
    });
    expect([s1.provisionalNumber, s2.provisionalNumber]).toEqual(['C1-000001', 'C1-000002']);
    expect(s1.change).toBe(20_000);
    expect(s1.payload.offline).toBe(true);
    expect(pos.pendingOps.map((o) => o.kind)).toEqual(['openSession', 'sale', 'sale']);
    expect(pos.expected.CASH).toBe(50_000 + 30_000 + 20_000);
    expect(pos.expected.NEQUI).toBe(40_000);
    expect(server.calls).toHaveLength(0);

    network.simulatedOffline = false;
    await pos.sync();
    expect(server.calls).toHaveLength(1);
    expect(server.calls[0]!.map((c) => c.kind)).toEqual(['openSession', 'sale', 'sale']);
    expect(pos.sales.map((s) => s.status)).toEqual(['synced', 'synced']);
    expect(pos.session?.serverId).toBe(`srv-${pos.session?.clientId}`);

    // Reenvío forzado (p. ej. el usuario reintenta todo): el servidor sigue con 2 ventas.
    const db = await getDb();
    for (const o of await db.getAll('posOps')) await db.put('posOps', { ...o, status: 'pending' });
    await pos.sync();
    expect(server.sales.size).toBe(2);
    expect(new Set(pos.sales.map((s) => s.result?.orderNumber)).size).toBe(2);
  });

  it('no deja cerrar con pendientes sin confirmación explícita', async () => {
    setPosSyncSender(fakeServer().send);
    network.simulatedOffline = true;
    const pos = usePosStore();
    await pos.init();
    await pos.openSession({ register, openingFloat: 0 });
    await pos.checkout({ lines: [line()], globalDiscount: 0, payments: [{ method: 'CASH', amount: 30_000 }], customer: null, document: 'NONE' });
    await expect(pos.closeSession({ counted: { bills: {}, coins: {} }, countedOther: {}, forceWithPending: false })).rejects.toThrow(/sin sincronizar/);
    const closed = await pos.closeSession({ counted: { bills: { '20000': 1, '10000': 1 }, coins: {} }, countedOther: {}, forceWithPending: true });
    expect(closed?.closeLocal?.cashDifference).toBe(0);
    const closeOp = (await listPosOps()).find((o) => o.kind === 'closeSession')!;
    expect(closeOp.payload).toMatchObject({ forceWithPending: true });
    expect(pos.session).toBeNull();
  });

  it('cerrar sesión borra todos los datos del POS (y conserva el deviceId de la instalación)', async () => {
    const pos = usePosStore();
    network.simulatedOffline = true;
    await pos.init();
    const deviceId = await getDeviceId();
    // El conteo viene de un ref de Vue (proxy reactivo): debe guardarse igual en IndexedDB.
    await pos.openSession({ register, openingFloat: 10_000, openingCount: reactive({ bills: { '10000': 1 }, coins: {} }) });
    expect((await (await getDb()).get('posSessions', pos.session!.clientId))!.openingCount).toEqual({ bills: { '10000': 1 }, coins: {} });
    await pos.checkout({ lines: [line()], globalDiscount: 0, payments: [{ method: 'CASH', amount: 30_000 }], customer: null, document: 'NONE' });
    const db = await getDb();
    await db.put('posCatalog', { locationId: register.locationId, savedAt: 1, version: 1, generatedAt: '', location: null, categories: [], products: [], settings: { discountSupervisorPct: 10, defaultDocument: 'POS', einvoicingReady: false, receiptFooter: null } });
    await db.put('posCustomers', { id: 'c', name: 'Ana', phone: null, document: null, email: null, search: 'ana' });
    await setMeta('pos:registers', [register]);

    await useAuthStore().logout();

    for (const store of ['posOps', 'posSessions', 'posSales', 'posMovements', 'posCatalog', 'posCustomers', 'meta'] as const) {
      expect(await db.count(store), store).toBe(0);
    }
    expect(pos.session).toBeNull();
    expect(pos.ops).toEqual([]);
    expect(await getDeviceId()).toBe(deviceId);
  });
});

vi.mock('@/lib/auth-api', () => ({ authApi: { logout: vi.fn(async () => undefined) } }));
