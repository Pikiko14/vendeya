<script setup lang="ts">
import { ChevronRight, Clock, Lock, MapPin, Plus, Store, Warehouse } from 'lucide-vue-next';
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { notifyError } from '@/lib/notify';
import { summarizeSchedule } from '@/lib/schedule';
import type { Location } from '@/lib/types';
import { useAuthStore } from '@/stores/auth';
import { useUiStore } from '@/stores/ui';
import { locationsApi } from '../api';

const auth = useAuthStore();
const ui = useUiStore();
const router = useRouter();
const loading = ref(true);
const locations = ref<Location[]>([]);

const max = computed(() => auth.plan?.maxLocations ?? null);
const atLimit = computed(() => max.value !== null && locations.value.length >= max.value);

onMounted(async () => {
  try {
    locations.value = await locationsApi.list();
  } catch (e) {
    notifyError(e, 'No pudimos cargar las sedes');
  } finally {
    loading.value = false;
  }
});

function create() {
  if (atLimit.value) {
    ui.showUpgrade({ resource: 'locations', message: `Tu plan ${auth.plan?.name ?? ''} permite hasta ${max.value} sede(s). Mejora tu plan para agregar más.` });
    return;
  }
  void router.push({ name: 'settings-location-new' });
}
</script>

<template>
  <div>
    <PageHeader title="Sedes y bodegas" description="Dónde vendes y dónde guardas inventario. Cada sede tiene su horario, festivos y cierres temporales.">
      <template #actions>
        <span v-if="max !== null" class="text-sm tabular-nums text-fg-muted">{{ locations.length }} de {{ max }}</span>
        <Button @click="create">
          <Lock v-if="atLimit" class="h-4 w-4" aria-hidden="true" />
          <Plus v-else class="h-4 w-4" aria-hidden="true" />
          Nueva sede
        </Button>
      </template>
    </PageHeader>

    <div v-if="loading" class="grid gap-3">
      <Card v-for="i in 2" :key="i"><Skeleton :lines="3" /></Card>
    </div>
    <Card v-else-if="!locations.length">
      <EmptyState :icon="MapPin" title="Aún no tienes sedes" description="Crea tu primera sede para recibir pedidos y controlar inventario.">
        <Button @click="create"><Plus class="h-4 w-4" /> Crear sede</Button>
      </EmptyState>
    </Card>
    <ul v-else class="grid gap-3">
      <li v-for="l in locations" :key="l.id">
        <RouterLink
          :to="{ name: 'settings-location', params: { id: l.id } }"
          class="group flex items-start gap-4 rounded-xl border border-border bg-surface p-4 shadow-card transition-colors hover:border-primary/40"
        >
          <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Warehouse v-if="l.type === 'WAREHOUSE'" class="h-5 w-5" aria-hidden="true" />
            <Store v-else class="h-5 w-5" aria-hidden="true" />
          </span>
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <p class="font-medium text-fg">{{ l.name }}</p>
              <Badge>{{ l.type === 'WAREHOUSE' ? 'Bodega' : 'Tienda' }}</Badge>
              <Badge v-if="!l.active" variant="danger" dot>Inactiva</Badge>
              <Badge v-else-if="l.sellsToPublic" variant="success" dot>Vende al público</Badge>
              <Badge v-if="l.openOnHolidays" variant="outline">Abre festivos</Badge>
            </div>
            <p class="mt-1 flex items-center gap-1.5 text-sm text-fg-muted">
              <MapPin class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span class="truncate">{{ [l.address, l.neighborhood, l.city].filter(Boolean).join(', ') || 'Sin dirección' }}</span>
            </p>
            <p class="mt-0.5 flex items-center gap-1.5 text-sm text-fg-muted">
              <Clock class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span class="truncate">{{ summarizeSchedule(l.schedules) }}</span>
            </p>
          </div>
          <ChevronRight class="mt-2 h-4 w-4 text-fg-muted transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </RouterLink>
      </li>
    </ul>
  </div>
</template>
