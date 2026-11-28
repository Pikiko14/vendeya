import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { runAsMerchant } from '../src/common/context';
import { StockEngine } from '../src/inventory/stock.engine';
import { PrismaService } from '../src/prisma/prisma.service';
import { auth, createTestApp, registerMerchant, setPlan, TestMerchant } from './helpers';

describe('Fase 3 — inventario: stock por sede, kardex, entradas, ajustes, traslados, conteos', () => {
  let app: NestExpressApplication;
  let a: TestMerchant;
  let http: ReturnType<typeof request>;
  let loc1: string;
  let loc2: string;
  let variantId: string;

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
    a = await registerMerchant(app, 'Surtidor');
    await setPlan(app, a.merchantId, 'PRO');
    loc1 = (await http.get('/api/locations').set(auth(a.token))).body[0].id;
    loc2 = (await http.post('/api/locations').set(auth(a.token)).send({ name: 'Bodega 2', type: 'WAREHOUSE' })).body.id;
    const p = await http.post('/api/products').set(auth(a.token)).send({ name: 'Arroz Diana 500g', basePrice: 3200 }).expect(201);
    variantId = p.body.variants[0].id;
  });
  afterAll(() => app.close());

  it('entrada por compra con costo promedio ponderado y kardex', async () => {
    await http.post('/api/inventory/entries').set(auth(a.token)).send({ locationId: loc1, items: [{ variantId, quantity: 10, unitCost: 2000 }] }).expect(201);
    await http.post('/api/inventory/entries').set(auth(a.token)).send({ locationId: loc1, items: [{ variantId, quantity: 10, unitCost: 3000 }] }).expect(201);
    const stock = await http.get(`/api/inventory/stock?locationId=${loc1}`).set(auth(a.token)).expect(200);
    const level = stock.body.items.find((i: { variantId: string }) => i.variantId === variantId);
    expect(level.onHand).toBe(20);
    expect(level.avgCost).toBe(2500);
    const k = await http.get(`/api/inventory/movements?variantId=${variantId}`).set(auth(a.token)).expect(200);
    expect(k.body.items).toHaveLength(2);
    expect(k.body.items[0].balanceAfter).toBe(20);
  });

  it('el kardex es inmutable', async () => {
    const prisma = app.get(PrismaService);
    await expect(prisma.system.$executeRaw`UPDATE "InventoryMovement" SET quantity = 999`).rejects.toThrow();
  });

  it('ajuste negativo no puede dejar stock bajo cero', async () => {
    const res = await http
      .post('/api/inventory/adjustments')
      .set(auth(a.token))
      .send({ locationId: loc1, variantId, quantity: -500, type: 'WASTE', reason: 'Prueba de merma' })
      .expect(409);
    expect(res.body.code).toBe('INSUFFICIENT_STOCK');
    await http.post('/api/inventory/adjustments').set(auth(a.token)).send({ locationId: loc1, variantId, quantity: -2, type: 'WASTE', reason: 'Bolsa rota' }).expect(201);
  });

  it('traslado: sale del origen (en tránsito) y entra al destino al recibir', async () => {
    const t = await http.post('/api/inventory/transfers').set(auth(a.token)).send({ fromLocationId: loc1, toLocationId: loc2, items: [{ variantId, quantity: 5 }] }).expect(201);
    expect(t.body.status).toBe('IN_TRANSIT');
    await http.post(`/api/inventory/transfers/${t.body.id}/receive`).set(auth(a.token)).expect(201);
    await http.post(`/api/inventory/transfers/${t.body.id}/receive`).set(auth(a.token)).expect(400);
    const s2 = await http.get(`/api/inventory/stock?locationId=${loc2}`).set(auth(a.token)).expect(200);
    expect(s2.body.items.find((i: { variantId: string }) => i.variantId === variantId).onHand).toBe(5);
    expect(s2.body.items.find((i: { variantId: string }) => i.variantId === variantId).avgCost).toBe(2500);
  });

  it('conteo físico genera ajustes por diferencias', async () => {
    const c = await http.post('/api/inventory/counts').set(auth(a.token)).send({ locationId: loc1 }).expect(201);
    expect(c.body.items[0].expected).toBe(13);
    await http.put(`/api/inventory/counts/${c.body.id}/items`).set(auth(a.token)).send({ items: [{ variantId, counted: 11 }] }).expect(200);
    const closed = await http.post(`/api/inventory/counts/${c.body.id}/close`).set(auth(a.token)).expect(201);
    expect(closed.body.adjustments).toHaveLength(1);
    const s = await http.get(`/api/inventory/stock?locationId=${loc1}`).set(auth(a.token));
    expect(s.body.items.find((i: { variantId: string }) => i.variantId === variantId).onHand).toBe(11);
  });

  it('conciliación nocturna: stock = suma del kardex', async () => {
    const r = await http.get('/api/inventory/reconcile').set(auth(a.token)).expect(200);
    expect(r.body).toEqual([]);
  });

  it('alertas de stock mínimo con sugerencia de reposición', async () => {
    await http.put(`/api/inventory/stock/${variantId}/${loc2}/min`).set(auth(a.token)).send({ minStock: 10 }).expect(200);
    const al = await http.get('/api/inventory/alerts').set(auth(a.token)).expect(200);
    const row = al.body.find((x: { locationId: string }) => x.locationId === loc2);
    expect(row.status).toBe('LOW');
    expect(row.suggestedReorder).toBeGreaterThan(0);
  });

  it('traslados y conteos bloqueados en plan Gratis', async () => {
    const free = await registerMerchant(app, 'Libre');
    const res = await http.get('/api/inventory/transfers').set(auth(free.token)).expect(403);
    expect(res.body.code).toBe('PLAN_FEATURE_REQUIRED');
    await http.get('/api/inventory/counts').set(auth(free.token)).expect(403);
  });

  it('CONCURRENCIA: 50 compras simultáneas de la última unidad → exactamente 1 éxito', async () => {
    const p = await http.post('/api/products').set(auth(a.token)).send({ name: 'Edición limitada', basePrice: 99000 }).expect(201);
    const v = p.body.variants[0].id;
    await http.post('/api/inventory/entries').set(auth(a.token)).send({ locationId: loc1, items: [{ variantId: v, quantity: 1, unitCost: 50000 }] }).expect(201);
    const prisma = app.get(PrismaService);
    const engine = app.get(StockEngine);
    const attempts = Array.from({ length: 50 }, () =>
      runAsMerchant(a.merchantId, () =>
        prisma.tx(async (tx) => {
          await engine.reserve(tx, v, loc1, 1);
          return true;
        }),
      ).then(
        () => 'ok',
        () => 'fail',
      ),
    );
    const results = await Promise.all(attempts);
    expect(results.filter((r) => r === 'ok')).toHaveLength(1);
    expect(results.filter((r) => r === 'fail')).toHaveLength(49);
    const level = await prisma.system.stockLevel.findFirstOrThrow({ where: { variantId: v, locationId: loc1 } });
    expect(level.reserved).toBe(1);
    expect(level.onHand).toBe(1);
  });
});
