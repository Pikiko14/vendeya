import { TAX_DISCLAIMER, type PlanFeature, type Role } from '@vendeya/shared';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import type { MeResponse } from '@/lib/types';
import { navItems } from '@/modules';
import { resolveGuard, type GuardAuth } from '@/router/guards';
import { useAuthStore } from '@/stores/auth';

vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn() },
  CSRF_HEADER: {},
  configureApi: vi.fn(),
  http: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

import { api, http } from '@/lib/api';
import { accountingModule } from '@/modules/accounting/routes';
import {
  casillaSections,
  fileErrors,
  filePayload,
  payErrors,
  payPayload,
  taxesAccess,
  taxLink,
  type Declaration,
  type FormDraft,
  type IvaLiquidation,
  type TaxHome,
  type TaxProfile,
  type WithholdingLiquidation,
} from './api';
import FileDeclarationDialog from './components/FileDeclarationDialog.vue';
import PayDeclarationDialog from './components/PayDeclarationDialog.vue';
import CertificatesPage from './pages/CertificatesPage.vue';
import IvaPage from './pages/IvaPage.vue';
import TaxesHomePage from './pages/TaxesHomePage.vue';
import TaxProfilePage from './pages/TaxProfilePage.vue';
import WithholdingPage from './pages/WithholdingPage.vue';
import TaxesLayout from './TaxesLayout.vue';
import { taxesModule } from './routes';

const PRO: PlanFeature[] = ['eInvoicing', 'pos', 'accounting'];

function login(role: Role, features: PlanFeature[] = PRO) {
  const auth = useAuthStore();
  auth.me = {
    user: { id: 'u1', email: 'a@b.co', name: 'Ana', emailVerifiedAt: null, mfaEnabled: false, isPlatformAdmin: false },
    merchants: [{ id: 'm1', name: 'Moda', slug: 'moda', role, onboardingDone: true }],
    currentMerchantId: 'm1',
    role,
    plan: { code: 'PRO', name: 'Pro', features },
    mfaRecommended: false,
    mfaEnforced: false,
  } as unknown as MeResponse;
  return auth;
}

const stub = { template: '<div />' };
async function makeRouter(path = '/impuestos') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'dashboard', component: stub },
      { path: '/contabilidad/movimientos/:id', name: 'accounting-voucher', component: stub },
      { path: '/contabilidad/pendientes', name: 'accounting-pending', component: stub },
      { path: '/pedidos/:id', name: 'order', component: stub },
      { path: '/facturacion/facturas/:id', name: 'einvoice', component: stub },
      { path: '/compras/facturas/:id', name: 'purchase-invoice', component: stub },
      { path: '/compras/notas-credito/:id', name: 'purchase-credit-note', component: stub },
      { path: '/compras/caja-menor', name: 'purchases-petty-cash', component: stub },
      { path: '/compras/configuracion', name: 'purchases-settings', component: stub },
      ...taxesModule.routes,
    ],
  });
  await router.push(path);
  return router;
}

/** Respuestas de GET por URL (coincidencia exacta o por prefijo). */
function getRoutes(map: Record<string, unknown>) {
  vi.mocked(http.get).mockImplementation(async (url: string) => {
    if (url in map) return map[url] as never;
    const k = Object.keys(map)
      .sort((a, b) => b.length - a.length)
      .find((p) => url.startsWith(p));
    if (k) return map[k] as never;
    return [] as never;
  });
}

const $ = (sel: string) => document.body.querySelector<HTMLElement>(sel);
function typeIn(sel: string, value: string) {
  const el = $(sel) as HTMLInputElement;
  el.value = value;
  el.dispatchEvent(new Event('input'));
}

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  vi.mocked(http.get).mockReset();
  vi.mocked(http.post).mockReset();
  vi.mocked(http.put).mockReset();
  vi.mocked(api.post).mockReset();
  document.body.innerHTML = '';
});

// ───────────────────────── Fixtures ─────────────────────────

const PROFILE: TaxProfile = {
  personType: 'JURIDICA',
  nit: '900123456',
  dv: 8,
  name: 'Moda SAS',
  granContribuyente: false,
  responsableIva: true,
  withholdingAgent: true,
  reteIvaAgent: false,
  periodicity: 'CUATRIMESTRAL',
  periodicityConfirmed: false,
  autoCertificates: true,
  notifyEmails: [],
  complete: true,
  missing: [],
  sources: { nit: 'EINVOICING', personType: 'EINVOICING' },
  suggestion: { periodicity: 'CUATRIMESTRAL', reason: 'Tus ingresos del año anterior ($800.000.000) son menores a 92.000 UVT ($4.581.508.000): declaras cada cuatro meses.', thresholdPesos: 4_581_508_000, grossIncome: 800_000_000, year: 2026, uvt: 49_799, thresholdUvt: 92_000, incomeComplete: true, incomeSource: 'ACCOUNTING', verified: true },
  stored: null,
};

const HOME: TaxHome = {
  disclaimer: TAX_DISCLAIMER,
  profile: { nit: '900123456', dv: 8, name: 'Moda SAS', personType: 'JURIDICA', periodicity: 'BIMESTRAL', periodicityConfirmed: true },
  setup: [],
  cards: [
    { kind: 'IVA', period: '2026-B5', periodLabel: 'septiembre-octubre de 2026', title: 'IVA del bimestre anterior', text: '$59.000 a pagar · vence en 12 días', amount: 59_000, saldoAFavor: 0, estimated: false, dueDate: '2026-12-14', daysLeft: 12, status: 'PENDING', reconciled: true, warnings: [], link: '/impuestos/iva/2026-B5' },
    { kind: 'RETENCION', period: '2026-11', title: 'Retenciones de noviembre', text: '$56.000 a pagar · vence en 10 días', amount: 56_000, estimated: false, dueDate: '2026-12-12', daysLeft: 10, status: 'FILED', reconciled: false, warnings: ['Hay 1 compra sin contabilizar'], link: '/impuestos/retenciones/2026-11' },
    { kind: 'SUFFERED', title: 'Te retuvieron este año', text: '$120.000 que descuentas de tus impuestos', amount: 120_000, totals: { retefuente: 100_000, reteiva: 20_000, reteica: 0, total: 120_000 }, link: '/impuestos/retenciones-sufridas?periodo=2026' },
  ],
  upcoming: [{ obligation: 'IVA', form: '300', period: '2026-B5', periodLabel: 'septiembre-octubre de 2026', dueDate: '2026-12-14', daysLeft: 12, status: 'PENDING', amountDue: 59_000, link: '/impuestos/iva/2026-B5' }],
  declarations: [{ id: 'd1', obligation: 'IVA', period: '2026-B4', periodLabel: 'julio-agosto de 2026', status: 'PAID', amountDue: 30_000, formNumber: '3001234567', link: '/impuestos/iva/2026-B4' }],
  alerts: [{ id: 'a1', obligation: 'IVA', period: '2026-B5', threshold: 10, dueDate: '2026-12-14', daysLeft: 10, message: 'Tu declaración de IVA vence en 10 días.', createdAt: '2026-12-04T12:00:00Z' }],
};

const F300: FormDraft = {
  form: '300',
  version: '2020',
  name: 'Declaración del impuesto sobre las ventas — IVA',
  rounding: 1000,
  verified: true,
  casillas: [
    { number: 28, section: 'Ingresos brutos', label: 'Por operaciones gravadas a la tarifa general', value: 2_010_000 },
    { number: 29, section: 'Ingresos brutos', label: 'A.I.U. por operaciones gravadas (base gravable especial)', value: 0, note: 'No lo calcula VendeYa' },
    { number: 59, section: 'Impuesto generado', label: 'A la tarifa general', value: 382_000 },
    { number: 85, section: 'Liquidación privada', label: 'Retenciones por IVA que le practicaron', value: 29_000 },
    { number: 88, section: 'Liquidación privada', label: 'Total saldo a pagar', value: 59_000 },
  ],
};

const IVA: IvaLiquidation = {
  obligation: 'IVA',
  period: '2026-B5',
  label: 'septiembre-octubre de 2026',
  from: '2026-09-01',
  to: '2026-10-31',
  periodicity: 'BIMESTRAL',
  matchesProfile: true,
  ended: true,
  estimated: false,
  dueDate: '2026-12-14',
  totals: { generated: 381_900, purchaseReturns: 0, deductible: 293_800, salesReturns: 0, reteIvaSuffered: 28_500, previousBalance: 0, totalGenerated: 381_900, totalDeductible: 293_800, periodNet: 88_100, toPay: 59_600, saldoAFavor: 0 },
  result: { toPay: 59_000, saldoAFavor: 0 },
  values: {},
  form: F300,
  reteIvaWindow: [{ period: '2026-B5', suffered: 28_500, appliedElsewhere: 0, available: 28_500, included: true }],
  details: [
    { voucherId: 'v1', voucher: 'V-000012', date: '2026-09-10', description: 'Pedido #1001', sourceType: 'ORDER', sourceId: 'o1', kind: 'SALE', thirdPartyName: 'Juan', ivaGenerated: 381_900, ivaDeductible: 0, reteIva: 0, byRate: [{ bucket: '19', rate: 19, base: 2_010_000, iva: 381_900 }], links: { voucher: '/contabilidad/comprobantes/v1', source: '/pedidos/o1' } },
    { voucherId: 'v2', voucher: 'CP-000003', date: '2026-09-15', description: 'Compra Arroz SA', sourceType: 'PURCHASE_INVOICE', sourceId: 'p1', kind: 'PURCHASE', thirdPartyName: 'Arroz SA', ivaGenerated: 0, ivaDeductible: 312_800, includedDeductible: 293_800, excludedDeductible: 19_000, reteIva: 0, links: { voucher: '/contabilidad/comprobantes/v2', source: '/compras/facturas/p1' } },
  ],
  excluded: [{ voucherId: 'v3', voucher: 'CP-000004', date: '2026-09-20', description: 'Gasto sin factura', thirdPartyName: 'Terceros varios', amount: 19_000, reason: 'El proveedor no tiene NIT ni número de factura', links: { voucher: '/contabilidad/comprobantes/v3', source: '/compras/facturas/p2' } }],
  reconciliation: {
    ledger: { generated: 381_900, deductible: 312_800, reteIva: 28_500 },
    liquidation: { generated: 381_900, deductible: 293_800, reteIva: 28_500 },
    explained: { excludedDeductible: 19_000, reteIvaFromOtherPeriods: 0 },
    unexplained: { generated: 0, deductible: 0 },
    gaps: { pendingPostings: 2, unpostedSalesDocuments: 0, unpostedPurchases: 1 },
    documentDifferences: [],
    balanced: true,
    complete: false,
    messages: ['Hay $19.000 de IVA de compras sin soporte válido que no se incluyen.'],
  },
  declaration: { id: null, status: 'PENDING' },
  disclaimer: TAX_DISCLAIMER,
};

const DECL_PENDING: Declaration = { id: null, obligation: 'IVA', period: '2026-B5', status: 'PENDING', dueDate: '2026-12-14' };

const WH: WithholdingLiquidation = {
  obligation: 'RETENCION',
  period: '2026-11',
  label: 'noviembre de 2026',
  from: '2026-11-01',
  to: '2026-11-30',
  ended: true,
  estimated: false,
  required: true,
  dueDate: '2026-12-12',
  totals: { retefuente: 25_000, reteiva: 31_350, total: 56_350, reteIcaInformative: 0 },
  byConcept: [
    { kind: 'RETEFUENTE', concept: 'COMPRAS', label: 'Compras', base: 1_000_000, amount: 25_000 },
    { kind: 'RETEIVA', concept: 'RETEIVA', label: 'Retención de IVA', base: 209_000, amount: 31_350 },
  ],
  result: { toPay: 56_000, totalRetenciones: 56_000 },
  values: {},
  form: {
    form: '350',
    version: '2024',
    rounding: 1000,
    casillas: [
      { number: 36, section: 'Retenciones a título de renta — base', label: 'Compras', value: 1_000_000 },
      { number: 61, section: 'Retenciones a título de renta — retención', label: 'Compras', value: 25_000 },
      { number: 79, section: 'Retenciones por otros impuestos', label: 'A responsables del impuesto sobre las ventas', value: 31_000 },
      { number: 87, section: 'Totales', label: 'Total retenciones más sanciones', value: 56_000 },
    ],
  },
  details: [],
  reconciliation: { ledger: { retefuente: 25_000, reteiva: 31_350, liabilities: 56_350 }, liquidation: { total: 56_350 }, gaps: { pendingPostings: 0 }, documentDifferences: [], balanced: true, complete: true, messages: [] },
  declaration: null,
  profile: { nit: '900123456', dv: 8, name: 'Moda SAS', personType: 'JURIDICA', periodicity: 'BIMESTRAL', periodicityConfirmed: true, withholdingAgent: true, reteIvaAgent: true },
  disclaimer: TAX_DISCLAIMER,
};

// ───────────────────────── Acceso, rutas y enlaces ─────────────────────────

describe('acceso por rol y plan', () => {
  it('escriben OWNER/ADMIN/ACCOUNTANT; READONLY consulta; los demás no ven; sin plan: candado', () => {
    expect(taxesAccess('OWNER', PRO)).toBe('manage');
    expect(taxesAccess('ADMIN', PRO)).toBe('manage');
    expect(taxesAccess('ACCOUNTANT', PRO)).toBe('manage');
    expect(taxesAccess('READONLY', PRO)).toBe('view');
    expect(taxesAccess('CASHIER', PRO)).toBe('hidden');
    expect(taxesAccess('OWNER', ['bot'])).toBe('locked');
  });

  it('la navegación usa la función `accounting` y las rutas excluyen a otros roles', () => {
    const nav = navItems.find((i) => i.id === 'taxes')!;
    expect(nav.feature).toBe('accounting');
    expect(nav.label).toBe('Impuestos');
    const as = (r: Role): GuardAuth => ({ isAuthenticated: true, onboardingPending: false, hasMerchant: true, hasRole: (...x: Role[]) => x.includes(r) });
    const roles = taxesModule.routes[0]!.meta!.roles as Role[];
    expect(resolveGuard({ meta: { roles }, fullPath: '/impuestos', name: 'taxes' }, as('READONLY'))).toBe(true);
    expect(resolveGuard({ meta: { roles }, fullPath: '/impuestos', name: 'taxes' }, as('SELLER'))).toEqual({ name: 'forbidden' });
  });

  it('las rutas coinciden con los enlaces del API (incluido el pendiente del inicio contable `/impuestos`)', async () => {
    const router = await makeRouter('/impuestos');
    for (const p of ['/impuestos', '/impuestos/configuracion', '/impuestos/iva/2026-B6', '/impuestos/retenciones/2026-12', '/impuestos/retenciones-sufridas?periodo=2026', '/impuestos/certificados', '/impuestos/calendario']) {
      expect(router.resolve(p).matched.length, p).toBeGreaterThan(0);
    }
    expect(router.resolve('/impuestos/iva/2026-B6').name).toBe('taxes-iva');
    expect(router.resolve('/impuestos/retenciones-sufridas').name).toBe('taxes-suffered');
    expect(taxLink('/contabilidad/comprobantes/abc')).toEqual({ name: 'accounting-voucher', params: { id: 'abc' } });
    expect(taxLink('/facturacion/documentos/e1')).toEqual({ name: 'einvoice', params: { id: 'e1' } });
    expect(taxLink('/compras/notas-credito/n1')).toEqual({ name: 'purchase-credit-note', params: { id: 'n1' } });
    expect(taxLink('/impuestos/retenciones-sufridas?periodo=2026')).toEqual({ name: 'taxes-suffered', query: { periodo: '2026' } });
    expect(taxLink('//evil.com/x')).toBeNull();
    expect(taxLink('https://evil.com')).toBeNull();
    // Alias en Contabilidad para el enlace de comprobante que manda el API.
    const acc = accountingModule.routes[0]!.children!.find((c) => c.path === 'comprobantes/:id');
    expect(acc).toBeTruthy();
  });

  it('sin la función en el plan muestra la tarjeta de mejora y no consulta el API', async () => {
    login('OWNER', ['bot']);
    const router = await makeRouter('/impuestos');
    const w = mount(TaxesLayout, { global: { plugins: [router] } });
    await flushPromises();
    expect(w.text()).toContain('Impuestos sin enredos');
    expect(w.text()).toContain('Mejora tu plan');
    expect(http.get).not.toHaveBeenCalled();
  });
});

// ───────────────────────── Inicio ─────────────────────────

describe('inicio de impuestos', () => {
  it('muestra el aviso, las tarjetas por obligación con su estado, vencimientos y avisos', async () => {
    login('OWNER');
    getRoutes({ '/taxes/home': HOME });
    const router = await makeRouter('/impuestos');
    const w = mount(TaxesHomePage, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    expect(w.get('[data-testid="tax-disclaimer"]').text()).toContain('VendeYa no presenta la declaración');
    expect(w.get('[data-testid="tax-disclaimer"]').text()).toContain('portal de la DIAN');
    const iva = w.get('[data-testid="home-card-IVA-2026-B5"]');
    expect(iva.text()).toContain('$59.000 a pagar · vence en 12 días');
    expect(iva.text()).toContain('Pendiente');
    const ret = w.get('[data-testid="home-card-RETENCION-2026-11"]');
    expect(ret.text()).toContain('Presentada');
    expect(ret.text()).toContain('Revisa la conciliación');
    expect(w.get('[data-testid="home-card-SUFFERED-year"]').text()).toContain('$120.000');
    expect(w.get('[data-testid="home-upcoming"]').text()).toContain('Vence en 12 días');
    expect(w.get('[data-testid="home-declarations"]').text()).toContain('Pagada');
    expect(w.get('[data-testid="home-alerts"]').text()).toContain('vence en 10 días');
    // Acciones: presentar el IVA (periodo terminado, pendiente) y pagar la retención (presentada).
    expect(iva.find('[data-testid="home-file"]').exists()).toBe(true);
    expect(ret.find('[data-testid="home-pay"]').exists()).toBe(true);
    w.unmount();
  });

  it('solo lectura no ve botones de presentar ni pagar', async () => {
    login('READONLY');
    getRoutes({ '/taxes/home': HOME });
    const router = await makeRouter('/impuestos');
    const w = mount(TaxesHomePage, { global: { plugins: [router] } });
    await flushPromises();
    expect(w.find('[data-testid="home-file"]').exists()).toBe(false);
    expect(w.find('[data-testid="home-pay"]').exists()).toBe(false);
    expect(w.text()).toContain('Ver detalle');
  });
});

// ───────────────────────── IVA ─────────────────────────

describe('IVA del periodo', () => {
  it('liquidación, detalle por comprobante con enlaces, conciliación y formulario 300', async () => {
    login('OWNER');
    getRoutes({ '/taxes/profile': PROFILE, '/taxes/iva/2026-B5': IVA, '/taxes/declarations/IVA/2026-B5': DECL_PENDING });
    const router = await makeRouter('/impuestos/iva/2026-B5');
    const w = mount(IvaPage, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();

    const liq = w.get('[data-testid="iva-liquidation"]').text();
    expect(liq).toContain('IVA que cobraste en tus ventas');
    expect(liq).toContain('$381.900');
    expect(liq).toContain('IVA que pagaste en tus compras');
    expect(liq).toContain('−$293.800');
    expect(liq).toContain('Retenciones de IVA que te hicieron');
    expect(w.get('[data-testid="iva-result"]').text()).toContain('$59.000');
    expect(w.text()).toContain('VendeYa no presenta la declaración');

    // Drill-down: ventas con enlace al comprobante y al pedido; desglose por tarifa.
    const sale = w.get('[data-testid="iva-item-v1"]');
    const hrefs = sale.findAll('a').map((a) => a.attributes('href'));
    expect(hrefs).toContain('/contabilidad/movimientos/v1');
    expect(hrefs).toContain('/pedidos/o1');
    await sale.get('button').trigger('click');
    expect(sale.text()).toContain('19 %');
    expect(sale.text()).toContain('$2.010.000');
    // Compras: IVA descontable y lo que no se puede descontar.
    (w.vm as unknown as { tab: string }).tab = 'purchases';
    await flushPromises();
    const buy = w.get('[data-testid="iva-item-v2"]');
    expect(buy.text()).toContain('IVA de la compra');
    expect(buy.text()).toContain('$293.800');
    expect(buy.text()).toContain('No se puede descontar');
    expect(buy.findAll('a').map((a) => a.attributes('href'))).toContain('/compras/facturas/p1');

    // Conciliación: explicada, excluidos con cómo arreglarlo, pendientes.
    const rec = w.get('[data-testid="reconciliation"]');
    expect(rec.find('[data-testid="recon-explained"]').exists()).toBe(true);
    expect(rec.text()).toContain('sin soporte válido');
    expect(rec.get('[data-testid="recon-excluded"]').text()).toContain('El proveedor no tiene NIT ni número de factura');
    expect(rec.get('[data-testid="recon-excluded"]').text()).toContain('Cómo arreglarlo');
    expect(rec.get('[data-testid="recon-pending"]').text()).toContain('2 movimientos pendientes');

    // Formulario 300: número + nombre sencillo + valor; las casillas en 0 se ocultan (salvo totales).
    const f = w.get('[data-testid="form-300"]');
    expect(f.get('[data-testid="casilla-88"]').text()).toContain('Total a pagar');
    expect(f.get('[data-testid="casilla-88"]').text()).toContain('$59.000');
    expect(f.get('[data-testid="casilla-59"]').text()).toContain('IVA que cobraste al 19 %');
    expect(f.find('[data-testid="casilla-29"]').exists()).toBe(false);

    // Declaración: el dueño puede registrar la presentación.
    expect(w.find('[data-testid="decl-file"]').exists()).toBe(true);
    w.unmount();
  });

  it('en Modo contador muestra el nombre oficial de cada casilla y todas las casillas', async () => {
    login('ACCOUNTANT');
    getRoutes({ '/taxes/profile': PROFILE, '/taxes/iva/2026-B5': IVA, '/taxes/declarations/IVA/2026-B5': DECL_PENDING, '/accounting/settings': {} });
    const router = await makeRouter('/impuestos/iva/2026-B5');
    const w = mount(IvaPage, { global: { plugins: [router] } });
    await flushPromises();
    const f = w.get('[data-testid="form-300"]');
    expect(f.get('[data-testid="casilla-88"]').text()).toContain('Total saldo a pagar');
    expect(f.get('[data-testid="casilla-29"]').text()).toContain('No lo calcula VendeYa');
    expect(w.get('[data-testid="iva-result"]').text()).toContain('casilla 88');
  });

  it('descarga el borrador en PDF y Excel', async () => {
    login('READONLY');
    getRoutes({ '/taxes/profile': PROFILE, '/taxes/iva/2026-B5': IVA, '/taxes/declarations/IVA/2026-B5': DECL_PENDING });
    vi.mocked(api.get).mockResolvedValue({ data: new Blob(['x']) } as never);
    globalThis.URL.createObjectURL = vi.fn(() => 'blob:x');
    globalThis.URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const router = await makeRouter('/impuestos/iva/2026-B5');
    const w = mount(IvaPage, { global: { plugins: [router] } });
    await flushPromises();
    await w.get('[data-testid="iva-pdf"]').trigger('click');
    await w.get('[data-testid="iva-xlsx"]').trigger('click');
    await flushPromises();
    expect(api.get).toHaveBeenCalledWith('/taxes/iva/2026-B5', { responseType: 'blob', params: { format: 'pdf' } });
    expect(api.get).toHaveBeenCalledWith('/taxes/iva/2026-B5', { responseType: 'blob', params: { format: 'xlsx' } });
    expect(click).toHaveBeenCalledTimes(2);
    click.mockRestore();
    // Solo lectura: sin acciones sobre la declaración.
    expect(w.find('[data-testid="decl-actions"]').exists()).toBe(false);
  });

  it('sin periodo en la ruta abre el periodo actual según la periodicidad del perfil', async () => {
    login('OWNER');
    getRoutes({ '/taxes/profile': { ...PROFILE, periodicity: 'BIMESTRAL' }, '/taxes/iva/': IVA, '/taxes/declarations/': DECL_PENDING });
    const router = await makeRouter('/impuestos/iva');
    mount(IvaPage, { global: { plugins: [router] } });
    await flushPromises();
    expect(router.currentRoute.value.name).toBe('taxes-iva');
    expect(String(router.currentRoute.value.params.period)).toMatch(/^\d{4}-B[1-6]$/);
  });
});

// ───────────────────────── Retención ─────────────────────────

describe('retención en la fuente del mes', () => {
  it('muestra los conceptos, el total y el formulario 350 casilla por casilla', async () => {
    login('OWNER');
    getRoutes({ '/taxes/withholding/2026-11': WH, '/taxes/declarations/RETENCION/2026-11': { ...DECL_PENDING, obligation: 'RETENCION', period: '2026-11' } });
    const router = await makeRouter('/impuestos/retenciones/2026-11');
    const w = mount(WithholdingPage, { global: { plugins: [router] } });
    await flushPromises();
    expect(w.get('[data-testid="wh-concepts"]').text()).toContain('Compras');
    expect(w.get('[data-testid="wh-concepts"]').text()).toContain('$25.000');
    expect(w.get('[data-testid="wh-result"]').text()).toContain('$56.000');
    const f = w.get('[data-testid="form-350"]');
    expect(f.get('[data-testid="casilla-61"]').text()).toContain('Retención por compras');
    expect(f.get('[data-testid="casilla-87"]').text()).toContain('Total a pagar');
    expect(f.get('[data-testid="casilla-87"]').text()).toContain('$56.000');
    expect(w.find('[data-testid="recon-ok"]').exists()).toBe(true);
  });
});

// ───────────────────────── Presentación y pago ─────────────────────────

describe('registrar presentación y pago', () => {
  it('valida y arma los cuerpos del API', () => {
    const f = { formNumber: '12-3', filedAt: '2026-10-15', amountDue: 1.5, saldoAFavor: null, notes: '' };
    const e = fileErrors(f, { periodEnd: '2026-10-31', today: '2026-12-02', obligation: 'IVA' });
    expect(e.formNumber).toMatch(/Solo dígitos/);
    expect(e.filedAt).toMatch(/después de que termina/);
    expect(e.amountDue).toMatch(/pesos enteros/);
    expect(filePayload({ formNumber: ' 3001234567 ', filedAt: '2026-12-01', amountDue: 59_000, saldoAFavor: 0, notes: '' }, 'RETENCION')).toEqual({ formNumber: '3001234567', filedAt: '2026-12-01', amountDue: 59_000 });
    expect(payPayload({ paidAt: '2026-12-02', interest: 3_000, method: 'TRANSFER', fromAccountId: null, reference: ' 490-1 ' }, 59_000)).toEqual({ paidAt: '2026-12-02', amount: 62_000, interest: 3_000, method: 'TRANSFER', reference: '490-1' });
    expect(payPayload({ paidAt: '2026-12-02', interest: 0, method: 'CASH', fromAccountId: 'acc-1', reference: '' }, 59_000)).toEqual({ paidAt: '2026-12-02', amount: 59_000, fromAccountId: 'acc-1' });
    expect(payErrors({ paidAt: '2026-11-01', interest: null, method: 'CASH', fromAccountId: null, reference: '' }, { amountDue: 10, filedAt: '2026-11-20' }).paidAt).toMatch(/antes de la presentación/);
  });

  it('presentación: envía el número, la fecha y el valor, sube el PDF y enlaza el comprobante creado', async () => {
    login('OWNER');
    const router = await makeRouter('/impuestos');
    vi.mocked(http.post).mockResolvedValue({ id: 'd9', obligation: 'IVA', period: '2026-B5', status: 'FILED', formNumber: '3001234567', amountDue: 60_000, settlementVoucher: { id: 'vc9', number: 'NC-000004', link: '/contabilidad/comprobantes/vc9' }, posting: { status: 'POSTED' } } as never);
    vi.mocked(api.post).mockResolvedValue({ data: { id: 'd9', obligation: 'IVA', period: '2026-B5', status: 'FILED', attachments: [{ id: 'f1', name: 'f300.pdf', kind: 'FORM', contentType: 'application/pdf', uploadedAt: '2026-12-02' }] } } as never);
    const w = mount(FileDeclarationDialog, {
      props: { open: true, obligation: 'IVA', period: '2026-B5', periodEnd: '2026-10-31', draftAmountDue: 59_000, draftSaldoAFavor: 0, reteIvaPeriods: ['2026-B5'] },
      attachTo: document.body,
      global: { plugins: [router] },
    });
    await flushPromises();
    typeIn('#tax-file-number', '3001234567');
    typeIn('#tax-file-amount', '60000');
    await flushPromises();
    expect($('[role="status"]')?.textContent).toContain('distintos al borrador');
    const file = new File(['%PDF'], 'f300.pdf', { type: 'application/pdf' });
    const input = $('[data-testid="file-input"]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [file] });
    input.dispatchEvent(new Event('change'));
    await flushPromises();
    expect($('[data-testid="file-attachment"]')?.textContent).toContain('f300.pdf');
    $('#tax-file-form')!.dispatchEvent(new Event('submit'));
    await flushPromises();
    expect(http.post).toHaveBeenCalledWith('/taxes/declarations/IVA/2026-B5/file', { formNumber: '3001234567', filedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), amountDue: 60_000, saldoAFavor: 0, reteIvaPeriods: ['2026-B5'] });
    const [url, fd] = vi.mocked(api.post).mock.calls[0]! as [string, FormData];
    expect(url).toBe('/taxes/declarations/IVA/2026-B5/attachments');
    expect(fd.get('kind')).toBe('FORM');
    expect(($('[data-testid="file-voucher"]') as HTMLElement).textContent).toContain('NC-000004');
    expect($('[data-testid="file-voucher"] a')?.getAttribute('href')).toBe('/contabilidad/movimientos/vc9');
    expect(w.emitted('filed')).toBeTruthy();
    w.unmount();
  });

  it('presentación: no deja enviar sin número de formulario', async () => {
    login('OWNER');
    const router = await makeRouter('/impuestos');
    const w = mount(FileDeclarationDialog, { props: { open: true, obligation: 'RETENCION', period: '2026-11', periodEnd: '2026-11-30', draftAmountDue: 56_000 }, attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    $('#tax-file-form')!.dispatchEvent(new Event('submit'));
    await flushPromises();
    expect(document.body.textContent).toContain('Escribe el número del formulario');
    expect(http.post).not.toHaveBeenCalled();
    w.unmount();
  });

  it('pago: suma los intereses, envía el medio y muestra el egreso creado', async () => {
    login('OWNER');
    const router = await makeRouter('/impuestos');
    vi.mocked(http.post).mockResolvedValue({ id: 'd9', obligation: 'RETENCION', period: '2026-11', status: 'PAID', paidAmount: 58_000, paymentVoucher: { id: 'eg1', number: 'CE-000007', link: '/contabilidad/comprobantes/eg1' }, posting: { status: 'POSTED' } } as never);
    const w = mount(PayDeclarationDialog, { props: { open: true, obligation: 'RETENCION', period: '2026-11', amountDue: 56_000, filedAt: '2026-12-01' }, attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    typeIn('#tax-pay-interest', '2000');
    typeIn('#tax-pay-ref', '4900001');
    await flushPromises();
    expect($('[data-testid="pay-total"]')?.textContent).toContain('$58.000');
    $('#tax-pay-form')!.dispatchEvent(new Event('submit'));
    await flushPromises();
    expect(http.post).toHaveBeenCalledWith('/taxes/declarations/RETENCION/2026-11/pay', { paidAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), amount: 58_000, interest: 2_000, method: 'TRANSFER', reference: '4900001' });
    expect($('[data-testid="pay-voucher"]')?.textContent).toContain('CE-000007');
    w.unmount();
  });
});

// ───────────────────────── Certificados ─────────────────────────

describe('certificados de retención', () => {
  const LIST = [{ thirdPartyId: '11111111-1111-4111-8111-111111111111', name: 'Arroz SA', document: 'NIT 800100200', email: 'ventas@arroz.co', total: 25_000 }];
  const LOG = [{ thirdPartyId: LIST[0]!.thirdPartyId, kind: 'RETEFUENTE', period: '2025', action: 'AUTO_EMAIL', sentTo: 'ventas@arroz.co', total: 25_000, createdAt: '2026-01-10T12:00:00Z' }];

  it('envía por correo con confirmación (al correo editado) y muestra el historial con los automáticos', async () => {
    login('OWNER');
    getRoutes({ '/taxes/certificates/log': LOG, '/taxes/certificates': LIST });
    vi.mocked(http.post).mockResolvedValue({ sent: true, to: 'conta@arroz.co', total: 25_000, kind: 'RETEFUENTE', period: '2026' } as never);
    const router = await makeRouter('/impuestos/certificados?tipo=RETEFUENTE&periodo=2026');
    const w = mount(CertificatesPage, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    expect(http.get).toHaveBeenCalledWith('/taxes/certificates', { params: { kind: 'RETEFUENTE', period: '2026' } });
    expect(w.get('[data-testid="cert-list"]').text()).toContain('Arroz SA');
    expect(w.get('[data-testid="cert-log"]').text()).toContain('Enviado automáticamente');

    await w.get('[data-testid="cert-send"]').trigger('click');
    await flushPromises();
    expect(document.body.textContent).toContain('Vamos a enviarle a Arroz SA');
    expect(($('[data-testid="cert-send-to"]') as HTMLInputElement).value).toBe('ventas@arroz.co');
    expect(http.post).not.toHaveBeenCalled();
    typeIn('[data-testid="cert-send-to"]', 'conta@arroz.co');
    $('#tax-cert-send')!.dispatchEvent(new Event('submit'));
    await flushPromises();
    expect(http.post).toHaveBeenCalledWith('/taxes/certificates/send', { thirdPartyId: LIST[0]!.thirdPartyId, kind: 'RETEFUENTE', period: '2026', to: 'conta@arroz.co' });
    w.unmount();
  });

  it('vista previa con los datos faltantes; solo lectura no puede enviar', async () => {
    login('READONLY');
    getRoutes({
      '/taxes/certificates/log': [],
      [`/taxes/certificates/${LIST[0]!.thirdPartyId}`]: { kind: 'RETEIVA', period: '2026-B5', periodLabel: 'septiembre-octubre de 2026', year: 2026, issuedAt: '2026-12-02T10:00:00Z', agent: { name: 'Moda SAS', nit: '900123456', dv: 8 }, withheld: { id: 'x', name: 'Arroz SA', docType: 'NIT', docNumber: '800100200' }, concepts: [{ concept: 'RETEIVA', label: 'Retención de IVA', base: 209_000, rate: 15, amount: 31_350 }], lines: [], total: 31_350, missing: ['Dirección del agente retenedor'], signatureNote: 'Se expide sin firma autógrafa.' },
      '/taxes/certificates': LIST,
    });
    const router = await makeRouter('/impuestos/certificados?tipo=RETEIVA&periodo=2026-B5');
    const w = mount(CertificatesPage, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    expect(w.find('[data-testid="cert-send"]').exists()).toBe(false);
    await w.get('[data-testid="cert-preview"]').trigger('click');
    await flushPromises();
    const content = $('[data-testid="cert-content"]')!.textContent!;
    expect(content).toContain('Dirección del agente retenedor');
    expect(content).toContain('$31.350');
    expect(content).toContain('15 %');
    expect(document.body.textContent).not.toContain('Enviar por correo');
    w.unmount();
  });
});

// ───────────────────────── Perfil y periodicidad ─────────────────────────

describe('perfil tributario y periodicidad', () => {
  it('muestra la sugerencia con su explicación y confirma con motivo si difiere', async () => {
    login('ACCOUNTANT');
    getRoutes({ '/taxes/profile': PROFILE, '/accounting/settings': {} });
    vi.mocked(http.post).mockResolvedValue({ ...PROFILE, periodicity: 'BIMESTRAL', periodicityConfirmed: true } as never);
    const router = await makeRouter('/impuestos/configuracion');
    const w = mount(TaxProfilePage, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    const s = w.get('[data-testid="periodicity-suggestion"]').text();
    expect(s).toContain('Te sugerimos: Cada cuatro meses');
    expect(s).toContain('$800.000.000');
    expect(s).toContain('$4.581.508.000');
    expect(s).toContain('92.000 UVT');
    expect(w.text()).toContain('tomado de Facturación electrónica');

    await w.get('[data-testid="periodicity-BIMESTRAL"]').setValue(true);
    await w.get('#tax-periodicity-form').trigger('submit');
    await flushPromises();
    expect(w.text()).toContain('por qué eliges una periodicidad distinta');
    expect(w.text()).toContain('Confirma que lo revisaste con tu contador');
    expect(http.post).not.toHaveBeenCalled();

    await w.get('#tax-reason').setValue('Somos responsables del art. 477');
    await w.get('#tax-reviewed').setValue(true);
    await w.get('#tax-periodicity-form').trigger('submit');
    await flushPromises();
    expect(http.post).toHaveBeenCalledWith('/taxes/profile/periodicity', { periodicity: 'BIMESTRAL', year: 2026, reason: 'Somos responsables del art. 477' });
    expect(w.get('[data-testid="periodicity-confirmed"]').text()).toContain('Cada dos meses');
    w.unmount();
  });

  it('si la contabilidad no tiene el año completo pide los ingresos y recalcula la sugerencia', async () => {
    login('OWNER');
    getRoutes({ '/taxes/profile': { ...PROFILE, suggestion: { ...PROFILE.suggestion, incomeComplete: false, grossIncome: 0 } } });
    vi.mocked(http.post).mockResolvedValue(PROFILE as never);
    const router = await makeRouter('/impuestos/configuracion');
    const w = mount(TaxProfilePage, { global: { plugins: [router] } });
    await flushPromises();
    expect(w.find('[data-testid="periodicity-incomplete"]').exists()).toBe(true);
    await w.get('[data-testid="periodicity-income"]').setValue('5000000000');
    await flushPromises();
    expect(w.get('[data-testid="periodicity-suggestion"]').text()).toContain('Cada dos meses');
    await w.get('[data-testid="periodicity-BIMESTRAL"]').setValue(true);
    await w.get('#tax-reviewed').setValue(true);
    await w.get('#tax-periodicity-form').trigger('submit');
    await flushPromises();
    expect(http.post).toHaveBeenCalledWith('/taxes/profile/periodicity', { periodicity: 'BIMESTRAL', year: 2026, previousYearGrossIncome: 5_000_000_000 });
  });

  it('guarda los datos del negocio y solo lectura no puede editar', async () => {
    login('OWNER');
    getRoutes({ '/taxes/profile': PROFILE });
    vi.mocked(http.put).mockResolvedValue(PROFILE as never);
    const router = await makeRouter('/impuestos/configuracion');
    const w = mount(TaxProfilePage, { global: { plugins: [router] } });
    await flushPromises();
    await w.get('[data-testid="profile-nit"]').setValue('900.123');
    await w.get('#tax-profile-form').trigger('submit');
    expect(w.text()).toContain('Solo dígitos');
    await w.get('[data-testid="profile-nit"]').setValue('900123456');
    await w.get('#tax-profile-form').trigger('submit');
    await flushPromises();
    expect(http.put).toHaveBeenCalledWith('/taxes/profile', { personType: 'JURIDICA', nit: '900123456', granContribuyente: false, responsableIva: true, notifyEmails: [], autoCertificates: true });

    setActivePinia(createPinia());
    login('READONLY');
    const r = mount(TaxProfilePage, { global: { plugins: [router] } });
    await flushPromises();
    expect(r.find('[data-testid="profile-save"]').exists()).toBe(false);
    expect(r.find('[data-testid="periodicity-confirm"]').exists()).toBe(false);
    expect(r.text()).toContain('solo lectura');
  });
});

describe('formulario como datos', () => {
  it('agrupa por sección y oculta las casillas en 0 salvo los totales', () => {
    const s = casillaSections({ ...F300, casillas: [...F300.casillas, { number: 93, section: 'Control de saldos a favor', label: 'Total saldo a favor a imputar', value: 0 }] }, false);
    const numbers = s.flatMap((x) => x.casillas.map((c) => c.number));
    expect(numbers).toEqual([28, 59, 85, 88, 93]);
    expect(casillaSections(F300, true).flatMap((x) => x.casillas)).toHaveLength(5);
  });
});
