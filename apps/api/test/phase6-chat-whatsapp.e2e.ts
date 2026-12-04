import type { NestExpressApplication } from '@nestjs/platform-express';
import { createHmac } from 'node:crypto';
import request from 'supertest';
import { QueueService } from '../src/common/queues';
import { PrismaService } from '../src/prisma/prisma.service';
import { SimulatedMeta } from '../src/whatsapp/meta.port';
import { WhatsappService } from '../src/whatsapp/whatsapp.service';
import { auth, createTestApp, registerMerchant, setPlan, TestMerchant } from './helpers';

const sign = (body: string, secret = 'test_meta_app_secret') => `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

function metaPayload(phoneNumberId: string, msgId: string, from: string, text: string) {
  return JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: phoneNumberId }, contacts: [{ wa_id: from, profile: { name: 'Andrea' } }], messages: [{ id: msgId, from, type: 'text', text: { body: text } }] } }] }],
  });
}

describe('Fase 6 — Chat Center y WhatsApp híbrido', () => {
  let app: NestExpressApplication;
  let pro: TestMerchant;
  let emp: TestMerchant;
  let http: ReturnType<typeof request>;
  const PNID = `1${Date.now()}`.slice(0, 15);

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
    pro = await registerMerchant(app, 'Pro Chat');
    emp = await registerMerchant(app, 'Emprende');
    await setPlan(app, pro.merchantId, 'PRO');
    await setPlan(app, emp.merchantId, 'ENTREPRENEUR');
    // Abiertas todos los días todo el día: sin esto, un domingo el bot agrega el mensaje de "cerrado".
    for (const m of [pro, emp]) {
      const loc = (await http.get('/api/locations').set(auth(m.token))).body[0].id;
      await http.put(`/api/locations/${loc}/schedules`).set(auth(m.token)).send({ items: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opensAt: 0, closesAt: 1440 })) }).expect(200);
      await http.patch(`/api/locations/${loc}`).set(auth(m.token)).send({ openOnHolidays: true }).expect(200);
    }
    const prisma = app.get(PrismaService);
    await prisma.system.user.updateMany({ where: { email: { in: [pro.email, emp.email] } }, data: { emailVerifiedAt: new Date() } });
    const { RedisService } = await import('../src/common/redis.service');
    await app.get(RedisService).delPrefix('principal:');
  });
  afterAll(() => app.close());

  it('webhook de Meta: verificación del token y firma inválida → rechazado', async () => {
    await http.get('/api/webhooks/meta?hub.mode=subscribe&hub.verify_token=malo&hub.challenge=123').expect(403);
    const ok = await http.get('/api/webhooks/meta?hub.mode=subscribe&hub.verify_token=test_verify_token&hub.challenge=abc123').expect(200);
    expect(ok.text).toBe('abc123');
    const body = metaPayload(PNID, 'wamid.X1', '573001234567', 'hola');
    await http.post('/api/webhooks/meta').set('Content-Type', 'application/json').send(body).expect(403);
    await http.post('/api/webhooks/meta').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign(body, 'otro_secreto')).send(body).expect(403);
    await http.post('/api/webhooks/meta').set('Content-Type', 'application/json').set('X-Hub-Signature-256', 'sha256=00').send(body).expect(403);
  });

  it('Cloud API bloqueada en Emprendedor; Baileys bloqueado en Pro (guards de plan)', async () => {
    const r1 = await http.post('/api/whatsapp/cloud/embedded-signup').set(auth(emp.token)).send({ code: 'abc123', phoneNumberId: '123456789', wabaId: '987654321' }).expect(403);
    expect(r1.body.code).toBe('PLAN_FEATURE_REQUIRED');
    await http.post('/api/whatsapp/channels/baileys').set(auth(pro.token)).send({ name: 'QR', acceptRisk: true }).expect(403);
    const free = await registerMerchant(app, 'Gratis');
    await http.get('/api/whatsapp/templates').set(auth(free.token)).expect(403);
  });

  let cloudChannelId: string;
  it('Embedded Signup (simulado) guarda credenciales cifradas que nunca se devuelven', async () => {
    const r = await http.post('/api/whatsapp/cloud/embedded-signup').set(auth(pro.token)).send({ code: 'codigo-de-meta', phoneNumberId: PNID, wabaId: '777888999', phoneNumber: '+57 300 111 2233' }).expect(201);
    cloudChannelId = r.body.id;
    expect(r.body.credentialsEnc).toBeUndefined();
    const list = await http.get('/api/whatsapp/channels').set(auth(pro.token)).expect(200);
    expect(JSON.stringify(list.body)).not.toMatch(/SIMULATED-TOKEN|credentialsEnc/);
    const row = await app.get(PrismaService).system.channel.findUniqueOrThrow({ where: { id: cloudChannelId } });
    expect(row.credentialsEnc).toMatch(/^v1:/);
    expect(row.credentialsEnc).not.toContain('SIMULATED-TOKEN');
  });

  it('reconectar el mismo número sin número ni nombre: los toma de Meta y no cuenta como número nuevo', async () => {
    const r = await http.post('/api/whatsapp/cloud/embedded-signup').set(auth(pro.token)).send({ code: 'codigo-2', phoneNumberId: PNID, wabaId: '777888999' }).expect(201);
    expect(r.body.id).toBe(cloudChannelId);
    expect(r.body.phoneNumber).toBe('+57 300 000 0000');
    expect(r.body.name).toContain('Mi negocio');
    expect(r.body.lastError).toBeNull();
    const cfg = await http.get('/api/whatsapp/cloud/config').set(auth(pro.token)).expect(200);
    expect(cfg.body).toHaveProperty('configId');
  });

  let convId: string;
  it('webhook firmado crea la conversación una sola vez (idempotente) y abre la ventana de 24 h', async () => {
    const body = metaPayload(PNID, 'wamid.ABC1', '573001234567', 'Buenas, ¿tienen domicilio?');
    for (let i = 0; i < 2; i++) {
      await http.post('/api/webhooks/meta').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign(body)).send(body).expect(200);
    }
    const list = await http.get('/api/chat/conversations').set(auth(pro.token)).expect(200);
    expect(list.body.total).toBe(1);
    convId = list.body.items[0].id;
    expect(list.body.items[0].contactName).toBe('Andrea');
    expect(new Date(list.body.items[0].windowExpiresAt).getTime()).toBeGreaterThan(Date.now() + 23 * 3600_000);
    const msgs = await http.get(`/api/chat/conversations/${convId}/messages`).set(auth(pro.token)).expect(200);
    expect(msgs.body.filter((m: { direction: string }) => m.direction === 'IN')).toHaveLength(1);
    // Aislamiento: otro comercio no ve la conversación.
    await http.get(`/api/chat/conversations/${convId}`).set(auth(emp.token)).expect(404);
  });

  it('agente responde dentro de la ventana; el bot se pausa (toma de control)', async () => {
    const before = SimulatedMeta.outbox.length;
    await http.post(`/api/chat/conversations/${convId}/messages`).set(auth(pro.token)).send({ text: 'Hola {nombre}, sí hacemos domicilios 🛵' }).expect(201);
    const sent = SimulatedMeta.outbox.slice(before);
    expect(sent).toHaveLength(1);
    expect((sent[0].payload as { text: string }).text).toBe('Hola Andrea, sí hacemos domicilios 🛵');
    const c = await http.get(`/api/chat/conversations/${convId}`).set(auth(pro.token)).expect(200);
    expect(c.body.botActive).toBe(false);
    expect(c.body.firstResponseAt).toBeTruthy();
  });

  it('estado de entrega por webhook (sent/delivered/read)', async () => {
    const last = (await http.get(`/api/chat/conversations/${convId}/messages`).set(auth(pro.token))).body.at(-1);
    const body = JSON.stringify({ entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: PNID }, statuses: [{ id: last.metaMessageId, status: 'read' }] } }] }] });
    await http.post('/api/webhooks/meta').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign(body)).send(body).expect(200);
    const after = (await http.get(`/api/chat/conversations/${convId}/messages`).set(auth(pro.token))).body.at(-1);
    expect(after.deliveryStatus).toBe('READ');
  });

  it('ventana de 24 h cerrada: solo plantillas aprobadas', async () => {
    await app.get(PrismaService).system.conversation.update({ where: { id: convId }, data: { windowExpiresAt: new Date(Date.now() - 1000) } });
    const r = await http.post(`/api/chat/conversations/${convId}/messages`).set(auth(pro.token)).send({ text: 'Hola de nuevo' }).expect(403);
    expect(r.body.code).toBe('WINDOW_CLOSED');
    const t = await http.post('/api/whatsapp/templates').set(auth(pro.token)).send({ name: 'seguimiento_pedido', category: 'UTILITY', body: 'Hola {{1}}, tu pedido {{2}} está listo.' }).expect(201);
    await http.post(`/api/chat/conversations/${convId}/template`).set(auth(pro.token)).send({ templateId: t.body.id, variables: ['Andrea', '#12'] }).expect(400);
    await http.post(`/api/whatsapp/templates/${t.body.id}/submit`).set(auth(pro.token)).expect(201);
    await http.post(`/api/whatsapp/templates/${t.body.id}/sync`).set(auth(pro.token)).expect(201);
    await http.post(`/api/chat/conversations/${convId}/template`).set(auth(pro.token)).send({ templateId: t.body.id, variables: ['Andrea', '#12'] }).expect(201);
    const usage = await http.get('/api/whatsapp/usage').set(auth(pro.token)).expect(200);
    expect(usage.body.channels[0].templatesUtility).toBe(1);
    expect(usage.body.channels[0].serviceMessages).toBe(2); // respuesta automática del bot + respuesta del agente
  });

  it('palabra de baja SALIR revoca el consentimiento de marketing', async () => {
    const prisma = app.get(PrismaService);
    const customer = await prisma.system.customer.create({ data: { merchantId: pro.merchantId, name: 'Andrea', phone: '573001234567' } });
    await prisma.system.consent.create({ data: { merchantId: pro.merchantId, customerId: customer.id, type: 'MARKETING', granted: true, source: 'CATALOG', text: 'opt-in' } });
    const body = metaPayload(PNID, 'wamid.SALIR1', '573001234567', 'SALIR');
    await http.post('/api/webhooks/meta').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sign(body)).send(body).expect(200);
    const last = await prisma.system.consent.findFirst({ where: { customerId: customer.id, type: 'MARKETING' }, orderBy: { createdAt: 'desc' } });
    expect(last?.granted).toBe(false);
    expect(last?.source).toBe('OPT_OUT');
  });

  it('Baileys: aviso de riesgo obligatorio y solo responde a quien escribió primero', async () => {
    await http.post('/api/whatsapp/channels/baileys').set(auth(emp.token)).send({ name: 'Mi número', acceptRisk: false }).expect(400);
    const ch = await http.post('/api/whatsapp/channels/baileys').set(auth(emp.token)).send({ name: 'Mi número', acceptRisk: true }).expect(201);
    expect(ch.body.riskAcceptedAt).toBeTruthy();
    await http.post(`/api/whatsapp/channels/${ch.body.id}/connect`).set(auth(emp.token)).expect(201);
    const q = app.get(QueueService);
    const cmd = q.testJobs.find((j) => j.name === 'connect') as { data: { sig: string; payload: { channelId: string } } };
    expect(cmd.data.sig).toMatch(/^[0-9a-f]{64}$/); // comando firmado para wa-gateway
    // El gateway informa conexión y un mensaje entrante.
    const wa = app.get(WhatsappService);
    await wa.handleGatewayEvent({ type: 'status', merchantId: emp.merchantId, channelId: ch.body.id, status: 'CONNECTED', phone: '573000000000' });
    await wa.handleGatewayEvent({ type: 'inbound', merchantId: emp.merchantId, channelId: ch.body.id, from: '573157778899', name: 'Pedro', text: 'Hola', externalId: 'b1' });
    const conv = (await http.get('/api/chat/conversations').set(auth(emp.token))).body.items[0];
    await http.post(`/api/chat/conversations/${conv.id}/messages`).set(auth(emp.token)).send({ text: 'Hola Pedro' }).expect(201);
    // El bot saludó automáticamente y luego respondió el agente: ambos dentro de la conversación iniciada por el cliente.
    const sends = q.testJobs.filter((j) => j.name === 'send') as Array<{ data: { payload: { to: string; text: string } } }>;
    expect(sends.map((j) => j.data.payload.text)).toContain('Hola Pedro');
    expect(sends.every((j) => j.data.payload.to === '573157778899')).toBe(true);
    // Una conversación sin mensaje entrante del cliente no puede recibir mensajes por Baileys.
    const prisma = app.get(PrismaService);
    const cold = await prisma.system.conversation.create({ data: { merchantId: emp.merchantId, channelId: ch.body.id, contactPhone: '573009990000', contactName: 'Frío' } });
    const r = await http.post(`/api/chat/conversations/${cold.id}/messages`).set(auth(emp.token)).send({ text: 'Promo!' }).expect(403);
    expect(r.body.message).toMatch(/escribieron primero/);
  });

  it('chat web del catálogo: sesión anónima, mensajes y respuesta del agente', async () => {
    const slug = (await http.get('/api/merchant').set(auth(pro.token))).body.slug;
    await http.post(`/api/public/stores/${slug}/chat/sessions`).send({ name: 'Visitante' }).expect(400);
    const s = await http.post(`/api/public/stores/${slug}/chat/sessions`).send({ name: 'Visitante', consent: true }).expect(201);
    await http.post('/api/public/chat/messages').set('X-Chat-Token', s.body.sessionToken).send({ content: '¿Tienen talla M?' }).expect(201);
    await http.post('/api/public/chat/messages').set('X-Chat-Token', 'token-falso').send({ content: 'x' }).expect(404);
    await http.post(`/api/chat/conversations/${s.body.conversationId}/messages`).set(auth(pro.token)).send({ text: 'Sí, tenemos talla M' }).expect(201);
    const poll = await http.get('/api/public/chat/messages').set('X-Chat-Token', s.body.sessionToken).expect(200);
    expect(poll.body.messages.map((m: { senderType: string }) => m.senderType)).toEqual(['CUSTOMER', 'BOT', 'AGENT']);
    await http.post(`/api/chat/conversations/${s.body.conversationId}/notes`).set(auth(pro.token)).send({ text: 'Cliente VIP' }).expect(201);
    const poll2 = await http.get('/api/public/chat/messages').set('X-Chat-Token', s.body.sessionToken).expect(200);
    expect(poll2.body.messages).toHaveLength(3); // las notas internas nunca llegan al cliente
  });

  it('permisos por sede: un agente solo ve conversaciones de sus sedes', async () => {
    const prisma = app.get(PrismaService);
    const locs = (await http.get('/api/locations').set(auth(pro.token))).body;
    const other = await http.post('/api/locations').set(auth(pro.token)).send({ name: 'Sede Norte' }).expect(201);
    await prisma.system.channel.update({ where: { id: cloudChannelId }, data: { locationId: other.body.id } });
    await prisma.system.conversation.update({ where: { id: convId }, data: { locationId: other.body.id } });
    const { MailService } = await import('../src/mail/mail.service');
    await http.post('/api/users/invitations').set(auth(pro.token)).send({ email: 'agente-chat@test.co', role: 'CHAT_AGENT', locationIds: [locs[0].id] }).expect(201);
    const token = /token=([\w-]+)/.exec(app.get(MailService).outbox.find((m) => m.to === 'agente-chat@test.co')!.text)![1];
    const agent = (await http.post('/api/invitations/accept').send({ token, name: 'Agente', password: 'AgenteSeguro123' }).expect(201)).body.accessToken;
    const list = await http.get('/api/chat/conversations').set(auth(agent)).expect(200);
    expect(list.body.items.find((c: { id: string }) => c.id === convId)).toBeUndefined();
    await http.get(`/api/chat/conversations/${convId}/messages`).set(auth(agent)).expect(404);
  });
});
