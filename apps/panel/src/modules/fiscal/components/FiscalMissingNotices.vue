<script setup lang="ts">
import type { FiscalMissingItem, FiscalModule } from '@vendeya/shared';
import { AlertTriangle, ArrowRight, Info } from 'lucide-vue-next';
import { computed, shallowRef, watch } from 'vue';
import { fiscalApi, fiscalRoute } from '../api';
import { useFiscalStore } from '../store';

/**
 * Avisos de datos fiscales que faltan, con el enlace al campo exacto («Completar»). Usa `items` si el módulo ya los trae
 * (`fiscalMissing` en sus respuestas) o los pide a `GET /fiscal/missing?module=`.
 */
const props = withDefaults(defineProps<{ items?: FiscalMissingItem[] | null; module?: FiscalModule; limit?: number; title?: string }>(), { items: undefined, module: undefined, limit: 6, title: undefined });

const fiscal = useFiscalStore();
const fetched = shallowRef<FiscalMissingItem[]>([]);

watch(
  () => [props.items, props.module] as const,
  async ([items, module]) => {
    if (items !== undefined || !module) return;
    try {
      const r = await fiscalApi.missing(module);
      fetched.value = Array.isArray(r?.items) ? r.items : [];
    } catch {
      fetched.value = [];
    }
  },
  { immediate: true },
);

const list = computed(() => {
  const all = (props.items !== undefined ? (props.items ?? []) : fetched.value).filter((i) => i && i.message);
  // Primero lo que bloquea.
  return [...all].sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'BLOCKING' ? -1 : 1));
});
const shown = computed(() => list.value.slice(0, props.limit));
const hidden = computed(() => list.value.length - shown.value.length);
</script>

<template>
  <section v-if="list.length" :aria-label="title ?? 'Datos fiscales por completar'" class="space-y-2" data-testid="fiscal-missing">
    <p v-if="title" class="text-sm font-medium">{{ title }}</p>
    <div
      v-for="(m, i) in shown"
      :key="`${m.scope}-${m.locationId ?? ''}-${m.field}-${i}`"
      :class="['flex flex-col gap-2 rounded-lg border p-3 text-sm sm:flex-row sm:items-center', m.severity === 'BLOCKING' ? 'border-warning/30 bg-warning/5' : 'border-primary/20 bg-primary/5']"
      data-testid="fiscal-missing-item"
    >
      <AlertTriangle v-if="m.severity === 'BLOCKING'" class="hidden h-4 w-4 shrink-0 text-warning sm:block" aria-hidden="true" />
      <Info v-else class="hidden h-4 w-4 shrink-0 text-primary sm:block" aria-hidden="true" />
      <p class="min-w-0 flex-1">{{ m.message }}</p>
      <RouterLink v-if="fiscal.canView && fiscalRoute(m.action?.to)" :to="fiscalRoute(m.action.to)!" class="inline-flex items-center gap-1 font-medium text-primary hover:underline" data-testid="fiscal-missing-link">
        {{ m.action.label || 'Completar' }} <ArrowRight class="h-3.5 w-3.5" aria-hidden="true" />
      </RouterLink>
      <span v-else class="text-xs text-fg-muted">Pídele al propietario, a un administrador o a tu contador que lo complete.</span>
    </div>
    <p v-if="hidden > 0" class="text-xs text-fg-muted">Y {{ hidden }} dato{{ hidden === 1 ? '' : 's' }} más en <RouterLink v-if="fiscal.canView" :to="{ name: 'settings-fiscal' }" class="font-medium text-primary hover:underline">Datos fiscales</RouterLink><template v-else>Datos fiscales</template>.</p>
  </section>
</template>
