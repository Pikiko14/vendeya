import type { NestExpressApplication } from '@nestjs/platform-express';
import { countCash, type DenominationCount } from '@vendeya/shared';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { runAsMerchant } from '../src/common/context';
import { QueueService } from '../src/common/queues';
import { RedisService } from '../src/common/redis.service';
import { env } from '../src/config/env';
import { EInvoicingService } from '../src/einvoicing/einvoicing.service';
import { signWebhook } from '../src/einvoicing/simulated.provider';
import { MailService } from '../src/mail/mail.service';
import { PosSessionsService } from '../src/pos/pos-sessions.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { StorageService } from '../src/storage/storage.service';
import { auth, createTestApp, registerMerchant, setPlan, TestMerchant, uniq } from './helpers';

/**
 * Fase 13 — Punto de venta (POS): cajas, turnos, ventas, arqueo, informe Z, supervisor, anulación,
 * documento equivalente POS, sincronización offline, reportes, roles y aislamiento multi-tenant.
 */
describe('Fase 13 — Punto de venta (POS)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let prisma: PrismaService;
  let queues: QueueService;
  let a: TestMerchant;
  let b: TestMerchant;
  let free: TestMerchant;
  let loc1: string;
  let loc2: string;
  let p1: string; // IVA 19 %, 11.900
  let p2: string; // excluido, 5.000
  let p3: string; // IVA 19 %, 2.000, stock 2
  let r1: string;
  let r2: string;
  let r3: string;
  let cashier: string;
  let cashier2: string;
  let seller: string;
  let warehouse: string;
  const PIN = '4826';
  const D1 = 'device-caja-0001';
  const D2 = 'device-caja-0002';
  const S1 = randomUUID();
  let provisional = 0;
  const nextProv = () => `C1-${String(++provisional).padStart(6, '0')}`;
  // Acumuladores del turno 1 (para verificar el arqueo).
  const cash = { sales: 0, refunds: 0, ins: 0, outs: 0, card: 0 };
  let sale1: { saleId: string; document: { id: string } };

  const stockOf = async (variantId: string, locationId = loc1) =>
    (await prisma.system.stockLevel.findFirst({ where: { merchantId: a.merchantId, variantId, locationId }, select: { onHand: true, reserved: true } }))!;

  const processDoc = async (m: TestMerchant, id: string) => {
    await app.get(EInvoicingService).processSend(m.merchantId, id);
    const d = await prisma.system.electronicDocument.findUniqueOrThrow({ where: { id } });
    const job = queues.testJobs.find((j) => j.name === 'simulated-webhook' && (j.data as { event: { trackingId: string } }).event.trackingId === d.providerTrackingId);
    expect(job).toBeTruthy();
    const body = JSON.stringify((job!.data as { event: unknown }).event);
    await http.post('/api/webhooks/einvoicing').set(signWebhook(env().EINVOICING_WEBHOOK_SECRET, body)).set('Content-Type', 'application/json').send(body).expect(200);
    return prisma.system.electronicDocument.findUniqueOrThrow({ where: { id } });
  };

  const invite = async (m: TestMerchant, role: string, locationIds: string[]) => {
    const email = `${role.toLowerCase()}-${uniq()}@test.co`;
    await http.post('/api/users/invitations').set(auth(m.token)).send({ email, role, locationIds }).expect(201);
    const mail = app.get(MailService).outbox.find((x) => x.to === email)!;
    const token = /token=([\w-]+)/.exec(mail.text)![1];
    const acc = await http.post('/api/invitations/accept').send({ token, name: `Usuario ${role}`, password: 'ClaveSegura123' }).expect(201);
    return acc.body.accessToken as string;
  };

  const saleBody = (over: Record<string, unknown> = {}) => ({
    clientId: randomUUID(),
    sessionClientId: S1,
    provisionalNumber: 'C1-000000',
    createdAt: new Date().toISOString(),
    lines: [{ variantId: p2, quantity: 1, unitPrice: 5000 }],
    payments: [{ method: 'CASH', amount: 5000 }],
    document: 'POS',
    ...over,
  });

  const approve = (token: string, action: 'discount' | 'void', amount: number, extra: Record<string, unknown> = {}) =>
    http.post('/api/pos/supervisor/approve').set(auth(token)).send({ userEmail: a.email, pin: PIN, action, amount, ...extra });

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
    prisma = app.get(PrismaService);
    queues = app.get(QueueService);
    a = await registerMerchant(app, 'POS A');
    b = await registerMerchant(app, 'POS B');
    free = await registerMerchant(app, 'POS Gratis');
    await setPlan(app, a.merchantId, 'PRO');
    await setPlan(app, b.merchantId, 'PRO');
    await prisma.system.user.updateMany({ where: { email: { in: [a.email, b.email] } }, data: { emailVerifiedAt: new Date() } });
    await app.get(RedisService).delPrefix('principal:');
    loc1 = (await http.get('/api/locations').set(auth(a.token))).body[0].id;
    loc2 = (await http.post('/api/locations').set(auth(a.token)).send({ name: 'Sede Norte' }).expect(201)).body.id;
    const mk = async (name: string, basePrice: number, taxCode: string) => (await http.post('/api/products').set(auth(a.token)).send({ name, basePrice, taxCode }).expect(201)).body.variants[0].id as string;
    p1 = await mk('Camiseta POS', 11900, 'IVA_19');
    p2 = await mk('Libro POS', 5000, 'EXCLUIDO');
    p3 = await mk('Llavero POS', 2000, 'IVA_19');
    await http.post('/api/inventory/entries').set(auth(a.token)).send({ locationId: loc1, items: [{ variantId: p1, quantity: 100, unitCost: 6000 }, { variantId: p2, quantity: 100, unitCost: 3000 }, { variantId: p3, quantity: 2, unitCost: 900 }] }).expect(201);
    await http.post('/api/inventory/entries').set(auth(a.token)).send({ locationId: loc2, items: [{ variantId: p1, quantity: 10, unitCost: 6000 }] }).expect(201);
    // Facturación electrónica: perfil fiscal + resolución de factura + resolución POS.
    await http
      .put('/api/einvoicing/settings')
      .set(auth(a.token))
      .send({ party: { personType: 'JURIDICA', idType: 'NIT', idNumber: '900123456', name: 'Tienda POS SAS', regime: 'RESPONSABLE_IVA', responsibilities: ['O-13'], email: 'facturas@pos.test', address: 'Cra. 7 # 32-16', cityCode: '11001' } })
      .expect(200);
    await http.post('/api/einvoicing/resolutions').set(auth(a.token)).send({ documentType: 'INVOICE', resolutionNumber: '18764000001234', prefix: 'SETP', rangeFrom: 990000000, rangeTo: 995000000, validFrom: '2026-01-01', validTo: '2030-12-31', technicalKey: 'fc8eac422eba16e22ffd8c6f94b3f40a6e38162c' }).expect(201);
    await http.post('/api/einvoicing/resolutions').set(auth(a.token)).send({ documentType: 'POS', resolutionNumber: '18764000009999', prefix: 'POS', rangeFrom: 1, rangeTo: 100000, validFrom: '2026-01-01', validTo: '2030-12-31' }).expect(201);
    r1 = (await http.post('/api/pos/registers').set(auth(a.token)).send({ name: 'Caja 1', locationId: loc1 }).expect(201)).body.id;
    r2 = (await http.post('/api/pos/registers').set(auth(a.token)).send({ name: 'Caja 2', locationId: loc1 }).expect(201)).body.id;
    r3 = (await http.post('/api/pos/registers').set(auth(a.token)).send({ name: 'Caja Norte', locationId: loc2 }).expect(201)).body.id;
    await http.post('/api/pos/registers').set(auth(a.token)).send({ name: 'Caja 1', locationId: loc1 }).expect(409);
    await http.post('/api/pos/supervisor/pin').set(auth(a.token)).send({ pin: '1234' }).expect(400);
    await http.post('/api/pos/supervisor/pin').set(auth(a.token)).send({ pin: PIN }).expect(200);
    cashier = await invite(a, 'CASHIER', [loc1]);
    cashier2 = await invite(a, 'CASHIER', [loc2]);
    seller = await invite(a, 'SELLER', [loc1]);
    warehouse = await invite(a, 'WAREHOUSE', [loc1]);
  });
  afterAll(() => app.close());

  it('guard de plan: Gratis y Emprendedor reciben 403', async () => {
    let r = await http.get('/api/pos/registers').set(auth(free.token)).expect(403);
    expect(r.body.code).toBe('PLAN_FEATURE_REQUIRED');
    await setPlan(app, free.merchantId, 'ENTREPRENEUR');
    r = await http.post('/api/pos/sessions/open').set(auth(free.token)).send({ clientId: randomUUID(), registerId: r1, openingFloat: 0, openedAt: new Date().toISOString(), deviceId: D1 }).expect(403);
    expect(r.body.code).toBe('PLAN_FEATURE_REQUIRED');
  });

  it('roles: el cajero solo usa el POS de sus sedes, nunca ve costos; bodeguero sin acceso; cajero sin sede no se invita', async () => {
    const r = await http.post('/api/users/invitations').set(auth(a.token)).send({ email: `cajero-${uniq()}@test.co`, role: 'CASHIER' }).expect(400);
    expect(JSON.stringify(r.body.message)).toMatch(/sede/);
    expect((await http.get('/api/orders').set(auth(cashier)).expect(403)).body.code).toBe('CASHIER_POS_ONLY');
    await http.get('/api/products').set(auth(cashier)).expect(403);
    await http.get('/api/inventory/alerts').set(auth(cashier)).expect(403);
    await http.get('/api/pos/reports').set(auth(cashier)).expect(403);
    const regs = await http.get('/api/pos/registers').set(auth(cashier)).expect(200);
    expect(regs.body.map((x: { id: string }) => x.id).sort()).toEqual([r1, r2].sort());
    await http.get(`/api/pos/catalog?locationId=${loc2}`).set(auth(cashier)).expect(403);
    const cat = await http.get(`/api/pos/catalog?locationId=${loc1}`).set(auth(cashier)).expect(200);
    expect(cat.body.location).toEqual({ id: loc1, name: expect.any(String) });
    const item = cat.body.products.find((x: { variantId: string }) => x.variantId === p1);
    expect(item).toMatchObject({ price: 11900, taxCode: 'IVA_19', stock: 100, imageUrl: null });
    expect(cat.body.settings).toMatchObject({ discountSupervisorPct: 10, defaultDocument: 'POS', einvoicingReady: true });
    expect(JSON.stringify(cat.body)).not.toMatch(/cost/i);
    expect(cat.body.version).toMatch(/^[a-f0-9]{16}$/);
    // Mismos datos → misma versión.
    expect((await http.get(`/api/pos/catalog?locationId=${loc1}`).set(auth(cashier))).body.version).toBe(cat.body.version);
    await http.post('/api/pos/sessions/open').set(auth(warehouse)).send({ clientId: randomUUID(), registerId: r2, openingFloat: 0, openedAt: new Date().toISOString(), deviceId: 'device-bodega-01' }).expect(403);
    // El cajero no puede crear cajas ni fijar PIN de supervisor.
    await http.post('/api/pos/registers').set(auth(cashier)).send({ name: 'Caja X', locationId: loc1 }).expect(403);
    await http.post('/api/pos/supervisor/pin').set(auth(cashier)).send({ pin: '5831' }).expect(403);
  });

  it('apertura: idempotente; una sesión abierta por caja y por usuario+dispositivo', async () => {
    const body = { clientId: S1, registerId: r1, openingFloat: 100000, openedAt: new Date().toISOString(), deviceId: D1 };
    const o = await http.post('/api/pos/sessions/open').set(auth(cashier)).send(body).expect(201);
    expect(o.body).toMatchObject({ clientId: S1, registerId: r1, status: 'OPEN', openingFloat: 100000, cashierName: 'Usuario CASHIER' });
    const again = await http.post('/api/pos/sessions/open').set(auth(cashier)).send(body).expect(201);
    expect(again.body).toMatchObject({ id: o.body.id, replayed: true });
    let r = await http.post('/api/pos/sessions/open').set(auth(a.token)).send({ ...body, clientId: randomUUID(), deviceId: 'device-duena-01' }).expect(409);
    expect(r.body.code).toBe('REGISTER_BUSY');
    expect(String(r.body.message)).toMatch(/Caja 1 ya tiene un turno abierto/);
    r = await http.post('/api/pos/sessions/open').set(auth(cashier)).send({ ...body, clientId: randomUUID(), registerId: r2 }).expect(409);
    expect(r.body.code).toBe('DEVICE_SESSION_OPEN');
    // Cajera de otra sede: no accede a la caja.
    await http.post('/api/pos/sessions/open').set(auth(cashier2)).send({ ...body, clientId: randomUUID(), deviceId: D2 }).expect(403);
    // Vendedor (SELLER) sí puede abrir turno en una caja libre de su sede.
    await http.post('/api/pos/sessions/open').set(auth(seller)).send({ ...body, clientId: randomUUID(), registerId: r2, deviceId: 'device-vende-01' }).expect(201);
    const cur = await http.get(`/api/pos/sessions/current?deviceId=${D1}`).set(auth(cashier)).expect(200);
    expect(cur.body).toMatchObject({ id: o.body.id, salesCount: 0, cashExpected: 100000 });
    await http.get('/api/pos/sessions/current').set(auth(cashier2)).expect(404);
  });

  it('venta: el servidor recalcula precios (manipulación rechazada), pagos mixtos y cambio', async () => {
    let r = await http.post('/api/pos/sales').set(auth(cashier)).send(saleBody({ lines: [{ variantId: p1, quantity: 2, unitPrice: 100 }], payments: [{ method: 'CASH', amount: 200 }] })).expect(409);
    expect(r.body.code).toBe('PRICE_MISMATCH');
    expect(r.body.details.lines[0]).toMatchObject({ variantId: p1, expected: 11900, received: 100 });
    // Pagos que no cuadran con el total recalculado.
    r = await http.post('/api/pos/sales').set(auth(cashier)).send(saleBody({ payments: [{ method: 'CASH', amount: 4000 }] })).expect(400);
    expect(r.body.code).toBe('PAYMENT_INVALID');
    // Solo el efectivo da cambio.
    await http.post('/api/pos/sales').set(auth(cashier)).send(saleBody({ payments: [{ method: 'CARD', amount: 5000, received: 6000 }] })).expect(400);

    const s1 = await http
      .post('/api/pos/sales')
      .set(auth(cashier))
      .send(saleBody({ provisionalNumber: nextProv(), lines: [{ variantId: p1, quantity: 2, unitPrice: 11900 }, { variantId: p2, quantity: 1, unitPrice: 5000 }], payments: [{ method: 'CASH', amount: 28800, received: 30000 }] }))
      .expect(201);
    expect(s1.body).toMatchObject({ total: 28800, change: 1200, orderNumber: expect.any(Number), document: { type: 'POS', status: 'QUEUED', fullNumber: 'POS1', cufe: null } });
    expect(s1.body.receipt).toMatchObject({ total: 28800, change: 1200, cashier: 'Usuario CASHIER', register: { name: 'Caja 1' }, taxes: [{ label: 'IVA 19 %', base: 20000, tax: 3800 }] });
    expect(JSON.stringify(s1.body)).not.toMatch(/cost/i);
    sale1 = s1.body;
    cash.sales += 28800;
    const order = await prisma.system.order.findUniqueOrThrow({ where: { id: s1.body.orderId }, include: { payments: true } });
    expect(order).toMatchObject({ channel: 'COUNTER', status: 'DELIVERED', paymentStatus: 'PAID', total: 28800, paidTotal: 28800, taxTotal: 3800, locationId: loc1 });
    expect((await stockOf(p1)).onHand).toBe(98);

    const mixed = await http
      .post('/api/pos/sales')
      .set(auth(cashier))
      .send(saleBody({ provisionalNumber: nextProv(), lines: [{ variantId: p1, quantity: 1, unitPrice: 11900 }], payments: [{ method: 'CASH', amount: 5000, received: 10000 }, { method: 'CARD', amount: 6900, reference: 'VOUCHER-123' }] }))
      .expect(201);
    expect(mixed.body).toMatchObject({ total: 11900, change: 5000 });
    expect(mixed.body.receipt.payments).toEqual([
      expect.objectContaining({ method: 'CASH', amount: 5000, received: 10000 }),
      expect.objectContaining({ method: 'CARD', amount: 6900, reference: 'VOUCHER-123' }),
    ]);
    cash.sales += 5000;
    cash.card += 6900;
  });

  it('descuentos: sobre el umbral exige token de supervisor (un solo uso, monto y acción limitados)', async () => {
    const disc = { lines: [{ variantId: p1, quantity: 1, unitPrice: 11900, discount: 2000 }], payments: [{ method: 'CASH', amount: 9900 }] };
    let r = await http.post('/api/pos/sales').set(auth(cashier)).send(saleBody(disc)).expect(403);
    expect(r.body.code).toBe('SUPERVISOR_REQUIRED');
    r = await http.post('/api/pos/supervisor/approve').set(auth(cashier)).send({ userEmail: a.email, pin: '9999', action: 'discount', amount: 2000 }).expect(401);
    expect(r.body.code).toBe('SUPERVISOR_DENIED');
    // Token por un monto menor al descuento → no alcanza.
    const small = await approve(cashier, 'discount', 1000).expect(200);
    r = await http.post('/api/pos/sales').set(auth(cashier)).send(saleBody({ ...disc, supervisorApproval: small.body.token })).expect(403);
    expect(String(r.body.message)).toMatch(/supera el aprobado/);
    const voidTok = await approve(cashier, 'void', 50000).expect(200);
    await http.post('/api/pos/sales').set(auth(cashier)).send(saleBody({ ...disc, supervisorApproval: voidTok.body.token })).expect(403);
    const ok = await approve(cashier, 'discount', 2000).expect(200);
    expect(ok.body).toMatchObject({ action: 'discount', amount: 2000, supervisorName: 'Dueña Prueba' });
    const s = await http.post('/api/pos/sales').set(auth(cashier)).send(saleBody({ ...disc, provisionalNumber: nextProv(), supervisorApproval: ok.body.token })).expect(201);
    expect(s.body.total).toBe(9900);
    cash.sales += 9900;
    // Reutilizar el token en otra venta → rechazado (un solo uso).
    r = await http.post('/api/pos/sales').set(auth(cashier)).send(saleBody({ ...disc, supervisorApproval: ok.body.token })).expect(403);
    expect(r.body.code).toBe('APPROVAL_USED');
    // Descuento bajo el umbral (5 %): no requiere supervisor.
    const low = await http.post('/api/pos/sales').set(auth(cashier)).send(saleBody({ provisionalNumber: nextProv(), lines: [{ variantId: p2, quantity: 1, unitPrice: 5000, discount: 250 }], payments: [{ method: 'CASH', amount: 4750 }] })).expect(201);
    expect(low.body.total).toBe(4750);
    cash.sales += 4750;
    const audit = await prisma.system.auditLog.count({ where: { merchantId: a.merchantId, action: { in: ['pos.supervisor.approve', 'pos.supervisor.denied'] } } });
    expect(audit).toBeGreaterThanOrEqual(4);
  });

  it('idempotencia: la misma venta dos veces → una venta, un pedido, un descuento de stock', async () => {
    const before = (await stockOf(p2)).onHand;
    const body = saleBody({ provisionalNumber: nextProv() });
    const first = await http.post('/api/pos/sales').set(auth(cashier)).send(body).expect(201);
    const second = await http.post('/api/pos/sales').set(auth(cashier)).send(body).expect(201);
    expect(second.body).toMatchObject({ saleId: first.body.saleId, orderId: first.body.orderId, replayed: true });
    expect((await stockOf(p2)).onHand).toBe(before - 1);
    expect(await prisma.system.posSale.count({ where: { clientId: body.clientId } })).toBe(1);
    expect(await prisma.system.order.count({ where: { merchantId: a.merchantId, idempotencyKey: `pos:${body.clientId}` } })).toBe(1);
    cash.sales += 5000;
  });

  it('stock: una venta en línea sin existencias responde 409 y no deja rastro', async () => {
    const r = await http.post('/api/pos/sales').set(auth(cashier)).send(saleBody({ lines: [{ variantId: p3, quantity: 5, unitPrice: 2000 }], payments: [{ method: 'CASH', amount: 10000 }] })).expect(409);
    expect(r.body.code).toBe('INSUFFICIENT_STOCK');
    expect((await stockOf(p3)).onHand).toBe(2);
  });

  it('documento equivalente POS: aceptado con CUDE y QR en el proveedor simulado; la tirilla los muestra', async () => {
    const d = await processDoc(a, sale1.document.id);
    expect(d).toMatchObject({ type: 'POS', status: 'ACCEPTED', contingency: false });
    expect(d.cufe).toMatch(/^[a-f0-9]{96}$/);
    expect((d.customer as { idNumber: string }).idNumber).toBe('222222222222');
    expect(d.qrData).toContain(`documentkey=${d.cufe}`);
    const rec = await http.get(`/api/pos/sales/${sale1.saleId}/receipt`).set(auth(cashier)).expect(200);
    expect(rec.body.document).toMatchObject({ type: 'POS', status: 'ACCEPTED', keyName: 'CUDE', cufe: d.cufe, qrData: d.qrData, fullNumber: 'POS1', contingency: false });
    expect(rec.body.document.resolutionText).toMatch(/18764000009999/);
  });

  it('movimientos de caja: idempotentes por clientId', async () => {
    const m = { clientId: randomUUID(), sessionClientId: S1, type: 'IN', amount: 10000, reason: 'Base adicional', createdAt: new Date().toISOString() };
    const first = await http.post(`/api/pos/sessions/${S1}/movements`).set(auth(cashier)).send(m).expect(201);
    const again = await http.post(`/api/pos/sessions/${S1}/movements`).set(auth(cashier)).send(m).expect(201);
    expect(again.body).toMatchObject({ id: first.body.id, replayed: true });
    await http.post(`/api/pos/sessions/${S1}/movements`).set(auth(cashier)).send({ ...m, clientId: randomUUID(), type: 'OUT', amount: 5000, reason: 'Pago domicilio' }).expect(201);
    cash.ins += 10000;
    cash.outs += 5000;
    // Otro usuario no registra movimientos en este turno.
    await http.post(`/api/pos/sessions/${S1}/movements`).set(auth(seller)).send({ ...m, clientId: randomUUID() }).expect(403);
  });

  it('anulación: exige supervisor, nunca borra; nota crédito, reingreso de stock y devolución en el turno', async () => {
    const before = (await stockOf(p1)).onHand;
    let r = await http.post(`/api/pos/sales/${sale1.saleId}/void`).set(auth(cashier)).send({ reason: 'Cliente devolvió todo', supervisorApproval: 'x'.repeat(30) }).expect(403);
    expect(r.body.code).toBe('SUPERVISOR_REQUIRED');
    const tok = await approve(cashier, 'void', 28800).expect(200);
    r = await http.post(`/api/pos/sales/${sale1.saleId}/void`).set(auth(cashier)).send({ reason: 'Cliente devolvió todo', supervisorApproval: tok.body.token }).expect(200);
    expect(r.body).toMatchObject({ status: 'VOIDED', refunds: [{ method: 'CASH', amount: 28800 }], creditNote: { status: 'QUEUED' } });
    cash.refunds += 28800;
    expect((await stockOf(p1)).onHand).toBe(before + 2);
    const sale = await prisma.system.posSale.findUniqueOrThrow({ where: { id: sale1.saleId } });
    expect(sale.status).toBe('VOIDED');
    await expect(prisma.system.posSale.delete({ where: { id: sale1.saleId } })).rejects.toThrow();
    await expect(prisma.system.posSale.update({ where: { id: sale1.saleId }, data: { total: 1 } })).rejects.toThrow();
    expect((await prisma.system.order.findUniqueOrThrow({ where: { id: sale.orderId } })).status).toBe('RETURNED');
    // Repetir la anulación es idempotente.
    const again = await http.post(`/api/pos/sales/${sale1.saleId}/void`).set(auth(cashier)).send({ reason: 'Otra vez', supervisorApproval: tok.body.token }).expect(200);
    expect(again.body).toMatchObject({ status: 'VOIDED', replayed: true });
    const note = await processDoc(a, r.body.creditNote.id);
    expect(note).toMatchObject({ type: 'CREDIT_NOTE', status: 'ACCEPTED', relatedDocumentId: sale1.document.id, fullCredit: true });
    expect((await prisma.system.electronicDocument.findUniqueOrThrow({ where: { id: sale1.document.id } })).status).toBe('VOIDED');
    expect(await prisma.system.auditLog.count({ where: { merchantId: a.merchantId, action: 'pos.sale.void', entityId: sale1.saleId } })).toBe(1);
  });

  it('ventas del turno: listado reciente primero, búsqueda, filtro por medio, permisos y netos sin anuladas', async () => {
    const r = await http.get(`/api/pos/sessions/${S1}/sales`).set(auth(cashier)).expect(200);
    expect(r.body.items.length).toBeGreaterThan(1);
    const times = r.body.items.map((i: { createdAt: string }) => new Date(i.createdAt).getTime());
    expect([...times].sort((x, y) => y - x)).toEqual(times);
    const voided = r.body.items.find((i: { id: string }) => i.id === sale1.saleId);
    expect(voided).toMatchObject({ status: 'VOIDED', voidReason: 'Cliente devolvió todo' });
    expect(voided.creditNote).toBeTruthy();
    // Netos: solo ventas no anuladas (cuadran con el arqueo).
    const active = r.body.items.filter((i: { status: string }) => i.status === 'COMPLETED');
    expect(r.body.totals.net).toBe(active.reduce((t: number, i: { total: number }) => t + i.total, 0));
    expect(r.body.totals.voided).toBeGreaterThanOrEqual(1);
    expect(r.body.totals.netByMethod.CASH).toBe(active.reduce((t: number, i: { byMethod: { CASH?: number } }) => t + (i.byMethod.CASH ?? 0), 0));
    // Filtro por medio y búsqueda por número.
    const card = await http.get(`/api/pos/sessions/${S1}/sales?method=CARD`).set(auth(cashier)).expect(200);
    expect(card.body.items.every((i: { methods: string[] }) => i.methods.includes('CARD'))).toBe(true);
    const one = r.body.items[0];
    const byNo = await http.get(`/api/pos/sessions/${S1}/sales?q=${encodeURIComponent(one.provisionalNumber)}`).set(auth(cashier)).expect(200);
    expect(byNo.body.items.map((i: { id: string }) => i.id)).toContain(one.id);
    // Otra cajera no ve este turno ni sus ventas; el dueño sí.
    await http.get(`/api/pos/sessions/${S1}/sales`).set(auth(cashier2)).expect(404);
    const rc = await http.get(`/api/pos/sales/${one.id}/receipt`).set(auth(cashier2));
    expect([403, 404]).toContain(rc.status); // otra sede (403) u otro turno (404): nunca ve la venta
    await http.get(`/api/pos/sessions/${S1}/sales`).set(auth(a.token)).expect(200);
    await http.get(`/api/pos/sessions/${S1}/sales`).set(auth(b.token)).expect(404);
    // Motivo obligatorio para anular.
    const target = active[0];
    const tok = await approve(cashier, 'void', target.total).expect(200);
    await http.post(`/api/pos/sales/${target.id}/void`).set(auth(cashier)).send({ reason: '', supervisorApproval: tok.body.token }).expect(400);
  });

  it('cierre: arqueo por denominaciones, esperado vs contado y números del informe Z', async () => {
    const expectedCash = 100000 + cash.sales - cash.refunds + cash.ins - cash.outs;
    const counted: DenominationCount = { bills: { '100000': 1, '20000': 2, '5000': 1 }, coins: { '500': 3 } };
    const countedCash = countCash(counted);
    // Otro usuario (no supervisor) no puede cerrar el turno.
    await http.post(`/api/pos/sessions/${S1}/close`).set(auth(seller)).send({ sessionClientId: S1, counted, closedAt: new Date().toISOString() }).expect(403);
    const c = await http.post(`/api/pos/sessions/${S1}/close`).set(auth(cashier)).send({ sessionClientId: S1, counted, countedOther: { CARD: 6900 }, closedAt: new Date().toISOString() }).expect(200);
    expect(c.body).toMatchObject({ cashExpected: expectedCash, cashCounted: countedCash, cashDifference: countedCash - expectedCash, closedWithPending: false });
    expect(c.body.expectedByMethod).toMatchObject({ CASH: expectedCash, CARD: cash.card, NEQUI: 0 });
    expect(c.body.differenceByMethod).toMatchObject({ CASH: countedCash - expectedCash, CARD: 0 });
    expect(c.body.zReportUrl).toMatch(/^memory:\/\/m\/.+\/pos\/z-reports\//);
    // Cerrar otra vez: idempotente (mismos números).
    const again = await http.post(`/api/pos/sessions/${S1}/close`).set(auth(cashier)).send({ sessionClientId: S1, counted: { bills: {}, coins: {} }, closedAt: new Date().toISOString() }).expect(200);
    expect(again.body).toMatchObject({ cashCounted: countedCash, replayed: true });
    const s = await prisma.system.cashSession.findFirstOrThrow({ where: { clientId: S1 } });
    const z = await http.get(`/api/pos/sessions/${s.id}/z-report`).set(auth(cashier)).expect(200);
    expect(z.body.url).toBe(c.body.zReportUrl);
    const pdf = await app.get(StorageService).get(s.zReportKey!);
    expect(pdf!.subarray(0, 5).toString()).toBe('%PDF-');
    const data = await runAsMerchant(a.merchantId, () => app.get(PosSessionsService).zData(s));
    expect(data).toMatchObject({ register: 'Caja 1', cashier: 'Usuario CASHIER', openingFloat: 100000, salesCount: 4, voidedCount: 1, ins: 10000, outs: 5000, cashExpected: expectedCash, cashCounted: countedCash });
    expect(data.salesByMethod).toMatchObject({ CASH: cash.sales, CARD: 6900 });
    expect(data.refundsByMethod.CASH).toBe(28800);
    expect(data.documents.pos).toMatchObject({ from: 'POS1', to: 'POS5', count: 5 });
    expect(data.provisional).toEqual({ from: 'C1-000001', to: `C1-${String(provisional).padStart(6, '0')}` });
    // Turno cerrado: inmutable en la base y sin ventas en línea.
    await expect(prisma.system.cashSession.update({ where: { id: s.id }, data: { openingFloat: 1 } })).rejects.toThrow();
    const late = await http.post('/api/pos/sales').set(auth(cashier)).send(saleBody()).expect(409);
    expect(late.body.code).toBe('SESSION_CLOSED');
    await http.post(`/api/pos/sessions/${S1}/movements`).set(auth(cashier)).send({ clientId: randomUUID(), sessionClientId: S1, type: 'IN', amount: 1, reason: 'Tarde', createdAt: new Date().toISOString() }).expect(409);
  });

  it('anulación: solo ventas del turno abierto (las de turnos cerrados se corrigen desde Pedidos/Facturación)', async () => {
    const r = await http.get(`/api/pos/sessions/${S1}/sales`).set(auth(a.token)).expect(200);
    expect(r.body.session.status).toBe('CLOSED');
    const target = r.body.items.find((i: { status: string }) => i.status === 'COMPLETED');
    const tok = await approve(a.token, 'void', target.total).expect(200);
    const res = await http.post(`/api/pos/sales/${target.id}/void`).set(auth(a.token)).send({ reason: 'Turno ya cerrado', supervisorApproval: tok.body.token }).expect(409);
    expect(res.body.code).toBe('SESSION_CLOSED');
    expect((await prisma.system.posSale.findUniqueOrThrow({ where: { id: target.id } })).status).toBe('COMPLETED');
  });

  it('sincronización offline: orden por seq, faltante sin stock negativo, contingencia, reenvío sin efectos', async () => {
    const S2 = randomUUID();
    const saleAt = new Date(Date.now() - 10 * 60_000).toISOString();
    const shortageSale = { clientId: randomUUID(), sessionClientId: S2, provisionalNumber: 'C2-000001', createdAt: saleAt, lines: [{ variantId: p3, quantity: 5, unitPrice: 2000 }], payments: [{ method: 'CASH', amount: 10000 }], document: 'POS', offline: true };
    const cheaper = { clientId: randomUUID(), sessionClientId: S2, provisionalNumber: 'C2-000002', createdAt: saleAt, lines: [{ variantId: p2, quantity: 1, unitPrice: 4500 }], payments: [{ method: 'NEQUI', amount: 4500, reference: 'NQ-1' }], document: 'POS', offline: true };
    const ops = [
      { seq: 3, kind: 'movement', payload: { clientId: randomUUID(), sessionClientId: S2, type: 'WITHDRAWAL', amount: 2000, reason: 'Retiro a caja fuerte', createdAt: saleAt } },
      { seq: 1, kind: 'openSession', payload: { clientId: S2, registerId: r1, openingFloat: 50000, openedAt: new Date(Date.now() - 3600_000).toISOString(), deviceId: D2 } },
      { seq: 4, kind: 'sale', payload: cheaper },
      { seq: 2, kind: 'sale', payload: shortageSale },
    ];
    const res = await http.post('/api/pos/sync').set(auth(cashier)).send({ deviceId: D2, ops }).expect(200);
    expect(res.body.results.map((x: { seq: number }) => x.seq)).toEqual([1, 2, 3, 4]);
    expect(res.body.results.every((x: { ok: boolean }) => x.ok)).toBe(true);
    const short = res.body.results[1].result;
    expect(short.warnings.join(' ')).toMatch(/Sobreventa: Llavero POS \(3 und\./);
    expect(res.body.results[3].result.warnings.join(' ')).toMatch(/diferencia se registra como descuento/);
    const lvl = await stockOf(p3);
    expect(lvl.onHand).toBe(0);
    expect(lvl.onHand).toBeGreaterThanOrEqual(0);
    const kardex = await prisma.system.inventoryMovement.findMany({ where: { merchantId: a.merchantId, variantId: p3, referenceId: short.orderId } });
    expect(kardex.map((k) => k.quantity).sort()).toEqual([-2, 0]);
    expect(kardex.find((k) => k.quantity === 0)!.note).toMatch(/SOBREVENTA/);
    expect(await prisma.system.securityAlert.count({ where: { merchantId: a.merchantId, type: 'pos.stock_shortage' } })).toBe(1);
    // Documento en contingencia con la fecha/hora de la venta.
    const doc = await prisma.system.electronicDocument.findUniqueOrThrow({ where: { id: short.document.id } });
    expect(doc).toMatchObject({ type: 'POS', contingency: true });
    expect(doc.issueDate!.toISOString()).toBe(saleAt);
    const accepted = await processDoc(a, doc.id);
    expect(accepted.status).toBe('ACCEPTED');
    const counts = async () => ({
      sales: await prisma.system.posSale.count({ where: { merchantId: a.merchantId } }),
      orders: await prisma.system.order.count({ where: { merchantId: a.merchantId } }),
      movements: await prisma.system.cashMovement.count({ where: { merchantId: a.merchantId } }),
      docs: await prisma.system.electronicDocument.count({ where: { merchantId: a.merchantId } }),
      p2: (await stockOf(p2)).onHand,
    });
    const before = await counts();
    for (let i = 0; i < 2; i++) {
      const again = await http.post('/api/pos/sync').set(auth(cashier)).send({ deviceId: D2, ops }).expect(200);
      expect(again.body.results.every((x: { ok: boolean; result: { replayed: boolean } }) => x.ok && x.result.replayed)).toBe(true);
    }
    expect(await counts()).toEqual(before);

    // Una operación fallida (pagos inválidos) detiene las siguientes del mismo turno y queda pendiente para el cierre.
    const bad = { ...cheaper, clientId: randomUUID(), provisionalNumber: 'C2-000003', payments: [{ method: 'CASH', amount: 1 }] };
    const outMov = { clientId: randomUUID(), sessionClientId: S2, type: 'OUT', amount: 1000, reason: 'Compra de bolsas', createdAt: saleAt };
    const f = await http.post('/api/pos/sync').set(auth(cashier)).send({ deviceId: D2, ops: [{ seq: 5, kind: 'sale', payload: bad }, { seq: 6, kind: 'movement', payload: outMov }] }).expect(200);
    expect(f.body.results[0]).toMatchObject({ ok: false, error: { status: 400, code: 'PAYMENT_INVALID', retryable: false } });
    expect(f.body.results[1]).toMatchObject({ ok: false, error: { code: 'SKIPPED_PREVIOUS_FAILED' } });
    const close = { sessionClientId: S2, counted: { bills: { '50000': 1, '10000': 1 }, coins: {} }, closedAt: new Date().toISOString() };
    const p = await http.post(`/api/pos/sessions/${S2}/close`).set(auth(cashier)).send(close).expect(409);
    expect(p.body).toMatchObject({ code: 'PENDING_OPS', details: { pending: 2 } });
    const forced = await http.post(`/api/pos/sessions/${S2}/close`).set(auth(cashier)).send({ ...close, forceWithPending: true }).expect(200);
    // Esperado: base 50.000 + 10.000 efectivo − 2.000 retiro = 58.000 (Nequi 4.500 aparte).
    expect(forced.body).toMatchObject({ closedWithPending: true, cashExpected: 58000, cashCounted: 60000, cashDifference: 2000 });
    expect(forced.body.expectedByMethod.NEQUI).toBe(4500);
  });

  it('aislamiento: otra cajera no ve turnos ajenos; otro comercio no ve nada', async () => {
    const S3 = randomUUID();
    const o = await http.post('/api/pos/sessions/open').set(auth(cashier2)).send({ clientId: S3, registerId: r3, openingFloat: 0, openedAt: new Date().toISOString(), deviceId: 'device-norte-01' }).expect(201);
    expect((await http.get('/api/pos/registers').set(auth(cashier2))).body.map((x: { id: string }) => x.id)).toEqual([r3]);
    await http.get(`/api/pos/sessions/${o.body.id}/z-report`).set(auth(cashier)).expect(403);
    await http.post(`/api/pos/sessions/${S3}/close`).set(auth(cashier)).send({ sessionClientId: S3, counted: { bills: {}, coins: {} }, closedAt: new Date().toISOString() }).expect(403);
    await http.post('/api/pos/sales').set(auth(cashier)).send(saleBody({ sessionClientId: S3 })).expect(403);
    const seller1 = await prisma.system.cashSession.findFirstOrThrow({ where: { merchantId: a.merchantId, registerId: r2, status: 'OPEN' } });
    expect((await http.get(`/api/pos/sessions/${seller1.id}/z-report`).set(auth(cashier)).expect(403)).body.code).toBe('SESSION_NOT_YOURS');
    // Registros visibles al supervisor: detalle del turno ajeno; para la cajera solo "ocupada".
    const own = (await http.get('/api/pos/registers').set(auth(cashier))).body.find((x: { id: string }) => x.id === r2);
    expect(own).toMatchObject({ busy: true, openSession: null });
    const adm = (await http.get('/api/pos/registers').set(auth(a.token))).body.find((x: { id: string }) => x.id === r2);
    expect(adm.openSession).toMatchObject({ cashierName: 'Usuario SELLER' });

    // Comercio B.
    expect((await http.get('/api/pos/registers').set(auth(b.token))).body).toEqual([]);
    await http.get(`/api/pos/sales/${sale1.saleId}/receipt`).set(auth(b.token)).expect(404);
    const s = await prisma.system.cashSession.findFirstOrThrow({ where: { clientId: S1 } });
    await http.get(`/api/pos/sessions/${s.id}/z-report`).set(auth(b.token)).expect(404);
    const bLoc = (await http.get('/api/locations').set(auth(b.token))).body[0].id;
    const bReg = (await http.post('/api/pos/registers').set(auth(b.token)).send({ name: 'Caja B', locationId: bLoc }).expect(201)).body.id;
    await http.post('/api/pos/sessions/open').set(auth(b.token)).send({ clientId: randomUUID(), registerId: r1, openingFloat: 0, openedAt: new Date().toISOString(), deviceId: 'device-b-0001' }).expect(404);
    await http.post('/api/pos/sales').set(auth(b.token)).send(saleBody({ sessionClientId: S1 })).expect(404);
    expect(bReg).toBeTruthy();
    // RLS: con el tenant B la base no devuelve ventas de A aunque se consulte sin filtro.
    const rows = await prisma.base.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.merchant_id', ${b.merchantId}, true)`;
      return tx.$queryRaw<Array<{ n: bigint }>>`SELECT count(*)::bigint AS n FROM "PosSale"`;
    });
    expect(Number(rows[0]!.n)).toBe(0);
  });

  it('reportes: por caja, cajero, medio, hora y turnos con diferencias; exportación xlsx', async () => {
    const r = await http.get('/api/pos/reports').set(auth(a.token)).expect(200);
    expect(r.body.totals).toMatchObject({ voidedCount: 1, voidedTotal: 28800, shortageCount: 1, offlineCount: 2 });
    expect(r.body.totals.salesCount).toBe(6);
    expect(r.body.byMethod).toMatchObject({ CARD: 6900, NEQUI: 4500 });
    expect(r.body.byRegister.find((x: { registerId: string }) => x.registerId === r1)).toMatchObject({ name: 'Caja 1', voidedCount: 1 });
    expect(r.body.byCashier[0]).toMatchObject({ name: 'Usuario CASHIER' });
    expect(r.body.byHour.length).toBeGreaterThan(0);
    const closed = r.body.sessions.filter((x: { status: string }) => x.status === 'CLOSED');
    expect(closed.length).toBe(2);
    expect(closed.find((x: { closedWithPending: boolean }) => x.closedWithPending).cashDifference).toBe(2000);
    const f = await http.get(`/api/pos/reports?registerId=${r3}`).set(auth(a.token)).expect(200);
    expect(f.body.totals.salesCount).toBe(0);
    const x = await http.get('/api/pos/reports/export').set(auth(a.token)).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(x.status).toBe(200);
    expect(x.headers['content-type']).toMatch(/spreadsheetml/);
    expect((x.body as Buffer).subarray(0, 2).toString()).toBe('PK');
    // Solo lectura (y contador): ven reportes, turnos e informes Z, pero no venden.
    const wh = await prisma.system.user.findFirstOrThrow({ where: { name: 'Usuario WAREHOUSE', memberships: { some: { merchantId: a.merchantId } } } });
    await prisma.system.membership.updateMany({ where: { userId: wh.id, merchantId: a.merchantId }, data: { role: 'READONLY' } });
    await app.get(RedisService).delPrefix('principal:');
    await http.get('/api/pos/reports').set(auth(warehouse)).expect(200);
    const list = await http.get('/api/pos/sessions?status=CLOSED').set(auth(warehouse)).expect(200);
    expect(list.body.length).toBe(2);
    const det = await http.get(`/api/pos/sessions/${list.body[0].id}`).set(auth(warehouse)).expect(200);
    expect(det.body).toMatchObject({ status: 'CLOSED', zReportAvailable: true });
    await http.get(`/api/pos/sessions/${list.body[0].id}/z-report`).set(auth(warehouse)).expect(200);
    await http.post('/api/pos/sales').set(auth(warehouse)).send(saleBody()).expect(403);
    // La cajera solo lista sus propios turnos.
    const mine = await http.get('/api/pos/sessions').set(auth(cashier)).expect(200);
    expect(mine.body.every((x: { cashierName: string }) => x.cashierName === 'Usuario CASHIER')).toBe(true);
    // Configuración del POS (panel): PATCH parcial.
    const st = await http.patch('/api/pos/settings').set(auth(a.token)).send({ discountSupervisorPct: 15, receiptFooter: 'Vuelve pronto' }).expect(200);
    expect(st.body).toMatchObject({ discountSupervisorPct: 15, defaultDocument: 'POS', receiptFooter: 'Vuelve pronto', einvoicingReady: true });
    await http.patch('/api/pos/settings').set(auth(cashier)).send({ discountSupervisorPct: 90 }).expect(403);
  });

  it('comprobante de caja: imagen por el pipeline seguro; archivos que no son imagen se rechazan; plan exigido', async () => {
    const sharp = (await import('sharp')).default;
    const png = await sharp({ create: { width: 40, height: 40, channels: 3, background: { r: 200, g: 10, b: 10 } } }).png().toBuffer();
    const up = await http.post('/api/pos/uploads').set(auth(a.token)).attach('file', png, 'recibo.png').expect(201);
    expect(up.body.key).toMatch(new RegExp(`^m/${a.merchantId}/pos/[0-9a-f-]+\.webp$`));
    await http.post('/api/pos/uploads').set(auth(a.token)).attach('file', Buffer.from('<script>alert(1)</script>'), 'x.png').expect(400);
    await http.post('/api/pos/uploads').set(auth(free.token)).attach('file', png, 'recibo.png').expect(403);
  });
});
