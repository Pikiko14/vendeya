<script setup lang="ts">
import { CheckCircle2, CloudOff, Loader2, Lock, ScanLine, Search } from 'lucide-vue-next';
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import BarcodeScanner from '@/components/BarcodeScanner.vue';
import EmptyState from '@/components/EmptyState.vue';
import PageHeader from '@/components/PageHeader.vue';
import SkeletonList from '@/components/SkeletonList.vue';
import Stepper from '@/components/Stepper.vue';
import { getDb } from '@/db';
import { http } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { isOnline } from '@/lib/network';
import { matches, normalize } from '@/lib/text';
import type { CountItem, StockCount } from '@/lib/types';
import { useDataStore } from '@/stores/data';
import { useSyncStore } from '@/stores/sync';
import { toast } from '@/stores/toast';

const route = useRoute();
const router = useRouter();
const data = useDataStore();
const sync = useSyncStore();
const id = computed(() => String(route.params.id));
const count = ref<StockCount | null>(null);
const loading = ref(true);
const closing = ref(false);
const q = ref('');
const scanning = ref(false);
const highlight = ref<string | null>(null);

const pendingForCount = computed(() => sync.entries.filter((e) => e.kind === 'countItems' && e.countId === id.value));
const items = computed(() => count.value?.items ?? []);
const filtered = computed(() => {
  const term = q.value.trim();
  if (!term) return items.value;
  return items.value.filter((i) => matches(normalize([i.variant?.product.name, i.variant?.title, i.variant?.sku, i.variant?.barcode].filter(Boolean).join(' ')), term));
});
const progress = computed(() => items.value.filter((i) => i.counted !== null).length);
const differences = computed(() => items.value.filter((i) => i.counted !== null && i.counted !== i.expected).length);

async function persist() {
  if (count.value) await (await getDb()).put('counts', JSON.parse(JSON.stringify(count.value)));
}

onMounted(async () => {
  const db = await getDb();
  count.value = (await db.get('counts', id.value)) ?? null;
  if (isOnline.value) {
    try {
      const remote = await http.get<StockCount>(`/inventory/counts/${id.value}`);
      // Lo que está en cola aún no llegó al servidor: se superpone a la versión remota.
      const queued = new Map<string, number>();
      for (const e of pendingForCount.value) if (e.kind === 'countItems') for (const i of e.payload.items) queued.set(i.variantId, i.counted);
      remote.items = (remote.items ?? []).map((i) => (queued.has(i.variantId) ? { ...i, counted: queued.get(i.variantId)!, difference: queued.get(i.variantId)! - i.expected } : i));
      count.value = remote;
      await persist();
    } catch {
      /* se usa la copia local */
    }
  }
  loading.value = false;
});

async function setCounted(item: CountItem, value: number) {
  if (!count.value || count.value.status !== 'OPEN') return;
  item.counted = value;
  item.difference = value - item.expected;
  count.value = { ...count.value };
  await persist();
  await sync.addCountItems(id.value, [{ variantId: item.variantId, counted: value }], `Conteo ${data.locationById.get(count.value.locationId)?.name ?? ''}`.trim());
}

function onScan(code: string) {
  const hit = items.value.find((i) => i.variant?.barcode === code || i.variant?.sku.toLowerCase() === code.toLowerCase());
  if (!hit) {
    toast.warning('Ese producto no está en este conteo', code);
    return;
  }
  scanning.value = false;
  q.value = '';
  highlight.value = hit.variantId;
  // Escanear suma 1 a lo contado (flujo "pistola"): si no se había contado, empieza en 1.
  void setCounted(hit, (hit.counted ?? 0) + 1);
  setTimeout(() => document.getElementById(`item-${hit.variantId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
}

/** Cerrar requiere conexión: primero se envía lo que está en cola para este conteo. */
async function close() {
  if (!count.value) return;
  closing.value = true;
  try {
    await sync.sync();
    if (pendingForCount.value.length) throw new Error('Aún hay cantidades sin sincronizar para este conteo. Revisa la cola.');
    const r = await http.post<StockCount & { adjustments: string[] }>(`/inventory/counts/${id.value}/close`);
    count.value = r;
    await persist();
    toast.success('Conteo cerrado', r.adjustments.length ? `${r.adjustments.length} ajustes generados por diferencias` : 'Sin diferencias');
    await router.replace('/bodega/conteos');
  } catch (e) {
    toast.error('No se pudo cerrar el conteo', e instanceof Error && !('status' in e) ? e.message : errorMessage(e));
  } finally {
    closing.value = false;
  }
}
</script>

<template>
  <div class="page">
    <PageHeader title="Conteo físico" :subtitle="count ? `${data.locationById.get(count.locationId)?.name ?? 'Sede'} · ${progress}/${items.length} contados` : undefined" back="/bodega/conteos" />
    <SkeletonList v-if="loading" />
    <EmptyState v-else-if="!count || !count.items" :icon="CloudOff" title="Conteo no disponible sin conexión" description="Ábrelo una vez con conexión para poder contarlo después sin señal." />
    <template v-else>
      <div v-if="count.status !== 'OPEN'" class="mb-3 flex items-center gap-2 rounded-xl bg-muted p-3 text-sm"><Lock class="h-4 w-4" /> Conteo cerrado. Solo lectura.</div>
      <div v-else class="mb-3 space-y-2">
        <div class="flex gap-2">
          <label class="relative flex-1">
            <span class="sr-only">Buscar producto</span>
            <Search class="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-fg-muted" aria-hidden="true" />
            <input v-model="q" class="input pl-11" type="search" placeholder="Buscar en el conteo" />
          </label>
          <button class="btn-secondary w-12 px-0" :aria-pressed="scanning" aria-label="Escanear para contar" @click="scanning = !scanning"><ScanLine class="h-5 w-5" /></button>
        </div>
        <BarcodeScanner v-if="scanning" auto-start @detected="onScan" />
        <p v-if="pendingForCount.length" class="flex items-center gap-1 text-xs text-fg-muted"><CloudOff class="h-3.5 w-3.5" /> Cambios guardados en el equipo; se envían al sincronizar.</p>
      </div>

      <ul class="space-y-2">
        <li v-for="i in filtered" :id="`item-${i.variantId}`" :key="i.id" class="card p-3" :class="highlight === i.variantId && 'ring-2 ring-primary'">
          <p class="font-semibold leading-tight">{{ i.variant?.product.name ?? 'Producto' }}<span v-if="i.variant && i.variant.title !== 'Única'" class="font-normal text-fg-muted"> · {{ i.variant.title }}</span></p>
          <p class="text-xs text-fg-muted">SKU {{ i.variant?.sku }} · Sistema: {{ i.expected }}</p>
          <div class="mt-2 flex items-center justify-between gap-2">
            <Stepper v-if="count.status === 'OPEN'" :model-value="i.counted ?? i.expected" :label="`Contado de ${i.variant?.product.name ?? 'producto'}`" @update:model-value="setCounted(i, $event)" />
            <span v-else class="text-lg font-bold">{{ i.counted ?? '—' }}</span>
            <div class="text-right text-sm">
              <p v-if="i.counted === null" class="text-fg-muted">Sin contar</p>
              <p v-else-if="i.counted === i.expected" class="flex items-center gap-1 font-semibold text-success"><CheckCircle2 class="h-4 w-4" /> Cuadra</p>
              <p v-else class="font-bold" :class="i.counted > i.expected ? 'text-primary' : 'text-danger'">{{ i.counted > i.expected ? '+' : '' }}{{ i.counted - i.expected }}</p>
              <button v-if="count.status === 'OPEN' && i.counted === null" class="text-xs font-semibold text-primary" @click="setCounted(i, i.expected)">Confirmar {{ i.expected }}</button>
            </div>
          </div>
        </li>
      </ul>

      <div v-if="count.status === 'OPEN'" class="mt-4 space-y-2">
        <p class="text-center text-sm text-fg-muted">{{ differences }} diferencias · {{ items.length - progress }} sin contar</p>
        <button class="btn-primary w-full" :disabled="!isOnline || closing" @click="close">
          <Loader2 v-if="closing" class="h-5 w-5 animate-spin" /><Lock v-else class="h-5 w-5" /> Cerrar conteo
        </button>
        <p v-if="!isOnline" class="text-center text-xs text-fg-muted">Cerrar el conteo requiere conexión.</p>
      </div>
    </template>
  </div>
</template>
