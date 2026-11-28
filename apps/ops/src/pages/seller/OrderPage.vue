<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { ArrowLeft, CheckCircle2, Info, Loader2, PackageX, Save, Search, ShoppingCart, Trash2, TriangleAlert } from 'lucide-vue-next';
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import EmptyState from '@/components/EmptyState.vue';
import Stepper from '@/components/Stepper.vue';
import { getEntry } from '@/sync/queue';
import { http } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { isOnline } from '@/lib/network';
import { fromPriceList, resolvePrice } from '@/lib/pricing';
import { matches } from '@/lib/text';
import type { Product, SaleUnit } from '@/lib/types';
import { useDataStore } from '@/stores/data';
import { useDraftStore } from '@/stores/draft';
import { useSyncStore } from '@/stores/sync';
import { toast } from '@/stores/toast';

const route = useRoute();
const router = useRouter();
const data = useDataStore();
const draft = useDraftStore();
const sync = useSyncStore();

const customerId = computed(() => String(route.params.customerId));
const view = ref<'catalog' | 'review'>('catalog');
const q = ref('');
const saving = ref(false);
const checking = ref(false);
const check = ref<{ ok: boolean; issues: string[]; total?: number } | null>(null);
/** Unidad elegida por variante (Unidad / Paca x25…). */
const unitChoice = ref<Record<string, string>>({});

onMounted(async () => {
  const editId = typeof route.query.edit === 'string' ? route.query.edit : null;
  if (editId) {
    const e = await getEntry(editId);
    if (e?.kind === 'order') {
      draft.start(e.payload.customerId, {
        lines: e.payload.items.map((i) => ({ ...i })),
        notes: e.payload.notes ?? '',
        deliveryType: e.payload.delivery.type,
        locationId: e.payload.delivery.locationId ?? null,
        editingId: e.id,
      });
      view.value = 'review';
      return;
    }
  }
  draft.start(customerId.value);
});

const results = computed<Product[]>(() => {
  const term = q.value.trim();
  const list = term ? data.products.filter((p) => matches(p.search, term)) : data.products;
  return list.slice(0, term ? 60 : 40);
});

function units(p: Product): Array<SaleUnit | null> {
  return [null, ...p.saleUnits.filter((s) => s.factor > 1 || s.price !== null)];
}
function selectedUnit(p: Product, variantId: string): SaleUnit | null {
  const id = unitChoice.value[variantId];
  return id ? (p.saleUnits.find((s) => s.id === id) ?? null) : null;
}
function price(p: Product, variantId: string, su: SaleUnit | null) {
  const v = p.variants.find((x) => x.id === variantId)!;
  return resolvePrice(v, su, draft.priceList);
}

function setQty(variantId: string, su: SaleUnit | null, n: number) {
  draft.setQty(variantId, su?.id, n);
  check.value = null;
}

/** Verificación opcional en línea: disponibilidad (el precio definitivo lo fija el servidor al crear). */
async function verify() {
  checking.value = true;
  try {
    const { payload } = draft.build();
    const r = await http.post<{ issues: string[]; total: number }>('/orders/quote', { items: payload.items, delivery: payload.delivery });
    check.value = { ok: !r.issues.length, issues: r.issues, total: r.total };
  } catch (e) {
    check.value = { ok: false, issues: [errorMessage(e)] };
  } finally {
    checking.value = false;
  }
}

async function save() {
  saving.value = true;
  try {
    const { payload, summary } = draft.build();
    await sync.addOrder(payload, summary, draft.state.editingId ?? undefined);
    draft.clear();
    toast.success(isOnline.value ? 'Pedido guardado, enviando…' : 'Pedido guardado en la cola', isOnline.value ? undefined : 'Se enviará automáticamente cuando vuelva la conexión.');
    await router.replace('/cola');
  } catch (e) {
    toast.error('No se pudo guardar', e instanceof Error ? e.message : undefined);
  } finally {
    saving.value = false;
  }
}

function back() {
  if (view.value === 'review') view.value = 'catalog';
  else void router.push(`/clientes/${customerId.value}`);
}
</script>

<template>
  <div class="mx-auto min-h-dvh max-w-xl pb-40">
    <div class="sticky top-14 z-20 border-b border-border bg-bg/95 px-4 pb-3 pt-3 backdrop-blur">
      <div class="flex items-center gap-2">
        <button class="-ml-2 flex h-11 w-11 items-center justify-center rounded-xl hover:bg-muted" aria-label="Volver" @click="back"><ArrowLeft class="h-5 w-5" /></button>
        <div class="min-w-0 flex-1">
          <p class="truncate font-bold">{{ view === 'review' ? 'Revisar pedido' : 'Tomar pedido' }}<span v-if="draft.state.editingId" class="chip ml-2 bg-warning/15 text-warning">Editando</span></p>
          <p class="truncate text-sm text-fg-muted">{{ draft.customer?.name }} · {{ draft.priceList?.name ?? 'Precio base' }}</p>
        </div>
      </div>
      <label v-if="view === 'catalog'" class="relative mt-2 block">
        <span class="sr-only">Buscar producto</span>
        <Search class="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-fg-muted" aria-hidden="true" />
        <input v-model="q" class="input pl-11" type="search" placeholder="Nombre, marca, SKU o código" autocomplete="off" enterkeyhint="search" />
      </label>
    </div>

    <p class="mx-4 mt-3 flex items-start gap-2 rounded-xl bg-primary/5 p-3 text-xs text-fg-muted">
      <Info class="mt-0.5 h-4 w-4 shrink-0 text-primary" /> Precio referencial — se confirma al sincronizar.
    </p>

    <!-- Catálogo -->
    <div v-if="view === 'catalog'" class="space-y-2 px-4 pt-3">
      <EmptyState v-if="!data.products.length" :icon="PackageX" title="Catálogo vacío" description="Sincroniza con conexión para descargar el catálogo." />
      <EmptyState v-else-if="!results.length" :icon="Search" title="Sin resultados" description="Prueba con otra palabra o el código de barras." />
      <article v-for="p in results" :key="p.id" class="card p-3">
        <p class="font-semibold leading-tight">{{ p.name }}</p>
        <p class="mb-2 text-xs text-fg-muted">{{ [p.brand, p.category?.name].filter(Boolean).join(' · ') }}</p>
        <div v-for="v in p.variants" :key="v.id" class="border-t border-border pt-2 first:border-0 first:pt-0">
          <p v-if="p.variants.length > 1" class="text-sm font-medium">{{ v.title }}</p>
          <div v-if="units(p).length > 1" class="my-1.5 flex flex-wrap gap-1.5">
            <button
              v-for="u in units(p)"
              :key="u?.id ?? 'base'"
              class="min-h-9 rounded-lg border px-3 text-sm font-medium"
              :class="(selectedUnit(p, v.id)?.id ?? null) === (u?.id ?? null) ? 'border-primary bg-primary/10 text-primary' : 'border-border'"
              @click="unitChoice[v.id] = u?.id ?? ''"
            >
              {{ u?.name ?? 'Unidad' }}<span v-if="draft.qty(v.id, u?.id)" class="ml-1 font-bold">· {{ draft.qty(v.id, u?.id) }}</span>
            </button>
          </div>
          <div class="flex items-center justify-between gap-2">
            <div>
              <p class="text-lg font-bold tabular-nums">{{ formatCOP(price(p, v.id, selectedUnit(p, v.id))) }}</p>
              <p class="text-xs text-fg-muted">
                {{ selectedUnit(p, v.id)?.name ?? 'Unidad' }}
                <span v-if="fromPriceList(v.id, draft.priceList)" class="text-primary">· {{ draft.priceList?.name }}</span>
                <span v-if="typeof v.available === 'number'" :class="v.available <= 0 ? 'text-danger' : ''"> · disp. {{ v.available }}</span>
              </p>
            </div>
            <Stepper :model-value="draft.qty(v.id, selectedUnit(p, v.id)?.id)" :label="`Cantidad de ${p.name}`" @update:model-value="setQty(v.id, selectedUnit(p, v.id), $event)" />
          </div>
        </div>
      </article>
    </div>

    <!-- Revisión -->
    <div v-else class="space-y-3 px-4 pt-3">
      <EmptyState v-if="!draft.detailed.length" :icon="ShoppingCart" title="El pedido está vacío">
        <button class="btn-secondary" @click="view = 'catalog'">Agregar productos</button>
      </EmptyState>
      <ul v-else class="space-y-2">
        <li v-for="l in draft.detailed" :key="l.key" class="card p-3" :class="l.missing && 'border-danger'">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="font-semibold leading-tight">{{ l.label }}</p>
              <p class="text-sm text-fg-muted">{{ l.unitName }} · {{ formatCOP(l.unitPrice) }}</p>
              <p v-if="l.missing" class="text-sm text-danger">No está en el catálogo actual; se omitirá.</p>
            </div>
            <button class="-m-1 rounded-lg p-2 text-fg-muted hover:text-danger" :aria-label="`Quitar ${l.label}`" @click="draft.setQty(l.variantId, l.saleUnitId, 0)"><Trash2 class="h-5 w-5" /></button>
          </div>
          <div class="mt-2 flex items-center justify-between">
            <Stepper :model-value="l.quantity" :min="1" :label="`Cantidad de ${l.label}`" @update:model-value="draft.setQty(l.variantId, l.saleUnitId, $event)" />
            <p class="text-lg font-bold tabular-nums">{{ formatCOP(l.total) }}</p>
          </div>
        </li>
      </ul>

      <section class="card space-y-3 p-3">
        <div>
          <p class="label">Entrega</p>
          <div class="grid grid-cols-2 gap-2">
            <button class="btn border text-sm" :class="draft.state.deliveryType === 'PICKUP' ? 'border-primary bg-primary/10 text-primary' : 'border-border'" @click="draft.setDelivery('PICKUP', draft.state.locationId)">Despacho de bodega</button>
            <button class="btn border text-sm" :class="draft.state.deliveryType === 'DELIVERY' ? 'border-primary bg-primary/10 text-primary' : 'border-border'" @click="draft.setDelivery('DELIVERY', null)">Domicilio por zona</button>
          </div>
          <select
            v-if="draft.state.deliveryType === 'PICKUP' && data.locations.length"
            class="input mt-2"
            aria-label="Sede que despacha"
            :value="draft.state.locationId ?? ''"
            @change="draft.setDelivery('PICKUP', ($event.target as HTMLSelectElement).value || null)"
          >
            <option v-for="l in data.locations" :key="l.id" :value="l.id">{{ l.name }}</option>
          </select>
          <p v-else-if="draft.state.deliveryType === 'DELIVERY'" class="mt-2 text-xs text-fg-muted">Se usa el barrio del cliente ({{ draft.customer?.neighborhood ?? 'sin barrio' }}) para la zona de entrega.</p>
        </div>
        <div>
          <label class="label" for="notes">Notas</label>
          <textarea id="notes" class="input min-h-20 py-3" maxlength="300" placeholder="Ej.: entregar en la mañana" :value="draft.state.notes" @input="draft.setNotes(($event.target as HTMLTextAreaElement).value)" />
        </div>
      </section>

      <div v-if="check" class="rounded-xl p-3 text-sm" :class="check.ok ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger'" role="status">
        <p class="flex items-center gap-2 font-semibold">
          <CheckCircle2 v-if="check.ok" class="h-4 w-4" /><TriangleAlert v-else class="h-4 w-4" />{{ check.ok ? 'Hay disponibilidad' : 'Revisa el pedido' }}
        </p>
        <ul v-if="check.issues.length" class="ml-6 mt-1 list-disc">
          <li v-for="i in check.issues" :key="i">{{ i }}</li>
        </ul>
      </div>
      <button v-if="isOnline && draft.detailed.length" class="btn-ghost w-full text-sm" :disabled="checking" @click="verify">
        <Loader2 v-if="checking" class="h-4 w-4 animate-spin" /> Verificar disponibilidad ahora
      </button>
    </div>

    <!-- Barra inferior -->
    <div class="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 px-4 pt-3 backdrop-blur">
      <div class="mx-auto flex max-w-xl items-center gap-3">
        <div class="min-w-0 flex-1">
          <p class="text-xs text-fg-muted">{{ draft.units }} {{ draft.units === 1 ? 'unidad' : 'unidades' }} · referencial</p>
          <p class="text-xl font-bold tabular-nums">{{ draft.totalLabel }}</p>
        </div>
        <button v-if="view === 'catalog'" class="btn-primary min-h-14 px-6" :disabled="!draft.detailed.length" @click="view = 'review'"><ShoppingCart class="h-5 w-5" /> Revisar</button>
        <button v-else class="btn-primary min-h-14 px-6" :disabled="saving || !draft.detailed.some((l) => !l.missing)" @click="save">
          <Loader2 v-if="saving" class="h-5 w-5 animate-spin" /><Save v-else class="h-5 w-5" /> {{ draft.state.editingId ? 'Guardar y reintentar' : 'Guardar pedido' }}
        </button>
      </div>
    </div>
  </div>
</template>
