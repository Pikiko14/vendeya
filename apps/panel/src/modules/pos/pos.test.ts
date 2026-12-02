import { countCash, expectedCash, ROLES, type PlanFeature, type Role } from '@vendeya/shared';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { navItems } from '@/modules';
import { channelLabel } from '@/modules/orders/api';
import { locationHint, locationScopeError, ROLE_DESCRIPTIONS } from '@/modules/settings/team';
import { resolveGuard, type GuardAuth } from '@/router/guards';

const setPin = vi.fn();
const createRegister = vi.fn();
vi.mock('@/lib/api', () => ({
  api: { get: vi.fn() },
  CSRF_HEADER: {},
  configureApi: vi.fn(),
  http: {
    get: vi.fn(),
    post: (url: string, body: { pin?: string; name?: string; locationId?: string }) => (url.endsWith('/supervisor/pin') ? setPin(body.pin) : createRegister(body)),
    patch: vi.fn(),
  },
}));

import {
  cashBreakdown,
  diffKind,
  diffText,
  hourSeries,
  locationsWithoutRegister,
  methodRows,
  methodTotals,
  pinError,
  pinFormErrors,
  POS_APP_URL,
  posAccess,
  registerFormErrors,
  registerStatus,
  reportKpis,
  type PosReport,
  type PosSession,
} from './api';
import RegisterDialog from './components/RegisterDialog.vue';
import SessionDetail from './components/SessionDetail.vue';
import SupervisorPinForm from './components/SupervisorPinForm.vue';
import PosSettingsPage from './pages/PosSettingsPage.vue';
import { posModule } from './routes';
import { http } from '@/lib/api';

const PRO: PlanFeature[] = ['eInvoicing', 'pos'];
const ENTREPRENEUR: PlanFeature[] = ['bot'];

describe('acceso por plan y rol', () => {
  it('propietario y administrador administran; contador y solo lectura consultan; cajero y vendedor solo abren la caja', () => {
    expect(posAccess('OWNER', PRO)).toBe('manage');
    expect(posAccess('ADMIN', PRO)).toBe('manage');
    expect(posAccess('ACCOUNTANT', PRO)).toBe('view');
    expect(posAccess('READONLY', PRO)).toBe('view');
    expect(posAccess('CASHIER', PRO)).toBe('sell');
    expect(posAccess('SELLER', PRO)).toBe('sell');
  });

  it('oculta el módulo a bodega y agentes de chat', () => {
    expect(posAccess('WAREHOUSE', PRO)).toBe('hidden');
    expect(posAccess('CHAT_AGENT', PRO)).toBe('hidden');
    expect(posAccess(null, PRO)).toBe('hidden');
  });

  it('sin la función `pos` en el plan queda bloqueado (tarjeta de mejora)', () => {
    expect(posAccess('OWNER', ENTREPRENEUR)).toBe('locked');
    expect(posAccess('CASHIER', null)).toBe('locked');
    expect(posAccess('WAREHOUSE', ENTREPRENEUR)).toBe('hidden');
  });

  it('la navegación muestra “Punto de venta” con candado de plan y sin roles ajenos', () => {
    const item = navItems.find((i) => i.id === 'pos')!;
    expect(item.label).toBe('Punto de venta');
    expect(item.feature).toBe('pos');
    expect(item.roles).toEqual(expect.arrayContaining(['OWNER', 'ADMIN', 'ACCOUNTANT', 'READONLY', 'CASHIER', 'SELLER']));
    expect(item.roles).not.toContain('WAREHOUSE');
    expect(item.roles).not.toContain('CHAT_AGENT');
  });

  it('las rutas de gestión exigen rol: configuración solo para administradores, reportes para consulta', () => {
    const children = posModule.routes[0]!.children!;
    const roles = (name: string) => children.find((c) => c.name === name)!.meta!.roles as Role[];
    expect(roles('pos-settings')).toEqual(['OWNER', 'ADMIN']);
    expect(roles('pos-reports')).toEqual(['OWNER', 'ADMIN', 'ACCOUNTANT', 'READONLY']);
    expect(roles('pos-sessions')).not.toContain('CASHIER');
    expect(roles('pos-registers')).not.toContain('CASHIER');
    expect(roles('pos')).toContain('CASHIER');
  });

  it('el cajero entra directo al punto de venta y no ve el resumen del inicio', () => {
    const cashier: GuardAuth = { isAuthenticated: true, onboardingPending: false, hasMerchant: true, hasRole: (...r: Role[]) => r.includes('CASHIER') };
    const owner: GuardAuth = { ...cashier, hasRole: (...r: Role[]) => r.includes('OWNER') };
    expect(resolveGuard({ meta: {}, fullPath: '/', name: 'dashboard' }, cashier)).toEqual({ name: 'pos' });
    expect(resolveGuard({ meta: {}, fullPath: '/', name: 'dashboard' }, owner)).toBe(true);
    expect(resolveGuard({ meta: { roles: ['OWNER', 'ADMIN', 'WAREHOUSE', 'SELLER', 'READONLY'] }, fullPath: '/inventario', name: 'inventory' }, cashier)).toEqual({ name: 'forbidden' });
    const dashboard = navItems.find((i) => i.id === 'dashboard')!;
    expect(dashboard.roles).not.toContain('CASHIER');
  });

  it('el cajero no tiene acceso a productos, inventario ni reportes (costos)', () => {
    const visible = navItems.filter((i) => !i.platformAdmin && (!i.roles || i.roles.includes('CASHIER'))).map((i) => i.id);
    expect(visible).toContain('pos');
    for (const id of ['products', 'inventory', 'reports', 'orders', 'settings']) expect(visible).not.toContain(id);
  });

  it('abre la app de caja bajo /ops', () => {
    expect(POS_APP_URL).toBe('/ops/pos');
  });
});

describe('arqueo: diferencias', () => {
  const session: PosSession = {
    id: 's1',
    registerName: 'Caja 1',
    cashierName: 'Camila',
    openedAt: '2026-12-01T13:00:00.000Z',
    closedAt: '2026-12-01T23:00:00.000Z',
    status: 'CLOSED',
    openingFloat: 100_000,
    cashSales: 350_000,
    ins: 20_000,
    withdrawals: 200_000,
    expectedByMethod: { CASH: 270_000, CARD: 180_000 },
    countedByMethod: { CASH: 265_000, CARD: 180_000 },
    differenceByMethod: null,
    cashDifference: null,
    countedDenominations: { bills: { '50000': 4, '20000': 3 }, coins: { '1000': 3, '500': 4 } },
    salesCount: 12,
    total: 530_000,
  };

  it('faltante es negativo, sobrante positivo', () => {
    expect(diffKind(-5000)).toBe('shortage');
    expect(diffKind(2000)).toBe('overage');
    expect(diffKind(0)).toBe('even');
    expect(diffKind(null)).toBe('even');
    expect(diffText(-5000)).toBe('Faltante $5.000');
    expect(diffText(2000)).toBe('Sobrante $2.000');
    expect(diffText(0)).toBe('Cuadra');
  });

  it('calcula esperado y contado con las fórmulas compartidas', () => {
    const b = cashBreakdown(session);
    expect(b.expected).toBe(expectedCash({ openingFloat: 100_000, cashSales: 350_000, ins: 20_000, withdrawals: 200_000 }));
    expect(b.expected).toBe(270_000);
    expect(b.counted).toBe(countCash(session.countedDenominations!));
    expect(b.counted).toBe(265_000);
    expect(b.difference).toBe(-5_000);
    // Si el servidor ya trae la diferencia, manda la del servidor.
    expect(cashBreakdown({ ...session, cashDifference: -4_000 }).difference).toBe(-4_000);
  });

  it('arma filas por medio de pago con efectivo primero y sin medios vacíos', () => {
    const rows = methodRows({ expectedByMethod: { NEQUI: 0, CARD: 180_000, CASH: 270_000 }, countedByMethod: { CARD: 179_000, CASH: 270_000 }, differenceByMethod: null });
    expect(rows.map((r) => r.label)).toEqual(['Efectivo', 'Datáfono (tarjeta)']);
    expect(rows[1]!.difference).toBe(-1_000);
    expect(rows[0]!.difference).toBe(0);
  });

  it('el detalle resalta el faltante en rojo y enlaza al informe Z', () => {
    const w = mount(SessionDetail, { props: { session } });
    const box = w.get('[data-testid="cash-diff"]');
    expect(box.text()).toContain('Faltante $5.000');
    expect(box.find('.text-danger').exists()).toBe(true);
    expect(w.text()).toContain('Informe Z (PDF)');
    expect(w.text()).toContain('Retiros a caja fuerte');
  });

  it('un sobrante se muestra como sobrante', () => {
    const w = mount(SessionDetail, { props: { session: { ...session, cashDifference: 3_000 } } });
    expect(w.get('[data-testid="cash-diff"]').text()).toContain('Sobrante $3.000');
  });
});

describe('reportes', () => {
  const report: PosReport = {
    byRegister: [],
    byCashier: [],
    byMethod: { CASH: 100_000, NEQUI: 250_000 },
    byHour: [
      { hour: 7, total: 10_000 },
      { hour: 12, total: 90_000 },
    ],
    sessions: [{ cashDifference: -2_000 } as PosSession, { cashDifference: 500 } as PosSession],
    totals: { total: 350_000, salesCount: 7 },
  };

  it('KPIs: ticket promedio y suma de diferencias', () => {
    expect(reportKpis(report)).toEqual({ total: 350_000, salesCount: 7, avgTicket: 50_000, cashDifference: -1_500 });
  });

  it('medios de pago desde objeto o lista, ordenados por total', () => {
    expect(methodTotals(report.byMethod).map((m) => m.label)).toEqual(['Nequi', 'Efectivo']);
    expect(methodTotals([{ method: 'BREB', total: 5 }])[0]!.label).toBe('Bre-B');
  });

  it('serie por hora con horas vacías en cero', () => {
    const s = hourSeries(report.byHour);
    expect(s[0]).toEqual({ label: '07h', value: 10_000 });
    expect(s.find((x) => x.label === '12h')!.value).toBe(90_000);
    expect(s.find((x) => x.label === '09h')!.value).toBe(0);
    expect(hourSeries([])).toEqual([]);
  });
});

describe('PIN de supervisor', () => {
  beforeEach(() => setPin.mockReset().mockResolvedValue({ ok: true }));

  it('valida 4–6 dígitos y rechaza PIN triviales', () => {
    expect(pinError('123')).toMatch(/entre 4 y 6/);
    expect(pinError('1234567')).toMatch(/entre 4 y 6/);
    expect(pinError('12a4')).toMatch(/entre 4 y 6/);
    expect(pinError('1111')).toMatch(/fácil/);
    expect(pinError('1234')).toMatch(/fácil/);
    expect(pinError('6543')).toMatch(/fácil/);
    expect(pinError('2580')).toBeNull();
    expect(pinFormErrors({ pin: '2580', confirm: '2581' }).confirm).toBe('Los PIN no coinciden');
    expect(pinFormErrors({ pin: '2580', confirm: '' }).confirm).toBe('Confirma el PIN');
    expect(pinFormErrors({ pin: '258013', confirm: '258013' })).toEqual({});
  });

  it('el formulario no envía si no coincide y limpia los campos tras guardar', async () => {
    setActivePinia(createPinia());
    const w = mount(SupervisorPinForm);
    const [pin, confirm] = w.findAll('input');
    expect(pin!.attributes('type')).toBe('password');
    await pin!.setValue('2580');
    await confirm!.setValue('2581');
    await w.get('form').trigger('submit');
    expect(setPin).not.toHaveBeenCalled();
    expect(w.text()).toContain('Los PIN no coinciden');

    await pin!.setValue('25x80');
    expect((pin!.element as HTMLInputElement).value).toBe('2580');
    await confirm!.setValue('2580');
    await w.get('form').trigger('submit');
    await flushPromises();
    expect(setPin).toHaveBeenCalledWith('2580');
    expect((pin!.element as HTMLInputElement).value).toBe('');
    expect((confirm!.element as HTMLInputElement).value).toBe('');
  });
});

describe('cajas', () => {
  const existing = [{ id: 'r1', name: 'Caja 1', locationId: 'l1', active: true }];

  it('valida nombre, sede y duplicados por sede', () => {
    expect(registerFormErrors({ name: ' ', locationId: '' })).toEqual({ name: 'Escribe un nombre de al menos 2 caracteres', locationId: 'Elige la sede de la caja' });
    expect(registerFormErrors({ name: '<b>', locationId: 'l1' }).name).toMatch(/< ni >/);
    expect(registerFormErrors({ name: 'x'.repeat(61), locationId: 'l1' }).name).toMatch(/60/);
    expect(registerFormErrors({ name: 'caja 1', locationId: 'l1' }, existing).name).toMatch(/Ya existe/);
    expect(registerFormErrors({ name: 'Caja 1', locationId: 'l2' }, existing)).toEqual({});
    expect(registerFormErrors({ name: 'Caja 1', locationId: 'l1' }, existing, 'r1')).toEqual({});
  });

  it('detecta sedes sin caja activa y describe el estado', () => {
    const locs = [
      { id: 'l1', name: 'Centro' },
      { id: 'l2', name: 'Norte' },
    ];
    expect(locationsWithoutRegister(locs, [...existing, { id: 'r2', name: 'X', locationId: 'l2', active: false }]).map((l) => l.name)).toEqual(['Norte']);
    expect(registerStatus({ id: 'r', name: 'Caja', locationId: 'l1', active: true, openSession: { id: 's', cashierName: 'Camila', openedAt: '2026-12-01T13:05:00.000Z' } })).toBe('Abierta por Camila desde las 08:05');
    expect(registerStatus({ id: 'r', name: 'Caja', locationId: 'l1', active: true })).toBe('Cerrada');
    expect(registerStatus({ id: 'r', name: 'Caja', locationId: 'l1', active: false })).toBe('Inactiva');
  });

  it('el diálogo no crea la caja si falta la sede y la crea con datos válidos', async () => {
    setActivePinia(createPinia());
    createRegister.mockReset().mockResolvedValue({ id: 'r9', name: 'Caja 2', locationId: 'l1', active: true });
    const locations = [
      { value: 'l1', label: 'Centro' },
      { value: 'l2', label: 'Norte' },
    ];
    const w = mount(RegisterDialog, { props: { open: true, registers: [], locations }, attachTo: document.body });
    const form = document.querySelector('#register-form') as HTMLFormElement;
    const name = document.querySelector('#reg-name') as HTMLInputElement;
    name.value = 'Caja 2';
    name.dispatchEvent(new Event('input'));
    form.dispatchEvent(new Event('submit'));
    await flushPromises();
    expect(createRegister).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('Elige la sede de la caja');

    const sel = document.querySelector('#reg-loc') as HTMLSelectElement;
    sel.selectedIndex = 1; // placeholder + Centro
    sel.dispatchEvent(new Event('change'));
    form.dispatchEvent(new Event('submit'));
    await flushPromises();
    expect(createRegister).toHaveBeenCalledWith({ name: 'Caja 2', locationId: 'l1' });
    expect(w.emitted('saved')?.[0]?.[0]).toMatchObject({ id: 'r9', locationName: 'Centro' });
    w.unmount();
  });
});

describe('equipo y canal de pedidos', () => {
  it('el rol Cajero existe con su descripción y exige sede', () => {
    expect(ROLES).toContain('CASHIER');
    expect(ROLE_DESCRIPTIONS.CASHIER).toMatch(/punto de venta/);
    expect(locationScopeError('CASHIER', [])).toBe('Elige la sede donde está su caja');
    expect(locationScopeError('CASHIER', ['l1'])).toBeNull();
    expect(locationScopeError('ADMIN', [])).toBeNull();
    expect(locationScopeError('SELLER', [])).toBe('Elige al menos una sede');
    expect(locationHint('CASHIER')).toMatch(/cajas de estas sedes/);
    expect(locationHint('SELLER')).toBeUndefined();
  });

  it('las ventas del POS se ven como “Mostrador (POS)” y los canales desconocidos no rompen', () => {
    expect(channelLabel('POS')).toBe('Mostrador (POS)');
    expect(channelLabel('COUNTER')).toBe('Mostrador');
    expect(channelLabel('WHATSAPP')).toBe('WhatsApp');
    expect(channelLabel('MARKETPLACE')).toBe('Marketplace');
    expect(channelLabel(null)).toBe('Sin canal');
  });
});

describe('configuración: diferencia máxima al cerrar caja', () => {
  it('muestra $50.000 por defecto, valida enteros y envía el valor al guardar', async () => {
    const base = { discountSupervisorPct: 10, defaultDocument: 'POS', receiptFooter: 'Gracias' };
    vi.mocked(http.get).mockResolvedValue(base as never);
    vi.mocked(http.patch).mockClear();
    vi.mocked(http.patch).mockImplementation(async (_u: string, b: unknown) => ({ ...base, ...(b as object) }) as never);
    const w = mount(PosSettingsPage, { attachTo: document.body, global: { stubs: { RouterLink: true, PageHeader: true } } });
    await flushPromises();
    const input = w.get('#pos-cash-diff');
    expect((input.element as HTMLInputElement).value).toBe('50000');
    expect(w.text()).toMatch(/más de \$50\.000 en efectivo/);
    const form = w.findAll('form').find((f) => f.find('#pos-cash-diff').exists())!;
    // Decimales: no se envía.
    await input.setValue('1500.5');
    await form.trigger('submit');
    await flushPromises();
    expect(w.text()).toMatch(/sin decimales/);
    expect(http.patch).not.toHaveBeenCalled();
    // 0 = siempre pide supervisor.
    await input.setValue('0');
    expect(w.text()).toMatch(/cualquier faltante o sobrante/);
    await input.setValue('80000');
    await form.trigger('submit');
    await flushPromises();
    expect(http.patch).toHaveBeenCalledWith('/pos/settings', expect.objectContaining({ cashDiffSupervisorThreshold: 80000 }));
    w.unmount();
  });
});

describe('configuración: vender sin stock', () => {
  it('apagado por defecto; al encenderlo advierte y se envía al guardar', async () => {
    const base = { discountSupervisorPct: 10, defaultDocument: 'POS', receiptFooter: 'Gracias' };
    vi.mocked(http.get).mockResolvedValue(base as never);
    vi.mocked(http.patch).mockImplementation(async (_u: string, b: unknown) => ({ ...base, ...(b as object) }) as never);
    const w = mount(PosSettingsPage, { attachTo: document.body, global: { stubs: { RouterLink: true, PageHeader: true } } });
    await flushPromises();
    const sw = w.get('#pos-oversell');
    expect(sw.attributes('aria-checked')).toBe('false');
    expect(w.text()).not.toMatch(/inventario puede quedar descuadrado/);
    await sw.trigger('click');
    expect(sw.attributes('aria-checked')).toBe('true');
    expect(w.text()).toMatch(/inventario puede quedar descuadrado/);
    await w.findAll('form').find((f) => f.find('#pos-oversell').exists())!.trigger('submit');
    await flushPromises();
    expect(http.patch).toHaveBeenCalledWith('/pos/settings', expect.objectContaining({ allowOversell: true }));
    w.unmount();
  });
});
