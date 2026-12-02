<script setup lang="ts">
import { ICA_PERIODICITIES } from '@vendeya/shared';
import { Building2, Pencil, Star } from 'lucide-vue-next';
import { computed, ref, shallowRef } from 'vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import HelpTip from '@/modules/accounting/components/HelpTip.vue';
import { editLocationRoute, fiscalRoute } from '@/modules/fiscal/api';
import { useFiscalStore } from '@/modules/fiscal/store';
import { friendlyError } from '../api';
import { ICA_REGIME_LABELS, taxesBApi, type Establishment, type EstablishmentsView } from '../api-b';
import { useTaxesStore } from '../store';
import UnverifiedBadge from './UnverifiedBadge.vue';

/**
 * Establecimientos para el ICA = las sedes con sus datos fiscales (municipio, actividad CIIU, avisos, principal, régimen
 * de ICA). Se editan en Configuración › Sedes (sección «Datos fiscales» de cada sede); aquí se ven en resumen.
 */
const store = useTaxesStore();
const fiscal = useFiscalStore();
const view = shallowRef<EstablishmentsView | null>(null);
const loading = ref(true);
const error = ref<string | null>(null);

async function load() {
  loading.value = true;
  error.value = null;
  try {
    const r = await taxesBApi.establishments();
    view.value = { year: r?.year ?? new Date().getFullYear(), attribution: r?.attribution ?? '', municipalities: r?.municipalities ?? [], unassignedLocations: r?.unassignedLocations ?? [], establishments: r?.establishments ?? [] };
  } catch (e) {
    error.value = friendlyError(e, 'No pudimos cargar tus sedes');
  } finally {
    loading.value = false;
  }
}
void load();

const list = computed(() => view.value?.establishments ?? []);
/** Enlace a la sección fiscal de la sede (el `editUrl` del API, o la sede por su id). */
const editTo = (e: Establishment) => fiscalRoute(e.editUrl) ?? editLocationRoute(e.locationId ?? e.id, 'ciiu');
const overridePerMil = (e: Establishment) => (typeof e.rateOverride === 'number' ? e.rateOverride : (e.rateOverride?.perMil ?? null));
</script>

<template>
  <Card data-testid="establishments">
    <template #header>
      <div class="flex w-full flex-wrap items-center justify-between gap-2">
        <h2 class="flex items-center gap-1 text-base font-semibold">
          <Building2 class="h-4 w-4 text-primary" aria-hidden="true" /> {{ store.term('Tus sedes y ciudades (ICA)', 'Establecimientos de comercio (ICA)') }}
          <HelpTip title="Sedes e ICA" text="El ICA se paga en cada ciudad donde vendes. Cada sede tiene su municipio y su actividad (CIIU), que definen la tarifa." />
        </h2>
        <Button v-if="fiscal.canView" variant="outline" size="sm" :to="{ name: 'settings-locations' }" data-testid="est-edit-locations">{{ fiscal.canEdit ? 'Editar en Sedes' : 'Ver sedes' }}</Button>
      </div>
    </template>

    <div v-if="loading" class="space-y-2"><Skeleton class="h-16" /><Skeleton class="h-16" /></div>
    <p v-else-if="error" class="text-sm text-danger" role="alert">{{ error }} <Button variant="link" size="sm" @click="load">Reintentar</Button></p>
    <div v-else-if="view" class="space-y-4 text-sm">
      <p class="text-fg-muted" data-testid="est-attribution">Los ingresos de cada sede van a la ciudad de esa sede. Lo que no tiene sede (facturas directas, movimientos manuales) va a la sede principal.</p>

      <p v-if="!list.length" class="rounded-lg border border-warning/30 bg-warning/5 p-3" data-testid="est-empty">
        Aún no hay sedes con municipio. Complétalo en
        <RouterLink :to="{ name: 'settings-locations' }" class="font-medium text-primary hover:underline">Configuración › Sedes</RouterLink> para calcular el ICA de cada ciudad.
      </p>
      <ul v-else class="divide-y divide-border rounded-lg border border-border">
        <li v-for="e in list" :key="e.id" class="space-y-1 p-3" :class="!e.active && 'opacity-60'" :data-testid="`est-${e.id}`">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="flex flex-wrap items-center gap-1.5 font-medium">
                {{ e.location?.name ?? e.name }}
                <Badge v-if="e.isMain" variant="primary"><Star class="h-3 w-3" aria-hidden="true" /> Principal</Badge>
                <Badge v-if="!e.active" variant="outline">No declara ICA aquí</Badge>
                <Badge v-if="e.sellsWithInc" variant="outline">Impuesto al consumo</Badge>
              </p>
              <p class="text-xs text-fg-muted">
                {{ e.cityName }}
                <template v-if="e.hasAvisos"> · con avisos a la calle</template>
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-1">
              <Badge v-if="!e.cityLoaded" variant="warning" data-testid="city-not-loaded">Sin investigar: datos por cargar</Badge>
              <UnverifiedBadge v-else-if="!e.cityVerified" text="Ciudad por validar con tu contador" />
              <Button v-if="fiscal.canView" variant="ghost" size="icon-sm" :to="editTo(e)" :aria-label="`${fiscal.canEdit ? 'Editar' : 'Ver'} los datos fiscales de ${e.location?.name ?? e.name}`" data-testid="est-edit"><Pencil class="h-4 w-4" aria-hidden="true" /></Button>
            </div>
          </div>
          <p>
            <span class="text-fg-muted">Actividad:</span>
            <template v-if="e.ciiu"> {{ e.ciiu }}<template v-if="e.activityLabel"> — {{ e.activityLabel }}</template></template>
            <template v-else>
              sin definir ·
              <RouterLink v-if="fiscal.canView" :to="editTo(e)" class="font-medium text-primary hover:underline">Completar</RouterLink>
            </template>
            <template v-if="overridePerMil(e) !== null">
              · <strong class="tabular-nums">{{ overridePerMil(e)!.toLocaleString('es-CO') }} por mil</strong> <Badge variant="outline" class="ml-1">Tarifa propia</Badge>
            </template>
            <template v-else-if="e.rate">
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
        <p class="font-medium">Sedes sin municipio</p>
        <p class="text-xs text-fg-muted">Sus ventas se asignan a la sede principal hasta que completes su municipio.</p>
        <ul class="mt-2 space-y-1">
          <li v-for="l in view.unassignedLocations" :key="l.id" class="flex flex-wrap items-center gap-2">
            <span class="min-w-0 flex-1">{{ l.name }}<span v-if="l.city" class="text-fg-muted"> · {{ l.city }}</span></span>
            <RouterLink v-if="fiscal.canView" :to="editLocationRoute(l.id, 'cityCode')" class="text-sm font-medium text-primary hover:underline">Completar municipio</RouterLink>
          </li>
        </ul>
      </section>
    </div>
  </Card>
</template>
