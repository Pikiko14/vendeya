import type { NestExpressApplication } from '@nestjs/platform-express';
import { ACCOUNTING_DEFAULTS_VERSION, PURCHASE_MESSAGES } from '@vendeya/shared';
import request from 'supertest';
import { AccountingPostingService, type SourceRef } from '../src/accounting/accounting-posting.service';
import { runAsMerchant } from '../src/common/context';
import { RedisService } from '../src/common/redis.service';
import { MailService } from '../src/mail/mail.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { auth, createTestApp, registerMerchant, setPlan, TestMerchant, uniq } from './helpers';

/**
 * Fase 19 — Compras y gastos (contabilidad fase 2): factura de compra con IVA y retenciones (kardex,
 * costo promedio, asiento), mercancía por recibir y recepción del bodeguero, conversión de entradas de la
 * fase 1, notas crédito de proveedor, gastos pagados y a crédito, pagos parciales y de varias facturas,
 * antigüedad, caja menor (reembolso y arqueo), multi-tenant, plan y roles, idempotencia.
 */
describe('Fase 19 — Compras y gastos', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let prisma: PrismaService;
  let posting: AccountingPostingService;
  let a: TestMerchant;
  let b: TestMerchant;
  let free: TestMerchant;
  let loc: string;
  let pIva: string;
  let pEx: string;
  let supplier: string; // persona jurídica responsable de IVA
  let warehouse: string;
  let readonly: string;
  let seller: string;
  let cashier: { token: string; userId: string };
  let inv1: string; // compra con IVA y retenciones
  let inv2: string; // mercancía por recibir
  let inv3: string; // conversión de entrada
  let expCredit: string; // gasto a crédito
  const today = new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
  const month = today.slice(0, 7);
  const prevMonth = (() => {
    const [y, mm] = month.split('-').map(Number) as [number, number];
    return mm === 1 ? `${y - 1}-12` : `${y}-${String(mm - 1).padStart(2, '0')}`;
  })();
  const addDays = (n: number) => new Date(Date.parse(`${today}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

  const proc = (m: TestMerchant, src: SourceRef) => runAsMerchant(m.merchantId, () => posting.processSource(src));
  const byCode = async (voucherId: string) => {
    const v = await prisma.system.accountingVoucher.findUniqueOrThrow({ where: { id: voucherId }, include: { entries: true } });
    const accounts = await prisma.system.accountingAccount.findMany({ where: { id: { in: v.entries.map((e) => e.accountId) } } });
    const code = new Map(accounts.map((x) => [x.id, x.code]));
    const lines: Record<string, { debit: number; credit: number }> = {};
    for (const e of v.entries) {
      const k = code.get(e.accountId)!;
      lines[k] = { debit: (lines[k]?.debit ?? 0) + e.debit, credit: (lines[k]?.credit ?? 0) + e.credit };
    }
    const d = v.entries.reduce((s, e) => s + e.debit, 0);
    expect(d).toBe(v.entries.reduce((s, e) => s + e.credit, 0));
    expect(d).toBeGreaterThan(0);
    expect(v.status).toBe('POSTED');
    return { v, lines };
  };
  const posted = async (m: TestMerchant, src: SourceRef) => {
    const out = await proc(m, src);
    expect(out).toMatchObject({ status: 'POSTED' });
    return byCode(out.voucherId!);
  };
  const stock = async (variantId: string) => (await prisma.system.stockLevel.findFirstOrThrow({ where: { merchantId: a.merchantId, variantId, locationId: loc } }));
  const invite = async (m: TestMerchant, role: string, locationIds: string[]) => {
    const email = `${role.toLowerCase()}-${uniq()}@test.co`;
    await http.post('/api/users/invitations').set(auth(m.token)).send({ email, role, locationIds }).expect(201);
    const mail = app.get(MailService).outbox.find((x) => x.to === email)!;
    const token = /token=([\w-]+)/.exec(mail.text)![1];
    const acc = await http.post('/api/invitations/accept').send({ token, name: `Usuario ${role}`, password: 'ClaveSegura123' }).expect(201);
    const user = await prisma.system.user.findFirstOrThrow({ where: { email } });
    return { token: acc.body.accessToken as string, userId: user.id };
  };

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
    prisma = app.get(PrismaService);
    posting = app.get(AccountingPostingService);
    a = await registerMerchant(app, 'Compras A');
    b = await registerMerchant(app, 'Compras B');
    free = await registerMerchant(app, 'Compras Free');
    await setPlan(app, a.merchantId, 'PRO');
    await setPlan(app, b.merchantId, 'PRO');
    await setPlan(app, free.merchantId, 'FREE');
    await prisma.system.user.updateMany({ where: { email: { in: [a.email, b.email] } }, data: { emailVerifiedAt: new Date() } });
    await app.get(RedisService).delPrefix('principal:');
    loc = (await http.get('/api/locations').set(auth(a.token)).expect(200)).body[0].id;
    pIva = (await http.post('/api/products').set(auth(a.token)).send({ name: 'Camisa', basePrice: 35_700, taxCode: 'IVA_19' }).expect(201)).body.variants[0].id;
    pEx = (await http.post('/api/products').set(auth(a.token)).send({ name: 'Arroz', basePrice: 15_000, taxCode: 'EXCLUIDO' }).expect(201)).body.variants[0].id;
    // Inventario previo (fase 1): 20 camisas a $6.000.
    await http.post('/api/inventory/entries').set(auth(a.token)).send({ locationId: loc, items: [{ variantId: pIva, quantity: 20, unitCost: 6_000 }] }).expect(201);
    await http.post('/api/accounting/setup').set(auth(a.token)).send({ businessType: 'RETAIL', framework: 'MICRO', startDate: `${prevMonth}-01`, banks: [{ name: 'Bancolombia', kind: 'BANK' }] }).expect(200);
    await http.post('/api/accounting/setup').set(auth(b.token)).send({ businessType: 'RETAIL', framework: 'MICRO', startDate: `${prevMonth}-01`, banks: [] }).expect(200);
    warehouse = (await invite(a, 'WAREHOUSE', [loc])).token;
    readonly = (await invite(a, 'READONLY', [loc])).token;
    seller = (await invite(a, 'SELLER', [loc])).token;
    cashier = await invite(a, 'CASHIER', [loc]);
    supplier = (
      await http
        .post('/api/accounting/third-parties')
        .set(auth(a.token))
        .send({ docType: 'NIT', docNumber: '900123456', personType: 'JURIDICA', name: 'Distribuidora El Sol SAS', roles: ['SUPPLIER'], regime: 'RESPONSABLE_IVA', responsibilities: ['O-13'] })
        .expect(201)
    ).body.id;
    // El comercio es agente de retención, practica ReteIVA y ReteICA al 9,66 por mil.
    await http.put('/api/purchases/settings').set(auth(a.token)).send({ withholdingAgent: true, reteIvaAgent: true, reteIcaPerMil: 9.66 }).expect(200);
  });
  afterAll(() => app.close());

  it('plan y roles: sin la función del plan → 403; cajero y vendedor sin acceso; solo lectura consulta pero no registra', async () => {
    const r = await http.get('/api/purchases/settings').set(auth(free.token)).expect(403);
    expect(r.body.code).toBe('PLAN_FEATURE_REQUIRED');
    await http.post('/api/purchases/expenses').set(auth(free.token)).send({}).expect(403);
    await http.get('/api/purchases/invoices').set(auth(cashier.token)).expect(403);
    await http.get('/api/purchases/payables').set(auth(seller)).expect(403);
    await http.get('/api/purchases/payables').set(auth(readonly)).expect(200);
    await http.post('/api/purchases/invoices').set(auth(readonly)).send({}).expect(403);
    await http.put('/api/purchases/settings').set(auth(readonly)).send({ withholdingAgent: false }).expect(403);
    // Leer recibos con IA: solo con la función `ai` (Distribuidor).
    const ai = await http.post('/api/purchases/expenses/ai-draft').set(auth(a.token)).attach('file', Buffer.from('%PDF-1.4 recibo'), 'recibo.pdf').expect(403);
    expect(ai.body).toMatchObject({ code: 'PLAN_FEATURE_REQUIRED', message: PURCHASE_MESSAGES.AI_REQUIRED });
    const s = (await http.get('/api/purchases/settings').set(auth(a.token)).expect(200)).body;
    expect(s).toMatchObject({ withholdingAgent: true, reteIvaAgent: true, reteIcaPerMil: 9.66, accountingConfigured: true });
    expect(s.expenseCategories.find((c: { category: string }) => c.category === 'RENT').account.code).toBe('51201001');
    expect(await prisma.system.auditLog.count({ where: { merchantId: a.merchantId, action: 'purchases.settings' } })).toBe(1);
  });

  it('factura de compra con IVA y retenciones: asiento cuadrado, kardex con costo promedio, equivalencias e idempotencia', async () => {
    const body = {
      thirdPartyId: supplier,
      supplierInvoiceNumber: 'FE-1001',
      issueDate: today,
      locationId: loc,
      lines: [
        { variantId: pIva, quantity: 100, unitCost: 20_000, taxCode: 'IVA_19', supplierCode: 'CAM-01' },
        { variantId: pEx, quantity: 50, unitCost: 10_000, taxCode: 'EXCLUIDO', supplierCode: 'ARZ-1', barcode: '7701234567890' },
      ],
    };
    const pv = (await http.post('/api/purchases/invoices/preview').set(auth(a.token)).send(body).expect(200)).body;
    expect(pv.totals).toMatchObject({ subtotal: 2_500_000, tax: 380_000, total: 2_880_000, withholding: 143_650, payable: 2_736_350 });
    const res = await http.post('/api/purchases/invoices').set(auth(a.token)).send(body).expect(201);
    inv1 = res.body.id;
    expect(res.body).toMatchObject({ status: 'REGISTERED', total: 2_880_000, withholdingTotal: 143_650, payable: 2_736_350, balance: 2_736_350, suggestSupportDocument: false });
    expect(res.body.withholdings.map((w: { kind: string; amount: number }) => [w.kind, w.amount])).toEqual([['RETEFUENTE', 62_500], ['RETEIVA', 57_000], ['RETEICA', 24_150]]);
    // Kardex: entra al costo sin IVA; costo promedio ponderado.
    const lvl = await stock(pIva);
    expect(lvl.onHand).toBe(120);
    expect(Number(lvl.avgCost)).toBeCloseTo((20 * 6_000 + 100 * 20_000) / 120, 1);
    const mv = await prisma.system.inventoryMovement.findFirstOrThrow({ where: { merchantId: a.merchantId, referenceId: res.body.stockEntryId, variantId: pIva } });
    expect(mv).toMatchObject({ type: 'PURCHASE', quantity: 100 });
    expect(Number(mv.unitCost)).toBe(20_000);
    // Asiento de la compra.
    const v = await posted(a, { sourceType: 'PURCHASE_INVOICE', sourceId: inv1, kind: 'PURCHASE' });
    expect(v.lines).toEqual({
      '14350501': { debit: 2_500_000, credit: 0 },
      '24080201': { debit: 380_000, credit: 0 },
      '23654001': { debit: 0, credit: 62_500 },
      '23670101': { debit: 0, credit: 57_000 },
      '23680101': { debit: 0, credit: 24_150 },
      '22050501': { debit: 0, credit: 2_736_350 },
    });
    expect(v.v.entries.every((e) => e.thirdPartyId === supplier)).toBe(true);
    // Idempotencia: procesar otra vez no crea otro comprobante.
    const again = await proc(a, { sourceType: 'PURCHASE_INVOICE', sourceId: inv1, kind: 'PURCHASE' });
    expect(again).toMatchObject({ status: 'POSTED', voucherId: v.v.id, replayed: true });
    expect(await prisma.system.accountingVoucher.count({ where: { merchantId: a.merchantId, sourceId: inv1 } })).toBe(1);
    // La entrada de inventario de la compra no se contabiliza aparte.
    const entry = await proc(a, { sourceType: 'STOCK_ENTRY', sourceId: res.body.stockEntryId, kind: 'PURCHASE' });
    expect(entry).toMatchObject({ status: 'SKIPPED' });
    expect(entry.reason).toMatch(/factura de compra/);
    // Equivalencias del proveedor (las lee la recepción de factura electrónica).
    const codes = await prisma.system.supplierProductCode.findMany({ where: { merchantId: a.merchantId, thirdPartyId: supplier }, orderBy: { code: 'asc' } });
    expect(codes.map((c) => [c.kind, c.code, c.variantId])).toEqual([['BARCODE', '7701234567890', pEx], ['SUPPLIER_CODE', 'ARZ-1', pEx], ['SUPPLIER_CODE', 'CAM-01', pIva]]);
    // No se registra dos veces la misma factura del mismo proveedor.
    const dup = await http.post('/api/purchases/invoices').set(auth(a.token)).send(body).expect(409);
    expect(dup.body.code).toBe('DUPLICATE_PURCHASE');
    expect(await prisma.system.auditLog.count({ where: { merchantId: a.merchantId, action: 'purchases.invoice.create', entityId: inv1 } })).toBe(1);
  });

  it('mercancía por recibir: asiento en tránsito; el bodeguero confirma sin ver costos ni poder pagar', async () => {
    const res = await http
      .post('/api/purchases/invoices')
      .set(auth(a.token))
      .send({ thirdPartyId: supplier, supplierInvoiceNumber: 'FE-1002', issueDate: today, locationId: loc, pendingReception: true, withholdings: [], lines: [{ variantId: pIva, quantity: 10, unitCost: 20_000, taxCode: 'IVA_19' }] })
      .expect(201);
    inv2 = res.body.id;
    expect(res.body).toMatchObject({ status: 'PENDING_RECEPTION', payable: 238_000 });
    expect((await stock(pIva)).onHand).toBe(120);
    const v = await posted(a, { sourceType: 'PURCHASE_INVOICE', sourceId: inv2, kind: 'PURCHASE' });
    expect(v.lines).toEqual({ '14650501': { debit: 200_000, credit: 0 }, '24080201': { debit: 38_000, credit: 0 }, '22050501': { debit: 0, credit: 238_000 } });
    // Antes de recibir, la recepción no está lista.
    expect((await proc(a, { sourceType: 'PURCHASE_INVOICE', sourceId: inv2, kind: 'RECEPTION' })).status).toBe('NOT_READY');
    // Bodeguero: ve la compra sin costos; no paga ni ve cuentas por pagar.
    const seen = (await http.get(`/api/purchases/invoices/${inv2}`).set(auth(warehouse)).expect(200)).body;
    expect(seen.lines[0]).toMatchObject({ variantId: pIva, quantity: 10 });
    expect(JSON.stringify(seen)).not.toMatch(/unitCost|total|payable|withholding|balance/);
    const list = (await http.get('/api/purchases/invoices?status=PENDING_RECEPTION').set(auth(warehouse)).expect(200)).body;
    expect(list.items.map((i: { id: string }) => i.id)).toContain(inv2);
    expect(JSON.stringify(list)).not.toMatch(/unitCost|payable|balance/);
    await http.post('/api/purchases/payments').set(auth(warehouse)).send({ thirdPartyId: supplier, date: today, amount: 1_000 }).expect(403);
    await http.get('/api/purchases/payables').set(auth(warehouse)).expect(403);
    await http.post(`/api/purchases/invoices/${inv2}/void`).set(auth(warehouse)).send({ reason: 'No llegó nada' }).expect(403);
    const rec = await http.post(`/api/purchases/invoices/${inv2}/receive`).set(auth(warehouse)).expect(200);
    expect(rec.body.status).toBe('REGISTERED');
    expect((await stock(pIva)).onHand).toBe(130);
    await http.post(`/api/purchases/invoices/${inv2}/receive`).set(auth(warehouse)).expect(409);
    const r = await posted(a, { sourceType: 'PURCHASE_INVOICE', sourceId: inv2, kind: 'RECEPTION' });
    expect(r.lines).toEqual({ '14350501': { debit: 200_000, credit: 0 }, '14650501': { debit: 0, credit: 200_000 } });
    expect(await prisma.system.auditLog.count({ where: { merchantId: a.merchantId, action: 'purchases.invoice.receive', entityId: inv2 } })).toBe(1);
  });

  it('conversión de una entrada de la fase 1: no mueve inventario, reversa el asiento provisional y contabiliza la compra', async () => {
    const e = await http.post('/api/inventory/entries').set(auth(a.token)).send({ locationId: loc, items: [{ variantId: pEx, quantity: 5, unitCost: 2_000 }] }).expect(201);
    const prov = await posted(a, { sourceType: 'STOCK_ENTRY', sourceId: e.body.id, kind: 'PURCHASE' });
    expect(prov.lines).toEqual({ '14350501': { debit: 10_000, credit: 0 }, '22050501': { debit: 0, credit: 10_000 } });
    const unlinked = (await http.get('/api/purchases/unlinked-entries').set(auth(a.token)).expect(200)).body;
    expect(unlinked.find((x: { id: string }) => x.id === e.body.id)).toMatchObject({ accountingStatus: 'POSTED', total: 10_000 });
    const pend = (await http.get(`/api/accounting/summary?month=${month}`).set(auth(a.token)).expect(200)).body.pending.items;
    expect(pend.find((i: { kind: string }) => i.kind === 'UNLINKED_ENTRIES')).toMatchObject({ action: { to: '/compras/entradas-sin-factura' } });
    const before = (await stock(pEx)).onHand;
    const conv = await http.post(`/api/purchases/invoices/from-entry/${e.body.id}`).set(auth(a.token)).send({ thirdPartyId: supplier, supplierInvoiceNumber: 'OLD-1', withholdings: [] }).expect(201);
    inv3 = conv.body.id;
    expect(conv.body).toMatchObject({ convertedFromEntry: true, stockEntryId: e.body.id, payable: 10_000 });
    expect((await stock(pEx)).onHand).toBe(before);
    const rev = await posted(a, { sourceType: 'PURCHASE_INVOICE', sourceId: inv3, kind: 'ENTRY_REVERSAL' });
    expect(rev.v.reversalOfId).toBe(prov.v.id);
    expect((await prisma.system.accountingVoucher.findUniqueOrThrow({ where: { id: prov.v.id } })).reversedById).toBe(rev.v.id);
    const full = await posted(a, { sourceType: 'PURCHASE_INVOICE', sourceId: inv3, kind: 'PURCHASE' });
    expect(full.lines).toEqual({ '14350501': { debit: 10_000, credit: 0 }, '22050501': { debit: 0, credit: 10_000 } });
    expect(full.v.entries.every((x) => x.thirdPartyId === supplier)).toBe(true);
    const again = await http.post(`/api/purchases/invoices/from-entry/${e.body.id}`).set(auth(a.token)).send({ thirdPartyId: supplier, supplierInvoiceNumber: 'OLD-2' }).expect(409);
    expect(again.body.code).toBe('ENTRY_ALREADY_LINKED');
    await http.post(`/api/purchases/invoices/${inv3}/void`).set(auth(a.token)).send({ reason: 'Error de registro' }).expect(409);
    expect(await prisma.system.auditLog.count({ where: { merchantId: a.merchantId, action: 'purchases.invoice.convert', entityId: inv3 } })).toBe(1);
  });

  it('nota crédito del proveedor: devuelve mercancía y reversa inventario, IVA, retenciones y lo que debes', async () => {
    const inv = (await http.get(`/api/purchases/invoices/${inv1}`).set(auth(a.token)).expect(200)).body;
    const line = inv.lines.find((l: { variantId: string }) => l.variantId === pIva);
    const before = (await stock(pIva)).onHand;
    const cn = await http
      .post('/api/purchases/credit-notes')
      .set(auth(a.token))
      .send({ invoiceId: inv1, supplierNoteNumber: 'NC-55', issueDate: today, reason: 'Camisas defectuosas', lines: [{ invoiceLineId: line.id, quantity: 10 }] })
      .expect(201);
    expect(cn.body).toMatchObject({ subtotal: 200_000, taxTotal: 38_000, total: 238_000, withholdingTotal: 12_632, payableReduction: 225_368 });
    expect((await stock(pIva)).onHand).toBe(before - 10);
    const v = await posted(a, { sourceType: 'PURCHASE_CREDIT_NOTE', sourceId: cn.body.id, kind: 'CREDIT_NOTE' });
    expect(v.lines).toEqual({
      '22050501': { debit: 225_368, credit: 0 },
      '23654001': { debit: 5_000, credit: 0 },
      '23670101': { debit: 5_700, credit: 0 },
      '23680101': { debit: 1_932, credit: 0 },
      '14350501': { debit: 0, credit: 200_000 },
      '24080201': { debit: 0, credit: 38_000 },
    });
    const after = (await http.get(`/api/purchases/invoices/${inv1}`).set(auth(a.token)).expect(200)).body;
    expect(after.balance).toBe(2_736_350 - 225_368);
    // No se devuelven más unidades de las compradas.
    await http.post('/api/purchases/credit-notes').set(auth(a.token)).send({ invoiceId: inv1, supplierNoteNumber: 'NC-56', issueDate: today, reason: 'Otra', lines: [{ invoiceLineId: line.id, quantity: 91 }] }).expect(400);
    // Una compra con notas crédito no se anula.
    await http.post(`/api/purchases/invoices/${inv1}/void`).set(auth(a.token)).send({ reason: 'Error de registro' }).expect(409);
  });

  it('gastos: pagado desde el banco (egreso) y a crédito con IVA y retenciones sugeridas (queda por pagar)', async () => {
    const paid = await http.post('/api/purchases/expenses').set(auth(a.token)).send({ date: today, category: 'RENT', amount: 1_200_000, description: 'Arriendo del local', method: 'TRANSFER', withholdings: [] }).expect(201);
    expect(paid.body).toMatchObject({ type: 'EXPENSE', paidAtRegistration: true, balance: 0, paymentStatus: 'PAID', expenseCategory: 'RENT' });
    const pv = await posted(a, { sourceType: 'PURCHASE_INVOICE', sourceId: paid.body.id, kind: 'PURCHASE' });
    expect(pv.v.type).toBe('DISBURSEMENT');
    expect(pv.lines).toEqual({ '51201001': { debit: 1_200_000, credit: 0 }, '11100501': { debit: 0, credit: 1_200_000 } });
    const credit = await http
      .post('/api/purchases/expenses')
      .set(auth(a.token))
      .send({ date: today, category: 'ADVERTISING', amount: 595_000, iva: 95_000, description: 'Pauta en redes', thirdPartyId: supplier, onCredit: true, dueDate: addDays(3) })
      .expect(201);
    expCredit = credit.body.id;
    expect(credit.body).toMatchObject({ paidAtRegistration: false, total: 595_000, withholdingTotal: 39_080, payable: 555_920, balance: 555_920, paymentStatus: 'DUE_SOON' });
    const cv = await posted(a, { sourceType: 'PURCHASE_INVOICE', sourceId: expCredit, kind: 'PURCHASE' });
    expect(cv.lines).toEqual({
      '52356001': { debit: 500_000, credit: 0 },
      '24080201': { debit: 95_000, credit: 0 },
      '23652501': { debit: 0, credit: 20_000 },
      '23670101': { debit: 0, credit: 14_250 },
      '23680101': { debit: 0, credit: 4_830 },
      '23359501': { debit: 0, credit: 555_920 },
    });
    // A crédito exige saber a quién le debes.
    await http.post('/api/purchases/expenses').set(auth(a.token)).send({ date: today, category: 'OTHER', amount: 10_000, description: 'Algo', onCredit: true }).expect(400);
    const list = (await http.get('/api/purchases/expenses').set(auth(a.token)).expect(200)).body;
    expect(list.items.map((i: { id: string }) => i.id)).toEqual(expect.arrayContaining([paid.body.id, expCredit]));
  });

  it('pagos: parcial, uno que cubre varias facturas, reparto automático, sin pagar de más; cuentas por pagar y resumen', async () => {
    const p1 = await http.post('/api/purchases/payments').set(auth(a.token)).send({ thirdPartyId: supplier, date: today, method: 'TRANSFER', allocations: [{ invoiceId: inv1, amount: 1_000_000 }] }).expect(201);
    const v1 = await posted(a, { sourceType: 'SUPPLIER_PAYMENT', sourceId: p1.body.id, kind: 'PAYMENT' });
    expect(v1.v.type).toBe('DISBURSEMENT');
    expect(v1.lines).toEqual({ '22050501': { debit: 1_000_000, credit: 0 }, '11100501': { debit: 0, credit: 1_000_000 } });
    const rest1 = 2_736_350 - 225_368 - 1_000_000;
    expect((await http.get(`/api/purchases/invoices/${inv1}`).set(auth(a.token)).expect(200)).body.balance).toBe(rest1);
    // Pagar de más: 409 y nada cambia.
    const over = await http.post('/api/purchases/payments').set(auth(a.token)).send({ thirdPartyId: supplier, date: today, method: 'CASH', allocations: [{ invoiceId: inv1, amount: rest1 + 1 }] }).expect(409);
    expect(over.body.code).toBe('OVERPAY');
    // Un pago para dos facturas (compra y gasto a crédito).
    const p2 = await http
      .post('/api/purchases/payments')
      .set(auth(a.token))
      .send({ thirdPartyId: supplier, date: today, method: 'TRANSFER', reference: 'TRF-889', allocations: [{ invoiceId: inv1, amount: rest1 }, { invoiceId: expCredit, amount: 300_000 }] })
      .expect(201);
    expect(p2.body.amount).toBe(rest1 + 300_000);
    const v2 = await posted(a, { sourceType: 'SUPPLIER_PAYMENT', sourceId: p2.body.id, kind: 'PAYMENT' });
    expect(v2.lines).toEqual({ '22050501': { debit: rest1, credit: 0 }, '23359501': { debit: 300_000, credit: 0 }, '11100501': { debit: 0, credit: rest1 + 300_000 } });
    expect((await http.get(`/api/purchases/invoices/${inv1}`).set(auth(a.token)).expect(200)).body).toMatchObject({ balance: 0, paymentStatus: 'PAID' });
    // Reparto automático: primero lo que vence antes (el gasto vence en 3 días).
    const p3 = await http.post('/api/purchases/payments').set(auth(a.token)).send({ thirdPartyId: supplier, date: today, method: 'CASH', amount: 55_920 }).expect(201);
    expect(p3.body.allocations).toEqual([expect.objectContaining({ invoiceId: expCredit, amount: 55_920 })]);
    const v3 = await posted(a, { sourceType: 'SUPPLIER_PAYMENT', sourceId: p3.body.id, kind: 'PAYMENT' });
    expect(v3.lines).toEqual({ '23359501': { debit: 55_920, credit: 0 }, '11050501': { debit: 0, credit: 55_920 } });
    // Anular un pago: la factura vuelve a deberse y el egreso se reversa.
    await http.post(`/api/purchases/payments/${p3.body.id}/void`).set(auth(a.token)).send({ reason: 'Pago duplicado' }).expect(200);
    const rv = await posted(a, { sourceType: 'SUPPLIER_PAYMENT', sourceId: p3.body.id, kind: 'VOID' });
    expect(rv.v.reversalOfId).toBe(v3.v.id);
    await http.post('/api/purchases/payments').set(auth(a.token)).send({ thirdPartyId: supplier, date: today, method: 'CASH', amount: 55_920 }).expect(201);
    // Cuentas por pagar: gasto (200.000, vence esta semana) + mercancía recibida (238.000) + entrada convertida (10.000).
    const pay = (await http.get('/api/purchases/payables').set(auth(readonly)).expect(200)).body;
    expect(pay.totals).toMatchObject({ total: 448_000, dueThisWeek: 200_000, overdue: 0 });
    expect(pay.suppliers[0]).toMatchObject({ thirdPartyId: supplier, balance: 448_000, dueThisWeek: 200_000 });
    const detail = (await http.get(`/api/purchases/payables/${supplier}`).set(auth(a.token)).expect(200)).body;
    expect(detail.balance).toBe(448_000);
    expect(detail.payments.length).toBeGreaterThanOrEqual(4);
    const s = (await http.get(`/api/accounting/summary?month=${month}`).set(auth(a.token)).expect(200)).body;
    expect(s.payablesDetail).toEqual({ total: 448_000, dueThisWeek: 200_000, overdue: 0, link: '/compras/por-pagar' });
    expect(s.pending.items.find((i: { kind: string }) => i.kind === 'PAYABLES_DUE')).toEqual({ kind: 'PAYABLES_DUE', message: 'Tienes $200.000 por pagar a proveedores que vence esta semana.', action: { label: 'Ver cuentas por pagar', to: '/compras/por-pagar' } });
    expect(typeof s.payables).toBe('number');
    // Alerta diaria (una sola vez al día).
    expect(await runAsMerchant(a.merchantId, () => posting.payablesAlert())).toMatchObject({ dueThisWeek: 200_000 });
    expect(await runAsMerchant(a.merchantId, () => posting.payablesAlert())).toBeNull();
    expect(await prisma.system.auditLog.count({ where: { merchantId: a.merchantId, action: { in: ['purchases.payment.create', 'purchases.payment.void'] } } })).toBe(5);
  });

  it('antigüedad de saldos: por vencer, 31–60 y más de 90 días (JSON y Excel)', async () => {
    const old = async (days: number, amount: number) =>
      http.post('/api/purchases/expenses').set(auth(a.token)).send({ date: addDays(-days - 5), dueDate: addDays(-days), category: 'OTHER', amount, description: `Gasto viejo ${days}`, thirdPartyId: supplier, onCredit: true, withholdings: [] }).expect(201);
    await old(40, 100_000);
    await old(100, 50_000);
    const ag = (await http.get('/api/purchases/aging').set(auth(a.token)).expect(200)).body;
    const row = ag.rows.find((r: { thirdPartyId: string }) => r.thirdPartyId === supplier);
    expect(row).toMatchObject({ notDue: 448_000, d0_30: 0, d31_60: 100_000, d61_90: 0, d90plus: 50_000, total: 598_000, invoices: 5 });
    expect(ag.totals.total).toBe(598_000);
    expect(ag.buckets.map((x: { key: string }) => x.key)).toEqual(['notDue', 'd0_30', 'd31_60', 'd61_90', 'd90plus']);
    const x = await http.get('/api/purchases/aging?format=xlsx').set(auth(a.token)).expect(200);
    expect(x.headers['content-type']).toMatch(/spreadsheetml/);
    const s = (await http.get(`/api/accounting/summary?month=${month}`).set(auth(a.token)).expect(200)).body;
    expect(s.payablesDetail.overdue).toBe(150_000);
    expect(s.pending.items.find((i: { kind: string }) => i.kind === 'PAYABLES_OVERDUE')).toBeTruthy();
  });

  it('caja menor: constitución, gastos del responsable, reembolso (legalización + reposición) y arqueo con faltante', async () => {
    const fund = await http.post('/api/purchases/petty-cash/funds').set(auth(a.token)).send({ locationId: loc, name: 'Tienda centro', custodianUserId: cashier.userId, amount: 300_000, method: 'TRANSFER' }).expect(201);
    expect(fund.body).toMatchObject({ balance: 300_000, accountCode: '11051001' });
    const opening = fund.body.movements.find((m: { type: string }) => m.type === 'OPENING');
    const ov = await posted(a, { sourceType: 'PETTY_CASH', sourceId: opening.id, kind: 'OPEN' });
    expect(ov.lines).toEqual({ '11051001': { debit: 300_000, credit: 0 }, '11100501': { debit: 0, credit: 300_000 } });
    // El cajero responsable ve su fondo y registra gastos; otro usuario no.
    expect((await http.get('/api/purchases/petty-cash/funds').set(auth(cashier.token)).expect(200)).body.map((f: { id: string }) => f.id)).toEqual([fund.body.id]);
    await http.post(`/api/purchases/petty-cash/funds/${fund.body.id}/expenses`).set(auth(cashier.token)).send({ date: today, category: 'CLEANING', amount: 50_000, description: 'Jabón y escobas' }).expect(201);
    const e2 = await http.post(`/api/purchases/petty-cash/funds/${fund.body.id}/expenses`).set(auth(cashier.token)).send({ date: today, category: 'STATIONERY', amount: 30_000, description: 'Resma de papel' }).expect(201);
    await http.post(`/api/purchases/petty-cash/movements/${e2.body.id}/attachments`).set(auth(cashier.token)).attach('file', Buffer.from('%PDF-1.4 recibo de papelería'), 'recibo.pdf').expect(201);
    await http.post(`/api/purchases/petty-cash/funds/${fund.body.id}/expenses`).set(auth(seller)).send({ date: today, category: 'OTHER', amount: 1_000, description: 'No soy responsable' }).expect(403);
    await http.post(`/api/purchases/petty-cash/funds/${fund.body.id}/expenses`).set(auth(cashier.token)).send({ date: today, category: 'OTHER', amount: 500_000, description: 'Demasiado' }).expect(409);
    await http.post(`/api/purchases/petty-cash/funds/${fund.body.id}/reimburse`).set(auth(cashier.token)).send({}).expect(403);
    const r = await http.post(`/api/purchases/petty-cash/funds/${fund.body.id}/reimburse`).set(auth(a.token)).send({ method: 'TRANSFER' }).expect(200);
    expect(r.body).toMatchObject({ total: 80_000, expenses: 2 });
    expect(r.body.fund.balance).toBe(300_000);
    const lv = await posted(a, { sourceType: 'PETTY_CASH', sourceId: r.body.reimbursementId, kind: 'LEGALIZE' });
    expect(lv.lines).toEqual({ '51952501': { debit: 50_000, credit: 0 }, '51953001': { debit: 30_000, credit: 0 }, '11051001': { debit: 0, credit: 80_000 } });
    const rp = await posted(a, { sourceType: 'PETTY_CASH', sourceId: r.body.reimbursementId, kind: 'REPLENISH' });
    expect(rp.lines).toEqual({ '11051001': { debit: 80_000, credit: 0 }, '11100501': { debit: 0, credit: 80_000 } });
    await http.post(`/api/purchases/petty-cash/funds/${fund.body.id}/reimburse`).set(auth(a.token)).send({}).expect(409);
    const c = await http.post(`/api/purchases/petty-cash/funds/${fund.body.id}/count`).set(auth(cashier.token)).send({ counted: 295_000 }).expect(200);
    expect(c.body).toMatchObject({ expected: 300_000, counted: 295_000, difference: -5_000 });
    const cv = await posted(a, { sourceType: 'PETTY_CASH', sourceId: c.body.countId, kind: 'COUNT' });
    expect(cv.lines).toEqual({ '53159501': { debit: 5_000, credit: 0 }, '11051001': { debit: 0, credit: 5_000 } });
    // Un segundo fondo usa la siguiente auxiliar de 110510.
    const f2 = await http.post('/api/purchases/petty-cash/funds').set(auth(a.token)).send({ locationId: loc, name: 'Bodega', custodianUserId: cashier.userId, amount: 100_000 }).expect(201);
    expect(f2.body.accountCode).toBe('11051002');
    // Resumen: lo que gastaste en el mes (gastos + caja menor; sin la mercancía).
    const s = (await http.get(`/api/accounting/summary?month=${month}`).set(auth(a.token)).expect(200)).body;
    expect(s.spentBreakdown).toMatchObject({ expenses: 1_200_000 + 595_000, services: 0, pettyCash: 80_000 });
    expect(s.spent).toBe(1_200_000 + 595_000 + 80_000);
    const actions = (await prisma.system.auditLog.findMany({ where: { merchantId: a.merchantId, action: { startsWith: 'purchases.petty_cash.' } }, select: { action: true } })).map((x) => x.action);
    expect(actions).toEqual(expect.arrayContaining(['purchases.petty_cash.create', 'purchases.petty_cash.expense', 'purchases.petty_cash.reimburse', 'purchases.petty_cash.count', 'purchases.petty_cash.attach']));
  });

  it('anular una compra: la mercancía sale del inventario y el asiento se reversa', async () => {
    const res = await http.post('/api/purchases/invoices').set(auth(a.token)).send({ thirdPartyId: supplier, supplierInvoiceNumber: 'FE-ERR', issueDate: today, locationId: loc, withholdings: [], lines: [{ variantId: pEx, quantity: 2, unitCost: 3_000, taxCode: 'EXCLUIDO' }] }).expect(201);
    const before = (await stock(pEx)).onHand;
    const pv = await posted(a, { sourceType: 'PURCHASE_INVOICE', sourceId: res.body.id, kind: 'PURCHASE' });
    await http.post(`/api/purchases/invoices/${res.body.id}/void`).set(auth(a.token)).send({ reason: 'Se registró dos veces' }).expect(200);
    expect((await stock(pEx)).onHand).toBe(before - 2);
    const rv = await posted(a, { sourceType: 'PURCHASE_INVOICE', sourceId: res.body.id, kind: 'VOID' });
    expect(rv.v.reversalOfId).toBe(pv.v.id);
    expect((await proc(a, { sourceType: 'PURCHASE_INVOICE', sourceId: res.body.id, kind: 'RECEPTION_VOID' })).status).toBe('SKIPPED');
    // Anulada, el mismo número se puede volver a registrar.
    await http.post('/api/purchases/invoices').set(auth(a.token)).send({ thirdPartyId: supplier, supplierInvoiceNumber: 'FE-ERR', issueDate: today, locationId: loc, withholdings: [], lines: [{ variantId: pEx, quantity: 2, unitCost: 3_000, taxCode: 'EXCLUIDO' }] }).expect(201);
  });

  it('documento soporte sugerido: proveedor persona natural no responsable de IVA y sin CUFE', async () => {
    const res = await http
      .post('/api/purchases/invoices')
      .set(auth(a.token))
      .send({ supplier: { docType: 'CC', docNumber: '1020304050', name: 'Pedro Pérez', personType: 'NATURAL', regime: 'NO_RESPONSABLE_IVA' }, supplierInvoiceNumber: 'CTA-7', issueDate: today, locationId: loc, lines: [{ description: 'Arreglo de la puerta', expenseCategory: 'MAINTENANCE', quantity: 1, unitCost: 80_000 }] })
      .expect(201);
    expect(res.body).toMatchObject({ suggestSupportDocument: true, total: 80_000 });
    const tp = await prisma.system.accountingThirdParty.findUniqueOrThrow({ where: { id: res.body.supplier.id } });
    expect(tp.roles).toContain('SUPPLIER');
    const v = await posted(a, { sourceType: 'PURCHASE_INVOICE', sourceId: res.body.id, kind: 'PURCHASE' });
    expect(v.lines['51451001']).toEqual({ debit: 80_000, credit: 0 });
  });

  it('multi-tenant: otro comercio no ve ni paga compras, proveedores ni cajas menores ajenas', async () => {
    await http.get(`/api/purchases/invoices/${inv1}`).set(auth(b.token)).expect(404);
    expect((await http.get('/api/purchases/invoices').set(auth(b.token)).expect(200)).body.total).toBe(0);
    expect((await http.get('/api/purchases/payables').set(auth(b.token)).expect(200)).body.totals.total).toBe(0);
    await http.post('/api/purchases/payments').set(auth(b.token)).send({ thirdPartyId: supplier, date: today, amount: 1_000 }).expect(404);
    await http.post(`/api/purchases/invoices/${inv2}/receive`).set(auth(b.token)).expect(404);
    await http.post('/api/purchases/credit-notes').set(auth(b.token)).send({ invoiceId: inv1, supplierNoteNumber: 'X', issueDate: today, reason: 'Ajena', lines: [{ invoiceLineId: inv1, amount: 1 }] }).expect(404);
    expect((await http.get('/api/purchases/petty-cash/funds').set(auth(b.token)).expect(200)).body).toEqual([]);
    // RLS: aun sin el filtro del cliente, la base no devuelve filas de otro comercio.
    const rows = await runAsMerchant(b.merchantId, () => prisma.tx((tx) => tx.$queryRaw<Array<{ n: bigint }>>`SELECT count(*)::bigint AS n FROM "PurchaseInvoice"`));
    expect(Number(rows[0]!.n)).toBe(0);
    expect(await runAsMerchant(b.merchantId, () => posting.processSource({ sourceType: 'PURCHASE_INVOICE', sourceId: inv1, kind: 'PURCHASE' }))).toMatchObject({ status: 'NOT_READY' });
  });

  it('comercio existente: la actualización de cuentas por defecto (v3) crea las cuentas nuevas y quita «provisional»', async () => {
    const m = b.merchantId;
    await prisma.system.accountingAccount.updateMany({ where: { merchantId: m, code: '22050501' }, data: { name: 'Proveedores nacionales (provisional)' } });
    await prisma.system.accountingAccount.deleteMany({ where: { merchantId: m, code: { in: ['23670101', '51359501'] } } });
    await prisma.system.accountingRule.deleteMany({ where: { merchantId: m, event: { in: ['EXPENSE', 'WITHHOLDING_PRACTICED'] } } });
    await prisma.system.accountingSettings.update({ where: { merchantId: m }, data: { defaultsVersion: 2 } });
    await runAsMerchant(m, () => posting.sweep());
    expect((await prisma.system.accountingSettings.findUniqueOrThrow({ where: { merchantId: m } })).defaultsVersion).toBe(ACCOUNTING_DEFAULTS_VERSION);
    expect((await prisma.system.accountingAccount.findFirstOrThrow({ where: { merchantId: m, code: '22050501' } })).name).toBe('Proveedores nacionales');
    expect(await prisma.system.accountingAccount.count({ where: { merchantId: m, code: { in: ['23670101', '51359501'] } } })).toBe(2);
    expect(await prisma.system.accountingRule.count({ where: { merchantId: m, event: 'EXPENSE', scope: '*|*' } })).toBe(11);
    expect(await prisma.system.auditLog.count({ where: { merchantId: m, action: 'accounting.defaults_upgrade' } })).toBe(1);
  });
});
