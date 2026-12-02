import type { NestExpressApplication } from '@nestjs/platform-express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { auth, createTestApp, registerMerchant, setPlan, TestMerchant } from './helpers';

/** POS: no se vende más del stock disponible (salvo bajo pedido, sobreventa sin conexión o permiso explícito). */
describe('POS — control de stock', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let prisma: PrismaService;
  let m: TestMerchant;
  let loc: string;
  let vLast: string; // stock 1
  let vBox: string; // stock 30 unidades; unidad "Caja x24"
  let boxUnit: string;
  let vOnDemand: string; // bajo pedido, stock 0
  let s1: string;
  let s2: string;

  const sale = (session: string, lines: Array<Record<string, unknown>>, total: number, over: Record<string, unknown> = {}) => ({
    clientId: randomUUID(),
    sessionClientId: session,
    provisionalNumber: 'C1-000001',
    createdAt: new Date().toISOString(),
    lines,
    payments: [{ method: 'CASH', amount: total }],
    document: 'NONE',
    ...over,
  });
  const available = async (variantId: string) => {
    const l = await prisma.system.stockLevel.findFirst({ where: { variantId, locationId: loc } });
    return l ? l.onHand - l.reserved : 0;
  };

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
    prisma = app.get(PrismaService);
    m = await registerMerchant(app, 'POS Stock');
    await setPlan(app, m.merchantId, 'PRO');
    loc = (await http.get('/api/locations').set(auth(m.token))).body[0].id;
    vLast = (await http.post('/api/products').set(auth(m.token)).send({ name: 'Última unidad', basePrice: 10000, taxCode: 'EXCLUIDO' }).expect(201)).body.variants[0].id;
    const box = (await http.post('/api/products').set(auth(m.token)).send({ name: 'Gaseosa', basePrice: 2000, taxCode: 'EXCLUIDO', saleUnits: [{ name: 'Caja x24', factor: 24, price: 45000 }] }).expect(201)).body;
    vBox = box.variants[0].id;
    boxUnit = box.saleUnits.find((u: { name: string }) => u.name === 'Caja x24').id;
    vOnDemand = (await http.post('/api/products').set(auth(m.token)).send({ name: 'Torta por encargo', basePrice: 50000, taxCode: 'EXCLUIDO', status: 'ON_DEMAND' }).expect(201)).body.variants[0].id;
    await http.post('/api/inventory/entries').set(auth(m.token)).send({ locationId: loc, items: [{ variantId: vLast, quantity: 1, unitCost: 5000 }, { variantId: vBox, quantity: 30, unitCost: 1000 }] }).expect(201);
    const r1 = (await http.post('/api/pos/registers').set(auth(m.token)).send({ name: 'Caja 1', locationId: loc }).expect(201)).body.id;
    const r2 = (await http.post('/api/pos/registers').set(auth(m.token)).send({ name: 'Caja 2', locationId: loc }).expect(201)).body.id;
    s1 = randomUUID();
    s2 = randomUUID();
    await http.post('/api/pos/sessions/open').set(auth(m.token)).send({ clientId: s1, registerId: r1, openingFloat: 0, openedAt: new Date().toISOString(), deviceId: 'equipo-caja-uno-01' }).expect(201);
    // La misma dueña no puede tener dos turnos en el mismo dispositivo: segundo turno en otro equipo.
    await http.post('/api/pos/sessions/open').set(auth(m.token)).send({ clientId: s2, registerId: r2, openingFloat: 0, openedAt: new Date().toISOString(), deviceId: 'equipo-caja-dos-02' }).expect((r) => {
      if (![201, 409].includes(r.status)) throw new Error(`apertura 2: ${r.status} ${JSON.stringify(r.body)}`);
    });
  });
  afterAll(() => app.close());

  it('rechaza la venta por encima del disponible indicando el producto y cuánto hay (unidad con factor)', async () => {
    const cat = (await http.get(`/api/pos/catalog?locationId=${loc}`).set(auth(m.token)).expect(200)).body;
    const boxPrice = cat.products.find((x: { variantId: string }) => x.variantId === vBox).saleUnits.find((u: { id: string }) => u.id === boxUnit).price as number;
    // 2 cajas × 24 = 48 unidades > 30 disponibles.
    const r = await http.post('/api/pos/sales').set(auth(m.token)).send(sale(s1, [{ variantId: vBox, saleUnitId: boxUnit, quantity: 2, unitPrice: boxPrice }], boxPrice * 2)).expect(409);
    expect(r.body.code).toBe('INSUFFICIENT_STOCK');
    expect(r.body.message).toMatch(/Gaseosa/);
    expect(r.body.message).toMatch(/48/);
    expect(r.body.message).toMatch(/30/);
    expect(await available(vBox)).toBe(30); // nada se descontó
    // 1 caja (24) sí alcanza.
    await http.post('/api/pos/sales').set(auth(m.token)).send(sale(s1, [{ variantId: vBox, saleUnitId: boxUnit, quantity: 1, unitPrice: boxPrice }], boxPrice)).expect(201);
    // El catálogo del POS marca bajo pedido y expone el permiso de sobreventa.
    expect(cat.products.find((x: { variantId: string }) => x.variantId === vOnDemand).onDemand).toBe(true);
    expect(cat.settings.allowOversell).toBe(false);
    // Bolsas plásticas: apagado por defecto (el contador de la caja no aparece).
    expect(cat.settings.plasticBagsEnabled).toBe(false);
    expect(await available(vBox)).toBe(6);
  });

  it('concurrencia: dos cajas venden la última unidad a la vez → solo una lo logra', async () => {
    const session2 = (await prisma.system.cashSession.findFirst({ where: { clientId: s2 } })) ? s2 : s1;
    const results = await Promise.all([
      http.post('/api/pos/sales').set(auth(m.token)).send(sale(s1, [{ variantId: vLast, quantity: 1, unitPrice: 10000 }], 10000)),
      http.post('/api/pos/sales').set(auth(m.token)).send(sale(session2, [{ variantId: vLast, quantity: 1, unitPrice: 10000 }], 10000)),
      http.post('/api/pos/sales').set(auth(m.token)).send(sale(s1, [{ variantId: vLast, quantity: 1, unitPrice: 10000 }], 10000)),
    ]);
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409).every((r) => r.body.code === 'INSUFFICIENT_STOCK')).toBe(true);
    expect(await available(vLast)).toBe(0);
  });

  it('bajo pedido (ON_DEMAND): se vende sin existencias', async () => {
    await http.post('/api/pos/sales').set(auth(m.token)).send(sale(s1, [{ variantId: vOnDemand, quantity: 2, unitPrice: 50000 }], 100000)).expect(201);
  });

  it('sin conexión: la venta no se pierde; queda marcada como sobreventa (kardex + alerta), sin stock negativo', async () => {
    const body = sale(s1, [{ variantId: vLast, quantity: 2, unitPrice: 10000 }], 20000, { offline: true });
    const r = await http.post('/api/pos/sync').set(auth(m.token)).send({ deviceId: 'equipo-caja-uno-01', ops: [{ seq: 1, kind: 'sale', payload: body }] }).expect((res) => {
      if (![200, 201].includes(res.status)) throw new Error(`${res.status} ${JSON.stringify(res.body)}`);
    });
    expect(r.body[0] ?? r.body.results?.[0]).toMatchObject({ ok: true });
    const saved = await prisma.system.posSale.findFirstOrThrow({ where: { clientId: body.clientId } });
    expect(saved.shortage).toBe(true);
    expect(saved.warnings.join(' ')).toMatch(/Sobreventa/);
    expect((await prisma.system.stockLevel.findFirstOrThrow({ where: { variantId: vLast, locationId: loc } })).onHand).toBe(0);
    const k = await prisma.system.inventoryMovement.findFirst({ where: { variantId: vLast, note: { contains: 'SOBREVENTA' } } });
    expect(k).toBeTruthy();
    expect(await prisma.system.securityAlert.count({ where: { merchantId: m.merchantId, type: 'pos.stock_shortage' } })).toBeGreaterThan(0);
  });

  it('permiso "vender sin stock": apagado por defecto; encendido acepta la venta en línea como sobreventa; auditado', async () => {
    expect((await http.get('/api/pos/settings').set(auth(m.token)).expect(200)).body.allowOversell).toBe(false);
    await http.post('/api/pos/sales').set(auth(m.token)).send(sale(s1, [{ variantId: vLast, quantity: 1, unitPrice: 10000 }], 10000)).expect(409);
    await http.patch('/api/pos/settings').set(auth(m.token)).send({ allowOversell: true }).expect(200);
    const ok = await http.post('/api/pos/sales').set(auth(m.token)).send(sale(s1, [{ variantId: vLast, quantity: 1, unitPrice: 10000 }], 10000)).expect(201);
    expect(ok.body.warnings.join(' ')).toMatch(/Sobreventa/);
    expect(await prisma.system.auditLog.count({ where: { merchantId: m.merchantId, action: 'pos.settings' } })).toBeGreaterThan(0);
    await http.patch('/api/pos/settings').set(auth(m.token)).send({ allowOversell: false }).expect(200);
    await http.post('/api/pos/sales').set(auth(m.token)).send(sale(s1, [{ variantId: vLast, quantity: 1, unitPrice: 10000 }], 10000)).expect(409);
  });
});
