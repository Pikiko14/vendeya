<script setup lang="ts">
import {
  Banknote,
  Clock,
  CreditCard,
  Gift,
  Heart,
  Leaf,
  MessageCircle,
  Package,
  ShieldCheck,
  Sparkles,
  Star,
  Store,
  Tag,
  Truck,
} from 'lucide-vue-next';
import { sectionVariant, type BenefitIcon } from '@vendeya/shared';
import type { StoreSection } from '~/types/api';

/**
 * Beneficios (envíos, pagos, garantía...). Los íconos salen de una lista blanca fija: el comercio
 * solo elige un nombre de BENEFIT_ICONS, nunca un SVG. Variantes: icons, strip (franja), cards.
 */
const ICONS: Record<BenefitIcon, typeof Truck> = {
  truck: Truck,
  shield: ShieldCheck,
  card: CreditCard,
  clock: Clock,
  gift: Gift,
  star: Star,
  leaf: Leaf,
  chat: MessageCircle,
  store: Store,
  tag: Tag,
  heart: Heart,
  sparkles: Sparkles,
  cash: Banknote,
  box: Package,
};

const props = defineProps<{ section: StoreSection }>();
const variant = computed(() => sectionVariant(props.section));
const items = computed(() => (props.section.items ?? []).filter((i) => i.title));
const iconFor = (name?: string) => ICONS[name as BenefitIcon] ?? Sparkles;
const title = computed(() => props.section.title || 'Beneficios');
const cols = computed(() => (items.value.length >= 4 ? 'lg:grid-cols-4' : items.value.length === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-3'));
</script>

<template>
  <SectionShell v-if="items.length" :section="section" :class="variant === 'strip' ? '' : 'py-d4'" :data-variant="variant">
    <h2 :id="`s-${section.id}`" :class="section.title && variant !== 'strip' ? 'wrap section-title mb-d2' : 'sr-only'">{{ title }}</h2>

    <!-- Franja -->
    <div v-if="variant === 'strip'" class="border-y border-line">
      <ul class="wrap no-scrollbar flex snap-x gap-6 overflow-x-auto py-4 sm:justify-between sm:gap-4">
        <li v-for="(b, i) in items" :key="i" class="flex shrink-0 snap-start items-center gap-3">
          <component :is="iconFor(b.icon)" class="h-5 w-5 shrink-0 text-primary-text" aria-hidden="true" />
          <span class="text-sm">
            <span class="font-semibold">{{ b.title }}</span>
            <span v-if="b.body" class="hidden text-muted md:inline"> · {{ b.body }}</span>
          </span>
        </li>
      </ul>
    </div>

    <!-- Tarjetas -->
    <ul v-else-if="variant === 'cards'" class="wrap grid grid-cols-1 gap-3 sm:gap-4" :class="cols">
      <li v-for="(b, i) in items" :key="i" class="rounded-theme-lg border border-line bg-bg p-d3 transition hover:border-primary/50">
        <span class="mb-4 flex h-12 w-12 items-center justify-center rounded-theme bg-primary text-on-primary" aria-hidden="true">
          <component :is="iconFor(b.icon)" class="h-6 w-6" />
        </span>
        <p class="font-heading text-lg font-semibold leading-snug">{{ b.title }}</p>
        <p v-if="b.body" class="mt-1 text-sm leading-relaxed text-muted">{{ b.body }}</p>
      </li>
    </ul>

    <!-- Íconos -->
    <ul v-else class="wrap grid grid-cols-1 gap-6 sm:gap-8" :class="cols">
      <li v-for="(b, i) in items" :key="i" class="flex items-start gap-4 sm:flex-col sm:items-center sm:text-center">
        <span class="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-text" aria-hidden="true">
          <component :is="iconFor(b.icon)" class="h-6 w-6" />
        </span>
        <span>
          <span class="block font-heading font-semibold">{{ b.title }}</span>
          <span v-if="b.body" class="mt-1 block text-sm text-muted">{{ b.body }}</span>
        </span>
      </li>
    </ul>
  </SectionShell>
</template>
