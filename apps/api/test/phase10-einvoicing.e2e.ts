import type { NestExpressApplication } from '@nestjs/platform-express';
import { nitCheckDigit } from '@vendeya/shared';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { QueueService } from '../src/common/queues';
import { RedisService } from '../src/common/redis.service';
import { env } from '../src/config/env';
import { EInvoicingService } from '../src/einvoicing/einvoicing.service';
import { signWebhook } from '../src/einvoicing/simulated.provider';
import { computeDocumentKey, documentKeyString } from '../src/einvoicing/ubl';
import { MailService } from '../src/mail/mail.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { auth, createTestApp, registerMerchant, setPlan, TestMerchant, uniq } from './helpers';

const key = () => randomUUID();

describe('Fase 10 — Facturación electrónica DIAN', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let prisma: PrismaService;
  let queues: QueueService;
  let a: TestMerchant;
  let b: TestMerchant;
  let vIva: string;
  let vInc: string;
  let vExc: string;
  let customerId: string;
  let orderId: string;

  const party = (over: Record<string, unknown> = {}) => ({
    personType: 'JURIDICA',
    idType: 'NIT',
    idNumber: '900123456',
    name: 'Comercio de Pruebas SAS',
    regime: 'RESPONSABLE_IVA',
    responsibilities: ['O-13'],
    email: 'facturacion@comercio.test',
    address: 'Cra. 7 # 32-16',
    cityCode: '11001',
    ...over,
  });

  const resolution = (over: Record<string, unknown> = {}) => ({
    documentType: 'INVOICE',
    resolutionNumber: '18764000001234',
    prefix: 'SETP',
    rangeFrom: 990000000,
    rangeTo: 995000000,
    validFrom: '2026-01-01',
    validTo: '2030-12-31',
    technicalKey: 'fc8eac422eba16e22ffd8c6f94b3f40a6e38162c',
    ...over,
  });

  const configure = async (m: TestMerchant, res: Record<string, unknown> = {}) => {
    await http.put('/api/einvoicing/settings').set(auth(m.token)).send({ party: party() }).expect(200);
    await http.post('/api/einvoicing/resolutions').set(auth(m.token)).send(resolution(res)).expect(201);
  };

  const lineBody = (over: Record<string, unknown> = {}) => ({ lines: [{ description: 'Servicio de prueba', quantity: 1, unitPriceGross: 119_000_00, taxCode: 'IVA_19' }], paymentMeans: 'CASH', finalConsumer: true, ...over });

  /** Simula el worker: envía al proveedor y entrega el acuse firmado por el endpoint de webhook. */
  const processDoc = async (m: TestMerchant, id: string) => {
    await app.get(EInvoicingService).processSend(m.merchantId, id);
    const d = await prisma.system.electronicDocument.findUniqueOrThrow({ where: { id } });
    const job = queues.testJobs.find((j) => j.name === 'simulated-webhook' && (j.data as { event: { trackingId: string } }).event.trackingId === d.providerTrackingId);
    expect(job).toBeTruthy();
    const body = JSON.stringify((job!.data as { event: unknown }).event);
    return http.post('/api/webhooks/einvoicing').set(signWebhook(env().EINVOICING_WEBHOOK_SECRET, body)).set('Content-Type', 'application/json').send(body);
  };

  const invite = async (role: string) => {
    const email = `${role.toLowerCase()}-${uniq()}@test.co`;
    await http.post('/api/users/invitations').set(auth(a.token)).send({ email, role }).expect(201);
    const mail = app.get(MailService).outbox.find((x) => x.to === email)!;
    const token = /token=([\w-]+)/.exec(mail.text)![1];
    const acc = await http.post('/api/invitations/accept').send({ token, name: `Usuario ${role}`, password: 'ClaveSegura123' }).expect(201);
    return acc.body.accessToken as string;
  };

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
    prisma = app.get(PrismaService);
    queues = app.get(QueueService);
    a = await registerMerchant(app, 'Facturas A');
    b = await registerMerchant(app, 'Facturas B');
    await setPlan(app, a.merchantId, 'PRO');
    await prisma.system.user.updateMany({ where: { email: a.email }, data: { emailVerifiedAt: new Date() } });
    await app.get(RedisService).delPrefix('principal:');
    const loc = (await http.get('/api/locations').set(auth(a.token))).body[0].id;
    await http.put(`/api/locations/${loc}/schedules`).set(auth(a.token)).send({ items: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opensAt: 0, closesAt: 1440 })) }).expect(200);
    await http.patch(`/api/locations/${loc}`).set(auth(a.token)).send({ openOnHolidays: true });
    const p1 = await http.post('/api/products').set(auth(a.token)).send({ name: 'Chaqueta gravada', basePrice: 119000, taxCode: 'IVA_19' }).expect(201);
    const p2 = await http.post('/api/products').set(auth(a.token)).send({ name: 'Almuerzo ejecutivo', basePrice: 10800, taxCode: 'INC_8', taxRate: 8 }).expect(201);
    const p3 = await http.post('/api/products').set(auth(a.token)).send({ name: 'Libro excluido', basePrice: 5000, taxRate: 0 }).expect(201);
    expect(p2.body.taxRate).toBe(8);
    expect(p2.body.taxCode).toBe('INC_8');
    expect(p3.body.taxCode).toBe('EXCLUIDO');
    [vIva, vInc, vExc] = [p1.body.variants[0].id, p2.body.variants[0].id, p3.body.variants[0].id];
    await http.post('/api/inventory/entries').set(auth(a.token)).send({ locationId: loc, items: [vIva, vInc, vExc].map((variantId) => ({ variantId, quantity: 200, unitCost: 1000 })) }).expect(201);
    const o = await http
      .post('/api/orders')
      .set(auth(a.token))
      .send({ items: [{ variantId: vIva, quantity: 20 }, { variantId: vInc, quantity: 1 }, { variantId: vExc, quantity: 1 }], customer: { name: 'Cliente Jurídico', phone: '3105550000' }, delivery: { type: 'PICKUP' }, channel: 'COUNTER', confirmNow: true })
      .expect(201);
    orderId = o.body.id;
    customerId = o.body.customerId;
    expect(o.body.total).toBe(119000 * 20 + 10800 + 5000);
  });
  afterAll(() => app.close());

  it('guard de plan: Gratis y Emprendedor reciben 403', async () => {
    let r = await http.get('/api/einvoicing/settings').set(auth(b.token)).expect(403);
    expect(r.body.code).toBe('PLAN_FEATURE_REQUIRED');
    await setPlan(app, b.merchantId, 'ENTREPRENEUR');
    r = await http.post('/api/einvoicing/invoices').set(auth(b.token)).set('Idempotency-Key', key()).send(lineBody()).expect(403);
    expect(r.body.code).toBe('PLAN_FEATURE_REQUIRED');
  });

  it('configuración: no está lista hasta tener perfil fiscal y resolución; secretos nunca se devuelven', async () => {
    let s = await http.get('/api/einvoicing/settings').set(auth(a.token)).expect(200);
    expect(s.body.ready).toBe(false);
    expect(s.body.readinessIssues.length).toBeGreaterThan(0);
    await http.put('/api/einvoicing/settings').set(auth(a.token)).send({ party: party({ dv: (nitCheckDigit('900123456') + 1) % 10 }) }).expect(400);
    await configure(a);
    s = await http.put('/api/einvoicing/settings/provider').set(auth(a.token)).send({ mode: 'simulated', environment: 'HABILITACION', apiKey: 'clave-super-secreta-123', softwarePin: '54321' }).expect(200);
    expect(s.body.ready).toBe(true);
    expect(s.body.provider).toMatchObject({ mode: 'simulated', configured: true });
    expect(JSON.stringify(s.body)).not.toMatch(/clave-super-secreta|54321/);
    const res = await http.get('/api/einvoicing/resolutions').set(auth(a.token)).expect(200);
    expect(res.body[0]).toMatchObject({ active: true, technicalKeyConfigured: true, usedPct: 0 });
    expect(JSON.stringify(res.body)).not.toMatch(/fc8eac42/);
    const years = await http.get('/api/einvoicing/fiscal-years').set(auth(a.token)).expect(200);
    expect(years.body.map((y: { year: number }) => y.year)).toEqual(expect.arrayContaining([2025, 2026]));
    const ts = await http.post('/api/einvoicing/enablement/test-set').set(auth(a.token)).expect(201);
    expect(ts.body).toMatchObject({ accepted: 3, rejected: 0 });
  });

  it('impuestos por la API: IVA, INC, excluido, retenciones informativas y cuadre con el pedido', async () => {
    await http.put(`/api/einvoicing/customers/${customerId}/fiscal`).set(auth(a.token)).send(party({ idNumber: '800199436', name: 'Cliente Jurídico SAS', email: 'compras@cliente.test' })).expect(200);
    const f = await http.get(`/api/einvoicing/customers/${customerId}/fiscal`).set(auth(a.token)).expect(200);
    expect(f.body).toMatchObject({ idNumber: '800199436', dv: nitCheckDigit('800199436') });
    const p = await http
      .post('/api/einvoicing/invoices/preview')
      .set(auth(a.token))
      .send({ orderIds: [orderId], paymentMeans: 'TRANSFER', retentions: { retefuenteBp: 250, reteivaBp: 1500, reteicaPerMilThousandths: 9660 } })
      .expect(200);
    const order = await http.get(`/api/orders/${orderId}`).set(auth(a.token)).expect(200);
    expect(p.body.payable).toBe(order.body.total * 100);
    expect(p.body.ivaTotal).toBe(380_000_00);
    expect(p.body.incTotal).toBe(80_000);
    expect(p.body.lineExtension).toBe(2_015_000_00);
    for (const l of p.body.lines) expect(l.base + l.tax).toBe(l.gross);
    expect(p.body.taxSubtotals.map((t: { scheme: string; rate: number }) => `${t.scheme}${t.rate}`)).toEqual(['IVA19', 'INC8']);
    const wh = Object.fromEntries(p.body.withholdings.map((w: { scheme: string; amount: number }) => [w.scheme, w.amount]));
    expect(wh).toEqual({ RETEFUENTE: 5_037_500, RETEIVA: 5_700_000, RETEICA: 1_946_490 });
    expect(p.body.netAfterWithholdings).toBe(p.body.payable - 5_037_500 - 5_700_000 - 1_946_490);
    // Redondeo: 3 × $1.000 con IVA → base 2.521,01 + IVA 478,99.
    const r = await http.post('/api/einvoicing/invoices/preview').set(auth(a.token)).send(lineBody({ lines: [{ description: 'Redondeo', quantity: 3, unitPriceGross: 1000_00, taxCode: 'IVA_19' }] })).expect(200);
    expect([r.body.lines[0].base, r.body.lines[0].tax]).toEqual([252_101, 47_899]);
  });

  let invoiceId: string;

  it('emisión desde pedido con Idempotency-Key, acuse por webhook, PDF/XML y pedido marcado como facturado', async () => {
    const k = key();
    await http.post('/api/einvoicing/invoices').set(auth(a.token)).send({ orderIds: [orderId], paymentMeans: 'TRANSFER' }).expect(400);
    const e1 = await http.post('/api/einvoicing/invoices').set(auth(a.token)).set('Idempotency-Key', k).send({ orderIds: [orderId], paymentMeans: 'TRANSFER' }).expect(201);
    const e2 = await http.post('/api/einvoicing/invoices').set(auth(a.token)).set('Idempotency-Key', k).send({ orderIds: [orderId], paymentMeans: 'TRANSFER' }).expect(201);
    expect(e2.body.id).toBe(e1.body.id);
    expect(e2.body.replayed).toBe(true);
    expect(e1.body).toMatchObject({ status: 'QUEUED', type: 'INVOICE', fullNumber: 'SETP990000000' });
    invoiceId = e1.body.id;
    const again = await http.post('/api/einvoicing/invoices').set(auth(a.token)).set('Idempotency-Key', key()).send({ orderIds: [orderId], paymentMeans: 'TRANSFER' }).expect(409);
    expect(again.body.code).toBe('ORDER_ALREADY_INVOICED');
    const hook = await processDoc(a, invoiceId);
    expect(hook.status).toBe(200);
    const d = await http.get(`/api/einvoicing/invoices/${invoiceId}`).set(auth(a.token)).expect(200);
    expect(d.body.status).toBe('ACCEPTED');
    expect(d.body.cufe).toMatch(/^[a-f0-9]{96}$/);
    expect(d.body.qrData).toContain(`documentkey=${d.body.cufe}`);
    expect(d.body.qrData).toContain('catalogo-vpfe-hab.dian.gov.co');
    expect(d.body.events.map((x: { status: string }) => x.status)).toEqual(['QUEUED', 'SENT', 'ACCEPTED']);
    // CUFE recalculado de forma independiente (SHA-384 de la cadena del anexo).
    const raw = await prisma.system.electronicDocument.findUniqueOrThrow({ where: { id: invoiceId } });
    const doc = { ...raw, lineExtension: Number(raw.lineExtension), ivaTotal: Number(raw.ivaTotal), incTotal: Number(raw.incTotal), payable: Number(raw.payable), issueDate: raw.issueDate!, seller: raw.seller as never, customer: raw.customer as never, environment: 'HABILITACION' as const, type: 'INVOICE' as const };
    expect(documentKeyString(doc, { technicalKey: 'fc8eac422eba16e22ffd8c6f94b3f40a6e38162c', softwarePin: '' })).toMatch(/^SETP990000000\d{4}-\d{2}-\d{2}\d{2}:\d{2}:\d{2}-05:002015000\.0001380000\.0004800\.00030\.002395800\.00900123456800199436fc8eac422eba16e22ffd8c6f94b3f40a6e38162c2$/);
    expect(computeDocumentKey(doc, { technicalKey: 'fc8eac422eba16e22ffd8c6f94b3f40a6e38162c', softwarePin: '' })).toBe(d.body.cufe);
    const pdf = await http.get(`/api/einvoicing/invoices/${invoiceId}/pdf`).set(auth(a.token)).expect(200);
    expect(pdf.body.url).toMatch(/\.pdf$/);
    const xml = await http.get(`/api/einvoicing/invoices/${invoiceId}/xml`).set(auth(a.token)).expect(200);
    const { StorageService } = await import('../src/storage/storage.service');
    const xmlText = (await app.get(StorageService).get(raw.xmlKey!))!.toString('utf8');
    expect(xml.body.url).toMatch(/\.xml$/);
    for (const tag of ['<cbc:CustomizationID>10<', '<cbc:ProfileExecutionID>2<', 'schemeName="CUFE-SHA384"', '<cbc:InvoiceTypeCode>01<', '<cac:AccountingSupplierParty>', '<cac:LegalMonetaryTotal>', '<sts:InvoiceAuthorization>18764000001234<']) expect(xmlText).toContain(tag);
    // Entrega automática al aceptar (correo de facturación del cliente con PDF + XML).
    const mail = app.get(MailService).outbox.find((m) => m.to === 'compras@cliente.test');
    expect(mail?.attachments).toEqual(['SETP990000000.pdf', 'SETP990000000.xml']);
    const orders = await http.get('/api/orders').set(auth(a.token)).expect(200);
    expect(orders.body.items.find((o: { id: string }) => o.id === orderId)).toMatchObject({ invoiceId, invoiceStatus: 'ACCEPTED' });
    const send = await http.post(`/api/einvoicing/invoices/${invoiceId}/send`).set(auth(a.token)).send({ email: 'contador@cliente.test', chat: true }).expect(200);
    expect(send.body.email).toMatchObject({ sent: true });
    expect(send.body.chat.sent).toBe(false);
  });

  it('documento emitido es inmutable: API 409 y el trigger de la BD bloquea UPDATE/DELETE directos', async () => {
    const r = await http.patch(`/api/einvoicing/invoices/${invoiceId}`).set(auth(a.token)).send({ notes: 'cambio' }).expect(409);
    expect(r.body.code).toBe('DOCUMENT_IMMUTABLE');
    await http.delete(`/api/einvoicing/invoices/${invoiceId}`).set(auth(a.token)).expect(409);
    await expect(prisma.system.$executeRawUnsafe(`UPDATE "ElectronicDocument" SET payable = 1 WHERE id = '${invoiceId}'`)).rejects.toThrow(/inmutable/);
    await expect(prisma.system.$executeRawUnsafe(`UPDATE "ElectronicDocument" SET lines = '[]'::jsonb WHERE id = '${invoiceId}'`)).rejects.toThrow(/inmutable/);
    await expect(prisma.system.$executeRawUnsafe(`DELETE FROM "ElectronicDocument" WHERE id = '${invoiceId}'`)).rejects.toThrow(/no se puede eliminar/);
    await expect(prisma.system.$executeRawUnsafe(`UPDATE "ElectronicDocumentEvent" SET message = 'x' WHERE "documentId" = '${invoiceId}'`)).rejects.toThrow(/solo inserción/);
  });

  it('webhook: firma inválida 401, replay fuera de ventana 401, evento válido idempotente', async () => {
    const k = key();
    const e = await http.post('/api/einvoicing/invoices').set(auth(a.token)).set('Idempotency-Key', k).send(lineBody()).expect(201);
    await app.get(EInvoicingService).processSend(a.merchantId, e.body.id);
    const d = await prisma.system.electronicDocument.findUniqueOrThrow({ where: { id: e.body.id } });
    const event = { eventId: `evt_${randomUUID()}`, trackingId: d.providerTrackingId, status: 'ACCEPTED', errors: [], occurredAt: new Date().toISOString() };
    const body = JSON.stringify(event);
    const secret = env().EINVOICING_WEBHOOK_SECRET;
    await http.post('/api/webhooks/einvoicing').set('Content-Type', 'application/json').send(body).expect(401);
    await http.post('/api/webhooks/einvoicing').set(signWebhook('otro-secreto-que-no-es-el-real-123', body)).set('Content-Type', 'application/json').send(body).expect(401);
    await http.post('/api/webhooks/einvoicing').set(signWebhook(secret, body, Math.floor(Date.now() / 1000) - 3600)).set('Content-Type', 'application/json').send(body).expect(401);
    const tampered = body.replace('ACCEPTED', 'REJECTED');
    const h = signWebhook(secret, body);
    await http.post('/api/webhooks/einvoicing').set(h).set('Content-Type', 'application/json').send(tampered).expect(401);
    const ok = await http.post('/api/webhooks/einvoicing').set(h).set('Content-Type', 'application/json').send(body).expect(200);
    expect(ok.body.status).toBe('ACCEPTED');
    const dup = await http.post('/api/webhooks/einvoicing').set(signWebhook(secret, body)).set('Content-Type', 'application/json').send(body).expect(200);
    expect(dup.body.duplicate).toBe(true);
    const after = await http.get(`/api/einvoicing/invoices/${e.body.id}`).set(auth(a.token)).expect(200);
    expect(after.body.status).toBe('ACCEPTED');
    expect(after.body.events.filter((x: { status: string }) => x.status === 'ACCEPTED')).toHaveLength(1);
  });

  it('numeración sin huecos: 30 emisiones concurrentes reciben números únicos y consecutivos', async () => {
    const before = (await http.get('/api/einvoicing/resolutions').set(auth(a.token))).body.find((r: { active: boolean; documentType: string }) => r.active && r.documentType === 'INVOICE');
    const results = await Promise.all(Array.from({ length: 30 }, () => http.post('/api/einvoicing/invoices').set(auth(a.token)).set('Idempotency-Key', key()).send(lineBody())));
    expect(results.map((r) => r.status)).toEqual(Array(30).fill(201));
    const numbers = results.map((r) => r.body.number as number).sort((x, y) => x - y);
    expect(new Set(numbers).size).toBe(30);
    expect(numbers[0]).toBe(before.nextNumber);
    expect(numbers[29]! - numbers[0]!).toBe(29);
    const after = (await http.get('/api/einvoicing/resolutions').set(auth(a.token))).body.find((r: { id: string }) => r.id === before.id);
    expect(after.nextNumber).toBe(before.nextNumber + 30);
  });

  it('rechazo simulado con mensaje legible; se corrige el cliente y el reintento conserva el número', async () => {
    const c = await http.post('/api/customers').set(auth(a.token)).send({ name: 'Cliente Rechazo', phone: '3115557777' }).expect(201);
    await http.put(`/api/einvoicing/customers/${c.body.id}/fiscal`).set(auth(a.token)).send(party({ idNumber: '860000123', name: 'RECHAZAR Distribuciones SAS', email: 'cxp@rechazo.test' })).expect(200);
    const e = await http.post('/api/einvoicing/invoices').set(auth(a.token)).set('Idempotency-Key', key()).send(lineBody({ finalConsumer: false, customerId: c.body.id })).expect(201);
    await processDoc(a, e.body.id).then((r) => expect(r.status).toBe(200));
    let d = await http.get(`/api/einvoicing/invoices/${e.body.id}`).set(auth(a.token)).expect(200);
    expect(d.body.status).toBe('REJECTED');
    expect(d.body.errorCode).toBe('FAJ43b');
    expect(d.body.errorMessage).toMatch(/razón social del adquiriente/);
    await http.put(`/api/einvoicing/customers/${c.body.id}/fiscal`).set(auth(a.token)).send(party({ idNumber: '860000123', name: 'Distribuciones Correctas SAS', email: 'cxp@rechazo.test' })).expect(200);
    const r = await http.post(`/api/einvoicing/invoices/${e.body.id}/retry`).set(auth(a.token)).expect(201);
    expect(r.body.status).toBe('QUEUED');
    await processDoc(a, e.body.id);
    d = await http.get(`/api/einvoicing/invoices/${e.body.id}`).set(auth(a.token)).expect(200);
    expect(d.body).toMatchObject({ status: 'ACCEPTED', fullNumber: e.body.fullNumber });
    expect(d.body.customer.name).toBe('Distribuciones Correctas SAS');
    await http.post(`/api/einvoicing/invoices/${e.body.id}/retry`).set(auth(a.token)).expect(409);
  });

  it('caída del proveedor (contingencia): el documento sigue en cola con mensaje y se reintenta', async () => {
    const e = await http.post('/api/einvoicing/invoices').set(auth(a.token)).set('Idempotency-Key', key()).send(lineBody({ notes: 'Prueba [SIMULAR-CAIDA-1]' })).expect(201);
    await expect(app.get(EInvoicingService).processSend(a.merchantId, e.body.id)).rejects.toThrow(/no responde/);
    const d = await http.get(`/api/einvoicing/invoices/${e.body.id}`).set(auth(a.token)).expect(200);
    expect(d.body).toMatchObject({ status: 'QUEUED', errorCode: 'PROVIDER_UNAVAILABLE' });
    await http.post(`/api/einvoicing/invoices/${e.body.id}/retry`).set(auth(a.token)).expect(201);
    await processDoc(a, e.body.id);
    expect((await http.get(`/api/einvoicing/invoices/${e.body.id}`).set(auth(a.token))).body.status).toBe('ACCEPTED');
  });

  it('notas crédito: parcial no supera lo facturado; total anula la factura; nota débito', async () => {
    const e = await http
      .post('/api/einvoicing/invoices')
      .set(auth(a.token))
      .set('Idempotency-Key', key())
      .send(lineBody({ lines: [{ description: 'Camisa', quantity: 2, unitPriceGross: 50_000_00, taxCode: 'IVA_19' }, { description: 'Almuerzo', quantity: 1, unitPriceGross: 10_800_00, taxCode: 'INC_8' }] }))
      .expect(201);
    // Las notas exigen factura aceptada.
    expect((await http.post(`/api/einvoicing/invoices/${e.body.id}/credit-notes`).set(auth(a.token)).send({ reason: '1', description: 'Devolución', lines: [{ lineNumber: 1, quantity: 1 }] }).expect(409)).body.code).toBe('INVOICE_NOT_ACCEPTED');
    await processDoc(a, e.body.id);
    const p1 = await http.post(`/api/einvoicing/invoices/${e.body.id}/credit-notes`).set(auth(a.token)).send({ reason: '1', description: 'Devolución de una camisa', lines: [{ lineNumber: 1, quantity: 1 }] }).expect(201);
    expect(p1.body).toMatchObject({ type: 'CREDIT_NOTE', status: 'QUEUED', payable: 50_000_00, fullNumber: 'NC1' });
    expect(p1.body.reference).toMatchObject({ id: e.body.id });
    await http.post(`/api/einvoicing/invoices/${e.body.id}/credit-notes`).set(auth(a.token)).send({ reason: '1', description: 'Excede', lines: [{ lineNumber: 1, quantity: 2 }] }).expect(400);
    await processDoc(a, p1.body.id);
    let inv = await http.get(`/api/einvoicing/invoices/${e.body.id}`).set(auth(a.token)).expect(200);
    expect(inv.body.balance).toBe(60_800_00);
    expect(inv.body.lines[0].creditedQuantity).toBe(1);
    const dn = await http.post(`/api/einvoicing/invoices/${e.body.id}/debit-notes`).set(auth(a.token)).send({ reason: '1', description: 'Intereses de mora', lines: [{ description: 'Intereses', quantity: 1, unitPriceGross: 1_000_00, taxCode: 'EXCLUIDO' }] }).expect(201);
    expect(dn.body).toMatchObject({ type: 'DEBIT_NOTE', fullNumber: 'ND1', payable: 1_000_00 });
    await processDoc(a, dn.body.id);
    const full = await http.post(`/api/einvoicing/invoices/${e.body.id}/credit-notes`).set(auth(a.token)).send({ reason: '2', description: 'Anulación', full: true }).expect(201);
    expect(full.body).toMatchObject({ payable: 60_800_00, fullCredit: true });
    await processDoc(a, full.body.id);
    inv = await http.get(`/api/einvoicing/invoices/${e.body.id}`).set(auth(a.token)).expect(200);
    expect(inv.body.status).toBe('VOIDED');
    expect(inv.body.relatedNotes).toHaveLength(3);
    await http.post(`/api/einvoicing/invoices/${e.body.id}/credit-notes`).set(auth(a.token)).send({ reason: '2', description: 'Otra', full: true }).expect(409);
  });

  it('roles: vendedor 403, contador emite, solo lectura consulta; el contador no edita catálogo', async () => {
    const seller = await invite('SELLER');
    const accountant = await invite('ACCOUNTANT');
    const readonly = await invite('READONLY');
    await http.post('/api/einvoicing/invoices').set(auth(seller)).set('Idempotency-Key', key()).send(lineBody()).expect(403);
    await http.get('/api/einvoicing/invoices').set(auth(seller)).expect(403);
    const e = await http.post('/api/einvoicing/invoices').set(auth(accountant)).set('Idempotency-Key', key()).send(lineBody()).expect(201);
    expect(e.body.status).toBe('QUEUED');
    await http.put('/api/einvoicing/settings/provider').set(auth(accountant)).send({ mode: 'simulated', environment: 'HABILITACION' }).expect(403);
    await http.post('/api/products').set(auth(accountant)).send({ name: 'No permitido', basePrice: 1000 }).expect(403);
    const list = await http.get('/api/einvoicing/invoices').set(auth(readonly)).expect(200);
    expect(list.body.total).toBeGreaterThan(30);
    expect(list.body.items[0]).toHaveProperty('customerName');
    await http.post('/api/einvoicing/invoices').set(auth(readonly)).set('Idempotency-Key', key()).send(lineBody()).expect(403);
    await http.get('/api/einvoicing/reports').set(auth(readonly)).expect(200);
    // Credenciales del proveedor: solo el propietario (un administrador no).
    await http.put('/api/einvoicing/settings').set(auth(readonly)).send({ party: party() }).expect(403);
  });

  it('multi-tenant: otro comercio no ve, no emite notas ni reintenta documentos ajenos', async () => {
    await setPlan(app, b.merchantId, 'DISTRIBUTOR');
    await configure(b, { prefix: 'FEB' });
    await http.get(`/api/einvoicing/invoices/${invoiceId}`).set(auth(b.token)).expect(404);
    await http.get(`/api/einvoicing/invoices/${invoiceId}/pdf`).set(auth(b.token)).expect(404);
    await http.post(`/api/einvoicing/invoices/${invoiceId}/credit-notes`).set(auth(b.token)).send({ reason: '2', description: 'Robo', full: true }).expect(404);
    await http.post(`/api/einvoicing/invoices/${invoiceId}/retry`).set(auth(b.token)).expect(404);
    await http.post('/api/einvoicing/invoices').set(auth(b.token)).set('Idempotency-Key', key()).send({ orderIds: [orderId], paymentMeans: 'CASH' }).expect(404);
    await http.get(`/api/einvoicing/customers/${customerId}/fiscal`).set(auth(b.token)).expect(404);
    const list = await http.get('/api/einvoicing/invoices').set(auth(b.token)).expect(200);
    expect(list.body.total).toBe(0);
    // Su numeración es independiente.
    const e = await http.post('/api/einvoicing/invoices').set(auth(b.token)).set('Idempotency-Key', key()).send(lineBody()).expect(201);
    expect(e.body.fullNumber).toBe('FEB990000000');
    // RLS: con el tenant de B la tabla no devuelve filas de A.
    const rows = await prisma.base.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.merchant_id', ${b.merchantId}, true)`;
      return tx.$queryRaw<Array<{ n: bigint }>>`SELECT count(*)::bigint AS n FROM "ElectronicDocument" WHERE "merchantId" = ${a.merchantId}::uuid`;
    });
    expect(Number(rows[0]!.n)).toBe(0);
  });

  it('resolución agotada o vencida → 409 con código claro', async () => {
    const c = await registerMerchant(app, 'Facturas C');
    await setPlan(app, c.merchantId, 'PRO');
    await configure(c, { prefix: 'FC', rangeFrom: 1, rangeTo: 2 });
    await http.post('/api/einvoicing/invoices').set(auth(c.token)).set('Idempotency-Key', key()).send(lineBody()).expect(201);
    await http.post('/api/einvoicing/invoices').set(auth(c.token)).set('Idempotency-Key', key()).send(lineBody()).expect(201);
    let r = await http.post('/api/einvoicing/invoices').set(auth(c.token)).set('Idempotency-Key', key()).send(lineBody()).expect(409);
    expect(r.body.code).toBe('EINVOICING_NOT_READY');
    expect(String(r.body.message)).toMatch(/agotó su rango/);
    const expired = await http.post('/api/einvoicing/resolutions').set(auth(c.token)).send(resolution({ prefix: 'FV', rangeFrom: 1, rangeTo: 100, validFrom: '2024-01-01', validTo: '2025-01-31' })).expect(201);
    expect(expired.body.active).toBe(false);
    r = await http.post(`/api/einvoicing/resolutions/${expired.body.id}/activate`).set(auth(c.token)).expect(409);
    expect(r.body.code).toBe('RESOLUTION_EXPIRED');
    // Resolución activa que vence (p. ej. pasó la medianoche): el bloqueo de numeración la rechaza.
    const fresh = await http.post('/api/einvoicing/resolutions').set(auth(c.token)).send(resolution({ prefix: 'FN', rangeFrom: 1, rangeTo: 100 })).expect(201);
    await http.post(`/api/einvoicing/resolutions/${fresh.body.id}/activate`).set(auth(c.token)).expect(201);
    await prisma.system.numberingResolution.update({ where: { id: fresh.body.id }, data: { validTo: new Date('2025-06-30T00:00:00Z') } });
    r = await http.post('/api/einvoicing/invoices').set(auth(c.token)).set('Idempotency-Key', key()).send(lineBody()).expect(409);
    expect(String(r.body.message)).toMatch(/vencida/);
    // Alerta diaria (deduplicada) de rango usado ≥ 90 %.
    await prisma.system.numberingResolution.update({ where: { id: fresh.body.id }, data: { validTo: new Date('2030-01-01T00:00:00Z'), nextNumber: 95 } });
    const svc = app.get(EInvoicingService);
    const raised = await svc.resolutionAlerts();
    expect(raised.some((x) => x.resolutionId === fresh.body.id && x.type === 'einvoicing.numbering_range_low')).toBe(true);
    expect((await svc.resolutionAlerts()).some((x) => x.resolutionId === fresh.body.id)).toBe(false);
  });

  it('reportes del contador y exportación Excel', async () => {
    const r = await http.get('/api/einvoicing/reports').set(auth(a.token)).expect(200);
    expect(r.body.invoicedTotal).toBeGreaterThan(0);
    expect(r.body.ivaTotal).toBeGreaterThan(0);
    expect(r.body.incTotal).toBeGreaterThan(0);
    expect(r.body.creditNotesTotal).toBe(110_800_00);
    expect(r.body.debitNotesTotal).toBe(1_000_00);
    expect(r.body.byTax.length).toBeGreaterThan(0);
    const x = await http.get('/api/einvoicing/reports/export').set(auth(a.token)).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect(x.headers['content-type']).toMatch(/spreadsheetml/);
    expect((x.body as Buffer).subarray(0, 2).toString()).toBe('PK');
  });
});
