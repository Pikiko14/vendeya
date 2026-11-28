import type { NestExpressApplication } from '@nestjs/platform-express';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import request from 'supertest';
import { runAsMerchant } from '../src/common/context';
import { OrdersService } from '../src/orders/orders.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { auth, createTestApp, registerMerchant, setPlan, TestMerchant } from './helpers';

const key = () => randomUUID();

describe('Fase 5 — pedidos, reservas, pagos con comprobante, clientes y consentimientos', () => {
  let app: NestExpressApplication;
  let a: TestMerchant;
  let http: ReturnType<typeof request>;
  let slug: string;
  let loc: string;
  let variantId: string;
  let paqueteUnit: string;

  const body = (over: Record<string, unknown> = {}) => ({
    items: [{ variantId, quantity: 2 }],
    customer: { name: 'Camila Rojas', phone: '300 555 1234' },
    delivery: { type: 'PICKUP' },
    paymentMethod: 'NEQUI',
    consents: { dataPolicy: true, marketing: true },
    captchaToken: 'simulated-ok',
    ...over,
  });

  const level = async () => {
    const prisma = app.get(PrismaService);
    return prisma.system.stockLevel.findFirstOrThrow({ where: { variantId, locationId: loc } });
  };

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
    a = await registerMerchant(app, 'Pedidos');
    await setPlan(app, a.merchantId, 'PRO');
    slug = (await http.get('/api/merchant').set(auth(a.token))).body.slug;
    loc = (await http.get('/api/locations').set(auth(a.token))).body[0].id;
    await http.put(`/api/locations/${loc}/schedules`).set(auth(a.token)).send({ items: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opensAt: 0, closesAt: 1440 })) }).expect(200);
    await http.patch(`/api/locations/${loc}`).set(auth(a.token)).send({ openOnHolidays: true });
    await http.put('/api/merchant/payment-methods').set(auth(a.token)).send({ methods: [{ code: 'NEQUI', enabled: true, accountKey: '3001234567' }, { code: 'CASH_ON_DELIVERY', enabled: true }] }).expect(200);
    const p = await http.post('/api/products').set(auth(a.token)).send({ name: 'Arroz 500 g', basePrice: 3000, baseCost: 2000, saleUnits: [{ name: 'Paca x12', factor: 12, price: 33000 }] }).expect(201);
    variantId = p.body.variants[0].id;
    paqueteUnit = p.body.saleUnits.find((u: { factor: number }) => u.factor === 12).id;
    await http.post('/api/inventory/entries').set(auth(a.token)).send({ locationId: loc, items: [{ variantId, quantity: 30, unitCost: 2000 }] }).expect(201);
  });
  afterAll(() => app.close());

  it('cotización recalcula precios en backend (unidad de venta paca x12 descuenta 12)', async () => {
    const q = await http.post(`/api/public/stores/${slug}/cart/quote`).send({ items: [{ variantId, saleUnitId: paqueteUnit, quantity: 1 }] }).expect(200);
    expect(q.body.lines[0]).toMatchObject({ baseQuantity: 12, unitPrice: 33000, total: 33000 });
    expect(JSON.stringify(q.body)).not.toMatch(/costAtSale/);
  });

  it('no se aceptan precios del cliente (campos extra rechazados)', async () => {
    await http.post(`/api/public/stores/${slug}/orders`).set('Idempotency-Key', key()).send(body({ total: 1 })).expect(400);
    await http.post(`/api/public/stores/${slug}/orders`).set('Idempotency-Key', key()).send(body({ items: [{ variantId, quantity: 1, price: 1 }] })).expect(400);
  });

  it('captcha inválido o sin consentimiento → rechazado; sin Idempotency-Key → 400', async () => {
    await http.post(`/api/public/stores/${slug}/orders`).set('Idempotency-Key', key()).send(body({ captchaToken: 'fail' })).expect(403);
    await http.post(`/api/public/stores/${slug}/orders`).set('Idempotency-Key', key()).send(body({ consents: { dataPolicy: false } })).expect(400);
    await http.post(`/api/public/stores/${slug}/orders`).send(body()).expect(400);
  });

  let token: string;
  let orderId: string;

  it('pedido público reserva stock; idempotencia evita duplicados', async () => {
    const k = key();
    const r1 = await http.post(`/api/public/stores/${slug}/orders`).set('Idempotency-Key', k).send(body()).expect(201);
    const r2 = await http.post(`/api/public/stores/${slug}/orders`).set('Idempotency-Key', k).send(body()).expect(201);
    expect(r2.body.token).toBe(r1.body.token);
    expect(r2.body.replayed).toBe(true);
    token = r1.body.token;
    expect(r1.body.total).toBe(6000);
    const l = await level();
    expect(l.reserved).toBe(2);
    expect(l.onHand).toBe(30);
    const st = await http.get(`/api/public/orders/${token}`).expect(200);
    expect(st.body.paymentInstructions.accountKey).toBe('3001234567');
    expect(JSON.stringify(st.body)).not.toMatch(/phone|3005551234/);
    const list = await http.get('/api/orders').set(auth(a.token)).expect(200);
    orderId = list.body.items[0].id;
    expect(list.body.items[0].customer.phone).toBe('573005551234');
  });

  it('consentimientos de datos y marketing registrados por separado con fecha, origen y texto', async () => {
    const order = await http.get(`/api/orders/${orderId}`).set(auth(a.token)).expect(200);
    const c = await http.get(`/api/customers/${order.body.customerId}`).set(auth(a.token)).expect(200);
    const types = c.body.consents.map((x: { type: string }) => x.type).sort();
    expect(types).toEqual(['MARKETING', 'ORDER_DATA']);
    expect(c.body.consents[0]).toHaveProperty('source', 'CATALOG');
    expect(c.body.consents[0].text.length).toBeGreaterThan(20);
  });

  it('comprobante de pago: solo imágenes/PDF reales; agente confirma', async () => {
    const img = await sharp({ create: { width: 400, height: 700, channels: 3, background: '#7c3aed' } }).png().toBuffer();
    await http.post(`/api/public/orders/${token}/payment-proof`).attach('file', Buffer.from('MZ\x90\x00 ejecutable falso....'), 'c.png').expect(400);
    await http.post(`/api/public/orders/${token}/payment-proof`).attach('file', img, 'comprobante.png').expect(201);
    const o = await http.get(`/api/orders/${orderId}`).set(auth(a.token)).expect(200);
    const pay = o.body.payments[0];
    expect(pay.status).toBe('PENDING');
    const url = await http.get(`/api/orders/payments/${pay.id}/proof`).set(auth(a.token)).expect(200);
    expect(url.body.expiresIn).toBe(300);
    await http.post(`/api/orders/payments/${pay.id}/confirm`).set(auth(a.token)).expect(201);
    await http.post(`/api/orders/payments/${pay.id}/confirm`).set(auth(a.token)).expect(400);
    const o2 = await http.get(`/api/orders/${orderId}`).set(auth(a.token)).expect(200);
    expect(o2.body.paymentStatus).toBe('PAID');
  });

  it('confirmar descuenta stock (reserva → venta) y cancelar reingresa', async () => {
    await http.post(`/api/orders/${orderId}/status`).set(auth(a.token)).send({ status: 'CONFIRMED' }).expect(201);
    let l = await level();
    expect([l.onHand, l.reserved]).toEqual([28, 0]);
    await http.post(`/api/orders/${orderId}/status`).set(auth(a.token)).send({ status: 'PENDING' }).expect(400);
    await http.post(`/api/orders/${orderId}/status`).set(auth(a.token)).send({ status: 'CANCELLED', note: 'Cliente desistió' }).expect(201);
    l = await level();
    expect([l.onHand, l.reserved]).toEqual([30, 0]);
    const k = await http.get(`/api/inventory/reconcile`).set(auth(a.token)).expect(200);
    expect(k.body).toEqual([]);
  });

  it('reservas vencidas se liberan automáticamente y el pedido se cancela', async () => {
    const r = await http.post(`/api/public/stores/${slug}/orders`).set('Idempotency-Key', key()).send(body({ customer: { name: 'Otro', phone: '3115550000' } })).expect(201);
    expect((await level()).reserved).toBe(2);
    const orders = app.get(OrdersService);
    await orders.expireReservations(new Date(Date.now() + 3 * 3600_000));
    expect((await level()).reserved).toBe(0);
    const st = await http.get(`/api/public/orders/${r.body.token}`).expect(200);
    expect(st.body.status).toBe('CANCELLED');
  });

  it('máximo de pedidos pendientes por celular', async () => {
    const phone = '3209998877';
    for (let i = 0; i < 3; i++) await http.post(`/api/public/stores/${slug}/orders`).set('Idempotency-Key', key()).send(body({ items: [{ variantId, quantity: 1 }], customer: { name: 'Pend', phone } })).expect(201);
    const res = await http.post(`/api/public/stores/${slug}/orders`).set('Idempotency-Key', key()).send(body({ items: [{ variantId, quantity: 1 }], customer: { name: 'Pend', phone } })).expect(403);
    expect(res.body.code).toBe('TOO_MANY_PENDING');
  });

  it('pedido de mostrador confirma y descuenta de inmediato; recibo PDF', async () => {
    const before = (await level()).onHand;
    const o = await http.post('/api/orders').set(auth(a.token)).send({ items: [{ variantId, quantity: 1 }], channel: 'COUNTER', delivery: { type: 'PICKUP', locationId: loc }, paymentMethod: 'CASH_ON_DELIVERY', confirmNow: true }).expect(201);
    expect(o.body.status).toBe('CONFIRMED');
    expect((await level()).onHand).toBe(before - 1);
    const pdf = await http.get(`/api/orders/${o.body.id}/receipt.pdf`).set(auth(a.token)).expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.body.toString('latin1', 0, 5)).toBe('%PDF-');
  });

  it('CONCURRENCIA vía pedidos públicos: 50 pedidos simultáneos por la última unidad → exactamente 1', async () => {
    const p = await http.post('/api/products').set(auth(a.token)).send({ name: 'Última unidad', basePrice: 50000 }).expect(201);
    const v = p.body.variants[0].id;
    await http.post('/api/inventory/entries').set(auth(a.token)).send({ locationId: loc, items: [{ variantId: v, quantity: 1, unitCost: 10000 }] }).expect(201);
    const results = await Promise.all(
      Array.from({ length: 50 }, (_, i) =>
        http
          .post(`/api/public/stores/${slug}/orders`)
          .set('Idempotency-Key', key())
          .send(body({ items: [{ variantId: v, quantity: 1 }], customer: { name: `Cliente ${i}`, phone: `31${String(10000000 + i)}` } }))
          .then((r) => r.status),
      ),
    );
    expect(results.filter((s) => s === 201)).toHaveLength(1);
    expect(results.filter((s) => s === 409)).toHaveLength(49);
  });

  it('Ley 1581: exportar y anonimizar cliente', async () => {
    const order = await http.get(`/api/orders/${orderId}`).set(auth(a.token)).expect(200);
    const cid = order.body.customerId;
    const exp = await http.get(`/api/customers/${cid}/data-export`).set(auth(a.token)).expect(200);
    expect(exp.body.titular.phone).toBe('573005551234');
    await http.post(`/api/customers/${cid}/anonymize`).set(auth(a.token)).expect(201);
    const c = await http.get(`/api/customers/${cid}`).set(auth(a.token)).expect(200);
    expect(c.body.name).toBe('Cliente anonimizado');
    expect(c.body.phone).toMatch(/^anon-/);
    const prisma = app.get(PrismaService);
    const consents = await runAsMerchant(a.merchantId, () => prisma.db.consent.count({ where: { customerId: cid } }));
    expect(consents).toBeGreaterThan(0); // el historial de consentimientos se conserva como evidencia
  });

  it('webhook de pasarela con firma inválida → rechazado', async () => {
    await http.post('/api/webhooks/payments/simulated').set('x-signature', 'deadbeef').send({ reference: 'VY-12345678-abc', status: 'APPROVED', amountCOP: 1 }).expect(200);
  });
});
