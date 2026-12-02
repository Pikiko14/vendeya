import type { PlanFeature, Role } from '@vendeya/shared';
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
import MonthSummaryView from '@/modules/accounting/components/MonthSummary.vue';
import type { MonthSummary } from '@/modules/accounting/api';
import PurchasesLayout from './PurchasesLayout.vue';
import {
  allocationCheck,
  applyUnit,
  draftFromReceived,
  emptyPurchaseLine,
  existingThirdParty,
  lineError,
  lineTotals,
  toLineInput,
  unitOptions,
  expenseErrors,
  expensePayload,
  friendlyError,
  paymentPayload,
  purchaseFormErrors,
  purchasesAccess,
  radianButtons,
  type AgingReport,
  type AllocationRow,
  type ExpenseFormState,
  type PurchaseFormState,
  type ReceivedDocument,
} from './api';
import AgingTable from './components/AgingTable.vue';
import PayDialog from './components/PayDialog.vue';
import QuickSupplierDialog from './components/QuickSupplierDialog.vue';
import RadianActions from './components/RadianActions.vue';
import ExpenseFormPage from './pages/ExpenseFormPage.vue';
import PettyCashPage from './pages/PettyCashPage.vue';
import PurchaseDetailPage from './pages/PurchaseDetailPage.vue';
import PurchaseFormPage from './pages/PurchaseFormPage.vue';
import PurchasesHomePage from './pages/PurchasesHomePage.vue';
import ReceivedInvoicesPage from './pages/ReceivedInvoicesPage.vue';
import { purchasesModule } from './routes';

const PRO: PlanFeature[] = ['eInvoicing', 'pos', 'accounting'];
const DISTRIBUTOR: PlanFeature[] = [...PRO, 'ai'];

function login(role: Role, features: PlanFeature[] = PRO, userId = 'u1') {
  const auth = useAuthStore();
  auth.me = {
    user: { id: userId, email: 'a@b.co', name: 'Ana', emailVerifiedAt: null, mfaEnabled: false, isPlatformAdmin: false },
    merchants: [{ id: 'm1', name: 'Moda', slug: 'moda', role, onboardingDone: true }],
    currentMerchantId: 'm1',
    role,
    plan: { code: 'PRO', name: 'Pro', features },
    mfaRecommended: false,
    mfaEnforced: false,
  } as unknown as MeResponse;
  return auth;
}

async function makeRouter(path = '/compras') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'dashboard', component: { template: '<div />' } },
      { path: '/contabilidad/movimientos/:id', name: 'accounting-voucher', component: { template: '<div />' } },
      { path: '/facturacion/resoluciones', name: 'einvoicing-resolutions', component: { template: '<div />' } },
      { path: '/facturacion/habilitacion', name: 'einvoicing-enablement', component: { template: '<div />' } },
      ...purchasesModule.routes,
    ],
  });
  await router.push(path);
  return router;
}

/** Respuestas de GET por URL (la primera clave que coincide al inicio). */
function getRoutes(map: Record<string, unknown>) {
  vi.mocked(http.get).mockImplementation(async (url: string) => {
    if (url in map) return map[url] as never;
    const k = Object.keys(map).find((p) => url.startsWith(p));
    if (k) return map[k] as never;
    if (url === '/locations') return [{ id: 'l1', name: 'Principal' }] as never;
    return [] as never;
  });
}

const SETTINGS = { withholdingAgent: true, reteIvaAgent: false, reteIcaPerMil: 0, ivaDeductible: true, accountingConfigured: true, expenseCategories: [] };

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  vi.mocked(http.get).mockReset();
  vi.mocked(http.post).mockReset();
  vi.mocked(http.put).mockReset();
  vi.mocked(api.post).mockReset();
  document.body.innerHTML = '';
});

// ───────────────────────── Acceso por rol y plan ─────────────────────────

describe('acceso por rol y plan', () => {
  it('registran OWNER/ADMIN/ACCOUNTANT; READONLY consulta; WAREHOUSE recibe; cajero solo caja menor; sin plan: candado', () => {
    expect(purchasesAccess('OWNER', PRO)).toBe('manage');
    expect(purchasesAccess('ACCOUNTANT', PRO)).toBe('manage');
    expect(purchasesAccess('READONLY', PRO)).toBe('view');
    expect(purchasesAccess('WAREHOUSE', PRO)).toBe('receive');
    expect(purchasesAccess('CASHIER', PRO)).toBe('pettyCash');
    expect(purchasesAccess('SELLER', PRO)).toBe('pettyCash');
    expect(purchasesAccess('CHAT_AGENT', PRO)).toBe('hidden');
    expect(purchasesAccess('OWNER', ['bot'])).toBe('locked');
    expect(purchasesAccess('WAREHOUSE', ['bot'])).toBe('hidden');
  });

  it('la navegación usa la función `accounting` y las rutas de escritura excluyen a solo lectura y bodega', () => {
    const nav = navItems.find((i) => i.id === 'purchases')!;
    expect(nav.feature).toBe('accounting');
    expect(nav.roles).toContain('WAREHOUSE');
    const children = purchasesModule.routes[0]!.children!;
    const roles = (name: string) => children.find((c) => c.name === name)!.meta!.roles as Role[];
    const as = (r: Role): GuardAuth => ({ isAuthenticated: true, onboardingPending: false, hasMerchant: true, hasRole: (...x: Role[]) => x.includes(r) });
    const guard = (name: string, r: Role) => resolveGuard({ meta: { roles: roles(name) }, fullPath: '/compras', name }, as(r));
    expect(guard('purchase-new', 'READONLY')).toEqual({ name: 'forbidden' });
    expect(guard('expense-new', 'WAREHOUSE')).toEqual({ name: 'forbidden' });
    expect(guard('purchases-payables', 'WAREHOUSE')).toEqual({ name: 'forbidden' });
    expect(guard('purchases-receive', 'WAREHOUSE')).toBe(true);
    expect(guard('purchase-invoice', 'WAREHOUSE')).toBe(true);
    expect(guard('purchases-petty-cash', 'CASHIER')).toBe(true);
    expect(guard('purchases-payables', 'READONLY')).toBe(true);
  });

  it('el bodeguero solo ve «Mercancía por recibir» y «Caja menor» en el menú de la sección', async () => {
    login('WAREHOUSE');
    const router = await makeRouter('/compras/por-recibir');
    getRoutes({});
    const w = mount(PurchasesLayout, { global: { plugins: [router], stubs: { RouterView: true } } });
    const links = w.findAll('nav a').map((a) => a.text());
    expect(links).toEqual(['Mercancía por recibir', 'Caja menor']);
    expect(w.text()).not.toContain('Modo contador');
  });

  it('sin la función en el plan muestra la tarjeta de mejora', async () => {
    login('OWNER', ['bot']);
    const router = await makeRouter('/compras');
    const w = mount(PurchasesLayout, { global: { plugins: [router] } });
    expect(w.text()).toContain('Compras, gastos y proveedores');
    expect(w.text()).toContain('Mejora tu plan');
    expect(http.get).not.toHaveBeenCalled();
  });

  it('solo lectura: inicio sin botones de registro y detalle sin pagar, anular ni nota crédito', async () => {
    login('READONLY');
    getRoutes({ '/purchases/payables': { date: '2026-12-02', totals: { total: 0, dueThisWeek: 0, overdue: 0, suppliers: 0, invoices: 0 }, message: '', suppliers: [] }, '/purchases/invoices': { items: [], total: 0, page: 1, pageSize: 1 } });
    const router = await makeRouter('/compras');
    const home = mount(PurchasesHomePage, { global: { plugins: [router] } });
    await flushPromises();
    expect(home.find('[data-testid="home-actions"]').exists()).toBe(false);

    getRoutes({ '/purchases/invoices/i1': { id: 'i1', type: 'INVOICE', status: 'REGISTERED', paymentStatus: 'OPEN', supplier: { id: 't1', name: 'Arroz SA' }, supplierInvoiceNumber: 'F1', issueDate: '2026-12-01', dueDate: '2026-12-31', locationId: 'l1', total: 119000, payable: 119000, balance: 119000, lines: [{ id: 'x', lineNo: 1, variantId: 'v1', description: 'Arroz', quantity: 10, unitCost: 10000, total: 119000 }] } });
    await router.push('/compras/facturas/i1');
    const w = mount(PurchaseDetailPage, { global: { plugins: [router] } });
    await flushPromises();
    expect(w.text()).toContain('$119.000');
    expect(w.find('[data-testid="pur-pay"]').exists()).toBe(false);
    expect(w.text()).not.toContain('Anular');
    expect(w.text()).not.toContain('Nota crédito');
  });

  it('el bodeguero ve la compra sin costos y puede confirmar la recepción', async () => {
    login('WAREHOUSE');
    getRoutes({ '/purchases/invoices/i2': { id: 'i2', type: 'INVOICE', status: 'PENDING_RECEPTION', statusLabel: 'Mercancía por recibir', supplier: { id: 't1', name: 'Arroz SA' }, supplierInvoiceNumber: 'F2', issueDate: '2026-12-01', locationId: 'l1', lines: [{ id: 'x', lineNo: 1, variantId: 'v1', description: 'Arroz 500 g', quantity: 24 }] } });
    const router = await makeRouter('/compras/facturas/i2');
    const w = mount(PurchaseDetailPage, { global: { plugins: [router] } });
    await flushPromises();
    expect(w.text()).toContain('Arroz 500 g');
    expect(w.text()).not.toContain('Costo unitario');
    expect(w.text()).not.toContain('Saldo');
    expect(w.find('[data-testid="pur-receive"]').exists()).toBe(true);
    expect(w.find('[data-testid="pur-pay"]').exists()).toBe(false);
  });
});

// ───────────────────────── Registrar compra ─────────────────────────

describe('registrar compra', () => {
  const PREVIEW = {
    lines: [{ base: 1_000_000, tax: 190_000, deductibleIva: 190_000, nonDeductibleTax: 0, total: 1_190_000 }],
    withholdings: [{ kind: 'RETEFUENTE', concept: 'COMPRAS', label: 'Retención en la fuente · Compras', base: 1_000_000, rate: 2.5, amount: 25_000 }],
    totals: { subtotal: 1_000_000, discount: 0, tax: 190_000, deductibleIva: 190_000, nonDeductibleTax: 0, total: 1_190_000, withholding: 25_000, payable: 1_165_000 },
    suggestSupportDocument: false,
  };

  it('valida en español y arma el cuerpo del API', () => {
    const f: PurchaseFormState = { thirdPartyId: null, supplier: null, supplierInvoiceNumber: '', issueDate: '2026-12-01', dueDate: '2026-11-01', locationId: '', cufe: 'xyz', receivedDocumentId: null, pendingReception: false, notes: '', noWithholdings: false, lines: [] };
    const e = purchaseFormErrors(f);
    expect(e.supplier).toBe('Elige o crea el proveedor');
    expect(e.dueDate).toMatch(/antes de la fecha/);
    expect(e.locationId).toBe('Elige la sede');
    expect(e.cufe).toMatch(/CUFE/);
    expect(e.lines).toBe('Agrega al menos una línea');
  });

  it('muestra el resumen del servidor (IVA, retención explicada, lo que debes) y envía la compra', async () => {
    login('OWNER');
    getRoutes({ '/purchases/settings': SETTINGS });
    vi.mocked(http.post).mockImplementation(async (url: string) => (url.endsWith('/preview') ? PREVIEW : { id: 'inv1', supplier: { id: 't1', name: 'Arroz SA' }, balance: 1_165_000, suggestSupportDocument: false }) as never);
    const router = await makeRouter('/compras/nueva');
    const w = mount(PurchaseFormPage, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    const vm = w.vm as unknown as { form: PurchaseFormState; runPreview: () => Promise<void>; submit: () => Promise<void> };
    expect(vm.form.locationId).toBe('l1');
    Object.assign(vm.form, { thirdPartyId: 't1', supplierInvoiceNumber: 'FE-77', dueDate: '2026-12-31', pendingReception: true });
    Object.assign(vm.form.lines[0]!, { variantId: 'v1', variantLabel: 'Arroz', quantity: 100, unitCost: 10_000, taxCode: 'IVA_19' });
    await vm.runPreview();
    await flushPromises();
    expect(http.post).toHaveBeenCalledWith('/purchases/invoices/preview', expect.objectContaining({ thirdPartyId: 't1', lines: [expect.objectContaining({ variantId: 'v1', quantity: 100, unitCost: 10_000, taxCode: 'IVA_19' })] }), { silent: true });
    const summary = w.get('[data-testid="pur-summary"]').text();
    expect(summary).toContain('$1.190.000');
    expect(w.get('[data-testid="pur-withholdings"]').text()).toContain('Le descuentas $25.000 al proveedor');
    expect(w.get('[data-testid="pur-payable"]').text()).toBe('$1.165.000');

    await vm.submit();
    await flushPromises();
    expect(http.post).toHaveBeenCalledWith('/purchases/invoices', {
      thirdPartyId: 't1',
      supplierInvoiceNumber: 'FE-77',
      issueDate: expect.any(String),
      dueDate: '2026-12-31',
      locationId: 'l1',
      pendingReception: true,
      lines: [{ variantId: 'v1', quantity: 100, unitCost: 10_000, discount: 0, taxCode: 'IVA_19' }],
    });
    expect(router.currentRoute.value.name).toBe('purchase-invoice');
    w.unmount();
  });

  it('sugiere el documento soporte cuando el servidor lo indica', async () => {
    login('OWNER');
    getRoutes({ '/purchases/settings': SETTINGS });
    vi.mocked(http.post).mockResolvedValue({ ...PREVIEW, withholdings: [], suggestSupportDocument: true } as never);
    const router = await makeRouter('/compras/nueva');
    const w = mount(PurchaseFormPage, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    const vm = w.vm as unknown as { form: PurchaseFormState; runPreview: () => Promise<void> };
    Object.assign(vm.form, { thirdPartyId: 't9', supplierInvoiceNumber: 'R-1' });
    Object.assign(vm.form.lines[0]!, { kind: 'expense', description: 'Arreglo de vitrina', expenseCategory: 'MAINTENANCE', quantity: 1, unitCost: 200_000, taxCode: 'EXCLUIDO' });
    await vm.runPreview();
    await flushPromises();
    expect(w.get('[data-testid="pur-suggest-ds"]').text()).toContain('documento soporte');
    w.unmount();
  });
});

// ───────────────────────── Proveedor rápido ─────────────────────────

describe('crear proveedor desde el formulario', () => {
  it('muestra el DV del NIT y crea el tercero con rol Proveedor, régimen y responsabilidades', async () => {
    login('OWNER');
    vi.mocked(http.post).mockResolvedValue({ id: 't5', name: 'Distribuidora Andina SAS', docType: 'NIT', docNumber: '900123456', roles: ['SUPPLIER'] } as never);
    const w = mount(QuickSupplierDialog, { props: { open: true }, attachTo: document.body });
    await flushPromises();
    const body = document.body;
    const set = async (sel: string, v: string) => {
      const el = body.querySelector<HTMLInputElement | HTMLSelectElement>(sel)!;
      el.value = v;
      el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input'));
      await flushPromises();
    };
    await set('#pur-sup-docnumber', '900123456');
    expect((body.querySelector('[data-testid="pur-sup-dv"]') as HTMLInputElement).value).toBe('8');
    await set('#pur-sup-name', 'Distribuidora Andina SAS');
    const regime = body.querySelector<HTMLSelectElement>('#pur-sup-regime')!;
    regime.selectedIndex = [...regime.options].findIndex((o) => o.text === 'Responsable de IVA');
    regime.dispatchEvent(new Event('change'));
    (body.querySelector('#pur-sup-resp-O-13') as HTMLElement).click();
    await flushPromises();
    (body.querySelector('[data-testid="pur-sup-save"]') as HTMLButtonElement).click();
    body.querySelector<HTMLFormElement>('#pur-supplier-form')!.dispatchEvent(new Event('submit'));
    await flushPromises();
    expect(http.post).toHaveBeenCalledWith('/accounting/third-parties', expect.objectContaining({ docType: 'NIT', docNumber: '900123456', name: 'Distribuidora Andina SAS', personType: 'JURIDICA', roles: ['SUPPLIER'], regime: 'RESPONSABLE_IVA', responsibilities: ['O-13'] }));
    expect(w.emitted('saved')?.[0]?.[0]).toMatchObject({ id: 't5' });
    w.unmount();
  });
});

// ───────────────────────── Factura electrónica recibida ─────────────────────────

const RECEIVED: ReceivedDocument = {
  id: 'r1',
  cufe: 'a'.repeat(96),
  number: 'FEP1234',
  issueDate: '2026-11-20',
  dueDate: '2026-12-20',
  currency: 'COP',
  status: 'RECEIVED',
  statusLabel: 'Recibida (sin acuse)',
  supplier: { docType: 'NIT', docNumber: '800199436', dv: 4, name: 'Granos del Valle SAS', personType: 'JURIDICA', regime: 'RESPONSABLE_IVA', responsibilities: ['O-13'], email: 'fe@granos.co', thirdPartyId: null },
  lines: [
    { lineNumber: 1, description: 'Arroz 500 g', quantity: 10, unitPrice: 2000, discount: 0, subtotal: 20000, taxCode: 'IVA_19', ivaRate: 19, iva: 3800, supplierCode: 'ARZ-500', barcode: null, variantId: 'v1', matchedBy: 'EQUIVALENCE', variant: { id: 'v1', sku: 'ARZ', name: 'Arroz' } },
    { lineNumber: 2, description: 'Flete', quantity: 1, unitPrice: 15000, discount: 0, subtotal: 15000, taxCode: 'EXCLUIDO', ivaRate: null, iva: 0, supplierCode: 'FLT', barcode: null, variantId: null, matchedBy: null, variant: null },
    { lineNumber: 3, description: 'Queso', quantity: 2.5, unitPrice: 20000, discount: 0, subtotal: 50000, taxCode: 'EXCLUIDO', ivaRate: null, iva: 0, supplierCode: null, barcode: null, variantId: null, matchedBy: null, variant: null },
  ],
  totals: { subtotal: 85000, iva: 3800, total: 88800 },
  events: [],
  allowedEvents: undefined,
  decisionDeadline: null,
  purchaseInvoiceId: null,
  linked: false,
};

describe('cargar factura electrónica y registrarla como compra', () => {
  it('sube el XML y abre el borrador; un error de comprador distinto se explica en palabras sencillas', async () => {
    login('OWNER');
    getRoutes({ '/einvoicing/received': { items: [], total: 0, page: 1, pageSize: 20 } });
    vi.mocked(api.post).mockResolvedValueOnce({ data: RECEIVED } as never);
    const router = await makeRouter('/compras/facturas-electronicas');
    const w = mount(ReceivedInvoicesPage, { global: { plugins: [router] } });
    await flushPromises();
    const vm = w.vm as unknown as { onFiles: (f: File[]) => Promise<void> };
    await vm.onFiles([new File(['<Invoice/>'], 'f.xml', { type: 'text/xml' })]);
    await flushPromises();
    expect(vi.mocked(api.post).mock.calls[0]![0]).toBe('/einvoicing/received/upload');
    expect(router.currentRoute.value.name).toBe('purchases-received-detail');
    expect(router.currentRoute.value.params.id).toBe('r1');

    await router.push('/compras/facturas-electronicas');
    vi.mocked(api.post).mockRejectedValueOnce(Object.assign(new Error('x'), { isAxiosError: true, response: { status: 400, data: { statusCode: 400, code: 'RECEIVER_MISMATCH', message: 'El NIT del comprador no coincide' } } }) as never);
    await vm.onFiles([new File(['<Invoice/>'], 'g.xml')]);
    await flushPromises();
    expect(w.get('[data-testid="rcv-error"]').text()).toContain('Esta factura no es para tu negocio');
  });

  it('prellena la compra, pide asignar lo que no reconoció y la registra con receivedDocumentId y el código del proveedor', async () => {
    login('OWNER');
    getRoutes({ '/einvoicing/received/r1': RECEIVED, '/purchases/settings': SETTINGS });
    vi.mocked(http.post).mockImplementation(async (url: string) => (url.endsWith('/preview') ? null : { id: 'inv9', supplier: { id: 'tnew', name: 'Granos' }, balance: 1 }) as never);
    const router = await makeRouter('/compras/nueva?recibida=r1');
    const w = mount(PurchaseFormPage, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    const vm = w.vm as unknown as { form: PurchaseFormState; submit: () => Promise<void> };
    expect(vm.form.receivedDocumentId).toBe('r1');
    expect(vm.form.supplier).toEqual({ docType: 'NIT', docNumber: '800199436', name: 'Granos del Valle SAS', personType: 'JURIDICA', regime: 'RESPONSABLE_IVA', responsibilities: ['O-13'], email: 'fe@granos.co' });
    expect(w.get('[data-testid="pur-quick-supplier"]').text()).toContain('Granos del Valle SAS');
    expect(vm.form.lines[0]).toMatchObject({ variantId: 'v1', supplierCode: 'ARZ-500', quantity: 10, unitCost: 2000, taxCode: 'IVA_19' });

    await vm.submit();
    await flushPromises();
    expect(http.post).not.toHaveBeenCalledWith('/purchases/invoices', expect.anything());
    expect(w.text()).toContain('Elige el producto del catálogo o cámbialo a gasto');
    expect(w.text()).toContain('La factura trae 2,5: elige la unidad de compra');

    // El flete va como gasto; el queso (2,5 kg) como gasto por el total.
    Object.assign(vm.form.lines[1]!, { kind: 'expense', expenseCategory: 'TRANSPORT' });
    const btn = w.findAll('button').find((b) => b.text() === 'Registrar como gasto por el total')!;
    await btn.trigger('click');
    expect(vm.form.lines[2]).toMatchObject({ kind: 'expense', quantity: 1, unitCost: 50_000 });

    await vm.submit();
    await flushPromises();
    expect(http.post).toHaveBeenCalledWith(
      '/purchases/invoices',
      expect.objectContaining({
        receivedDocumentId: 'r1',
        cufe: RECEIVED.cufe,
        supplierInvoiceNumber: 'FEP1234',
        issueDate: '2026-11-20',
        dueDate: '2026-12-20',
        supplier: expect.objectContaining({ docType: 'NIT', docNumber: '800199436' }),
        lines: [
          expect.objectContaining({ variantId: 'v1', supplierCode: 'ARZ-500', quantity: 10, unitCost: 2000 }),
          expect.objectContaining({ description: 'Flete', expenseCategory: 'TRANSPORT', quantity: 1, unitCost: 15_000 }),
          expect.objectContaining({ description: expect.stringContaining('Queso'), expenseCategory: 'OTHER', quantity: 1, unitCost: 50_000 }),
        ],
      }),
    );
    w.unmount();
  });

  it('usa el tercero existente si el NIT ya está registrado', () => {
    const d = draftFromReceived({ ...RECEIVED, supplier: { ...RECEIVED.supplier, thirdPartyId: 't77' } });
    expect(d.form.thirdPartyId).toBe('t77');
    expect(d.form.supplier).toBeNull();
    const other = draftFromReceived({ ...RECEIVED, supplier: { ...RECEIVED.supplier, docType: 'PASAPORTE', docNumber: 'AB123' } });
    expect(other.form.supplier?.docType).toBe('PP');
  });
});

// ───────────────────────── RADIAN ─────────────────────────

describe('eventos RADIAN', () => {
  const ev = (code: '030' | '032' | '033' | '031') => ({ id: code, code, name: '', short: code, explanation: '', reasonCode: null, reason: null, note: null, status: 'ACCEPTED', createdAt: '2026-11-21T10:00:00Z' });

  it('muestra solo los pasos permitidos en orden: 030 → 032 → 033 / 031', () => {
    expect(radianButtons({ events: [] }).map((b) => b.code)).toEqual(['030']);
    expect(radianButtons({ events: [ev('030')] }).map((b) => b.code)).toEqual(['032']);
    expect(radianButtons({ events: [ev('030'), ev('032')] }).map((b) => b.code)).toEqual(['033', '031']);
    expect(radianButtons({ events: [ev('030'), ev('032'), ev('033')] })).toEqual([]);
    // El API manda (allowedEvents), pero siempre en el orden legal.
    expect(radianButtons({ events: [], allowedEvents: [{ code: '031', name: 'R', short: 'Reclamar', explanation: 'x' }, { code: '033', name: 'A', short: 'Aceptar', explanation: 'y' }] }).map((b) => b.code)).toEqual(['033', '031']);
  });

  it('cada botón trae su explicación; el reclamo exige motivo y se envía con él', async () => {
    login('OWNER');
    const doc = { ...RECEIVED, status: 'GOODS_RECEIVED' as const, events: [ev('030'), ev('032')], decisionDeadline: '2026-11-26' };
    vi.mocked(http.post).mockResolvedValue({ ...doc, status: 'CLAIMED', events: [...doc.events, ev('031')] } as never);
    const router = await makeRouter('/compras');
    const w = mount(RadianActions, { props: { doc, canSend: true, hasEInvoicing: true }, attachTo: document.body, global: { plugins: [router] } });
    expect(w.find('[data-testid="radian-030"]').exists()).toBe(false);
    expect(w.text()).toContain('Aceptas la factura');
    expect(w.text()).toContain('Reclamas porque algo no está bien');
    expect(w.text()).toContain('26/11/2026');
    await w.get('[data-testid="radian-031"]').trigger('click');
    await flushPromises();
    document.body.querySelector<HTMLFormElement>('#radian-form')!.dispatchEvent(new Event('submit'));
    await flushPromises();
    expect(http.post).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('Elige el motivo del reclamo');
    const sel = document.body.querySelector<HTMLSelectElement>('#radian-reason')!;
    sel.selectedIndex = 2;
    sel.dispatchEvent(new Event('change'));
    await flushPromises();
    document.body.querySelector<HTMLFormElement>('#radian-form')!.dispatchEvent(new Event('submit'));
    await flushPromises();
    expect(http.post).toHaveBeenCalledWith('/einvoicing/received/r1/events', { code: '031', reason: '02' });
    expect(w.emitted('updated')?.[0]?.[0]).toMatchObject({ status: 'CLAIMED' });
    w.unmount();
  });

  it('solo lectura ve el siguiente paso pero no puede enviarlo', async () => {
    const router = await makeRouter('/compras');
    const w = mount(RadianActions, { props: { doc: RECEIVED, canSend: false, hasEInvoicing: true }, global: { plugins: [router] } });
    expect(w.find('[data-testid="radian-030"]').exists()).toBe(false);
    expect(w.text()).toContain('Siguiente paso: Acuse de recibo');
  });

  it('traduce los errores del API a palabras sencillas', () => {
    const err = (code: string) => Object.assign(new Error('x'), { isAxiosError: true, response: { status: 409, data: { statusCode: 409, code, message: 'tech' } } });
    expect(friendlyError(err('RADIAN_DEADLINE_PASSED'))).toContain('3 días hábiles');
    expect(friendlyError(err('OTRO'))).toBe('tech');
  });
});

// ───────────────────────── Gasto rápido ─────────────────────────

describe('registrar gasto', () => {
  const base = (): ExpenseFormState => ({ amount: 119_000, iva: null, date: '2026-12-01', category: 'INTERNET_PHONE', description: '', onCredit: false, method: 'CASH', fromAccountId: null, thirdPartyId: null, supplierInvoiceNumber: '', dueDate: '', locationId: '' });

  it('pagado sale de caja; a crédito exige proveedor', () => {
    expect(expenseErrors(base())).toEqual({});
    expect(expensePayload(base())).toEqual({ date: '2026-12-01', category: 'INTERNET_PHONE', amount: 119_000, description: 'Internet y teléfono', onCredit: false, method: 'CASH' });
    expect(expenseErrors({ ...base(), onCredit: true }).supplier).toBe('Para dejarlo por pagar, indica a quién le debes');
    expect(expensePayload({ ...base(), onCredit: true, thirdPartyId: 't1', fromAccountId: 'acc' })).toEqual({ date: '2026-12-01', category: 'INTERNET_PHONE', amount: 119_000, description: 'Internet y teléfono', onCredit: true, thirdPartyId: 't1' });
    expect(expenseErrors({ ...base(), iva: 119_000 }).iva).toMatch(/menor/);
    expect(expenseErrors({ ...base(), amount: 10.5 }).amount).toMatch(/pesos enteros/);
  });

  it('sin la función `ai` no aparece «Leer la foto con IA»; con Distribuidor sí', async () => {
    login('OWNER', PRO);
    getRoutes({});
    const router = await makeRouter('/compras/gastos/nuevo');
    const a = mount(ExpenseFormPage, { global: { plugins: [router] } });
    await flushPromises();
    expect(a.find('[data-testid="exp-ai"]').exists()).toBe(false);
    expect(a.text()).toContain('Mejora tu plan');
    a.unmount();

    setActivePinia(createPinia());
    login('OWNER', DISTRIBUTOR);
    const b = mount(ExpenseFormPage, { global: { plugins: [router] } });
    await flushPromises();
    expect(b.find('[data-testid="exp-ai"]').exists()).toBe(true);
    b.unmount();
  });

  it('a crédito sin proveedor no se envía; con proveedor queda por pagar y ofrece «Registrar otro»', async () => {
    login('OWNER');
    getRoutes({});
    vi.mocked(http.post).mockResolvedValue({ id: 'e1', type: 'EXPENSE', total: 300_000, expenseCategoryLabel: 'Publicidad', lines: [] } as never);
    const router = await makeRouter('/compras/gastos/nuevo');
    const w = mount(ExpenseFormPage, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    await w.get('#exp-amount').setValue('300000');
    await w.get('[data-testid="exp-cat-ADVERTISING"]').trigger('click');
    await w.get('[data-testid="exp-credit"]').trigger('click');
    await w.get('form').trigger('submit');
    await flushPromises();
    expect(http.post).not.toHaveBeenCalled();
    expect(w.text()).toContain('indica a quién le debes');
    (w.vm as unknown as { form: ExpenseFormState }).form.thirdPartyId = 't3';
    await w.get('form').trigger('submit');
    await flushPromises();
    expect(http.post).toHaveBeenCalledWith('/purchases/expenses', expect.objectContaining({ amount: 300_000, category: 'ADVERTISING', onCredit: true, thirdPartyId: 't3' }));
    expect(w.get('[data-testid="exp-success"]').text()).toContain('Quedó por pagar');
    await w.get('[data-testid="exp-another"]').trigger('click');
    expect(w.find('[data-testid="exp-success"]').exists()).toBe(false);
    w.unmount();
  });
});

// ───────────────────────── Pagos ─────────────────────────

describe('pagos a proveedores', () => {
  const rows = (): AllocationRow[] => [
    { invoiceId: 'a', label: 'F1', balance: 100_000, selected: true, amount: 100_000 },
    { invoiceId: 'b', label: 'F2', balance: 50_000, selected: true, amount: 20_000 },
    { invoiceId: 'c', label: 'F3', balance: 70_000, selected: false, amount: 70_000 },
  ];

  it('suma solo las facturas marcadas y no deja pagar más del saldo', () => {
    expect(allocationCheck(rows())).toMatchObject({ ok: true, total: 120_000, count: 2 });
    const over = rows();
    over[1]!.amount = 60_000;
    expect(allocationCheck(over).errors.b).toBe('Es más de lo que debes en esta factura');
    expect(allocationCheck(over).ok).toBe(false);
    const none = rows().map((r) => ({ ...r, selected: false }));
    expect(allocationCheck(none).message).toBe('Elige al menos una factura para pagar');
    const zero = rows();
    zero[0]!.amount = 0;
    expect(allocationCheck(zero).errors.a).toMatch(/mayor a \$0/);
    expect(paymentPayload('t1', rows(), { date: '2026-12-02', method: 'TRANSFER', fromAccountId: null, reference: ' TX-9 ' })).toEqual({
      thirdPartyId: 't1',
      date: '2026-12-02',
      method: 'TRANSFER',
      reference: 'TX-9',
      amount: 120_000,
      allocations: [
        { invoiceId: 'a', amount: 100_000 },
        { invoiceId: 'b', amount: 20_000 },
      ],
    });
  });

  it('el diálogo paga varias facturas con abono parcial', async () => {
    login('OWNER');
    getRoutes({
      '/purchases/payables/t1': {
        supplier: { id: 't1', name: 'Arroz SA' },
        balance: 150_000,
        invoices: [
          { id: 'a', type: 'INVOICE', supplierInvoiceNumber: 'F1', issueDate: '2026-11-01', dueDate: '2026-11-30', total: 100_000, payable: 100_000, paid: 0, credited: 0, balance: 100_000, paymentStatus: 'OVERDUE' },
          { id: 'b', type: 'INVOICE', supplierInvoiceNumber: 'F2', issueDate: '2026-11-15', dueDate: '2026-12-15', total: 50_000, payable: 50_000, paid: 0, credited: 0, balance: 50_000, paymentStatus: 'OPEN' },
        ],
        payments: [],
        creditNotes: [],
      },
    });
    vi.mocked(http.post).mockResolvedValue({ id: 'p1', amount: 130_000 } as never);
    const w = mount(PayDialog, { props: { open: true, thirdPartyId: 't1', supplierName: 'Arroz SA', invoiceIds: ['a', 'b'] }, attachTo: document.body });
    await flushPromises();
    const body = document.body;
    expect(body.querySelector('[data-testid="pur-pay-total"]')!.textContent).toContain('$150.000');
    const amt = body.querySelector<HTMLInputElement>('#pur-pay-amt-b')!;
    amt.value = '80000';
    amt.dispatchEvent(new Event('input'));
    await flushPromises();
    body.querySelector<HTMLFormElement>('#pur-pay-form')!.dispatchEvent(new Event('submit'));
    await flushPromises();
    expect(http.post).not.toHaveBeenCalledWith('/purchases/payments', expect.anything());
    expect(body.textContent).toContain('Es más de lo que debes en esta factura');
    amt.value = '30000';
    amt.dispatchEvent(new Event('input'));
    await flushPromises();
    expect(body.querySelector('[data-testid="pur-pay-total"]')!.textContent).toContain('$130.000');
    body.querySelector<HTMLFormElement>('#pur-pay-form')!.dispatchEvent(new Event('submit'));
    await flushPromises();
    expect(http.post).toHaveBeenCalledWith('/purchases/payments', expect.objectContaining({ thirdPartyId: 't1', method: 'CASH', amount: 130_000, allocations: [{ invoiceId: 'a', amount: 100_000 }, { invoiceId: 'b', amount: 30_000 }] }));
    expect(w.emitted('paid')).toBeTruthy();
    w.unmount();
  });

  it('la antigüedad muestra cada tramo y los totales', async () => {
    const report: AgingReport = {
      date: '2026-12-02',
      buckets: [
        { key: 'notDue', label: 'Por vencer' },
        { key: 'd0_30', label: '0 a 30 días' },
        { key: 'd31_60', label: '31 a 60 días' },
        { key: 'd61_90', label: '61 a 90 días' },
        { key: 'd90plus', label: 'Más de 90 días' },
      ],
      rows: [{ thirdPartyId: 't1', supplier: 'Arroz SA', document: '900123456-8', notDue: 50_000, d0_30: 0, d31_60: 0, d61_90: 0, d90plus: 200_000, total: 250_000, invoices: 2 }],
      totals: { notDue: 50_000, d0_30: 0, d31_60: 0, d61_90: 0, d90plus: 200_000, total: 250_000 },
    };
    const router = await makeRouter('/compras');
    const w = mount(AgingTable, { props: { report }, global: { plugins: [router] } });
    const head = w.findAll('th').map((t) => t.text());
    expect(head).toEqual(['Proveedor', 'Por vencer', '0 a 30 días', '31 a 60 días', '61 a 90 días', 'Más de 90 días', 'Total']);
    const row = w.get('[data-testid="aging-row-t1"]');
    expect(row.text()).toContain('Arroz SA');
    expect(row.findAll('td')[5]!.classes()).toContain('text-danger');
    expect(row.findAll('td')[5]!.text()).toBe('$200.000');
    expect(w.get('[data-testid="aging-totals"]').text()).toContain('$250.000');
  });
});

// ───────────────────────── Caja menor ─────────────────────────

describe('caja menor', () => {
  it('el reembolso muestra lo que se va a registrar y repone el fondo', async () => {
    login('ADMIN');
    const fund = { id: 'f1', locationId: 'l1', name: 'Caja menor centro', custodianUserId: 'u2', custodianName: 'Luis', amount: 500_000, balance: 380_000, accountCode: '11051001', active: true, pendingExpenses: { count: 2, total: 120_000 } };
    getRoutes({
      '/purchases/petty-cash/funds/f1': {
        ...fund,
        movements: [
          { id: 'm1', type: 'EXPENSE', typeLabel: 'Gasto', date: '2026-12-01', amount: 70_000, category: 'TRANSPORT', categoryLabel: 'Transporte', reimbursed: false },
          { id: 'm2', type: 'EXPENSE', typeLabel: 'Gasto', date: '2026-12-01', amount: 50_000, category: 'CLEANING', categoryLabel: 'Aseo', reimbursed: false },
        ],
      },
      '/purchases/petty-cash/funds': [fund],
    });
    vi.mocked(http.post).mockResolvedValue({ reimbursementId: 'r1', total: 120_000, expenses: 2, fund } as never);
    const router = await makeRouter('/compras/caja-menor');
    const w = mount(PettyCashPage, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    expect(w.text()).toContain('$380.000');
    expect(w.text()).toContain('2 gastos por reembolsar');
    await w.get('[data-testid="pc-reimburse"]').trigger('click');
    await flushPromises();
    const preview = document.body.querySelector('[data-testid="pc-reimburse-preview"]')!.textContent!;
    expect(preview).toContain('Gasto · Transporte');
    expect(preview).toContain('$70.000');
    expect(document.body.querySelector('[data-testid="pc-reimburse-total"]')!.textContent).toBe('$120.000');
    (document.body.querySelector('[data-testid="pc-reimburse-confirm"]') as HTMLButtonElement).click();
    await flushPromises();
    expect(http.post).toHaveBeenCalledWith('/purchases/petty-cash/funds/f1/reimburse', { date: expect.any(String), method: 'TRANSFER' });
    w.unmount();
  });

  it('el cajero responsable puede registrar gastos en su fondo pero no reembolsar', async () => {
    login('CASHIER', PRO, 'u2');
    const fund = { id: 'f1', locationId: 'l1', name: 'Caja', custodianUserId: 'u2', custodianName: 'Luis', amount: 100_000, balance: 100_000, accountCode: null, active: true, pendingExpenses: { count: 0, total: 0 } };
    getRoutes({ '/purchases/petty-cash/funds/f1': { ...fund, movements: [] }, '/purchases/petty-cash/funds': [fund] });
    const router = await makeRouter('/compras/caja-menor');
    const w = mount(PettyCashPage, { global: { plugins: [router] } });
    await flushPromises();
    expect(w.find('[data-testid="pc-expense"]').exists()).toBe(true);
    expect(w.find('[data-testid="pc-reimburse"]').exists()).toBe(false);
    expect(w.text()).not.toContain('Nuevo fondo');
  });
});

// ───────────────────────── Resumen contable ─────────────────────────

describe('resumen contable: gastos y cuentas por pagar', () => {
  const summary: MonthSummary = {
    sales: 1_000_000,
    costOfSales: 400_000,
    grossProfit: 600_000,
    expenses: 100_000,
    profit: 500_000,
    cash: 0,
    banks: 0,
    pending: { count: 0, items: [] },
    spent: 1_119_000,
    spentBreakdown: { total: 1_119_000, expenses: 1_000_000, services: 119_000, pettyCash: 0, link: '/compras/gastos' },
    payablesDetail: { total: 2_500_000, dueThisWeek: 300_000, overdue: 150_000, link: '/compras/por-pagar' },
  };
  const stubs = { RouterLink: { props: ['to'], template: '<a :data-to="JSON.stringify(to)"><slot /></a>' } };

  it('muestra «Lo que gastaste» y «Lo que debes a proveedores» con lo vencido y el botón Pagar', () => {
    login('OWNER');
    const w = mount(MonthSummaryView, { props: { summary, month: '2026-12' }, global: { stubs } });
    const spent = w.get('[data-testid="acc-card-spent"]');
    expect(spent.text()).toContain('Lo que gastaste');
    expect(spent.text()).toContain('$1.119.000');
    expect(spent.get('a').attributes('data-to')).toBe('"/compras/gastos"');
    const pay = w.get('[data-testid="acc-card-payables"]');
    expect(pay.text()).toContain('Lo que debes a proveedores');
    expect(pay.text()).toContain('$2.500.000');
    expect(pay.text()).toContain('Vence esta semana: $300.000');
    expect(w.get('[data-testid="acc-payables-overdue"]').text()).toBe('Vencido: $150.000');
    expect(pay.text()).toContain('Pagar');
  });

  it('sin los campos nuevos (API anterior) no aparecen las tarjetas', () => {
    login('OWNER');
    const { spent: _s, spentBreakdown: _b, payablesDetail: _p, ...old } = summary;
    const w = mount(MonthSummaryView, { props: { summary: old, month: '2026-12' }, global: { stubs } });
    expect(w.find('[data-testid="acc-card-spent"]').exists()).toBe(false);
    expect(w.find('[data-testid="acc-card-payables"]').exists()).toBe(false);
  });
});

// ───────────────────────── Correcciones de la fase 2 ─────────────────────────

const KILO_UNITS = [{ variantId: 'v2', productId: 'p2', baseUnitName: 'Gramo', units: [{ id: 'su0', name: 'Gramo', factor: 1, isDefault: true }, { id: 'su1', name: 'Kilo', factor: 1000, isDefault: false }] }];

describe('unidades de compra y cantidades decimales', () => {
  it('helpers: la cantidad × factor debe dar unidades enteras; la unidad viaja en el payload', () => {
    const l = { ...emptyPurchaseLine('product'), variantId: 'v2', variantLabel: 'Queso', quantity: 12.5, unitCost: 9_000, units: KILO_UNITS[0]! };
    expect(unitOptions(l)).toEqual([{ value: '', label: 'Gramo' }, { value: 'su1', label: 'Kilo (1.000 Gramo)' }]);
    expect(lineError(l)).toMatch(/12,5 Gramo no es una cantidad entera/);
    applyUnit(l, 'su1');
    expect(l).toMatchObject({ saleUnitId: 'su1', unitName: 'Kilo', unitFactor: 1000 });
    expect(lineError(l)).toBeNull();
    expect(lineTotals(l)).toMatchObject({ base: 112_500 });
    expect(toLineInput(l)).toMatchObject({ variantId: 'v2', saleUnitId: 'su1', quantity: 12.5, unitCost: 9_000 });
    expect(lineError({ ...l, quantity: 1.2345 })).toMatch(/máximo 3 decimales/);
    applyUnit(l, null);
    expect(toLineInput(l).saleUnitId).toBeUndefined();
    // Gastos: cantidad entera.
    expect(lineError({ ...emptyPurchaseLine('expense'), description: 'Gasolina', quantity: 2.5, unitCost: 15_000 })).toMatch(/cantidad va entera/);
  });

  it('factura electrónica con 12,5: se elige «Kilo» y se registra con saleUnitId; muestra lo que entra al inventario', async () => {
    login('OWNER');
    const doc: ReceivedDocument = { ...RECEIVED, lines: [{ lineNumber: 1, description: 'Queso costeño', quantity: 12.5, unitCode: 'KGM', unitPrice: 9_000, discount: 0, subtotal: 112_500, taxCode: 'EXCLUIDO', ivaRate: null, iva: 0, supplierCode: 'QSO', barcode: null, variantId: 'v2', matchedBy: 'EQUIVALENCE', variant: { id: 'v2', sku: 'QSO', name: 'Queso' } }] };
    getRoutes({ '/einvoicing/received/r1': doc, '/purchases/settings': SETTINGS, '/purchases/units': KILO_UNITS });
    vi.mocked(http.post).mockImplementation(async (url: string) => (url.endsWith('/preview') ? null : { id: 'inv9', supplier: { id: 'tnew', name: 'Granos' }, balance: 1 }) as never);
    const router = await makeRouter('/compras/nueva?recibida=r1');
    const w = mount(PurchaseFormPage, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    const vm = w.vm as unknown as { form: PurchaseFormState; submit: () => Promise<void> };
    expect(vm.form.lines[0]).toMatchObject({ variantId: 'v2', quantity: 12.5, sourceQuantity: 12.5 });
    expect(http.get).toHaveBeenCalledWith('/purchases/units', expect.objectContaining({ params: { variantIds: 'v2' } }));
    await vm.submit();
    await flushPromises();
    expect(http.post).not.toHaveBeenCalledWith('/purchases/invoices', expect.anything());
    expect(w.text()).toContain('La factura trae 12,5: elige la unidad de compra');
    const sel = w.get('[data-testid="pur-line-0-unit"]').element as HTMLSelectElement;
    sel.selectedIndex = [...sel.options].findIndex((o) => o.text.startsWith('Kilo'));
    sel.dispatchEvent(new Event('change'));
    await flushPromises();
    expect(w.get('[data-testid="pur-line-0-base-qty"]').text()).toContain('12.500 Gramo');
    expect(w.text()).toContain('Costo por Kilo sin IVA');
    await vm.submit();
    await flushPromises();
    expect(http.post).toHaveBeenCalledWith('/purchases/invoices', expect.objectContaining({ lines: [expect.objectContaining({ variantId: 'v2', saleUnitId: 'su1', quantity: 12.5, unitCost: 9_000 })] }));
    w.unmount();
  });
});

describe('proveedor con un NIT que ya existe', () => {
  it('ofrece «Usar» el existente, le agrega el rol Proveedor y lo elige', async () => {
    login('ACCOUNTANT');
    const conflict = Object.assign(new Error('x'), { isAxiosError: true, response: { status: 409, data: { statusCode: 409, code: 'THIRD_PARTY_EXISTS', message: 'Ya tienes a Lácteos del Sur SAS con ese documento.', details: { thirdPartyId: 't9', name: 'Lácteos del Sur SAS', roles: ['CUSTOMER'], active: true, displayDocument: '900123456-8' } } } });
    vi.mocked(http.post).mockRejectedValueOnce(conflict as never);
    vi.mocked(http.patch).mockResolvedValueOnce({ id: 't9', name: 'Lácteos del Sur SAS' } as never);
    const w = mount(QuickSupplierDialog, { props: { open: true }, attachTo: document.body });
    await flushPromises();
    const body = document.body;
    const set = async (sel: string, v: string) => {
      const el = body.querySelector<HTMLInputElement>(sel)!;
      el.value = v;
      el.dispatchEvent(new Event('input'));
      await flushPromises();
    };
    await set('#pur-sup-docnumber', '900123456');
    await set('#pur-sup-name', 'Lacteos del sur');
    const decl = body.querySelector<HTMLSelectElement>('#pur-sup-declarant')!;
    decl.selectedIndex = [...decl.options].findIndex((o) => o.text === 'No declara renta');
    decl.dispatchEvent(new Event('change'));
    await flushPromises();
    body.querySelector<HTMLFormElement>('#pur-supplier-form')!.dispatchEvent(new Event('submit'));
    await flushPromises();
    expect(http.post).toHaveBeenCalledWith('/accounting/third-parties', expect.objectContaining({ docNumber: '900123456', declarant: false }));
    const box = body.querySelector('[data-testid="pur-sup-existing"]')!;
    expect(box.textContent).toContain('Ya tienes este proveedor');
    expect(box.textContent).toContain('Usar «Lácteos del Sur SAS»');
    (body.querySelector('[data-testid="pur-sup-use-existing"]') as HTMLButtonElement).click();
    await flushPromises();
    expect(http.patch).toHaveBeenCalledWith('/accounting/third-parties/t9', { roles: ['CUSTOMER', 'SUPPLIER'] });
    expect(w.emitted('saved')?.[0]?.[0]).toEqual({ id: 't9', name: 'Lácteos del Sur SAS' });
    w.unmount();
  });

  it('solo un 409 con el tercero se convierte en la oferta', () => {
    expect(existingThirdParty(new Error('x'))).toBeNull();
  });
});

describe('caja menor: responsable', () => {
  it('el contador elige al responsable con /purchases/team (nombre y rol, sin correo)', async () => {
    login('ACCOUNTANT');
    getRoutes({ '/purchases/petty-cash/funds': [], '/purchases/team': [{ id: 'u2', name: 'Luis', role: 'CASHIER' }, { id: 'u1', name: 'Ana', role: 'ACCOUNTANT' }] });
    const router = await makeRouter('/compras/caja-menor');
    const w = mount(PettyCashPage, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    const btn = w.findAll('button').find((b) => b.text().includes('Nuevo fondo'))!;
    await btn.trigger('click');
    await flushPromises();
    expect(http.get).toHaveBeenCalledWith('/purchases/team');
    expect(http.get).not.toHaveBeenCalledWith('/users', expect.anything());
    const opts = [...document.body.querySelectorAll<HTMLOptionElement>('#pc-cust option')].map((o) => o.text);
    expect(opts).toEqual(expect.arrayContaining(['Luis · Cajero', 'Ana (tú) · Contador']));
    expect(document.body.textContent).not.toContain('Solo el propietario o un administrador');
    w.unmount();
  });
});
