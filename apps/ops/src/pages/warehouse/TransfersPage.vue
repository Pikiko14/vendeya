<script setup lang="ts">
import { formatDateTime } from '@vendeya/shared';
import { ArrowRight, CheckCircle2, Loader2, Lock, PackageCheck, WifiOff } from 'lucide-vue-next';
import { onMounted, ref } from 'vue';
import EmptyState from '@/components/EmptyState.vue';
import PageHeader from '@/components/PageHeader.vue';
import SkeletonList from '@/components/SkeletonList.vue';
import { http } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { isOnline } from '@/lib/network';
import { useAuthStore } from '@/stores/auth';
import { useDataStore } from '@/stores/data';
import { toast } from '@/stores/toast';

interface Transfer {
  id: string;
  fromLocationId: string;
  toLocationId: string;
  status: string;
  notes: string | null;
  createdAt: string;
  items: Array<{ id: string; variantId: string; quantity: number }>;
}

const auth = useAuthStore();
const data = useDataStore();
const transfers = ref<Transfer[]>([]);
const loading = ref(false);
const receiving = ref<string | null>(null);
const confirmId = ref<string | null>(null);

async function load() {
  if (!isOnline.value || !auth.can('transfers')) return;
  loading.value = true;
  try {
    transfers.value = await http.get<Transfer[]>('/inventory/transfers', { params: { status: 'IN_TRANSIT' } });
  } catch (e) {
    toast.error('No se pudieron cargar los traslados', errorMessage(e));
  } finally {
    loading.value = false;
  }
}
onMounted(load);

function itemLabel(variantId: string) {
  const hit = data.variantIndex.get(variantId);
  if (!hit) return 'Producto';
  return `${hit.product.name}${hit.variant.title !== 'Única' ? ` · ${hit.variant.title}` : ''}`;
}
const loc = (id: string) => data.locationById.get(id)?.name ?? 'Sede';

async function receive(t: Transfer) {
  if (confirmId.value !== t.id) {
    confirmId.value = t.id;
    return;
  }
  receiving.value = t.id;
  try {
    await http.post(`/inventory/transfers/${t.id}/receive`);
    toast.success('Traslado recibido', `Entró a ${loc(t.toLocationId)}`);
    transfers.value = transfers.value.filter((x) => x.id !== t.id);
  } catch (e) {
    toast.error('No se pudo recibir', errorMessage(e));
  } finally {
    receiving.value = null;
    confirmId.value = null;
  }
}
</script>

<template>
  <div class="page">
    <PageHeader title="Traslados en tránsito" subtitle="Confirma lo que llegó a tu sede" back="/bodega" />
    <div v-if="!auth.can('transfers')" class="card p-4 text-sm"><Lock class="mb-2 h-5 w-5 text-warning" />Los traslados no están incluidos en el plan de tu comercio.</div>
    <EmptyState v-else-if="!isOnline" :icon="WifiOff" title="Requiere conexión" description="Recibir traslados actualiza el stock en el servidor; conéctate para verlos." />
    <SkeletonList v-else-if="loading" :rows="3" />
    <EmptyState v-else-if="!transfers.length" :icon="CheckCircle2" title="Nada en tránsito" description="No hay traslados pendientes por recibir." />
    <ul v-else class="space-y-3">
      <li v-for="t in transfers" :key="t.id" class="card p-4">
        <p class="flex items-center gap-2 font-semibold">{{ loc(t.fromLocationId) }} <ArrowRight class="h-4 w-4 text-fg-muted" /> {{ loc(t.toLocationId) }}</p>
        <p class="text-sm text-fg-muted">{{ formatDateTime(t.createdAt) }} · {{ t.items.length }} productos</p>
        <p v-if="t.notes" class="mt-1 text-sm">{{ t.notes }}</p>
        <ul class="mt-2 divide-y divide-border text-sm">
          <li v-for="i in t.items" :key="i.id" class="flex justify-between py-1.5">
            <span class="min-w-0 truncate">{{ itemLabel(i.variantId) }}</span><span class="font-bold tabular-nums">{{ i.quantity }}</span>
          </li>
        </ul>
        <button class="mt-3 w-full" :class="confirmId === t.id ? 'btn-primary' : 'btn-secondary'" :disabled="receiving === t.id" @click="receive(t)">
          <Loader2 v-if="receiving === t.id" class="h-5 w-5 animate-spin" /><PackageCheck v-else class="h-5 w-5" />
          {{ confirmId === t.id ? 'Confirmar: todo llegó completo' : 'Recibir traslado' }}
        </button>
      </li>
    </ul>
  </div>
</template>
