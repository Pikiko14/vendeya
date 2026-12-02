import type { PlanFeature, Role } from '@vendeya/shared';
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
import { creditNotePayload, creditNoteRowErrors, creditNoteRows, draftFromReceived, friendlyError, receivedTitle, type ReceivedDocument } from './api';
import RadianActions from './components/RadianActions.vue';
import ReceivedInvoiceDetailPage from './pages/ReceivedInvoiceDetailPage.vue';
import ReceivedInvoicesPage from './pages/ReceivedInvoicesPage.vue';
import { purchasesModule } from './routes';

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
}

async function makeRouter(path: string) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', name: 'dashboard', component: { template: '<div />' } }, ...purchasesModule.routes] });
  await router.push(path);
  return router;
}

function getRoutes(map: Record<string, unknown>) {
  vi.mocked(http.get).mockImplementation(async (url: string) => {
    if (url in map) return map[url] as never;
    const k = Object.keys(map).find((p) => url.startsWith(p));
    if (k) return map[k] as never;
    return [] as never;
  });
}

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  vi.mocked(http.get).mockReset();
  vi.mocked(http.post).mockReset();
  vi.mocked(api.post).mockReset();
  document.body.innerHTML = '';
});

const SUPPLIER = { docType: 'NIT', docNumber: '800199436', dv: 4, name: 'Granos del Valle SAS', personType: 'JURIDICA' as const, regime: 'RESPONSABLE_IVA' as const, responsibilities: ['O-13'], email: null, thirdPartyId: 't1' };

const CREDIT: ReceivedDocument = {
  id: 'n1',
  kind: 'CREDIT_NOTE',
  kindLabel: 'Nota crédito del proveedor',
  keyName: 'CUDE',
  cufe: 'c'.repeat(96),
  number: 'NCP45',
  issueDate: '2026-11-25',
  dueDate: null,
  currency: 'COP',
  status: 'RECEIVED',
  statusLabel: 'Recibida',
  supplier: SUPPLIER,
  lines: [
    { lineNumber: 1, description: 'Arroz 500 g', quantity: 2, unitPrice: 2000, discount: 0, subtotal: 4000, taxCode: 'IVA_19', ivaRate: 19, iva: 760, supplierCode: 'ARZ-500', barcode: null, variantId: 'v1', matchedBy: 'BARCODE', variant: { id: 'v1', sku: 'ARZ', name: 'Arroz' } },
    { lineNumber: 2, description: 'Flete (descuento)', quantity: 1, unitPrice: 5000, discount: 0, subtotal: 5000, taxCode: 'EXCLUIDO', ivaRate: null, iva: 0, supplierCode: 'FLT', barcode: null, variantId: null, matchedBy: null, variant: null },
    { lineNumber: 3, description: 'Bonificación', quantity: 1, unitPrice: 1000, discount: 0, subtotal: 1000, taxCode: 'EXCLUIDO', ivaRate: null, iva: 0, supplierCode: null, barcode: null, variantId: null, matchedBy: null, variant: null },
  ],
  totals: { subtotal: 10000, iva: 760, total: 10760 },
  events: [],
  allowedEvents: [],
  radianApplies: false,
  decisionDeadline: null,
  purchaseInvoiceId: null,
  purchaseCreditNoteId: null,
  linked: false,
  reference: { number: 'FEP1234', cufe: 'a'.repeat(96), issueDate: '2026-11-20', found: true, receivedDocumentId: 'r1', purchaseInvoiceId: 'p1', total: 94800, status: 'RECEIVED' },
  discrepancy: { referenceId: 'FEP1234', code: '1', label: 'Devolución de parte de los bienes', description: 'Arroz dañado' },
  creditNoteDraft: {
    ready: true,
    blockers: [],
    warnings: ['Una línea de la nota no se relacionó con la compra: revísala antes de registrar.'],
    invoiceId: 'p1',
    returnStock: true,
    lines: [
      { lineNumber: 1, description: 'Arroz 500 g', quantity: 2, amount: 4000, invoiceLineId: 'pl1', invoiceLineDescription: 'Arroz', mode: 'QUANTITY', matchedBy: 'SUPPLIER_CODE', available: 20000, problem: null },
      { lineNumber: 2, description: 'Flete (descuento)', quantity: 1, amount: 5000, invoiceLineId: 'pl2', invoiceLineDescription: 'Flete', mode: 'AMOUNT', matchedBy: 'SUPPLIER_CODE', available: 29000, problem: null },
      { lineNumber: 3, description: 'Bonificación', quantity: 1, amount: 1000, invoiceLineId: null, invoiceLineDescription: null, mode: null, matchedBy: null, available: null, problem: 'No la encontramos en la compra: elígela tú.' },
    ],
    body: {
      invoiceId: 'p1',
      supplierNoteNumber: 'NCP45',
      issueDate: '2026-11-25',
      reason: 'Devolución de parte de los bienes: Arroz dañado',
      cufe: 'c'.repeat(96),
      returnStock: true,
      lines: [{ invoiceLineId: 'pl1', quantity: 2 }, { invoiceLineId: 'pl2', amount: 5000 }],
    },
  },
  debitNoteDraft: null,
};

const DEBIT: ReceivedDocument = {
  ...CREDIT,
  id: 'n2',
  kind: 'DEBIT_NOTE',
  kindLabel: 'Nota débito del proveedor',
  number: 'NDP7',
  dueDate: '2026-12-26',
  lines: [{ lineNumber: 1, description: 'Flete urgente', quantity: 1, unitPrice: 3000, discount: 0, subtotal: 3000, taxCode: 'IVA_19', ivaRate: 19, iva: 570, supplierCode: 'FLETE-URG', barcode: null, variantId: 'v9', matchedBy: 'SKU', variant: { id: 'v9', sku: 'X', name: 'X' } }],
  discrepancy: { referenceId: null, code: '2', label: 'Gastos por cobrar', description: 'Flete urgente' },
  creditNoteDraft: null,
  debitNoteDraft: { ready: true, blockers: [], originalPurchaseInvoiceId: 'p1', supplierInvoiceNumber: 'NDP7', cufe: 'd'.repeat(96), receivedDocumentId: 'n2', issueDate: '2026-11-26', notes: 'Nota débito NDP7 sobre la factura FEP1234. Gastos por cobrar: Flete urgente.' },
};

const PURCHASE = {
  id: 'p1',
  lines: [
    { id: 'pl1', lineNo: 1, variantId: 'v1', description: 'Arroz', quantity: 10, base: 20000, creditedBase: 0 },
    { id: 'pl2', lineNo: 2, variantId: null, description: 'Flete', quantity: 2, base: 29000, creditedBase: 0 },
    { id: 'pl3', lineNo: 3, variantId: null, description: 'Bonificaciones', quantity: 1, base: 3000, creditedBase: 0 },
  ],
};

describe('lista de documentos recibidos', () => {
  it('muestra el tipo con nombre amigable, filtra por tipo y la carga masiva acepta tipos mezclados', async () => {
    login('OWNER');
    getRoutes({
      '/einvoicing/received': {
        items: [
          { id: 'r1', kind: 'INVOICE', kindLabel: 'Factura del proveedor', cufe: 'a', number: 'FEP1234', issueDate: '2026-11-20', dueDate: null, supplier: SUPPLIER, totals: { subtotal: 1, iva: 0, total: 1 }, status: 'RECEIVED', statusLabel: 'Recibida (sin acuse)', purchaseInvoiceId: null, linked: false },
          { id: 'n1', kind: 'CREDIT_NOTE', kindLabel: 'Nota crédito del proveedor', referencedNumber: 'FEP1234', cufe: 'c', number: 'NCP45', issueDate: '2026-11-25', dueDate: null, supplier: SUPPLIER, totals: { subtotal: 1, iva: 0, total: 1 }, status: 'RECEIVED', statusLabel: 'Recibida', purchaseInvoiceId: null, linked: false },
        ],
        total: 2,
        page: 1,
        pageSize: 20,
      },
    });
    vi.mocked(api.post).mockResolvedValueOnce({
      data: {
        total: 3,
        created: 2,
        existing: 1,
        failed: 0,
        results: [
          { fileName: 'f.xml', ok: true, status: 'CREATED', document: { ...CREDIT, id: 'r9', kind: 'INVOICE', kindLabel: 'Factura del proveedor', number: 'FEP9' } },
          { fileName: 'nc.xml', ok: true, status: 'CREATED', document: CREDIT },
          { fileName: 'nd.zip', ok: true, status: 'EXISTING', document: DEBIT },
        ],
      },
    } as never);
    const router = await makeRouter('/compras/facturas-electronicas');
    const w = mount(ReceivedInvoicesPage, { global: { plugins: [router] } });
    await flushPromises();
    const kinds = w.findAll('[data-testid="rcv-kind"]').map((b) => b.text());
    expect(kinds).toEqual(['Factura del proveedor', 'Nota crédito del proveedor']);
    expect(w.text()).toContain('Sobre la factura FEP1234');
    // La nota no muestra estado RADIAN; la factura sí.
    expect(w.text()).toContain('Recibida (sin acuse)');
    expect(w.findAll('option').map((o) => o.text())).toEqual(expect.arrayContaining(['Nota crédito del proveedor', 'Nota débito del proveedor']));

    const kindSelect = w.get('[data-testid="rcv-kind-filter"]').element as HTMLSelectElement;
    kindSelect.selectedIndex = 2;
    kindSelect.dispatchEvent(new Event('change'));
    await flushPromises();
    expect(vi.mocked(http.get).mock.calls.some(([url, cfg]) => url === '/einvoicing/received' && (cfg as { params?: Record<string, unknown> })?.params?.kind === 'CREDIT_NOTE')).toBe(true);

    const vm = w.vm as unknown as { onFiles: (f: File[]) => Promise<void> };
    await vm.onFiles([new File(['<Invoice/>'], 'f.xml'), new File(['<CreditNote/>'], 'nc.xml'), new File(['PK'], 'nd.zip')]);
    await flushPromises();
    expect(vi.mocked(api.post).mock.calls[0]![0]).toBe('/einvoicing/received/upload/bulk');
    expect(w.findAll('[data-testid="rcv-bulk-kind"]').map((x) => x.text())).toEqual(['· Factura del proveedor', '· Nota crédito del proveedor', '· Nota débito del proveedor (ya estaba)']);
  });
});

describe('detalle de una nota crédito', () => {
  it('muestra la factura que corrige, no ofrece eventos RADIAN y registra la nota en Compras con el borrador', async () => {
    login('OWNER');
    getRoutes({ '/einvoicing/received/n1': CREDIT, '/purchases/invoices/p1': PURCHASE });
    vi.mocked(http.post).mockResolvedValue({ id: 'cn1', total: 10760, payableReduction: 10760 } as never);
    const router = await makeRouter('/compras/facturas-electronicas/n1');
    const w = mount(ReceivedInvoiceDetailPage, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();
    expect(w.text()).toContain('Nota crédito NCP45');
    expect(w.get('[data-testid="rcv-kind"]').text()).toBe('Nota crédito del proveedor');
    expect(w.get('[data-testid="rcv-reference"]').text()).toContain('Arroz dañado');
    expect(w.get('[data-testid="rcv-ref-link"]').attributes('href')).toBe('/compras/facturas-electronicas/r1');
    expect(w.find('[data-testid="radian"]').exists()).toBe(false);
    expect(w.get('[data-testid="radian-note"]').text()).toContain('no llevan acuse');
    expect(w.find('[data-testid="radian-030"]').exists()).toBe(false);
    expect(w.find('[data-testid="rcv-register"]').exists()).toBe(false);
    expect(w.text()).toContain('CUDE');

    await w.get('[data-testid="rcv-register-credit"]').trigger('click');
    await flushPromises();
    expect(http.get).toHaveBeenCalledWith('/purchases/invoices/p1');
    expect(document.body.textContent).toContain('Una línea de la nota no se relacionó');
    expect(document.body.textContent).toContain('No la encontramos en la compra');
    // La línea 3 no se relacionó: si se marca sin elegir la línea de la compra, se pide.
    const row3 = document.body.querySelector('[data-testid="rcv-cn-row-3"]')!;
    const check = row3.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    check.checked = true;
    check.dispatchEvent(new Event('change'));
    await flushPromises();
    document.body.querySelector<HTMLFormElement>('#rcv-credit-form')!.dispatchEvent(new Event('submit'));
    await flushPromises();
    expect(http.post).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('Elige a qué línea de la compra corresponde');
    // Elige la línea de bonificaciones (por valor, con el tope de lo que queda).
    const sel = row3.querySelector<HTMLSelectElement>('select')!;
    sel.selectedIndex = 3;
    sel.dispatchEvent(new Event('change'));
    await flushPromises();
    document.body.querySelector<HTMLFormElement>('#rcv-credit-form')!.dispatchEvent(new Event('submit'));
    await flushPromises();
    expect(http.post).toHaveBeenCalledWith('/purchases/credit-notes', {
      invoiceId: 'p1',
      supplierNoteNumber: 'NCP45',
      issueDate: '2026-11-25',
      reason: 'Devolución de parte de los bienes: Arroz dañado',
      cufe: 'c'.repeat(96),
      returnStock: true,
      lines: [
        { invoiceLineId: 'pl1', quantity: 2 },
        { invoiceLineId: 'pl2', amount: 5000 },
        { invoiceLineId: 'pl3', amount: 1000 },
      ],
    });
    // Recarga el documento después de registrar.
    expect(vi.mocked(http.get).mock.calls.filter(([u]) => u === '/einvoicing/received/n1').length).toBe(2);
    w.unmount();
  });

  it('si la factura original no está registrada lo explica y no deja registrar; si ya está registrada lleva a la compra', async () => {
    login('OWNER');
    const blocked = { ...CREDIT, reference: { ...CREDIT.reference!, purchaseInvoiceId: null }, creditNoteDraft: { ...CREDIT.creditNoteDraft!, ready: false, invoiceId: null, body: null, warnings: [], blockers: ['Primero registra la factura FEP1234 como compra; después registras esta nota crédito sobre esa compra.'] } };
    getRoutes({ '/einvoicing/received/n1': blocked });
    let router = await makeRouter('/compras/facturas-electronicas/n1');
    let w = mount(ReceivedInvoiceDetailPage, { global: { plugins: [router] } });
    await flushPromises();
    expect(w.get('[data-testid="rcv-blockers"]').text()).toContain('Primero registra la factura FEP1234');
    expect(w.get('[data-testid="rcv-register-credit"]').attributes('disabled')).toBeDefined();
    w.unmount();

    getRoutes({ '/einvoicing/received/n1': { ...CREDIT, linked: true, purchaseCreditNoteId: 'cn1' } });
    router = await makeRouter('/compras/facturas-electronicas/n1');
    w = mount(ReceivedInvoiceDetailPage, { global: { plugins: [router] } });
    await flushPromises();
    expect(w.find('[data-testid="rcv-register-credit"]').exists()).toBe(false);
    expect(w.get('[data-testid="rcv-see-purchase"]').attributes('href')).toBe('/compras/facturas/p1');
    expect(w.text()).toContain('Registrada en Compras');
  });

  it('solo lectura no ve el botón de registrar', async () => {
    login('READONLY');
    getRoutes({ '/einvoicing/received/n1': CREDIT });
    const router = await makeRouter('/compras/facturas-electronicas/n1');
    const w = mount(ReceivedInvoiceDetailPage, { global: { plugins: [router] } });
    await flushPromises();
    expect(w.find('[data-testid="rcv-register-credit"]').exists()).toBe(false);
  });
});

describe('detalle de una nota débito', () => {
  it('ofrece «Registrar nota débito» que abre el formulario de compra prellenado', async () => {
    login('OWNER');
    getRoutes({ '/einvoicing/received/n2': DEBIT });
    const router = await makeRouter('/compras/facturas-electronicas/n2');
    const w = mount(ReceivedInvoiceDetailPage, { global: { plugins: [router] } });
    await flushPromises();
    expect(w.text()).toContain('Nota débito NDP7');
    expect(w.text()).toContain('Se registra como una compra nueva');
    const btn = w.get('[data-testid="rcv-register-debit"]');
    expect(btn.text()).toContain('Registrar nota débito');
    expect(btn.attributes('href')).toBe('/compras/nueva?recibida=n2');
    expect(w.find('[data-testid="radian-note"]').exists()).toBe(true);
  });

  it('el borrador de compra de la nota débito: líneas de gasto (no mueven inventario) y nota que la relaciona con la factura', () => {
    const d = draftFromReceived(DEBIT);
    expect(d.form).toMatchObject({ supplierInvoiceNumber: 'NDP7', cufe: DEBIT.cufe, receivedDocumentId: 'n2', thirdPartyId: 't1', dueDate: '2026-12-26', notes: 'Nota débito NDP7 sobre la factura FEP1234. Gastos por cobrar: Flete urgente.' });
    expect(d.lines[0]).toMatchObject({ kind: 'expense', variantId: null, expenseCategory: 'OTHER', description: 'Flete urgente', quantity: 1, unitCost: 3000, taxCode: 'IVA_19' });
    const dec = draftFromReceived({ ...DEBIT, debitNoteDraft: null, lines: [{ ...DEBIT.lines[0]!, quantity: 2.5, unitPrice: 1000 }] });
    expect(dec.lines[0]).toMatchObject({ quantity: 1, unitCost: 2500, description: 'Flete urgente (2,5)' });
    expect(dec.form.notes).toBe('Nota débito NDP7 sobre la factura FEP1234.');
  });

  it('una nota crédito no se convierte en compra nueva y RADIAN no aplica a notas', async () => {
    let err: unknown;
    try {
      draftFromReceived(CREDIT);
    } catch (e) {
      err = e;
    }
    expect(friendlyError(err)).toContain('Registrar nota crédito');
    const router = await makeRouter('/compras');
    const w = mount(RadianActions, { props: { doc: { ...DEBIT, radianApplies: undefined }, canSend: true, hasEInvoicing: true }, global: { plugins: [router] } });
    expect(w.find('[data-testid="radian-030"]').exists()).toBe(false);
    expect(w.text()).toContain('esos pasos se hacen sobre la factura');
    const err2 = Object.assign(new Error('x'), { isAxiosError: true, response: { status: 409, data: { statusCode: 409, code: 'RADIAN_NOT_FOR_NOTES', message: 'tech' } } });
    expect(friendlyError(err2)).toContain('solo para facturas');
  });
});

describe('utilidades de la nota crédito', () => {
  it('filas, validación y cuerpo para Compras', () => {
    const rows = creditNoteRows(CREDIT.creditNoteDraft!);
    expect(rows.map((r) => [r.include, r.mode, r.quantity, r.amount])).toEqual([
      [true, 'QUANTITY', 2, null],
      [true, 'AMOUNT', null, 5000],
      [false, 'AMOUNT', null, 1000],
    ]);
    expect(creditNoteRowErrors(rows).ok).toBe(true);
    rows[1]!.amount = 40_000;
    expect(creditNoteRowErrors(rows).errors[2]).toContain('solo quedan 29.000');
    rows[1]!.amount = 5000;
    rows[0]!.quantity = 1.5;
    expect(creditNoteRowErrors(rows).errors[1]).toContain('unidades');
    rows[0]!.quantity = 2;
    rows[2]!.include = true;
    rows[2]!.invoiceLineId = 'pl1';
    expect(creditNoteRowErrors(rows).errors[3]).toContain('ya está en otra fila');
    expect(creditNoteRowErrors(rows.map((r) => ({ ...r, include: false }))).message).toBe('Elige al menos una línea de la nota');
    rows[2]!.include = false;
    const body = creditNotePayload({ ...CREDIT, creditNoteDraft: { ...CREDIT.creditNoteDraft!, body: null } }, rows, { reason: ' Arroz <dañado> ', returnStock: false });
    expect(body).toEqual({ invoiceId: 'p1', supplierNoteNumber: 'NCP45', issueDate: '2026-11-25', reason: 'Arroz dañado', cufe: 'c'.repeat(96), returnStock: false, lines: [{ invoiceLineId: 'pl1', quantity: 2 }, { invoiceLineId: 'pl2', amount: 5000 }] });
    expect(receivedTitle(DEBIT)).toBe('Nota débito NDP7');
    expect(receivedTitle({ number: 'F1' })).toBe('Factura F1');
  });
});
