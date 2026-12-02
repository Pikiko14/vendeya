<script setup lang="ts">
import { ChevronRight, Clock, Landmark, Lock, MapPin, Plus, Store, Warehouse } from 'lucide-vue-next';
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
import { fiscalApi, type FiscalLocationView } from '@/modules/fiscal/api';
import { locationsApi } from '../api';
import { SETTINGS_ADMINS } from '../sections';

const auth = useAuthStore();
const ui = useUiStore();
const router = useRouter();
const loading = ref(true);
const locations = ref<Location[]>([]);
/** Datos fiscales de cada sede (municipio, CIIU, tarifa de ICA). */
const fiscal = ref<Record<string, FiscalLocationView>>({});
const isAdmin = computed(() => auth.hasRole(...SETTINGS_ADMINS));

const max = computed(() => auth.plan?.maxLocations ?? null);
const atLimit = computed(() => max.value !== null && locations.value.length >= max.value);

onMounted(async () => {
  try {
    const [list, fl] = await Promise.all([locationsApi.list(), fiscalApi.locations().catch(() => [] as FiscalLocationView[])]);
    locations.value = list;
    fiscal.value = Object.fromEntries((Array.isArray(fl) ? fl : []).map((f) => [f.locationId, f]));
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
    <PageHeader title="Sedes y bodegas" description="Dónde vendes y dónde guardas inventario. Cada sede tiene su horario, festivos, cierres y sus datos fiscales (municipio, actividad e ICA).">
      <template v-if="isAdmin" #actions>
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
        <Button v-if="isAdmin" @click="create"><Plus class="h-4 w-4" /> Crear sede</Button>
      </EmptyState>
    </Card>
    <ul v-else class="grid gap-3">
      <li v-for="l in locations" :key="l.id">
        <RouterLink
          :to="isAdmin ? { name: 'settings-location', params: { id: l.id } } : { name: 'settings-location', params: { id: l.id }, query: { tab: 'fiscal' } }"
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
            <p v-if="fiscal[l.id]" class="mt-0.5 flex flex-wrap items-center gap-1.5 text-sm text-fg-muted" :data-testid="`location-fiscal-${l.id}`">
              <Landmark class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <template v-if="fiscal[l.id]!.configured">
                <span>{{ fiscal[l.id]!.fiscal.cityName ?? fiscal[l.id]!.fiscal.cityCode }}</span>
                <span v-if="fiscal[l.id]!.fiscal.ciiu">· CIIU {{ fiscal[l.id]!.fiscal.ciiu }}</span>
                <span v-if="fiscal[l.id]!.ica.effectiveRate">· ICA {{ fiscal[l.id]!.ica.effectiveRate!.perMil.toLocaleString('es-CO') }} por mil</span>
                <Badge v-if="!fiscal[l.id]!.fiscal.ciiu && l.type !== 'WAREHOUSE'" variant="warning">Falta la actividad CIIU</Badge>
              </template>
              <Badge v-else-if="l.type !== 'WAREHOUSE'" variant="warning">Faltan sus datos fiscales</Badge>
              <span v-else>Sin datos fiscales</span>
            </p>
          </div>
          <ChevronRight class="mt-2 h-4 w-4 text-fg-muted transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </RouterLink>
      </li>
    </ul>
  </div>
</template>
