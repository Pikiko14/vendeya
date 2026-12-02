import type { Role } from '@vendeya/shared';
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

import { http } from '@/lib/api';
import type { Account, DraftLine } from './api';
import OpeningBalancesForm from './components/OpeningBalancesForm.vue';
import SetupWizard from './components/SetupWizard.vue';
import VoucherForm from './components/VoucherForm.vue';
import { buildOpening, debtRow, moneyRow, openingSideHint, openingSummary, receivableRow, type OpeningState } from './opening';
import { accountingModule } from './routes';
import { useAccountingStore } from './store';

function login(role: Role = 'OWNER') {
  const auth = useAuthStore();
  auth.me = {
    user: { id: 'u1', email: 'a@b.co', name: 'Ana', emailVerifiedAt: null, mfaEnabled: false, isPlatformAdmin: false },
    merchants: [{ id: 'm1', name: 'Moda', slug: 'moda', role, onboardingDone: true }],
    currentMerchantId: 'm1',
    role,
    plan: { code: 'PRO', name: 'Pro', features: ['eInvoicing', 'pos', 'accounting'] },
    mfaRecommended: false,
    mfaEnforced: false,
  } as unknown as MeResponse;
}

const acc = (over: Partial<Account> & Pick<Account, 'id' | 'code' | 'name'>): Account => ({
  nature: /^[23]/.test(over.code) ? 'CREDIT' : 'DEBIT',
  parentCode: over.code.length > 1 ? over.code.slice(0, over.code.length <= 2 ? 1 : over.code.length - 2) : null,
  postable: over.code.length >= 8,
  active: true,
  requiresThirdParty: false,
  requiresCostCenter: false,
  ...over,
});

const plan = (): Account[] => [
  acc({ id: 'cash', code: '11050501', name: 'Caja general' }),
  acc({ id: 's111005', code: '111005', name: 'Moneda nacional' }),
  acc({ id: 'davi', code: '11100501', name: 'Davivienda' }),
  acc({ id: 'bcol', code: '11100502', name: 'Bancolombia' }),
  acc({ id: 's112005', code: '112005', name: 'Bancos', friendlyName: 'Ahorros y billeteras digitales' }),
  acc({ id: 'cli', code: '13050501', name: 'Clientes nacionales', requiresThirdParty: true }),
  acc({ id: 'loan', code: '21051001', name: 'Pagarés bancarios', requiresThirdParty: true }),
  acc({ id: 'sup', code: '22050501', name: 'Proveedores nacionales', requiresThirdParty: true }),
  acc({ id: 'other', code: '23359501', name: 'Costos y gastos por pagar', requiresThirdParty: true }),
  acc({ id: 'eq', code: '37050502', name: 'Saldos iniciales' }),
  acc({ id: 'rent', code: '51200501', name: 'Arriendos' }),
];

const makeRouter = () =>
  createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', name: 'dashboard', component: { template: '<div />' } }, { path: '/inventario/ajustes', name: 'inventory-adjustments', component: { template: '<div />' } }, ...accountingModule.routes],
  });

function setup(role: Role = 'OWNER') {
  login(role);
  const store = useAccountingStore();
  store.accounts = plan();
  store.accountsLoaded = true;
  return store;
}

const simple = (lines: DraftLine[]) => lines.map((l) => ({ accountId: l.accountId, thirdPartyId: l.thirdPartyId, debit: l.debit, credit: l.credit }));
const state = (o: Partial<OpeningState>): OpeningState => ({ money: [], receivables: [], debts: [], ...o });
const withAmount = <T extends { amount: number | null }>(r: T, amount: number, extra: Partial<T> = {}): T => ({ ...r, amount, ...extra });

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  vi.mocked(http.get).mockReset();
  vi.mocked(http.post).mockReset();
  vi.mocked(http.get).mockResolvedValue([] as never);
});

// ───────────────────────── Validación que no se queda pegada ─────────────────────────

describe('movimiento manual: validación del encabezado', () => {
  it('el «mínimo 3 caracteres» desaparece al escribir una descripción válida y se puede guardar', async () => {
    setup();
    const w = mount(VoucherForm, { attachTo: document.body });
    const vm = w.vm as unknown as { form: { lines: DraftLine[] } };
    await w.get('[data-testid="acc-save-draft"]').trigger('click');
    expect(w.text()).toContain('Describe el movimiento (mínimo 3 caracteres)');
    await w.get('#acc-v-desc').setValue('Saldo');
    expect(w.text()).not.toContain('mínimo 3 caracteres');
    expect(w.text()).toContain('Agrega al menos una cuenta');
    vm.form.lines[0]!.accountId = 'davi';
    await w.get(`#acc-l-d-${vm.form.lines[0]!.key}`).setValue('100000');
    expect(w.text()).not.toContain('Agrega al menos una cuenta');

    vi.mocked(http.post).mockResolvedValue({ id: 'v1', status: 'DRAFT' } as never);
    await w.get('[data-testid="acc-save-draft"]').trigger('click');
    await flushPromises();
    expect(http.post).toHaveBeenCalledWith('/accounting/vouchers', expect.objectContaining({ description: 'Saldo', lines: [expect.objectContaining({ accountId: 'davi', debit: 100_000 })] }));
    expect(w.emitted('saved')).toHaveLength(1);
    w.unmount();
  });
});

// ───────────────────────── Armado de las líneas ─────────────────────────

describe('saldos iniciales: líneas automáticas', () => {
  it('dos bancos de $100.000 → débito a los bancos y crédito de $200.000 en Saldos iniciales', () => {
    const r = buildOpening(state({ money: [withAmount(moneyRow('davi'), 100_000), withAmount(moneyRow('bcol'), 100_000), moneyRow('cash')] }), plan());
    expect(r.errors).toEqual({});
    expect(simple(r.lines)).toEqual([
      { accountId: 'davi', thirdPartyId: null, debit: 100_000, credit: null },
      { accountId: 'bcol', thirdPartyId: null, debit: 100_000, credit: null },
      { accountId: 'eq', thirdPartyId: null, debit: null, credit: 200_000 },
    ]);
    expect(openingSummary(r.totals)).toBe('Empiezas con $200.000 en caja, bancos y billeteras. Tu patrimonio inicial es $200.000.');
  });

  it('clientes, proveedores y préstamos con su tercero y la naturaleza de cada cuenta', () => {
    const r = buildOpening(
      state({
        money: [withAmount(moneyRow('davi'), 500_000)],
        receivables: [withAmount(receivableRow(), 80_000, { thirdPartyId: 't-cli' })],
        debts: [withAmount(debtRow('SUPPLIER'), 120_000, { thirdPartyId: 't-sup' }), withAmount(debtRow('LOAN'), 300_000, { thirdPartyId: 't-bank' }), withAmount(debtRow('OTHER'), 10_000, { thirdPartyId: 't-x' })],
      }),
      plan(),
    );
    expect(r.errors).toEqual({});
    expect(simple(r.lines)).toEqual([
      { accountId: 'davi', thirdPartyId: null, debit: 500_000, credit: null },
      { accountId: 'cli', thirdPartyId: 't-cli', debit: 80_000, credit: null },
      { accountId: 'sup', thirdPartyId: 't-sup', debit: null, credit: 120_000 },
      { accountId: 'loan', thirdPartyId: 't-bank', debit: null, credit: 300_000 },
      { accountId: 'other', thirdPartyId: 't-x', debit: null, credit: 10_000 },
      { accountId: 'eq', thirdPartyId: null, debit: null, credit: 150_000 },
    ]);
    expect(openingSummary(r.totals)).toBe('Empiezas con $500.000 en caja, bancos y billeteras, te deben $80.000 y debes $430.000. Tu patrimonio inicial es $150.000.');
  });

  it('si debes más de lo que tienes, la contrapartida va en débito', () => {
    const r = buildOpening(state({ money: [withAmount(moneyRow('cash'), 50_000)], debts: [withAmount(debtRow('LOAN'), 200_000, { thirdPartyId: 't-bank' })] }), plan());
    expect(simple(r.lines).at(-1)).toEqual({ accountId: 'eq', thirdPartyId: null, debit: 150_000, credit: null });
    expect(openingSummary(r.totals)).toContain('tu patrimonio inicial es -$150.000');
  });

  it('valida tercero obligatorio, valores enteros, al menos un valor y une filas repetidas', () => {
    const noTp = withAmount(receivableRow(), 10_000);
    const dec = withAmount(moneyRow('davi'), 10.5);
    const noAcc = withAmount(moneyRow(), 5_000);
    const noAmount = { ...debtRow('SUPPLIER'), thirdPartyId: 't-sup' };
    const r = buildOpening(state({ money: [dec, noAcc], receivables: [noTp], debts: [noAmount] }), plan());
    expect(r.errors[noTp.key]).toBe('Elige el cliente que te debe');
    expect(r.errors[dec.key]).toMatch(/pesos enteros/);
    expect(r.errors[noAcc.key]).toBe('Elige dónde está el dinero');
    expect(r.errors[noAmount.key]).toBe('Escribe cuánto debes');

    expect(buildOpening(state({ money: [moneyRow('davi')], receivables: [receivableRow()] }), plan()).errors.general).toMatch(/al menos un valor/);

    const dup = buildOpening(state({ receivables: [withAmount(receivableRow(), 10_000, { thirdPartyId: 't1' }), withAmount(receivableRow(), 5_000, { thirdPartyId: 't1' })] }), plan());
    expect(dup.merged).toBe(1);
    expect(simple(dup.lines)).toEqual([
      { accountId: 'cli', thirdPartyId: 't1', debit: 15_000, credit: null },
      { accountId: 'eq', thirdPartyId: null, debit: null, credit: 15_000 },
    ]);
  });

  it('avisa claro si falta la cuenta de Saldos iniciales', () => {
    const r = buildOpening(state({ money: [withAmount(moneyRow('davi'), 1_000)] }), plan().map((a) => (a.code === '37050502' ? { ...a, active: false } : a)));
    expect(r.errors.equity).toMatch(/Saldos iniciales.*37050502.*inactiva/);
  });
});

// ───────────────────────── Formulario sencillo ─────────────────────────

describe('saldos iniciales: formulario «¿Cuánto tenías al empezar?»', () => {
  const mountForm = async (props: Record<string, unknown> = {}) => {
    const router = makeRouter();
    const w = mount(OpeningBalancesForm, { props, attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    return w;
  };

  it('trae una fila por cada caja/banco, muestra el resumen y guarda y contabiliza el comprobante de apertura', async () => {
    const store = setup();
    store.accountantMode = true;
    const w = await mountForm({ defaultDate: '2026-11-01' });
    const vm = w.vm as unknown as { state: OpeningState };
    expect(vm.state.money.map((r) => r.accountId)).toEqual(['cash', 'davi', 'bcol']);
    expect((w.get('#acc-op-date').element as HTMLInputElement).value).toBe('2026-11-01');
    expect((w.get('#acc-op-desc').element as HTMLInputElement).value).toBe('Saldos iniciales');
    await w.get(`#acc-op-m-amt-${vm.state.money[1]!.key}`).setValue('100000');
    await w.get(`#acc-op-m-amt-${vm.state.money[2]!.key}`).setValue('100000');
    expect(w.get('[data-testid="acc-op-summary"]').text()).toBe('Empiezas con $200.000 en caja, bancos y billeteras. Tu patrimonio inicial es $200.000.');
    // Modo contador: las líneas con código PUC.
    const table = w.get('[data-testid="acc-op-lines"]').text();
    expect(table).toContain('11100501 · Davivienda');
    expect(table).toContain('37050502 · Saldos iniciales');

    vi.mocked(http.post).mockImplementation(async (url: string) => (url.endsWith('/post') ? { id: 'v1', status: 'POSTED', number: 1, type: 'OPENING' } : { id: 'v1', status: 'DRAFT' }) as never);
    await w.get('form').trigger('submit');
    await flushPromises();
    expect(http.post).toHaveBeenNthCalledWith(1, '/accounting/vouchers', {
      type: 'OPENING',
      date: '2026-11-01',
      description: 'Saldos iniciales',
      lines: [
        { accountId: 'davi', thirdPartyId: null, costCenterId: null, debit: 100_000, credit: 0 },
        { accountId: 'bcol', thirdPartyId: null, costCenterId: null, debit: 100_000, credit: 0 },
        { accountId: 'eq', thirdPartyId: null, costCenterId: null, debit: 0, credit: 200_000 },
      ],
    });
    expect(http.post).toHaveBeenNthCalledWith(2, '/accounting/vouchers/v1/post');
    expect(w.emitted('posted')?.[0]?.[0]).toMatchObject({ id: 'v1' });
    expect(w.get('[data-testid="acc-opening-done"]').text()).toContain('Saldos iniciales contabilizados');
    w.unmount();
  });

  it('pide el tercero en lo que te deben y no guarda sin él', async () => {
    setup();
    const w = await mountForm();
    const vm = w.vm as unknown as { state: OpeningState };
    await w.get(`#acc-op-r-amt-${vm.state.receivables[0]!.key}`).setValue('50000');
    await w.get('form').trigger('submit');
    await flushPromises();
    expect(w.text()).toContain('Elige el cliente que te debe');
    expect(http.post).not.toHaveBeenCalled();
    vm.state.receivables[0]!.thirdPartyId = 't-cli';
    await flushPromises();
    expect(w.text()).not.toContain('Elige el cliente que te debe');
    w.unmount();
  });

  it('crea una cuenta nueva (p. ej. «Nequi del negocio») con el siguiente código libre y la deja en una fila', async () => {
    const store = setup();
    const w = await mountForm();
    vi.mocked(http.post).mockResolvedValue(acc({ id: 'nequi', code: '11200501', name: 'Nequi del negocio' }) as never);
    await w.get('[data-testid="acc-op-new-account"]').trigger('click');
    await w.get('#acc-op-new-name').setValue('Nequi del negocio');
    const parent = w.get('#acc-op-new-parent');
    (parent.element as HTMLSelectElement).selectedIndex = 1; // «Ahorros o billetera digital» (112005)
    await parent.trigger('change');
    await w.get('[data-testid="acc-op-new-account-save"]').trigger('click');
    await flushPromises();
    expect(http.post).toHaveBeenCalledWith('/accounting/accounts', { parentCode: '112005', code: '11200501', name: 'Nequi del negocio', requiresThirdParty: false, requiresCostCenter: false });
    expect(store.accounts.some((a) => a.id === 'nequi')).toBe(true);
    const vm = w.vm as unknown as { state: OpeningState };
    expect(vm.state.money.at(-1)!.accountId).toBe('nequi');
    w.unmount();
  });

  it('si ya hay saldos iniciales, avisa antes de dejar agregar otros', async () => {
    setup();
    vi.mocked(http.get).mockImplementation(async (url: string) => (url.endsWith('/vouchers') ? { items: [{ id: 'v9', type: 'OPENING', status: 'POSTED', number: 1, displayNumber: 'AP-000001', date: '2026-11-01' }] } : []) as never);
    const w = await mountForm();
    const warn = w.get('[data-testid="acc-opening-existing"]');
    expect(warn.text()).toContain('Ya registraste saldos iniciales');
    expect(warn.text()).toContain('01/11/2026');
    expect(w.find('form').exists()).toBe(false);
    await w.findAll('button').find((b) => b.text().includes('Sí, agregar otro'))!.trigger('click');
    expect(w.find('form').exists()).toBe(true);
    w.unmount();
  });
});

// ───────────────────────── Editor manual con tipo «Saldos iniciales» ─────────────────────────

describe('movimiento manual de saldos iniciales', () => {
  const mountVoucher = (props: Record<string, unknown> = {}) => mount(VoucherForm, { props, attachTo: document.body, global: { plugins: [makeRouter()] } });

  it('con tipo OPENING abre el formulario sencillo y ofrece el avanzado', async () => {
    setup();
    const w = mountVoucher({ initialType: 'OPENING' });
    await flushPromises();
    expect(w.find('[data-testid="acc-opening"]').exists()).toBe(true);
    await w.get('[data-testid="acc-opening-advanced"]').trigger('click');
    expect(w.find('[data-testid="acc-opening"]').exists()).toBe(false);
    expect(w.get('[data-testid="acc-opening-tip"]').text()).toContain('lo que tienes va en Débito y lo que debes en Crédito');
    w.unmount();
  });

  it('avanzado: un crédito en un banco muestra la ayuda y el botón lo pasa a débito', async () => {
    setup();
    const w = mountVoucher({ initialType: 'OPENING' });
    await flushPromises();
    await w.get('[data-testid="acc-opening-advanced"]').trigger('click');
    const vm = w.vm as unknown as { form: { type: string; lines: DraftLine[] } };
    vm.form.lines[0]!.accountId = 'davi';
    await w.get(`#acc-l-c-${vm.form.lines[0]!.key}`).setValue('100000');
    expect(w.get('[data-testid="acc-side-hint-0"]').text()).toContain('En una cuenta de banco, lo que tienes va en Débito. ¿Lo cambio?');
    await w.get('[data-testid="acc-side-fix-0"]').trigger('click');
    expect(vm.form.lines[0]).toMatchObject({ debit: 100_000, credit: null });
    expect(w.find('[data-testid="acc-side-hint-0"]').exists()).toBe(false);
    // Un débito en una deuda también se señala.
    vm.form.lines[1]!.accountId = 'sup';
    await w.get(`#acc-l-d-${vm.form.lines[1]!.key}`).setValue('5000');
    expect(w.get('[data-testid="acc-side-hint-1"]').text()).toContain('En lo que debes a proveedores, lo que debes va en Crédito');
    // En otros tipos, acreditar un banco es normal: sin ayuda.
    vm.form.type = 'ADJUSTMENT';
    await flushPromises();
    vm.form.lines[1]!.accountId = 'davi';
    await w.get(`#acc-l-c-${vm.form.lines[1]!.key}`).setValue('5000');
    expect(w.find('[data-testid="acc-side-hint-1"]').exists()).toBe(false);
    expect(w.find('[data-testid="acc-opening-tip"]').exists()).toBe(false);
    w.unmount();
  });

  it('la ayuda respeta la naturaleza y no aplica al patrimonio', () => {
    expect(openingSideHint({ code: '13050501', nature: 'DEBIT' }, { debit: null, credit: 5 })?.message).toBe('En lo que te deben tus clientes, lo que te deben va en Débito. ¿Lo cambio?');
    expect(openingSideHint({ code: '21051001', nature: 'CREDIT' }, { debit: 5, credit: null })).toMatchObject({ side: 'credit', amount: 5 });
    expect(openingSideHint({ code: '37050502', nature: 'CREDIT' }, { debit: 5, credit: null })).toBeNull();
    expect(openingSideHint({ code: '11100501', nature: 'DEBIT' }, { debit: 5, credit: null })).toBeNull();
  });
});

// ───────────────────────── Asistente ─────────────────────────

describe('asistente: paso opcional de saldos iniciales', () => {
  it('después de activar ofrece registrar saldos iniciales o omitir', async () => {
    setup();
    vi.mocked(http.post).mockResolvedValue({ configured: true, framework: 'MICRO', paymentAccounts: [], fees: [] } as never);
    const w = mount(SetupWizard, { attachTo: document.body, global: { plugins: [makeRouter()] } });
    const submit = () => w.get('form').trigger('submit');
    await w.get('input[value="RETAIL"]').setValue(true);
    await submit();
    await submit();
    await submit();
    await w.get('#acc-wz-start').setValue('2026-11-01');
    await submit();
    await flushPromises();
    expect(w.emitted('done')).toHaveLength(1);
    expect(w.get('[data-testid="acc-wz-opening"]').text()).toContain('¿Ya tenías dinero, deudas o mercancía?');
    await w.get('[data-testid="acc-wz-opening-start"]').trigger('click');
    await flushPromises();
    expect((w.get('#acc-op-date').element as HTMLInputElement).value).toBe('2026-11-01');
    await w.findAll('button').find((b) => b.text() === 'Omitir por ahora')!.trigger('click');
    expect(w.emitted('close')).toHaveLength(1);
    w.unmount();
  });
});
