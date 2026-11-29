<script setup lang="ts">
import { money } from '~/utils/format';
import { initials } from '~/utils/availability';
import { ArrowDown, ArrowRight, Clock, MapPin } from 'lucide-vue-next';
import { sectionVariant } from '@vendeya/shared';
import type { StoreInfo, StoreSection } from '~/types/api';

/**
 * Portada. Variantes: gradient (color de marca + decoración), image (foto a todo lo ancho),
 * split (texto + imagen), minimal (solo tipografía), centered (centrada sobre color),
 * editorial (estilo revista). El token `pattern` dibuja el fondo decorativo.
 * Contenido editable: eyebrow (+ ícono), título, subtítulo, párrafo, botones y textos de las fichas.
 */
const props = defineProps<{ section: StoreSection; store: StoreInfo }>();
const theme = useStoreTheme();
const pv = usePreviewAttrs();
const template = computed(() => theme.value.tokens.template);
const pattern = computed(() => theme.value.tokens.pattern);
const variant = computed(() => sectionVariant(props.section));
const media = computed(() => props.section.mediaUrl || null);
const openState = computed(() => storeOpenState(props.store.locations));
const title = computed(() => props.section.title || props.store.name);
const mainZone = computed(() => props.store.zones[0]);
const minCost = computed(() => (props.store.zones.length ? Math.min(...props.store.zones.map((z) => z.cost)) : 0));
const cta = computed(() => (template.value === 'menu' ? 'Ver el menú' : 'Ver productos'));
const eyebrow = computed(
  () => props.section.eyebrow || textOf(props.section, 'eyebrow') || (props.store.city ? `${props.store.city} · Colombia` : 'Tienda en línea'),
);
/** Estado abierto/cerrado con los textos editables ("Abierto ahora" / "Cerrado"). */
const openText = computed(() => {
  const st = openState.value;
  if (!st) return '';
  return st.open ? st.text.replace(/^Abierto ahora/, textOf(props.section, 'openNow')) : st.text.replace(/^Cerrado/, textOf(props.section, 'closedNow'));
});
const year = new Date().getFullYear();

/** Fondo efectivo: las variantes de color usan el principal; la foto siempre va con texto claro. */
const bg = computed<NonNullable<StoreSection['background']>>(() => {
  if (variant.value === 'image') return media.value ? 'dark' : (props.section.background ?? 'dark');
  if (variant.value === 'gradient' || variant.value === 'centered') return props.section.background ?? 'primary';
  return props.section.background ?? 'default';
});
const shellSection = computed(() => ({ ...props.section, background: bg.value }));
const brandBg = computed(() => (bg.value !== 'default' && bg.value !== 'surface') || !!props.section.style?.bg);
const photo = computed(() => variant.value === 'image' && !!media.value);

const tall = computed(() =>
  template.value === 'boutique' ? 'min-h-[68svh] sm:min-h-[74svh]' : template.value === 'wholesale' ? 'min-h-[240px]' : 'min-h-[320px] sm:min-h-[420px]',
);
const titleSize = computed(() =>
  template.value === 'wholesale' ? 'text-3xl sm:text-5xl' : template.value === 'boutique' ? 'text-5xl sm:text-7xl' : 'text-4xl sm:text-6xl',
);
const chip = computed(() => (photo.value ? 'bg-black/35 text-white' : 'bg-ink/10'));
const showChips = computed(() => template.value !== 'boutique');
</script>

<template>
  <SectionShell :section="shellSection" class="relative isolate overflow-hidden" labelledby="hero-title" :data-variant="variant">
    <!-- Fondo decorativo (variantes con color) -->
    <div v-if="brandBg && !photo && (variant === 'gradient' || variant === 'centered' || variant === 'image')" class="absolute inset-0 -z-10" aria-hidden="true">
      <div v-if="variant !== 'centered'" class="absolute -right-24 -top-24 h-[26rem] w-[26rem] rounded-full bg-accent/40 blur-3xl" />
      <div class="absolute -bottom-32 -left-16 h-80 w-80 rounded-full bg-ink/10 blur-3xl" />
      <div v-if="variant === 'centered'" class="absolute left-1/2 top-1/2 h-[34rem] w-[34rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent/25 blur-3xl" />
      <div class="absolute inset-0 opacity-[.09]"><DecorPattern :pattern="pattern" /></div>
      <span v-if="variant === 'image'" class="absolute -bottom-10 right-2 select-none font-heading text-[11rem] font-bold leading-none opacity-[.06] sm:text-[18rem]">{{ initials(store.name) }}</span>
    </div>

    <!-- Imagen a todo lo ancho -->
    <template v-if="photo">
      <div class="absolute inset-0 -z-10"><SectionMedia :src="media!" eager /></div>
      <div class="absolute inset-0 -z-10 bg-gradient-to-t from-black/75 via-black/35 to-black/5" aria-hidden="true" />
    </template>

    <!-- gradient / image / centered -->
    <div
      v-if="variant === 'gradient' || variant === 'image' || variant === 'centered'"
      class="wrap vy-head relative flex flex-col"
      :class="[
        variant === 'image' ? 'min-h-[70svh] justify-end pb-12 pt-24 sm:min-h-[78svh] sm:pb-16' : tall,
        variant === 'centered' ? 'items-center justify-center py-16 text-center sm:py-24' : variant === 'gradient' ? 'justify-end py-10 sm:py-16' : '',
        photo && 'text-white',
      ]"
    >
      <p class="vy-eyebrow mb-4 inline-flex items-center gap-2 opacity-85" v-bind="pv.field('eyebrow')"><StoreIcon :name="section.icon" class="h-4 w-4" />{{ eyebrow }}</p>
      <h1
        id="hero-title"
        class="max-w-4xl font-heading font-bold leading-[1.02] !text-current"
        :class="[titleSize, variant === 'image' && template !== 'wholesale' && 'sm:text-7xl lg:text-8xl']"
        v-bind="pv.field('title')"
      >
        {{ title }}
      </h1>
      <p v-if="section.subtitle" class="vy-sub mt-4 max-w-xl text-base opacity-90 sm:text-lg" :class="variant === 'centered' && 'mx-auto'" v-bind="pv.field('subtitle')">{{ section.subtitle }}</p>
      <p v-if="section.body" class="vy-body mt-3 max-w-xl whitespace-pre-line text-sm opacity-85 sm:text-base" :class="variant === 'centered' && 'mx-auto'" v-bind="pv.field('body')">{{ section.body }}</p>
      <SectionButtons
        :section="section"
        :store="store"
        :legacy-label="cta"
        :legacy-trailing="ArrowDown"
        legacy-class="shadow-lg"
        :on-photo="photo"
        class="mt-7"
        :class="variant === 'centered' && 'justify-center'"
      >
        <template v-if="showChips">
          <span v-if="openState" class="inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-medium backdrop-blur" :class="chip">
            <span class="h-2 w-2 rounded-full" :class="openState.open ? 'bg-emerald-400' : 'bg-red-400'" aria-hidden="true" />
            {{ openText }}
          </span>
          <span v-if="mainZone" class="hidden items-center gap-1.5 rounded-full px-3 py-2 text-sm backdrop-blur sm:inline-flex" :class="chip">
            <MapPin class="h-4 w-4" aria-hidden="true" /> {{ textOf(section, 'deliveryFrom') }} {{ money(minCost) }}
          </span>
          <span v-if="mainZone?.etaMinutes && template === 'menu'" class="inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-sm backdrop-blur" :class="chip">
            <Clock class="h-4 w-4" aria-hidden="true" /> {{ textOf(section, 'eta') }} ~{{ mainZone.etaMinutes }} min
          </span>
        </template>
      </SectionButtons>
    </div>

    <!-- split -->
    <div v-else-if="variant === 'split'" class="wrap grid items-center gap-8 py-10 sm:py-14 md:grid-cols-2 md:gap-12 lg:py-20">
      <div class="vy-head">
        <p class="vy-eyebrow mb-4 inline-flex items-center gap-2 text-primary-text" v-bind="pv.field('eyebrow')"><StoreIcon :name="section.icon" class="h-4 w-4" />{{ eyebrow }}</p>
        <h1 id="hero-title" class="font-heading font-bold leading-[1.05]" :class="template === 'wholesale' ? 'text-3xl sm:text-5xl' : 'text-4xl sm:text-6xl'" v-bind="pv.field('title')">{{ title }}</h1>
        <p v-if="section.subtitle" class="vy-sub mt-4 max-w-lg text-base text-muted sm:text-lg" v-bind="pv.field('subtitle')">{{ section.subtitle }}</p>
        <p v-if="section.body" class="vy-body mt-3 max-w-lg whitespace-pre-line text-muted" v-bind="pv.field('body')">{{ section.body }}</p>
        <SectionButtons :section="section" :store="store" :legacy-label="cta" :legacy-trailing="ArrowRight" class="mt-7">
          <span v-if="openState && showChips" class="inline-flex items-center gap-1.5 text-sm font-medium text-muted">
            <span class="h-2 w-2 rounded-full" :class="openState.open ? 'bg-emerald-500' : 'bg-red-500'" aria-hidden="true" />
            {{ openText }}
          </span>
        </SectionButtons>
      </div>
      <div
        class="vy-img relative aspect-[4/3] overflow-hidden rounded-theme-lg md:aspect-[4/5] lg:aspect-square"
        :class="!media && sectionBgClass(bg === 'primary' ? 'dark' : 'primary')"
        v-bind="pv.field('media')"
      >
        <SectionMedia v-if="media" :src="media" eager sizes="(max-width: 768px) 100vw, 50vw" />
        <div v-else class="absolute inset-0" aria-hidden="true">
          <div class="absolute inset-0 opacity-[.14]"><DecorPattern :pattern="pattern === 'none' ? 'circles' : pattern" :scale="1.4" /></div>
          <div class="absolute -right-10 -top-10 h-56 w-56 rounded-full bg-accent/70" />
          <div class="absolute -bottom-16 -left-10 h-64 w-64 rounded-full bg-ink/10" />
          <span class="absolute inset-0 flex items-center justify-center font-heading text-8xl font-bold tracking-tight sm:text-9xl">{{ initials(store.name) }}</span>
        </div>
      </div>
    </div>

    <!-- minimal -->
    <div v-else-if="variant === 'minimal'" class="wrap border-b border-line py-12 sm:py-20">
      <div class="vy-head">
        <p class="vy-eyebrow mb-5 inline-flex items-center gap-2 text-muted" v-bind="pv.field('eyebrow')"><StoreIcon :name="section.icon" class="h-4 w-4" />{{ eyebrow }}</p>
        <h1 id="hero-title" class="max-w-4xl font-heading text-4xl font-semibold leading-[1.05] sm:text-6xl" v-bind="pv.field('title')">{{ title }}</h1>
      </div>
      <div class="vy-head mt-6 flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
        <div v-if="section.subtitle || section.body">
          <p v-if="section.subtitle" class="vy-sub max-w-lg text-base text-muted sm:text-lg" v-bind="pv.field('subtitle')">{{ section.subtitle }}</p>
          <p v-if="section.body" class="vy-body mt-3 max-w-lg whitespace-pre-line text-muted" v-bind="pv.field('body')">{{ section.body }}</p>
        </div>
        <SectionButtons :section="section" :store="store" :legacy-label="cta" :legacy-trailing="ArrowRight" class="shrink-0 self-start sm:self-auto" />
      </div>
      <div v-if="media" class="vy-img mt-10 aspect-[16/9] overflow-hidden rounded-theme-lg sm:aspect-[21/9]" v-bind="pv.field('media')"><SectionMedia :src="media" eager /></div>
    </div>

    <!-- editorial -->
    <div v-else class="wrap py-8 sm:py-14">
      <div class="mb-8 flex items-center justify-between gap-4 border-b border-ink/80 pb-3 text-muted">
        <p class="vy-eyebrow inline-flex items-center gap-2" v-bind="pv.field('eyebrow')"><StoreIcon :name="section.icon" class="h-4 w-4" />{{ eyebrow }}</p>
        <p class="vy-eyebrow hidden sm:block">Temporada {{ year }}</p>
      </div>
      <div class="grid items-end gap-8 md:grid-cols-12 md:gap-10">
        <div class="vy-head md:col-span-7">
          <h1 id="hero-title" class="font-heading text-5xl font-semibold leading-[.95] sm:text-7xl lg:text-8xl" v-bind="pv.field('title')">{{ title }}</h1>
          <p v-if="section.subtitle" class="vy-sub mt-6 max-w-md text-base leading-relaxed text-muted sm:text-lg" v-bind="pv.field('subtitle')">{{ section.subtitle }}</p>
          <p v-if="section.body" class="vy-body mt-3 max-w-md whitespace-pre-line leading-relaxed text-muted" v-bind="pv.field('body')">{{ section.body }}</p>
          <SectionButtons :section="section" :store="store" :legacy-label="cta" legacy-variant="link" :legacy-trailing="ArrowRight" class="mt-8" />
        </div>
        <div class="vy-img relative aspect-[4/3] overflow-hidden rounded-theme sm:aspect-[3/4] md:col-span-5" :class="!media && 'bg-surface'" v-bind="pv.field('media')">
          <SectionMedia v-if="media" :src="media" eager sizes="(max-width: 768px) 100vw, 40vw" />
          <div v-else class="absolute inset-0" aria-hidden="true">
            <div class="absolute inset-0 text-primary-text opacity-[.10]"><DecorPattern :pattern="pattern === 'none' ? 'grid' : pattern" /></div>
            <div class="absolute inset-6 border border-ink/20" />
            <div class="absolute bottom-0 left-0 h-1/3 w-1/2 bg-accent/80" />
            <span class="absolute inset-0 flex items-center justify-center font-heading text-8xl font-semibold italic sm:text-9xl">{{ initials(store.name) }}</span>
          </div>
        </div>
      </div>
    </div>
  </SectionShell>
</template>
