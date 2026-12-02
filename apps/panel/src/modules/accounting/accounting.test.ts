import type { PlanFeature, Role } from '@vendeya/shared';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import type { MeResponse } from '@/lib/types';
import { navItems } from '@/modules';
import { FEATURE_LABELS, FEATURE_MIN_PLAN } from '@/lib/plans';
import { resolveGuard, type GuardAuth } from '@/router/guards';
import { useAuthStore } from '@/stores/auth';

vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn() },
  CSRF_HEADER: {},
  configureApi: vi.fn(),
  http: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

import { http } from '@/lib/api';
import AccountingLayout from './AccountingLayout.vue';
import AccountsPage from './pages/AccountsPage.vue';
import {
  accountantModeKey,
  accountingAccess,
  accountTree,
  actionTarget,
  balanceCheck,
  canPostVoucher,
  computeDv,
  defaultAccountantMode,
  emptyLine,
  feeFor,
  filterTree,
  lineErrors,
  monthBounds,
  normalizeReport,
  normalizeTrialBalance,
  periodKey,
  setupPayload,
  shiftMonth,
  sourceRoute,
  thirdPartyBody,
  thirdPartyErrors,
  ruleChanges,
  voucherNumber,
  trialBalanceTotals,
  wizardErrors,
  yyyymm,
  type Account,
  type DraftLine,
  type MonthSummary,
  type WizardState,
} from './api';
import MonthSummaryView from './components/MonthSummary.vue';
import SetupWizard from './components/SetupWizard.vue';
import TrialBalanceTable from './components/TrialBalanceTable.vue';
import VoucherForm from './components/VoucherForm.vue';
import { accountLabel, voucherTypeLabel } from './labels';
import { accountingModule } from './routes';
import { useAccountingStore } from './store';

const PRO: PlanFeature[] = ['eInvoicing', 'pos', 'accounting'];
const ENTREPRENEUR: PlanFeature[] = ['bot'];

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

function makeRouter() {
  return createRouter({ history: createMemoryHistory(), routes: [{ path: '/', name: 'dashboard', component: { template: '<div />' } }, ...accountingModule.routes] });
}

const acc = (over: Partial<Account> & Pick<Account, 'id' | 'code' | 'name'>): Account => ({
  nature: 'DEBIT',
  parentCode: over.code.length > 1 ? over.code.slice(0, over.code.length <= 2 ? 1 : over.code.length - 2) : null,
  postable: over.code.length >= 8,
  active: true,
  requiresThirdParty: false,
  requiresCostCenter: false,
  ...over,
});

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  vi.mocked(http.get).mockReset();
  vi.mocked(http.post).mockReset();
});

// ───────────────────────── Acceso ─────────────────────────

describe('acceso por plan y rol', () => {
  it('propietario, administrador y contador administran; solo lectura consulta; los demás no lo ven', () => {
    expect(accountingAccess('OWNER', PRO)).toBe('manage');
    expect(accountingAccess('ADMIN', PRO)).toBe('manage');
    expect(accountingAccess('ACCOUNTANT', PRO)).toBe('manage');
    expect(accountingAccess('READONLY', PRO)).toBe('view');
    for (const r of ['SELLER', 'CASHIER', 'WAREHOUSE', 'CHAT_AGENT'] as Role[]) expect(accountingAccess(r, PRO)).toBe('hidden');
    expect(accountingAccess(null, PRO)).toBe('hidden');
  });

  it('sin la función `accounting` en el plan queda bloqueado (candado)', () => {
    expect(accountingAccess('OWNER', ENTREPRENEUR)).toBe('locked');
    expect(accountingAccess('READONLY', null)).toBe('locked');
    expect(accountingAccess('SELLER', ENTREPRENEUR)).toBe('hidden');
    expect(FEATURE_MIN_PLAN.accounting).toBe('PRO');
    expect(FEATURE_LABELS.accounting).toBe('Contabilidad');
  });

  it('la navegación muestra «Contabilidad» con candado de plan y solo para los roles contables', () => {
    const item = navItems.find((i) => i.id === 'accounting')!;
    expect(item.label).toBe('Contabilidad');
    expect(item.feature).toBe('accounting');
    expect(item.roles).toEqual(['OWNER', 'ADMIN', 'ACCOUNTANT', 'READONLY']);
  });

  it('las rutas de escritura exigen rol de edición; solo lectura recibe «prohibido»', () => {
    const children = accountingModule.routes[0]!.children!;
    const roles = (name: string) => children.find((c) => c.name === name)!.meta!.roles as Role[];
    expect(roles('accounting-voucher-new')).toEqual(['OWNER', 'ADMIN', 'ACCOUNTANT']);
    expect(roles('accounting-voucher-edit')).toEqual(['OWNER', 'ADMIN', 'ACCOUNTANT']);
    expect(roles('accounting-reports')).toContain('READONLY');
    const readonly: GuardAuth = { isAuthenticated: true, onboardingPending: false, hasMerchant: true, hasRole: (...r: Role[]) => r.includes('READONLY') };
    const seller: GuardAuth = { ...readonly, hasRole: (...r: Role[]) => r.includes('SELLER') };
    expect(resolveGuard({ meta: { roles: roles('accounting-voucher-new') }, fullPath: '/contabilidad/movimientos/nuevo', name: 'accounting-voucher-new' }, readonly)).toEqual({ name: 'forbidden' });
    expect(resolveGuard({ meta: { roles: roles('accounting') }, fullPath: '/contabilidad', name: 'accounting' }, readonly)).toBe(true);
    expect(resolveGuard({ meta: { roles: roles('accounting') }, fullPath: '/contabilidad', name: 'accounting' }, seller)).toEqual({ name: 'forbidden' });
  });

  it('fuera del plan muestra la tarjeta de mejora en vez de la sección', async () => {
    login('OWNER', ENTREPRENEUR);
    const router = makeRouter();
    await router.push('/contabilidad');
    const w = mount(AccountingLayout, { global: { plugins: [router] } });
    expect(w.text()).toContain('Contabilidad automática');
    expect(w.text()).toContain('Mejora tu plan');
    expect(http.get).not.toHaveBeenCalled();
  });

  it('las rutas que envía el API en las alertas llevan a la pantalla correcta', async () => {
    const router = makeRouter();
    await router.push('/contabilidad/comprobantes?status=DRAFT');
    expect(router.currentRoute.value.name).toBe('accounting-vouchers');
    expect(router.currentRoute.value.query.status).toBe('DRAFT');
    await router.push('/contabilidad/informes?vista=mayor&cuenta=1105');
    expect(router.currentRoute.value.name).toBe('accounting-reports');
    expect(router.currentRoute.value.query).toEqual({ tab: 'ledger', cuenta: '1105' });
    await router.push('/contabilidad/configuracion');
    expect(router.currentRoute.value.name).toBe('accounting');
  });

  it('reabrir un mes: solo propietario y contador', () => {
    login('ADMIN');
    expect(useAccountingStore().canReopen).toBe(false);
    setActivePinia(createPinia());
    login('ACCOUNTANT');
    expect(useAccountingStore().canReopen).toBe(true);
    setActivePinia(createPinia());
    login('READONLY');
    expect(useAccountingStore().canReopen).toBe(false);
  });
});

// ───────────────────────── Modo contador ─────────────────────────

describe('modo contador', () => {
  const caja = { code: '11050501', name: 'Caja general', friendlyName: null };

  it('por defecto encendido para el contador y apagado para los demás', () => {
    expect(defaultAccountantMode('ACCOUNTANT')).toBe(true);
    expect(defaultAccountantMode('OWNER')).toBe(false);
    login('ACCOUNTANT');
    expect(useAccountingStore().accountantMode).toBe(true);
    setActivePinia(createPinia());
    login('OWNER');
    expect(useAccountingStore().accountantMode).toBe(false);
  });

  it('cambia los nombres: amigable sin código o técnico con código PUC', () => {
    expect(accountLabel(caja, false)).toBe('Efectivo del negocio');
    expect(accountLabel(caja, true)).toBe('11050501 · Caja general');
    expect(accountLabel({ code: '13050501', name: 'Clientes nacionales', friendlyName: 'Dinero que te deben' }, false)).toBe('Dinero que te deben');
    expect(accountLabel({ code: '11100502', name: 'Bancolombia', friendlyName: null }, false)).toBe('Bancolombia');
    expect(voucherTypeLabel('RECEIPT', false)).toBe('Te pagaron');
    expect(voucherTypeLabel('RECEIPT', true)).toBe('Recibo de caja (recaudo)');
  });

  it('la preferencia se guarda por usuario y cambia las etiquetas de la sección', async () => {
    login('OWNER', PRO, 'u7');
    vi.mocked(http.get).mockResolvedValue({ configured: true, framework: 'MICRO', businessType: 'RETAIL', startDate: '2026-11-01', paymentAccounts: [], fees: [] });
    const router = makeRouter();
    await router.push('/contabilidad/reportes');
    const w = mount(AccountingLayout, { global: { plugins: [router], stubs: { RouterView: true } } });
    await flushPromises();
    expect(w.text()).toContain('Movimientos contables');
    expect(w.text()).toContain('Avanzado');
    const sw = w.get('#acc-accountant-mode');
    expect(sw.attributes('aria-checked')).toBe('false');
    await sw.trigger('click');
    expect(sw.attributes('aria-checked')).toBe('true');
    expect(w.text()).toContain('Comprobantes');
    expect(w.text()).toContain('Periodos contables');
    expect(localStorage.getItem(accountantModeKey('u7'))).toBe('1');
    w.unmount();
  });

  it('solo lectura no ve «Movimiento manual» en Avanzado', async () => {
    login('READONLY');
    vi.mocked(http.get).mockResolvedValue({ configured: true, paymentAccounts: [], fees: [] });
    const router = makeRouter();
    await router.push('/contabilidad/reportes');
    const w = mount(AccountingLayout, { global: { plugins: [router], stubs: { RouterView: true } } });
    await flushPromises();
    expect(w.text()).not.toContain('Movimiento manual');
    expect(w.text()).toContain('Plan de cuentas');
    w.unmount();
  });
});

// ───────────────────────── Asistente ─────────────────────────

describe('asistente de configuración', () => {
  const base: WizardState = { businessType: 'RETAIL', framework: 'MICRO', banks: [{ name: 'Nequi', kind: 'WALLET' }], startDate: '2026-11-01' };

  it('valida cada paso', () => {
    expect(wizardErrors({ ...base, businessType: '' }, 'business').businessType).toBe('Elige el tipo de negocio');
    expect(wizardErrors({ ...base, framework: '' }, 'framework').framework).toBe('Elige el marco normativo');
    expect(wizardErrors({ ...base, banks: [{ name: 'Nequi', kind: 'WALLET' }, { name: 'nequi ', kind: 'WALLET' }] }, 'banks').banks).toBe('Hay bancos repetidos');
    expect(wizardErrors({ ...base, startDate: '2026-12-31' }, 'start', '2026-12-01').startDate).toBe('La fecha no puede ser futura');
    expect(wizardErrors({ ...base, startDate: '' }, 'start').startDate).toMatch(/Elige la fecha/);
    expect(wizardErrors({ ...base, banks: [] }, undefined, '2026-12-01')).toEqual({});
  });

  it('arma el payload del contrato', () => {
    expect(setupPayload({ ...base, banks: [{ name: '  Banco Agrario ', kind: 'BANK' }] })).toEqual({
      businessType: 'RETAIL',
      framework: 'MICRO',
      startDate: '2026-11-01',
      banks: [{ name: 'Banco Agrario', kind: 'BANK' }],
    });
  });

  it('no avanza sin tipo de negocio y envía /setup con lo elegido', async () => {
    login('OWNER');
    vi.mocked(http.post).mockResolvedValue({ configured: true, framework: 'MICRO', paymentAccounts: [], fees: [] });
    const w = mount(SetupWizard, { attachTo: document.body });
    const submit = () => w.get('form').trigger('submit');
    await submit();
    expect(w.text()).toContain('Elige el tipo de negocio');
    await w.get('input[value="RETAIL"]').setValue(true);
    await submit();
    // Paso 2: marco recomendado ya elegido.
    expect(w.text()).toContain('Recomendado');
    expect((w.get('input[value="MICRO"]').element as HTMLInputElement).checked).toBe(true);
    await submit();
    // Paso 3: bancos.
    const nequi = w.findAll('button[aria-pressed]').find((b) => b.text().includes('Nequi'))!;
    await nequi.trigger('click');
    expect(nequi.attributes('aria-pressed')).toBe('true');
    await w.get('#acc-wz-custom').setValue('Banco Agrario');
    await w.findAll('button').find((b) => b.text().includes('Agregar'))!.trigger('click');
    await submit();
    // Paso 4: fecha y envío.
    await w.get('#acc-wz-start').setValue('2026-11-01');
    expect(w.text()).toContain('Nequi, Banco Agrario');
    await submit();
    await flushPromises();
    expect(http.post).toHaveBeenCalledWith('/accounting/setup', { businessType: 'RETAIL', framework: 'MICRO', startDate: '2026-11-01', banks: [{ name: 'Nequi', kind: 'WALLET' }, { name: 'Banco Agrario', kind: 'BANK' }] });
    expect(w.emitted('done')?.[0]?.[0]).toMatchObject({ configured: true });
    w.unmount();
  });
});

// ───────────────────────── Partida doble ─────────────────────────

describe('movimiento manual: partida doble', () => {
  const line = (o: Partial<DraftLine>): DraftLine => ({ ...emptyLine(), ...o });
  const accounts = new Map([
    ['a1', { requiresThirdParty: false, requiresCostCenter: false, active: true, postable: true }],
    ['a2', { requiresThirdParty: true, requiresCostCenter: false, active: true, postable: true }],
    ['a3', { requiresThirdParty: false, requiresCostCenter: false, active: false, postable: true }],
  ]);

  it('explica en pesos lo que falta para cuadrar', () => {
    expect(balanceCheck([line({ debit: 50_000 }), line({ credit: 30_000 })]).message).toBe('Te faltan $20.000 en créditos para que cuadre.');
    expect(balanceCheck([line({ debit: 10_000 }), line({ credit: 30_000 })]).message).toBe('Te faltan $20.000 en débitos para que cuadre.');
    const ok = balanceCheck([line({ debit: 50_000 }), line({ credit: 50_000 })]);
    expect(ok.balanced).toBe(true);
    expect(ok.message).toBe('Cuadra: débitos y créditos suman $50.000.');
    expect(balanceCheck([line({}), line({})]).balanced).toBe(false);
  });

  it('valida cuenta, tercero obligatorio, cuenta inactiva y débito/crédito excluyentes', () => {
    const e = lineErrors(
      [line({}), line({ accountId: 'a2', debit: 5 }), line({ accountId: 'a3', credit: 5 }), line({ accountId: 'a1', debit: 5, credit: 5 }), line({ accountId: 'a1', debit: 2.5 })],
      accounts,
    );
    expect(e[0]).toBe('Elige la cuenta');
    expect(e[1]).toBe('Esta cuenta pide el tercero');
    expect(e[2]).toBe('Esta cuenta no recibe movimientos');
    expect(e[3]).toMatch(/no ambos/);
    expect(e[4]).toMatch(/pesos enteros/);
    expect(canPostVoucher([line({ accountId: 'a1', debit: 5 }), line({ accountId: 'a2', thirdPartyId: 't1', credit: 5 })], accounts)).toBe(true);
    expect(canPostVoucher([line({ accountId: 'a1', debit: 5 }), line({ accountId: 'a1', credit: 4 })], accounts)).toBe(false);
  });

  it('«Contabilizar» queda deshabilitado mientras no cuadre', async () => {
    login('ACCOUNTANT');
    vi.mocked(http.get).mockResolvedValue([]);
    const store = useAccountingStore();
    store.accounts = [acc({ id: 'a1', code: '51200501', name: 'Arriendos' }), acc({ id: 'a2', code: '11050501', name: 'Caja general' })];
    store.accountsLoaded = true;
    const w = mount(VoucherForm, { attachTo: document.body });
    const vm = w.vm as unknown as { form: { description: string; lines: DraftLine[] } };
    vm.form.description = 'Arriendo de noviembre';
    vm.form.lines[0]!.accountId = 'a1';
    vm.form.lines[1]!.accountId = 'a2';
    await w.get(`#acc-l-d-${vm.form.lines[0]!.key}`).setValue('1500000');
    await w.get(`#acc-l-c-${vm.form.lines[1]!.key}`).setValue('1000000');
    expect(w.get('[data-testid="acc-balance"]').text()).toBe('Te faltan $500.000 en créditos para que cuadre.');
    expect(w.get('[data-testid="acc-post"]').attributes('disabled')).toBeDefined();
    await w.get(`#acc-l-c-${vm.form.lines[1]!.key}`).setValue('1500000');
    expect(w.get('[data-testid="acc-balance"]').text()).toContain('Cuadra');
    expect(w.get('[data-testid="acc-post"]').attributes('disabled')).toBeUndefined();

    vi.mocked(http.post).mockImplementation(async (url: string) => (url.endsWith('/post') ? { id: 'v1', status: 'POSTED', number: 7 } : { id: 'v1', status: 'DRAFT' }) as never);
    await w.get('form').trigger('submit');
    await flushPromises();
    expect(http.post).toHaveBeenNthCalledWith(1, '/accounting/vouchers', expect.objectContaining({
      type: 'ADJUSTMENT',
      description: 'Arriendo de noviembre',
      lines: [expect.objectContaining({ accountId: 'a1', debit: 1_500_000, credit: 0 }), expect.objectContaining({ accountId: 'a2', debit: 0, credit: 1_500_000 })],
    }));
    expect(http.post).toHaveBeenNthCalledWith(2, '/accounting/vouchers/v1/post');
    expect(w.emitted('posted')?.[0]?.[0]).toMatchObject({ number: 7 });
    w.unmount();
  });
});

// ───────────────────────── Resumen ─────────────────────────

describe('inicio: resumen del mes', () => {
  const summary: MonthSummary = {
    sales: 10_000_000,
    costOfSales: 6_000_000,
    grossProfit: 4_000_000,
    expenses: 1_500_000,
    profit: 2_500_000,
    cash: 800_000,
    banks: 3_200_000,
    pending: {
      count: 2,
      items: [
        { kind: 'PENDING_EVENTS', message: '3 ventas no se pudieron contabilizar: falta la cuenta de Daviplata.', action: { label: 'Revisar pendientes', to: '/contabilidad/pendientes' } },
        { kind: 'EXTERNAL', message: 'Enlace raro', action: { label: 'Ir', to: '//malicioso.com' } },
      ],
    },
  };

  it('muestra las cifras y cada pendiente con su botón para resolverlo', () => {
    login('OWNER');
    const w = mount(MonthSummaryView, { props: { summary, month: '2026-11' }, global: { stubs: { RouterLink: { props: ['to'], template: '<a :data-to="JSON.stringify(to)"><slot /></a>' } } } });
    // Sin datos de IVA (API anterior): las ventas con impuestos son las de sin IVA.
    expect(w.get('[data-testid="acc-card-salesWithTax"]').text()).toContain('$10.000.000');
    expect(w.get('[data-testid="acc-card-salesWithTax"]').text()).toContain('Cuánto vendiste');
    expect(w.get('[data-testid="acc-card-salesProfit"]').text()).toContain('$4.000.000');
    expect(w.get('[data-testid="acc-card-profit"]').text()).toContain('$2.500.000');
    expect(w.get('[data-testid="acc-card-money"]').text()).toContain('$4.000.000');
    const pending = w.get('[data-testid="acc-pending"]');
    expect(pending.text()).toContain('falta la cuenta de Daviplata');
    const links = pending.findAll('a');
    expect(links).toHaveLength(1);
    expect(links[0]!.text()).toContain('Revisar pendientes');
    expect(links[0]!.attributes('data-to')).toBe('"/contabilidad/pendientes"');
    expect(pending.text()).toContain('2');
  });

  it('ventas con IVA que cuadran con los pedidos, ganancia de las ventas separada de otros ingresos y gastos', () => {
    login('OWNER');
    const full: MonthSummary = {
      ...summary,
      sales: 1_000_000,
      salesWithTax: 1_190_000,
      salesTaxes: { iva: 190_000, inc: 0 },
      salesBreakdown: { orders: 1_309_000, invoices: 0, returns: -119_000, other: 0 },
      costOfSales: 400_000,
      costBreakdown: { merchandise: 600_000, inventoryAdjustments: -200_000 },
      salesProfit: 600_000,
      grossProfit: 600_000,
      expenses: 50_000,
      otherIncome: 10_000,
      profit: 560_000,
      otherLines: [
        { accountId: 'a1', code: '42505001', name: 'Sobrantes de caja', friendlyName: 'Dinero de más en la caja', kind: 'INCOME', amount: 10_000, to: '/contabilidad/informes?vista=mayor&cuenta=42505001' },
        { accountId: 'a2', code: '53159501', name: 'Faltantes de caja', friendlyName: 'Dinero que faltó en la caja', kind: 'EXPENSE', amount: 50_000, to: '/contabilidad/informes?vista=mayor&cuenta=53159501' },
      ],
      links: { sales: '/contabilidad/movimientos?type=SALE', adjustments: '/contabilidad/movimientos?type=ADJUSTMENT' },
    };
    const w = mount(MonthSummaryView, { props: { summary: full, month: '2026-12' }, global: { stubs: { RouterLink: { props: ['to'], template: '<a :data-to="JSON.stringify(to)"><slot /></a>' } } } });
    const sales = w.get('[data-testid="acc-card-salesWithTax"]').text();
    expect(sales).toContain('$1.190.000');
    expect(w.get('[data-testid="acc-sales-taxes"]').text()).toContain('$190.000 es IVA para la DIAN');
    expect(w.get('[data-testid="acc-sales-taxes"]').text()).toContain('ventas sin IVA: $1.000.000');
    expect(w.get('[data-testid="acc-sales-breakdown"]').text()).toContain('Devoluciones y anulaciones');
    expect(w.get('[data-testid="acc-sales-breakdown"]').text()).toContain('−$119.000');
    expect(w.get('[data-testid="acc-sales-breakdown"]').text()).not.toContain('Facturas sin pedido');
    expect(w.get('[data-testid="acc-sales-profit"]').text()).toContain('$600.000');
    // El sobrante del conteo baja el costo: no aparece como «otro ingreso».
    expect(w.get('[data-testid="acc-adjustments"]').text()).toContain('+$200.000');
    expect(w.get('[data-testid="acc-other-42505001"]').text()).toContain('+$10.000');
    expect(w.get('[data-testid="acc-other-53159501"]').text()).toContain('−$50.000');
    expect(w.get('[data-testid="acc-other-53159501"] a').attributes('data-to')).toContain('53159501');
    expect(w.get('[data-testid="acc-card-profit"]').text()).toContain('$560.000');
    expect(w.get('[data-testid="acc-card-profit"]').text()).toContain('−$40.000');
  });

  it('sin pendientes dice que todo está al día', () => {
    login('OWNER');
    const w = mount(MonthSummaryView, { props: { summary: { ...summary, pending: { count: 0, items: [] } }, month: '2026-11' }, global: { stubs: { RouterLink: true } } });
    expect(w.get('[data-testid="acc-pending"]').text()).toContain('Todo al día');
  });

  it('solo acepta rutas internas en las acciones', () => {
    expect(actionTarget('/contabilidad/reglas')).toBe('/contabilidad/reglas');
    expect(actionTarget('//evil.com')).toBeNull();
    expect(actionTarget('https://evil.com')).toBeNull();
    expect(actionTarget({ name: 'accounting-pending' })).toEqual({ name: 'accounting-pending' });
  });
});

// ───────────────────────── Balance de prueba ─────────────────────────

describe('balance de prueba', () => {
  it('usa los totales del servidor y muestra si cuadra', () => {
    login('ACCOUNTANT');
    const w = mount(TrialBalanceTable, {
      props: {
        data: {
          rows: [
            { code: '1105', name: 'Caja', level: 4, debit: 500_000, credit: 200_000 },
            { code: '110505', name: 'Caja general', level: 6, debit: 500_000, credit: 200_000 },
            { code: '4135', name: 'Comercio al por mayor y al por menor', level: 4, debit: 0, credit: 300_000 },
          ],
          totals: { debit: 500_000, credit: 500_000 },
        },
      },
    });
    expect(w.get('[data-testid="acc-tb-totals"]').text()).toContain('$500.000');
    expect(w.get('[data-testid="acc-tb-status"]').text()).toContain('Cuadra');
    expect(w.text()).toContain('110505');
  });

  it('normaliza el formato del API (saldos débito/crédito y bandera «balanced»)', () => {
    const tb = normalizeTrialBalance({
      period: '2026-11',
      rows: [
        { code: '11050501', name: 'Caja general', postable: true, openingDebit: 100, openingCredit: 0, debit: 50, credit: 0, closingDebit: 150, closingCredit: 0 },
        { code: '41359501', name: 'Venta de mercancías', postable: true, openingDebit: 0, openingCredit: 100, debit: 0, credit: 50, closingDebit: 0, closingCredit: 150 },
      ],
      totals: { debit: 50, credit: 50 },
      balanced: true,
    });
    expect(tb.rows[1]!.openingBalance).toBe(-100);
    expect(tb.rows[1]!.closingBalance).toBe(-150);
    expect(trialBalanceTotals(tb)).toMatchObject({ debit: 50, credit: 50, balanced: true });
    login('ACCOUNTANT');
    const w = mount(TrialBalanceTable, { props: { data: tb } });
    expect(w.text()).toContain('$150 Cr');
    expect(w.get('[data-testid="acc-tb-status"]').text()).toContain('Cuadra');
  });

  it('sin totales suma solo las cuentas de último nivel y avisa si no cuadra', () => {
    const tb = {
      rows: [
        { code: '11', name: 'Disponible', debit: 900, credit: 0 },
        { code: '11050501', name: 'Caja', debit: 900, credit: 0 },
        { code: '41350501', name: 'Ventas', debit: 0, credit: 800 },
      ],
    };
    expect(trialBalanceTotals(tb)).toEqual({ debit: 900, credit: 800, diff: 100, balanced: false });
    login('OWNER');
    const w = mount(TrialBalanceTable, { props: { data: tb } });
    expect(w.get('[data-testid="acc-tb-status"]').text()).toContain('No cuadra: hay una diferencia de $100');
    expect(w.get('[data-testid="acc-tb-totals"]').text()).toContain('$900');
    expect(w.text()).not.toContain('11050501');
  });
});

// ───────────────────────── Utilidades ─────────────────────────

describe('utilidades', () => {
  it('DV automático solo para NIT', () => {
    expect(computeDv('NIT', '900123456')).toBe(8);
    expect(computeDv('NIT', '800.197.268')).toBe(4);
    expect(computeDv('CC', '900123456')).toBeNull();
    expect(computeDv('NIT', '12')).toBeNull();
  });

  it('valida terceros', () => {
    const e = thirdPartyErrors({ docType: 'NIT', docNumber: '900.123', name: 'X', roles: [], email: 'mal', phone: '', cityCode: '123' });
    expect(Object.keys(e).sort()).toEqual(['cityCode', 'docNumber', 'email', 'name', 'roles']);
    expect(thirdPartyErrors({ docType: 'CC', docNumber: '1020304050', name: 'Ana Pérez', roles: ['CUSTOMER'], email: '', phone: '', cityCode: '05001' })).toEqual({});
    const form = { docType: 'NIT', docNumber: '900123456', personType: 'JURIDICA' as const, name: ' Distribuidora SAS ', roles: ['SUPPLIER'], regime: '', responsibilities: [], cityCode: '', email: '', phone: '3001234567', active: true };
    // Al crear se omiten los opcionales vacíos; al editar se borran con null y no viaja el documento.
    expect(thirdPartyBody(form, false)).toEqual({ docType: 'NIT', docNumber: '900123456', personType: 'JURIDICA', name: 'Distribuidora SAS', roles: ['SUPPLIER'], responsibilities: [], phone: '3001234567' });
    expect(thirdPartyBody(form, true)).toEqual({ personType: 'JURIDICA', name: 'Distribuidora SAS', roles: ['SUPPLIER'], regime: null, responsibilities: [], cityCode: null, email: null, phone: '3001234567', active: true });
  });

  it('árbol del plan de cuentas con búsqueda que conserva los ancestros', () => {
    const list = [acc({ id: '4', code: '1105', name: 'Caja' }), acc({ id: '1', code: '1', name: 'Activo' }), acc({ id: '2', code: '11', name: 'Disponible' }), acc({ id: '5', code: '110505', name: 'Caja general' }), acc({ id: '6', code: '4', name: 'Ingresos' })];
    const tree = accountTree(list);
    expect(tree.map((n) => `${n.depth}:${n.code}`)).toEqual(['0:1', '1:11', '2:1105', '3:110505', '0:4']);
    expect(filterTree(tree, 'caja general').map((n) => n.code)).toEqual(['1', '11', '1105', '110505']);
    expect(filterTree(tree, '4').map((n) => n.code)).toEqual(['4']);
  });

  it('meses, periodos y comisiones', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(monthBounds('2024-02')).toEqual({ from: '2024-02-01', to: '2024-02-29' });
    expect(yyyymm('2026-11')).toBe('202611');
    expect(periodKey('202611')).toBe('2026-11');
    expect(feeFor(100_000, { pct: 2.99, fixed: 300 })).toBe(3_290);
  });

  it('normaliza reportes con filas o con comprobantes y líneas', () => {
    const r = normalizeReport({ items: [{ id: 'v1', type: 'SALE', status: 'POSTED', date: '2026-11-02', number: 4, displayNumber: 'V-000004', lines: [{ accountId: 'a', accountCode: '11050501', accountName: 'Caja', debit: 100, credit: 0 }, { accountId: 'b', debit: 0, credit: 100 }] }] });
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0]).toMatchObject({ voucherNumber: 'V-000004', accountCode: '11050501', debit: 100 });
    expect(r.totals).toEqual({ debit: 100, credit: 100 });
    expect(normalizeReport({ rows: [{ debit: 5, credit: 0 }], totals: { debit: 5, credit: 5 } }).totals).toEqual({ debit: 5, credit: 5 });
    const ledger = normalizeReport({ opening: 1000, closing: 1500, movements: [{ date: '2026-11-03', voucherId: 'v1', voucher: 'RC-000001', debit: 500, credit: 0, balance: 1500 }], totals: { debit: 500, credit: 0 } });
    expect(ledger).toMatchObject({ openingBalance: 1000, closingBalance: 1500 });
    expect(ledger.rows[0]).toMatchObject({ voucherNumber: 'RC-000001', balance: 1500 });
    const journal = normalizeReport({ vouchers: [{ id: 'v2', displayNumber: 'V-000002', type: 'SALE', date: '2026-11-04', lines: [{ voucherId: 'v2', accountId: 'a', accountCode: '41359501', accountName: 'Venta', debit: 0, credit: 80 }] }], totals: { debit: 80, credit: 80 } });
    expect(journal.rows[0]).toMatchObject({ voucherId: 'v2', voucherNumber: 'V-000002', accountCode: '41359501', credit: 80 });
  });

  it('enlaza el documento de origen y numera como el API', () => {
    expect(sourceRoute('ORDER', 'o1')).toEqual({ name: 'order', params: { id: 'o1' } });
    expect(sourceRoute('EDOC', 'e1')).toEqual({ name: 'einvoice', params: { id: 'e1' } });
    expect(sourceRoute('CASH_SESSION', 's1')).toEqual({ name: 'pos-sessions' });
    expect(sourceRoute('STOCK_ENTRY', 'x')).toEqual({ name: 'inventory-entries' });
    expect(sourceRoute('PAYMENT', 'p1')).toBeNull();
    expect(sourceRoute(null, 'x')).toBeNull();
    expect(voucherNumber({ type: 'RECEIPT', number: 12, status: 'POSTED' })).toBe('RC-000012');
    expect(voucherNumber({ type: 'ADJUSTMENT', number: null, status: 'DRAFT' })).toBe('Borrador');
    expect(voucherNumber({ type: 'SALE', number: 3, status: 'POSTED', displayNumber: 'V-000003' })).toBe('V-000003');
  });

  it('calcula solo los cambios de reglas (y borra excepciones quitadas)', () => {
    const before = {
      events: [{ event: 'SALE', label: 'Venta', roles: [{ role: 'income', label: 'Ingresos', accountId: 'a1' }, { role: 'iva', label: 'IVA', accountId: 'a2' }] }],
      overrides: [{ event: 'SALE', role: 'income', categoryId: 'c1', method: null, accountId: 'a3' }],
    };
    const after = {
      events: [{ event: 'SALE', label: 'Venta', roles: [{ role: 'income', label: 'Ingresos', accountId: 'a9' }, { role: 'iva', label: 'IVA', accountId: 'a2' }] }],
      overrides: [{ event: 'RECEIPT', role: 'fee', categoryId: null, method: 'CARD', accountId: 'a4' }],
    };
    expect(ruleChanges(before, after)).toEqual([
      { event: 'SALE', role: 'income', categoryId: null, method: null, accountId: 'a9' },
      { event: 'RECEIPT', role: 'fee', categoryId: null, method: 'CARD', accountId: 'a4' },
      { event: 'SALE', role: 'income', categoryId: 'c1', method: null, accountId: null },
    ]);
  });
});

// ───────────────────────── Plan de cuentas: «Nueva cuenta» ─────────────────────────

describe('plan de cuentas: nueva cuenta desde el botón principal', () => {
  const plan = (): Account[] => [
    acc({ id: 'c1', code: '1', name: 'Activo' }),
    acc({ id: 'c11', code: '11', name: 'Disponible' }),
    acc({ id: 'c1110', code: '1110', name: 'Bancos' }),
    acc({ id: 'c111005', code: '111005', name: 'Moneda nacional', friendlyName: 'Cuentas en bancos' }),
    acc({ id: 'c11100501', code: '11100501', name: 'Bancolombia' }),
    acc({ id: 'c1120', code: '1120', name: 'Cuentas de ahorro' }),
    acc({ id: 'c112005', code: '112005', name: 'Bancos', friendlyName: 'Ahorros y billeteras digitales' }),
    acc({ id: 'c5', code: '5', name: 'Gastos' }),
    acc({ id: 'c51', code: '51', name: 'Operacionales de administración' }),
    acc({ id: 'c5195', code: '5195', name: 'Diversos' }),
    acc({ id: 'c519595', code: '519595', name: 'Otros', friendlyName: 'Otros gastos', requiresCostCenter: true }),
    acc({ id: 'c51959501', code: '51959501', name: 'Gastos pagados desde la caja' }),
    acc({ id: 'c51959502', code: '51959502', name: 'Faltantes y mermas anormales de inventario' }),
  ];
  const mountPage = async (role: Role) => {
    login(role);
    vi.mocked(http.get).mockImplementation(async (url: string) => (url.endsWith('/accounts') ? plan() : url.endsWith('/settings') ? { configured: true, paymentAccounts: [], fees: [] } : []) as never);
    const store = useAccountingStore();
    store.accounts = plan();
    store.accountsLoaded = true;
    const router = makeRouter();
    await router.push('/contabilidad/plan-de-cuentas');
    const w = mount(AccountsPage, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    return w;
  };
  const q = <T extends Element = HTMLElement>(sel: string) => document.body.querySelector<T>(sel);

  it('el botón está arriba; sugiere la subcuenta, el siguiente código libre y crea la cuenta', async () => {
    vi.mocked(http.post).mockResolvedValue(acc({ id: 'n1', code: '11200501', name: 'Nequi del negocio' }) as never);
    const w = await mountPage('OWNER');
    const btn = w.get('[data-testid="acc-new-account"]');
    expect(btn.text()).toContain('Nueva cuenta');
    expect(btn.attributes('disabled')).toBeUndefined();
    await btn.trigger('click');
    await flushPromises();
    expect(q('[data-testid="acc-new-account-help"]')?.textContent).toMatch(/cajita/);
    // Guardar sin elegir dónde va: error claro.
    (q<HTMLFormElement>('#acc-account-form')!).dispatchEvent(new Event('submit'));
    await flushPromises();
    expect(document.body.textContent).toContain('Elige dentro de qué cuenta va la nueva');
    // Sugerencia común «Ahorros y billeteras» (112005): sin auxiliares → código 01.
    const chip = [...document.body.querySelectorAll('button')].find((b) => b.textContent?.includes('Ahorros y billeteras'))!;
    chip.click();
    await flushPromises();
    expect(q<HTMLInputElement>('#acc-aux-code')!.value).toBe('01');
    // Gastos diversos (519595) ya tiene 01 y 02 → sugiere 03 y hereda «exige centro de costo».
    [...document.body.querySelectorAll('button')].find((b) => b.textContent?.includes('Gastos diversos'))!.click();
    await flushPromises();
    expect(q<HTMLInputElement>('#acc-aux-code')!.value).toBe('03');
    expect(q('#acc-aux-cc')!.getAttribute('aria-checked')).toBe('true');
    chip.click();
    await flushPromises();
    const name = q<HTMLInputElement>('#acc-aux-name')!;
    name.value = 'Nequi del negocio';
    name.dispatchEvent(new Event('input'));
    (q<HTMLFormElement>('#acc-account-form')!).dispatchEvent(new Event('submit'));
    await flushPromises();
    expect(http.post).toHaveBeenCalledWith('/accounting/accounts', { parentCode: '112005', code: '11200501', name: 'Nequi del negocio', requiresThirdParty: false, requiresCostCenter: false });
    w.unmount();
  });

  it('solo lectura: el botón se ve deshabilitado con el motivo', async () => {
    const w = await mountPage('READONLY');
    const btn = w.get('[data-testid="acc-new-account"]');
    expect(btn.attributes('disabled')).toBeDefined();
    expect(w.text()).toContain('Solo el propietario, un administrador o el contador pueden crear cuentas');
    w.unmount();
  });
});

describe('fechas contables', () => {
  it('un día AAAA-MM-DD se muestra el mismo día en Colombia (no el anterior)', async () => {
    const { accountingDay } = await import('./api');
    expect(accountingDay('2026-12-01')).toBe('01/12/2026');
    expect(accountingDay('2026-12-01T05:00:00.000Z')).toBe('01/12/2026');
    expect(accountingDay(null)).toBe('');
  });
});
