import 'fake-indexeddb/auto';
import { expectedCash } from '@vendeya/shared';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PosReceipt from '@/components/pos/PosReceipt.vue';
import VoidSaleForm from '@/components/pos/VoidSaleForm.vue';
import { network } from '@/lib/network';
import { usePosStore } from '@/stores/pos';
import { emptyByMethod } from './logic';
import { dianState, filterShiftSales, mergeShiftSales, receiptToRecord, shiftTotals, type ServerShiftItem, type ShiftItem } from './shift';
import type { PosSaleRecord } from './types';

const bm = (o: Partial<ReturnType<typeof emptyByMethod>>) => ({ ...emptyByMethod(), ...o });

function local(over: Partial<PosSaleRecord> & { clientId: string }): PosSaleRecord {
  return {
    sessionClientId: 's1',
    provisionalNumber: 'C1-000001',
    createdAt: '2026-12-01T15:00:00.000Z',
    payload: { offline: true } as PosSaleRecord['payload'],
    lines: [{ name: 'Camiseta', detail: null, quantity: 2, unitPrice: 20_000, discount: 0, total: 40_000, taxCode: 'IVA_19' }],
    totals: { lineGross: [40_000], globalDiscountByLine: [0], lineTotals: [40_000], subtotal: 40_000, lineDiscounts: 0, globalDiscount: 0, total: 40_000 },
    taxes: [],
    payments: [{ method: 'CASH', amount: 40_000, received: 50_000 }],
    byMethod: bm({ CASH: 40_000 }),
    change: 10_000,
    customer: null,
    document: 'POS',
    cashierName: 'Camilo',
    registerName: 'Caja 1',
    status: 'queued',
    ...over,
  };
}

function server(over: Partial<ServerShiftItem> & { clientId: string }): ServerShiftItem {
  return {
    id: `srv-${over.clientId}`,
    provisionalNumber: 'C1-000001',
    orderNumber: 40,
    createdAt: '2026-12-01T14:00:00.000Z',
    customerName: null,
    total: 45_000,
    change: 5_000,
    methods: ['CASH'],
    byMethod: { CASH: 45_000 },
    status: 'COMPLETED',
    offline: false,
    voidedAt: null,
    voidReason: null,
    document: { id: 'd1', fullNumber: 'POS7', status: 'ACCEPTED', type: 'POS', contingency: false },
    creditNote: null,
    itemsCount: 1,
    ...over,
  };
}

beforeEach(() => {
  setActivePinia(createPinia());
  network.simulatedOffline = false;
  network.browserOnline = true;
});

describe('ventas del turno: unión servidor + cola local', () => {
  it('deduplica por clientId (manda el servidor) y agrega las pendientes locales, más reciente primero', () => {
    const merged = mergeShiftSales(
      [server({ clientId: 'a', provisionalNumber: 'C1-000001' }), server({ clientId: 'b', provisionalNumber: 'C1-000002', createdAt: '2026-12-01T14:30:00.000Z', status: 'VOIDED', creditNote: { fullNumber: 'NC3', status: 'ACCEPTED' } })],
      [
        local({ clientId: 'a', provisionalNumber: 'C1-000001', status: 'synced' }),
        local({ clientId: 'c', provisionalNumber: 'C1-000003', createdAt: '2026-12-01T15:00:00.000Z' }),
        local({ clientId: 'd', provisionalNumber: 'C1-000004', createdAt: '2026-12-01T15:10:00.000Z', status: 'failed', error: 'Caja no abierta' }),
      ],
    );
    expect(merged.map((m) => [m.provisionalNumber, m.status])).toEqual([
      ['C1-000004', 'PENDING'],
      ['C1-000003', 'PENDING'],
      ['C1-000002', 'VOIDED'],
      ['C1-000001', 'COMPLETED'],
    ]);
    expect(merged.find((m) => m.clientId === 'a')).toMatchObject({ saleId: 'srv-a', total: 45_000, orderNumber: 40 });
    expect(merged.find((m) => m.clientId === 'd')!.syncError).toBe('Caja no abierta');
  });

  it('sin conexión (sin datos del servidor) usa solo lo local', () => {
    const merged = mergeShiftSales(null, [local({ clientId: 'x', status: 'synced', result: { saleId: 's', orderId: 'o', orderNumber: 9, total: 40_000, change: 0, document: null } })]);
    expect(merged[0]).toMatchObject({ status: 'COMPLETED', saleId: 's', orderNumber: 9 });
  });

  it('busca por número provisional, de pedido, de documento o cliente y filtra por medio de pago', () => {
    const items = mergeShiftSales(
      [
        server({ clientId: 'a', provisionalNumber: 'C1-000001', orderNumber: 40, customerName: 'Ana Pérez' }),
        server({ clientId: 'b', provisionalNumber: 'C1-000002', orderNumber: 41, methods: ['CARD', 'CASH'], byMethod: { CARD: 30_000, CASH: 15_000 }, document: { fullNumber: 'POS8', status: 'QUEUED', contingency: true } }),
      ],
      [local({ clientId: 'c', provisionalNumber: 'C1-000003', byMethod: bm({ NEQUI: 40_000 }), payments: [{ method: 'NEQUI', amount: 40_000 }] })],
    );
    expect(filterShiftSales(items, 'perez', null).map((i) => i.clientId)).toEqual(['a']);
    expect(filterShiftSales(items, '41', null).map((i) => i.clientId)).toEqual(['b']);
    expect(filterShiftSales(items, 'pos8', null).map((i) => i.clientId)).toEqual(['b']);
    expect(filterShiftSales(items, '000003', null).map((i) => i.clientId)).toEqual(['c']);
    expect(filterShiftSales(items, 'consumidor', null).map((i) => i.clientId).sort()).toEqual(['b', 'c']);
    expect(filterShiftSales(items, '', 'CARD').map((i) => i.clientId)).toEqual(['b']);
    expect(filterShiftSales(items, '', 'NEQUI').map((i) => i.clientId)).toEqual(['c']);
  });

  it('totales netos excluyen anuladas, incluyen pendientes y cuadran con expectedCash', () => {
    const items = mergeShiftSales(
      [
        server({ clientId: 'a', total: 45_000, byMethod: { CASH: 45_000 } }),
        server({ clientId: 'b', total: 148_000, byMethod: { CARD: 100_000, CASH: 48_000 } }),
        server({ clientId: 'v', total: 30_000, byMethod: { CASH: 30_000 }, status: 'VOIDED' }),
      ],
      [local({ clientId: 'p', byMethod: bm({ CASH: 40_000 }) })],
    );
    const t = shiftTotals(items);
    expect(t).toMatchObject({ count: 3, voided: 1, pending: 1, net: 45_000 + 148_000 + 40_000 });
    expect(t.netByMethod).toMatchObject({ CASH: 133_000, CARD: 100_000 });
    // Misma regla del servidor: ventas brutas en efectivo − devoluciones (anuladas) = neto en efectivo.
    const opening = 50_000;
    const grossCash = 45_000 + 48_000 + 30_000 + 40_000;
    expect(expectedCash({ openingFloat: opening, cashSales: grossCash, cashRefunds: 30_000, ins: 0, outs: 0, withdrawals: 0 })).toBe(opening + t.netByMethod.CASH);
  });

  it('estado DIAN: aceptado, contingencia, rechazado, pendiente', () => {
    const base = { documentKind: 'POS' as const, status: 'COMPLETED' as const, offline: false };
    expect(dianState({ ...base, document: { fullNumber: 'P1', status: 'ACCEPTED' } }).label).toBe('Aceptado');
    expect(dianState({ ...base, document: { fullNumber: 'P1', status: 'QUEUED', contingency: true } }).label).toBe('En contingencia');
    expect(dianState({ ...base, document: { fullNumber: 'P1', status: 'REJECTED' } }).label).toBe('Rechazado');
    expect(dianState({ ...base, document: { fullNumber: 'P1', status: 'SENT' } }).label).toBe('Pendiente');
    expect(dianState({ ...base, status: 'PENDING', document: null }).label).toBe('En contingencia');
    expect(dianState({ ...base, documentKind: 'NONE', document: null }).label).toBe('Sin documento');
  });
});

describe('anulación desde el panel', () => {
  const item: ShiftItem = mergeShiftSales([server({ clientId: '11111111-1111-4111-8111-111111111111' })], [])[0]!;

  it('exige motivo y aprobación del supervisor antes de anular', async () => {
    const pos = usePosStore();
    const voidSpy = vi.spyOn(pos, 'voidShiftSale').mockResolvedValue({ saleId: item.saleId!, status: 'VOIDED', voidedAt: null, reason: 'x', creditNote: null, refunds: [{ method: 'CASH', amount: 45_000 }], refundSessionId: null, warnings: [], replayed: false });
    const w = mount(VoidSaleForm, { props: { item }, attachTo: document.body });
    const start = () => w.get('[data-testid=void-start]');
    expect(start().attributes('disabled')).toBeDefined(); // sin motivo
    await w.get('[data-testid=void-reason]').setValue('ab');
    expect(start().attributes('disabled')).toBeDefined(); // motivo corto
    await w.get('[data-testid=void-reason]').setValue('Cliente devolvió la prenda');
    expect(start().attributes('disabled')).toBeUndefined();
    await start().trigger('click');
    // Se abre el diálogo del supervisor; no se anula hasta recibir el token.
    expect(document.body.textContent).toContain('Aprobación del supervisor');
    expect(voidSpy).not.toHaveBeenCalled();
    w.findComponent({ name: 'SupervisorDialog' }).vm.$emit('approved', 'token-supervisor');
    await flushPromises();
    expect(voidSpy).toHaveBeenCalledWith(item, 'Cliente devolvió la prenda', 'token-supervisor');
    expect(w.emitted('voided')).toHaveLength(1);
    w.unmount();
  });

  it('sin conexión queda deshabilitada con mensaje claro', async () => {
    network.simulatedOffline = true;
    const w = mount(VoidSaleForm, { props: { item }, attachTo: document.body });
    expect(w.get('[data-testid=void-blocked]').text()).toContain('Necesitas conexión para anular');
    expect(w.get('[data-testid=void-start]').attributes('disabled')).toBeDefined();
    expect(w.get('[data-testid=void-reason]').attributes('disabled')).toBeDefined();
    w.unmount();
  });

  it('una venta pendiente de sincronizar no se puede anular', () => {
    const pending = mergeShiftSales(null, [local({ clientId: 'p' })])[0]!;
    const w = mount(VoidSaleForm, { props: { item: pending } });
    expect(w.get('[data-testid=void-blocked]').text()).toContain('aún no se ha sincronizado');
    w.unmount();
  });

  it('DOCUMENT_PENDING muestra el mensaje y permite reintentar con el mismo token', async () => {
    const pos = usePosStore();
    const { ApiError } = await import('@/lib/errors');
    const spy = vi
      .spyOn(pos, 'voidShiftSale')
      .mockRejectedValueOnce(new ApiError({ statusCode: 409, code: 'DOCUMENT_PENDING', message: 'El documento POS9 aún no ha sido validado por la DIAN.' }))
      .mockResolvedValueOnce({ saleId: 's', status: 'VOIDED', voidedAt: null, reason: 'x', creditNote: null, refunds: [], refundSessionId: null, warnings: [], replayed: false });
    const w = mount(VoidSaleForm, { props: { item }, attachTo: document.body });
    await w.get('[data-testid=void-reason]').setValue('Error de digitación');
    await w.get('[data-testid=void-start]').trigger('click');
    w.findComponent({ name: 'SupervisorDialog' }).vm.$emit('approved', 'tok');
    await flushPromises();
    expect(w.get('[data-testid=void-error]').text()).toContain('todavía no ha validado');
    await w.get('[data-testid=void-error] button').trigger('click');
    await flushPromises();
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls[1]![2]).toBe('tok');
    expect(w.emitted('voided')).toHaveLength(1);
    w.unmount();
  });
});

describe('reimpresión', () => {
  it('la copia queda marcada "COPIA" (y la tirilla original no)', () => {
    const sale = receiptToRecord({
      saleId: 's',
      clientId: 'c',
      provisionalNumber: 'C1-000001',
      orderNumber: 32,
      createdAt: '2026-12-01T17:54:00.000Z',
      offline: false,
      status: 'COMPLETED',
      register: { name: 'Caja principal' },
      cashier: 'Camilo',
      customer: null,
      lines: [{ name: 'Camiseta', variantTitle: 'S / Blanco', saleUnitName: null, quantity: 1, unitPrice: 45_000, discount: 0, total: 45_000, taxCode: 'IVA_19' }],
      subtotal: 45_000,
      lineDiscounts: 0,
      globalDiscount: 0,
      total: 45_000,
      taxes: [{ label: 'IVA 19 %', base: 37_815, tax: 7_185 }],
      payments: [{ method: 'CASH', amount: 45_000, received: 50_000, reference: null }],
      change: 5_000,
      document: { type: 'POS', status: 'ACCEPTED', fullNumber: 'POS7', cufe: 'abc', qrData: null },
    });
    const props = { sale, merchantName: 'Moda Andina', location: null, footer: null, width: '80' as const };
    const copy = mount(PosReceipt, { props: { ...props, copy: true } });
    expect(copy.get('[data-testid=receipt-copy]').text()).toBe('*** COPIA ***');
    expect(copy.text()).toContain('POS7');
    expect(copy.text()).toContain('Cambio');
    expect(mount(PosReceipt, { props }).find('[data-testid=receipt-copy]').exists()).toBe(false);
  });
});
