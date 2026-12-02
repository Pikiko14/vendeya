import type { NestExpressApplication } from '@nestjs/platform-express';
import { computeIca, icaRateFor, MUNICIPAL_TAX_DEFAULTS, nitCheckDigit, parseTaxPeriod, taxPeriodFor } from '@vendeya/shared';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AccountingPostingService, type SourceRef } from '../src/accounting/accounting-posting.service';
import { runAsMerchant } from '../src/common/context';
import { RedisService } from '../src/common/redis.service';
import { MailService } from '../src/mail/mail.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { auth, createTestApp, registerMerchant, setPlan, TestMerchant, uniq } from './helpers';

/**
 * Fase 23 — Datos fiscales unificados: una sola fuente que leen Facturación electrónica (emisor), Contabilidad (marco y
 * tipo de negocio), Impuestos (perfil, ICA por sede, INC, SIMPLE, bolsas), Compras (agentes de retención) y el POS
 * (bolsas); unificación de los datos que ya tenían los módulos (gana el más reciente, diferencias auditadas); datos que
 * faltan por sede con enlace; ICA por la sede y el municipio correctos; roles y multi-tenant.
 */
describe('Fase 23 — Datos fiscales unificados', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let prisma: PrismaService;
  let posting: AccountingPostingService;
  let s: TestMerchant; // lectura única desde cada módulo
  let m: TestMerchant; // unificación de datos anteriores
  let n: TestMerchant; // datos que faltan por sede
  let t: TestMerchant; // ICA con dos sedes en municipios distintos
  let locS: string;
  let readonly: string;
  let cashier: string;
  let accountant: string;
  const today = new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
  const year = Number(today.slice(0, 4));
  const cur = taxPeriodFor('IVA', today, 'BIMESTRAL');
  const P = parseTaxPeriod(cur)!;
  const bogSeed = MUNICIPAL_TAX_DEFAULTS.find((x) => x.cityCode === '11001' && x.year === year)!;
  const medSeed = MUNICIPAL_TAX_DEFAULTS.find((x) => x.cityCode === '05001' && x.year === year)!;

  const proc = (x: TestMerchant, src: SourceRef) => runAsMerchant(x.merchantId, () => posting.processSource(src));
  const invite = async (x: TestMerchant, role: string, locationIds: string[]) => {
    const email = `${role.toLowerCase()}-${uniq()}@test.co`;
    await http.post('/api/users/invitations').set(auth(x.token)).send({ email, role, locationIds }).expect(201);
    const mail = app.get(MailService).outbox.find((y) => y.to === email)!;
    const token = /token=([\w-]+)/.exec(mail.text)![1];
    return (await http.post('/api/invitations/accept').send({ token, name: `Usuario ${role}`, password: 'ClaveSegura123' }).expect(201)).body.accessToken as string;
  };
  const firstLocation = async (x: TestMerchant) => (await http.get('/api/locations').set(auth(x.token)).expect(200)).body[0].id as string;
  /** Venta POS de contado en una sede, contabilizada (centro de costo de la sede). */
  const posSale = async (x: TestMerchant, loc: string, variantId: string, unitPrice: number, quantity = 1) => {
    const reg = (await http.post('/api/pos/registers').set(auth(x.token)).send({ name: `Caja ${uniq()}`, locationId: loc }).expect(201)).body.id;
    const S = randomUUID();
    await http.post('/api/pos/sessions/open').set(auth(x.token)).send({ clientId: S, registerId: reg, openingFloat: 0, openedAt: new Date().toISOString(), deviceId: `equipo-${uniq()}` }).expect(201);
    const sale = await http
      .post('/api/pos/sales')
      .set(auth(x.token))
      .send({ clientId: randomUUID(), sessionClientId: S, provisionalNumber: `C${uniq().slice(0, 8).toUpperCase()}`, createdAt: new Date().toISOString(), lines: [{ variantId, quantity, unitPrice }], payments: [{ method: 'CASH', amount: unitPrice * quantity }], document: 'NONE' })
      .expect(201);
    const pos = await prisma.system.posSale.findFirstOrThrow({ where: { id: sale.body.saleId } });
    expect(await proc(x, { sourceType: 'ORDER', sourceId: pos.orderId, kind: 'SALE' })).toMatchObject({ status: 'POSTED' });
  };

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
    prisma = app.get(PrismaService);
    posting = app.get(AccountingPostingService);
    s = await registerMerchant(app, 'Fiscal Único');
    m = await registerMerchant(app, 'Fiscal Legado');
    n = await registerMerchant(app, 'Fiscal Sedes');
    t = await registerMerchant(app, 'Fiscal Dos Ciudades');
    for (const x of [s, m, n, t]) await setPlan(app, x.merchantId, 'PRO');
    await prisma.system.user.updateMany({ where: { email: { in: [s.email, m.email, n.email, t.email] } }, data: { emailVerifiedAt: new Date() } });
    await app.get(RedisService).delPrefix('principal:');
    locS = await firstLocation(s);
    readonly = await invite(s, 'READONLY', [locS]);
    cashier = await invite(s, 'CASHIER', [locS]);
    accountant = await invite(s, 'ACCOUNTANT', [locS]);
  });
  afterAll(() => app.close());

  it('lectura única: se llenan una vez y Facturación, Contabilidad, Impuestos, Compras y POS leen lo mismo', async () => {
    const nit = '900777111';
    const put = (
      await http
        .put('/api/fiscal/business')
        .set(auth(s.token))
        .send({
          personType: 'JURIDICA',
          idType: 'NIT',
          nit,
          legalName: 'Fiscal Único SAS',
          tradeName: 'Fiscal Único',
          taxRegime: 'ORDINARIO',
          responsibilities: ['O-13', 'O-23'],
          responsableIva: true,
          billingEmail: 'facturas@fiscal-unico.co',
          address: 'Calle 80 # 10-20',
          cityCode: '11001',
          phone: '6015551234',
          accountingFramework: 'NIIF_PYMES',
          businessType: 'RESTAURANT',
          withholdingAgent: true,
          reteIvaAgent: true,
          incResponsible: true,
          plasticBagsEnabled: true,
        })
        .expect(200)
    ).body;
    expect(put).toMatchObject({ nit, dv: nitCheckDigit(nit), cityName: 'Bogotá D.C.', granContribuyente: true, einvoicingRegime: 'RESPONSABLE_IVA', sources: { nit: 'USER' } });
    // DV incorrecto → 400; NIT con letras → 400.
    await http.put('/api/fiscal/business').set(auth(s.token)).send({ idType: 'NIT', nit, dv: (nitCheckDigit(nit) + 1) % 10 }).expect(400);
    await http.put('/api/fiscal/business').set(auth(s.token)).send({ idType: 'NIT', nit: '90077A' }).expect(400);

    // Facturación electrónica: emisor.
    const ei = (await http.get('/api/einvoicing/settings').set(auth(s.token)).expect(200)).body;
    expect(ei.party).toMatchObject({ personType: 'JURIDICA', idType: 'NIT', idNumber: nit, dv: nitCheckDigit(nit), name: 'Fiscal Único SAS', tradeName: 'Fiscal Único', email: 'facturas@fiscal-unico.co', cityCode: '11001', address: 'Calle 80 # 10-20' });
    expect(ei.regime).toBe('RESPONSABLE_IVA');
    expect(ei.responsibilities).toEqual(expect.arrayContaining(['O-13', 'O-23']));
    expect(ei.readinessIssues.join(' ')).not.toMatch(/datos fiscales del comercio|municipio|dirección fiscal/);
    // Contabilidad: marco y tipo de negocio.
    expect((await http.get('/api/accounting/settings').set(auth(s.token)).expect(200)).body).toMatchObject({ framework: 'NIIF_PYMES', businessType: 'RESTAURANT' });
    // Impuestos: perfil, parte B (INC y bolsas).
    const tp = (await http.get('/api/taxes/profile').set(auth(s.token)).expect(200)).body;
    expect(tp).toMatchObject({ nit, personType: 'JURIDICA', name: 'Fiscal Único SAS', granContribuyente: true, responsableIva: true, withholdingAgent: true, reteIvaAgent: true, city: 'Bogotá D.C.', complete: true });
    const pb = (await http.get('/api/taxes/profile/b').set(auth(s.token)).expect(200)).body;
    expect(pb).toMatchObject({ taxRegime: 'ORDINARIO', incResponsible: true, incResponsibleConfirmed: true, plasticBagsEnabled: true });
    // Compras: agentes de retención y responsable de IVA.
    const ps = (await http.get('/api/purchases/settings').set(auth(s.token)).expect(200)).body;
    expect(ps).toMatchObject({ withholdingAgent: true, reteIvaAgent: true, effectiveReteIvaAgentType: 'GRAN_CONTRIBUYENTE', ivaDeductible: true });
    // POS: contador de bolsas.
    expect((await http.get(`/api/pos/catalog?locationId=${locS}`).set(auth(s.token)).expect(200)).body.settings).toMatchObject({ plasticBagsEnabled: true });

    // Un formulario anterior (Compras) escribe en el mismo dato: todos los módulos lo ven.
    await http.put('/api/purchases/settings').set(auth(s.token)).send({ ivaDeductible: false }).expect(200);
    expect((await http.get('/api/fiscal/business').set(auth(s.token)).expect(200)).body).toMatchObject({ responsableIva: false, sources: { responsableIva: 'PURCHASES' } });
    expect((await http.get('/api/einvoicing/settings').set(auth(s.token)).expect(200)).body.regime).toBe('NO_RESPONSABLE_IVA');
    expect((await http.get('/api/taxes/profile').set(auth(s.token)).expect(200)).body.responsableIva).toBe(false);
    // Régimen SIMPLE: O-47 en el RUT, Impuestos lo usa; el grupo vacío es un pendiente bloqueante.
    let b = (await http.put('/api/fiscal/business').set(auth(s.token)).send({ taxRegime: 'SIMPLE', responsableIva: true }).expect(200)).body;
    expect(b.responsibilities).toEqual(expect.arrayContaining(['O-47']));
    expect(b.missing).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'simpleGroup', severity: 'BLOCKING', action: { label: 'Completar', to: '/configuracion/fiscal?campo=simpleGroup' } })]));
    b = (await http.put('/api/taxes/profile/b').set(auth(s.token)).send({ simpleGroup: '2' }).expect(200)).body;
    expect(b).toMatchObject({ taxRegime: 'SIMPLE', simpleGroup: '2' });
    expect((await http.get('/api/fiscal/business').set(auth(s.token)).expect(200)).body).toMatchObject({ taxRegime: 'SIMPLE', simpleGroup: '2', sources: { simpleGroup: 'TAXES' } });
    b = (await http.put('/api/fiscal/business').set(auth(s.token)).send({ taxRegime: 'ORDINARIO' }).expect(200)).body;
    expect(b).toMatchObject({ simpleGroup: null });
    expect(b.responsibilities).not.toContain('O-47');
    // Contabilidad (formulario anterior) → datos unificados.
    await http.patch('/api/accounting/settings').set(auth(s.token)).send({ framework: 'MICRO' }).expect(200);
    expect((await http.get('/api/fiscal/summary').set(auth(s.token)).expect(200)).body.business).toMatchObject({ accountingFramework: 'MICRO', businessType: 'RESTAURANT' });
    // Los datos anteriores no se tocan (quedan sin uso).
    expect(await prisma.system.taxProfile.findUnique({ where: { merchantId: s.merchantId } })).toBeNull();
    expect((await prisma.system.purchaseSettings.findUnique({ where: { merchantId: s.merchantId } }))?.ivaDeductible ?? true).toBe(true);
    // Auditoría por campo.
    const audits = await prisma.system.auditLog.findMany({ where: { merchantId: s.merchantId, action: 'fiscal.business_update' } });
    expect(audits.some((a) => (a.after as { responsableIva?: boolean; source?: string }).responsableIva === false && (a.after as { source?: string }).source === 'PURCHASES')).toBe(true);
    // Asistente: se marca una sola vez.
    const w = (await http.post('/api/fiscal/wizard/complete').set(auth(s.token)).expect(200)).body;
    expect(w.wizard.completedAt).toBeTruthy();
    expect(w.wizard.offer).toBe(false);
  });

  it('unificación: combina Facturación, Impuestos, Contabilidad, Compras y establecimientos; gana lo más reciente y audita cada diferencia', async () => {
    const loc1 = await firstLocation(m);
    const loc2 = (await http.post('/api/locations').set(auth(m.token)).send({ name: 'Sede Laureles', city: 'Medellín' }).expect(201)).body.id as string;
    const at = (d: string) => new Date(`${d}T12:00:00Z`);
    await prisma.system.fiscalProfile.create({
      data: {
        merchantId: m.merchantId,
        party: { personType: 'JURIDICA', idType: 'NIT', idNumber: '900888111', name: 'Legado SAS', email: 'fe@legado.co', address: 'Carrera 7 # 1-2', cityCode: '11001', regime: 'RESPONSABLE_IVA', responsibilities: ['O-13'] },
        regime: 'RESPONSABLE_IVA',
        responsibilities: ['O-13'],
        cityCode: '11001',
        billingEmail: 'fe@legado.co',
        retentionYears: 12,
        updatedAt: at('2026-01-10'),
      },
    });
    await prisma.system.accountingSettings.create({ data: { merchantId: m.merchantId, configured: true, framework: 'NIIF_PYMES', businessType: 'WHOLESALE', updatedAt: at('2026-02-10') } });
    await prisma.system.taxProfile.create({
      data: {
        merchantId: m.merchantId,
        personType: 'JURIDICA',
        nit: '900888222',
        granContribuyente: false,
        responsableIva: true,
        taxRegime: 'ORDINARIO',
        plasticBagsEnabled: true,
        ivaPeriodicity: 'BIMESTRAL',
        periodicityYear: 2026,
        periodicityConfirmedAt: at('2026-03-01'),
        notifyEmails: ['contador@legado.co'],
        updatedAt: at('2026-03-10'),
      },
    });
    await prisma.system.purchaseSettings.create({ data: { merchantId: m.merchantId, withholdingAgent: true, ivaDeductible: false, reteIcaPerMil: 4.14, updatedAt: at('2026-04-10') } });
    await prisma.system.taxEstablishment.create({ data: { merchantId: m.merchantId, locationId: loc1, name: 'Centro', cityCode: '11001', ciiu: '4771', hasAvisos: true, isMain: true, icaPeriodicity: 'BIMESTRAL', confirmedAt: at('2026-03-01') } });
    await prisma.system.taxEstablishment.create({ data: { merchantId: m.merchantId, locationId: null, name: 'Laureles', cityCode: '05001', ciiu: '4752' } });

    const b = (await http.get('/api/fiscal/business').set(auth(m.token)).expect(200)).body;
    expect(b).toMatchObject({
      nit: '900888222', // Impuestos (marzo) más reciente que Facturación (enero)
      dv: nitCheckDigit('900888222'),
      legalName: 'Legado SAS',
      billingEmail: 'fe@legado.co',
      cityCode: '11001',
      granContribuyente: false, // Impuestos (marzo) gana sobre O-13 de Facturación (enero)
      responsableIva: false, // Compras (abril) desmarcó el IVA descontable
      accountingFramework: 'NIIF_PYMES',
      businessType: 'WHOLESALE',
      withholdingAgent: true,
      plasticBagsEnabled: true,
      ivaPeriodicity: 'BIMESTRAL',
      sources: { nit: 'TAXES', legalName: 'EINVOICING', responsableIva: 'PURCHASES', accountingFramework: 'ACCOUNTING', ivaPeriodicity: 'TAXES' },
    });
    expect(b.responsibilities).not.toContain('O-13');
    expect(b.pendingConflicts).toBeGreaterThanOrEqual(3);
    const conflicts = (await http.get('/api/fiscal/conflicts').set(auth(m.token)).expect(200)).body as Array<{ id: string; field: string; chosen: unknown; chosenSource: string; values: Array<{ source: string; value: unknown }>; pending: boolean }>;
    const nitC = conflicts.find((c) => c.field === 'nit')!;
    expect(nitC).toMatchObject({ chosen: '900888222', chosenSource: 'TAXES', pending: true });
    expect(nitC.values.map((v) => [v.source, v.value])).toEqual([
      ['TAXES', '900888222'],
      ['EINVOICING', '900888111'],
    ]);
    expect(conflicts.find((c) => c.field === 'responsableIva')).toMatchObject({ chosen: false, chosenSource: 'PURCHASES' });
    expect(conflicts.find((c) => c.field === 'granContribuyente')).toMatchObject({ chosen: false, chosenSource: 'TAXES' });
    const audits = await prisma.system.auditLog.findMany({ where: { merchantId: m.merchantId, action: 'fiscal.merge_conflict' } });
    expect(audits).toHaveLength(conflicts.length);
    expect(audits.find((a) => (a.before as { field: string }).field === 'nit')!.after).toMatchObject({ chosen: '900888222', source: 'TAXES' });
    // Sedes: el establecimiento con sede pasa a su sede; el que no tenía sede, a la sede de su ciudad.
    const locs = (await http.get('/api/fiscal/locations').set(auth(m.token)).expect(200)).body as Array<{ locationId: string; fiscal: Record<string, unknown> }>;
    expect(locs.find((l) => l.locationId === loc1)!.fiscal).toMatchObject({ cityCode: '11001', ciiu: '4771', hasAvisos: true, isMain: true, icaPeriodicity: 'BIMESTRAL' });
    expect(locs.find((l) => l.locationId === loc2)!.fiscal).toMatchObject({ cityCode: '05001', ciiu: '4752', isMain: false });
    const est = (await http.get('/api/taxes/establishments').set(auth(m.token)).expect(200)).body.establishments;
    expect(est.map((e: { id: string; cityCode: string }) => [e.id, e.cityCode]).sort()).toEqual([[loc1, '11001'], [loc2, '05001']].sort());
    // Idempotente: otra lectura no vuelve a unificar ni a auditar.
    await http.get('/api/fiscal/summary').set(auth(m.token)).expect(200);
    expect(await prisma.system.auditLog.count({ where: { merchantId: m.merchantId, action: { in: ['fiscal.merge_conflict', 'fiscal.merge'] } } })).toBe(audits.length + 1);
    // Lo operativo se queda en cada módulo: correos de Impuestos, ReteICA de Compras, conservación de Facturación.
    expect((await http.get('/api/taxes/profile').set(auth(m.token)).expect(200)).body.notifyEmails).toEqual(['contador@legado.co']);
    expect((await http.get('/api/purchases/settings').set(auth(m.token)).expect(200)).body).toMatchObject({ reteIcaPerMil: 4.14, ivaDeductible: false });
    expect((await http.get('/api/einvoicing/settings').set(auth(m.token)).expect(200)).body.retentionYears).toBe(12);
    // Las tablas anteriores quedan intactas.
    expect((await prisma.system.taxProfile.findUniqueOrThrow({ where: { merchantId: m.merchantId } })).nit).toBe('900888222');
    expect(await prisma.system.taxEstablishment.count({ where: { merchantId: m.merchantId } })).toBe(2);
    // Pendiente para el contador y revisión.
    const miss = (await http.get('/api/fiscal/missing').set(auth(m.token)).expect(200)).body.items;
    expect(miss).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'conflicts', action: { label: 'Revisar', to: '/configuracion/fiscal?seccion=revision' } })]));
    const reviewed = (await http.post('/api/fiscal/conflicts/review').set(auth(m.token)).send({}).expect(200)).body;
    expect(reviewed.every((c: { pending: boolean }) => !c.pending)).toBe(true);
    expect((await http.get('/api/fiscal/missing').set(auth(m.token)).expect(200)).body.items.some((i: { field: string }) => i.field === 'conflicts')).toBe(false);
    expect(await prisma.system.auditLog.count({ where: { merchantId: m.merchantId, action: 'fiscal.conflicts_reviewed' } })).toBe(1);
  });

  it('datos que faltan por sede: municipio y actividad CIIU con enlace para completar; tarifa sugerida y tarifa propia con fuente', async () => {
    const loc1 = await firstLocation(n);
    const loc2 = (await http.post('/api/locations').set(auth(n.token)).send({ name: 'Sede Norte', city: 'Medellín' }).expect(201)).body.id as string;
    await http.put(`/api/fiscal/locations/${loc1}`).set(auth(n.token)).send({ cityCode: '11001' }).expect(200);
    const name1 = (await http.get(`/api/fiscal/locations/${loc1}`).set(auth(n.token)).expect(200)).body.name as string;
    const items = (await http.get('/api/fiscal/missing?module=taxes').set(auth(n.token)).expect(200)).body.items;
    expect(items).toEqual(
      expect.arrayContaining([
        { scope: 'LOCATION', locationId: loc1, locationName: name1, field: 'ciiu', modules: ['taxes'], severity: 'BLOCKING', message: `Para calcular el ICA de la sede ${name1} falta su actividad CIIU.`, action: { label: 'Completar', to: `/configuracion/sedes/${loc1}?campo=ciiu` } },
        expect.objectContaining({ scope: 'LOCATION', locationId: loc2, locationName: 'Sede Norte', field: 'cityCode', severity: 'BLOCKING', action: { label: 'Completar', to: `/configuracion/sedes/${loc2}?campo=cityCode` } }),
        expect.objectContaining({ scope: 'BUSINESS', field: 'nit' }),
      ]),
    );
    // Cada módulo ve solo lo suyo.
    const pos = (await http.get('/api/fiscal/missing?module=pos').set(auth(n.token)).expect(200)).body.items;
    expect(pos.some((i: { scope: string }) => i.scope === 'LOCATION')).toBe(false);
    const ei = (await http.get('/api/fiscal/missing?module=einvoicing').set(auth(n.token)).expect(200)).body.items;
    expect(ei.map((i: { field: string }) => i.field)).toEqual(expect.arrayContaining(['nit', 'legalName', 'billingEmail', 'address', 'cityCode']));
    expect(ei.some((i: { scope: string }) => i.scope === 'LOCATION')).toBe(false);
    // Los módulos los incluyen en sus pendientes.
    expect((await http.get('/api/einvoicing/settings').set(auth(n.token)).expect(200)).body.fiscalMissing.map((i: { field: string }) => i.field)).toContain('billingEmail');
    expect((await http.get('/api/accounting/settings').set(auth(n.token)).expect(200)).body.fiscalMissing.map((i: { field: string }) => i.field)).toContain('accountingFramework');
    const home = (await http.get('/api/taxes/home').set(auth(n.token)).expect(200)).body;
    expect(home.fiscalMissing.some((i: { locationId?: string; field: string }) => i.locationId === loc1 && i.field === 'ciiu')).toBe(true);
    // Sugerencia del municipio de la sede según su ciudad.
    const v2 = (await http.get(`/api/fiscal/locations/${loc2}`).set(auth(n.token)).expect(200)).body;
    expect(v2).toMatchObject({ configured: false, suggestions: { cityCode: '05001' } });
    expect(v2.missing.map((i: { field: string }) => i.field)).toEqual(['cityCode']);
    // Completar la actividad: sale del pendiente y aparece la tarifa sugerida por ciudad + CIIU.
    const v1 = (await http.put(`/api/fiscal/locations/${loc1}`).set(auth(n.token)).send({ ciiu: '4771', secondaryCiius: ['4719'], hasAvisos: true }).expect(200)).body;
    expect(v1.fiscal).toMatchObject({ cityCode: '11001', cityName: 'Bogotá D.C.', ciiu: '4771', secondaryCiius: ['4719'], hasAvisos: true, isMain: true, declaresIca: true });
    expect(v1.ica.suggestedRate).toMatchObject({ code: '4771', residual: false });
    expect(v1.ica.effectiveRate).toMatchObject({ kind: 'CITY', perMil: v1.ica.suggestedRate.perMil });
    expect(v1.missing).toEqual([]);
    // Tarifa propia: exige la fuente; null vuelve a la sugerida.
    await http.put(`/api/fiscal/locations/${loc1}`).set(auth(n.token)).send({ icaRateOverridePerMil: 9.66 }).expect(400);
    const o = (await http.put(`/api/fiscal/locations/${loc1}`).set(auth(n.token)).send({ icaRateOverridePerMil: 9.66, icaRateSource: 'Acuerdo municipal confirmado por el contador' }).expect(200)).body;
    expect(o.ica.effectiveRate).toEqual({ perMil: 9.66, source: 'Acuerdo municipal confirmado por el contador', kind: 'OVERRIDE' });
    expect((await http.put(`/api/fiscal/locations/${loc1}`).set(auth(n.token)).send({ icaRateOverridePerMil: null }).expect(200)).body.ica.effectiveRate.kind).toBe('CITY');
    // CIIU: búsqueda por texto o código con la tarifa de la ciudad.
    const ciiu = (await http.get('/api/fiscal/ciiu?q=4771&cityCode=11001').set(auth(n.token)).expect(200)).body;
    expect(ciiu[0]).toMatchObject({ code: '4771', cityCode: '11001' });
    expect(typeof ciiu[0].perMil).toBe('number');
    expect((await http.get('/api/fiscal/ica-rate?cityCode=11001&ciiu=4771').set(auth(n.token)).expect(200)).body.rate).toMatchObject({ code: '4771' });
    expect(await prisma.system.auditLog.count({ where: { merchantId: n.merchantId, action: 'fiscal.location_update' } })).toBeGreaterThanOrEqual(4);
    // Sede inexistente → 404.
    await http.put(`/api/fiscal/locations/${randomUUID()}`).set(auth(n.token)).send({ cityCode: '11001' }).expect(404);
  });

  it('ICA por sede: dos sedes en municipios distintos, cada ingreso a su ciudad y su tarifa (incluida la tarifa propia)', async () => {
    const bog = await firstLocation(t);
    const med = (await http.post('/api/locations').set(auth(t.token)).send({ name: 'Sede Medellín', city: 'Medellín' }).expect(201)).body.id as string;
    await http.post('/api/accounting/setup').set(auth(t.token)).send({ businessType: 'RETAIL', framework: 'MICRO', startDate: `${year - 1}-01-01`, banks: [{ name: 'Bancolombia', kind: 'BANK' }] }).expect(200);
    await http.put('/api/fiscal/business').set(auth(t.token)).send({ personType: 'JURIDICA', idType: 'NIT', nit: '900999333', legalName: 'Dos Ciudades SAS', billingEmail: 'f@dos.co', address: 'Calle 1', cityCode: '11001', responsableIva: true }).expect(200);
    await http.put(`/api/fiscal/locations/${bog}`).set(auth(t.token)).send({ cityCode: '11001', ciiu: '4771', icaPeriodicity: 'BIMESTRAL' }).expect(200);
    await http.put(`/api/fiscal/locations/${med}`).set(auth(t.token)).send({ cityCode: '05001', ciiu: '4752', icaPeriodicity: 'BIMESTRAL' }).expect(200);
    const prod = (await http.post('/api/products').set(auth(t.token)).send({ name: 'Artículo excluido', basePrice: 100_000, taxCode: 'EXCLUIDO' }).expect(201)).body.variants[0].id;
    for (const loc of [bog, med]) await http.post('/api/inventory/entries').set(auth(t.token)).send({ locationId: loc, items: [{ variantId: prod, quantity: 5, unitCost: 40_000 }] }).expect(201);
    await posSale(t, bog, prod, 100_000);
    await posSale(t, med, prod, 100_000, 3);

    const lb = (await http.get(`/api/taxes/ica/11001/${cur}`).set(auth(t.token)).expect(200)).body;
    const lm = (await http.get(`/api/taxes/ica/05001/${cur}`).set(auth(t.token)).expect(200)).body;
    expect(lb.establishments).toHaveLength(1);
    expect(lm.establishments).toHaveLength(1);
    expect(lb.establishments[0]).toMatchObject({ establishmentId: bog, locationId: bog, ciiu: '4771', income: 100_000, base: 100_000 });
    expect(lm.establishments[0]).toMatchObject({ establishmentId: med, locationId: med, ciiu: '4752', income: 300_000, base: 300_000 });
    const rb = icaRateFor(bogSeed.ica, '4771', P.months[0]!, 'BIMESTRAL');
    const rm = icaRateFor(medSeed.ica, '4752', P.months[0]!, 'BIMESTRAL');
    expect(lb.establishments[0].rate?.perMil ?? null).toBe(rb?.perMil ?? null);
    expect(lm.establishments[0].rate?.perMil ?? null).toBe(rm?.perMil ?? null);
    expect(lb.totals.base).toBe(100_000);
    expect(lm.totals.base).toBe(300_000);
    if (rb) expect(lb.totals.ica).toBe(computeIca({ lines: [{ base: 100_000, perMil: rb.perMil, avisos: false }], avisosPct: null, bomberilPct: null, retenciones: 0, previousBalance: 0 }).ica);
    // Tarifa propia en Medellín (con su fuente): la liquidación la usa.
    await http.put(`/api/fiscal/locations/${med}`).set(auth(t.token)).send({ icaRateOverridePerMil: 7, icaRateSource: 'Concepto del contador' }).expect(200);
    const lm2 = (await http.get(`/api/taxes/ica/05001/${cur}`).set(auth(t.token)).expect(200)).body;
    expect(lm2.establishments[0].rate).toMatchObject({ perMil: 7, source: 'Concepto del contador' });
    expect(lm2.totals.ica).toBe(2_100);
    // La otra ciudad no cambia.
    expect((await http.get(`/api/taxes/ica/11001/${cur}`).set(auth(t.token)).expect(200)).body.totals.ica).toBe(lb.totals.ica);
    // Establecimientos (vista de Impuestos) = sedes con municipio; el formulario anterior escribe en la sede.
    await http.put(`/api/taxes/establishments/${med}`).set(auth(t.token)).send({ hasAvisos: true }).expect(200);
    expect((await http.get(`/api/fiscal/locations/${med}`).set(auth(t.token)).expect(200)).body.fiscal.hasAvisos).toBe(true);
    expect((await http.post('/api/taxes/establishments').set(auth(t.token)).send({ name: 'Sin sede', cityCode: '11001' }).expect(400)).body.code).toBe('LOCATION_REQUIRED');
  });

  it('emisor sin duplicar: resumen con contacto, habilitación «RUT» al completar el emisor, retenciones sin `party` y marco/tipo reales en Contabilidad', async () => {
    const x = await registerMerchant(app, 'Fiscal Emisor');
    await setPlan(app, x.merchantId, 'PRO');
    await prisma.system.user.updateMany({ where: { email: x.email }, data: { emailVerifiedAt: new Date() } });
    const rutStep = async () => (await prisma.system.eInvoiceEnablementStep.findFirst({ where: { merchantId: x.merchantId, step: 'RUT' } }))?.status ?? null;
    // Contabilidad: sin datos fiscales, los valores por defecto se mantienen (compatibilidad) pero se informa que no están guardados.
    expect((await http.get('/api/accounting/settings').set(auth(x.token)).expect(200)).body).toMatchObject({ framework: 'MICRO', businessType: 'RETAIL', configuredFramework: null, configuredBusinessType: null });

    // Emisor incompleto (sin correo): el paso «RUT» no se marca.
    await http.put('/api/fiscal/business').set(auth(x.token)).send({ personType: 'JURIDICA', idType: 'NIT', nit: '900555444', legalName: 'Emisor SAS' }).expect(200);
    expect(await rutStep()).not.toBe('DONE');
    // Con el correo el emisor queda completo → «RUT» hecho (misma regla que el formulario anterior de Facturación).
    await http.put('/api/fiscal/business').set(auth(x.token)).send({ billingEmail: 'fe@emisor.co', address: 'Cra 1 # 2-3', phone: '6041234567', cityCode: '05001', accountingFramework: 'NIIF_PYMES' }).expect(200);
    expect(await rutStep()).toBe('DONE');
    const sum = (await http.get('/api/fiscal/summary').set(auth(x.token)).expect(200)).body.business;
    expect(sum).toMatchObject({ billingEmail: 'fe@emisor.co', address: 'Cra 1 # 2-3', phone: '6041234567', cityName: 'Medellín' });
    expect((await http.get('/api/accounting/settings').set(auth(x.token)).expect(200)).body).toMatchObject({ framework: 'NIIF_PYMES', configuredFramework: 'NIIF_PYMES', configuredBusinessType: null });

    // Retenciones sugeridas sin `party`: no toca los datos fiscales.
    const before = (await http.get('/api/fiscal/business').set(auth(x.token)).expect(200)).body;
    const ei = (await http.put('/api/einvoicing/settings').set(auth(x.token)).send({ retentionYears: 8, retentionDefaults: { retefuenteBp: 250, reteivaBp: 1500, reteicaPerMilThousandths: 9660 } }).expect(200)).body;
    expect(ei).toMatchObject({ retentionYears: 8, retentionDefaults: { reteicaPerMilThousandths: 9660 } });
    const after = (await http.get('/api/fiscal/business').set(auth(x.token)).expect(200)).body;
    expect(after.sources).toEqual(before.sources);
    expect(after.updatedAt).toBe(before.updatedAt);

    // El asistente también sincroniza el paso «RUT» (si alguien lo había reabierto).
    await prisma.system.eInvoiceEnablementStep.updateMany({ where: { merchantId: x.merchantId, step: 'RUT' }, data: { status: 'PENDING', completedAt: null } });
    await http.post('/api/fiscal/wizard/complete').set(auth(x.token)).expect(200);
    expect(await rutStep()).toBe('DONE');
  });

  it('roles: dueño, administrador y contador editan; solo lectura consulta; el cajero solo ve el resumen', async () => {
    expect((await http.get('/api/fiscal/business').set(auth(readonly)).expect(200)).body.nit).toBe('900777111');
    await http.put('/api/fiscal/business').set(auth(readonly)).send({ tradeName: 'X' }).expect(403);
    await http.put(`/api/fiscal/locations/${locS}`).set(auth(readonly)).send({ cityCode: '11001' }).expect(403);
    await http.post('/api/fiscal/business/periodicity').set(auth(readonly)).send({ periodicity: 'BIMESTRAL' }).expect(403);
    await http.post('/api/fiscal/conflicts/review').set(auth(readonly)).send({}).expect(403);
    await http.get('/api/fiscal/business').set(auth(cashier)).expect(403);
    expect((await http.get('/api/fiscal/summary').set(auth(cashier)).expect(200)).body.business).toMatchObject({ nit: '900777111' });
    await http.put('/api/fiscal/business').set(auth(accountant)).send({ tradeName: 'Fiscal Único Express' }).expect(200);
    await http.put(`/api/fiscal/locations/${locS}`).set(auth(accountant)).send({ cityCode: '11001', ciiu: '5611', sellsWithInc: true }).expect(200);
    // Periodicidad del IVA confirmada por el contador (auditada con la base del cálculo).
    const p = (await http.post('/api/fiscal/business/periodicity').set(auth(accountant)).send({ periodicity: 'BIMESTRAL', reason: 'Lo confirma el contador' }).expect(200)).body;
    expect(p).toMatchObject({ ivaPeriodicity: 'BIMESTRAL', periodicityYear: year });
    expect(p.periodicityBasis).toMatchObject({ suggested: expect.any(String), reason: 'Lo confirma el contador' });
    expect((await http.get('/api/taxes/profile').set(auth(accountant)).expect(200)).body).toMatchObject({ periodicity: 'BIMESTRAL', periodicityConfirmed: true });
    expect(await prisma.system.auditLog.count({ where: { merchantId: s.merchantId, action: 'fiscal.periodicity' } })).toBe(1);
  });

  it('multi-tenant: otro comercio no ve ni cambia los datos fiscales ni las sedes', async () => {
    await http.get(`/api/fiscal/locations/${locS}`).set(auth(n.token)).expect(404);
    await http.put(`/api/fiscal/locations/${locS}`).set(auth(n.token)).send({ ciiu: '4711' }).expect(404);
    expect(((await http.get('/api/fiscal/locations').set(auth(n.token)).expect(200)).body as Array<{ locationId: string }>).map((l) => l.locationId)).not.toContain(locS);
    expect((await http.get('/api/fiscal/business').set(auth(n.token)).expect(200)).body.nit).toBeNull();
    expect((await http.get(`/api/fiscal/locations/${locS}`).set(auth(s.token)).expect(200)).body.fiscal.ciiu).toBe('5611');
    const rows = await prisma.base.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.merchant_id', ${n.merchantId}, true)`;
      const b = await tx.$queryRaw<Array<{ id: string }>>`SELECT "merchantId" AS id FROM "BusinessFiscalProfile" WHERE "merchantId" = ${s.merchantId}::uuid`;
      const l = await tx.$queryRaw<Array<{ id: string }>>`SELECT "locationId" AS id FROM "LocationFiscalProfile" WHERE "merchantId" = ${s.merchantId}::uuid`;
      return [...b, ...l];
    });
    expect(rows).toEqual([]);
  });
});
