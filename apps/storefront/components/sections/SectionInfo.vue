<script setup lang="ts">
import { money } from '~/utils/format';
import { WEEK_ORDER, WEEKDAYS, dayLabel } from '~/utils/schedule';
import { Clock, MapPin, Truck, Wallet, Bike, Banknote, Smartphone, Landmark, CreditCard } from 'lucide-vue-next';
import type { StoreInfo, StoreSection } from '~/types/api';

const props = defineProps<{ section: StoreSection; store: StoreInfo }>();
const today = ref<number | null>(null);
onMounted(() => (today.value = todayWeekday()));
// En SSR se calcula con la hora de Bogotá del servidor; en el cliente se confirma al montar.
const weekday = computed(() => today.value ?? todayWeekday());
const payIcon = (code: string) => (code === 'CASH_ON_DELIVERY' ? Banknote : code === 'TRANSFER' ? Landmark : code === 'ONLINE' ? CreditCard : Smartphone);
const hasAny = computed(() => props.store.locations.length || props.store.zones.length || props.store.paymentMethods.length);
</script>

<template>
  <section v-if="hasAny" id="info" class="scroll-mt-20 bg-surface py-d6" :aria-labelledby="`s-${section.id}`">
    <div class="wrap">
      <h2 :id="`s-${section.id}`" class="section-title mb-d3">{{ section.title || 'Información' }}</h2>
      <div class="grid gap-d2 lg:grid-cols-3">
        <!-- Horarios por sede -->
        <div v-if="store.locations.length" class="panel">
          <h3 class="mb-3 flex items-center gap-2 text-lg font-bold"><Clock class="h-5 w-5 text-primary-text" aria-hidden="true" /> Horarios</h3>
          <div v-for="l in store.locations" :key="l.id" class="mb-4 last:mb-0">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <p class="font-semibold">{{ l.name }}</p>
              <span :class="l.openNow ? 'badge-ok' : 'badge-off'">{{ l.openNow ? 'Abierto ahora' : 'Cerrado' }}</span>
            </div>
            <p v-if="l.address" class="mt-0.5 flex items-start gap-1 text-sm text-muted">
              <MapPin class="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />{{ l.address }}<template v-if="l.neighborhood">, {{ l.neighborhood }}</template>
            </p>
            <dl class="mt-2 space-y-0.5 text-sm">
              <div
                v-for="d in WEEK_ORDER"
                :key="d"
                class="flex justify-between gap-3 rounded-theme-sm px-2 py-1"
                :class="d === weekday ? 'bg-primary-soft font-semibold text-ink' : 'text-muted'"
                :aria-current="d === weekday ? 'date' : undefined"
              >
                <dt>{{ WEEKDAYS[d] }}<span v-if="d === weekday" class="sr-only"> (hoy)</span></dt>
                <dd class="text-right tabular-nums">{{ dayLabel(l.schedules, d) }}</dd>
              </div>
            </dl>
          </div>
        </div>

        <!-- Zonas de entrega -->
        <div v-if="store.zones.length" class="panel">
          <h3 class="mb-3 flex items-center gap-2 text-lg font-bold"><Truck class="h-5 w-5 text-primary-text" aria-hidden="true" /> Domicilios</h3>
          <ul class="space-y-3">
            <li v-for="z in store.zones" :key="z.id" class="rounded-theme border border-line p-3">
              <div class="flex items-start justify-between gap-2">
                <p class="font-semibold">{{ z.name }}</p>
                <p class="font-bold tabular-nums">{{ z.cost > 0 ? money(z.cost) : 'Gratis' }}</p>
              </div>
              <p v-if="z.neighborhoods.length" class="mt-1 text-sm text-muted">{{ z.neighborhoods.join(' · ') }}</p>
              <p class="mt-1.5 flex flex-wrap gap-x-3 text-xs text-muted">
                <span v-if="z.minOrder > 0">Pedido mínimo {{ money(z.minOrder) }}</span>
                <span v-if="z.etaMinutes" class="inline-flex items-center gap-1"><Bike class="h-3.5 w-3.5" aria-hidden="true" /> ~{{ z.etaMinutes }} min</span>
              </p>
            </li>
          </ul>
          <p class="mt-3 text-sm text-muted">También puedes recoger en tienda.</p>
        </div>

        <!-- Métodos de pago -->
        <div v-if="store.paymentMethods.length" class="panel">
          <h3 class="mb-3 flex items-center gap-2 text-lg font-bold"><Wallet class="h-5 w-5 text-primary-text" aria-hidden="true" /> Medios de pago</h3>
          <ul class="space-y-2">
            <li v-for="p in store.paymentMethods" :key="p.code" class="flex items-center gap-3 rounded-theme bg-surface px-3 py-2.5">
              <span class="flex h-9 w-9 items-center justify-center rounded-full bg-primary-soft text-primary-text">
                <component :is="payIcon(p.code)" class="h-4 w-4" aria-hidden="true" />
              </span>
              <span class="font-medium">{{ p.label }}</span>
            </li>
          </ul>
          <p class="mt-3 text-sm text-muted">Los datos para pagar aparecen al confirmar tu pedido.</p>
        </div>
      </div>
    </div>
  </section>
</template>
