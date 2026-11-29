<script setup lang="ts">
import { money } from '~/utils/format';
import { WEEK_ORDER, WEEKDAYS, dayLabel } from '~/utils/schedule';
import { Clock, MapPin, Truck, Wallet, Bike, Banknote, Smartphone, Landmark, CreditCard } from 'lucide-vue-next';
import { sectionVariant } from '@vendeya/shared';
import type { StoreInfo, StoreSection } from '~/types/api';

/**
 * Horarios, domicilios y medios de pago. Variantes: columns (paneles), compact (resumen en una
 * franja), cards (tarjetas con ícono destacado), bento (celda protagonista con el estado de hoy).
 */
const props = defineProps<{ section: StoreSection; store: StoreInfo }>();
const today = ref<number | null>(null);
onMounted(() => (today.value = todayWeekday()));
// En SSR se calcula con la hora de Bogotá del servidor; en el cliente se confirma al montar.
const weekday = computed(() => today.value ?? todayWeekday());
const payIcon = (code: string) => (code === 'CASH_ON_DELIVERY' ? Banknote : code === 'TRANSFER' ? Landmark : code === 'ONLINE' ? CreditCard : Smartphone);
const hasAny = computed(() => props.store.locations.length || props.store.zones.length || props.store.paymentMethods.length);
const variant = computed(() => sectionVariant(props.section));
const fallbackBg = computed(() => (variant.value === 'compact' || variant.value === 'bento' ? 'default' : 'surface'));
const cards = computed(() => variant.value === 'cards');
const panelClass = computed(() =>
  cards.value ? 'rounded-theme-lg bg-bg p-d3 shadow-[0_1px_2px_rgb(0_0_0/.05),0_12px_32px_-18px_rgb(0_0_0/.3)] ring-1 ring-line/60' : 'panel',
);
const minCost = computed(() => (props.store.zones.length ? Math.min(...props.store.zones.map((z) => z.cost)) : 0));
const minEta = computed(() => {
  const etas = props.store.zones.map((z) => z.etaMinutes).filter((n): n is number => !!n);
  return etas.length ? Math.min(...etas) : null;
});
const firstLocation = computed(() => props.store.locations[0]);
const t = (key: string) => textOf(props.section, key);
const title = computed(() => props.section.title || 'Información');
const leadTone = computed(() => (props.section.background === 'primary' ? 'vy-bg-dark' : 'vy-bg-primary'));
const sideTiles = computed(() => (props.store.zones.length ? 1 : 0) + (props.store.paymentMethods.length ? 1 : 0));
</script>

<template>
  <SectionShell v-if="hasAny" id="info" :section="section" :fallback="fallbackBg" class="scroll-mt-20" :class="variant === 'compact' ? 'border-t border-line py-d4' : 'py-d6'">
    <div class="wrap">
      <!-- Resumen compacto -->
      <template v-if="variant === 'compact'">
        <SectionHeader :section="section" :store="store" :title="title" title-class="section-title !text-xl sm:!text-2xl" class="mb-d2" />
        <dl class="vy-cols grid gap-px overflow-hidden rounded-theme-lg border border-line bg-line sm:grid-cols-3">
          <div v-if="firstLocation" class="flex gap-3 bg-bg p-d2">
            <Clock class="mt-0.5 h-5 w-5 shrink-0 text-primary-text" aria-hidden="true" />
            <div class="min-w-0">
              <dt class="text-sm font-semibold">{{ t('today') }} · {{ WEEKDAYS[weekday] }}</dt>
              <dd class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                <span :class="firstLocation.openNow ? 'badge-ok' : 'badge-off'">{{ firstLocation.openNow ? 'Abierto ahora' : t('closed') }}</span>
                <span class="tabular-nums">{{ dayLabel(firstLocation.schedules, weekday) }}</span>
              </dd>
            </div>
          </div>
          <div v-if="store.zones.length" class="flex gap-3 bg-bg p-d2">
            <Truck class="mt-0.5 h-5 w-5 shrink-0 text-primary-text" aria-hidden="true" />
            <div>
              <dt class="text-sm font-semibold">{{ t('zonesTitle') }}</dt>
              <dd class="mt-0.5 text-sm text-muted">
                {{ minCost > 0 ? `Desde ${money(minCost)}` : `${t('free')} en algunas zonas` }} · {{ store.zones.length }} {{ store.zones.length === 1 ? 'zona' : 'zonas' }}<template v-if="minEta"> · ~{{ minEta }} min</template>
              </dd>
            </div>
          </div>
          <div v-if="store.paymentMethods.length" class="flex gap-3 bg-bg p-d2">
            <Wallet class="mt-0.5 h-5 w-5 shrink-0 text-primary-text" aria-hidden="true" />
            <div>
              <dt class="text-sm font-semibold">{{ t('paymentsTitle') }}</dt>
              <dd class="mt-0.5 text-sm text-muted">{{ store.paymentMethods.map((p) => p.label).join(' · ') }}</dd>
            </div>
          </div>
        </dl>
        <details v-if="store.locations.length || store.zones.length" class="mt-3">
          <summary class="inline-flex min-h-[44px] cursor-pointer list-none items-center gap-1 text-sm font-semibold text-primary-text hover:underline [&::-webkit-details-marker]:hidden">
            Ver horarios completos y zonas de entrega
          </summary>
          <div class="mt-3 grid gap-d2 md:grid-cols-2">
            <div v-for="l in store.locations" :key="l.id" class="panel">
              <p class="font-semibold">{{ l.name }}</p>
              <p v-if="l.address" class="mt-0.5 text-sm text-muted">{{ l.address }}<template v-if="l.neighborhood">, {{ l.neighborhood }}</template></p>
              <dl class="mt-2 space-y-0.5 text-sm">
                <div v-for="d in WEEK_ORDER" :key="d" class="flex justify-between gap-3 px-1 py-0.5" :class="d === weekday ? 'font-semibold text-ink' : 'text-muted'">
                  <dt>{{ WEEKDAYS[d] }}<span v-if="d === weekday" class="sr-only"> (hoy)</span></dt>
                  <dd class="text-right tabular-nums">{{ dayLabel(l.schedules, d) }}</dd>
                </div>
              </dl>
            </div>
            <ul v-if="store.zones.length" class="panel space-y-2 text-sm">
              <li v-for="z in store.zones" :key="z.id" class="flex justify-between gap-3">
                <span><span class="font-semibold">{{ z.name }}</span><span v-if="z.neighborhoods.length" class="block text-muted">{{ z.neighborhoods.join(' · ') }}</span></span>
                <span class="font-bold tabular-nums">{{ z.cost > 0 ? money(z.cost) : t('free') }}</span>
              </li>
            </ul>
          </div>
        </details>
      </template>

      <!-- Bento -->
      <template v-else-if="variant === 'bento'">
        <SectionHeader :section="section" :store="store" :title="title" class="mb-d3" />
        <ul class="vy-bento grid gap-3 sm:gap-4 md:grid-cols-6">
          <li
            v-if="firstLocation"
            class="vy-card vy-tile flex min-h-[17rem] flex-col justify-between gap-8 p-6 sm:p-8"
            :class="[leadTone, sideTiles ? 'md:col-span-3' : 'md:col-span-6', sideTiles === 2 && 'md:row-span-2']"
          >
            <span class="absolute inset-0 -z-10" aria-hidden="true"><BrandBackdrop force="mesh" /></span>
            <p class="vy-eyebrow inline-flex items-center gap-2 opacity-90"><Clock class="h-4 w-4" aria-hidden="true" />{{ t('today') }} · {{ WEEKDAYS[weekday] }}</p>
            <div>
              <p class="vy-display-md !text-current">{{ firstLocation.openNow ? 'Abierto ahora' : t('closed') }}</p>
              <p class="mt-3 text-lg font-semibold tabular-nums">{{ dayLabel(firstLocation.schedules, weekday) }}</p>
              <p class="mt-4 flex items-start gap-1.5 text-sm text-muted">
                <MapPin class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span><span class="font-semibold">{{ firstLocation.name }}</span><template v-if="firstLocation.address"> · {{ firstLocation.address }}</template></span>
              </p>
            </div>
          </li>
          <li v-if="store.zones.length" class="vy-card vy-tile border border-line bg-surface p-6" :class="firstLocation ? 'md:col-span-3' : 'md:col-span-3'">
            <p class="flex items-center gap-2 font-semibold"><span class="vy-ico !h-9 !w-9"><Truck class="h-4 w-4" aria-hidden="true" /></span>{{ t('zonesTitle') }}</p>
            <p class="mt-5 font-heading text-3xl font-bold tracking-tight">{{ minCost > 0 ? `Desde ${money(minCost)}` : `${t('free')} en algunas zonas` }}</p>
            <p class="mt-1 text-sm text-muted">{{ store.zones.length }} {{ store.zones.length === 1 ? 'zona' : 'zonas' }}<template v-if="minEta"> · ~{{ minEta }} min</template> · También puedes recoger en tienda.</p>
            <ul class="mt-4 flex flex-wrap gap-2">
              <li v-for="z in store.zones.slice(0, 6)" :key="z.id" class="rounded-full bg-bg px-3 py-1 text-xs font-medium ring-1 ring-line">{{ z.name }} · {{ z.cost > 0 ? money(z.cost) : t('free') }}</li>
            </ul>
          </li>
          <li v-if="store.paymentMethods.length" class="vy-card vy-tile border border-line bg-surface p-6 md:col-span-3">
            <p class="flex items-center gap-2 font-semibold"><span class="vy-ico !h-9 !w-9"><Wallet class="h-4 w-4" aria-hidden="true" /></span>{{ t('paymentsTitle') }}</p>
            <ul class="mt-5 flex flex-wrap gap-2">
              <li v-for="p in store.paymentMethods" :key="p.code" class="inline-flex items-center gap-2 rounded-full bg-bg px-3 py-2 text-sm font-medium ring-1 ring-line">
                <component :is="payIcon(p.code)" class="h-4 w-4 text-primary-text" aria-hidden="true" />{{ p.label }}
              </li>
            </ul>
            <p class="mt-4 text-sm text-muted">Los datos para pagar aparecen al confirmar tu pedido.</p>
          </li>
        </ul>
        <details v-if="store.locations.length" class="mt-3">
          <summary class="inline-flex min-h-[44px] cursor-pointer list-none items-center gap-1 text-sm font-semibold text-primary-text hover:underline [&::-webkit-details-marker]:hidden">
            Ver horarios completos
          </summary>
          <div class="mt-3 grid gap-d2 md:grid-cols-2">
            <div v-for="l in store.locations" :key="l.id" class="panel">
              <p class="font-semibold">{{ l.name }}</p>
              <dl class="mt-2 space-y-0.5 text-sm">
                <div v-for="d in WEEK_ORDER" :key="d" class="flex justify-between gap-3 px-1 py-0.5" :class="d === weekday ? 'font-semibold text-ink' : 'text-muted'">
                  <dt>{{ WEEKDAYS[d] }}<span v-if="d === weekday" class="sr-only"> (hoy)</span></dt>
                  <dd class="text-right tabular-nums">{{ dayLabel(l.schedules, d) }}</dd>
                </div>
              </dl>
            </div>
          </div>
        </details>
      </template>

      <template v-else>
      <SectionHeader :section="section" :store="store" :title="title" class="mb-d3" :class="cards && 'text-center'" />
      <div class="vy-cols grid gap-d2 lg:grid-cols-3">
        <!-- Horarios por sede -->
        <div v-if="store.locations.length" :class="panelClass">
          <h3 class="mb-3 flex items-center gap-2 text-lg font-bold"><span :class="cards && 'vy-ico'"><Clock class="h-5 w-5" :class="!cards && 'text-primary-text'" aria-hidden="true" /></span> {{ t('hoursTitle') }}</h3>
          <div v-for="l in store.locations" :key="l.id" class="mb-4 last:mb-0">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <p class="font-semibold">{{ l.name }}</p>
              <span :class="l.openNow ? 'badge-ok' : 'badge-off'">{{ l.openNow ? 'Abierto ahora' : t('closed') }}</span>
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
        <div v-if="store.zones.length" :class="panelClass">
          <h3 class="mb-3 flex items-center gap-2 text-lg font-bold"><span :class="cards && 'vy-ico'"><Truck class="h-5 w-5" :class="!cards && 'text-primary-text'" aria-hidden="true" /></span> {{ t('zonesTitle') }}</h3>
          <ul class="space-y-3">
            <li v-for="z in store.zones" :key="z.id" class="rounded-theme border border-line p-3">
              <div class="flex items-start justify-between gap-2">
                <p class="font-semibold">{{ z.name }}</p>
                <p class="font-bold tabular-nums">{{ z.cost > 0 ? money(z.cost) : t('free') }}</p>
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
        <div v-if="store.paymentMethods.length" :class="panelClass">
          <h3 class="mb-3 flex items-center gap-2 text-lg font-bold"><span :class="cards && 'vy-ico'"><Wallet class="h-5 w-5" :class="!cards && 'text-primary-text'" aria-hidden="true" /></span> {{ t('paymentsTitle') }}</h3>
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
      </template>
    </div>
  </SectionShell>
</template>

<style scoped>
.vy-ico {
  display: inline-flex;
  height: 2.5rem;
  width: 2.5rem;
  align-items: center;
  justify-content: center;
  border-radius: 9999px;
  background: rgb(var(--c-primary));
  color: rgb(var(--c-on-primary));
}
</style>
