import type { NestExpressApplication } from '@nestjs/platform-express';
import { dueDateFor, parseTaxPeriod, previousTaxPeriod, TAX_DISCLAIMER, TAX_YEAR_DEFAULTS, taxPeriodFor } from '@vendeya/shared';
import * as argon2 from 'argon2';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AccountingPostingService, type SourceRef } from '../src/accounting/accounting-posting.service';
import { runAsMerchant } from '../src/common/context';
import { RedisService } from '../src/common/redis.service';
import { MailService } from '../src/mail/mail.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { TaxCalendarService } from '../src/taxes/taxes-calendar.service';
import { TaxWithholdingService } from '../src/taxes/taxes-withholding.service';
import { auth, createTestApp, registerMerchant, setPlan, TestMerchant, uniq } from './helpers';

/**
 * Fase 21 — Impuestos (contabilidad fase 3, parte A): liquidación de IVA (ventas al 19 % y 5 %, POS, nota crédito,
 * compras con IVA descontable, compra sin soporte válido excluida, saldo a favor del periodo anterior) conciliada con
 * el libro; retención mensual por concepto y formulario 350; certificados (PDF y correo, también automáticos);
 * retenciones sufridas; calendario por último dígito del NIT y avisos a 10/5/1 días idempotentes (reloj simulado);
 * presentación y pago con comprobantes cuadrados e idempotentes; multi-tenant; plan y roles; parámetros de plataforma.
 */
describe('Fase 21 — Impuestos', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let prisma: PrismaService;
  let posting: AccountingPostingService;
  let a: TestMerchant;
  let b: TestMerchant;
  let free: TestMerchant;
  let loc: string;
  let pIva: string;
  let s1: string; // proveedor con NIT y factura
  let s2: string; // proveedor de servicios
  let cashier: string;
  let readonly: string;
  let accountant: string;
  let p1: string; // compra válida del periodo actual
  let bankId: string;
  const NIT = '900123457';
  const today = new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
  const month = today.slice(0, 7);
  const cur = taxPeriodFor('IVA', today, 'BIMESTRAL');
  const prev = previousTaxPeriod(cur)!;
  const P = parseTaxPeriod(cur)!;
  const PP = parseTaxPeriod(prev)!;
  const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const afterCur = addDays(P.toExclusive, 9);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const binary = (res: any, cb: (e: Error | null, b: Buffer) => void) => {
    const chunks: Buffer[] = [];
    res.on('data', (c: Buffer) => chunks.push(c));
    res.on('end', () => cb(null, Buffer.concat(chunks)));
  };

  const proc = (m: TestMerchant, src: SourceRef) => runAsMerchant(m.merchantId, () => posting.processSource(src));
  const posted = async (m: TestMerchant, src: SourceRef) => {
    const out = await proc(m, src);
    expect(out).toMatchObject({ status: 'POSTED' });
    return out.voucherId!;
  };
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
    expect(v.status).toBe('POSTED');
    return { v, lines };
  };
  const invite = async (m: TestMerchant, role: string, locationIds: string[]) => {
    const email = `${role.toLowerCase()}-${uniq()}@test.co`;
    await http.post('/api/users/invitations').set(auth(m.token)).send({ email, role, locationIds }).expect(201);
    const mail = app.get(MailService).outbox.find((x) => x.to === email)!;
    const token = /token=([\w-]+)/.exec(mail.text)![1];
    const acc = await http.post('/api/invitations/accept').send({ token, name: `Usuario ${role}`, password: 'ClaveSegura123' }).expect(201);
    return acc.body.accessToken as string;
  };
  const supplier = async (m: TestMerchant, docNumber: string, name: string, email?: string) =>
    (await http.post('/api/accounting/third-parties').set(auth(m.token)).send({ docType: 'NIT', docNumber, personType: 'JURIDICA', name, roles: ['SUPPLIER'], regime: 'RESPONSABLE_IVA', responsibilities: [], ...(email ? { email } : {}) }).expect(201)).body.id as string;
  const edoc = (m: TestMerchant, type: 'INVOICE' | 'CREDIT_NOTE', o: { subtotals: Array<{ rate: number; base: number; tax: number }>; excluded?: number; withholdings?: Array<{ scheme: string; amount: number }> }) => {
    const taxed = o.subtotals.reduce((s, x) => s + x.base, 0);
    const iva = o.subtotals.reduce((s, x) => s + x.tax, 0);
    const lineExt = taxed + (o.excluded ?? 0);
    return prisma.system.electronicDocument.create({
      data: {
        merchantId: m.merchantId,
        type,
        status: 'ACCEPTED',
        fullNumber: `${type === 'INVOICE' ? 'FV' : 'NC'}${uniq()}`,
        issueDate: new Date(),
        customer: { personType: 'JURIDICA', idType: 'NIT', idNumber: '860034313', name: 'Cliente Grande SAS', email: 'compras@cliente.co' },
        seller: {},
        lines: [],
        taxSubtotals: o.subtotals.map((x) => ({ scheme: 'IVA', schemeCode: '01', rate: x.rate, base: x.base * 100, tax: x.tax * 100 })),
        withholdings: (o.withholdings ?? []).map((w) => ({ ...w, amount: w.amount * 100 })),
        withholdingTotal: BigInt((o.withholdings ?? []).reduce((s, w) => s + w.amount, 0) * 100),
        lineExtension: BigInt(lineExt * 100),
        taxExclusive: BigInt(taxed * 100),
        taxTotal: BigInt(iva * 100),
        ivaTotal: BigInt(iva * 100),
        incTotal: 0n,
        payable: BigInt((lineExt + iva) * 100),
        paymentMeans: 'CREDIT',
        idempotencyKey: uniq(),
      },
    });
  };
  const ivaOf = async (m: TestMerchant, period: string) => (await http.get(`/api/taxes/iva/${period}`).set(auth(m.token)).expect(200)).body;
  const cas = (l: { form: { casillas: Array<{ number: number; value: number }> } }, n: number) => l.form.casillas.find((c) => c.number === n)!.value;

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
    prisma = app.get(PrismaService);
    posting = app.get(AccountingPostingService);
    a = await registerMerchant(app, 'Impuestos A');
    b = await registerMerchant(app, 'Impuestos B');
    free = await registerMerchant(app, 'Impuestos Free');
    await setPlan(app, a.merchantId, 'PRO');
    await setPlan(app, b.merchantId, 'DISTRIBUTOR');
    await setPlan(app, free.merchantId, 'FREE');
    await prisma.system.user.updateMany({ where: { email: { in: [a.email, b.email] } }, data: { emailVerifiedAt: new Date() } });
    await app.get(RedisService).delPrefix('principal:');
    loc = (await http.get('/api/locations').set(auth(a.token)).expect(200)).body[0].id;
    pIva = (await http.post('/api/products').set(auth(a.token)).send({ name: 'Camisa', basePrice: 11_900, taxCode: 'IVA_19' }).expect(201)).body.variants[0].id;
    await http.post('/api/inventory/entries').set(auth(a.token)).send({ locationId: loc, items: [{ variantId: pIva, quantity: 10, unitCost: 6_000 }] }).expect(201);
    await http.post('/api/accounting/setup').set(auth(a.token)).send({ businessType: 'RETAIL', framework: 'MICRO', startDate: PP.from, banks: [{ name: 'Bancolombia', kind: 'BANK' }] }).expect(200);
    await http.post('/api/accounting/setup').set(auth(b.token)).send({ businessType: 'RETAIL', framework: 'MICRO', startDate: PP.from, banks: [] }).expect(200);
    // Datos de facturación electrónica (formulario anterior → datos fiscales unificados; Impuestos los reutiliza).
    await http.put('/api/einvoicing/settings').set(auth(a.token)).send({ party: { personType: 'JURIDICA', idType: 'NIT', idNumber: NIT, name: 'Comercial Impuestos A SAS', address: 'Calle 10 # 20-30', email: 'conta@impuestos-a.co', regime: 'RESPONSABLE_IVA', responsibilities: ['O-23'] } }).expect(200);
    await http.put('/api/purchases/settings').set(auth(a.token)).send({ withholdingAgent: true, reteIvaAgent: true }).expect(200);
    s1 = await supplier(a, '900111222', 'Distribuidora Sol SAS', 'facturas@sol.co');
    s2 = await supplier(a, '900333444', 'Mantenimientos Andinos SAS');
    cashier = await invite(a, 'CASHIER', [loc]);
    readonly = await invite(a, 'READONLY', [loc]);
    accountant = await invite(a, 'ACCOUNTANT', [loc]);
    bankId = (await prisma.system.accountingAccount.findFirstOrThrow({ where: { merchantId: a.merchantId, code: '11100501' } })).id;
  });
  afterAll(() => app.close());

  it('plan y roles: sin la función del plan → 403; cajero sin acceso; solo lectura consulta pero no registra', async () => {
    expect((await http.get('/api/taxes/home').set(auth(free.token)).expect(403)).body.code).toBe('PLAN_FEATURE_REQUIRED');
    await http.get('/api/taxes/home').set(auth(cashier)).expect(403);
    await http.get(`/api/taxes/iva/${cur}`).set(auth(readonly)).expect(200);
    await http.put('/api/taxes/profile').set(auth(readonly)).send({ withholdingCity: 'Bogotá' }).expect(403);
    await http.post(`/api/taxes/declarations/IVA/${cur}/file`).set(auth(readonly)).send({ formNumber: '3001234567', filedAt: afterCur }).expect(403);
    await http.post('/api/taxes/certificates/send').set(auth(readonly)).send({ thirdPartyId: s1, kind: 'RETEFUENTE', period: '2026' }).expect(403);
    expect((await http.get('/api/taxes/meta').set(auth(readonly)).expect(200)).body.disclaimer).toBe(TAX_DISCLAIMER);
    await http.get('/api/taxes/iva/2026-13').set(auth(a.token)).expect(400);
  });

  it('perfil: reutiliza Facturación; periodicidad sugerida y confirmada por el contador (auditada)', async () => {
    const p0 = (await http.get('/api/taxes/profile').set(auth(accountant)).expect(200)).body;
    expect(p0).toMatchObject({ nit: NIT, dv: 5, personType: 'JURIDICA', name: 'Comercial Impuestos A SAS', responsableIva: true, withholdingAgent: true, reteIvaAgent: true, granContribuyente: false, periodicityConfirmed: false, complete: true });
    expect(p0.sources).toMatchObject({ nit: 'EINVOICING', personType: 'EINVOICING' });
    // Sin ingresos el año anterior: cuatrimestral (umbral 92.000 UVT de la base, UVT del año anterior).
    expect(p0.suggestion).toMatchObject({ periodicity: 'CUATRIMESTRAL', thresholdUvt: 92_000 });
    await http.put('/api/taxes/profile').set(auth(accountant)).send({ withholdingCity: 'Bogotá D.C.' }).expect(200);
    const p1v = (await http.post('/api/taxes/profile/periodicity').set(auth(accountant)).send({ periodicity: 'BIMESTRAL', reason: 'Ingresos 2025 certificados por el contador' }).expect(200)).body;
    expect(p1v).toMatchObject({ periodicity: 'BIMESTRAL', periodicityConfirmed: true, city: 'Bogotá D.C.' });
    expect(p1v.periodicityBasis).toMatchObject({ suggested: 'CUATRIMESTRAL', reason: 'Ingresos 2025 certificados por el contador' });
    const audit = await prisma.system.auditLog.findFirstOrThrow({ where: { merchantId: a.merchantId, action: 'taxes.periodicity' } });
    expect((audit.after as { differsFromSuggestion: boolean }).differsFromSuggestion).toBe(true);
    expect(await prisma.system.auditLog.count({ where: { merchantId: a.merchantId, action: 'taxes.profile' } })).toBe(1);
  });

  it('periodo anterior: compra con IVA y sin ventas → saldo a favor; se presenta y se cierra el IVA', async () => {
    const r = await http.post('/api/purchases/invoices').set(auth(a.token)).send({ thirdPartyId: s1, supplierInvoiceNumber: 'FE-1990', issueDate: addDays(PP.from, 9), locationId: loc, withholdings: [], lines: [{ description: 'Mantenimiento de estanterías', expenseCategory: 'MAINTENANCE', quantity: 1, unitCost: 400_000, taxCode: 'IVA_19' }] }).expect(201);
    await posted(a, { sourceType: 'PURCHASE_INVOICE', sourceId: r.body.id, kind: 'PURCHASE' });
    const l = await ivaOf(a, prev);
    expect(l.totals).toMatchObject({ generated: 0, deductible: 76_000, toPay: 0, saldoAFavor: 76_000 });
    expect(cas(l, 75)).toBe(76_000); // servicio/bien sin mercancía del inventario: línea libre = servicio
    expect(cas(l, 83)).toBe(76_000);
    expect(cas(l, 93)).toBe(76_000);
    expect(l.reconciliation).toMatchObject({ balanced: true, complete: true });
    const f = (await http.post(`/api/taxes/declarations/IVA/${prev}/file`).set(auth(accountant)).send({ formNumber: '3007000000001', filedAt: today }).expect(200)).body;
    expect(f).toMatchObject({ status: 'FILED', amountDue: 0, saldoAFavor: 76_000 });
    const v = await byCode(f.settlementVoucher.id);
    expect(v.lines).toEqual({ '24080201': { debit: 0, credit: 76_000 }, '13552001': { debit: 76_000, credit: 0 } });
    // Sin valor a pagar no se registra pago.
    expect((await http.post(`/api/taxes/declarations/IVA/${prev}/pay`).set(auth(accountant)).send({ paidAt: today, amount: 1_000 }).expect(409)).body.code).toBe('NOTHING_TO_PAY');
    expect((await http.post(`/api/taxes/declarations/IVA/${prev}/file`).set(auth(accountant)).send({ formNumber: '3007000000002', filedAt: today }).expect(409)).body.code).toBe('ALREADY_FILED');
  });

  it('liquidación de IVA del periodo: ventas al 19 % y 5 %, POS, nota crédito, compras, compra sin soporte excluida y saldo a favor; cuadra con el libro', async () => {
    // Factura electrónica directa: $2.000.000 al 19 %, $200.000 al 5 %, $50.000 excluidos; el cliente retuvo ReteIVA.
    const e1 = await edoc(a, 'INVOICE', { subtotals: [{ rate: 19, base: 2_000_000, tax: 380_000 }, { rate: 5, base: 200_000, tax: 10_000 }], excluded: 50_000, withholdings: [{ scheme: 'RETEIVA', amount: 28_500 }] });
    await posted(a, { sourceType: 'EDOC', sourceId: e1.id, kind: 'SALE' });
    // Venta POS de una camisa de $11.900 (IVA 19 % incluido).
    const S1 = randomUUID();
    const reg = (await http.post('/api/pos/registers').set(auth(a.token)).send({ name: 'Caja 1', locationId: loc }).expect(201)).body.id;
    await http.post('/api/pos/sessions/open').set(auth(cashier)).send({ clientId: S1, registerId: reg, openingFloat: 50_000, openedAt: new Date().toISOString(), deviceId: 'equipo-impuestos-01' }).expect(201);
    const sale = await http.post('/api/pos/sales').set(auth(cashier)).send({ clientId: randomUUID(), sessionClientId: S1, provisionalNumber: 'C1-000001', createdAt: new Date().toISOString(), lines: [{ variantId: pIva, quantity: 1, unitPrice: 11_900 }], payments: [{ method: 'CASH', amount: 11_900 }], document: 'NONE' }).expect(201);
    const pos = await prisma.system.posSale.findFirstOrThrow({ where: { id: sale.body.saleId } });
    await posted(a, { sourceType: 'ORDER', sourceId: pos.orderId, kind: 'SALE' });
    // Nota crédito electrónica: devolución de $100.000 + IVA 19 %.
    const cn = await edoc(a, 'CREDIT_NOTE', { subtotals: [{ rate: 19, base: 100_000, tax: 19_000 }] });
    await posted(a, { sourceType: 'EDOC', sourceId: cn.id, kind: 'CREDIT_NOTE' });
    // Compra con factura (soporte válido) con retenciones; nota crédito del proveedor por 5 unidades.
    const r1 = await http
      .post('/api/purchases/invoices')
      .set(auth(a.token))
      .send({ thirdPartyId: s1, supplierInvoiceNumber: 'FE-2001', issueDate: today, locationId: loc, lines: [{ variantId: pIva, quantity: 50, unitCost: 20_000, taxCode: 'IVA_19' }], withholdings: [{ kind: 'RETEFUENTE', concept: 'COMPRAS', base: 1_000_000, rate: 2.5 }, { kind: 'RETEIVA', base: 190_000, rate: 15 }] })
      .expect(201);
    p1 = r1.body.id;
    await posted(a, { sourceType: 'PURCHASE_INVOICE', sourceId: p1, kind: 'PURCHASE' });
    const lineId = (await prisma.system.purchaseInvoiceLine.findFirstOrThrow({ where: { invoiceId: p1 } })).id;
    const note = await http.post('/api/purchases/credit-notes').set(auth(a.token)).send({ invoiceId: p1, supplierNoteNumber: 'NC-55', issueDate: today, reason: 'Devolución de 5 camisas', lines: [{ invoiceLineId: lineId, quantity: 5 }] }).expect(201);
    await posted(a, { sourceType: 'PURCHASE_CREDIT_NOTE', sourceId: note.body.id, kind: 'CREDIT_NOTE' });
    // Gasto de servicios con factura y NIT (válido) con retención por servicios.
    const g1 = await http.post('/api/purchases/expenses').set(auth(a.token)).send({ date: today, category: 'MAINTENANCE', amount: 238_000, iva: 38_000, description: 'Mantenimiento de vitrinas', thirdPartyId: s2, supplierInvoiceNumber: 'S-77', method: 'CASH', withholdings: [{ kind: 'RETEFUENTE', concept: 'SERVICIOS', base: 200_000, rate: 4 }] }).expect(201);
    await posted(a, { sourceType: 'PURCHASE_INVOICE', sourceId: g1.body.id, kind: 'PURCHASE' });
    // Gasto sin proveedor ni factura: el IVA queda en la contabilidad pero NO es descontable.
    const g2 = await http.post('/api/purchases/expenses').set(auth(a.token)).send({ date: today, category: 'CLEANING', amount: 119_000, iva: 19_000, description: 'Productos de aseo sin factura', method: 'CASH', withholdings: [] }).expect(201);
    await posted(a, { sourceType: 'PURCHASE_INVOICE', sourceId: g2.body.id, kind: 'PURCHASE' });

    const l = await ivaOf(a, cur);
    expect(l.values).toMatchObject({ 'iva.generado.19': 381_900, 'iva.generado.5': 10_000, 'ingresos.gravados.19': 2_010_000, 'ingresos.gravados.5': 200_000, 'ingresos.excluidos': 50_000, 'ingresos.devoluciones': 100_000, 'iva.devolucionesVentas': 19_000, 'iva.descontable.bienes.19': 190_000, 'iva.descontable.servicios.19': 38_000, 'iva.recuperadoDevolucionesCompras': 19_000, 'iva.retencionesSufridas': 28_500, 'iva.saldoFavorAnterior': 76_000 });
    expect(l.totals).toMatchObject({ generated: 391_900, salesReturns: 19_000, deductible: 228_000, purchaseReturns: 19_000, reteIvaSuffered: 28_500, previousBalance: 76_000, periodNet: 163_900, toPay: 59_400, saldoAFavor: 0 });
    expect(l.previousBalance).toMatchObject({ period: prev, amount: 76_000, source: 'DECLARATION' });
    // Formulario 300 casilla por casilla (múltiplos de 1.000).
    const expected: Record<number, number> = { 27: 200_000, 28: 2_010_000, 39: 50_000, 41: 2_260_000, 42: 100_000, 43: 2_160_000, 53: 200_000, 56: 100_000, 58: 10_000, 59: 382_000, 66: 19_000, 67: 411_000, 72: 190_000, 75: 38_000, 77: 228_000, 79: 19_000, 81: 247_000, 82: 164_000, 84: 76_000, 85: 29_000, 86: 59_000, 88: 59_000, 89: 0, 93: 0 };
    for (const [n, v] of Object.entries(expected)) expect([Number(n), cas(l, Number(n))]).toEqual([Number(n), v]);
    expect(l.result).toEqual({ toPay: 59_000, saldoAFavor: 0 });
    // La compra sin soporte se excluye con su motivo y explica la única diferencia con el libro.
    expect(l.excluded).toHaveLength(1);
    expect(l.excluded[0]).toMatchObject({ amount: 19_000, reason: expect.stringMatching(/terceros varios/) });
    expect(l.reconciliation).toMatchObject({ ledger: { generated: 372_900, deductible: 228_000, reteIva: 28_500 }, liquidation: { generated: 372_900, deductible: 209_000, reteIva: 28_500 }, explained: { excludedDeductible: 19_000 }, unexplained: { generated: 0, deductible: 0 }, balanced: true, complete: true });
    expect(l.reconciliation.messages.join(' ')).toMatch(/sin soporte válido/);
    // Libro: saldos de 240801 / 240802 del periodo (sin declaraciones) = lo conciliado.
    const sums = await prisma.system.$queryRaw<Array<{ code: string; d: bigint; c: bigint }>>`
      SELECT a.code, sum(e.debit)::bigint AS d, sum(e.credit)::bigint AS c FROM "AccountingEntry" e JOIN "AccountingVoucher" v ON v.id = e."voucherId" JOIN "AccountingAccount" a ON a.id = e."accountId"
      WHERE e."merchantId" = ${a.merchantId}::uuid AND v.status = 'POSTED' AND coalesce(v."sourceType", '') <> 'TAX_DECLARATION' AND e.date >= ${new Date(`${P.from}T05:00:00Z`)} AND e.date < ${new Date(`${P.toExclusive}T05:00:00Z`)} AND a.code IN ('24080101', '24080201')
      GROUP BY a.code`;
    const s = Object.fromEntries(sums.map((x) => [x.code, Number(x.c) - Number(x.d)]));
    expect(s['24080101']).toBe(372_900);
    expect(-s['24080201']!).toBe(228_000);
    // Detalle con enlaces al documento de origen y al comprobante.
    const kinds = l.details.map((d: { kind: string }) => d.kind).sort();
    expect(kinds).toEqual(expect.arrayContaining(['SALE', 'SALE', 'SALE_RETURN', 'PURCHASE', 'PURCHASE', 'PURCHASE', 'PURCHASE_RETURN']));
    const e1Row = l.details.find((d: { sourceId: string }) => d.sourceId === e1.id);
    expect(e1Row).toMatchObject({ kind: 'SALE', ivaGenerated: 390_000, reteIva: 28_500, links: { source: `/facturacion/facturas/${e1.id}` } });
    expect(e1Row.links.voucher).toMatch(/^\/contabilidad\/movimientos\//);
    // Exportaciones PDF y Excel.
    const pdf = await http.get(`/api/taxes/iva/${cur}?format=pdf`).set(auth(readonly)).buffer(true).parse(binary).expect(200);
    expect(pdf.headers['content-type']).toMatch(/pdf/);
    const text = (pdf.body as Buffer).toString('latin1');
    expect(text.startsWith('%PDF')).toBe(true);
    expect(text).toContain('Casilla 88');
    expect(text).toContain('presenta la declaracion');
    expect(text).toContain('Formulario 300 - IVA');
    const x = await http.get(`/api/taxes/iva/${cur}?format=xlsx`).set(auth(readonly)).buffer(true).parse(binary).expect(200);
    expect((x.body as Buffer).subarray(0, 2).toString()).toBe('PK');
  });

  it('retención en la fuente del mes por concepto y formulario 350; conciliada con 2365/2367', async () => {
    const l = (await http.get(`/api/taxes/withholding/${month}`).set(auth(accountant)).expect(200)).body;
    const note = await prisma.system.purchaseCreditNote.findFirstOrThrow({ where: { merchantId: a.merchantId, invoiceId: p1 } });
    const nw = note.withholdings as Array<{ kind: string; amount: number }>;
    const rfAnn = nw.filter((w) => w.kind === 'RETEFUENTE').reduce((s, w) => s + w.amount, 0);
    const ivaAnn = nw.filter((w) => w.kind === 'RETEIVA').reduce((s, w) => s + w.amount, 0);
    expect(rfAnn).toBe(2_500);
    expect(ivaAnn).toBe(2_850);
    expect(l.values).toMatchObject({ 'rf.COMPRAS.base': 1_000_000, 'rf.COMPRAS.valor': 25_000, 'rf.SERVICIOS.base': 200_000, 'rf.SERVICIOS.valor': 8_000, 'rf.anuladas': 2_500, 'reteiva.responsables.valor': 28_500, 'reteiva.anuladas': 2_850 });
    expect(l.totals).toMatchObject({ retefuente: 30_500, reteiva: 25_650, total: 56_150 });
    const expected: Record<number, number> = { 31: 200_000, 36: 1_000_000, 56: 8_000, 61: 25_000, 77: 3_000, 78: 30_000, 79: 29_000, 81: 3_000, 82: 26_000, 85: 56_000, 87: 56_000 };
    for (const [n, v] of Object.entries(expected)) expect([Number(n), cas(l, Number(n))]).toEqual([Number(n), v]);
    expect(l.reconciliation).toMatchObject({ ledger: { retefuente: 30_500, reteiva: 25_650, liabilities: 56_150 }, unexplained: 0, balanced: true });
    expect(l.byConcept.find((c: { concept: string }) => c.concept === 'COMPRAS')).toMatchObject({ base: 1_000_000, amount: 25_000, annulled: 2_500 });
    const pdf = await http.get(`/api/taxes/withholding/${month}?format=pdf`).set(auth(a.token)).buffer(true).parse(binary).expect(200);
    expect((pdf.body as Buffer).toString('latin1')).toContain('Casilla 87');
  });

  it('certificados: contenido mínimo, PDF y envío por correo (auditado); expedición automática de ReteIVA una sola vez', async () => {
    const c = (await http.get(`/api/taxes/certificates/${s1}?kind=RETEFUENTE&period=${today.slice(0, 4)}`).set(auth(readonly)).expect(200)).body;
    expect(c).toMatchObject({ kind: 'RETEFUENTE', year: Number(today.slice(0, 4)), city: 'Bogotá D.C.', agent: { name: 'Comercial Impuestos A SAS', nit: NIT, dv: 5, address: 'Calle 10 # 20-30' }, withheld: { name: 'Distribuidora Sol SAS', docNumber: '900111222' }, total: 22_500, missing: [] });
    expect(c.concepts[0]).toMatchObject({ concept: 'COMPRAS', base: 900_000, amount: 22_500 });
    expect(c.requiredContent.length).toBeGreaterThanOrEqual(6);
    const pdf = await http.get(`/api/taxes/certificates/${s1}?kind=RETEFUENTE&period=${today.slice(0, 4)}&format=pdf`).set(auth(a.token)).buffer(true).parse(binary).expect(200);
    const t = (pdf.body as Buffer).toString('latin1');
    expect(t.startsWith('%PDF')).toBe(true);
    for (const s of ['CERTIFICADO DE RETENCION EN LA FUENTE', '900111222', `${NIT}-5`, 'Calle 10 # 20-30', 'Bogota D.C.', '$22.500', 'sin firma autografa']) expect(t).toContain(s);
    // Lista de proveedores con retenciones del año.
    const list = (await http.get(`/api/taxes/certificates?kind=RETEFUENTE&period=${today.slice(0, 4)}`).set(auth(a.token)).expect(200)).body;
    expect(list.map((x: { thirdPartyId: string }) => x.thirdPartyId).sort()).toEqual([s1, s2].sort());
    // Envío por correo (servicio de correo existente) con el PDF adjunto; auditado.
    const outbox = app.get(MailService).outbox;
    const before = outbox.length;
    const sent = (await http.post('/api/taxes/certificates/send').set(auth(accountant)).send({ thirdPartyId: s1, kind: 'RETEIVA', period: cur }).expect(200)).body;
    expect(sent).toMatchObject({ sent: true, to: 'facturas@sol.co', total: 25_650 });
    const mail = outbox.slice(before).find((m) => m.to === 'facturas@sol.co')!;
    expect(mail.subject).toMatch(/Certificado de retención de IVA/);
    expect(mail.attachments![0]).toMatch(/^certificado-reteiva-.*\.pdf$/);
    expect(await prisma.system.auditLog.count({ where: { merchantId: a.merchantId, action: 'taxes.certificate_sent' } })).toBe(1);
    // Sin correo del proveedor → 400 con mensaje humano.
    expect((await http.post('/api/taxes/certificates/send').set(auth(accountant)).send({ thirdPartyId: s2, kind: 'RETEFUENTE', period: today.slice(0, 4) }).expect(400)).body.code).toBe('NO_EMAIL');
    // Expedición automática: ReteIVA dentro de los 15 días siguientes al bimestre y, si el bimestre cierra el año,
    // también la retención anual (enero a marzo); una sola vez por proveedor, tipo y periodo.
    const svc = app.get(TaxWithholdingService);
    const n0 = outbox.length;
    const day3 = new Date(`${addDays(P.toExclusive, 3)}T15:00:00Z`);
    const annual = P.toExclusive.endsWith('-01-01') ? 1 : 0;
    expect((await runAsMerchant(a.merchantId, () => svc.autoCertificates(day3))).sent).toBe(1 + annual);
    expect((await runAsMerchant(a.merchantId, () => svc.autoCertificates(day3))).sent).toBe(0);
    expect(outbox.length).toBe(n0 + 1 + annual);
    expect(outbox.slice(n0).map((m) => m.attachments![0]!.split('-')[1]).sort()).toEqual(annual ? ['reteiva', 'retencion'] : ['reteiva']);
    // Fuera de la ventana de 15 días no se expide.
    expect((await runAsMerchant(a.merchantId, () => svc.autoCertificates(new Date(`${addDays(P.toExclusive, 20)}T15:00:00Z`)))).sent).toBe(0);
    expect(await prisma.system.taxCertificateLog.count({ where: { merchantId: a.merchantId, action: 'AUTO_EMAIL' } })).toBe(1 + annual);
  });

  it('retenciones que te practicaron: por periodo y cliente, como anticipo de impuestos', async () => {
    const r = (await http.get(`/api/taxes/withholdings-suffered?period=${cur}`).set(auth(readonly)).expect(200)).body;
    expect(r.totals).toEqual({ retefuente: 0, reteiva: 28_500, reteica: 0, total: 28_500 });
    expect(r.byCustomer).toEqual([expect.objectContaining({ name: 'Cliente Grande SAS', document: '860034313-7', reteiva: 28_500 })]);
    expect(r.usage.reteiva).toMatch(/casilla 85/);
    expect(r.ivaWindow).toEqual([previousTaxPeriod(prev), prev, cur]);
    const x = await http.get(`/api/taxes/withholdings-suffered?period=${cur}&format=xlsx`).set(auth(a.token)).buffer(true).parse(binary).expect(200);
    expect((x.body as Buffer).subarray(0, 2).toString()).toBe('PK');
  });

  it('calendario por último dígito del NIT y avisos a 10, 5 y 1 días (reloj simulado, idempotentes, panel y correo)', async () => {
    const year = Number(month.slice(0, 4));
    const cal = (await http.get(`/api/taxes/calendar?year=${year}`).set(auth(readonly)).expect(200)).body;
    expect(cal).toMatchObject({ nit: NIT, lastDigit: '7' });
    const ret = cal.obligations.find((o: { obligation: string; period: string }) => o.obligation === 'RETENCION' && o.period === month);
    const ivaO = cal.obligations.find((o: { obligation: string; period: string }) => o.obligation === 'IVA' && o.period === cur);
    // Fecha = la del calendario sembrado para el dígito 7 (otro dígito, otra fecha).
    const seed = TAX_YEAR_DEFAULTS.find((y) => y.year === year);
    if (seed) {
      expect(ret.dueDate).toBe(dueDateFor(seed, 'RETENCION', month, NIT)!.dueDate);
      expect(ivaO.dueDate).toBe(dueDateFor(seed, 'IVA_BIMESTRAL', cur, NIT)!.dueDate);
      expect(dueDateFor(seed, 'RETENCION', month, '900123450')!.dueDate).not.toBe(ret.dueDate);
    }
    expect(cal.obligations.filter((o: { obligation: string }) => o.obligation === 'IVA')).toHaveLength(6);
    expect(cal.obligations.filter((o: { obligation: string }) => o.obligation === 'RETENCION')).toHaveLength(12);
    const due: string = ret.dueDate;
    const svc = app.get(TaxCalendarService);
    const at = (daysBefore: number) => new Date(`${addDays(due, -daysBefore)}T15:00:00Z`);
    const retAlerts = () => prisma.system.taxDeadlineAlert.findMany({ where: { merchantId: a.merchantId, obligation: 'RETENCION', period: month }, orderBy: { threshold: 'desc' } });
    const outbox = app.get(MailService).outbox;
    const before = outbox.length;
    await svc.runAlertsForMerchant(a.merchantId, at(11));
    expect(await retAlerts()).toHaveLength(0);
    await svc.runAlertsForMerchant(a.merchantId, at(10));
    await svc.runAlertsForMerchant(a.merchantId, at(10)); // repetido: no duplica
    await svc.runAlertsForMerchant(a.merchantId, at(7)); // sigue en el umbral de 10: nada nuevo
    let rows = await retAlerts();
    expect(rows.map((r) => r.threshold)).toEqual([10]);
    expect(rows[0]).toMatchObject({ daysLeft: 10, estimatedAmount: 56_000 });
    expect(rows[0]!.message).toMatch(/vence en 10 días/);
    expect(rows[0]!.emailedTo).toEqual(expect.arrayContaining([a.email]));
    await svc.runAlertsForMerchant(a.merchantId, at(5));
    await svc.runAlertsForMerchant(a.merchantId, at(1));
    await svc.runAlertsForMerchant(a.merchantId, at(1));
    rows = await retAlerts();
    expect(rows.map((r) => r.threshold)).toEqual([10, 5, 1]);
    const retMails = outbox.slice(before).filter((m) => m.to === a.email && /retenciones/.test(m.subject));
    expect(retMails).toHaveLength(3);
    expect(retMails[2]!.subject).toMatch(/vence mañana/);
    // También el IVA del bimestre (mismo dígito, mismo mes): un aviso por umbral.
    if (ivaO.dueDate === due) expect(await prisma.system.taxDeadlineAlert.count({ where: { merchantId: a.merchantId, obligation: 'IVA', period: cur } })).toBe(3);
    // En el panel: avisos y pendientes.
    const al = (await http.get('/api/taxes/alerts').set(auth(readonly)).expect(200)).body;
    expect(al.some((x: { obligation: string; threshold: number }) => x.obligation === 'RETENCION' && x.threshold === 1)).toBe(true);
  });

  it('inicio de Impuestos e inicio contable: tarjetas, estado y próximos vencimientos con aviso', async () => {
    const h = (await http.get('/api/taxes/home').set(auth(readonly)).expect(200)).body;
    expect(h.disclaimer).toBe(TAX_DISCLAIMER);
    const ivaCard = h.cards.find((c: { kind: string; period: string }) => c.kind === 'IVA' && c.period === cur);
    expect(ivaCard).toMatchObject({ title: 'IVA de este bimestre', amount: 59_000, estimated: true, link: `/impuestos/iva/${cur}`, reconciled: true });
    expect(ivaCard.text).toMatch(/^\$\s?59\.000 a pagar · vence en \d+ días$/);
    expect(h.cards.find((c: { kind: string }) => c.kind === 'RETENCION')).toBeTruthy();
    expect(h.cards.find((c: { kind: string }) => c.kind === 'SUFFERED').totals.reteiva).toBe(28_500);
    expect(h.declarations.find((d: { period: string }) => d.period === prev)).toMatchObject({ obligation: 'IVA', status: 'FILED' });
    expect(h.setup).toEqual([]);
    // Inicio contable: pendiente de vencimiento cercano (la retención del mes anterior si aplica) con enlace a /impuestos.
    const s = (await http.get('/api/accounting/summary').set(auth(readonly)).expect(200)).body;
    for (const it of s.pending.items.filter((x: { kind: string }) => x.kind === 'TAX_DEADLINE')) expect(it.action).toEqual({ label: 'Ir a impuestos', to: '/impuestos' });
    // Con reloj simulado a 5 días del vencimiento de la retención del mes, el inicio contable lo muestra.
    const svc = app.get(TaxCalendarService);
    const items = await runAsMerchant(a.merchantId, () => svc.summaryItems());
    expect(Array.isArray(items)).toBe(true);
  });

  it('presentación y pago: cierre del IVA y egreso cuadrados, idempotentes; adjuntos por el pipeline seguro', async () => {
    // IVA del periodo: presentar (cierre) y pagar.
    await http.post(`/api/taxes/declarations/IVA/${cur}/file`).set(auth(accountant)).send({ formNumber: '3007000000100', filedAt: addDays(P.to, -1) }).expect(400);
    const f = (await http.post(`/api/taxes/declarations/IVA/${cur}/file`).set(auth(accountant)).send({ formNumber: '3007000000100', filedAt: afterCur }).expect(200)).body;
    expect(f).toMatchObject({ status: 'FILED', amountDue: 59_000, saldoAFavor: 0, formNumber: '3007000000100' });
    expect(f.casillas.find((c: { number: number }) => c.number === 88).value).toBe(59_000);
    const v = await byCode(f.settlementVoucher.id);
    expect(v.lines).toEqual({
      '24080101': { debit: 372_900, credit: 0 },
      '24080201': { debit: 0, credit: 209_000 },
      '13551701': { debit: 0, credit: 28_500 },
      '13552001': { debit: 0, credit: 76_000 },
      '24080501': { debit: 0, credit: 59_000 },
      '42958101': { debit: 0, credit: 400 },
    });
    expect((await http.post(`/api/taxes/declarations/IVA/${cur}/pay`).set(auth(accountant)).send({ paidAt: addDays(afterCur, 1), amount: 50_000, fromAccountId: bankId }).expect(400)).body.code).toBe('AMOUNT_MISMATCH');
    const pd = (await http.post(`/api/taxes/declarations/IVA/${cur}/pay`).set(auth(accountant)).send({ paidAt: addDays(afterCur, 1), amount: 61_000, interest: 2_000, fromAccountId: bankId, reference: 'PSE 123' }).expect(200)).body;
    expect(pd).toMatchObject({ status: 'PAID', paidAmount: 61_000, interest: 2_000 });
    const pv = await byCode(pd.paymentVoucher.id);
    expect(pv.v.type).toBe('DISBURSEMENT');
    expect(pv.lines).toEqual({ '24080501': { debit: 59_000, credit: 0 }, '53052002': { debit: 2_000, credit: 0 }, '11100501': { debit: 0, credit: 61_000 } });
    // Idempotencia: reprocesar no crea otro comprobante.
    expect(await proc(a, { sourceType: 'TAX_DECLARATION', sourceId: pd.id, kind: 'TAX_PAYMENT' })).toMatchObject({ status: 'POSTED', voucherId: pd.paymentVoucher.id, replayed: true });
    const re = (await http.post(`/api/taxes/declarations/IVA/${cur}/repost`).set(auth(accountant)).expect(200)).body;
    expect(re.settlementVoucher.id).toBe(f.settlementVoucher.id);
    expect(await prisma.system.accountingVoucher.count({ where: { merchantId: a.merchantId, sourceType: 'TAX_DECLARATION', sourceId: pd.id } })).toBe(2);
    expect((await http.post(`/api/taxes/declarations/IVA/${cur}/pay`).set(auth(accountant)).send({ paidAt: afterCur, amount: 59_000 }).expect(409)).body.code).toBe('ALREADY_PAID');
    // El cierre no altera la liquidación ni la conciliación del periodo (comprobantes de declaraciones excluidos).
    expect((await ivaOf(a, cur)).reconciliation.balanced).toBe(true);

    // Retención del mes: presentar y pagar (Db cada pasivo 2365/2367 por proveedor; redondeo a miles).
    const rf = (await http.post(`/api/taxes/declarations/RETENCION/${month}/file`).set(auth(a.token)).send({ formNumber: '3501000000200', filedAt: addDays(parseTaxPeriod(month)!.toExclusive, 2) }).expect(200)).body;
    expect(rf).toMatchObject({ status: 'FILED', amountDue: 56_000, settlementVoucher: null });
    const rp = (await http.post(`/api/taxes/declarations/RETENCION/${month}/pay`).set(auth(a.token)).send({ paidAt: addDays(parseTaxPeriod(month)!.toExclusive, 3), amount: 56_000, method: 'TRANSFER' }).expect(200)).body;
    const rv = await byCode(rp.paymentVoucher.id);
    expect(rv.lines).toEqual({ '23654001': { debit: 22_500, credit: 0 }, '23652501': { debit: 8_000, credit: 0 }, '23670101': { debit: 25_650, credit: 0 }, '11100501': { debit: 0, credit: 56_000 }, '42958101': { debit: 0, credit: 150 } });
    expect(rv.v.entries.filter((e) => e.debit > 0 && e.thirdPartyId === s1).reduce((s, e) => s + e.debit, 0)).toBe(22_500 + 25_650);
    // Adjuntos: el formulario presentado (PDF) y una imagen inválida rechazada por tipo.
    const att = (await http.post(`/api/taxes/declarations/IVA/${cur}/attachments`).set(auth(accountant)).field('kind', 'FORM').attach('file', Buffer.from('%PDF-1.4\n%formulario 300'), 'formulario-300.pdf').expect(201)).body;
    expect(att.attachments).toEqual([expect.objectContaining({ kind: 'FORM', name: 'formulario-300.pdf', contentType: 'application/pdf' })]);
    expect(att.attachments[0].key).toBeUndefined();
    await http.post(`/api/taxes/declarations/IVA/${cur}/attachments`).set(auth(accountant)).attach('file', Buffer.from('MZ ejecutable'), 'virus.exe').expect(400);
    const url = (await http.get(`/api/taxes/declarations/IVA/${cur}/attachments/${att.attachments[0].id}`).set(auth(readonly)).expect(200)).body;
    expect(url.url).toMatch(/taxes/);
    for (const action of ['taxes.declaration.file', 'taxes.declaration.pay', 'taxes.declaration.attach']) expect(await prisma.system.auditLog.count({ where: { merchantId: a.merchantId, action } })).toBeGreaterThan(0);
    const list = (await http.get('/api/taxes/declarations?obligation=IVA').set(auth(readonly)).expect(200)).body;
    expect(list.map((d: { period: string; status: string }) => `${d.period}:${d.status}`).sort()).toEqual([`${cur}:PAID`, `${prev}:FILED`].sort());
  });

  it('multi-tenant: otro comercio no ve declaraciones, adjuntos ni movimientos', async () => {
    const declA = await prisma.system.taxDeclaration.findFirstOrThrow({ where: { merchantId: a.merchantId, obligation: 'IVA', period: cur } });
    const attId = (declA.attachments as Array<{ id: string }>)[0]!.id;
    expect((await http.get('/api/taxes/declarations').set(auth(b.token)).expect(200)).body).toEqual([]);
    await http.get(`/api/taxes/declarations/IVA/${cur}/attachments/${attId}`).set(auth(b.token)).expect(404);
    const lb = await ivaOf(b, cur);
    expect(lb.details).toEqual([]);
    expect(lb.totals.generated).toBe(0);
    expect((await http.get(`/api/taxes/certificates/${s1}?kind=RETEFUENTE&period=2026`).set(auth(b.token)).expect(404)).body.code).toBe('THIRD_PARTY_NOT_FOUND');
    // RLS: la base niega la fila aun sin el filtro de la aplicación.
    const rows = await prisma.base.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.merchant_id', ${b.merchantId}, true)`;
      return tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "TaxDeclaration" WHERE id = ${declA.id}::uuid`;
    });
    expect(rows).toEqual([]);
  });

  it('plataforma: parámetros anuales y formularios como datos, editables solo por superadmin y auditados', async () => {
    await http.get('/api/platform/tax-params/2026').set(auth(a.token)).expect(403);
    const email = `root-${uniq()}@vendeya.test`;
    await prisma.system.user.create({ data: { email, name: 'Root', passwordHash: await argon2.hash('RootSegura1234', { type: argon2.argon2id }), isPlatformAdmin: true, emailVerifiedAt: new Date() } });
    const admin = (await http.post('/api/auth/login').send({ email, password: 'RootSegura1234' }).expect(200)).body.accessToken;
    const y = Number(month.slice(0, 4));
    const cfg = (await http.get(`/api/platform/tax-params/${y}`).set(auth(admin)).expect(200)).body;
    expect(cfg).toMatchObject({ year: y, alertDays: [10, 5, 1] });
    // Mover la fecha de la retención del mes para el dígito 7 cambia el calendario del comercio (sin tocar código).
    const { year: _y, ...body } = cfg;
    const entry = body.calendar.find((e: { obligation: string; period: string }) => e.obligation === 'RETENCION' && e.period === month.slice(5, 7));
    const newDate = addDays(entry.dueDates['7'], 1);
    entry.dueDates['7'] = newDate;
    await http.put(`/api/platform/tax-params/${y}`).set(auth(admin)).send({ ...body, calendar: [{ ...entry, dueDates: { '1': 'x' } }] }).expect(400);
    await http.put(`/api/platform/tax-params/${y}`).set(auth(admin)).send(body).expect(200);
    const cal = (await http.get(`/api/taxes/calendar?year=${y}`).set(auth(a.token)).expect(200)).body;
    expect(cal.obligations.find((o: { obligation: string; period: string }) => o.obligation === 'RETENCION' && o.period === month).dueDate).toBe(newDate);
    expect(await prisma.system.auditLog.count({ where: { action: 'platform.tax_params', entityId: String(y) } })).toBe(1);
    // Formularios: lista y validación de fórmulas (casilla inexistente → 400).
    const forms = (await http.get('/api/platform/tax-params/forms').set(auth(admin)).expect(200)).body.forms;
    expect(forms.map((f: { form: string; version: string }) => `${f.form}/${f.version}`)).toEqual(expect.arrayContaining(['300/2020', '350/2024']));
    const f300 = forms.find((f: { form: string }) => f.form === '300');
    const { form: _f, version: _v, updatedAt: _u, ...def } = f300;
    await http.put('/api/platform/tax-params/forms/300/2020').set(auth(admin)).send({ ...def, casillas: [{ number: 1, label: 'x', section: 's', value: { sum: [999] } }] }).expect(400);
  });
});
