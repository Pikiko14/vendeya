import type { NestExpressApplication } from '@nestjs/platform-express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { auth, createTestApp, registerMerchant, setPlan, TestMerchant } from './helpers';

/**
 * POS — cierre de caja con diferencia: bajo el umbral se cierra normal; sobre el umbral exige PIN de
 * supervisor (acción `cash_close_diff`) y motivo, validado en el servidor. Sin conexión el cierre se
 * acepta pero queda marcado y alertado.
 */
describe('POS — cierre de caja con diferencia (umbral + supervisor)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let prisma: PrismaService;
  let m: TestMerchant;
  let ownerId: string;
  let loc: string;
  let variant: string;
  let n = 0;
  const PIN = '4826';
  const EMPTY = { bills: {}, coins: {} };

  /** Caja nueva + turno abierto (base 0) + una venta en efectivo → efectivo esperado = `cash`. */
  const shift = async (cash: number) => {
    n += 1;
    const register = (await http.post('/api/pos/registers').set(auth(m.token)).send({ name: `Caja cierre ${n}`, locationId: loc }).expect(201)).body.id;
    const clientId = randomUUID();
    const deviceId = `equipo-cierre-${n}-abcdef`;
    await http.post('/api/pos/sessions/open').set(auth(m.token)).send({ clientId, registerId: register, openingFloat: 0, openedAt: new Date().toISOString(), deviceId }).expect(201);
    await http
      .post('/api/pos/sales')
      .set(auth(m.token))
      .send({ clientId: randomUUID(), sessionClientId: clientId, provisionalNumber: `C${n}-000001`, createdAt: new Date().toISOString(), lines: [{ variantId: variant, quantity: cash / 10000, unitPrice: 10000 }], payments: [{ method: 'CASH', amount: cash }], document: 'NONE' })
      .expect(201);
    return { clientId, deviceId };
  };
  const closeBody = (sessionClientId: string, over: Record<string, unknown> = {}) => ({ sessionClientId, counted: EMPTY, closedAt: new Date().toISOString(), ...over });
  const approve = (amount: number, saleClientId?: string) =>
    http.post('/api/pos/supervisor/approve').set(auth(m.token)).send({ userEmail: m.email, pin: PIN, action: 'cash_close_diff', amount, ...(saleClientId ? { saleClientId } : {}) });

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
    prisma = app.get(PrismaService);
    m = await registerMerchant(app, 'POS Cierre');
    await setPlan(app, m.merchantId, 'PRO');
    ownerId = (await prisma.system.user.findFirstOrThrow({ where: { email: m.email } })).id;
    loc = (await http.get('/api/locations').set(auth(m.token))).body[0].id;
    variant = (await http.post('/api/products').set(auth(m.token)).send({ name: 'Producto cierre', basePrice: 10000, taxCode: 'EXCLUIDO' }).expect(201)).body.variants[0].id;
    await http.post('/api/inventory/entries').set(auth(m.token)).send({ locationId: loc, items: [{ variantId: variant, quantity: 1000, unitCost: 5000 }] }).expect(201);
    await http.post('/api/pos/supervisor/pin').set(auth(m.token)).send({ pin: PIN }).expect(200);
  });
  afterAll(() => app.close());

  it('umbral: $50.000 por defecto, visible en el catálogo del POS; cambiarlo queda auditado', async () => {
    expect((await http.get('/api/pos/settings').set(auth(m.token)).expect(200)).body.cashDiffSupervisorThreshold).toBe(50000);
    const cat = (await http.get(`/api/pos/catalog?locationId=${loc}`).set(auth(m.token)).expect(200)).body;
    expect(cat.settings.cashDiffSupervisorThreshold).toBe(50000);
    await http.patch('/api/pos/settings').set(auth(m.token)).send({ cashDiffSupervisorThreshold: -1 }).expect(400);
    await http.patch('/api/pos/settings').set(auth(m.token)).send({ cashDiffSupervisorThreshold: 1.5 }).expect(400);
    const r = await http.patch('/api/pos/settings').set(auth(m.token)).send({ cashDiffSupervisorThreshold: 80000 }).expect(200);
    expect(r.body.cashDiffSupervisorThreshold).toBe(80000);
    const log = await prisma.system.auditLog.findFirst({ where: { merchantId: m.merchantId, action: 'pos.settings' }, orderBy: { createdAt: 'desc' } });
    expect(JSON.stringify(log?.after)).toMatch(/"cashDiffSupervisorThreshold":80000/);
    await http.patch('/api/pos/settings').set(auth(m.token)).send({ cashDiffSupervisorThreshold: 50000 }).expect(200);
  });

  it('diferencia bajo el umbral: cierra sin pedir supervisor', async () => {
    const s = await shift(100000);
    // Contado $70.000 → faltante $30.000 (< $50.000).
    const c = await http.post(`/api/pos/sessions/${s.clientId}/close`).set(auth(m.token)).send(closeBody(s.clientId, { counted: { bills: { '50000': 1, '20000': 1 }, coins: {} } })).expect(200);
    expect(c.body).toMatchObject({ cashExpected: 100000, cashCounted: 70000, cashDifference: -30000, closeUnapproved: false, closeApprovedById: null });
  });

  it('sobre el umbral en línea: sin aprobación se rechaza; con PIN + motivo cierra y guarda quién aprobó', async () => {
    const s = await shift(150000);
    const url = `/api/pos/sessions/${s.clientId}/close`;
    // Sin aprobación (caja en $0 con $150.000 esperados).
    let r = await http.post(url).set(auth(m.token)).send(closeBody(s.clientId, { reason: 'Se llevaron el efectivo al banco' })).expect(403);
    expect(r.body.code).toBe('CLOSE_APPROVAL_REQUIRED');
    expect(r.body.message).toMatch(/faltante de \$\s?150\.000/);
    expect(r.body.details).toMatchObject({ cashDifference: -150000, threshold: 50000 });
    // Token por un monto menor → no alcanza.
    const small = await approve(100000, s.clientId).expect(200);
    r = await http.post(url).set(auth(m.token)).send(closeBody(s.clientId, { reason: 'Se llevaron el efectivo al banco', supervisorApproval: small.body.token })).expect(403);
    expect(r.body.code).toBe('CLOSE_APPROVAL_REQUIRED');
    // Token de otra acción → no sirve.
    const other = await http.post('/api/pos/supervisor/approve').set(auth(m.token)).send({ userEmail: m.email, pin: PIN, action: 'void', amount: 150000 }).expect(200);
    await http.post(url).set(auth(m.token)).send(closeBody(s.clientId, { reason: 'Se llevaron el efectivo al banco', supervisorApproval: other.body.token })).expect(403);
    // Token válido pero sin motivo (o muy corto) → 400.
    const ok = await approve(150000, s.clientId).expect(200);
    r = await http.post(url).set(auth(m.token)).send(closeBody(s.clientId, { reason: 'mal', supervisorApproval: ok.body.token })).expect(400);
    expect(r.body.code).toBe('CLOSE_REASON_REQUIRED');
    // Token + motivo → cerrado y guardado.
    const c = await http.post(url).set(auth(m.token)).send(closeBody(s.clientId, { reason: 'Se llevaron el efectivo al banco', supervisorApproval: ok.body.token })).expect(200);
    expect(c.body).toMatchObject({ status: 'CLOSED', cashDifference: -150000, closeReason: 'Se llevaron el efectivo al banco', closeApprovedById: ownerId, closeUnapproved: false });
    const saved = await prisma.system.cashSession.findFirstOrThrow({ where: { clientId: s.clientId } });
    expect(saved).toMatchObject({ closeReason: 'Se llevaron el efectivo al banco', closeApprovedById: ownerId, closeUnapproved: false });
    expect(saved.closeApprovalId).toBeTruthy();
    const approval = await prisma.system.posApproval.findUniqueOrThrow({ where: { id: saved.closeApprovalId! } });
    expect(approval).toMatchObject({ action: 'cash_close_diff', amount: 150000, usedForId: saved.id });
    const log = await prisma.system.auditLog.findFirst({ where: { merchantId: m.merchantId, action: 'pos.session.close', entityId: saved.id } });
    expect(log?.after).toMatchObject({ approvalRequired: true, closeApprovedById: ownerId, closeReason: 'Se llevaron el efectivo al banco' });

    // El mismo token no sirve para otro turno (ligado al turno y de un solo uso).
    const s2 = await shift(150000);
    r = await http.post(`/api/pos/sessions/${s2.clientId}/close`).set(auth(m.token)).send(closeBody(s2.clientId, { reason: 'Faltante sin explicar', supervisorApproval: ok.body.token })).expect(403);
    const ok2 = await approve(150000).expect(200); // sin turno: válido para cualquiera, pero un solo uso
    await http.post(`/api/pos/sessions/${s2.clientId}/close`).set(auth(m.token)).send(closeBody(s2.clientId, { reason: 'Faltante sin explicar', supervisorApproval: ok2.body.token })).expect(200);
  });

  it('sobrante sobre el umbral también exige supervisor', async () => {
    const s = await shift(10000);
    // Contado $100.000 con $10.000 esperados → sobrante $90.000.
    const r = await http.post(`/api/pos/sessions/${s.clientId}/close`).set(auth(m.token)).send(closeBody(s.clientId, { counted: { bills: { '100000': 1 }, coins: {} } })).expect(403);
    expect(r.body.message).toMatch(/sobrante/);
  });

  it('por la cola: en línea sin aprobación falla (no reintentable); sin conexión se acepta, se marca y alerta', async () => {
    const s = await shift(200000);
    const online = await http
      .post('/api/pos/sync')
      .set(auth(m.token))
      .send({ deviceId: s.deviceId, ops: [{ seq: 1, kind: 'closeSession', payload: closeBody(s.clientId) }] })
      .expect((res) => {
        if (![200, 201].includes(res.status)) throw new Error(`${res.status} ${JSON.stringify(res.body)}`);
      });
    const first = online.body.results[0];
    expect(first).toMatchObject({ ok: false, error: { status: 403, code: 'CLOSE_APPROVAL_REQUIRED', retryable: false } });
    expect((await prisma.system.cashSession.findFirstOrThrow({ where: { clientId: s.clientId } })).status).toBe('OPEN');

    const offline = await http
      .post('/api/pos/sync')
      .set(auth(m.token))
      .send({ deviceId: s.deviceId, ops: [{ seq: 2, kind: 'closeSession', payload: closeBody(s.clientId, { offline: true }) }] })
      .expect((res) => {
        if (![200, 201].includes(res.status)) throw new Error(`${res.status} ${JSON.stringify(res.body)}`);
      });
    expect(offline.body.results[0]).toMatchObject({ ok: true, result: { status: 'CLOSED', cashDifference: -200000, closeUnapproved: true, closeApprovedById: null } });
    const saved = await prisma.system.cashSession.findFirstOrThrow({ where: { clientId: s.clientId } });
    expect(saved.closeUnapproved).toBe(true);
    const alert = await prisma.system.securityAlert.findFirst({ where: { merchantId: m.merchantId, type: 'pos.close_diff_unapproved' } });
    expect(alert).toBeTruthy();
    expect(alert?.details).toMatchObject({ sessionId: saved.id, cashDifference: -200000, offline: true });
  });

  it('umbral 0: cualquier diferencia exige supervisor; sin diferencia no', async () => {
    await http.patch('/api/pos/settings').set(auth(m.token)).send({ cashDiffSupervisorThreshold: 0 }).expect(200);
    const s = await shift(10000);
    await http.post(`/api/pos/sessions/${s.clientId}/close`).set(auth(m.token)).send(closeBody(s.clientId, { counted: { bills: { '5000': 1 }, coins: {} } })).expect(403);
    await http.post(`/api/pos/sessions/${s.clientId}/close`).set(auth(m.token)).send(closeBody(s.clientId, { counted: { bills: { '10000': 1 }, coins: {} } })).expect(200);
    await http.patch('/api/pos/settings').set(auth(m.token)).send({ cashDiffSupervisorThreshold: 50000 }).expect(200);
  });
});
