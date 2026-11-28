<script setup lang="ts">
import { CheckCircle2, WifiOff } from 'lucide-vue-next';
import { computed, onMounted, ref } from 'vue';
import EmptyState from '@/components/EmptyState.vue';
import PageHeader from '@/components/PageHeader.vue';
import SkeletonList from '@/components/SkeletonList.vue';
import { setMeta, getMeta } from '@/db';
import { http } from '@/lib/api';
import { isOnline } from '@/lib/network';
import { timeAgo } from '@/lib/text';
import { useDataStore } from '@/stores/data';

interface Alert {
  variantId: string;
  locationId: string;
  onHand: number;
  reserved: number;
  minStock: number;
  available: number;
  soldLast30: number;
  suggestedReorder: number;
  status: 'OUT' | 'LOW';
  variant?: { sku: string; title: string; product: { name: string } };
}

const data = useDataStore();
const alerts = ref<Alert[]>([]);
const at = ref<number | null>(null);
const loading = ref(true);
const filter = ref<'all' | 'OUT' | 'LOW'>('all');
const list = computed(() => (filter.value === 'all' ? alerts.value : alerts.value.filter((a) => a.status === filter.value)));

onMounted(async () => {
  const cached = await getMeta<{ at: number; rows: Alert[] }>('alerts');
  if (cached) {
    alerts.value = cached.rows;
    at.value = cached.at;
  }
  if (isOnline.value) {
    try {
      alerts.value = await http.get<Alert[]>('/inventory/alerts');
      at.value = Date.now();
      await setMeta('alerts', { at: at.value, rows: JSON.parse(JSON.stringify(alerts.value)) });
    } catch {
      /* se muestra la copia local */
    }
  }
  loading.value = false;
});
</script>

<template>
  <div class="page">
    <PageHeader title="Stock bajo" :subtitle="at ? `Actualizado ${timeAgo(at)}` : undefined" back="/bodega" />
    <div class="mb-3 grid grid-cols-3 gap-1 rounded-xl bg-muted p-1">
      <button v-for="f in [{ v: 'all', l: 'Todos' }, { v: 'OUT', l: 'Agotados' }, { v: 'LOW', l: 'Bajos' }] as const" :key="f.v" class="min-h-10 rounded-lg text-sm font-semibold" :class="filter === f.v ? 'bg-surface shadow-card' : 'text-fg-muted'" @click="filter = f.v">{{ f.l }}</button>
    </div>
    <SkeletonList v-if="loading" />
    <EmptyState v-else-if="!alerts.length && !isOnline" :icon="WifiOff" title="Sin datos guardados" description="Conéctate para ver las alertas de stock." />
    <EmptyState v-else-if="!list.length" :icon="CheckCircle2" title="Todo en orden" description="No hay productos por debajo del mínimo." />
    <ul v-else class="space-y-2">
      <li v-for="a in list" :key="`${a.variantId}:${a.locationId}`" class="card p-3">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <p class="font-semibold leading-tight">{{ a.variant?.product.name ?? 'Producto' }}<span v-if="a.variant && a.variant.title !== 'Única'" class="font-normal text-fg-muted"> · {{ a.variant.title }}</span></p>
            <p class="text-xs text-fg-muted">{{ data.locationById.get(a.locationId)?.name ?? 'Sede' }} · SKU {{ a.variant?.sku }}</p>
          </div>
          <span class="chip shrink-0" :class="a.status === 'OUT' ? 'bg-danger/10 text-danger' : 'bg-warning/15 text-warning'">{{ a.status === 'OUT' ? 'Agotado' : 'Bajo' }}</span>
        </div>
        <dl class="mt-2 grid grid-cols-3 gap-2 text-center text-sm">
          <div class="rounded-lg bg-muted p-2"><dt class="text-xs text-fg-muted">Disponible</dt><dd class="font-bold">{{ a.available }}</dd></div>
          <div class="rounded-lg bg-muted p-2"><dt class="text-xs text-fg-muted">Mínimo</dt><dd class="font-bold">{{ a.minStock }}</dd></div>
          <div class="rounded-lg bg-primary/10 p-2"><dt class="text-xs text-fg-muted">Reponer</dt><dd class="font-bold text-primary">{{ a.suggestedReorder }}</dd></div>
        </dl>
      </li>
    </ul>
  </div>
</template>
