<script setup lang="ts">
import { ICA_PERIODICITIES } from '@vendeya/shared';
import { Building2, Pencil, Plus, RefreshCw, Star } from 'lucide-vue-next';
import { computed, ref, shallowRef } from 'vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import HelpTip from '@/modules/accounting/components/HelpTip.vue';
import { toast } from '@/stores/toast';
import { friendlyError } from '../api';
import { ICA_REGIME_LABELS, taxesBApi, type Establishment, type EstablishmentForm, type EstablishmentsView } from '../api-b';
import { useTaxesStore } from '../store';
import EstablishmentDialog from './EstablishmentDialog.vue';
import UnverifiedBadge from './UnverifiedBadge.vue';

/**
 * Establecimientos de comercio (sede → ciudad, actividad CIIU, avisos, principal, régimen de ICA confirmado). Base
 * del ICA por municipio. Las ciudades sin investigar o sin verificar se marcan «por validar con tu contador».
 */
const store = useTaxesStore();
const view = shallowRef<EstablishmentsView | null>(null);
const loading = ref(true);
const error = ref<string | null>(null);
const syncing = ref(false);
const dialogOpen = ref(false);
const editing = shallowRef<Establishment | null>(null);
const preset = shallowRef<Partial<EstablishmentForm> | null>(null);

async function load() {
  loading.value = true;
  error.value = null;
  try {
    const r = await taxesBApi.establishments();
    view.value = { year: r?.year ?? new Date().getFullYear(), attribution: r?.attribution ?? '', municipalities: r?.municipalities ?? [], unassignedLocations: r?.unassignedLocations ?? [], establishments: r?.establishments ?? [] };
  } catch (e) {
    error.value = friendlyError(e, 'No pudimos cargar tus establecimientos');
  } finally {
    loading.value = false;
  }
}
void load();

const list = computed(() => view.value?.establishments ?? []);

function openNew(p: Partial<EstablishmentForm> | null = null) {
  editing.value = null;
  preset.value = p;
  dialogOpen.value = true;
}
function openEdit(e: Establishment) {
  editing.value = e;
  preset.value = null;
  dialogOpen.value = true;
}

async function sync() {
  syncing.value = true;
  try {
    const r = await taxesBApi.syncEstablishments();
    toast.success(r.created ? `Creamos ${r.created} establecimiento${r.created === 1 ? '' : 's'}` : 'No había sedes nuevas con ciudad reconocida', r.skipped.length ? `${r.skipped.length} sede(s) sin ciudad reconocida: créalas a mano.` : undefined);
    await load();
    void store.ensureProfileB(true);
  } catch (e) {
    toast.error('No se pudieron crear', friendlyError(e));
  } finally {
    syncing.value = false;
  }
}

async function onSaved() {
  toast.success('Establecimiento guardado');
  await load();
}
</script>

<template>
  <Card data-testid="establishments">
    <template #header>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="flex items-center gap-1 text-base font-semibold">
          <Building2 class="h-4 w-4 text-primary" aria-hidden="true" /> {{ store.term('Tus establecimientos y ciudades', 'Establecimientos de comercio (ICA)') }}
          <HelpTip title="Establecimientos" text="El ICA se paga en cada ciudad donde vendes. Cada sede pertenece a un establecimiento y cada establecimiento a una ciudad, con la tarifa de su actividad (CIIU)." />
        </h2>
        <div v-if="store.canManage && view" class="flex flex-wrap gap-2">
          <Button v-if="view.unassignedLocations.length" variant="outline" size="sm" :loading="syncing" data-testid="est-sync" @click="sync"><RefreshCw class="h-3.5 w-3.5" aria-hidden="true" /> Crear desde mis sedes</Button>
          <Button size="sm" data-testid="est-new" @click="openNew()"><Plus class="h-3.5 w-3.5" aria-hidden="true" /> Nuevo</Button>
        </div>
      </div>
    </template>

    <div v-if="loading" class="space-y-2"><Skeleton class="h-16" /><Skeleton class="h-16" /></div>
    <p v-else-if="error" class="text-sm text-danger" role="alert">{{ error }} <Button variant="link" size="sm" @click="load">Reintentar</Button></p>
    <div v-else-if="view" class="space-y-4 text-sm">
      <p class="text-fg-muted" data-testid="est-attribution">Los ingresos de cada sede van a la ciudad de su establecimiento. Lo que no tiene sede (facturas directas, movimientos manuales) va al establecimiento principal.</p>

      <p v-if="!list.length" class="rounded-lg border border-warning/30 bg-warning/5 p-3" data-testid="est-empty">Aún no tienes establecimientos. Créalos para calcular el ICA de cada ciudad.</p>
      <ul v-else class="divide-y divide-border rounded-lg border border-border">
        <li v-for="e in list" :key="e.id" class="space-y-1 p-3" :class="!e.active && 'opacity-60'" :data-testid="`est-${e.id}`">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="flex flex-wrap items-center gap-1.5 font-medium">
                {{ e.name }}
                <Badge v-if="e.isMain" variant="primary"><Star class="h-3 w-3" aria-hidden="true" /> Principal</Badge>
                <Badge v-if="!e.active" variant="outline">Inactivo</Badge>
              </p>
              <p class="text-xs text-fg-muted">
                {{ e.location ? `Sede ${e.location.name}` : 'Sin sede' }} · {{ e.cityName }}
                <template v-if="e.hasAvisos"> · con avisos a la calle</template>
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-1">
              <Badge v-if="!e.cityLoaded" variant="warning" data-testid="city-not-loaded">Sin investigar: datos por cargar</Badge>
              <UnverifiedBadge v-else-if="!e.cityVerified" text="Ciudad por validar con tu contador" />
              <Button v-if="store.canManage" variant="ghost" size="icon-sm" :aria-label="`Editar ${e.name}`" data-testid="est-edit" @click="openEdit(e)"><Pencil class="h-4 w-4" aria-hidden="true" /></Button>
            </div>
          </div>
          <p>
            <span class="text-fg-muted">Actividad:</span>
            <template v-if="e.ciiu"> {{ e.ciiu }}<template v-if="e.activityLabel"> — {{ e.activityLabel }}</template></template>
            <template v-else> sin definir</template>
            <template v-if="e.rate">
              · <strong class="tabular-nums">{{ e.rate.perMil.toLocaleString('es-CO') }} por mil</strong>
              <Badge v-if="e.rate.residual" variant="outline" class="ml-1">Demás actividades</Badge>
              <UnverifiedBadge v-if="!e.rate.verified" class="ml-1" :source="e.rate.source" />
            </template>
          </p>
          <p v-if="e.rateMessage" class="text-xs text-warning">{{ e.rateMessage }}</p>
          <p class="text-xs">
            <span class="text-fg-muted">ICA:</span> {{ store.term(ICA_REGIME_LABELS[e.effective.regime].friendly, ICA_REGIME_LABELS[e.effective.regime].technical) }},
            {{ ICA_PERIODICITIES[e.effective.periodicity].friendly.toLowerCase() }}
            <Badge v-if="e.confirmed" variant="success" class="ml-1">Confirmado por tu contador</Badge>
            <Badge v-else variant="warning" class="ml-1">Sugerido · por confirmar</Badge>
          </p>
          <p v-if="!e.confirmed && e.suggestion?.reason" class="text-xs text-fg-muted">{{ e.suggestion.reason }}</p>
        </li>
      </ul>

      <section v-if="view.unassignedLocations.length" class="rounded-lg bg-muted/40 p-3" data-testid="est-unassigned">
        <p class="font-medium">Sedes sin establecimiento</p>
        <p class="text-xs text-fg-muted">Sus ventas se asignan al establecimiento principal hasta que las registres.</p>
        <ul class="mt-2 space-y-1">
          <li v-for="l in view.unassignedLocations" :key="l.id" class="flex flex-wrap items-center gap-2">
            <span class="min-w-0 flex-1">{{ l.name }}<span v-if="l.city" class="text-fg-muted"> · {{ l.city }}</span></span>
            <Button v-if="store.canManage" variant="link" size="sm" @click="openNew({ locationId: l.id, name: l.name, cityCode: l.suggestedCityCode ?? '' })">Crear establecimiento</Button>
          </li>
        </ul>
      </section>
    </div>

    <EstablishmentDialog v-if="view && store.canManage" v-model:open="dialogOpen" :view="view" :editing="editing" :preset="preset" @saved="onSaved" />
  </Card>
</template>
