import { formatCOP } from '@vendeya/shared';
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { getMeta, setMeta } from '@/db';
import { resolvePrice } from '@/lib/pricing';
import type { Customer, OrderLine, PresaleOrderPayload, PresaleOrderSummary } from '@/lib/types';
import { onDataCleared } from './auth';
import { useDataStore } from './data';

interface DraftState {
  customerId: string | null;
  lines: OrderLine[];
  notes: string;
  deliveryType: 'PICKUP' | 'DELIVERY';
  locationId: string | null;
  /** Si se está editando una operación de la cola (conserva su Idempotency-Key). */
  editingId: string | null;
}

const KEY = 'draft';
const empty = (): DraftState => ({ customerId: null, lines: [], notes: '', deliveryType: 'PICKUP', locationId: null, editingId: null });
const lineKey = (l: Pick<OrderLine, 'variantId' | 'saleUnitId'>) => `${l.variantId}:${l.saleUnitId ?? ''}`;

/** Pedido de preventa en construcción (se guarda en IndexedDB para no perderlo si se cierra la app). */
export const useDraftStore = defineStore('draft', () => {
  const state = ref<DraftState>(empty());
  onDataCleared.add(() => (state.value = empty()));

  const data = useDataStore();
  const customer = computed<Customer | null>(() => data.customers.find((c) => c.id === state.value.customerId) ?? null);
  const priceList = computed(() => (customer.value?.priceListId ? (data.priceListById.get(customer.value.priceListId) ?? null) : null));

  const detailed = computed(() =>
    state.value.lines.map((l) => {
      const hit = data.variantIndex.get(l.variantId);
      const su = l.saleUnitId ? (hit?.product.saleUnits.find((s) => s.id === l.saleUnitId) ?? null) : null;
      const unitPrice = hit ? resolvePrice(hit.variant, su, priceList.value) : 0;
      const label = hit ? `${hit.product.name}${hit.variant.title && hit.variant.title !== 'Única' ? ` · ${hit.variant.title}` : ''}` : 'Producto no disponible';
      return { ...l, key: lineKey(l), label, unitName: su?.name ?? 'Unidad', unitPrice, total: unitPrice * l.quantity, missing: !hit || (!!l.saleUnitId && !su) };
    }),
  );
  const total = computed(() => detailed.value.reduce((s, l) => s + l.total, 0));
  const units = computed(() => state.value.lines.reduce((s, l) => s + l.quantity, 0));

  async function load() {
    state.value = { ...empty(), ...((await getMeta<DraftState>(KEY)) ?? {}) };
  }
  function persist() {
    void setMeta(KEY, JSON.parse(JSON.stringify(state.value)));
  }

  /** Empieza un pedido para un cliente (si ya había uno para otro cliente, se descarta). */
  function start(customerId: string, opts: Partial<DraftState> = {}) {
    if (state.value.customerId !== customerId || opts.editingId !== undefined || opts.lines) {
      state.value = { ...empty(), customerId, ...opts };
    }
    if (!state.value.locationId) {
      const wh = data.locations.find((l) => l.type === 'WAREHOUSE') ?? data.locations[0];
      state.value.locationId = wh?.id ?? null;
    }
    persist();
  }

  function qty(variantId: string, saleUnitId?: string) {
    return state.value.lines.find((l) => lineKey(l) === lineKey({ variantId, saleUnitId }))?.quantity ?? 0;
  }

  function setQty(variantId: string, saleUnitId: string | undefined, quantity: number) {
    const k = lineKey({ variantId, saleUnitId });
    const rest = state.value.lines.filter((l) => lineKey(l) !== k);
    state.value.lines = quantity > 0 ? [...rest, { variantId, ...(saleUnitId ? { saleUnitId } : {}), quantity }] : rest;
    persist();
  }

  function setNotes(v: string) {
    state.value.notes = v.slice(0, 300);
    persist();
  }
  function setDelivery(type: 'PICKUP' | 'DELIVERY', locationId: string | null) {
    state.value.deliveryType = type;
    state.value.locationId = locationId;
    persist();
  }

  function clear() {
    state.value = empty();
    persist();
  }

  /** Construye el cuerpo exacto de POST /orders y el resumen para mostrar en la cola. */
  function build(): { payload: PresaleOrderPayload; summary: PresaleOrderSummary } {
    const c = customer.value;
    if (!c) throw new Error('Selecciona un cliente');
    const lines = detailed.value.filter((l) => !l.missing);
    if (!lines.length) throw new Error('Agrega al menos un producto');
    const s = state.value;
    const payload: PresaleOrderPayload = {
      items: lines.map((l) => ({ variantId: l.variantId, ...(l.saleUnitId ? { saleUnitId: l.saleUnitId } : {}), quantity: l.quantity })),
      customerId: c.id,
      delivery:
        s.deliveryType === 'PICKUP'
          ? { type: 'PICKUP', ...(s.locationId ? { locationId: s.locationId } : {}) }
          : { type: 'DELIVERY', ...(c.neighborhood ? { neighborhood: c.neighborhood } : {}) },
      channel: 'PRESALE',
      ...(s.notes.trim() ? { notes: s.notes.trim() } : {}),
      ...(c.priceListId ? { priceListId: c.priceListId } : {}),
    };
    const summary: PresaleOrderSummary = {
      customerName: c.name,
      lines: lines.map((l) => ({ label: l.label, unitName: l.unitName, quantity: l.quantity, unitPrice: l.unitPrice, total: l.total })),
      estimatedTotal: lines.reduce((sum, l) => sum + l.total, 0),
    };
    return { payload, summary };
  }

  const totalLabel = computed(() => formatCOP(total.value));

  return { state, customer, priceList, detailed, total, totalLabel, units, load, start, qty, setQty, setNotes, setDelivery, clear, build };
});
