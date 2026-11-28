<script setup lang="ts">
import { formatDateTime } from '@vendeya/shared';
import { ChevronRight, ClipboardList, Loader2, Lock, Plus } from 'lucide-vue-next';
import { computed, onMounted, ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import EmptyState from '@/components/EmptyState.vue';
import PageHeader from '@/components/PageHeader.vue';
import SkeletonList from '@/components/SkeletonList.vue';
import { getDb } from '@/db';
import { http } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { isOnline } from '@/lib/network';
import type { StockCount } from '@/lib/types';
import { useAuthStore } from '@/stores/auth';
import { useDataStore } from '@/stores/data';
import { toast } from '@/stores/toast';

const auth = useAuthStore();
const data = useDataStore();
const router = useRouter();
const counts = ref<StockCount[]>([]);
const loading = ref(true);
const creating = ref(false);
const locationId = ref('');

const sorted = computed(() => [...counts.value].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));

onMounted(async () => {
  const db = await getDb();
  counts.value = await db.getAll('counts');
  locationId.value = data.locations.find((l) => l.type === 'WAREHOUSE')?.id ?? data.locations[0]?.id ?? '';
  if (isOnline.value && auth.can('stockCounts')) {
    try {
      const remote = await http.get<StockCount[]>('/inventory/counts');
      const local = new Map(counts.value.map((c) => [c.id, c]));
      // Conserva los ítems ya descargados (para trabajar sin conexión); actualiza el estado.
      counts.value = remote.map((r) => ({ ...r, items: local.get(r.id)?.items }));
      const tx = db.transaction('counts', 'readwrite');
      await tx.store.clear();
      for (const c of counts.value) await tx.store.put(JSON.parse(JSON.stringify(c)));
      await tx.done;
    } catch {
      /* se muestran los locales */
    }
  }
  loading.value = false;
});

async function create() {
  if (!locationId.value) return;
  creating.value = true;
  try {
    const c = await http.post<StockCount>('/inventory/counts', { locationId: locationId.value });
    await (await getDb()).put('counts', JSON.parse(JSON.stringify(c)));
    toast.success('Conteo iniciado', `${c.items?.length ?? 0} productos por contar`);
    await router.push(`/bodega/conteos/${c.id}`);
  } catch (e) {
    toast.error('No se pudo iniciar el conteo', errorMessage(e));
  } finally {
    creating.value = false;
  }
}
</script>

<template>
  <div class="page">
    <PageHeader title="Conteos físicos" subtitle="Cuenta sin conexión; se sincroniza solo" back="/bodega" />

    <div v-if="!auth.can('stockCounts')" class="card p-4 text-sm"><Lock class="mb-2 h-5 w-5 text-warning" />Los conteos físicos no están incluidos en el plan de tu comercio.</div>
    <template v-else>
      <section class="card mb-4 space-y-3 p-4">
        <label class="label" for="loc">Nuevo conteo en</label>
        <select id="loc" v-model="locationId" class="input">
          <option v-for="l in data.locations" :key="l.id" :value="l.id">{{ l.name }}</option>
        </select>
        <button class="btn-primary w-full" :disabled="!isOnline || creating || !locationId" @click="create">
          <Loader2 v-if="creating" class="h-5 w-5 animate-spin" /><Plus v-else class="h-5 w-5" /> Iniciar conteo
        </button>
        <p v-if="!isOnline" class="text-xs text-fg-muted">Iniciar un conteo requiere conexión. Puedes seguir contando los ya descargados.</p>
      </section>

      <SkeletonList v-if="loading" :rows="3" />
      <EmptyState v-else-if="!sorted.length" :icon="ClipboardList" title="Sin conteos" description="Inicia un conteo para registrar las cantidades físicas." />
      <ul v-else class="space-y-2">
        <li v-for="c in sorted" :key="c.id">
          <RouterLink :to="`/bodega/conteos/${c.id}`" class="card flex items-center gap-3 p-4">
            <div class="min-w-0 flex-1">
              <p class="font-semibold">{{ data.locationById.get(c.locationId)?.name ?? 'Sede' }}</p>
              <p class="text-sm text-fg-muted">{{ formatDateTime(c.createdAt) }} · {{ c._count?.items ?? c.items?.length ?? 0 }} productos</p>
            </div>
            <span class="chip" :class="c.status === 'OPEN' ? 'bg-success/10 text-success' : 'bg-muted text-fg-muted'">{{ c.status === 'OPEN' ? 'Abierto' : 'Cerrado' }}</span>
            <span v-if="!c.items" class="sr-only">No descargado</span>
            <ChevronRight class="h-5 w-5 text-fg-muted" />
          </RouterLink>
        </li>
      </ul>
    </template>
  </div>
</template>
