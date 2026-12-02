import type { FiscalMissingItem, PlanFeature, Role } from '@vendeya/shared';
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

import { http } from '@/lib/api';
import SetupWizard from '@/modules/accounting/components/SetupWizard.vue';
import { useAccountingStore } from '@/modules/accounting/store';
import { useEInvoicingStore } from '@/modules/einvoicing/store';
import FiscalSettingsPage from '@/modules/einvoicing/pages/FiscalSettingsPage.vue';
import PurchaseSettingsPage from '@/modules/purchases/pages/PurchaseSettingsPage.vue';
import LocationDetailPage from '@/modules/settings/pages/LocationDetailPage.vue';
import SettingsLayout from '@/modules/settings/SettingsLayout.vue';
import { settingsModule } from '@/modules/settings/routes';
import {
  businessErrors,
  businessForm,
  businessPayload,
  fiscalAccess,
  fiscalRoute,
  locationErrors,
  locationForm,
  locationPayload,
  toggleResponsibility,
  type FiscalBusinessView,
  type FiscalLocationView,
  type FiscalSummary,
} from './api';
import FiscalMissingNotices from './components/FiscalMissingNotices.vue';
import FiscalSummaryCard from './components/FiscalSummaryCard.vue';
import FiscalWizard from './components/FiscalWizard.vue';
import LocationFiscalSection from './components/LocationFiscalSection.vue';
import FiscalDataPage from './pages/FiscalDataPage.vue';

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
async function makeRouter(path = '/configuracion/fiscal') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'dashboard', component: stub },
      { path: '/prohibido', name: 'forbidden', component: stub },
      { path: '/facturacion/configuracion', name: 'einvoicing-settings', component: stub },
      ...settingsModule.routes,
    ],
  });
  await router.push(path);
  await router.isReady();
  return router;
}

/** Respuestas de GET por URL (coincidencia exacta o por prefijo más largo). */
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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const BUSINESS: FiscalBusinessView = {
  personType: 'JURIDICA',
  idType: 'NIT',
  nit: '900123456',
  dv: 8,
  legalName: 'Moda SAS',
  tradeName: null,
  taxRegime: 'ORDINARIO',
  effectiveTaxRegime: 'ORDINARIO',
  simpleGroup: null,
  responsibilities: ['O-13'],
  granContribuyente: true,
  autorretenedor: false,
  responsableIva: true,
  effectiveResponsableIva: true,
  einvoicingRegime: 'RESPONSABLE_IVA',
  ivaPeriodicity: null,
  periodicityYear: null,
  periodicityConfirmedAt: null,
  periodicityBasis: null,
  billingEmail: 'facturas@moda.co',
  address: 'Cra 7 # 10-20',
  cityCode: '11001',
  cityName: 'Bogotá D.C.',
  phone: null,
  accountingFramework: 'MICRO',
  businessType: 'RETAIL',
  withholdingAgent: false,
  reteIvaAgent: false,
  reteIvaAgentType: null,
  incResponsible: null,
  incFranchise: false,
  plasticBagsEnabled: false,
  wizardCompletedAt: '2026-11-30T10:00:00Z',
  sources: { nit: 'EINVOICING', legalName: 'TAXES' },
  mergedAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
  suggestions: {},
  wizard: { completedAt: '2026-11-30T10:00:00Z', offer: false },
  pendingConflicts: 1,
  missing: [],
};

const SUMMARY: FiscalSummary = {
  business: {
    nit: '900123456', dv: 8, idType: 'NIT', personType: 'JURIDICA', legalName: 'Moda SAS', tradeName: null, taxRegime: 'ORDINARIO', simpleGroup: null,
    responsibilities: ['O-13'], granContribuyente: true, responsableIva: true, ivaPeriodicity: 'BIMESTRAL', periodicityConfirmed: true, cityCode: '11001', cityName: 'Bogotá D.C.',
    billingEmail: 'facturas@moda.co', address: 'Cra 7 # 10-20', phone: null, accountingFramework: 'NIIF_PYMES', businessType: 'WHOLESALE', withholdingAgent: true, reteIvaAgent: true, incResponsible: null, incFranchise: false, plasticBagsEnabled: false,
  },
  locations: [{ locationId: 'l1', name: 'Norte', cityCode: '05001', cityName: 'Medellín', ciiu: null, declaresIca: true, hasAvisos: false, sellsWithInc: false, isMain: true, icaRate: null }],
  wizardCompletedAt: '2026-11-30T10:00:00Z',
  complete: true,
  missingCount: 0,
  editUrl: '/configuracion/fiscal',
};

const LOCATION: FiscalLocationView = {
  locationId: 'l1',
  name: 'Norte',
  type: 'STORE',
  active: true,
  city: 'Medellín',
  address: 'Cl 10 # 40-20',
  configured: true,
  fiscal: {
    cityCode: '05001', cityName: 'Medellín', ciiu: null, activityLabel: null, secondaryCiius: [], icaGroup: null, declaresIca: true, icaRateOverridePerMil: null, icaRateSource: null,
    hasAvisos: false, sellsWithInc: false, isMain: true, icaRegime: null, icaPeriodicity: null, bomberil: null, confirmedAt: null, updatedAt: null,
  },
  ica: { cityLoaded: true, suggestedRate: null, effectiveRate: null, message: 'Falta la actividad CIIU para sugerir la tarifa.' },
  suggestions: { cityCode: '05001' },
  missing: [{ scope: 'LOCATION', locationId: 'l1', locationName: 'Norte', field: 'ciiu', modules: ['taxes'], severity: 'BLOCKING', message: 'Para calcular el ICA de la sede Norte falta su actividad CIIU.', action: { label: 'Completar', to: '/configuracion/sedes/l1?campo=ciiu' } }],
};

const MISSING: FiscalMissingItem[] = [
  { scope: 'BUSINESS', field: 'nit', modules: ['einvoicing', 'taxes'], severity: 'BLOCKING', message: 'Falta el NIT del negocio.', action: { label: 'Completar', to: '/configuracion/fiscal?campo=nit' } },
  { scope: 'LOCATION', locationId: 'l2', locationName: 'Norte', field: 'ciiu', modules: ['taxes'], severity: 'BLOCKING', message: 'Para calcular el ICA de la sede Norte falta su actividad CIIU.', action: { label: 'Completar', to: '/configuracion/sedes/l2?campo=ciiu' } },
  { scope: 'BUSINESS', field: 'conflicts', modules: ['taxes'], severity: 'SUGGESTED', message: 'Hay diferencias por revisar.', action: { label: 'Revisar', to: '/configuracion/fiscal?seccion=revision' } },
];

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  sessionStorage.clear();
  vi.mocked(http.get).mockReset();
  vi.mocked(http.post).mockReset();
  vi.mocked(http.put).mockReset();
  vi.mocked(http.patch).mockReset();
  document.body.innerHTML = '';
});

// ───────────────────────── Formulario y payload ─────────────────────────

describe('datos fiscales: formulario y cuerpo del API', () => {
  it('envía solo lo que cambió; el DV viaja con el NIT; ORDINARIO borra el grupo SIMPLE y sin ReteIVA se borra el motivo', () => {
    const f = businessForm(BUSINESS);
    expect(businessPayload(f, BUSINESS)).toEqual({});
    f.legalName = '  Moda Nueva SAS ';
    expect(businessPayload(f, BUSINESS)).toEqual({ legalName: 'Moda Nueva SAS' });
    f.nit = '800197268';
    expect(businessPayload(f, BUSINESS)).toEqual({ legalName: 'Moda Nueva SAS', nit: '800197268', dv: 4 });
    const g = businessForm({ ...BUSINESS, taxRegime: 'SIMPLE', simpleGroup: '2', reteIvaAgent: true, reteIvaAgentType: 'DESIGNATED' });
    g.taxRegime = 'ORDINARIO';
    g.reteIvaAgent = false;
    g.tradeName = '';
    expect(businessPayload(g, { ...BUSINESS, taxRegime: 'SIMPLE', simpleGroup: '2', reteIvaAgent: true, reteIvaAgentType: 'DESIGNATED' })).toEqual({ taxRegime: 'ORDINARIO', simpleGroup: null, reteIvaAgent: false, reteIvaAgentType: null });
  });

  it('valida en español: NIT con puntos, correo, SIMPLE sin grupo; «No aplica» excluye las demás responsabilidades', () => {
    const f = businessForm(BUSINESS);
    f.nit = '900.123.456';
    f.billingEmail = 'no-es-correo';
    f.taxRegime = 'SIMPLE';
    const e = businessErrors(f);
    expect(e.nit).toContain('solo dígitos');
    expect(e.billingEmail).toBe('Escribe un correo válido');
    expect(e.simpleGroup).toBe('Elige tu grupo de actividad del SIMPLE');
    expect(toggleResponsibility(['O-13', 'O-47'], 'R-99-PN', true)).toEqual(['O-47', 'R-99-PN']);
    expect(toggleResponsibility(['R-99-PN'], 'O-15', true)).toEqual(['O-15']);
  });

  it('los enlaces del API se convierten en rutas internas (y rechaza externos)', () => {
    expect(fiscalRoute('/configuracion/fiscal?campo=nit')).toEqual({ name: 'settings-fiscal', query: { campo: 'nit' } });
    expect(fiscalRoute('/configuracion/sedes/l2?campo=ciiu')).toEqual({ name: 'settings-location', params: { id: 'l2' }, query: { tab: 'fiscal', campo: 'ciiu' } });
    expect(fiscalRoute('//evil.com/configuracion/fiscal')).toBeNull();
    expect(fiscalRoute('https://evil.com')).toBeNull();
  });
});

// ───────────────────────── Página Datos fiscales ─────────────────────────

describe('Configuración › Datos fiscales', () => {
  it('el enlace ?campo= enfoca el campo y al guardar envía solo el cambio', async () => {
    login('OWNER');
    getRoutes({ '/fiscal/business/periodicity': { periodicity: 'BIMESTRAL', reason: 'Eres gran contribuyente.', thresholdPesos: 1, grossIncome: 0, year: 2026, uvt: 49799, thresholdUvt: 92000, incomeComplete: true, incomeSource: 'ACCOUNTING', verified: true }, '/fiscal/business': BUSINESS, '/fiscal/conflicts': [] });
    vi.mocked(http.put).mockResolvedValue({ ...BUSINESS, legalName: 'Moda Nueva SAS' } as never);
    const router = await makeRouter('/configuracion/fiscal?campo=billingEmail');
    const w = mount(FiscalDataPage, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    await flushPromises();
    expect(document.activeElement?.id).toBe('fd-email');
    // Explica los términos y de dónde salió el dato.
    expect(w.text()).toContain('Tomado de Facturación electrónica.');
    expect(w.text()).toContain('O-13');
    expect(w.text()).toContain('Gran contribuyente');
    expect(w.find('[data-testid="fiscal-conflicts-alert"]').exists()).toBe(true);

    await w.get('[data-testid="fd-name"]').setValue('Moda Nueva SAS');
    await w.get('#fiscal-business-form').trigger('submit');
    await flushPromises();
    expect(http.put).toHaveBeenCalledWith('/fiscal/business', { legalName: 'Moda Nueva SAS' });

    await router.push('/configuracion/fiscal?campo=nit');
    await flushPromises();
    expect(document.activeElement?.id).toBe('fd-nit');
    w.unmount();
  });

  it('la periodicidad del IVA se confirma aquí con motivo si difiere de la sugerida', async () => {
    login('ACCOUNTANT');
    getRoutes({
      '/fiscal/business/periodicity': { periodicity: 'CUATRIMESTRAL', reason: 'Tus ingresos son menores al tope.', thresholdPesos: 4_581_508_000, grossIncome: 800_000_000, year: 2026, uvt: 49_799, thresholdUvt: 92_000, incomeComplete: true, incomeSource: 'ACCOUNTING', verified: true },
      '/fiscal/business': { ...BUSINESS, granContribuyente: false, responsibilities: [] },
      '/fiscal/conflicts': [],
    });
    vi.mocked(http.post).mockResolvedValue({ ...BUSINESS, ivaPeriodicity: 'BIMESTRAL', periodicityConfirmedAt: '2026-12-02T10:00:00Z' } as never);
    const router = await makeRouter('/configuracion/fiscal?campo=ivaPeriodicity');
    const w = mount(FiscalDataPage, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    expect(w.get('[data-testid="periodicity-suggestion"]').text()).toContain('Te sugerimos: Cada cuatro meses');
    await w.get('[data-testid="periodicity-BIMESTRAL"]').setValue(true);
    await w.get('#fiscal-periodicity-form').trigger('submit');
    await flushPromises();
    expect(w.text()).toContain('por qué eliges una periodicidad distinta');
    expect(http.post).not.toHaveBeenCalled();
    await w.get('#fiscal-reason').setValue('Somos responsables del art. 477');
    await w.get('#fiscal-reviewed').setValue(true);
    await w.get('#fiscal-periodicity-form').trigger('submit');
    await flushPromises();
    expect(http.post).toHaveBeenCalledWith('/fiscal/business/periodicity', { periodicity: 'BIMESTRAL', year: 2026, reason: 'Somos responsables del art. 477' });
    expect(w.get('[data-testid="periodicity-confirmed"]').text()).toContain('Cada dos meses');
    w.unmount();
  });

  it('revisión de diferencias (?seccion=revision): ambos valores con su origen y «Marcar revisado»', async () => {
    login('ADMIN');
    const conflict = { id: 'c1', field: 'nit', label: 'NIT', chosen: '900123456', chosenSource: 'EINVOICING', values: [{ source: 'EINVOICING', value: '900123456', updatedAt: '2026-11-20T10:00:00Z' }, { source: 'TAXES', value: '900123457', updatedAt: '2026-10-01T10:00:00Z' }], reviewedAt: null, pending: true };
    getRoutes({ '/fiscal/business/periodicity': {}, '/fiscal/business': BUSINESS, '/fiscal/conflicts': [conflict] });
    vi.mocked(http.post).mockResolvedValue([{ ...conflict, pending: false, reviewedAt: '2026-12-02T10:00:00Z' }] as never);
    const router = await makeRouter('/configuracion/fiscal?seccion=revision');
    const w = mount(FiscalDataPage, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    await flushPromises();
    expect(document.activeElement?.id).toBe('revision');
    const c = w.get('[data-testid="conflict-c1"]').text();
    expect(c).toContain('Quedó: 900123456');
    expect(c).toContain('En Facturación electrónica: 900123456');
    expect(c).toContain('En Impuestos: 900123457');
    expect(c).toContain('Por revisar');
    await w.get('[data-testid="conflict-review-c1"]').trigger('click');
    await flushPromises();
    expect(http.post).toHaveBeenCalledWith('/fiscal/conflicts/review', { ids: ['c1'] });
    expect(w.get('[data-testid="conflict-c1"]').text()).toContain('Revisado');
    expect(w.text()).toContain('Ya revisaste todas las diferencias');
    w.unmount();
  });

  it('solo lectura ve los datos sin poder guardar ni marcar revisado', async () => {
    login('READONLY');
    const conflict = { id: 'c1', field: 'nit', label: 'NIT', chosen: '1', chosenSource: 'TAXES', values: [], reviewedAt: null, pending: true };
    getRoutes({ '/fiscal/business/periodicity': {}, '/fiscal/business': BUSINESS, '/fiscal/conflicts': [conflict] });
    const router = await makeRouter('/configuracion/fiscal');
    const w = mount(FiscalDataPage, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    expect(w.text()).toContain('Tu rol puede ver los datos fiscales, pero no cambiarlos.');
    expect(w.find('[data-testid="fiscal-save"]').exists()).toBe(false);
    expect(w.find('[data-testid="conflict-review-c1"]').exists()).toBe(false);
    expect(w.find('[data-testid="fiscal-open-wizard"]').exists()).toBe(false);
    expect((w.get('[data-testid="fd-nit"]').element as HTMLInputElement).closest('fieldset')!.disabled).toBe(true);
    w.unmount();
  });
});

// ───────────────────────── Asistente ─────────────────────────

describe('asistente «Datos fiscales»', () => {
  it('se precarga con las sugerencias, valida cada paso y al terminar guarda y lo marca como hecho (sin lector de RUT en PDF)', async () => {
    login('OWNER');
    const empty: FiscalBusinessView = {
      ...BUSINESS,
      personType: null, idType: null, nit: null, dv: null, legalName: null, taxRegime: null, responsibilities: [], granContribuyente: false, responsableIva: null,
      billingEmail: null, address: null, cityCode: null, cityName: null, accountingFramework: null, businessType: null, wizardCompletedAt: null,
      sources: {}, suggestions: { nit: '900123456', idType: 'NIT', legalName: 'Moda', billingEmail: 'hola@moda.co', cityCode: '05001', cityName: 'Medellín' },
      wizard: { completedAt: null, offer: true }, pendingConflicts: 0,
    };
    getRoutes({ '/fiscal/business': empty, '/fiscal/summary': SUMMARY });
    vi.mocked(http.put).mockResolvedValue(BUSINESS as never);
    vi.mocked(http.post).mockResolvedValue({ ...BUSINESS, wizardCompletedAt: '2026-12-02T10:00:00Z' } as never);
    const router = await makeRouter('/configuracion/fiscal');
    const w = mount(FiscalWizard, { attachTo: document.body, props: { open: true }, global: { plugins: [router] } });
    await flushPromises();
    const $ = <T extends Element = HTMLElement>(s: string) => document.querySelector<T>(s)!;
    const submit = async () => {
      $<HTMLFormElement>('[data-testid="fiscal-wizard"]').dispatchEvent(new Event('submit'));
      await flushPromises();
    };
    expect(document.body.textContent).not.toMatch(/PDF/);
    expect($<HTMLInputElement>('[data-testid="fw-nit"]').value).toBe('900123456');
    expect($<HTMLInputElement>('[data-testid="fw-name"]').value).toBe('Moda');
    // Paso 1: falta el tipo de persona.
    await submit();
    expect(document.body.textContent).toContain('Elige si eres persona natural o jurídica');
    $<HTMLInputElement>('input[name="fw-person"][value="JURIDICA"]').click();
    await submit();
    // Paso 2: régimen.
    expect(document.body.textContent).toContain('¿Cómo tributas?');
    await submit();
    expect(document.body.textContent).toContain('Elige tu régimen');
    $<HTMLInputElement>('[data-testid="fw-regime-ORDINARIO"]').click();
    await flushPromises();
    await submit();
    // Paso 3: correo y municipio sugeridos por el registro del negocio; falta la dirección.
    expect($<HTMLInputElement>('#fw-email').value).toBe('hola@moda.co');
    expect($('[data-testid="city-selected"]').textContent).toContain('Medellín');
    await submit();
    expect(document.body.textContent).toContain('Escribe la dirección que aparece en tu RUT');
    const addr = $<HTMLInputElement>('#fw-address');
    addr.value = 'Cl 10 # 40-20';
    addr.dispatchEvent(new Event('input'));
    await flushPromises();
    await submit();
    // Paso 4: tipo de negocio y marco (recomendado ya elegido).
    expect($<HTMLInputElement>('input[name="fw-framework"][value="MICRO"]').checked).toBe(true);
    const btype = $<HTMLSelectElement>('#fw-btype');
    btype.selectedIndex = [...btype.options].findIndex((o) => o.textContent?.includes('Tienda'));
    btype.dispatchEvent(new Event('change'));
    await flushPromises();
    expect($('[data-testid="fw-summary"]').textContent).toContain('Moda');
    await submit();
    expect(http.put).toHaveBeenCalledWith('/fiscal/business', {
      personType: 'JURIDICA',
      idType: 'NIT',
      nit: '900123456',
      dv: 8,
      legalName: 'Moda',
      taxRegime: 'ORDINARIO',
      billingEmail: 'hola@moda.co',
      address: 'Cl 10 # 40-20',
      cityCode: '05001',
      accountingFramework: 'MICRO',
      businessType: 'RETAIL',
    });
    expect(http.post).toHaveBeenCalledWith('/fiscal/wizard/complete', {});
    expect(w.emitted('done')).toHaveLength(1);
    expect(w.emitted('update:open')?.at(-1)).toEqual([false]);
    w.unmount();
  });

  it('se ofrece una sola vez (hasta completarlo) desde los módulos y solo a quien puede editar', async () => {
    login('ADMIN');
    getRoutes({ '/fiscal/summary': { ...SUMMARY, wizardCompletedAt: null, complete: false, missingCount: 3 }, '/fiscal/missing': { items: [] } });
    const router = await makeRouter('/configuracion/fiscal');
    const w = mount(FiscalSummaryCard, { props: { module: 'taxes', rows: ['document'] }, global: { plugins: [router] } });
    await flushPromises();
    expect(w.find('[data-testid="fiscal-wizard-offer"]').exists()).toBe(true);
    await w.findAll('button').find((b) => b.text() === 'Ahora no')!.trigger('click');
    expect(w.find('[data-testid="fiscal-wizard-offer"]').exists()).toBe(false);
    w.unmount();

    setActivePinia(createPinia());
    login('ADMIN');
    getRoutes({ '/fiscal/summary': SUMMARY, '/fiscal/missing': { items: [] } });
    const done = mount(FiscalSummaryCard, { props: { module: 'taxes', rows: ['document'] }, global: { plugins: [router] } });
    await flushPromises();
    expect(done.find('[data-testid="fiscal-wizard-offer"]').exists()).toBe(false);

    setActivePinia(createPinia());
    login('READONLY');
    getRoutes({ '/fiscal/summary': { ...SUMMARY, wizardCompletedAt: null, complete: false }, '/fiscal/missing': { items: [] } });
    const ro = mount(FiscalSummaryCard, { props: { module: 'taxes', rows: ['document'] }, global: { plugins: [router] } });
    await flushPromises();
    expect(ro.find('[data-testid="fiscal-wizard-offer"]').exists()).toBe(false);
  });
});

// ───────────────────────── Sedes ─────────────────────────

describe('Configuración › Sedes: datos fiscales de la sede', () => {
  it('busca la actividad CIIU, sugiere la tarifa de ICA y la tarifa propia exige su fuente', async () => {
    login('ACCOUNTANT');
    const ciiu = [
      { code: '4771', label: 'Comercio al por menor de prendas de vestir', perMil: 7, cityCode: '05001', residual: false, verified: false },
      { code: '4719', label: 'Demás actividades comerciales', perMil: 10, cityCode: '05001', residual: true, verified: true },
    ];
    getRoutes({
      '/fiscal/locations/l1': LOCATION,
      '/fiscal/ciiu': ciiu,
      '/fiscal/ica-rate': { cityName: 'Medellín', cityLoaded: true, rate: { perMil: 7, code: '4771', label: 'Comercio al por menor de prendas de vestir', residual: false, verified: false, source: 'Acuerdo 066 de 2017', note: null }, message: null },
    });
    vi.mocked(http.put).mockResolvedValue({ ...LOCATION, fiscal: { ...LOCATION.fiscal, ciiu: '4771' } } as never);
    const router = await makeRouter('/configuracion/sedes/l1?campo=ciiu');
    const w = mount(LocationFiscalSection, { attachTo: document.body, props: { locationId: 'l1', canEdit: true, focus: 'ciiu' }, global: { plugins: [router] } });
    await flushPromises();
    await flushPromises();
    expect(document.activeElement?.id).toBe('lf-ciiu');
    expect(w.text()).toContain('Para calcular el ICA de la sede Norte falta su actividad CIIU.');
    expect(w.get('[data-testid="ica-no-suggestion"]').text()).toContain('Falta la actividad CIIU');

    await w.get('#lf-ciiu').setValue('ropa');
    await sleep(300);
    await flushPromises();
    expect(http.get).toHaveBeenCalledWith('/fiscal/ciiu', { params: { q: 'ropa', cityCode: '05001' }, silent: true });
    const opts = w.findAll('[data-testid="ciiu-results"] [role="option"]');
    expect(opts[0]!.text()).toContain('7 por mil');
    expect(opts[1]!.text()).toContain('Demás actividades');
    await opts[0]!.trigger('mousedown');
    await flushPromises();
    expect(w.get('[data-testid="ciiu-selected"]').text()).toContain('4771');
    expect(http.get).toHaveBeenCalledWith('/fiscal/ica-rate', { params: { cityCode: '05001', ciiu: '4771' }, silent: true });
    expect(w.get('[data-testid="ica-suggested"]').text()).toContain('7 por mil');
    expect(w.get('[data-testid="ica-unverified"]').text()).toBe('Por validar con tu contador');

    // Tarifa propia sin fuente: no se envía.
    await w.get('#lf-override').trigger('click');
    await w.get('[data-testid="ica-override-rate"]').setValue('9.66');
    await w.get('form').trigger('submit');
    await flushPromises();
    expect(w.text()).toContain('Indica de dónde sale la tarifa');
    expect(http.put).not.toHaveBeenCalled();
    await w.get('[data-testid="ica-override-source"]').setValue('Acuerdo 066 de 2017, art. 12');
    await w.get('form').trigger('submit');
    await flushPromises();
    expect(http.put).toHaveBeenCalledWith('/fiscal/locations/l1', {
      ciiu: '4771',
      activityLabel: 'Comercio al por menor de prendas de vestir',
      icaRateOverridePerMil: 9.66,
      icaRateSource: 'Acuerdo 066 de 2017, art. 12',
    });
    w.unmount();
  });

  it('municipio sugerido por la ciudad de la sede; ciudad sin cargar queda «por validar con tu contador»', async () => {
    login('OWNER');
    const noCity: FiscalLocationView = { ...LOCATION, configured: false, fiscal: { ...LOCATION.fiscal, cityCode: null, cityName: null }, ica: { cityLoaded: false, suggestedRate: null, effectiveRate: null, message: null }, missing: [] };
    getRoutes({ '/fiscal/locations/l1': noCity, '/fiscal/ica-rate': { cityName: 'Medellín', cityLoaded: false, rate: null, message: 'Aún no tenemos cargados los datos de Medellín.' } });
    const router = await makeRouter('/configuracion/sedes/l1');
    const w = mount(LocationFiscalSection, { attachTo: document.body, props: { locationId: 'l1', canEdit: true, focus: 'cityCode' }, global: { plugins: [router] } });
    await flushPromises();
    await flushPromises();
    expect(document.activeElement?.id).toBe('lf-city');
    const sug = w.get('[data-testid="city-suggestion"]');
    expect(sug.text()).toContain('Usar Medellín (05001)');
    await sug.get('button').trigger('click');
    await flushPromises();
    expect(w.find('[data-testid="ica-unverified"]').exists()).toBe(true);
    expect(w.text()).toContain('por validar con tu contador');
    expect(locationPayload(locationForm(noCity), noCity)).toEqual({});
    w.unmount();
  });

  it('el contador abre la sede desde el enlace y solo ve la sección fiscal (sin horario, cierres ni eliminar)', async () => {
    login('ACCOUNTANT');
    getRoutes({ '/fiscal/locations/l1': LOCATION, '/fiscal/summary': SUMMARY });
    const router = await makeRouter('/configuracion/sedes/l1?campo=cityCode');
    const w = mount(LocationDetailPage, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    await flushPromises();
    expect(w.find('[data-testid="location-fiscal"]').exists()).toBe(true);
    const tabs = w.findAll('[role="tab"]').map((t) => t.text());
    expect(tabs).toEqual(['Datos fiscales']);
    expect(w.text()).not.toContain('Eliminar');
    expect(w.text()).toContain('Norte');
    expect(http.get).not.toHaveBeenCalledWith('/locations/l1');
    // El municipio ya está elegido: el foco queda en «Cambiar».
    expect(document.activeElement?.textContent).toContain('Cambiar');
    w.unmount();
  });

  it('valida la tarifa propia (rango y fuente)', () => {
    const f = locationForm(LOCATION);
    f.override = true;
    f.icaRateOverridePerMil = 120;
    expect(locationErrors(f).icaRate).toBe('Entre 0 y 100 por mil, con máximo tres decimales');
    expect(locationErrors(f).icaRateSource).toContain('Indica de dónde sale la tarifa');
    f.override = false;
    expect(locationErrors(f)).toEqual({});
  });
});

// ───────────────────────── Módulos: resúmenes de solo lectura ─────────────────────────

describe('módulos: los datos fiscales se ven en resumen con «Editar en Configuración»', () => {
  it('Facturación: el emisor en resumen (sin formulario) y las retenciones se guardan sin reenviar el emisor', async () => {
    login('OWNER');
    const party = { personType: 'JURIDICA', idType: 'NIT', idNumber: '900123456', dv: 8, name: 'Moda SAS', tradeName: null, regime: 'RESPONSABLE_IVA', responsibilities: ['O-13'], email: 'facturas@moda.co', address: 'Cra 7 # 10-20', cityCode: '11001', phone: null };
    const settings = {
      party,
      regime: 'RESPONSABLE_IVA',
      responsibilities: ['O-13'],
      retentionYears: 5,
      retentionDefaults: { retefuenteBp: 250, reteivaBp: 1500, reteicaPerMilThousandths: 0 },
      provider: { mode: 'simulated', name: 'Simulado', environment: 'HABILITACION', configured: true },
      enablement: [],
      ready: true,
      readinessIssues: [],
      fiscalMissing: [MISSING[0]],
    };
    getRoutes({ '/einvoicing/settings': settings, '/einvoicing/resolutions': [], '/fiscal/summary': SUMMARY });
    vi.mocked(http.put).mockResolvedValue(settings as never);
    const router = await makeRouter('/facturacion/configuracion');
    useEInvoicingStore().setSettings(settings as never);
    const w = mount(FiscalSettingsPage, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    const s = w.get('[data-testid="fiscal-summary"]');
    expect(s.text()).toContain('900123456-8');
    expect(s.text()).toContain('facturas@moda.co');
    expect(s.get('[data-testid="fiscal-edit-link"]').attributes('href')).toBe('/configuracion/fiscal?campo=nit');
    expect(s.get('[data-testid="fiscal-missing-link"]').attributes('href')).toBe('/configuracion/fiscal?campo=nit');
    expect(w.find('input[autocomplete="organization"]').exists()).toBe(false);
    await w.get('#d-years').setValue('10');
    await w.findAll('form').at(0)!.trigger('submit');
    await flushPromises();
    expect(s.text()).toContain('Cra 7 # 10-20');
    expect(http.put).toHaveBeenCalledWith('/einvoicing/settings', {
      retentionYears: 10,
      retentionDefaults: { retefuenteBp: 250, reteivaBp: 1500, reteicaPerMilThousandths: 0 },
    });
    w.unmount();
  });

  it('Contabilidad: no vuelve a preguntar tipo de negocio ni marco si ya existen, y los envía en /setup', async () => {
    login('OWNER');
    vi.mocked(http.post).mockResolvedValue({ configured: true, framework: 'NIIF_PYMES', paymentAccounts: [], fees: [] } as never);
    useAccountingStore().setSettings({ configured: false, framework: 'NIIF_PYMES', businessType: 'WHOLESALE', configuredFramework: 'NIIF_PYMES', configuredBusinessType: 'WHOLESALE', startDate: null, paymentAccounts: [], fees: [] });
    const router = await makeRouter('/configuracion/fiscal');
    const w = mount(SetupWizard, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    const fiscal = w.get('[data-testid="acc-wz-fiscal"]');
    expect(fiscal.text()).toContain('Distribuidor o mayorista');
    expect(fiscal.text()).toContain('NIIF para Pymes');
    expect(fiscal.get('a').attributes('href')).toBe('/configuracion/fiscal?campo=businessType');
    expect(w.text()).toContain('Configuración en 2 pasos');
    expect(w.find('input[name="acc-business"]').exists()).toBe(false);
    // Paso 1: bancos; paso 2: fecha.
    await w.get('form').trigger('submit');
    await w.get('#acc-wz-start').setValue('2026-11-01');
    await w.get('form').trigger('submit');
    await flushPromises();
    expect(http.post).toHaveBeenCalledWith('/accounting/setup', { businessType: 'WHOLESALE', framework: 'NIIF_PYMES', startDate: '2026-11-01', banks: [] });
    w.unmount();
  });

  it('Compras: agentes de retención e IVA en resumen; guarda solo ReteICA y cuentas', async () => {
    login('ACCOUNTANT');
    const settings = {
      withholdingAgent: true, reteIvaAgent: true, reteIvaAgentType: null, effectiveReteIvaAgentType: 'GRAN_CONTRIBUYENTE', reteIcaPerMil: 0, reteIcaMinGoodsUvt: 0, reteIcaMinServicesUvt: 0,
      ivaDeductible: true, accountingConfigured: false, expenseCategories: [], fiscalMissing: [],
    };
    getRoutes({ '/purchases/settings': settings, '/fiscal/summary': SUMMARY });
    vi.mocked(http.put).mockResolvedValue(settings as never);
    const router = await makeRouter('/configuracion/fiscal');
    const w = mount(PurchaseSettingsPage, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    const s = w.get('[data-testid="fiscal-summary"]');
    expect(s.text()).toContain('Agente de retención en la fuente');
    expect(s.text()).toContain('Gran contribuyente');
    expect(s.get('[data-testid="fiscal-edit-link"]').attributes('href')).toBe('/configuracion/fiscal?campo=withholdingAgent');
    expect(w.find('#pur-set-agent').exists()).toBe(false);
    expect(w.find('#pur-set-iva').exists()).toBe(false);
    await w.get('#pur-set-ica').setValue('9.66');
    await w.findAll('form').at(-1)!.trigger('submit');
    await flushPromises();
    expect(http.put).toHaveBeenCalledWith('/purchases/settings', { reteIcaPerMil: 9.66, reteIcaMinGoodsUvt: 0, reteIcaMinServicesUvt: 0 });
    w.unmount();
  });
});

// ───────────────────────── Avisos de datos faltantes ─────────────────────────

describe('avisos de datos fiscales que faltan', () => {
  it('cada aviso lleva al campo exacto; lo que bloquea va primero', async () => {
    login('OWNER');
    const router = await makeRouter('/configuracion/fiscal');
    const w = mount(FiscalMissingNotices, { props: { items: [MISSING[2]!, ...MISSING.slice(0, 2)] }, global: { plugins: [router] } });
    const items = w.findAll('[data-testid="fiscal-missing-item"]');
    expect(items[0]!.text()).toContain('Falta el NIT del negocio.');
    expect(items[1]!.text()).toContain('Para calcular el ICA de la sede Norte falta su actividad CIIU.');
    const links = w.findAll('[data-testid="fiscal-missing-link"]').map((a) => a.attributes('href'));
    expect(links).toEqual(['/configuracion/fiscal?campo=nit', '/configuracion/sedes/l2?tab=fiscal&campo=ciiu', '/configuracion/fiscal?seccion=revision']);
    expect(items[1]!.text()).toContain('Completar');
  });

  it('sin items los pide por módulo; quien no puede ver Configuración recibe el aviso sin enlace', async () => {
    login('SELLER');
    getRoutes({ '/fiscal/missing': { module: 'pos', items: [MISSING[0]] } });
    const router = await makeRouter('/configuracion/fiscal');
    const w = mount(FiscalMissingNotices, { props: { module: 'pos' }, global: { plugins: [router] } });
    await flushPromises();
    expect(http.get).toHaveBeenCalledWith('/fiscal/missing', { params: { module: 'pos' }, silent: true });
    expect(w.text()).toContain('Falta el NIT del negocio.');
    expect(w.find('[data-testid="fiscal-missing-link"]').exists()).toBe(false);
    expect(w.text()).toContain('Pídele al propietario');
  });
});

// ───────────────────────── Roles ─────────────────────────

describe('roles: el contador edita los datos fiscales sin ver el resto de Configuración', () => {
  const auth = (...roles: Role[]): GuardAuth => ({ isAuthenticated: true, onboardingPending: false, hasMerchant: true, hasRole: (...r: Role[]) => r.some((x) => roles.includes(x)) });

  it('acceso por rol', () => {
    expect(fiscalAccess('OWNER')).toBe('edit');
    expect(fiscalAccess('ADMIN')).toBe('edit');
    expect(fiscalAccess('ACCOUNTANT')).toBe('edit');
    expect(fiscalAccess('READONLY')).toBe('view');
    expect(fiscalAccess('SELLER')).toBe('hidden');
    expect(fiscalAccess('CASHIER')).toBe('hidden');
  });

  it('las rutas: Datos fiscales y Sedes para contador y solo lectura; el resto de Configuración no', async () => {
    const router = await makeRouter('/');
    const guard = (path: string, a: GuardAuth) => {
      const r = router.resolve(path);
      return resolveGuard({ meta: r.meta, fullPath: r.fullPath, name: r.name ?? undefined }, a);
    };
    const accountant = auth('ACCOUNTANT');
    expect(guard('/configuracion/fiscal', accountant)).toBe(true);
    expect(guard('/configuracion/sedes', accountant)).toBe(true);
    expect(guard('/configuracion/sedes/l1', accountant)).toBe(true);
    expect(guard('/configuracion/negocio', accountant)).toEqual({ name: 'forbidden' });
    expect(guard('/configuracion/equipo', accountant)).toEqual({ name: 'forbidden' });
    expect(guard('/configuracion/sedes/nueva', accountant)).toEqual({ name: 'forbidden' });
    expect(guard('/configuracion/fiscal', auth('READONLY'))).toBe(true);
    expect(guard('/configuracion/fiscal', auth('SELLER'))).toEqual({ name: 'forbidden' });
    expect(guard('/configuracion/fiscal', auth('CASHIER'))).toEqual({ name: 'forbidden' });
    expect(guard('/configuracion/equipo', auth('ADMIN'))).toBe(true);
  });

  it('el contador entra a /configuracion y llega a Datos fiscales; su menú solo muestra Datos fiscales y Sedes', async () => {
    login('ACCOUNTANT');
    getRoutes({ '/fiscal/business': BUSINESS, '/fiscal/conflicts': [], '/fiscal/business/periodicity': {} });
    const router = await makeRouter('/configuracion');
    expect(router.currentRoute.value.name).toBe('settings-fiscal');
    const w = mount(SettingsLayout, { global: { plugins: [router], stubs: { RouterView: true } } });
    const links = w.findAll('nav a').map((a) => a.text());
    expect(links).toEqual(['Datos fiscales', 'Sedes']);
    const nav = navItems.find((i) => i.id === 'fiscal-data')!;
    expect(nav.roles).toEqual(['ACCOUNTANT', 'READONLY']);
    expect(navItems.find((i) => i.id === 'settings')!.roles).toEqual(['OWNER', 'ADMIN']);
  });

  it('el contador puede guardar en Datos fiscales; solo lectura no', async () => {
    login('ACCOUNTANT');
    getRoutes({ '/fiscal/business': BUSINESS, '/fiscal/conflicts': [], '/fiscal/business/periodicity': {} });
    vi.mocked(http.put).mockResolvedValue(BUSINESS as never);
    const router = await makeRouter('/configuracion/fiscal');
    const w = mount(FiscalDataPage, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    await w.get('#fd-withholding').trigger('click');
    await w.get('#fiscal-business-form').trigger('submit');
    await flushPromises();
    expect(http.put).toHaveBeenCalledWith('/fiscal/business', { withholdingAgent: true });
    w.unmount();
  });
});
