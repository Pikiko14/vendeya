import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  computeIca,
  dueDateFor,
  fillForm,
  icaRateFor,
  MUNICIPAL_TAX_DEFAULTS,
  parseTaxPeriod,
  TAX_NATIONAL_DEFAULTS,
  TAX_YEAR_DEFAULTS,
  taxPeriodFor,
} from '@vendeya/shared';
import * as argon2 from 'argon2';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AccountingPostingService, type SourceRef } from '../src/accounting/accounting-posting.service';
import { runAsMerchant } from '../src/common/context';
import { RedisService } from '../src/common/redis.service';
import { MailService } from '../src/mail/mail.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { TaxCalendarService } from '../src/taxes/taxes-calendar.service';
import { auth, createTestApp, registerMerchant, setPlan, TestMerchant, uniq } from './helpers';

/**
 * Fase 22 — Impuestos parte B: ICA de Bogotá con avisos y tableros y sobretasa bomberil (ingresos atribuidos por sede y
 * establecimiento principal, ReteICA sufrida) conciliado con el libro y su cierre contable; ReteICA de Medellín con
 * tarifa fija de 1,8 ‰ (alineación de Compras); impuesto al consumo de restaurante con el umbral de 3.500 UVT y bolsas
 * plásticas (formulario 310); Régimen SIMPLE (anticipo por rango con INC e ICA consolidado; obligaciones que el SIMPLE
 * reemplaza); calendario y avisos de las nuevas obligaciones; pagos idempotentes; multi-tenant; plan y roles.
 */
describe('Fase 22 — Impuestos parte B', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let prisma: PrismaService;
  let posting: AccountingPostingService;
  let a: TestMerchant; // Bogotá, comercio de ropa (ICA bimestral con avisos)
  let b: TestMerchant; // Medellín (ReteICA de 1,8 ‰)
  let c: TestMerchant; // restaurante (impuesto al consumo y bolsas)
  let d: TestMerchant; // Régimen SIMPLE
  let free: TestMerchant;
  let locA: string;
  let locB: string;
  let locC: string;
  let locD: string;
  let readonly: string;
  let cashier: string;
  let admin: string;
  const today = new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
  const year = Number(today.slice(0, 4));
  const cur = taxPeriodFor('IVA', today, 'BIMESTRAL');
  const P = parseTaxPeriod(cur)!;
  const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const afterCur = addDays(P.toExclusive, 9);
  const bagRate = TAX_NATIONAL_DEFAULTS.find((n) => n.year === year)?.plasticBag.rate ?? 0;
  const bogSeed = MUNICIPAL_TAX_DEFAULTS.find((m) => m.cityCode === '11001' && m.year === year)!;
  const medSeed = MUNICIPAL_TAX_DEFAULTS.find((m) => m.cityCode === '05001' && m.year === year)!;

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
    expect(v.entries.reduce((s, e) => s + e.debit, 0)).toBe(v.entries.reduce((s, e) => s + e.credit, 0));
    expect(v.status).toBe('POSTED');
    return { v, lines };
  };
  const invite = async (m: TestMerchant, role: string, locationIds: string[]) => {
    const email = `${role.toLowerCase()}-${uniq()}@test.co`;
    await http.post('/api/users/invitations').set(auth(m.token)).send({ email, role, locationIds }).expect(201);
    const mail = app.get(MailService).outbox.find((x) => x.to === email)!;
    const token = /token=([\w-]+)/.exec(mail.text)![1];
    return (await http.post('/api/invitations/accept').send({ token, name: `Usuario ${role}`, password: 'ClaveSegura123' }).expect(201)).body.accessToken as string;
  };
  const setup = async (m: TestMerchant, nit: string, personType: 'NATURAL' | 'JURIDICA', regime = 'RESPONSABLE_IVA') => {
    await http.post('/api/accounting/setup').set(auth(m.token)).send({ businessType: 'RETAIL', framework: 'MICRO', startDate: `${year - 1}-01-01`, banks: [{ name: 'Bancolombia', kind: 'BANK' }] }).expect(200);
    await http.put('/api/fiscal/business').set(auth(m.token)).send({ personType, idType: 'NIT', nit, legalName: `Comercio ${nit}`, address: 'Calle 1 # 2-3', billingEmail: `conta-${nit}@test.co`, responsableIva: regime === 'RESPONSABLE_IVA' }).expect(200);
    return (await http.get('/api/locations').set(auth(m.token)).expect(200)).body[0].id as string;
  };
  const edoc = (m: TestMerchant, o: { subtotals?: Array<{ rate: number; base: number; tax: number }>; excluded?: number; withholdings?: Array<{ scheme: string; amount: number }> }) => {
    const subs = o.subtotals ?? [];
    const taxed = subs.reduce((s, x) => s + x.base, 0);
    const iva = subs.reduce((s, x) => s + x.tax, 0);
    const lineExt = taxed + (o.excluded ?? 0);
    return prisma.system.electronicDocument.create({
      data: {
        merchantId: m.merchantId,
        type: 'INVOICE',
        status: 'ACCEPTED',
        fullNumber: `FV${uniq()}`,
        issueDate: new Date(),
        customer: { personType: 'JURIDICA', idType: 'NIT', idNumber: '860034313', name: 'Cliente Grande SAS', email: 'compras@cliente.co' },
        seller: {},
        lines: [],
        taxSubtotals: subs.map((x) => ({ scheme: 'IVA', schemeCode: '01', rate: x.rate, base: x.base * 100, tax: x.tax * 100 })),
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
  /** Venta POS (sesión abierta por el dueño) y su asiento de venta. */
  const posSale = async (m: TestMerchant, loc: string, lines: Array<{ variantId: string; quantity: number; unitPrice: number }>, plasticBags?: number) => {
    const reg = (await http.post('/api/pos/registers').set(auth(m.token)).send({ name: `Caja ${uniq()}`, locationId: loc }).expect(201)).body.id;
    const S = randomUUID();
    await http.post('/api/pos/sessions/open').set(auth(m.token)).send({ clientId: S, registerId: reg, openingFloat: 0, openedAt: new Date().toISOString(), deviceId: `equipo-${uniq()}` }).expect(201);
    const total = lines.reduce((s, l) => s + l.quantity * l.unitPrice, 0);
    const sale = await http
      .post('/api/pos/sales')
      .set(auth(m.token))
      .send({ clientId: randomUUID(), sessionClientId: S, provisionalNumber: `C${uniq().slice(0, 8).toUpperCase()}`, createdAt: new Date().toISOString(), lines, payments: [{ method: 'CASH', amount: total }], document: 'NONE', ...(plasticBags !== undefined ? { plasticBags } : {}) })
      .expect(201);
    const pos = await prisma.system.posSale.findFirstOrThrow({ where: { id: sale.body.saleId } });
    const voucherId = await posted(m, { sourceType: 'ORDER', sourceId: pos.orderId, kind: 'SALE' });
    return { sale: sale.body, pos, voucherId };
  };
  const cas = (l: { form: { casillas: Array<{ number: number; value: number }> } }, n: number) => l.form.casillas.find((x) => x.number === n)!.value;

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
    prisma = app.get(PrismaService);
    posting = app.get(AccountingPostingService);
    a = await registerMerchant(app, 'Ropa Bogotá');
    b = await registerMerchant(app, 'Ferretería Medellín');
    c = await registerMerchant(app, 'Restaurante');
    d = await registerMerchant(app, 'Simple SAS');
    free = await registerMerchant(app, 'Gratis');
    for (const m of [a, b, c]) await setPlan(app, m.merchantId, 'PRO');
    await setPlan(app, d.merchantId, 'DISTRIBUTOR');
    await setPlan(app, free.merchantId, 'FREE');
    await prisma.system.user.updateMany({ where: { email: { in: [a.email, b.email, c.email, d.email] } }, data: { emailVerifiedAt: new Date() } });
    await app.get(RedisService).delPrefix('principal:');
    locA = await setup(a, '900555111', 'JURIDICA');
    locB = await setup(b, '900555222', 'JURIDICA');
    locC = await setup(c, '1020304050', 'NATURAL');
    locD = await setup(d, '900555444', 'JURIDICA');
    readonly = await invite(a, 'READONLY', [locA]);
    cashier = await invite(a, 'CASHIER', [locA]);
    const email = `root-${uniq()}@vendeya.test`;
    await prisma.system.user.create({ data: { email, name: 'Root', passwordHash: await argon2.hash('RootSegura1234', { type: argon2.argon2id }), isPlatformAdmin: true, emailVerifiedAt: new Date() } });
    admin = (await http.post('/api/auth/login').send({ email, password: 'RootSegura1234' }).expect(200)).body.accessToken;
  });
  afterAll(() => app.close());

  it('plan y roles: sin la función → 403; cajero sin acceso; solo lectura consulta pero no configura', async () => {
    expect((await http.get(`/api/taxes/ica/11001/${cur}`).set(auth(free.token)).expect(403)).body.code).toBe('PLAN_FEATURE_REQUIRED');
    await http.get('/api/taxes/establishments').set(auth(cashier)).expect(403);
    await http.get('/api/taxes/establishments').set(auth(readonly)).expect(200);
    await http.post('/api/taxes/establishments').set(auth(readonly)).send({ name: 'X', cityCode: '11001' }).expect(403);
    await http.put('/api/taxes/profile/b').set(auth(readonly)).send({ plasticBagsEnabled: true }).expect(403);
    await http.put('/api/platform/tax-local/municipal/11001/2026').set(auth(a.token)).send({}).expect(403);
    const meta = (await http.get('/api/taxes/meta').set(auth(readonly)).expect(200)).body;
    expect(Object.keys(meta.obligations)).toEqual(expect.arrayContaining(['ICA', 'RETEICA', 'INC', 'SIMPLE_ANTICIPO', 'SIMPLE_ANUAL']));
    expect(meta.municipalities.map((x: { code: string }) => x.code)).toEqual(['11001', '05001', '76001', '08001', '68001']);
  });

  it('ciudades precargadas: Bogotá con el Acuerdo 1084 como datos; Barranquilla sin investigar (vacía, sin verificar)', async () => {
    const list = (await http.get(`/api/taxes/cities?year=${year}`).set(auth(readonly)).expect(200)).body;
    expect(list.map((x: { cityCode: string }) => x.cityCode).sort()).toEqual(['05001', '08001', '11001', '68001', '76001']);
    const baq = list.find((x: { cityCode: string }) => x.cityCode === '08001');
    expect(baq).toMatchObject({ researched: false, verified: false, activities: 0, calendarEntries: 0, reteIca: null });
    const bog = (await http.get('/api/taxes/cities/11001?year=2026').set(auth(readonly)).expect(200)).body;
    const t1084 = bog.ica.activities.find((x: { code: string; from?: string }) => x.code === '4771' && x.from === '2026-11');
    expect(t1084).toMatchObject({ perMil: 11, appliesTo: 'BIMESTRAL', verified: true });
    expect(bog.ica.activities.find((x: { code: string; to?: string }) => x.code === '4771' && x.to === '2026-10')).toMatchObject({ perMil: 11.04 });
    expect(bog.calendar.find((x: { obligation: string; period: string }) => x.obligation === 'ICA' && x.period === 'B6').dueDates['*']).toBe('2027-02-12');
    const med = (await http.get('/api/taxes/cities/05001?year=2026').set(auth(readonly)).expect(200)).body;
    expect(med.reteIca).toMatchObject({ mode: 'FLAT', flatPerMil: 1.8, minBaseUvt: 15 });
    await http.get('/api/taxes/cities/99999?year=2026').set(auth(readonly)).expect(404);
  });

  it('ICA de Bogotá: establecimiento con avisos y bomberil; ingresos por sede y sin sede; ReteICA sufrida; cuadra con el libro', async () => {
    // Establecimiento de la sede (principal): ropa (CIIU 4771), con avisos, bimestral confirmado por el contador.
    const est = (await http.post('/api/taxes/establishments').set(auth(a.token)).send({ locationId: locA, name: 'Tienda centro', cityCode: '11001', ciiu: '4771', hasAvisos: true, bomberil: true, icaPeriodicity: 'BIMESTRAL', icaRegime: 'COMUN' }).expect(201)).body;
    expect(est).toMatchObject({ isMain: true, cityCode: '11001' });
    await http.post('/api/taxes/establishments').set(auth(a.token)).send({ locationId: locA, name: 'Repetido', cityCode: '11001' }).expect(400);
    const list = (await http.get('/api/taxes/establishments').set(auth(readonly)).expect(200)).body;
    expect(list.establishments[0]).toMatchObject({ cityName: 'Bogotá D.C.', cityLoaded: true, effective: { periodicity: 'BIMESTRAL', files: true }, confirmed: true });
    expect(list.attribution).toMatch(/centro de costo/);
    // Ventas: factura electrónica directa (sin sede → establecimiento principal) con ReteICA, y venta POS con 2 bolsas.
    const e1 = await edoc(a, { subtotals: [{ rate: 19, base: 1_000_000, tax: 190_000 }], withholdings: [{ scheme: 'RETEICA', amount: 4_140 }] });
    await posted(a, { sourceType: 'EDOC', sourceId: e1.id, kind: 'SALE' });
    const shirt = (await http.post('/api/products').set(auth(a.token)).send({ name: 'Camisa', basePrice: 119_000, taxCode: 'IVA_19' }).expect(201)).body.variants[0].id;
    await http.post('/api/inventory/entries').set(auth(a.token)).send({ locationId: locA, items: [{ variantId: shirt, quantity: 5, unitCost: 50_000 }] }).expect(201);
    const s = await posSale(a, locA, [{ variantId: shirt, quantity: 1, unitPrice: 119_000 }], 2);
    // Bolsas: 2 × tarifa del año, separadas del ingreso (24950502) sin cambiar el total cobrado.
    expect(s.sale.plasticBags).toBe(2);
    const order = await prisma.system.order.findFirstOrThrow({ where: { id: s.pos.orderId } });
    expect(order).toMatchObject({ plasticBags: 2, plasticBagTax: 2 * bagRate, total: 119_000 });
    const sv = await byCode(s.voucherId);
    expect(sv.lines['24950502']).toEqual({ debit: 0, credit: 2 * bagRate });
    expect(sv.lines['41359501']).toEqual({ debit: 0, credit: 100_000 - 2 * bagRate });
    expect(sv.lines['24080101']).toEqual({ debit: 0, credit: 19_000 });

    const l = (await http.get(`/api/taxes/ica/11001/${cur}`).set(auth(readonly)).expect(200)).body;
    const base = 1_000_000 + 100_000 - 2 * bagRate;
    const rate = icaRateFor(bogSeed.ica, '4771', P.months[0]!, 'BIMESTRAL')!;
    const expected = computeIca({ lines: [{ base, perMil: rate.perMil, avisos: true }], avisosPct: 15, bomberilPct: P.index === 6 ? 1 : null, retenciones: 4_140, previousBalance: 0 });
    expect(l).toMatchObject({ jurisdiction: '11001', jurisdictionName: 'Bogotá D.C.', periodicity: 'BIMESTRAL', matchesProfile: true, required: true });
    expect(l.totals).toMatchObject({ base, ica: expected.ica, avisos: expected.avisos, bomberil: expected.bomberil, retenciones: 4_140 });
    expect(l.establishments[0]).toMatchObject({ ciiu: '4771', income: base, rate: { perMil: rate.perMil } });
    if (cur === '2026-B6') {
      // Acuerdo 1084: 11 ‰ desde noviembre-diciembre de 2026 (bimestrales); bomberil en el último bimestre.
      expect(l.totals).toMatchObject({ ica: 12_098, avisos: 1_815, bomberil: 121, totalCargo: 14_034, toPay: 9_894 });
      expect(l.dueDate).toBe('2027-02-12');
    }
    const casillas = fillForm(bogSeed.forms.ica, l.values);
    expect(l.form.casillas).toEqual(casillas);
    expect(l.result).toEqual({ toPay: casillas.find((x) => x.number === 40)!.value, saldoAFavor: casillas.find((x) => x.number === 41)!.value });
    expect(l.attribution.unassignedIncome).toBe(1_000_000);
    expect(l.messages.join(' ')).toMatch(/sin sede/);
    // Conciliación: lo atribuido a la ciudad = ingresos netos del libro (cuentas 41 sin 4175, sin declaraciones).
    const [row] = await prisma.system.$queryRaw<Array<{ t: bigint }>>`
      SELECT coalesce(sum(e.credit - e.debit), 0)::bigint AS t FROM "AccountingEntry" e JOIN "AccountingVoucher" v ON v.id = e."voucherId" JOIN "AccountingAccount" ac ON ac.id = e."accountId"
      WHERE e."merchantId" = ${a.merchantId}::uuid AND v.status = 'POSTED' AND ac.code LIKE '41%' AND ac.code NOT LIKE '4175%'`;
    expect(Number(row!.t)).toBe(base);
    const pdf = await http.get(`/api/taxes/ica/11001/${cur}?format=pdf`).set(auth(readonly)).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (x: Buffer) => chunks.push(x));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect((pdf.body as Buffer).toString('latin1')).toContain('Casilla 40');
    // Otra ciudad sin establecimientos → 404; municipio inválido → 400.
    await http.get(`/api/taxes/ica/05001/${cur}`).set(auth(a.token)).expect(404);
    await http.get(`/api/taxes/ica/BOG/${cur}`).set(auth(a.token)).expect(400);
  });

  it('calendario y avisos del ICA por ciudad (10, 5 y 1 días; idempotentes, con municipio)', async () => {
    const cal = (await http.get(`/api/taxes/calendar?year=${year}`).set(auth(readonly)).expect(200)).body;
    const icaO = cal.obligations.filter((o: { obligation: string }) => o.obligation === 'ICA');
    expect(icaO).toHaveLength(6);
    const o6 = icaO.find((o: { period: string }) => o.period === cur);
    expect(o6).toMatchObject({ jurisdiction: '11001', jurisdictionName: 'Bogotá D.C.', link: `/impuestos/ica/11001/${cur}` });
    const seedDue = bogSeed.calendar.find((x) => x.obligation === 'ICA' && x.period === P.code)?.dueDates['*'] ?? null;
    expect(o6.dueDate).toBe(seedDue);
    if (!seedDue) return;
    const svc = app.get(TaxCalendarService);
    const at = (n: number) => new Date(`${addDays(seedDue, -n)}T15:00:00Z`);
    const rows = () => prisma.system.taxDeadlineAlert.findMany({ where: { merchantId: a.merchantId, obligation: 'ICA', period: cur }, orderBy: { threshold: 'desc' } });
    const outbox = app.get(MailService).outbox;
    const before = outbox.length;
    await svc.runAlertsForMerchant(a.merchantId, at(10));
    await svc.runAlertsForMerchant(a.merchantId, at(10));
    await svc.runAlertsForMerchant(a.merchantId, at(5));
    await svc.runAlertsForMerchant(a.merchantId, at(1));
    const r = await rows();
    expect(r.map((x) => x.threshold)).toEqual([10, 5, 1]);
    expect(r[0]).toMatchObject({ jurisdiction: '11001' });
    expect(r[0]!.message).toMatch(/ICA de Bogotá D\.C\./);
    expect(outbox.slice(before).filter((m) => m.to === a.email && /ICA/.test(m.subject))).toHaveLength(3);
    const al = (await http.get('/api/taxes/alerts').set(auth(readonly)).expect(200)).body;
    expect(al.some((x: { obligation: string; jurisdiction: string }) => x.obligation === 'ICA' && x.jurisdiction === '11001')).toBe(true);
    // Inicio: tarjeta de ICA por ciudad.
    const h = (await http.get('/api/taxes/home').set(auth(readonly)).expect(200)).body;
    expect(h.cards.find((x: { kind: string }) => x.kind === 'ICA')).toMatchObject({ jurisdiction: '11001', title: 'ICA de Bogotá D.C.' });
  });

  it('presentación y pago del ICA: gasto contra ReteICA sufrida e ICA por pagar; egreso idempotente', async () => {
    const l = (await http.get(`/api/taxes/ica/11001/${cur}`).set(auth(a.token)).expect(200)).body;
    await http.post(`/api/taxes/declarations/ICA/${cur}/file`).set(auth(a.token)).send({ formNumber: '1100000000001', filedAt: afterCur }).expect(400); // sin municipio
    const f = (await http.post(`/api/taxes/declarations/ICA/${cur}/file?jurisdiction=11001`).set(auth(a.token)).send({ formNumber: '1100000000001', filedAt: afterCur }).expect(200)).body;
    expect(f).toMatchObject({ obligation: 'ICA', jurisdiction: '11001', jurisdictionName: 'Bogotá D.C.', status: 'FILED', amountDue: l.result.toPay });
    const v = await byCode(f.settlementVoucher.id);
    expect(v.lines['51150501']).toEqual({ debit: l.totals.ica, credit: 0 });
    expect(v.lines['51150502']).toEqual({ debit: l.totals.avisos, credit: 0 });
    if (l.totals.bomberil) expect(v.lines['51150503']).toEqual({ debit: l.totals.bomberil, credit: 0 });
    expect(v.lines['13551801']).toEqual({ debit: 0, credit: 4_140 });
    expect(v.lines['24120501']).toEqual({ debit: 0, credit: l.result.toPay });
    const bank = (await prisma.system.accountingAccount.findFirstOrThrow({ where: { merchantId: a.merchantId, code: '11100501' } })).id;
    const pd = (await http.post(`/api/taxes/declarations/ICA/${cur}/pay?jurisdiction=11001`).set(auth(a.token)).send({ paidAt: addDays(afterCur, 1), amount: l.result.toPay, fromAccountId: bank }).expect(200)).body;
    const pv = await byCode(pd.paymentVoucher.id);
    expect(pv.lines).toEqual({ '24120501': { debit: l.result.toPay, credit: 0 }, '11100501': { debit: 0, credit: l.result.toPay } });
    expect(await proc(a, { sourceType: 'TAX_DECLARATION', sourceId: pd.id, kind: 'TAX_PAYMENT' })).toMatchObject({ status: 'POSTED', voucherId: pd.paymentVoucher.id, replayed: true });
    await http.post(`/api/taxes/declarations/ICA/${cur}/repost?jurisdiction=11001`).set(auth(a.token)).expect(200);
    expect(await prisma.system.accountingVoucher.count({ where: { merchantId: a.merchantId, sourceType: 'TAX_DECLARATION', sourceId: pd.id } })).toBe(2);
    expect((await http.post(`/api/taxes/declarations/ICA/${cur}/pay?jurisdiction=11001`).set(auth(a.token)).send({ paidAt: afterCur, amount: l.result.toPay }).expect(409)).body.code).toBe('ALREADY_PAID');
    // La liquidación no cambia con los comprobantes de la declaración (excluidos).
    expect((await http.get(`/api/taxes/ica/11001/${cur}`).set(auth(a.token)).expect(200)).body.totals.ica).toBe(l.totals.ica);
    const list = (await http.get('/api/taxes/declarations?obligation=ICA').set(auth(readonly)).expect(200)).body;
    expect(list).toEqual([expect.objectContaining({ period: cur, jurisdiction: '11001', status: 'PAID', link: `/impuestos/ica/11001/${cur}` })]);
  });

  it('ReteICA de Medellín: tarifa fija de 1,8 ‰ (no la de la actividad), alineación de Compras, liquidación y pago', async () => {
    await http.post('/api/taxes/establishments').set(auth(b.token)).send({ locationId: locB, name: 'Ferretería Laureles', cityCode: '05001', ciiu: '4752' }).expect(201);
    await http.put('/api/purchases/settings').set(auth(b.token)).send({ reteIcaPerMil: 9.66 }).expect(200);
    const s1 = (await http.post('/api/accounting/third-parties').set(auth(b.token)).send({ docType: 'NIT', docNumber: '900777888', personType: 'JURIDICA', name: 'Proveedor Antioquia SAS', roles: ['SUPPLIER'], regime: 'RESPONSABLE_IVA', responsibilities: [] }).expect(201)).body.id;
    const purchase = async (base: number, ratePct: number, n: string) => {
      const r = await http.post('/api/purchases/invoices').set(auth(b.token)).send({ thirdPartyId: s1, supplierInvoiceNumber: n, issueDate: today, locationId: locB, withholdings: [{ kind: 'RETEICA', base, rate: ratePct }], lines: [{ description: 'Mantenimiento', expenseCategory: 'MAINTENANCE', quantity: 1, unitCost: base, taxCode: 'IVA_19' }] }).expect(201);
      await posted(b, { sourceType: 'PURCHASE_INVOICE', sourceId: r.body.id, kind: 'PURCHASE' });
    };
    // Antes de alinear: una retención con la tarifa de la actividad (9,66 ‰) — la regla de Medellín es 1,8 ‰.
    await purchase(100_000, 0.966, 'M-1');
    let l = (await http.get(`/api/taxes/reteica/05001/${cur}`).set(auth(b.token)).expect(200)).body;
    expect(l.rule).toMatchObject({ ok: false, mode: 'FLAT', flatPerMil: 1.8, merchantPerMil: 9.66, suggestedPerMil: 1.8 });
    expect(l.messages.join(' ')).toMatch(/1,8 por mil/);
    expect(l.messages.join(' ')).toMatch(/tarifa distinta a 1.8 por mil/);
    // Alinear Compras con la regla de la ciudad (auditado) y retener 1,8 ‰ sobre $1.000.000.
    const al = (await http.post('/api/taxes/reteica/05001/align').set(auth(b.token)).expect(200)).body;
    expect(al).toMatchObject({ reteIcaPerMil: 1.8, reteIcaMinGoodsUvt: 15, reteIcaMinServicesUvt: 15 });
    expect(await prisma.system.auditLog.count({ where: { merchantId: b.merchantId, action: 'taxes.reteica_align' } })).toBe(1);
    await http.post('/api/taxes/reteica/11001/align').set(auth(b.token)).expect(400); // Bogotá: tarifa de la actividad
    await purchase(1_000_000, 0.18, 'M-2');
    l = (await http.get(`/api/taxes/reteica/05001/${cur}`).set(auth(b.token)).expect(200)).body;
    expect(l.rule).toMatchObject({ ok: true, merchantPerMil: 1.8 });
    expect(l.totals).toMatchObject({ base: 1_100_000, practiced: 1_800 + 966, annulled: 0, total: 2_766 });
    expect(l.reconciliation).toMatchObject({ ledger: 2_766, liquidation: 2_766, balanced: true });
    expect(cas(l, 13)).toBe(3_000);
    expect(l.result.toPay).toBe(3_000);
    const due = medSeed.calendar.find((x) => x.obligation === 'RETEICA' && x.period === P.code)?.dueDates['*'] ?? null;
    expect(l.dueDate).toBe(due);
    // Calendario: ReteICA bimestral de Medellín y el ICA anual sin fecha cargada → «carga el calendario».
    const cal = (await http.get(`/api/taxes/calendar?year=${year}`).set(auth(b.token)).expect(200)).body;
    expect(cal.obligations.filter((o: { obligation: string }) => o.obligation === 'RETEICA')).toHaveLength(6);
    const icaAnnual = cal.obligations.find((o: { obligation: string }) => o.obligation === 'ICA');
    expect(icaAnnual).toMatchObject({ period: String(year), jurisdiction: '05001', calendarMissing: true });
    expect(cal.missingCalendars).toEqual(expect.arrayContaining([expect.objectContaining({ obligation: 'ICA', jurisdiction: '05001', message: expect.stringMatching(/carga las fechas/) })]));
    // Presentar y pagar: Db 23680101 por proveedor, Cr banco, ajuste al peso (casillas en miles).
    await http.post(`/api/taxes/declarations/RETEICA/${cur}/file?jurisdiction=05001`).set(auth(b.token)).send({ formNumber: '0500000000001', filedAt: afterCur }).expect(200);
    const pd = (await http.post(`/api/taxes/declarations/RETEICA/${cur}/pay?jurisdiction=05001`).set(auth(b.token)).send({ paidAt: addDays(afterCur, 1), amount: 3_000, method: 'TRANSFER' }).expect(200)).body;
    const pv = await byCode(pd.paymentVoucher.id);
    expect(pv.lines).toEqual({ '23680101': { debit: 2_766, credit: 0 }, '11100501': { debit: 0, credit: 3_000 }, '53958101': { debit: 234, credit: 0 } });
    expect(pv.v.entries.filter((e) => e.debit > 0 && e.thirdPartyId === s1).reduce((s, e) => s + e.debit, 0)).toBe(2_766);
  });

  it('impuesto al consumo: umbral de 3.500 UVT (persona natural), restaurante al 8 %, bolsas plásticas y formulario 310', async () => {
    const lunch = (await http.post('/api/products').set(auth(c.token)).send({ name: 'Almuerzo ejecutivo', basePrice: 10_800, taxCode: 'INC_8' }).expect(201)).body.variants[0].id;
    await http.post('/api/inventory/entries').set(auth(c.token)).send({ locationId: locC, items: [{ variantId: lunch, quantity: 50, unitCost: 4_000 }] }).expect(201);
    await http.post('/api/taxes/establishments').set(auth(c.token)).send({ locationId: locC, name: 'Restaurante', cityCode: '11001', ciiu: '5611' }).expect(201);
    const uvtPrev = (await prisma.system.fiscalYearParams.findUniqueOrThrow({ where: { year: year - 1 } })).uvt;
    const threshold = Math.round(3_500 * uvtPrev);
    // Ingresos del año anterior por debajo del umbral y un solo local → no responsable.
    let pb = (await http.put('/api/taxes/profile/b').set(auth(c.token)).send({ prevYearIncome: { year: year - 1, amount: threshold - 1 }, plasticBagsEnabled: true }).expect(200)).body;
    expect(pb).toMatchObject({ taxRegime: 'ORDINARIO', incResponsible: false, incResponsibleConfirmed: false, sellsIncProducts: true, plasticBagsEnabled: true, incSuggestion: { responsible: false, thresholdPesos: threshold } });
    // Llega al umbral → responsable.
    pb = (await http.put('/api/taxes/profile/b').set(auth(c.token)).send({ prevYearIncome: { year: year - 1, amount: threshold } }).expect(200)).body;
    expect(pb).toMatchObject({ incResponsible: true, incSuggestion: { responsible: true } });
    expect(pb.bagRate).toMatchObject({ year, rate: bagRate });
    // Dos almuerzos (base $20.000 + INC $1.600) con 20 bolsas.
    const s = await posSale(c, locC, [{ variantId: lunch, quantity: 2, unitPrice: 10_800 }], 20);
    const sv = await byCode(s.voucherId);
    expect(sv.lines['24950501']).toEqual({ debit: 0, credit: 1_600 });
    expect(sv.lines['24950502']).toEqual({ debit: 0, credit: 20 * bagRate });
    const l = (await http.get(`/api/taxes/inc/${cur}`).set(auth(c.token)).expect(200)).body;
    expect(l).toMatchObject({ responsible: true, plasticBagsEnabled: true, required: true });
    expect(l.totals).toMatchObject({ base: 20_000, inc: 1_600, bags: 20, bagRate, bagsTax: 20 * bagRate, bagsComputed: 20 * bagRate, total: 1_600 + 20 * bagRate });
    expect(cas(l, 27)).toBe(20_000);
    expect(cas(l, 34)).toBe(2_000);
    expect(cas(l, 40)).toBe(20); // cantidad de bolsas: sin redondeo a miles
    expect(cas(l, 45)).toBe(Math.round((20 * bagRate) / 1000) * 1000);
    expect(cas(l, 52)).toBe(cas(l, 34) + cas(l, 45));
    expect(l.details[0]).toMatchObject({ sourceType: 'ORDER', inc: 1_600, base: 20_000, bags: 20, documentInc: 1_600, difference: 0 });
    // Vence con el IVA bimestral (calendario DIAN) según el último dígito del NIT.
    const seed = TAX_YEAR_DEFAULTS.find((y) => y.year === year);
    if (seed) expect(l.dueDate).toBe(dueDateFor(seed, 'IVA_BIMESTRAL', cur, '1020304050')!.dueDate);
    const cal = (await http.get(`/api/taxes/calendar?year=${year}`).set(auth(c.token)).expect(200)).body;
    expect(cal.obligations.filter((o: { obligation: string }) => o.obligation === 'INC')).toHaveLength(6);
    // Presentar y pagar: Db 24950501 y 24950502, Cr banco, ajuste al peso.
    await http.post(`/api/taxes/declarations/INC/${cur}/file`).set(auth(c.token)).send({ formNumber: '3100000000001', filedAt: afterCur }).expect(200);
    const due = cas(l, 52);
    const pd = (await http.post(`/api/taxes/declarations/INC/${cur}/pay`).set(auth(c.token)).send({ paidAt: addDays(afterCur, 1), amount: due, method: 'TRANSFER' }).expect(200)).body;
    const pv = await byCode(pd.paymentVoucher.id);
    expect(pv.lines['24950501']).toEqual({ debit: 1_600, credit: 0 });
    expect(pv.lines['24950502']).toEqual({ debit: 20 * bagRate, credit: 0 });
    expect(pv.lines['11100501']).toEqual({ debit: 0, credit: due });
    expect(await proc(c, { sourceType: 'TAX_DECLARATION', sourceId: pd.id, kind: 'TAX_PAYMENT' })).toMatchObject({ replayed: true, voucherId: pd.paymentVoucher.id });
    const pdf = await http.get(`/api/taxes/inc/${cur}?format=pdf`).set(auth(c.token)).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (x: Buffer) => chunks.push(x));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect((pdf.body as Buffer).toString('latin1')).toContain('Casilla 52');
    // Franquicia: no causa INC (aviso); auditoría del perfil.
    pb = (await http.put('/api/taxes/profile/b').set(auth(c.token)).send({ incFranchise: true }).expect(200)).body;
    expect(pb.notices.join(' ')).toMatch(/franquicia/);
    expect(await prisma.system.auditLog.count({ where: { merchantId: c.merchantId, action: 'taxes.profile_b' } })).toBe(3);
  });

  it('Régimen SIMPLE: anticipo por rango con INC e ICA consolidado; oculta lo que el SIMPLE reemplaza; exoneración ≤ 3.500 UVT', async () => {
    await http.put('/api/purchases/settings').set(auth(d.token)).send({ withholdingAgent: true }).expect(200);
    await http.post('/api/taxes/establishments').set(auth(d.token)).send({ locationId: locD, name: 'Restaurante SIMPLE', cityCode: '11001', ciiu: '5611' }).expect(201);
    await http.put('/api/taxes/profile/b').set(auth(d.token)).send({ taxRegime: 'SIMPLE' }).expect(200);
    let h = (await http.get('/api/taxes/home').set(auth(d.token)).expect(200)).body;
    expect(h.setupB.map((x: { kind: string }) => x.kind)).toContain('SIMPLE_GROUP');
    const pb = (await http.put('/api/taxes/profile/b').set(auth(d.token)).send({ simpleGroup: '3' }).expect(200)).body;
    expect(pb).toMatchObject({ taxRegime: 'SIMPLE', simpleGroup: '3', simple: { exemptFromAnticipos: false } });
    expect(pb.notices.join(' ')).toMatch(/no presentas el formulario 350/);
    // ICA consolidado del SIMPLE en Bogotá para el año: lo carga la plataforma (dato por ciudad y año, auditado).
    const cfg = (await http.get(`/api/platform/tax-local/municipal/11001/${year}`).set(auth(admin)).expect(200)).body;
    const { cityCode: _c, year: _y, updatedAt: _u, ...body } = cfg;
    await http.put(`/api/platform/tax-local/municipal/11001/${year}`).set(auth(admin)).send({ ...body, ica: { ...body.ica, simpleConsolidated: [{ group: '3', perMil: 12, verified: false, source: 'Dato de prueba' }] } }).expect(200);
    await http.put(`/api/platform/tax-local/municipal/11001/${year}`).set(auth(admin)).send({ ...body, calendar: [{ obligation: 'ICA', period: 'B1', digits: 1, dueDates: { '*': '2026-01-01' }, verified: true }] }).expect(400);
    expect(await prisma.system.auditLog.count({ where: { action: 'platform.tax_municipal', entityId: `11001/${year}` } })).toBe(1);
    // Ventas: 10 almuerzos (base $100.000 + INC $8.000) y una factura excluida de $900.000.
    const lunch = (await http.post('/api/products').set(auth(d.token)).send({ name: 'Almuerzo', basePrice: 10_800, taxCode: 'INC_8' }).expect(201)).body.variants[0].id;
    await http.post('/api/inventory/entries').set(auth(d.token)).send({ locationId: locD, items: [{ variantId: lunch, quantity: 20, unitCost: 4_000 }] }).expect(201);
    await posSale(d, locD, [{ variantId: lunch, quantity: 10, unitPrice: 10_800 }]);
    const e1 = await edoc(d, { excluded: 900_000 });
    await posted(d, { sourceType: 'EDOC', sourceId: e1.id, kind: 'SALE' });
    const l = (await http.get(`/api/taxes/simple/${cur}`).set(auth(d.token)).expect(200)).body;
    // 1.000.000 / UVT ≈ 19 UVT → rango 0–1.000 del grupo 3 → 3,1 %; ICA consolidado 12 ‰; + 8 % de INC.
    expect(l).toMatchObject({ obligation: 'SIMPLE_ANTICIPO', group: '3', exempt: false, required: true });
    expect(l.totals).toMatchObject({ income: 1_000_000, ratePct: 3.1, simple: 31_000, icaTotal: 12_000, national: 19_000, inc: 8_000, total: 39_000 });
    expect(l.ica).toEqual([expect.objectContaining({ cityCode: '11001', income: 1_000_000, perMil: 12, amount: 12_000 })]);
    expect([cas(l, 10), cas(l, 20), cas(l, 21), cas(l, 22), cas(l, 23), cas(l, 30)]).toEqual([1_000_000, 31_000, 12_000, 19_000, 8_000, 39_000]);
    const natSeed = TAX_NATIONAL_DEFAULTS.find((n) => n.year === year);
    const seedDue = natSeed ? dueDateFor(natSeed, 'SIMPLE_ANTICIPO', cur, '900555444')?.dueDate ?? null : null;
    expect(l.dueDate).toBe(seedDue);
    // Calendario del SIMPLE: anticipos y anual; sin retención en la fuente, sin ICA municipal ni INC en el 310; IVA anual.
    const cal = (await http.get(`/api/taxes/calendar?year=${year}`).set(auth(d.token)).expect(200)).body;
    const kinds = new Set(cal.obligations.map((o: { obligation: string }) => o.obligation));
    expect(kinds.has('RETENCION')).toBe(false);
    expect(kinds.has('ICA')).toBe(false);
    expect(kinds.has('INC')).toBe(false);
    expect(cal.obligations.filter((o: { obligation: string }) => o.obligation === 'SIMPLE_ANTICIPO')).toHaveLength(6);
    expect(cal.obligations.find((o: { obligation: string }) => o.obligation === 'SIMPLE_ANUAL')).toMatchObject({ period: String(year), link: `/impuestos/simple/${year}` });
    expect(cal.obligations.filter((o: { obligation: string }) => o.obligation === 'IVA').map((o: { period: string }) => o.period)).toEqual([String(year)]);
    h = (await http.get('/api/taxes/home').set(auth(d.token)).expect(200)).body;
    expect(h.regime).toBe('SIMPLE');
    expect(h.cards.find((x: { kind: string }) => x.kind === 'SIMPLE')).toMatchObject({ amount: 39_000 });
    expect(h.cards.some((x: { kind: string }) => x.kind === 'RETENCION')).toBe(false);
    // Anticipo presentado y pagado: Db anticipos del SIMPLE, Cr banco (idempotente).
    await http.post(`/api/taxes/declarations/SIMPLE_ANTICIPO/${cur}/file`).set(auth(d.token)).send({ formNumber: '2593000000001', filedAt: afterCur }).expect(200);
    const pd = (await http.post(`/api/taxes/declarations/SIMPLE_ANTICIPO/${cur}/pay`).set(auth(d.token)).send({ paidAt: addDays(afterCur, 1), amount: 39_000, method: 'TRANSFER' }).expect(200)).body;
    const pv = await byCode(pd.paymentVoucher.id);
    expect(pv.lines).toEqual({ '13559501': { debit: 39_000, credit: 0 }, '11100501': { debit: 0, credit: 39_000 } });
    expect(await proc(d, { sourceType: 'TAX_DECLARATION', sourceId: pd.id, kind: 'TAX_PAYMENT' })).toMatchObject({ replayed: true });
    // Declaración anual (resumen): tarifa anual + INC − anticipos presentados.
    const an = (await http.get(`/api/taxes/simple/${year}`).set(auth(d.token)).expect(200)).body;
    expect(an).toMatchObject({ obligation: 'SIMPLE_ANUAL', totals: { income: 1_000_000, ratePct: 3.1, simple: 31_000, inc: 8_000, total: 39_000, anticipos: 39_000, toPay: 0, saldoAFavor: 0 } });
    // Persona natural con ingresos del año anterior ≤ 3.500 UVT: sin anticipos (art. 910 par. 3).
    await http.put('/api/taxes/profile').set(auth(d.token)).send({ personType: 'NATURAL' }).expect(200);
    const ex = (await http.put('/api/taxes/profile/b').set(auth(d.token)).send({ prevYearIncome: { year: year - 1, amount: 50_000_000 } }).expect(200)).body;
    expect(ex.simple.exemptFromAnticipos).toBe(true);
    const cal2 = (await http.get(`/api/taxes/calendar?year=${year}`).set(auth(d.token)).expect(200)).body;
    expect(cal2.obligations.some((o: { obligation: string }) => o.obligation === 'SIMPLE_ANTICIPO')).toBe(false);
    expect((await http.get(`/api/taxes/simple/${cur}`).set(auth(d.token)).expect(200)).body).toMatchObject({ exempt: true, required: false });
    await http.put('/api/taxes/profile').set(auth(d.token)).send({ personType: 'JURIDICA' }).expect(200);
  });

  it('multi-tenant: otro comercio no ve establecimientos, declaraciones municipales ni movimientos', async () => {
    const estA = { id: (await prisma.system.locationFiscalProfile.findFirstOrThrow({ where: { merchantId: a.merchantId } })).locationId };
    const est = (await http.get('/api/taxes/establishments').set(auth(b.token)).expect(200)).body.establishments;
    expect(est.map((x: { id: string }) => x.id)).not.toContain(estA.id);
    await http.put(`/api/taxes/establishments/${estA.id}`).set(auth(b.token)).send({ hasAvisos: false }).expect(404);
    expect((await http.get('/api/taxes/declarations?obligation=ICA').set(auth(b.token)).expect(200)).body).toEqual([]);
    expect((await http.get(`/api/taxes/declarations/ICA/${cur}?jurisdiction=11001`).set(auth(b.token)).expect(200)).body).toMatchObject({ id: null, status: 'PENDING' });
    const rows = await prisma.base.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.merchant_id', ${b.merchantId}, true)`;
      return tx.$queryRaw<Array<{ id: string }>>`SELECT "locationId" AS id FROM "LocationFiscalProfile" WHERE "locationId" = ${estA.id}::uuid`;
    });
    expect(rows).toEqual([]);
  });

  it('plataforma: parámetros nacionales (bolsas, INC, SIMPLE) editables solo por superadmin y auditados', async () => {
    await http.get(`/api/platform/tax-local/national/${year}`).set(auth(a.token)).expect(403);
    const n = (await http.get(`/api/platform/tax-local/national/${year}`).set(auth(admin)).expect(200)).body;
    expect(n.plasticBag).toMatchObject({ rate: bagRate });
    const { year: _y, updatedAt: _u, ...body } = n;
    await http.put(`/api/platform/tax-local/national/${year}`).set(auth(admin)).send({ ...body, plasticBag: { ...body.plasticBag, rate: -1 } }).expect(400);
    await http.put(`/api/platform/tax-local/national/${year}`).set(auth(admin)).send({ ...body, plasticBag: { ...body.plasticBag, rate: bagRate + 1 } }).expect(200);
    expect((await http.get('/api/taxes/profile/b').set(auth(c.token)).expect(200)).body.bagRate.rate).toBe(bagRate + 1);
    await http.put(`/api/platform/tax-local/national/${year}`).set(auth(admin)).send(body).expect(200);
    expect(await prisma.system.auditLog.count({ where: { action: 'platform.tax_national', entityId: String(year) } })).toBe(2);
    const forms = (await http.get('/api/platform/tax-params/forms').set(auth(admin)).expect(200)).body.forms;
    expect(forms.map((f: { form: string }) => f.form)).toEqual(expect.arrayContaining(['310', '2593', '260']));
  });
});
