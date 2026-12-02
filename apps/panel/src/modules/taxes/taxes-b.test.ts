import { TAX_DISCLAIMER, type PlanFeature, type Role } from '@vendeya/shared';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import type { MeResponse } from '@/lib/types';
import { useAuthStore } from '@/stores/auth';

vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn() },
  CSRF_HEADER: {},
  configureApi: vi.fn(),
  http: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

import { api, http } from '@/lib/api';
import { filePayload, obligationRoute, taxLink, type CalendarView, type TaxHome } from './api';
import { establishmentPayload, emptyEstablishmentForm, profileBPayload, type EstablishmentsView, type IcaLiquidation, type IncLiquidation, type ReteIcaLiquidation, type SimpleAnticipo, type TaxProfileB } from './api-b';
import EstablishmentsCard from './components/EstablishmentsCard.vue';
import FileDeclarationDialog from './components/FileDeclarationDialog.vue';
import TaxProfileBCard from './components/TaxProfileBCard.vue';
import BagsPage from './pages/BagsPage.vue';
import CalendarPage from './pages/CalendarPage.vue';
import IcaPage from './pages/IcaPage.vue';
import IncPage from './pages/IncPage.vue';
import ReteIcaPage from './pages/ReteIcaPage.vue';
import SimplePage from './pages/SimplePage.vue';
import TaxesHomePage from './pages/TaxesHomePage.vue';
import TaxesLayout from './TaxesLayout.vue';
import { taxesModule } from './routes';
import { useTaxesStore } from './store';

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
/** Elige la opción de un <Select> (por su texto). */
function pick(sel: string, text: string) {
  const el = $(sel) as HTMLSelectElement;
  el.selectedIndex = [...el.options].findIndex((o) => o.textContent?.includes(text));
  el.dispatchEvent(new Event('change'));
}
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

const PB: TaxProfileB = {
  year: 2026,
  taxRegime: 'ORDINARIO',
  simpleGroup: null,
  incResponsible: true,
  incResponsibleConfirmed: false,
  incFranchise: false,
  plasticBagsEnabled: true,
  sellsIncProducts: true,
  prevYearIncome: { year: 2025, amount: 300_000_000, complete: true, source: 'ACCOUNTING' },
  incSuggestion: { responsible: true, reason: 'Eres persona jurídica y vendes comidas y bebidas: eres responsable del impuesto al consumo.', thresholdPesos: 174_296_500, thresholdUvt: 3500 },
  simple: { exemptFromAnticipos: false, exemptUpToUvt: 3500, thresholdPesos: 174_296_500 },
  bagRate: { year: 2026, rate: 73, verified: true, source: 'Circular DIAN 000005 de 2025' },
  notices: [],
};
const PB_SIMPLE: TaxProfileB = { ...PB, taxRegime: 'SIMPLE', simpleGroup: '3', simpleGroupLabel: 'Expendio de comidas y bebidas, y transporte', notices: ['En el Régimen SIMPLE no presentas el formulario 350.'] };

const EST: EstablishmentsView = {
  year: 2026,
  attribution: 'Cómo se atribuyen los ingresos: por sede.',
  municipalities: [
    { code: '11001', name: 'Bogotá D.C.', department: 'Bogotá D.C.' },
    { code: '05001', name: 'Medellín', department: 'Antioquia' },
    { code: '08001', name: 'Barranquilla', department: 'Atlántico' },
    { code: '76001', name: 'Cali', department: 'Valle del Cauca' },
  ],
  unassignedLocations: [{ id: '99999999-9999-4999-8999-999999999999', name: 'Sede Norte', city: 'Barranquilla', suggestedCityCode: '08001' }],
  establishments: [
    {
      id: 'e1',
      locationId: 'l1',
      location: { id: 'l1', name: 'Principal', city: 'Bogotá' },
      name: 'Tienda Chapinero',
      cityCode: '11001',
      cityName: 'Bogotá D.C.',
      cityLoaded: true,
      cityVerified: true,
      ciiu: '4771',
      activityLabel: 'Comercio al por menor de prendas de vestir',
      icaGroup: null,
      isMain: true,
      hasAvisos: true,
      bomberil: null,
      active: true,
      rate: { perMil: 11.04, code: '4771', label: 'Comercio al por menor', residual: false, verified: false, source: 'Acuerdo 65 de 2002', note: null },
      rateMessage: null,
      icaRegime: null,
      icaPeriodicity: null,
      confirmed: false,
      confirmedAt: null,
      suggestion: { regime: 'COMUN', periodicity: 'BIMESTRAL', files: true, reason: 'Tu impuesto del año anterior supera 391 UVT: declaras cada dos meses.', verified: true },
      effective: { regime: 'COMUN', periodicity: 'BIMESTRAL', files: true },
    },
    {
      id: 'e2',
      locationId: 'l2',
      location: { id: 'l2', name: 'Cali Sur', city: 'Cali' },
      name: 'Tienda Cali',
      cityCode: '76001',
      cityName: 'Cali',
      cityLoaded: true,
      cityVerified: false,
      ciiu: '4771',
      activityLabel: null,
      icaGroup: null,
      isMain: false,
      hasAvisos: false,
      bomberil: null,
      active: true,
      rate: null,
      rateMessage: 'No encontramos la tarifa de esa actividad en la ciudad.',
      icaRegime: 'COMUN',
      icaPeriodicity: 'ANUAL',
      confirmed: true,
      confirmedAt: '2026-11-01T00:00:00Z',
      suggestion: { regime: 'COMUN', periodicity: 'ANUAL', files: true, reason: '', verified: false },
      effective: { regime: 'COMUN', periodicity: 'ANUAL', files: true },
    },
    {
      id: 'e3',
      locationId: 'l3',
      location: { id: 'l3', name: 'Puerto', city: 'Barranquilla' },
      name: 'Tienda Barranquilla',
      cityCode: '08001',
      cityName: 'Barranquilla',
      cityLoaded: false,
      cityVerified: false,
      ciiu: null,
      activityLabel: null,
      icaGroup: null,
      isMain: false,
      hasAvisos: false,
      bomberil: null,
      active: true,
      rate: null,
      rateMessage: 'Aún no tenemos cargadas las tarifas de ICA de esta ciudad para ese año.',
      icaRegime: null,
      icaPeriodicity: null,
      confirmed: false,
      confirmedAt: null,
      suggestion: { regime: 'COMUN', periodicity: 'ANUAL', files: true, reason: 'Ciudad sin investigar.', verified: false },
      effective: { regime: 'COMUN', periodicity: 'ANUAL', files: true },
    },
  ],
};

const ICA: IcaLiquidation = {
  obligation: 'ICA',
  jurisdiction: '11001',
  jurisdictionName: 'Bogotá D.C.',
  period: '2026-B5',
  label: 'septiembre-octubre de 2026',
  from: '2026-09-01',
  to: '2026-10-31',
  periodicity: 'BIMESTRAL',
  matchesProfile: true,
  regime: { key: 'COMUN', files: true, confirmed: false, suggestion: EST.establishments[0]!.suggestion },
  required: true,
  ended: true,
  estimated: false,
  dueDate: null,
  dueDateVerified: false,
  calendarMessage: 'Aún no está cargado el calendario de esta ciudad: carga las fechas o revísalas en la Secretaría de Hacienda del municipio.',
  city: { loaded: true, verified: true, source: 'SISJUR', notes: null },
  totals: { base: 10_000_000, ica: 110_400, avisos: 16_560, bomberil: 0, totalCargo: 126_960, retenciones: 20_000, previousBalance: 0, toPay: 106_960, saldoAFavor: 0 },
  result: { toPay: 107_000, saldoAFavor: 0 },
  values: {},
  bomberil: { pct: null, applies: false },
  establishments: [{ establishmentId: 'e1', name: 'Tienda Chapinero', locationId: 'l1', ciiu: '4771', isMain: true, avisos: true, income: 10_500_000, returns: 500_000, base: 10_000_000, rate: { perMil: 11.04, code: '4771', label: 'Comercio al por menor', residual: false, verified: false, source: 'Acuerdo 65 de 2002' } }],
  attribution: { explanation: 'Los ingresos de cada sede van a la ciudad de su establecimiento.', unassignedIncome: 1_200_000, notAttributed: 0 },
  reteIcaSuffered: [{ thirdPartyId: 'c1', amount: 20_000 }],
  previousBalance: { period: '2026-B4', amount: 0, source: 'NONE' },
  form: {
    form: 'ICA',
    name: 'Declaración de ICA (genérica)',
    note: 'Diseño genérico: pásalo al formulario oficial de la ciudad.',
    verified: false,
    rounding: 1000,
    casillas: [
      { number: 13, section: 'Base gravable', label: 'Ingresos gravables', value: 10_000_000 },
      { number: 20, section: 'Liquidación', label: 'Impuesto de industria y comercio', value: 110_000 },
      { number: 40, section: 'Pago', label: 'Saldo a pagar', value: 107_000 },
    ],
  },
  messages: ['$1.200.000 de ingresos sin sede (o de sedes sin establecimiento) se asignaron al establecimiento principal.'],
  declaration: null,
  disclaimer: TAX_DISCLAIMER,
};

const RETEICA: ReteIcaLiquidation = {
  obligation: 'RETEICA',
  jurisdiction: '05001',
  jurisdictionName: 'Medellín',
  period: '2026-B5',
  label: 'septiembre-octubre de 2026',
  from: '2026-09-01',
  to: '2026-10-31',
  periodicity: 'BIMESTRAL',
  agent: true,
  required: true,
  ended: true,
  estimated: false,
  dueDate: '2026-11-20',
  calendarMessage: null,
  rule: { ok: false, message: 'En Medellín la ReteICA es 1,8 por mil: Compras usa 4 por mil.', suggestedPerMil: 1.8, mode: 'FLAT', flatPerMil: 1.8, minBaseUvt: 15, agents: 'Personas jurídicas', verified: true, source: 'Acuerdo 093 de 2023', merchantPerMil: 4 },
  totals: { base: 1_000_000, practiced: 4_000, annulled: 0, total: 4_000 },
  result: { toPay: 4_000 },
  values: {},
  details: [{ kind: 'RETEICA', label: 'ReteICA', base: 1_000_000, rate: 0.4, amount: 4_000, voucherId: 'v9', voucher: 'CP-000009', date: '2026-09-12', thirdPartyId: 't1', thirdPartyName: 'Proveedor Uno', links: { voucher: '/contabilidad/comprobantes/v9' } }],
  liabilities: [],
  reconciliation: { ledger: 4_000, liquidation: 4_000, unexplained: 0, balanced: true },
  form: null,
  messages: [],
  declaration: null,
  disclaimer: TAX_DISCLAIMER,
};

const INC: IncLiquidation = {
  obligation: 'INC',
  period: '2026-B5',
  label: 'septiembre-octubre de 2026',
  from: '2026-09-01',
  to: '2026-10-31',
  responsible: true,
  plasticBagsEnabled: true,
  taxRegime: 'ORDINARIO',
  required: true,
  ended: true,
  estimated: false,
  dueDate: '2026-11-11',
  totals: { base: 1_000_000, inc: 80_000, incLedger: 80_000, bags: 12, bagRate: 73, bagsTax: 876, bagsComputed: 876, total: 80_876 },
  result: { toPay: 81_000 },
  values: {},
  form: {
    form: '310',
    version: '2019',
    rounding: 1000,
    verified: true,
    casillas: [
      { number: 27, section: 'Base', label: 'Servicio de restaurante', value: 1_000_000 },
      { number: 34, section: 'Impuesto', label: 'Servicio de restaurante 8 %', value: 80_000 },
      { number: 40, section: 'Bolsas', label: 'Cantidad de bolsas tarifa plena', value: 12 },
      { number: 45, section: 'Bolsas', label: 'Impuesto bolsas tarifa plena', value: 1_000 },
      { number: 52, section: 'Pago', label: 'Total saldo a pagar', value: 81_000 },
    ],
  },
  details: [
    { voucherId: 'v1', voucher: 'V-000100', date: '2026-09-03', description: 'Venta POS C1-000010', inc: 8_000, bagsTax: 219, base: 100_000, bags: 3, links: { voucher: '/contabilidad/comprobantes/v1', source: '/pedidos/o1' } },
    { voucherId: 'v2', voucher: 'V-000101', date: '2026-09-04', description: 'Pedido #2001', inc: 0, bagsTax: 657, base: 0, bags: 9, links: { voucher: '/contabilidad/comprobantes/v2' } },
  ],
  reconciliation: { ledger: { inc: 80_000, bags: 876 }, liquidation: { inc: 80_000, bags: 876 }, documentDifferences: [], balanced: true },
  messages: [],
  declaration: null,
  disclaimer: TAX_DISCLAIMER,
};

const ANTICIPO: SimpleAnticipo = {
  obligation: 'SIMPLE_ANTICIPO',
  period: '2026-B5',
  label: 'septiembre-octubre de 2026',
  from: '2026-09-01',
  to: '2026-10-31',
  taxRegime: 'SIMPLE',
  group: '3',
  groupLabel: 'Expendio de comidas y bebidas, y transporte',
  exempt: false,
  required: true,
  ended: true,
  estimated: false,
  dueDate: '2026-11-25',
  totals: { income: 40_000_000, incomeUvt: 803.23, uvt: 49_799, ratePct: 3.4, range: { fromUvt: 0, toUvt: 1000, verified: true }, simple: 1_360_000, icaTotal: 200_000, national: 1_160_000, inc: 320_000, total: 1_680_000 },
  ica: [{ cityCode: '11001', name: 'Bogotá D.C.', income: 40_000_000, perMil: 5, amount: 200_000 }],
  result: { toPay: 1_680_000 },
  values: {},
  form: { form: '2593', version: '2024', verified: false, rounding: 1000, casillas: [{ number: 30, section: 'Pago', label: 'Valor a pagar', value: 1_680_000 }] },
  messages: [],
  declaration: null,
  disclaimer: TAX_DISCLAIMER,
};

const HOME_B: TaxHome = {
  disclaimer: TAX_DISCLAIMER,
  profile: { nit: '900123456', dv: 8, name: 'Moda SAS', personType: 'JURIDICA', periodicity: 'BIMESTRAL', periodicityConfirmed: true },
  setup: [],
  setupB: [{ kind: 'CITY_NOT_LOADED', message: 'Barranquilla aún no tiene cargadas sus tarifas de ICA.', action: { label: 'Ver establecimientos', to: '/impuestos/configuracion' } }],
  regime: 'ORDINARIO',
  cards: [
    { kind: 'ICA', period: '2026-B5', periodLabel: 'septiembre-octubre de 2026', jurisdiction: '11001', jurisdictionName: 'Bogotá D.C.', title: 'ICA de Bogotá D.C.', text: '$107.000 a pagar', amount: 107_000, estimated: false, dueDate: null, daysLeft: null, status: 'PENDING', warnings: [], link: '/impuestos/ica/11001/2026-B5' },
    { kind: 'INC', period: '2026-B5', periodLabel: 'septiembre-octubre de 2026', bags: 12, title: 'Impuesto al consumo de este bimestre', text: '$81.000 a pagar', amount: 81_000, dueDate: '2026-11-11', daysLeft: -21, status: 'FILED', link: '/impuestos/consumo/2026-B5' },
  ],
  upcoming: [{ obligation: 'ICA', form: 'ICA', jurisdiction: '11001', jurisdictionName: 'Bogotá D.C.', period: '2026-B6', periodLabel: 'noviembre-diciembre de 2026', dueDate: '2027-01-20', daysLeft: 49, status: 'PENDING', link: '/impuestos/ica/11001/2026-B6' }],
  declarations: [{ id: 'd1', obligation: 'RETEICA', jurisdiction: '05001', jurisdictionName: 'Medellín', period: '2026-B4', status: 'PAID', amountDue: 4_000, link: '/impuestos/reteica/05001/2026-B4' }],
  alerts: [],
};

// ───────────────────────── Rutas, enlaces y navegación ─────────────────────────

describe('parte B: rutas y enlaces del API', () => {
  it('las rutas coinciden con los enlaces (ICA/ReteICA con municipio, consumo, bolsas, SIMPLE)', async () => {
    const router = await makeRouter('/impuestos');
    expect(router.resolve('/impuestos/ica/11001/2026-B6').name).toBe('taxes-ica');
    expect(router.resolve('/impuestos/ica/11001/2026').params).toMatchObject({ cityCode: '11001', period: '2026' });
    expect(router.resolve('/impuestos/reteica/05001/2026-B5').name).toBe('taxes-reteica');
    expect(router.resolve('/impuestos/consumo/2026-B5').name).toBe('taxes-inc');
    expect(router.resolve('/impuestos/bolsas').name).toBe('taxes-bags');
    expect(router.resolve('/impuestos/simple/2026').name).toBe('taxes-simple');
    expect(taxLink('/impuestos/ica/11001/2026-B6')).toEqual({ name: 'taxes-ica', params: { cityCode: '11001', period: '2026-B6' } });
    expect(taxLink('/impuestos/reteica/05001/2026-B5')).toEqual({ name: 'taxes-reteica', params: { cityCode: '05001', period: '2026-B5' } });
    expect(taxLink('/impuestos/consumo/2026-B5')).toEqual({ name: 'taxes-inc', params: { period: '2026-B5' } });
    expect(taxLink('/impuestos/simple/2026')).toEqual({ name: 'taxes-simple', params: { period: '2026' } });
    expect(taxLink('/impuestos/iva/2026')).toEqual({ name: 'taxes-iva', params: { period: '2026' } });
    expect(obligationRoute('ICA', '2026-B5', '11001')).toEqual({ name: 'taxes-ica', params: { cityCode: '11001', period: '2026-B5' } });
    expect(obligationRoute('SIMPLE_ANUAL', '2026')).toEqual({ name: 'taxes-simple', params: { period: '2026' } });
  });

  it('con SIMPLE la navegación muestra el SIMPLE y oculta retenciones e ICA; en el ordinario, al revés', async () => {
    login('OWNER');
    getRoutes({ '/taxes/profile/b': PB_SIMPLE, '/taxes/profile': {}, '/taxes/home': HOME_B });
    let router = await makeRouter('/impuestos/calendario');
    let w = mount(TaxesLayout, { global: { plugins: [router] } });
    await flushPromises();
    const nav = () => w.get('nav').text();
    expect(nav()).toContain('Régimen SIMPLE');
    expect(nav()).not.toContain('Retenciones del mes');
    expect(nav()).not.toContain('ICA por ciudad');
    expect(nav()).toContain('ReteICA');
    expect(nav()).toContain('Bolsas plásticas');
    w.unmount();

    setActivePinia(createPinia());
    login('OWNER');
    getRoutes({ '/taxes/profile/b': { ...PB, plasticBagsEnabled: false, incResponsible: false }, '/taxes/profile': {}, '/taxes/calendar': { obligations: [] } });
    router = await makeRouter('/impuestos/calendario');
    w = mount(TaxesLayout, { global: { plugins: [router] } });
    await flushPromises();
    expect(nav()).not.toContain('Régimen SIMPLE');
    expect(nav()).toContain('Retenciones del mes');
    expect(nav()).toContain('ICA por ciudad');
    expect(nav()).not.toContain('Bolsas plásticas');
    expect(nav()).not.toContain('Impuesto al consumo');
  });

  it('sin la función del plan no consulta el perfil parte B', async () => {
    login('OWNER', ['bot']);
    const router = await makeRouter('/impuestos');
    mount(TaxesLayout, { global: { plugins: [router] } });
    await flushPromises();
    expect(http.get).not.toHaveBeenCalled();
  });
});

// ───────────────────────── Perfil parte B y establecimientos ─────────────────────────

describe('perfil parte B: régimen, impuesto al consumo, bolsas', () => {
  it('SIMPLE exige el grupo, explica lo que no se presenta y envía el cuerpo del API', async () => {
    login('ACCOUNTANT');
    getRoutes({ '/taxes/profile/b': PB });
    vi.mocked(http.put).mockResolvedValue({ ...PB_SIMPLE, simpleGroup: '1' } as never);
    const router = await makeRouter('/impuestos/configuracion');
    const w = mount(TaxProfileBCard, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    expect(w.get('[data-testid="inc-suggestion"]').text()).toContain('3.500 UVT');
    expect(w.get('[data-testid="bag-rate"]').text()).toContain('$73');
    expect(w.find('[data-testid="unverified"]').exists()).toBe(false);

    await w.get('[data-testid="regime-SIMPLE"]').setValue(true);
    expect(w.get('[data-testid="simple-hidden"]').text()).toContain('formulario 350');
    await w.get('#tax-profile-b-form').trigger('submit');
    await flushPromises();
    expect(w.text()).toContain('Elige la actividad del SIMPLE');
    expect(http.put).not.toHaveBeenCalled();

    pick('[data-testid="simple-group"]', 'Grupo 1');
    pick('[data-testid="inc-responsible"]', 'No soy responsable');
    await flushPromises();
    await w.get('#tax-profile-b-form').trigger('submit');
    await flushPromises();
    expect(http.put).toHaveBeenCalledWith('/taxes/profile/b', { taxRegime: 'SIMPLE', simpleGroup: '1', incResponsible: false, incFranchise: false, plasticBagsEnabled: true });
    expect(useTaxesStore().isSimple).toBe(true);
    w.unmount();
  });

  it('marca la tarifa de bolsas sin verificar y solo lectura no puede guardar', async () => {
    login('READONLY');
    getRoutes({ '/taxes/profile/b': { ...PB, bagRate: { year: 2025, rate: 70, verified: false, source: 'Circular 000006 [INCIERTO]' } } });
    const router = await makeRouter('/impuestos/configuracion');
    const w = mount(TaxProfileBCard, { global: { plugins: [router] } });
    await flushPromises();
    expect(w.get('[data-testid="bag-rate"]').text()).toContain('Por validar con tu contador');
    expect(w.find('[data-testid="profile-b-save"]').exists()).toBe(false);
    expect(w.get('[data-testid="regime-SIMPLE"]').attributes('disabled')).toBeDefined();
  });

  it('arma el cuerpo con los ingresos del año anterior que escribe el contador', () => {
    expect(profileBPayload({ taxRegime: 'ORDINARIO', simpleGroup: '2', incResponsible: null, incFranchise: true, plasticBagsEnabled: false, prevYearIncome: 150_000_000 }, 2025)).toEqual({
      taxRegime: 'ORDINARIO',
      simpleGroup: null,
      incResponsible: null,
      incFranchise: true,
      plasticBagsEnabled: false,
      prevYearIncome: { year: 2025, amount: 150_000_000 },
    });
  });
});

describe('establecimientos (sede → ciudad, actividad, régimen de ICA)', () => {
  it('muestra ciudades sin investigar y por validar, tarifas sin verificar y el régimen sugerido o confirmado', async () => {
    login('OWNER');
    getRoutes({ '/taxes/establishments': EST });
    const router = await makeRouter('/impuestos/configuracion');
    const w = mount(EstablishmentsCard, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    expect(w.get('[data-testid="est-attribution"]').text()).toContain('va al establecimiento principal');
    const bog = w.get('[data-testid="est-e1"]').text();
    expect(bog).toContain('Principal');
    expect(bog).toContain('11,04 por mil');
    expect(bog).toContain('Por validar con tu contador');
    expect(bog).toContain('Sugerido · por confirmar');
    expect(w.get('[data-testid="est-e2"]').text()).toContain('Ciudad por validar con tu contador');
    expect(w.get('[data-testid="est-e2"]').text()).toContain('Confirmado por tu contador');
    expect(w.get('[data-testid="est-e3"]').text()).toContain('Sin investigar: datos por cargar');
    expect(w.get('[data-testid="est-unassigned"]').text()).toContain('Sede Norte');
    w.unmount();
  });

  it('crea un establecimiento con la actividad de la lista de la ciudad y el régimen confirmado', async () => {
    login('ADMIN');
    getRoutes({
      '/taxes/establishments': EST,
      '/taxes/cities/05001': { cityCode: '05001', name: 'Medellín', researched: true, verified: true, ica: { activities: [{ code: '4711', label: 'Comercio al por menor en supermercados', perMil: 8, verified: true }] } },
    });
    vi.mocked(http.post).mockResolvedValue({ ...EST.establishments[0], id: 'e9' } as never);
    const router = await makeRouter('/impuestos/configuracion');
    const w = mount(EstablishmentsCard, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    await w.get('[data-testid="est-new"]').trigger('click');
    await flushPromises();
    typeIn('[data-testid="est-name"]', 'Tienda Laureles');
    const city = $('[data-testid="est-city"]') as HTMLSelectElement;
    city.selectedIndex = [...city.options].findIndex((o) => o.textContent?.includes('Medellín'));
    city.dispatchEvent(new Event('change'));
    await flushPromises();
    typeIn('[data-testid="est-ciiu"]', '4711 — Comercio al por menor en supermercados');
    await flushPromises();
    expect($('[data-testid="est-rate"]')?.textContent).toContain('8 por mil');
    ($('[data-testid="est-confirm"] input') as HTMLInputElement).click();
    await flushPromises();
    const regime = $('[data-testid="est-regime"]') as HTMLSelectElement;
    regime.selectedIndex = [...regime.options].findIndex((o) => o.textContent?.includes('Régimen simplificado'));
    regime.dispatchEvent(new Event('change'));
    const per = $('[data-testid="est-periodicity"]') as HTMLSelectElement;
    per.selectedIndex = [...per.options].findIndex((o) => o.textContent?.includes('Una vez al año'));
    per.dispatchEvent(new Event('change'));
    await flushPromises();
    ($('[data-testid="establishment-form"]') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await flushPromises();
    expect(http.post).toHaveBeenCalledWith('/taxes/establishments', {
      locationId: null,
      name: 'Tienda Laureles',
      cityCode: '05001',
      ciiu: '4711',
      activityLabel: 'Comercio al por menor en supermercados',
      icaGroup: null,
      isMain: false,
      hasAvisos: false,
      bomberil: null,
      icaRegime: 'SIMPLIFICADO',
      icaPeriodicity: 'ANUAL',
    });
    w.unmount();
  });

  it('en edición, quitar la confirmación vuelve a la sugerencia (envía null)', () => {
    const body = establishmentPayload(emptyEstablishmentForm({ name: 'X', cityCode: '11001', bomberil: 'YES', active: false }), { edit: true });
    expect(body).toMatchObject({ bomberil: true, icaRegime: null, icaPeriodicity: null, active: false, ciiu: null });
  });
});

// ───────────────────────── ICA y ReteICA ─────────────────────────

describe('ICA por municipio', () => {
  it('liquidación por ciudad: sedes, tarifa por mil, avisos, ReteICA sufrida, ingresos sin sede y calendario sin cargar', async () => {
    login('OWNER');
    getRoutes({ '/taxes/establishments': EST, '/taxes/ica/11001/2026-B5': ICA, '/taxes/declarations/ICA/2026-B5': { id: null, obligation: 'ICA', period: '2026-B5', status: 'PENDING' } });
    const router = await makeRouter('/impuestos/ica/11001/2026-B5');
    const w = mount(IcaPage, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    expect(w.find('[data-testid="tax-disclaimer"]').exists()).toBe(true);
    const steps = w.get('[data-testid="ica-steps"]').text();
    expect(steps).toContain('$10.000.000');
    expect(steps).toContain('$110.400');
    expect(steps).toContain('Avisos y letreros');
    expect(steps).toContain('$16.560');
    expect(steps).toContain('Retenciones de ICA que te hicieron');
    expect(w.get('[data-testid="ica-result"]').text()).toContain('$107.000');
    expect(w.get('[data-testid="ica-unassigned"]').text()).toContain('$1.200.000');
    expect(w.get('[data-testid="ica-calendar-missing"]').text()).toContain('carga las fechas');
    expect(w.get('[data-testid="ica-establishments"]').text()).toContain('11,04 ‰');
    expect(w.get('[data-testid="ica-establishments"]').text()).toContain('Por validar con tu contador');
    expect(w.get('[data-testid="form-unverified"]').text()).toContain('Diseño genérico');
    expect(w.get('[data-testid="casilla-40"]').text()).toContain('Saldo a pagar');
    // La declaración municipal se consulta con su municipio.
    expect(http.get).toHaveBeenCalledWith('/taxes/declarations/ICA/2026-B5', { params: { jurisdiction: '11001' } });
    expect(w.get('[data-testid="declaration-panel"]').text()).toContain('Secretaría de Hacienda');
    w.unmount();
  });

  it('sin periodo abre la ciudad principal y su periodo; sin establecimientos pide registrarlos', async () => {
    login('OWNER');
    getRoutes({ '/taxes/establishments': EST, '/taxes/ica/': ICA });
    let router = await makeRouter('/impuestos/ica');
    let w = mount(IcaPage, { global: { plugins: [router] } });
    await flushPromises();
    expect(router.currentRoute.value.params.cityCode).toBe('11001');
    expect(router.currentRoute.value.params.period).toMatch(/^\d{4}-B[1-6]$/);
    w.unmount();

    setActivePinia(createPinia());
    login('OWNER');
    getRoutes({ '/taxes/establishments': { ...EST, establishments: [] } });
    router = await makeRouter('/impuestos/ica');
    w = mount(IcaPage, { global: { plugins: [router] } });
    await flushPromises();
    expect(w.get('[data-testid="ica-no-establishments"]').text()).toContain('Registra tus establecimientos');
  });

  it('ciudad sin investigar (Barranquilla): aviso y sin borrador', async () => {
    login('OWNER');
    getRoutes({ '/taxes/establishments': EST, '/taxes/ica/08001/2025': { ...ICA, jurisdiction: '08001', jurisdictionName: 'Barranquilla', period: '2025', periodicity: 'ANUAL', city: { loaded: false, verified: false, source: null, notes: null }, form: null } });
    const router = await makeRouter('/impuestos/ica/08001/2025');
    const w = mount(IcaPage, { global: { plugins: [router] } });
    await flushPromises();
    expect(w.get('[data-testid="ica-city-missing"]').text()).toContain('sin investigar');
    expect(w.find('[data-testid="ica-no-form"]').exists()).toBe(true);
  });

  it('registrar la presentación del ICA envía el municipio y el saldo a favor (casillas 40 y 41)', async () => {
    login('ACCOUNTANT');
    const router = await makeRouter('/impuestos');
    vi.mocked(http.post).mockResolvedValue({ id: 'd1', obligation: 'ICA', period: '2026-B5', status: 'FILED', formNumber: '1234567', jurisdiction: '11001', settlementVoucher: { id: 'v1', number: 'NC-1' } } as never);
    const w = mount(FileDeclarationDialog, {
      props: { open: true, obligation: 'ICA', period: '2026-B5', periodEnd: '2026-10-31', draftAmountDue: 107_000, draftSaldoAFavor: 0, jurisdiction: '11001', jurisdictionName: 'Bogotá D.C.' },
      attachTo: document.body,
      global: { plugins: [router] },
    });
    await flushPromises();
    expect(document.body.textContent).toContain('ICA de Bogotá D.C.');
    expect(document.body.textContent).toContain('casilla 40');
    expect(document.body.textContent).toContain('casilla 41');
    typeIn('#tax-file-number', '1234567');
    $('#tax-file-form')!.dispatchEvent(new Event('submit'));
    await flushPromises();
    expect(http.post).toHaveBeenCalledWith(
      '/taxes/declarations/ICA/2026-B5/file',
      { formNumber: '1234567', filedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), amountDue: 107_000, saldoAFavor: 0 },
      { params: { jurisdiction: '11001' } },
    );
    expect(filePayload({ formNumber: '1', filedAt: '2026-12-01', amountDue: 0, saldoAFavor: 5000, notes: '' }, 'RETEICA')).not.toHaveProperty('saldoAFavor');
    w.unmount();
  });
});

describe('ReteICA practicada', () => {
  it('regla de Medellín: avisa y alinea Compras a 1,8 por mil (solo quien escribe)', async () => {
    login('OWNER');
    getRoutes({ '/taxes/establishments': EST, '/taxes/cities': [{ cityCode: '05001', reteIca: { mode: 'FLAT', flatPerMil: 1.8, periodicity: 'BIMESTRAL' } }], '/taxes/reteica/05001/2026-B5': RETEICA });
    vi.mocked(http.post).mockResolvedValue({ cityCode: '05001', cityName: 'Medellín', reteIcaPerMil: 1.8, reteIcaMinGoodsUvt: 15, reteIcaMinServicesUvt: 15, source: 'Acuerdo 093' } as never);
    const router = await makeRouter('/impuestos/reteica/05001/2026-B5');
    const w = mount(ReteIcaPage, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    expect(w.get('[data-testid="reteica-rule"]').text()).toContain('1,8 por mil');
    expect(w.get('[data-testid="reteica-rule-warning"]').text()).toContain('Compras usa 4 por mil');
    expect(w.get('[data-testid="reteica-result"]').text()).toContain('$4.000');
    expect(w.get('[data-testid="reteica-details"]').text()).toContain('4 ‰');
    await w.get('[data-testid="reteica-align"]').trigger('click');
    await flushPromises();
    expect(http.post).toHaveBeenCalledWith('/taxes/reteica/05001/align', {});
    w.unmount();

    setActivePinia(createPinia());
    login('READONLY');
    getRoutes({ '/taxes/establishments': EST, '/taxes/cities': [], '/taxes/reteica/05001/2026-B5': RETEICA });
    const r2 = await makeRouter('/impuestos/reteica/05001/2026-B5');
    const w2 = mount(ReteIcaPage, { global: { plugins: [r2] } });
    await flushPromises();
    expect(w2.find('[data-testid="reteica-align"]').exists()).toBe(false);
  });
});

// ───────────────────────── INC y bolsas ─────────────────────────

describe('impuesto al consumo y bolsas', () => {
  it('liquidación bimestral, umbrales explicados y formulario 310 con las bolsas (cantidad sin redondear)', async () => {
    login('OWNER');
    getRoutes({ '/taxes/profile/b': PB, '/taxes/inc/2026-B5': INC, '/taxes/declarations/INC/2026-B5': { id: null, obligation: 'INC', period: '2026-B5', status: 'PENDING' } });
    const router = await makeRouter('/impuestos/consumo/2026-B5');
    const w = mount(IncPage, { global: { plugins: [router] } });
    await flushPromises();
    expect(w.get('[data-testid="inc-thresholds"]').text()).toContain('3.500 UVT');
    expect(w.get('[data-testid="inc-thresholds"]').text()).toContain('franquicia');
    expect(w.get('[data-testid="inc-bags"]').text()).toContain('12 × $73 = $876');
    expect(w.get('[data-testid="inc-result"]').text()).toContain('$81.000');
    expect(w.get('[data-testid="casilla-40"]').text()).toContain('Bolsas entregadas');
    expect(w.get('[data-testid="casilla-40"]').text()).toContain('$12');
    expect(w.get('[data-testid="casilla-52"]').text()).toContain('$81.000');
    expect(w.get('[data-testid="inc-details"]').text()).toContain('3 bolsas');
    expect(http.get).toHaveBeenCalledWith('/taxes/declarations/INC/2026-B5');
  });

  it('con SIMPLE avisa que el consumo de comidas va en el anticipo y las bolsas siguen en el 310', async () => {
    login('OWNER');
    getRoutes({ '/taxes/profile/b': PB_SIMPLE, '/taxes/inc/2026-B5': { ...INC, taxRegime: 'SIMPLE' } });
    const router = await makeRouter('/impuestos/consumo/2026-B5');
    const w = mount(IncPage, { global: { plugins: [router] } });
    await flushPromises();
    expect(w.get('[data-testid="inc-simple"]').text()).toContain('formulario 2593');
  });

  it('bolsas: cantidad × tarifa, de dónde salen y que no se suman solas al precio', async () => {
    login('OWNER');
    getRoutes({ '/taxes/profile/b': PB, '/taxes/inc/2026-B5': INC });
    const router = await makeRouter('/impuestos/bolsas/2026-B5');
    const w = mount(BagsPage, { global: { plugins: [router] } });
    await flushPromises();
    expect(w.get('[data-testid="bags-total"]').text()).toBe('$876');
    expect(w.get('[data-testid="bags-formula"]').text()).toBe('12 × $73 = $876');
    expect(w.get('[data-testid="bags-price-note"]').text()).toContain('no se suma solo al precio');
    expect(w.get('[data-testid="bags-sales"]').text()).toContain('Pedido #2001');
    expect(w.get('[data-testid="bags-sales"]').text()).toContain('9 bolsas');
  });
});

// ───────────────────────── SIMPLE ─────────────────────────

describe('Régimen SIMPLE', () => {
  it('si el perfil no es SIMPLE no consulta la liquidación', async () => {
    login('OWNER');
    getRoutes({ '/taxes/profile/b': PB });
    const router = await makeRouter('/impuestos/simple/2026-B5');
    const w = mount(SimplePage, { global: { plugins: [router] } });
    await flushPromises();
    expect(w.find('[data-testid="simple-not-simple"]').exists()).toBe(true);
    expect(vi.mocked(http.get).mock.calls.some(([u]) => String(u).startsWith('/taxes/simple'))).toBe(false);
  });

  it('anticipo bimestral: grupo, rango en UVT, tarifa, ICA consolidado, INC sumado y lo que no se presenta', async () => {
    login('OWNER');
    getRoutes({ '/taxes/profile/b': PB_SIMPLE, '/taxes/simple/2026-B5': ANTICIPO, '/taxes/declarations/SIMPLE_ANTICIPO/2026-B5': { id: null, obligation: 'SIMPLE_ANTICIPO', period: '2026-B5', status: 'PENDING' } });
    const router = await makeRouter('/impuestos/simple/2026-B5');
    const w = mount(SimplePage, { global: { plugins: [router] } });
    await flushPromises();
    const a = w.get('[data-testid="simple-anticipo"]').text();
    expect(a).toContain('$40.000.000');
    expect(a).toContain('3,4 %');
    expect(a).toContain('de 0 a 1.000 UVT');
    expect(a).toContain('$200.000');
    expect(a).toContain('$320.000');
    expect(w.get('[data-testid="simple-result"]').text()).toContain('$1.680.000');
    expect(w.get('[data-testid="simple-ica"]').text()).toContain('Bogotá D.C.');
    expect(w.get('[data-testid="simple-hidden-card"]').text()).toContain('formulario 350');
    expect(w.get('[data-testid="form-2593"]').text()).toContain('Por validar con tu contador');
  });
});

// ───────────────────────── Inicio y calendario ─────────────────────────

describe('inicio y calendario con las obligaciones de la parte B', () => {
  it('pasos de configuración B, tarjetas de ICA (con ciudad) e INC (con bolsas) y listas con la ciudad', async () => {
    login('OWNER');
    getRoutes({ '/taxes/home': HOME_B });
    vi.mocked(http.post).mockResolvedValue({ id: 'd1', obligation: 'ICA', period: '2026-B5', status: 'FILED', formNumber: '1234567' } as never);
    const router = await makeRouter('/impuestos');
    const w = mount(TaxesHomePage, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    expect(w.get('[data-testid="home-setup"]').text()).toContain('Barranquilla aún no tiene cargadas');
    const ica = w.get('[data-testid="home-card-ICA-11001-2026-B5"]');
    expect(ica.text()).toContain('ICA de Bogotá D.C.');
    expect(w.get('[data-testid="home-card-INC-2026-B5"]').text()).toContain('12 bolsas');
    expect(w.get('[data-testid="home-upcoming"]').text()).toContain('ICA de Bogotá D.C.');
    expect(w.get('[data-testid="home-declarations"]').text()).toContain('ReteICA de Medellín');
    await ica.get('[data-testid="home-file"]').trigger('click');
    await flushPromises();
    typeIn('#tax-file-number', '1234567');
    $('#tax-file-form')!.dispatchEvent(new Event('submit'));
    await flushPromises();
    expect(http.post).toHaveBeenCalledWith('/taxes/declarations/ICA/2026-B5/file', expect.objectContaining({ formNumber: '1234567', amountDue: 107_000 }), { params: { jurisdiction: '11001' } });
    w.unmount();
  });

  it('el calendario muestra la ciudad de cada obligación y el aviso de calendarios sin cargar', async () => {
    login('OWNER');
    const cal: CalendarView = {
      year: 2026,
      nit: '900123456',
      lastDigit: '6',
      calendarLoaded: true,
      message: null,
      obligations: [
        { obligation: 'ICA', form: 'ICA', jurisdiction: '11001', jurisdictionName: 'Bogotá D.C.', period: '2026-B6', periodLabel: 'noviembre-diciembre de 2026', dueDate: '2027-01-20', dueDateVerified: false, daysLeft: 49, status: 'PENDING', link: '/impuestos/ica/11001/2026-B6' },
        { obligation: 'ICA', form: 'ICA', jurisdiction: '76001', jurisdictionName: 'Cali', period: '2026', periodLabel: 'año 2026', dueDate: null, daysLeft: null, status: 'PENDING', calendarMissing: true, calendarMessage: 'Aún no está cargado el calendario de esta ciudad: carga las fechas.' },
        { obligation: 'INC', form: '310', period: '2026-B6', periodLabel: 'noviembre-diciembre de 2026', dueDate: '2027-01-13', daysLeft: 42, status: 'PENDING' },
      ],
      missingCalendars: [{ obligation: 'ICA', jurisdiction: '76001', jurisdictionName: 'Cali', message: 'Aún no está cargado el calendario de esta ciudad: carga las fechas.' }],
    };
    getRoutes({ '/taxes/calendar': cal });
    const router = await makeRouter('/impuestos/calendario');
    const w = mount(CalendarPage, { global: { plugins: [router] } });
    await flushPromises();
    expect(w.get('[data-testid="cal-missing-cities"]').text()).toContain('Cali');
    expect(w.get('[data-testid="cal-ICA-11001-2026-B6"]').text()).toContain('Bogotá D.C.');
    expect(w.get('[data-testid="cal-ICA-11001-2026-B6"]').text()).toContain('Por validar');
    expect(w.get('[data-testid="cal-ICA-76001-2026"]').text()).toContain('carga las fechas');
    expect(w.get('[data-testid="cal-INC-2026-B6"]').text()).toContain('Impuesto al consumo');
  });
});
