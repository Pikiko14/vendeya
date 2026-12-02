import type { NestExpressApplication } from '@nestjs/platform-express';
import { ACCOUNTING_MESSAGES } from '@vendeya/shared';
import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { AccountingPostingService, type SourceRef } from '../src/accounting/accounting-posting.service';
import { runAsMerchant } from '../src/common/context';
import { RedisService } from '../src/common/redis.service';
import { MailService } from '../src/mail/mail.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { auth, createTestApp, registerMerchant, setPlan, TestMerchant, uniq } from './helpers';

/**
 * Fase 16 — Contabilidad: PUC, partida doble, comprobantes inmutables con consecutivo sin huecos,
 * periodos, contabilización automática idempotente (ventas con IVA/INC, costo, recaudos con comisión,
 * reversos, arqueo, mermas, compras), pendientes, informes, exportación, planes, roles y multi-tenant.
 */
describe('Fase 16 — Contabilidad', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let prisma: PrismaService;
  let posting: AccountingPostingService;
  let a: TestMerchant;
  let b: TestMerchant;
  let free: TestMerchant;
  let loc: string;
  let pIva: string; // IVA 19 %, $11.900, costo $6.000
  let pInc: string; // INC 8 %, $10.800, costo $4.000
  let pEx: string; // excluido, $5.000, costo $2.500
  let register: string;
  let cashier: string;
  let seller: string;
  let accountant: string;
  let readonly: string;
  const S1 = randomUUID();
  const PIN = '4826';
  let posSale: { saleId: string; orderId: string };
  const today = new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
  const month = today.slice(0, 7);
  const prevMonth = (() => {
    const [y, m] = month.split('-').map(Number) as [number, number];
    return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  })();
  const startDate = new Date(Date.now() - 70 * 86_400_000).toISOString().slice(0, 10);

  const run = <T>(m: TestMerchant, fn: () => Promise<T>) => runAsMerchant(m.merchantId, fn);
  const proc = (m: TestMerchant, src: SourceRef) => run(m, () => posting.processSource(src));
  const accountId = async (m: TestMerchant, code: string) => (await prisma.system.accountingAccount.findFirstOrThrow({ where: { merchantId: m.merchantId, code } })).id;
  const voucher = (id: string) => prisma.system.accountingVoucher.findUniqueOrThrow({ where: { id }, include: { entries: true } });
  /** Débitos y créditos por código de cuenta de un comprobante. */
  const byCode = async (id: string) => {
    const v = await voucher(id);
    const accounts = await prisma.system.accountingAccount.findMany({ where: { id: { in: v.entries.map((e) => e.accountId) } } });
    const code = new Map(accounts.map((x) => [x.id, x.code]));
    const out: Record<string, { debit: number; credit: number }> = {};
    for (const e of v.entries) {
      const k = code.get(e.accountId)!;
      out[k] = { debit: (out[k]?.debit ?? 0) + e.debit, credit: (out[k]?.credit ?? 0) + e.credit };
    }
    return { v, lines: out };
  };
  const expectBalanced = (v: { status: string; totalDebit: number; totalCredit: number; number: number | null; entries: Array<{ debit: number; credit: number }> }) => {
    const d = v.entries.reduce((s, e) => s + e.debit, 0);
    const c = v.entries.reduce((s, e) => s + e.credit, 0);
    expect(v.status).toBe('POSTED');
    expect(v.number).toBeGreaterThan(0);
    expect(d).toBe(c);
    expect(d).toBeGreaterThan(0);
    expect(v.totalDebit).toBe(d);
    expect(v.totalCredit).toBe(c);
    for (const e of v.entries) expect((e.debit > 0) !== (e.credit > 0)).toBe(true);
  };

  const invite = async (m: TestMerchant, role: string, locationIds: string[]) => {
    const email = `${role.toLowerCase()}-${uniq()}@test.co`;
    await http.post('/api/users/invitations').set(auth(m.token)).send({ email, role, locationIds }).expect(201);
    const mail = app.get(MailService).outbox.find((x) => x.to === email)!;
    const token = /token=([\w-]+)/.exec(mail.text)![1];
    const acc = await http.post('/api/invitations/accept').send({ token, name: `Usuario ${role}`, password: 'ClaveSegura123' }).expect(201);
    return acc.body.accessToken as string;
  };
  const product = async (m: TestMerchant, name: string, basePrice: number, taxCode: string) =>
    (await http.post('/api/products').set(auth(m.token)).send({ name, basePrice, taxCode }).expect(201)).body.variants[0].id as string;
  const setupBody = { businessType: 'RETAIL', framework: 'MICRO', startDate, banks: [{ name: 'Bancolombia', kind: 'BANK' }, { name: 'Nequi', kind: 'WALLET' }] };
  const lines2 = async (m: TestMerchant, debitCode: string, creditCode: string, amount: number, extra: Record<string, unknown> = {}) => [
    { accountId: await accountId(m, debitCode), debit: amount, ...extra },
    { accountId: await accountId(m, creditCode), credit: amount, ...extra },
  ];

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
    prisma = app.get(PrismaService);
    posting = app.get(AccountingPostingService);
    a = await registerMerchant(app, 'Contable A');
    b = await registerMerchant(app, 'Contable B');
    free = await registerMerchant(app, 'Contable Free');
    await setPlan(app, a.merchantId, 'DISTRIBUTOR');
    await setPlan(app, b.merchantId, 'PRO');
    await setPlan(app, free.merchantId, 'FREE');
    await prisma.system.user.updateMany({ where: { email: { in: [a.email, b.email] } }, data: { emailVerifiedAt: new Date() } });
    await app.get(RedisService).delPrefix('principal:');
    loc = (await http.get('/api/locations').set(auth(a.token)).expect(200)).body[0].id;
    pIva = await product(a, 'Camisa', 11900, 'IVA_19');
    pInc = await product(a, 'Almuerzo', 10800, 'INC_8');
    pEx = await product(a, 'Arroz', 5000, 'EXCLUIDO');
    await http
      .post('/api/inventory/entries')
      .set(auth(a.token))
      .send({ locationId: loc, items: [{ variantId: pIva, quantity: 20, unitCost: 6000 }, { variantId: pInc, quantity: 20, unitCost: 4000 }, { variantId: pEx, quantity: 20, unitCost: 2500 }] })
      .expect(201);
    register = (await http.post('/api/pos/registers').set(auth(a.token)).send({ name: 'Caja 1', locationId: loc }).expect(201)).body.id;
    await http.post('/api/pos/supervisor/pin').set(auth(a.token)).send({ pin: PIN }).expect(200);
    cashier = await invite(a, 'CASHIER', [loc]);
    seller = await invite(a, 'SELLER', [loc]);
    accountant = await invite(a, 'ACCOUNTANT', [loc]);
    readonly = await invite(a, 'READONLY', [loc]);
  });
  afterAll(() => app.close());

  it('plan y roles: sin la función del plan → 403; cajero y vendedor sin acceso; contador sí; solo lectura consulta', async () => {
    const r = await http.get('/api/accounting/settings').set(auth(free.token)).expect(403);
    expect(r.body.code).toBe('PLAN_FEATURE_REQUIRED');
    await http.post('/api/accounting/setup').set(auth(free.token)).send(setupBody).expect(403);
    await http.get('/api/accounting/summary').set(auth(cashier)).expect(403);
    await http.get('/api/accounting/vouchers').set(auth(seller)).expect(403);
    await http.post('/api/accounting/setup').set(auth(seller)).send(setupBody).expect(403);
    // Antes de configurar: el inicio indica el siguiente paso con un botón.
    const s0 = (await http.get('/api/accounting/summary').set(auth(accountant)).expect(200)).body;
    expect(s0.configured).toBe(false);
    expect(s0.pending.items[0]).toMatchObject({ kind: 'SETUP', action: { to: '/contabilidad/configuracion' } });
    // Solo lectura no configura.
    await http.post('/api/accounting/setup').set(auth(readonly)).send(setupBody).expect(403);
    expect((await http.get('/api/accounting/settings').set(auth(accountant)).expect(200)).body).toMatchObject({ configured: false, accountantMode: true });
    expect((await http.get('/api/accounting/settings').set(auth(a.token)).expect(200)).body.accountantMode).toBe(false);
  });

  it('asistente: siembra el PUC, centros de costo, bancos/billeteras y reglas; repetirlo no duplica', async () => {
    const r = await http.post('/api/accounting/setup').set(auth(accountant)).send(setupBody).expect(200);
    expect(r.body).toMatchObject({ configured: true, framework: 'MICRO', startDate });
    const count = await prisma.system.accountingAccount.count({ where: { merchantId: a.merchantId } });
    await http.post('/api/accounting/setup').set(auth(a.token)).send(setupBody).expect(200);
    expect(await prisma.system.accountingAccount.count({ where: { merchantId: a.merchantId } })).toBe(count);
    expect(await prisma.system.accountingCostCenter.count({ where: { merchantId: a.merchantId, locationId: loc } })).toBe(1);
    const accounts = (await http.get('/api/accounting/accounts').set(auth(readonly)).expect(200)).body as Array<Record<string, unknown>>;
    expect(accounts.find((x) => x.code === '13050501')).toMatchObject({ friendlyName: 'Dinero que te deben tus clientes', postable: true, level: 5, nature: 'DEBIT', requiresThirdParty: true, parentCode: '130505' });
    expect(accounts.find((x) => x.code === '1105')).toMatchObject({ postable: false, level: 3 });
    expect(accounts.find((x) => x.code === '11100501')).toMatchObject({ name: 'Bancolombia' });
    expect(accounts.find((x) => x.code === '11200501')).toMatchObject({ name: 'Nequi' });
    const settings = (await http.get('/api/accounting/settings').set(auth(a.token)).expect(200)).body;
    expect(settings.paymentAccounts.find((p: { method: string }) => p.method === 'NEQUI').accountId).toBe(await accountId(a, '11200501'));
    // Comisiones por medio de pago (pasarela y datáfono).
    await http.patch('/api/accounting/settings').set(auth(accountant)).send({ fees: [{ method: 'ONLINE', pct: 2.99, fixed: 900 }, { method: 'CARD', pct: 3 }] }).expect(200);
    await http.patch('/api/accounting/settings').set(auth(readonly)).send({ fees: [] }).expect(403);
    expect((await http.patch('/api/accounting/settings').set(auth(readonly)).send({ accountantMode: true }).expect(200)).body.accountantMode).toBe(true);
    expect(await prisma.system.auditLog.count({ where: { merchantId: a.merchantId, action: { in: ['accounting.setup', 'accounting.settings'] } } })).toBeGreaterThanOrEqual(3);
    // Plan de cuentas: auxiliar nueva bajo una subcuenta; nunca se borra una con movimientos.
    const aux = await http.post('/api/accounting/accounts').set(auth(accountant)).send({ parentCode: '519595', name: 'Aseo y cafetería' }).expect(201);
    // 51959502 ya viene en la semilla (faltantes y mermas anormales): la nueva toma el siguiente código.
    expect(aux.body).toMatchObject({ code: '51959503', postable: true, custom: true, nature: 'DEBIT' });
    await http.post('/api/accounting/accounts').set(auth(accountant)).send({ parentCode: '5195', name: 'Mal' }).expect(400);
    await http.delete(`/api/accounting/accounts/${await accountId(a, '13050501')}`).set(auth(accountant)).expect(409);
  });

  it('partida doble: rechaza descuadres y cuentas que no son auxiliares; contabilizado = inmutable', async () => {
    const ok = await lines2(a, '51959501', '11050501', 15_000);
    let r = await http.post('/api/accounting/vouchers').set(auth(accountant)).send({ type: 'DISBURSEMENT', date: today, description: 'Compra de bolsas', lines: [ok[0], { ...ok[1], credit: 14_000 }] }).expect(400);
    expect(r.body.code).toBe('NOT_BALANCED');
    expect(String(r.body.message)).toMatch(/no cuadra/);
    r = await http.post('/api/accounting/vouchers').set(auth(accountant)).send({ type: 'DISBURSEMENT', date: today, description: 'Doble valor', lines: [{ ...ok[0], credit: 15_000 }, ok[1]] }).expect(400);
    await http.post('/api/accounting/vouchers').set(auth(accountant)).send({ type: 'DISBURSEMENT', date: today, description: 'Decimales', lines: [{ ...ok[0], debit: 10.5 }, { ...ok[1], credit: 10.5 }] }).expect(400);
    r = await http.post('/api/accounting/vouchers').set(auth(accountant)).send({ type: 'DISBURSEMENT', date: today, description: 'Cuenta mayor', lines: [{ accountId: await accountId(a, '1105'), debit: 15_000 }, ok[1]] }).expect(400);
    expect(String(r.body.message)).toMatch(/auxiliar/);
    // La cuenta de clientes exige tercero.
    await http.post('/api/accounting/vouchers').set(auth(accountant)).send({ type: 'ADJUSTMENT', date: today, description: 'Sin tercero', lines: await lines2(a, '13050501', '42959501', 1_000) }).expect(400);
    const draft = await http.post('/api/accounting/vouchers').set(auth(accountant)).send({ type: 'DISBURSEMENT', date: today, description: 'Compra de bolsas', lines: ok }).expect(201);
    expect(draft.body).toMatchObject({ status: 'DRAFT', number: null, displayNumber: 'Borrador', totalDebit: 15_000 });
    // Solo lectura no contabiliza.
    await http.post(`/api/accounting/vouchers/${draft.body.id}/post`).set(auth(readonly)).expect(403);
    const posted = await http.post(`/api/accounting/vouchers/${draft.body.id}/post`).set(auth(accountant)).expect(200);
    expect(posted.body).toMatchObject({ status: 'POSTED', number: 1, displayNumber: 'CE-000001' });
    expect((await http.patch(`/api/accounting/vouchers/${draft.body.id}`).set(auth(accountant)).send({ description: 'Cambio' }).expect(409)).body.code).toBe('VOUCHER_POSTED');
    await http.delete(`/api/accounting/vouchers/${draft.body.id}`).set(auth(accountant)).expect(409);
    // Ni siquiera con acceso directo a la base: el trigger protege lo contabilizado.
    const e = await prisma.system.accountingEntry.findFirstOrThrow({ where: { voucherId: draft.body.id } });
    await expect(prisma.system.accountingEntry.update({ where: { id: e.id }, data: { debit: 1 } })).rejects.toThrow();
    await expect(prisma.system.accountingVoucher.update({ where: { id: draft.body.id }, data: { totalDebit: 1 } })).rejects.toThrow();
    await expect(prisma.system.accountingVoucher.delete({ where: { id: draft.body.id } })).rejects.toThrow();
    // Reverso: nuevo comprobante enlazado con las líneas invertidas.
    await http.post(`/api/accounting/vouchers/${draft.body.id}/reverse`).set(auth(accountant)).send({ reason: 'x' }).expect(400);
    const rev = await http.post(`/api/accounting/vouchers/${draft.body.id}/reverse`).set(auth(accountant)).send({ reason: 'Se registró dos veces' }).expect(200);
    expect(rev.body).toMatchObject({ type: 'NOTE', status: 'POSTED', reversalOfId: draft.body.id });
    expect(rev.body.lines.find((l: { accountCode: string }) => l.accountCode === '51959501')).toMatchObject({ credit: 15_000, debit: 0 });
    expect((await http.post(`/api/accounting/vouchers/${draft.body.id}/reverse`).set(auth(accountant)).send({ reason: 'Otra vez' }).expect(409)).body.code).toBe('ALREADY_REVERSED');
    expect(await prisma.system.auditLog.count({ where: { merchantId: a.merchantId, action: { in: ['accounting.voucher.create', 'accounting.voucher.post', 'accounting.voucher.reverse'] } } })).toBe(3);
  });

  it('venta POS con IVA, INC y datáfono (con comisión) + costo de ventas: cada asiento cuadra', async () => {
    await http.post('/api/pos/sessions/open').set(auth(cashier)).send({ clientId: S1, registerId: register, openingFloat: 100_000, openedAt: new Date().toISOString(), deviceId: 'equipo-contable-01' }).expect(201);
    const s = await prisma.system.cashSession.findFirstOrThrow({ where: { merchantId: a.merchantId, clientId: S1 } });
    const open = await proc(a, { sourceType: 'CASH_SESSION', sourceId: s.id, kind: 'OPEN' });
    expect(open.status).toBe('POSTED');
    const o = await byCode(open.voucherId!);
    expectBalanced(o.v);
    expect(o.lines).toEqual({ '11050502': { debit: 100_000, credit: 0 }, '11050501': { debit: 0, credit: 100_000 } });

    const sale = await http
      .post('/api/pos/sales')
      .set(auth(cashier))
      .send({
        clientId: randomUUID(),
        sessionClientId: S1,
        provisionalNumber: 'C1-000001',
        createdAt: new Date().toISOString(),
        lines: [{ variantId: pIva, quantity: 1, unitPrice: 11_900 }, { variantId: pInc, quantity: 1, unitPrice: 10_800 }],
        payments: [{ method: 'CASH', amount: 12_700 }, { method: 'CARD', amount: 10_000 }],
        document: 'NONE',
      })
      .expect(201);
    const row = await prisma.system.posSale.findFirstOrThrow({ where: { id: sale.body.saleId } });
    posSale = { saleId: row.id, orderId: row.orderId };
    const r = await proc(a, { sourceType: 'ORDER', sourceId: row.orderId, kind: 'SALE' });
    expect(r.status).toBe('POSTED');
    const v = await byCode(r.voucherId!);
    expectBalanced(v.v);
    expect(v.v.type).toBe('SALE');
    expect(v.lines).toEqual({
      '11050502': { debit: 12_700, credit: 0 }, // efectivo a la caja del POS
      '11100501': { debit: 9_700, credit: 0 }, // datáfono al banco, neto de comisión 3 %
      '53051501': { debit: 300, credit: 0 }, // comisión del datáfono
      '41359501': { debit: 0, credit: 20_000 }, // ingresos sin impuestos
      '24080101': { debit: 0, credit: 1_900 }, // IVA 19 %
      '24950501': { debit: 0, credit: 800 }, // INC 8 %
    });
    const cost = await proc(a, { sourceType: 'ORDER', sourceId: row.orderId, kind: 'COST' });
    const c = await byCode(cost.voucherId!);
    expectBalanced(c.v);
    expect(c.lines).toEqual({ '61359501': { debit: 10_000, credit: 0 }, '14350501': { debit: 0, credit: 10_000 } });
    // Los pagos del POS ya están en la venta: no se duplican como recaudo.
    const pay = await prisma.system.payment.findFirstOrThrow({ where: { orderId: row.orderId, method: 'CASH' } });
    expect((await proc(a, { sourceType: 'PAYMENT', sourceId: pay.id, kind: 'RECEIPT' })).status).toBe('SKIPPED');
  });

  it('pedido en línea pagado con pasarela: venta a clientes (tercero desde el cliente) y recaudo con comisión', async () => {
    const doc = `10${Math.floor(Math.random() * 1e8)}`;
    const customer = (await http.post('/api/customers').set(auth(a.token)).send({ name: 'Laura Gómez', phone: `300${Math.floor(1e6 + Math.random() * 8e6)}`, document: doc }).expect(201)).body;
    const order = await prisma.system.order.create({
      data: {
        merchantId: a.merchantId,
        number: 900_000 + Math.floor(Math.random() * 9e4),
        publicToken: randomBytes(18).toString('base64url'),
        channel: 'WHATSAPP',
        status: 'DELIVERED',
        customerId: customer.id,
        locationId: loc,
        subtotal: 23_800,
        total: 26_800,
        deliveryCost: 3_000,
        paidTotal: 26_800,
        paymentStatus: 'PAID',
        confirmedAt: new Date(),
        items: { create: [{ merchantId: a.merchantId, variantId: pIva, productName: 'Camisa', variantTitle: 'Única', quantity: 2, baseQuantity: 2, unitPrice: 11_900, taxRate: 19, total: 23_800 }] },
        payments: { create: [{ merchantId: a.merchantId, method: 'ONLINE', amount: 26_800, status: 'CONFIRMED', confirmedAt: new Date() }] },
      },
      include: { payments: true },
    });
    const sale = await proc(a, { sourceType: 'ORDER', sourceId: order.id, kind: 'SALE' });
    const v = await byCode(sale.voucherId!);
    expectBalanced(v.v);
    expect(v.lines).toEqual({ '13050501': { debit: 26_800, credit: 0 }, '41359501': { debit: 0, credit: 20_000 }, '24080101': { debit: 0, credit: 3_800 }, '41359502': { debit: 0, credit: 3_000 } });
    const tp = await prisma.system.accountingThirdParty.findFirstOrThrow({ where: { id: v.v.entries[0]!.thirdPartyId! } });
    expect(tp).toMatchObject({ docType: 'CC', docNumber: doc, customerId: customer.id, name: 'Laura Gómez' });
    expect(tp.roles).toContain('CUSTOMER');
    const rc = await proc(a, { sourceType: 'PAYMENT', sourceId: order.payments[0]!.id, kind: 'RECEIPT' });
    const p = await byCode(rc.voucherId!);
    expectBalanced(p.v);
    expect(p.v.type).toBe('RECEIPT');
    const fee = Math.round((26_800 * 299) / 10_000) + 900;
    expect(p.lines).toEqual({ '11100501': { debit: 26_800 - fee, credit: 0 }, '53051501': { debit: fee, credit: 0 }, '13050501': { debit: 0, credit: 26_800 } });
    // El cliente quedó en cero en su auxiliar.
    const aux = (await http.get(`/api/accounting/reports/third-party?thirdPartyId=${tp.id}&from=${startDate}&to=${today}`).set(auth(readonly)).expect(200)).body;
    expect(aux.byAccount.find((x: { code: string }) => x.code === '13050501').closing).toBe(0);
  });

  it('idempotencia: el mismo documento procesado dos veces o en paralelo produce un solo comprobante', async () => {
    const again = await proc(a, { sourceType: 'ORDER', sourceId: posSale.orderId, kind: 'SALE' });
    expect(again).toMatchObject({ status: 'POSTED', replayed: true });
    await http.post(`/api/pos/sessions/${S1}/movements`).set(auth(cashier)).send({ clientId: randomUUID(), sessionClientId: S1, type: 'IN', amount: 20_000, reason: 'Sencillo para vueltas', createdAt: new Date().toISOString() }).expect(201);
    const mv = await prisma.system.cashMovement.findFirstOrThrow({ where: { merchantId: a.merchantId, type: 'IN' } });
    const results = await Promise.all(Array.from({ length: 6 }, () => proc(a, { sourceType: 'CASH_MOVEMENT', sourceId: mv.id, kind: 'MOVEMENT' })));
    expect(new Set(results.map((x) => x.voucherId)).size).toBe(1);
    expect(results.filter((x) => !x.replayed)).toHaveLength(1);
    expect(await prisma.system.accountingVoucher.count({ where: { merchantId: a.merchantId, sourceType: 'CASH_MOVEMENT', sourceId: mv.id } })).toBe(1);
    expect((await byCode(results[0]!.voucherId!)).lines).toEqual({ '11050502': { debit: 20_000, credit: 0 }, '11050501': { debit: 0, credit: 20_000 } });
    // El barrido tampoco duplica.
    const before = await prisma.system.accountingVoucher.count({ where: { merchantId: a.merchantId } });
    await run(a, () => posting.sweep({ since: new Date(Date.now() - 86_400_000) }));
    const mid = await prisma.system.accountingVoucher.count({ where: { merchantId: a.merchantId } });
    await run(a, () => posting.sweep({ since: new Date(Date.now() - 86_400_000) }));
    expect(await prisma.system.accountingVoucher.count({ where: { merchantId: a.merchantId } })).toBe(mid);
    expect(mid).toBeGreaterThanOrEqual(before);
  });

  it('anulación POS: reverso enlazado de la venta y del costo; arqueo con faltante; la caja del POS queda en cero', async () => {
    const tok = await http.post('/api/pos/supervisor/approve').set(auth(cashier)).send({ userEmail: a.email, pin: PIN, action: 'void', amount: 22_700 }).expect(200);
    await http.post(`/api/pos/sales/${posSale.saleId}/void`).set(auth(cashier)).send({ reason: 'Cliente devolvió todo', supervisorApproval: tok.body.token }).expect(200);
    const rev = await proc(a, { sourceType: 'ORDER', sourceId: posSale.orderId, kind: 'REVERSAL' });
    expect(rev.status).toBe('POSTED');
    const rv = await byCode(rev.voucherId!);
    expectBalanced(rv.v);
    const saleLog = await prisma.system.accountingSourceLog.findFirstOrThrow({ where: { merchantId: a.merchantId, sourceId: posSale.orderId, kind: 'SALE' } });
    expect(rv.v.reversalOfId).toBe(saleLog.voucherId);
    expect((await voucher(saleLog.voucherId!)).reversedById).toBe(rv.v.id);
    expect(rv.lines['41359501']).toEqual({ debit: 20_000, credit: 0 });
    expect(rv.lines['24080101']).toEqual({ debit: 1_900, credit: 0 });
    expect(rv.lines['24950501']).toEqual({ debit: 800, credit: 0 });
    expect(rv.lines['11050502']).toEqual({ debit: 0, credit: 12_700 });
    const cr = await proc(a, { sourceType: 'ORDER', sourceId: posSale.orderId, kind: 'COST_REVERSAL' });
    const c = await byCode(cr.voucherId!);
    expectBalanced(c.v);
    expect(c.lines).toEqual({ '14350501': { debit: 10_000, credit: 0 }, '61359501': { debit: 0, credit: 10_000 } });
    // La devolución de efectivo del turno ya está en el reverso: no se contabiliza aparte.
    const refund = await prisma.system.cashMovement.findFirstOrThrow({ where: { merchantId: a.merchantId, type: 'REFUND', method: 'CASH' } });
    expect((await proc(a, { sourceType: 'CASH_MOVEMENT', sourceId: refund.id, kind: 'MOVEMENT' })).status).toBe('NOT_READY');

    // Egreso y retiro; luego cierre contando $1.000 menos de lo esperado.
    await http.post(`/api/pos/sessions/${S1}/movements`).set(auth(cashier)).send({ clientId: randomUUID(), sessionClientId: S1, type: 'OUT', amount: 5_000, reason: 'Pago de domicilio', createdAt: new Date().toISOString() }).expect(201);
    await http.post(`/api/pos/sessions/${S1}/movements`).set(auth(cashier)).send({ clientId: randomUUID(), sessionClientId: S1, type: 'WITHDRAWAL', amount: 50_000, reason: 'A caja fuerte', createdAt: new Date().toISOString() }).expect(201);
    const close = await http.post(`/api/pos/sessions/${S1}/close`).set(auth(cashier)).send({ sessionClientId: S1, counted: { bills: { '50000': 1, '10000': 1, '2000': 2 }, coins: {} }, countedOther: { CARD: 0 }, closedAt: new Date().toISOString() }).expect(200);
    expect(close.body).toMatchObject({ cashExpected: 65_000, cashCounted: 64_000, cashDifference: -1_000 });
    const sw = await run(a, () => posting.sweep({ since: new Date(Date.now() - 86_400_000) }));
    expect(sw.pending).toBe(0);
    const s = await prisma.system.cashSession.findFirstOrThrow({ where: { merchantId: a.merchantId, clientId: S1 } });
    const log = await prisma.system.accountingSourceLog.findFirstOrThrow({ where: { merchantId: a.merchantId, sourceId: s.id, kind: 'CLOSE' } });
    const cl = await byCode(log.voucherId!);
    expectBalanced(cl.v);
    expect(cl.lines).toEqual({ '11050501': { debit: 64_000, credit: 0 }, '11050502': { debit: 0, credit: 65_000 }, '53159501': { debit: 1_000, credit: 0 } });
    const out = await prisma.system.cashMovement.findFirstOrThrow({ where: { merchantId: a.merchantId, type: 'OUT' } });
    const outLog = await prisma.system.accountingSourceLog.findFirstOrThrow({ where: { merchantId: a.merchantId, sourceId: out.id } });
    expect((await byCode(outLog.voucherId!)).lines).toEqual({ '51959501': { debit: 5_000, credit: 0 }, '11050502': { debit: 0, credit: 5_000 } });
    // Mayor de la caja del POS: base + venta − reverso + ingreso − egreso − retiro − cierre = 0.
    const ledger = (await http.get(`/api/accounting/reports/ledger?accountId=${await accountId(a, '11050502')}&from=${startDate}&to=${today}`).set(auth(accountant)).expect(200)).body;
    expect(ledger.closing).toBe(0);
    expect(ledger.movements.length).toBeGreaterThanOrEqual(7);
  });

  it('compras y mermas: entrada a proveedores (provisional) y merma contra el costo de ventas; cuenta inactiva → pendiente con motivo y reintento', async () => {
    const entry = await prisma.system.stockEntry.findFirstOrThrow({ where: { merchantId: a.merchantId } });
    const pur = await proc(a, { sourceType: 'STOCK_ENTRY', sourceId: entry.id, kind: 'PURCHASE' });
    const pv = await byCode(pur.voucherId!);
    expectBalanced(pv.v);
    expect(pv.lines).toEqual({ '14350501': { debit: 20 * 6_000 + 20 * 4_000 + 20 * 2_500, credit: 0 }, '22050501': { debit: 0, credit: 250_000 } });
    expect(pv.v.entries.every((e) => !!e.thirdPartyId)).toBe(true);

    const waste = await http.post('/api/inventory/adjustments').set(auth(a.token)).send({ locationId: loc, variantId: pEx, quantity: -2, type: 'WASTE', reason: 'Producto vencido' }).expect(201);
    const m = await proc(a, { sourceType: 'STOCK_ADJUSTMENT', sourceId: waste.body.id, kind: 'ADJUSTMENT' });
    const mv = await byCode(m.voucherId!);
    expectBalanced(mv.v);
    // Práctica común (NIIF para Pymes): la merma normal aumenta el costo de ventas.
    expect(mv.lines).toEqual({ '61359501': { debit: 5_000, credit: 0 }, '14350501': { debit: 0, credit: 5_000 } });

    // Cuenta desactivada: el evento queda PENDIENTE con motivo legible (nunca se pierde) y alerta.
    await http.patch(`/api/accounting/accounts/${await accountId(a, '61359501')}`).set(auth(accountant)).send({ active: false }).expect(200);
    const waste2 = await http.post('/api/inventory/adjustments').set(auth(a.token)).send({ locationId: loc, variantId: pEx, quantity: -1, type: 'WASTE', reason: 'Empaque roto' }).expect(201);
    const pend = await proc(a, { sourceType: 'STOCK_ADJUSTMENT', sourceId: waste2.body.id, kind: 'ADJUSTMENT' });
    expect(pend.status).toBe('PENDING');
    expect(pend.reason).toMatch(/61359501.*desactivada/);
    const list = (await http.get('/api/accounting/pending').set(auth(readonly)).expect(200)).body;
    const item = list.find((x: { sourceId: string }) => x.sourceId === waste2.body.id);
    expect(item).toMatchObject({ status: 'PENDING', action: { to: '/contabilidad/pendientes' } });
    expect(await prisma.system.securityAlert.count({ where: { merchantId: a.merchantId, type: 'accounting.posting_pending' } })).toBeGreaterThan(0);
    const summary = (await http.get('/api/accounting/summary').set(auth(a.token)).expect(200)).body;
    expect(summary.pending.items.find((x: { kind: string }) => x.kind === 'PENDING_POSTINGS')).toMatchObject({ action: { label: 'Revisar pendientes', to: '/contabilidad/pendientes' } });
    await http.post(`/api/accounting/pending/${item.id}/retry`).set(auth(readonly)).expect(403);
    expect((await http.post(`/api/accounting/pending/${item.id}/retry`).set(auth(accountant)).expect(200)).body.status).toBe('PENDING');
    await http.patch(`/api/accounting/accounts/${await accountId(a, '61359501')}`).set(auth(accountant)).send({ active: true }).expect(200);
    const ok = (await http.post(`/api/accounting/pending/${item.id}/retry`).set(auth(accountant)).expect(200)).body;
    expect(ok.status).toBe('POSTED');
    expectBalanced(await voucher(ok.voucherId));

    // Regla por categoría (auditada): la merma de esta categoría va a otra cuenta.
    const rules = (await http.get('/api/accounting/rules').set(auth(readonly)).expect(200)).body;
    expect(rules.events.find((e: { event: string }) => e.event === 'SALE').roles.find((r: { role: string }) => r.role === 'income')).toMatchObject({ code: '41359501', byCategory: true });
    await http.put('/api/accounting/rules').set(auth(accountant)).send({ rules: [{ event: 'SALE', role: 'income', accountId: await accountId(a, '1105') }] }).expect(400);
    await http.put('/api/accounting/rules').set(auth(accountant)).send({ rules: [{ event: 'INVENTORY_ADJUSTMENT', role: 'loss', accountId: await accountId(a, '51959502') }] }).expect(200);
    expect(await prisma.system.auditLog.count({ where: { merchantId: a.merchantId, action: 'accounting.rules' } })).toBe(1);
    await http.put('/api/accounting/rules').set(auth(accountant)).send({ rules: [{ event: 'INVENTORY_ADJUSTMENT', role: 'loss', accountId: await accountId(a, '61359501') }] }).expect(200);
  });

  it('nota crédito electrónica (sin anulación previa): reversa ingreso e IVA contra clientes; tercero NIT con DV', async () => {
    const d = await prisma.system.electronicDocument.create({
      data: {
        merchantId: a.merchantId,
        type: 'CREDIT_NOTE',
        status: 'ACCEPTED',
        fullNumber: `NC${uniq()}`,
        issueDate: new Date(),
        customer: { personType: 'JURIDICA', idType: 'NIT', idNumber: '860034313', name: 'Empresa Cliente SAS', email: 'x@y.co' },
        seller: {},
        lines: [],
        taxSubtotals: [],
        lineExtension: 1_000_000n,
        taxExclusive: 1_000_000n,
        taxTotal: 190_000n,
        ivaTotal: 190_000n,
        incTotal: 0n,
        payable: 1_190_000n,
        paymentMeans: 'CASH',
        idempotencyKey: uniq(),
      },
    });
    const r = await proc(a, { sourceType: 'EDOC', sourceId: d.id, kind: 'CREDIT_NOTE' });
    const v = await byCode(r.voucherId!);
    expectBalanced(v.v);
    expect(v.lines).toEqual({ '41750501': { debit: 10_000, credit: 0 }, '24080101': { debit: 1_900, credit: 0 }, '13050501': { debit: 0, credit: 11_900 } });
    const tp = await prisma.system.accountingThirdParty.findFirstOrThrow({ where: { merchantId: a.merchantId, docType: 'NIT', docNumber: '860034313' } });
    expect(tp.dv).toBe(7);
    // Terceros: el DV lo calcula el servidor y no se duplican por documento.
    const t = await http.post('/api/accounting/third-parties').set(auth(accountant)).send({ docType: 'NIT', docNumber: '800197268', personType: 'JURIDICA', name: 'Proveedor Uno SAS', roles: ['SUPPLIER'] }).expect(201);
    expect(t.body).toMatchObject({ dv: 4, displayDocument: '800197268-4' });
    await http.post('/api/accounting/third-parties').set(auth(accountant)).send({ docType: 'NIT', docNumber: '800197268', name: 'Duplicado' }).expect(409);
    expect((await http.get('/api/accounting/third-parties?q=800197').set(auth(readonly)).expect(200)).body).toHaveLength(1);
  });

  it('periodo cerrado: no se contabiliza (409 con mensaje humano); reabrir exige motivo y rol; se audita', async () => {
    await http.post(`/api/accounting/periods/${prevMonth}/close`).set(auth(readonly)).expect(403);
    const closed = await http.post(`/api/accounting/periods/${prevMonth}/close`).set(auth(accountant)).expect(200);
    expect(closed.body).toMatchObject({ period: prevMonth, status: 'CLOSED' });
    const draft = await http.post('/api/accounting/vouchers').set(auth(accountant)).send({ type: 'ADJUSTMENT', date: `${prevMonth}-15`, description: 'Ajuste del mes pasado', lines: await lines2(a, '51959501', '11050501', 2_000) }).expect(201);
    const r = await http.post(`/api/accounting/vouchers/${draft.body.id}/post`).set(auth(accountant)).expect(409);
    expect(r.body).toMatchObject({ code: 'PERIOD_CLOSED', message: ACCOUNTING_MESSAGES.PERIOD_CLOSED });
    expect(r.body.message).toBe('Este mes ya está cerrado. Pídele a tu contador que lo reabra si necesitas corregir algo.');
    // Automático en mes cerrado → pendiente (no se pierde).
    const old = await prisma.system.stockEntry.create({ data: { merchantId: a.merchantId, locationId: loc, total: 4_000, createdAt: new Date(`${prevMonth}-10T15:00:00Z`), items: { create: [{ merchantId: a.merchantId, variantId: pEx, quantity: 2, unitCost: 2_000 }] } } });
    const pend = await proc(a, { sourceType: 'STOCK_ENTRY', sourceId: old.id, kind: 'PURCHASE' });
    expect(pend.status).toBe('PENDING');
    expect(pend.reason).toMatch(/cerrado/);
    // Reabrir: solo dueño o contador, con motivo.
    await http.post(`/api/accounting/periods/${prevMonth}/reopen`).set(auth(readonly)).send({ reason: 'Corregir ajuste' }).expect(403);
    await http.post(`/api/accounting/periods/${prevMonth}/reopen`).set(auth(accountant)).send({}).expect(400);
    const reopened = await http.post(`/api/accounting/periods/${prevMonth.replace('-', '')}/reopen`).set(auth(accountant)).send({ reason: 'Corregir el ajuste del inventario' }).expect(200);
    expect(reopened.body).toMatchObject({ status: 'OPEN', reopenReason: 'Corregir el ajuste del inventario' });
    await http.post(`/api/accounting/vouchers/${draft.body.id}/post`).set(auth(accountant)).expect(200);
    expect((await run(a, () => posting.sweep({ since: new Date(Date.now() - 86_400_000) }))).pending).toBe(0);
    expect((await prisma.system.accountingSourceLog.findFirstOrThrow({ where: { merchantId: a.merchantId, sourceId: old.id } })).status).toBe('POSTED');
    const audits = await prisma.system.auditLog.findMany({ where: { merchantId: a.merchantId, action: { in: ['accounting.period.close', 'accounting.period.reopen'] } } });
    expect(audits.map((x) => x.action).sort()).toEqual(['accounting.period.close', 'accounting.period.reopen']);
    const periods = (await http.get(`/api/accounting/periods?year=${prevMonth.slice(0, 4)}`).set(auth(readonly)).expect(200)).body;
    expect(periods).toHaveLength(12);
  });

  it('consecutivos: contabilizar en paralelo no deja huecos ni duplicados', async () => {
    const drafts: string[] = [];
    for (let i = 0; i < 8; i++) {
      drafts.push((await http.post('/api/accounting/vouchers').set(auth(accountant)).send({ type: 'OPENING', date: today, description: `Saldo inicial ${i}`, lines: await lines2(a, '11050501', '31050501', 1_000 + i) }).expect(201)).body.id);
    }
    const res = await Promise.all(drafts.map((id) => http.post(`/api/accounting/vouchers/${id}/post`).set(auth(accountant))));
    expect(res.every((x) => x.status === 200)).toBe(true);
    expect(res.map((x) => x.body.number).sort((p, q) => p - q)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    // Todos los tipos del comercio: 1..N sin huecos.
    const all = await prisma.system.accountingVoucher.findMany({ where: { merchantId: a.merchantId, status: 'POSTED' }, select: { type: true, number: true } });
    const byType = new Map<string, number[]>();
    for (const v of all) byType.set(v.type, [...(byType.get(v.type) ?? []), v.number!]);
    for (const nums of byType.values()) expect(nums.sort((p, q) => p - q)).toEqual(Array.from({ length: nums.length }, (_, i) => i + 1));
  });

  it('balance de prueba: débitos = créditos (también por centro de costo); informes y Excel', async () => {
    for (const p of [month, prevMonth]) {
      const tb = (await http.get(`/api/accounting/reports/trial-balance?period=${p}`).set(auth(readonly)).expect(200)).body;
      expect(tb.balanced).toBe(true);
      expect(tb.totals.debit).toBe(tb.totals.credit);
      expect(tb.totals.closingDebit).toBe(tb.totals.closingCredit);
      expect(tb.difference).toBe(0);
    }
    const tb = (await http.get(`/api/accounting/reports/trial-balance?period=${month}`).set(auth(readonly)).expect(200)).body;
    expect(tb.totals.debit).toBeGreaterThan(0);
    expect(tb.rows.find((r: { code: string }) => r.code === '1')).toBeTruthy();
    const cc = await prisma.system.accountingCostCenter.findFirstOrThrow({ where: { merchantId: a.merchantId, locationId: loc } });
    const byCc = (await http.get(`/api/accounting/reports/trial-balance?period=${month}&costCenterId=${cc.id}`).set(auth(readonly)).expect(200)).body;
    expect(byCc.totals.debit).toBe(byCc.totals.credit);
    const journal = (await http.get(`/api/accounting/reports/journal?from=${startDate}&to=${today}`).set(auth(readonly)).expect(200)).body;
    expect(journal.totals.debit).toBe(journal.totals.credit);
    expect(journal.vouchers.length).toBeGreaterThan(10);
    const x = await http.get(`/api/accounting/reports/trial-balance?period=${month}&format=xlsx`).set(auth(readonly)).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect(x.headers['content-type']).toMatch(/spreadsheetml/);
    expect((x.body as Buffer).subarray(0, 2).toString()).toBe('PK');
    const s = (await http.get(`/api/accounting/summary?month=${month}`).set(auth(a.token)).expect(200)).body;
    expect(s).toMatchObject({ month, configured: true });
    // POS (20.000) reversada; pedido en línea 20.000 + domicilio 3.000; nota crédito −10.000.
    expect(s.sales).toBe(13_000);
    expect(s.grossProfit).toBe(s.sales - s.costOfSales);
    expect(typeof s.cash).toBe('number');
    for (const it of s.pending.items) expect(it.action.to).toMatch(/^\/(contabilidad|compras)\//);
  });

  it('exportación CSV: columnas documentadas, una fila por línea y sumas cuadradas', async () => {
    const r = await http.get(`/api/accounting/export/vouchers.csv?from=${startDate}&to=${today}`).set(auth(accountant)).expect(200);
    expect(r.headers['content-type']).toMatch(/text\/csv/);
    const text = r.text.replace(/^﻿/, '');
    const rows = text.trim().split('\r\n');
    expect(rows[0]).toBe('fecha,comprobante,cuenta,tercero,centro_costo,debito,credito,detalle');
    expect(rows.length).toBeGreaterThan(20);
    let d = 0;
    let c = 0;
    for (const row of rows.slice(1)) {
      const cols = row.match(/("([^"]|"")*"|[^,]*)(,|$)/g)!.map((x) => x.replace(/,$/, ''));
      expect(cols.length).toBeGreaterThanOrEqual(8);
      expect(cols[0]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(cols[2]).toMatch(/^\d{8}$/);
      d += Number(cols[5]);
      c += Number(cols[6]);
    }
    expect(d).toBe(c);
    await http.get(`/api/accounting/export/vouchers.csv`).set(auth(cashier)).expect(403);
  });

  it('multi-tenant: otro comercio no ve ni toca comprobantes, cuentas ni terceros ajenos', async () => {
    await http.post('/api/accounting/setup').set(auth(b.token)).send({ ...setupBody, banks: [] }).expect(200);
    const mine = await prisma.system.accountingVoucher.findFirstOrThrow({ where: { merchantId: a.merchantId, status: 'POSTED' } });
    await http.get(`/api/accounting/vouchers/${mine.id}`).set(auth(b.token)).expect(404);
    await http.post(`/api/accounting/vouchers/${mine.id}/reverse`).set(auth(b.token)).send({ reason: 'Intento ajeno' }).expect(404);
    expect((await http.get('/api/accounting/vouchers').set(auth(b.token)).expect(200)).body.total).toBe(0);
    expect((await http.get('/api/accounting/third-parties?q=Laura').set(auth(b.token)).expect(200)).body).toHaveLength(0);
    // Usar una cuenta de otro comercio en un comprobante: no existe para B.
    const foreign = await accountId(a, '11050501');
    const r = await http.post('/api/accounting/vouchers').set(auth(b.token)).send({ type: 'ADJUSTMENT', date: today, description: 'Ajeno', lines: [{ accountId: foreign, debit: 100 }, { accountId: await accountId(b, '31050501'), credit: 100 }] }).expect(400);
    expect(String(r.body.message)).toMatch(/no existe/);
    const tb = (await http.get(`/api/accounting/reports/trial-balance?period=${month}`).set(auth(b.token)).expect(200)).body;
    expect(tb.rows).toHaveLength(0);
    // RLS: incluso con el cliente del comercio B, las tablas no devuelven filas de A.
    const leaked = await run(b, () => prisma.db.accountingEntry.count({ where: { voucherId: mine.id } }));
    expect(leaked).toBe(0);
    const rls = await runAsMerchant(b.merchantId, () => prisma.tx((tx) => tx.$queryRaw<Array<{ n: bigint }>>`SELECT count(*)::bigint AS n FROM "AccountingVoucher" WHERE "merchantId" = ${a.merchantId}::uuid`));
    expect(Number(rls[0]!.n)).toBe(0);
  });

  it('retroactiva: encola los documentos existentes desde una fecha (idempotente)', async () => {
    const r = await http.post('/api/accounting/backfill').set(auth(accountant)).send({ from: startDate }).expect(200);
    expect(typeof r.body.queued).toBe('number');
    const before = await prisma.system.accountingVoucher.count({ where: { merchantId: a.merchantId } });
    await run(a, () => posting.sweep({ since: new Date(`${startDate}T05:00:00Z`) }));
    expect(await prisma.system.accountingVoucher.count({ where: { merchantId: a.merchantId } })).toBe(before);
  });
});
