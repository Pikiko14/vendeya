<script setup lang="ts">
import { ArrowRight } from 'lucide-vue-next';
import { sectionVariant } from '@vendeya/shared';
import { initials } from '~/utils/availability';
import type { StoreInfo, StoreSection } from '~/types/api';

/**
 * Banner promocional. Variantes: split / reverse (imagen + texto), full (imagen de fondo con
 * velo oscuro), card (bloque encuadrado). Sin imagen se dibuja una composición con el patrón
 * del tema. Botones configurables (o el botón antiguo "Ver productos").
 */
const props = defineProps<{ section: StoreSection; store: StoreInfo }>();
const theme = useStoreTheme();
const pv = usePreviewAttrs();
const variant = computed(() => sectionVariant(props.section));
const pattern = computed(() => theme.value.tokens.pattern);
const media = computed(() => props.section.mediaUrl || null);
const bg = computed(() => props.section.background ?? 'soft');
const photoFull = computed(() => variant.value === 'full' && !!media.value);
// En 'card' el color va en la caja; la franja exterior queda con el fondo de la página.
const shellSection = computed(() => ({ ...props.section, background: variant.value === 'card' ? ('default' as const) : photoFull.value ? ('dark' as const) : bg.value }));
const boxClass = computed(() => sectionBgClass(bg.value === 'default' ? 'soft' : bg.value));
const decorTone = computed(() => sectionBgClass(bg.value === 'primary' ? 'dark' : 'primary'));
const has = computed(() => !!(props.section.title || props.section.subtitle || props.section.body || props.section.eyebrow));
</script>

<template>
  <SectionShell
    v-if="has"
    v-slot="{ colorClass }"
    :section="shellSection"
    :colors="variant === 'card' ? 'inner' : 'shell'"
    class="relative isolate overflow-hidden"
    :class="variant === 'card' ? 'py-d4' : ''"
    :data-variant="variant"
  >
    <!-- full -->
    <template v-if="variant === 'full'">
      <template v-if="photoFull">
        <div class="absolute inset-0 -z-10"><SectionMedia :src="media!" sizes="100vw" /></div>
        <div class="absolute inset-0 -z-10 bg-black/55" aria-hidden="true" />
      </template>
      <div v-else class="absolute inset-0 -z-10 opacity-[.1]" aria-hidden="true"><DecorPattern :pattern="pattern === 'none' ? 'dots' : pattern" /></div>
      <div class="wrap vy-head flex min-h-[340px] flex-col items-center justify-center py-16 text-center sm:min-h-[440px]" :class="photoFull && 'text-white'">
        <p v-if="section.eyebrow || section.icon" class="vy-eyebrow mb-3 inline-flex items-center gap-2 opacity-90" v-bind="pv.field('eyebrow')"><StoreIcon :name="section.icon" class="h-4 w-4" />{{ section.eyebrow }}</p>
        <h2 :id="`s-${section.id}`" class="max-w-3xl font-heading text-3xl font-bold leading-tight !text-current sm:text-5xl" v-bind="pv.field('title')">{{ section.title }}</h2>
        <p v-if="section.subtitle" class="vy-sub mt-4 max-w-xl text-base opacity-90 sm:text-lg" v-bind="pv.field('subtitle')">{{ section.subtitle }}</p>
        <p v-if="section.body" class="vy-body mt-3 max-w-xl whitespace-pre-line opacity-85" v-bind="pv.field('body')">{{ section.body }}</p>
        <SectionButtons :section="section" :store="store" legacy-label="Ver productos" :legacy-trailing="ArrowRight" :on-photo="photoFull" class="mt-7 justify-center" />
      </div>
    </template>

    <!-- card -->
    <div v-else-if="variant === 'card'" class="wrap">
      <div class="vy-card relative isolate grid items-center overflow-hidden rounded-theme-lg md:grid-cols-5" :class="colorClass || boxClass">
        <div class="vy-head relative z-10 p-d4 sm:p-10 md:col-span-3">
          <p v-if="section.eyebrow || section.icon" class="vy-eyebrow mb-3 inline-flex items-center gap-2 text-primary-text" v-bind="pv.field('eyebrow')"><StoreIcon :name="section.icon" class="h-4 w-4" />{{ section.eyebrow }}</p>
          <h2 :id="`s-${section.id}`" class="font-heading text-2xl font-bold leading-tight sm:text-4xl" v-bind="pv.field('title')">{{ section.title }}</h2>
          <p v-if="section.subtitle" class="vy-sub mt-3 max-w-lg text-muted" v-bind="pv.field('subtitle')">{{ section.subtitle }}</p>
          <p v-if="section.body" class="vy-body mt-3 max-w-lg whitespace-pre-line text-muted" v-bind="pv.field('body')">{{ section.body }}</p>
          <SectionButtons :section="section" :store="store" legacy-label="Ver productos" :legacy-trailing="ArrowRight" class="mt-6" />
        </div>
        <div class="vy-img relative h-48 md:col-span-2 md:h-full md:min-h-[260px]" v-bind="pv.field('media')">
          <SectionMedia v-if="media" :src="media" sizes="(max-width: 768px) 100vw, 40vw" class="absolute inset-0" />
          <div v-else class="absolute inset-0" aria-hidden="true">
            <div class="absolute inset-0 opacity-[.14]"><DecorPattern :pattern="pattern === 'none' ? 'circles' : pattern" :scale="1.3" /></div>
            <div class="absolute -bottom-12 right-6 h-44 w-44 rounded-full bg-accent/80" />
            <div class="absolute right-24 top-6 h-20 w-20 rounded-full border-4 border-ink/20" />
          </div>
        </div>
      </div>
    </div>

    <!-- split / reverse -->
    <div v-else class="wrap grid items-center gap-8 py-d6 md:grid-cols-2 md:gap-14">
      <div class="vy-img relative aspect-[4/3] overflow-hidden rounded-theme-lg" :class="[variant === 'reverse' && 'md:order-2', !media && decorTone]" v-bind="pv.field('media')">
        <SectionMedia v-if="media" :src="media" sizes="(max-width: 768px) 100vw, 50vw" />
        <div v-else class="absolute inset-0" aria-hidden="true">
          <div class="absolute inset-0 opacity-[.14]"><DecorPattern :pattern="pattern === 'none' ? 'grid' : pattern" :scale="1.3" /></div>
          <div class="absolute -left-10 -top-10 h-48 w-48 rounded-full bg-accent/75" />
          <span class="absolute bottom-4 right-6 font-heading text-7xl font-bold opacity-90 sm:text-8xl">{{ initials(store.name) }}</span>
        </div>
      </div>
      <div class="vy-head" :class="variant === 'reverse' && 'md:order-1'">
        <p v-if="section.eyebrow || section.icon" class="vy-eyebrow mb-3 inline-flex items-center gap-2 text-primary-text" v-bind="pv.field('eyebrow')"><StoreIcon :name="section.icon" class="h-4 w-4" />{{ section.eyebrow }}</p>
        <h2 :id="`s-${section.id}`" class="font-heading text-3xl font-bold leading-tight sm:text-5xl" v-bind="pv.field('title')">{{ section.title }}</h2>
        <p v-if="section.subtitle" class="vy-sub mt-4 max-w-md text-base leading-relaxed text-muted sm:text-lg" v-bind="pv.field('subtitle')">{{ section.subtitle }}</p>
        <p v-if="section.body" class="vy-body mt-3 max-w-md whitespace-pre-line leading-relaxed text-muted" v-bind="pv.field('body')">{{ section.body }}</p>
        <SectionButtons :section="section" :store="store" legacy-label="Ver productos" :legacy-trailing="ArrowRight" class="mt-7" />
      </div>
    </div>
  </SectionShell>
</template>
