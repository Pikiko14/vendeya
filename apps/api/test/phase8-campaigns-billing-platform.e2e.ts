import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import * as argon2 from 'argon2';
import { CampaignsService } from '../src/campaigns/campaigns.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { SimulatedMeta } from '../src/whatsapp/meta.port';
import { auth, createTestApp, registerMerchant, setPlan, TestMerchant } from './helpers';

describe('Fase 8 — campañas, planes y suscripciones, plataforma y reportes', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let pro: TestMerchant;
  let emp: TestMerchant;
  let prisma: PrismaService;
  let channelId: string;
  let templateId: string;

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
    prisma = app.get(PrismaService);
    pro = await registerMerchant(app, 'Campañas');
    emp = await registerMerchant(app, 'Emprende');
    await setPlan(app, pro.merchantId, 'PRO');
    await setPlan(app, emp.merchantId, 'ENTREPRENEUR');
    await prisma.system.user.updateMany({ where: { email: { in: [pro.email, emp.email] } }, data: { emailVerifiedAt: new Date() } });
    const { RedisService } = await import('../src/common/redis.service');
    await app.get(RedisService).delPrefix('principal:');
    const ch = await http.post('/api/whatsapp/cloud/manual').set(auth(pro.token)).send({ phoneNumberId: '1098765432', wabaId: '2233445566', accessToken: 'EAAG-token-de-prueba-largo-123456' }).expect(201);
    channelId = ch.body.id;
    const t = await http.post('/api/whatsapp/templates').set(auth(pro.token)).send({ name: 'promo_fin_semana', category: 'MARKETING', body: 'Hola {{1}}, este fin de semana {{2}}. Escribe SALIR para no recibir más.' }).expect(201);
    templateId = t.body.id;
    await http.post(`/api/whatsapp/templates/${templateId}/submit`).set(auth(pro.token)).expect(201);
    await http.post(`/api/whatsapp/templates/${templateId}/sync`).set(auth(pro.token)).expect(201);
    // 5 clientes: 3 con opt-in de marketing, 1 que luego se dio de baja, 1 sin consentimiento.
    for (let i = 0; i < 5; i++) {
      const c = await prisma.system.customer.create({ data: { merchantId: pro.merchantId, name: `Cliente ${i}`, phone: `57300555000${i}`, tags: ['vip'] } });
      if (i < 4) await prisma.system.consent.create({ data: { merchantId: pro.merchantId, customerId: c.id, type: 'MARKETING', granted: true, source: 'CATALOG', text: 'opt-in' } });
      if (i === 3) await prisma.system.consent.create({ data: { merchantId: pro.merchantId, customerId: c.id, type: 'MARKETING', granted: false, source: 'OPT_OUT', text: 'SALIR' } });
    }
  });
  afterAll(() => app.close());

  const campaign = (over: Record<string, unknown> = {}) => ({ name: 'Promo café', channelId, templateId, segment: { tags: ['vip'] }, variables: { '1': '{nombre}', '2': 'el café tiene 20% de descuento' }, budgetCap: 50_000, ...over });

  it('GUARDS: campañas bloqueadas en Emprendedor y con canales Baileys', async () => {
    const r = await http.post('/api/campaigns/preview').set(auth(emp.token)).send({ tags: ['vip'] }).expect(403);
    expect(r.body.code).toBe('PLAN_FEATURE_REQUIRED');
    const baileys = await prisma.system.channel.create({ data: { merchantId: pro.merchantId, type: 'WHATSAPP', provider: 'BAILEYS', name: 'QR', status: 'CONNECTED' } });
    const r2 = await http.post('/api/campaigns').set(auth(pro.token)).send(campaign({ channelId: baileys.id })).expect(403);
    expect(r2.body.code).toBe('CAMPAIGNS_REQUIRE_CLOUD');
  });

  it('solo destinatarios con opt-in vigente; costo estimado con tarifa COP', async () => {
    const pv = await http.post('/api/campaigns/preview').set(auth(pro.token)).send({ tags: ['vip'] }).expect(201);
    expect(pv.body.recipients).toBe(3);
    expect(pv.body.estimatedCostCOP).toBe(3 * pv.body.tariffCOP);
    expect(pv.body.monthlyLimit).toBe(2000);
    expect(JSON.stringify(pv.body.sample)).not.toMatch(/57300555/);
  });

  it('tope de presupuesto y confirmación con costo reconocido', async () => {
    const c = await http.post('/api/campaigns').set(auth(pro.token)).send(campaign({ budgetCap: 100 })).expect(201);
    await http.post(`/api/campaigns/${c.body.id}/confirm`).set(auth(pro.token)).send({ confirm: true, acknowledgedCost: 0 }).expect(400);
    const r = await http.post(`/api/campaigns/${c.body.id}/confirm`).set(auth(pro.token)).send({ confirm: true, acknowledgedCost: 100_000 }).expect(400);
    expect(r.body.message).toMatch(/tope de presupuesto/);
  });

  it('envío escalonado por cola: solo opt-in, re-verifica bajas y registra resultados', async () => {
    const c = await http.post('/api/campaigns').set(auth(pro.token)).send(campaign()).expect(201);
    const conf = await http.post(`/api/campaigns/${c.body.id}/confirm`).set(auth(pro.token)).send({ confirm: true, acknowledgedCost: 10_000 }).expect(201);
    expect(conf.body.status).toBe('SCHEDULED');
    // Un cliente se da de baja después de confirmar y antes del envío.
    const c0 = await prisma.system.customer.findFirstOrThrow({ where: { merchantId: pro.merchantId, phone: '573005550000' } });
    await prisma.system.consent.create({ data: { merchantId: pro.merchantId, customerId: c0.id, type: 'MARKETING', granted: false, source: 'OPT_OUT', text: 'SALIR' } });
    const before = SimulatedMeta.outbox.length;
    const more = await app.get(CampaignsService).sendBatch(pro.merchantId, c.body.id, 2);
    expect(more).toBe(true);
    await app.get(CampaignsService).sendBatch(pro.merchantId, c.body.id, 2);
    const sent = SimulatedMeta.outbox.slice(before).filter((m) => m.kind === 'template');
    expect(sent).toHaveLength(2);
    expect(sent.map((s) => s.to)).not.toContain('573005550000');
    expect((sent[0].payload as { variables: string[] }).variables[0]).toMatch(/^Cliente$/);
    const res = await http.get(`/api/campaigns/${c.body.id}/results`).set(auth(pro.token)).expect(200);
    expect(res.body).toMatchObject({ sent: 2, optedOut: 1, pending: 0 });
    expect(res.body.campaign.status).toBe('SENT');
    const usage = await http.get('/api/whatsapp/usage').set(auth(pro.token)).expect(200);
    expect(usage.body.channels.find((x: { id: string }) => x.id === channelId).templatesMarketing).toBe(2);
  });

  it('límite mensual del plan (Pro: 2.000 destinatarios)', async () => {
    await prisma.system.plan.update({ where: { code: 'PRO' }, data: { campaignRecipientsMonthly: 3 } });
    await app.get((await import('../src/common/redis.service')).RedisService).del(`plan:${pro.merchantId}`);
    const c = await http.post('/api/campaigns').set(auth(pro.token)).send(campaign({ name: 'Otra' })).expect(201);
    const r = await http.post(`/api/campaigns/${c.body.id}/confirm`).set(auth(pro.token)).send({ confirm: true, acknowledgedCost: 10_000 }).expect(403);
    expect(r.body.code).toBe('PLAN_LIMIT_REACHED');
    await prisma.system.plan.update({ where: { code: 'PRO' }, data: { campaignRecipientsMonthly: 2000 } });
  });

  it('suscripción: checkout + pago (simulado) cambia el plan; anual = 2 meses gratis; Distribuidor recibe créditos IA', async () => {
    const plans = await http.get('/api/billing/plans').expect(200);
    const dist = plans.body.find((p: { code: string }) => p.code === 'DISTRIBUTOR');
    expect(dist.priceYearly).toBe(dist.priceMonthly * 10);
    const co = await http.post('/api/billing/checkout').set(auth(emp.token)).send({ planCode: 'DISTRIBUTOR', cycle: 'YEARLY' }).expect(201);
    expect(co.body.amount).toBe(dist.priceYearly);
    await http.post('/api/billing/simulate-payment').set(auth(emp.token)).send({ reference: co.body.reference }).expect(201);
    await http.post('/api/billing/simulate-payment').set(auth(emp.token)).send({ reference: co.body.reference }).expect(201); // idempotente
    const me = await http.get('/api/auth/me').set(auth(emp.token)).expect(200);
    expect(me.body.plan.code).toBe('DISTRIBUTOR');
    const ai = await http.get('/api/ai/status').set(auth(emp.token)).expect(200);
    expect(ai.body.balance).toBe(1000);
    const sub = await http.get('/api/billing/subscription').set(auth(emp.token)).expect(200);
    expect(sub.body.subscription.billingCycle).toBe('YEARLY');
  });

  it('panel de plataforma: solo superadmin; suspender comercio bloquea su acceso; tarifas validadas', async () => {
    await http.get('/api/platform/metrics').set(auth(pro.token)).expect(403);
    await prisma.system.user.create({ data: { email: 'root@vendeya.test', name: 'Root', passwordHash: await argon2.hash('RootSegura1234', { type: argon2.argon2id }), isPlatformAdmin: true, emailVerifiedAt: new Date() } });
    const login = await http.post('/api/auth/login').send({ email: 'root@vendeya.test', password: 'RootSegura1234' }).expect(200);
    const admin = login.body.accessToken;
    const m = await http.get('/api/platform/metrics').set(auth(admin)).expect(200);
    expect(m.body.merchants).toBeGreaterThan(1);
    expect(m.body.mrrCOP).toBeGreaterThan(0);
    await http.patch(`/api/platform/merchants/${pro.merchantId}/status`).set(auth(admin)).send({ status: 'SUSPENDED', reason: 'Prueba de soporte' }).expect(200);
    const blocked = await http.get('/api/products').set(auth(pro.token)).expect(403);
    expect(blocked.body.code).toBe('MERCHANT_SUSPENDED');
    const slug = (await prisma.system.merchant.findUniqueOrThrow({ where: { id: pro.merchantId } })).slug;
    await http.get(`/api/public/stores/${slug}`).expect(404);
    await http.patch(`/api/platform/merchants/${pro.merchantId}/status`).set(auth(admin)).send({ status: 'ACTIVE' }).expect(200);
    await http.get('/api/products').set(auth(pro.token)).expect(200);
    await http.put('/api/platform/settings/waTariffs').set(auth(admin)).send({ value: { marketingCOP: -5 } }).expect(400);
    await http.put('/api/platform/settings/waTariffs').set(auth(admin)).send({ value: { marketingCOP: 120, utilityCOP: 30, serviceCOP: 0, freeServicePerMonth: 1000 } }).expect(200);
    const pv = await http.post('/api/campaigns/preview').set(auth(pro.token)).send({ tags: ['vip'] }).expect(201);
    expect(pv.body.tariffCOP).toBe(120);
  });

  it('reportes: venta de mostrador aparece en el tablero y en ventas por canal', async () => {
    const loc = (await http.get('/api/locations').set(auth(pro.token))).body[0].id;
    const p = await http.post('/api/products').set(auth(pro.token)).send({ name: 'Café Premium', basePrice: 20000, baseCost: 12000 }).expect(201);
    await http.post('/api/inventory/entries').set(auth(pro.token)).send({ locationId: loc, items: [{ variantId: p.body.variants[0].id, quantity: 10, unitCost: 12000 }] }).expect(201);
    await http.post('/api/orders').set(auth(pro.token)).send({ items: [{ variantId: p.body.variants[0].id, quantity: 2 }], channel: 'COUNTER', delivery: { type: 'PICKUP', locationId: loc }, confirmNow: true }).expect(201);
    const d = await http.get('/api/reports/dashboard').set(auth(pro.token)).expect(200);
    expect(d.body.salesToday).toBe(40000);
    const byChannel = await http.get('/api/reports/sales?by=CHANNEL').set(auth(pro.token)).expect(200);
    expect(byChannel.body[0]).toMatchObject({ key: 'COUNTER', revenue: 40000, cost: 24000, margin: 16000 });
    const val = await http.get('/api/reports/valuation').set(auth(pro.token)).expect(200);
    expect(val.body.totalValue).toBe(8 * 12000);
  });
});
