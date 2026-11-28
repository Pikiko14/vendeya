import type { NestExpressApplication } from '@nestjs/platform-express';
import sharp from 'sharp';
import request from 'supertest';
import { AiGatewayService } from '../src/ai/ai-gateway.service';
import { SimulatedProvider } from '../src/ai/ai.port';
import { runAsMerchant } from '../src/common/context';
import { PrismaService } from '../src/prisma/prisma.service';
import { auth, createTestApp, registerMerchant, setPlan, TestMerchant } from './helpers';
import { buildCatalog } from './catalog-fixture';

describe('Fase 7.2 — IA avanzada solo en Distribuidor (pasarela, créditos, caché, guard)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let dist: TestMerchant;
  let pro: TestMerchant;
  let emp: TestMerchant;
  let free: TestMerchant;

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
    [dist, pro, emp, free] = [await registerMerchant(app, 'Dist'), await registerMerchant(app, 'Pro'), await registerMerchant(app, 'Emp'), await registerMerchant(app, 'Free')];
    await setPlan(app, dist.merchantId, 'DISTRIBUTOR');
    await setPlan(app, pro.merchantId, 'PRO');
    await setPlan(app, emp.merchantId, 'ENTREPRENEUR');
    await app.get(AiGatewayService).grant(dist.merchantId, 20, 'MONTHLY_GRANT', 'test');
    await buildCatalog(http, pro, app);
    await buildCatalog(http, dist, app);
  });
  afterAll(() => app.close());

  it('GUARD DE IA: Gratis, Emprendedor y Pro nunca llegan al proveedor de IA', async () => {
    const before = SimulatedProvider.calls;
    const img = await sharp({ create: { width: 50, height: 50, channels: 3, background: '#000' } }).jpeg().toBuffer();
    for (const m of [free, emp, pro]) {
      const r = await http.post('/api/ai/marketing-copy').set(auth(m.token)).send({ goal: 'Promo de fin de semana', channel: 'whatsapp' }).expect(403);
      expect(r.body.code).toBe('PLAN_FEATURE_REQUIRED');
      await http.post('/api/ai/order-from-text').set(auth(m.token)).send({ text: 'mandame 3 pacas de arroz' }).expect(403);
      await http.post('/api/ai/product-from-photo').set(auth(m.token)).attach('file', img, 'p.jpg').expect(403);
      const st = await http.get('/api/ai/status').set(auth(m.token)).expect(200);
      expect(st.body).toMatchObject({ allowed: false, upgradeTo: 'DISTRIBUTOR' });
      // Segunda barrera: aun saltándose el HTTP, la pasarela lo impide.
      await expect(runAsMerchant(m.merchantId, () => app.get(AiGatewayService).assertAllowed('bot'))).rejects.toMatchObject({ response: { code: 'AI_NOT_ALLOWED' } });
    }
    // El bot de Pro con mensajes no entendidos usa solo reglas (sin IA).
    await http.post('/api/assistant/simulate').set(auth(pro.token)).send({ text: 'mmm algo raro que no existe zzz', reset: true }).expect(201);
    expect(SimulatedProvider.calls).toBe(before);
  });

  it('Distribuidor: textos de marketing, créditos descontados solo si hay éxito, uso registrado y caché', async () => {
    const before = await http.get('/api/ai/status').set(auth(dist.token)).expect(200);
    expect(before.body.balance).toBe(20);
    const r1 = await http.post('/api/ai/marketing-copy').set(auth(dist.token)).send({ goal: 'Lanzamiento de café de origen', channel: 'instagram' }).expect(201);
    expect(r1.body.texts.length).toBeGreaterThan(0);
    const after = await http.get('/api/ai/status').set(auth(dist.token)).expect(200);
    expect(after.body.balance).toBe(17); // marketing = 3 créditos
    const calls = SimulatedProvider.calls;
    await http.post('/api/ai/marketing-copy').set(auth(dist.token)).send({ goal: 'Lanzamiento de café de origen', channel: 'instagram' }).expect(201);
    expect(SimulatedProvider.calls).toBe(calls); // caché exacta: sin llamada ni cobro
    expect((await http.get('/api/ai/status').set(auth(dist.token))).body.balance).toBe(17);
    const usage = await http.get('/api/ai/usage').set(auth(dist.token)).expect(200);
    expect(usage.body.items.some((u: { cacheHit: string | null }) => u.cacheHit === 'EXACT')).toBe(true);
    expect(usage.body.items[usage.body.items.length - 1]).toMatchObject({ feature: 'marketing', model: 'claude-sonnet-5-5', success: true });
  });

  it('lectura de comprobante: si coincide se confirma; si no, va a revisión humana', async () => {
    const slug = (await http.get('/api/merchant').set(auth(dist.token))).body.slug;
    const prod = (await http.get('/api/products?q=bandeja').set(auth(dist.token))).body.items[0];
    const order = await http
      .post(`/api/public/stores/${slug}/orders`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ items: [{ variantId: prod.variants[0].id, quantity: 1 }], customer: { name: 'Ana', phone: '3001231234' }, delivery: { type: 'PICKUP' }, paymentMethod: 'NEQUI', consents: { dataPolicy: true }, captchaToken: 'ok' })
      .expect(201);
    const img = await sharp({ create: { width: 300, height: 500, channels: 3, background: '#7c3aed' } }).png().toBuffer();
    await http.post(`/api/public/orders/${order.body.token}/payment-proof`).attach('file', img, 'c.png').expect(201);
    const o = (await http.get('/api/orders').set(auth(dist.token))).body.items[0];
    const detail = (await http.get(`/api/orders/${o.id}`).set(auth(dist.token))).body;
    const payId = detail.payments[0].id;
    const bad = await http.post(`/api/ai/receipts/${payId}`).set(auth(dist.token)).send({ hint: 'Nequi monto: $10.000 ref: M123' }).expect(201);
    expect(bad.body.result).toBe('REVIEW');
    // Nuevo comprobante con el monto correcto
    await http.post(`/api/public/orders/${order.body.token}/payment-proof`).attach('file', img, 'c2.png').expect(201);
    const pays = (await http.get(`/api/orders/${o.id}`).set(auth(dist.token))).body.payments;
    const ok = await http.post(`/api/ai/receipts/${pays[1].id}`).set(auth(dist.token)).send({ hint: `Nequi monto: $${String(detail.total).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} ref: M456` }).expect(201);
    expect(ok.body.result).toBe('CONFIRMED');
  });

  it('sin créditos: la IA se bloquea y existe el flujo manual', async () => {
    const prisma = app.get(PrismaService);
    await runAsMerchant(dist.merchantId, () => app.get(AiGatewayService).charge(0, 'noop'));
    const bal = await runAsMerchant(dist.merchantId, () => app.get(AiGatewayService).balance());
    await prisma.system.creditLedger.create({ data: { merchantId: dist.merchantId, delta: -bal, reason: 'USAGE', reference: 'test', balanceAfter: 0 } });
    const r = await http.post('/api/ai/marketing-copy').set(auth(dist.token)).send({ goal: 'Otra promo distinta', channel: 'whatsapp' }).expect(403);
    expect(r.body.code).toBe('AI_NOT_ALLOWED');
  });

  it('el bot de Distribuidor usa la IA solo cuando las reglas no entienden', async () => {
    await app.get(AiGatewayService).grant(dist.merchantId, 50, 'PURCHASE', 'test');
    const before = SimulatedProvider.calls;
    await http.post('/api/assistant/simulate').set(auth(dist.token)).send({ text: 'a como esta el arroz diana', reset: true }).expect(201);
    expect(SimulatedProvider.calls).toBe(before); // resuelto por reglas
    const r = await http.post('/api/assistant/simulate').set(auth(dist.token)).send({ text: 'algo para el desayuno de mis hijos que no sea muy dulce' }).expect(201);
    expect(SimulatedProvider.calls).toBeGreaterThan(before);
    expect(r.body.replies[0].text.length).toBeGreaterThan(5);
  });
});
