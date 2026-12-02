import type { NestExpressApplication } from '@nestjs/platform-express';
import { randomUUID } from 'node:crypto';
import { ACCOUNTING_DEFAULTS_VERSION } from '@vendeya/shared';
import request from 'supertest';
import { AccountingPostingService, type SourceRef } from '../src/accounting/accounting-posting.service';
import { runAsMerchant } from '../src/common/context';
import { RedisService } from '../src/common/redis.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { auth, createTestApp, registerMerchant, setPlan, TestMerchant } from './helpers';

/**
 * Fase 18 — Contabilidad a la práctica común en Colombia (NIIF para Pymes) y más clara:
 *  - ajustes de inventario (conteo, faltante, merma) contra el COSTO DE VENTAS por defecto;
 *  - faltante de caja a gasto o a cuenta por cobrar al cajero; sobrante a otros ingresos;
 *  - inventario inicial contra patrimonio (no afecta la ganancia);
 *  - resumen con y sin IVA que cuadra con los pedidos, ganancia de ventas separada;
 *  - actualización única de reglas por defecto en comercios existentes;
 *  - reclasificación idempotente (reverso + nuevo, nunca edición) solo en meses abiertos.
 */
describe('Fase 18 — Contabilidad NIIF para Pymes', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let prisma: PrismaService;
  let posting: AccountingPostingService;
  let m: TestMerchant;
  let loc: string;
  let register: string;
  let pIva: string; // IVA 19 %, $11.900, costo $6.000
  let pNew: string; // producto con el que empieza (inventario inicial)
  const today = new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
  const month = today.slice(0, 7);
  const prevMonth = (() => {
    const [y, mm] = month.split('-').map(Number) as [number, number];
    return mm === 1 ? `${y - 1}-12` : `${y}-${String(mm - 1).padStart(2, '0')}`;
  })();
  const startDate = `${prevMonth}-01`;

  const proc = (src: SourceRef) => runAsMerchant(m.merchantId, () => posting.processSource(src));
  const accountId = async (code: string) => (await prisma.system.accountingAccount.findFirstOrThrow({ where: { merchantId: m.merchantId, code } })).id;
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
  const adjust = async (variantId: string, quantity: number, type: string, reason: string, extra: Record<string, unknown> = {}) => {
    const r = await http.post('/api/inventory/adjustments').set(auth(m.token)).send({ locationId: loc, variantId, quantity, type, reason, ...extra }).expect(201);
    const out = await proc({ sourceType: 'STOCK_ADJUSTMENT', sourceId: r.body.id, kind: 'ADJUSTMENT' });
    expect(out.status).toBe('POSTED');
    return { id: r.body.id as string, ...(await byCode(out.voucherId!)) };
  };
  const summary = async () => (await http.get(`/api/accounting/summary?month=${month}`).set(auth(m.token)).expect(200)).body;
  const openSession = async (clientId: string, openingFloat: number) =>
    http.post('/api/pos/sessions/open').set(auth(m.token)).send({ clientId, registerId: register, openingFloat, openedAt: new Date().toISOString(), deviceId: 'equipo-niif-caja-01' }).expect(201);
  const closeSession = (clientId: string, bills: Record<string, number>) =>
    http.post(`/api/pos/sessions/${clientId}/close`).set(auth(m.token)).send({ sessionClientId: clientId, counted: { bills, coins: {} }, countedOther: {}, closedAt: new Date().toISOString() }).expect(200);
  const closeLog = async (clientId: string) => {
    const s = await prisma.system.cashSession.findFirstOrThrow({ where: { merchantId: m.merchantId, clientId } });
    const out = await proc({ sourceType: 'CASH_SESSION', sourceId: s.id, kind: 'CLOSE' });
    expect(out.status).toBe('POSTED');
    return byCode(out.voucherId!);
  };

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
    prisma = app.get(PrismaService);
    posting = app.get(AccountingPostingService);
    m = await registerMerchant(app, 'Tienda NIIF');
    await setPlan(app, m.merchantId, 'PRO');
    await prisma.system.user.updateMany({ where: { email: m.email }, data: { emailVerifiedAt: new Date() } });
    await app.get(RedisService).delPrefix('principal:');
    loc = (await http.get('/api/locations').set(auth(m.token)).expect(200)).body[0].id;
    pIva = (await http.post('/api/products').set(auth(m.token)).send({ name: 'Camisa', basePrice: 11900, taxCode: 'IVA_19' }).expect(201)).body.variants[0].id;
    pNew = (await http.post('/api/products').set(auth(m.token)).send({ name: 'Gorra', basePrice: 8000, taxCode: 'EXCLUIDO' }).expect(201)).body.variants[0].id;
    await http.post('/api/inventory/entries').set(auth(m.token)).send({ locationId: loc, items: [{ variantId: pIva, quantity: 20, unitCost: 6000 }] }).expect(201);
    register = (await http.post('/api/pos/registers').set(auth(m.token)).send({ name: 'Caja NIIF', locationId: loc }).expect(201)).body.id;
    await http.post('/api/accounting/setup').set(auth(m.token)).send({ businessType: 'RETAIL', framework: 'NIIF_PYMES', startDate, banks: [{ name: 'Bancolombia', kind: 'BANK' }] }).expect(200);
  });
  afterAll(() => app.close());

  it('comercio existente: actualiza una sola vez las reglas por defecto, respetando las que cambió el contador', async () => {
    const rule = (role: string) => prisma.system.accountingRule.findFirstOrThrow({ where: { merchantId: m.merchantId, event: 'INVENTORY_ADJUSTMENT', role, scope: '*|*' } });
    // Recién configurado: ya trae los valores nuevos.
    expect((await prisma.system.accountingSettings.findUniqueOrThrow({ where: { merchantId: m.merchantId } })).defaultsVersion).toBe(ACCOUNTING_DEFAULTS_VERSION);
    expect((await rule('gain')).accountId).toBe(await accountId('61359501'));
    // Simula un comercio de la versión anterior: sobrante en 42505002 (por defecto viejo) y faltante cambiado por el contador.
    await prisma.system.accountingRule.updateMany({ where: { merchantId: m.merchantId, event: 'INVENTORY_ADJUSTMENT', role: 'gain', scope: '*|*' }, data: { accountId: await accountId('42505002') } });
    await prisma.system.accountingRule.updateMany({ where: { merchantId: m.merchantId, event: 'INVENTORY_ADJUSTMENT', role: 'loss', scope: '*|*' }, data: { accountId: await accountId('51959502') } });
    await prisma.system.accountingSettings.update({ where: { merchantId: m.merchantId }, data: { defaultsVersion: 1 } });
    await runAsMerchant(m.merchantId, () => posting.sweep());
    expect((await prisma.system.accountingSettings.findUniqueOrThrow({ where: { merchantId: m.merchantId } })).defaultsVersion).toBe(ACCOUNTING_DEFAULTS_VERSION);
    expect((await rule('gain')).accountId).toBe(await accountId('61359501'));
    expect((await rule('loss')).accountId).toBe(await accountId('51959502')); // decisión del contador: se respeta
    expect(await prisma.system.auditLog.count({ where: { merchantId: m.merchantId, action: 'accounting.defaults_upgrade' } })).toBe(1);
    // Volver al valor por defecto para el resto de la prueba.
    await http.put('/api/accounting/rules').set(auth(m.token)).send({ rules: [{ event: 'INVENTORY_ADJUSTMENT', role: 'loss', accountId: await accountId('61359501') }] }).expect(200);
  });

  it('conteo con sobrante y con faltante, y merma: contra el costo de ventas (cuadra, nada en otros ingresos)', async () => {
    const gain = await adjust(pIva, 3, 'ADJUSTMENT', 'Conteo físico: aparecieron 3');
    expect(gain.lines).toEqual({ '14350501': { debit: 18_000, credit: 0 }, '61359501': { debit: 0, credit: 18_000 } });
    expect(gain.v.type).toBe('ADJUSTMENT');
    const loss = await adjust(pIva, -1, 'ADJUSTMENT', 'Conteo físico: faltó 1');
    expect(loss.lines).toEqual({ '61359501': { debit: 6_000, credit: 0 }, '14350501': { debit: 0, credit: 6_000 } });
    const waste = await adjust(pIva, -1, 'WASTE', 'Camisa manchada');
    expect(waste.lines).toEqual({ '61359501': { debit: 6_000, credit: 0 }, '14350501': { debit: 0, credit: 6_000 } });
    const s = await summary();
    expect(s.otherIncome).toBe(0);
    expect(s.costBreakdown.inventoryAdjustments).toBe(-6_000);
    expect(s.otherLines.find((l: { code: string }) => l.code.startsWith('4250'))).toBeUndefined();
  });

  it('inventario inicial: comprobante de apertura contra patrimonio (saldos iniciales); no cambia la ganancia', async () => {
    const before = await summary();
    await http.post('/api/inventory/adjustments').set(auth(m.token)).send({ locationId: loc, variantId: pNew, quantity: -1, type: 'INITIAL', reason: 'Inventario inicial' }).expect(400);
    const init = await adjust(pNew, 10, 'INITIAL', 'Inventario inicial', { unitCost: 3_000 });
    expect(init.v.type).toBe('OPENING');
    expect(init.lines).toEqual({ '14350501': { debit: 30_000, credit: 0 }, '37050502': { debit: 0, credit: 30_000 } });
    const k = await prisma.system.inventoryMovement.findFirstOrThrow({ where: { referenceType: 'StockAdjustment', referenceId: init.id } });
    expect(k.type).toBe('INITIAL');
    expect(Number(k.unitCost)).toBe(3_000);
    const after = await summary();
    expect(after.profit).toBe(before.profit);
    expect(after.costOfSales).toBe(before.costOfSales);
  });

  it('venta POS con IVA y cierres de caja: faltante a gasto y luego a cargo del cajero; resumen con y sin IVA que cuadra con los pedidos', async () => {
    const S1 = randomUUID();
    await openSession(S1, 0);
    await http
      .post('/api/pos/sales')
      .set(auth(m.token))
      .send({ clientId: randomUUID(), sessionClientId: S1, provisionalNumber: 'C1-000001', createdAt: new Date().toISOString(), lines: [{ variantId: pIva, quantity: 2, unitPrice: 11_900 }], payments: [{ method: 'CASH', amount: 23_800 }], document: 'NONE' })
      .expect(201);
    // Esperado $23.800, contado $20.000: faltante de $3.800 (bajo el umbral del supervisor).
    const c1 = await closeSession(S1, { '20000': 1 });
    expect(c1.body.cashDifference).toBe(-3_800);
    await runAsMerchant(m.merchantId, () => posting.sweep({ since: new Date(Date.now() - 86_400_000) }));
    const v1 = await closeLog(S1);
    expect(v1.lines).toEqual({ '11050501': { debit: 20_000, credit: 0 }, '11050502': { debit: 0, credit: 23_800 }, '53159501': { debit: 3_800, credit: 0 } });

    // El contador decide que los faltantes los repone el cajero (auditado).
    await http.patch('/api/accounting/settings').set(auth(m.token)).send({ cashShortageTreatment: 'EMPLOYEE' }).expect(200);
    expect((await http.get('/api/accounting/settings').set(auth(m.token)).expect(200)).body.cashShortageTreatment).toBe('EMPLOYEE');
    const S2 = randomUUID();
    await openSession(S2, 50_000);
    const c2 = await closeSession(S2, { '20000': 2, '5000': 1 });
    expect(c2.body.cashDifference).toBe(-5_000);
    const v2 = await closeLog(S2);
    expect(v2.lines['13659501']).toEqual({ debit: 5_000, credit: 0 });
    expect(v2.lines['53159501']).toBeUndefined();
    expect(v2.v.entries.find((e) => e.debit === 5_000)!.description).toMatch(/cajero/i);

    const s = await summary();
    const orders = await prisma.system.order.aggregate({ where: { merchantId: m.merchantId, createdAt: { gte: new Date(`${month}-01T05:00:00Z`) } }, _sum: { total: true } });
    expect(s.salesWithTax).toBe(orders._sum.total);
    expect(s.salesWithTax).toBe(23_800);
    expect(s.salesTaxes).toEqual({ iva: 3_800, inc: 0 });
    // El desglose por origen suma lo mismo (aquí todo viene de pedidos/POS).
    expect(s.salesBreakdown).toEqual({ orders: 23_800, invoices: 0, returns: 0, other: 0 });
    expect(s.sales).toBe(20_000);
    // Costo: lo vendido (2 × $6.000) + ajustes (−$18.000 + $6.000 + $6.000).
    expect(s.costBreakdown).toEqual({ merchandise: 12_000, inventoryAdjustments: -6_000 });
    expect(s.costOfSales).toBe(6_000);
    expect(s.salesProfit).toBe(14_000);
    // Otros: solo el faltante a gasto (el del cajero no es gasto).
    expect(s.otherLines).toEqual([expect.objectContaining({ code: '53159501', kind: 'EXPENSE', amount: 3_800, to: expect.stringContaining('cuenta=53159501') })]);
    expect(s.profit).toBe(14_000 - 3_800);
    expect(s.links.adjustments).toContain('type=ADJUSTMENT');
  });

  it('reclasificación (Avanzado): reverso + nuevo con las reglas actuales, idempotente, auditada y solo en meses abiertos', async () => {
    // El contador prefiere el tratamiento anterior para los sobrantes.
    await http.put('/api/accounting/rules').set(auth(m.token)).send({ rules: [{ event: 'INVENTORY_ADJUSTMENT', role: 'gain', accountId: await accountId('42505002') }] }).expect(200);
    const before = await prisma.system.accountingVoucher.count({ where: { merchantId: m.merchantId } });
    const r1 = (await http.post('/api/accounting/reclassify-adjustments').set(auth(m.token)).send({ period: month }).expect(200)).body;
    expect(r1).toMatchObject({ period: month, reclassified: 1, unchanged: 3 });
    // Un reverso + un nuevo comprobante; el original queda intacto pero reversado.
    expect(await prisma.system.accountingVoucher.count({ where: { merchantId: m.merchantId } })).toBe(before + 2);
    const gainAdj = await prisma.system.stockAdjustment.findFirstOrThrow({ where: { merchantId: m.merchantId, quantity: 3 } });
    const log = await prisma.system.accountingSourceLog.findFirstOrThrow({ where: { merchantId: m.merchantId, sourceType: 'STOCK_ADJUSTMENT', sourceId: gainAdj.id } });
    const fresh = await byCode(log.voucherId!);
    expect(fresh.lines).toEqual({ '14350501': { debit: 18_000, credit: 0 }, '42505002': { debit: 0, credit: 18_000 } });
    const original = await prisma.system.accountingVoucher.findFirstOrThrow({ where: { merchantId: m.merchantId, sourceId: gainAdj.id, reversedById: { not: null } } });
    expect(original.reverseReason).toMatch(/Reclasificación/);
    // Idempotente: repetirlo no crea nada.
    const r2 = (await http.post('/api/accounting/reclassify-adjustments').set(auth(m.token)).send({ period: month }).expect(200)).body;
    expect(r2).toMatchObject({ reclassified: 0, unchanged: 4 });
    expect(await prisma.system.accountingVoucher.count({ where: { merchantId: m.merchantId } })).toBe(before + 2);
    expect(await prisma.system.auditLog.count({ where: { merchantId: m.merchantId, action: 'accounting.reclassify_adjustments' } })).toBe(2);
    // El sobrante ahora es otro ingreso y ya no baja el costo.
    const s = await summary();
    expect(s.costBreakdown.inventoryAdjustments).toBe(12_000);
    expect(s.otherLines.find((l: { code: string }) => l.code === '42505002')).toMatchObject({ kind: 'INCOME', amount: 18_000 });
    // Mes cerrado: 409 con mensaje humano.
    await http.post(`/api/accounting/periods/${prevMonth}/close`).set(auth(m.token)).expect((res) => {
      if (![200, 201].includes(res.status)) throw new Error(`cierre: ${res.status} ${JSON.stringify(res.body)}`);
    });
    const closed = await http.post('/api/accounting/reclassify-adjustments').set(auth(m.token)).send({ period: prevMonth }).expect(409);
    expect(closed.body.message).toMatch(/cerrado/);
    await http.post('/api/accounting/reclassify-adjustments').set(auth(m.token)).send({ period: '2026-13' }).expect(400);
  });
});
