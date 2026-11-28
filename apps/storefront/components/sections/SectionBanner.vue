<script setup lang="ts">
import { ArrowRight } from 'lucide-vue-next';
import { sectionVariant } from '@vendeya/shared';
import { initials } from '~/utils/availability';
import type { StoreInfo, StoreSection } from '~/types/api';

/**
 * Banner promocional. Variantes: split / reverse (imagen + texto), full (imagen de fondo con
 * velo oscuro), card (bloque encuadrado). Sin imagen se dibuja una composición con el patrón
 * del tema. El botón lleva al listado de productos.
 */
const props = defineProps<{ section: StoreSection; store: StoreInfo }>();
const theme = useStoreTheme();
const variant = computed(() => sectionVariant(props.section));
const pattern = computed(() => theme.value.tokens.pattern);
const media = computed(() => props.section.mediaUrl || null);
const bg = computed(() => props.section.background ?? 'soft');
const photoFull = computed(() => variant.value === 'full' && !!media.value);
// En 'card' el color va en la caja; la franja exterior queda con el fondo de la página.
const shellSection = computed(() => ({ ...props.section, background: variant.value === 'card' ? ('default' as const) : photoFull.value ? ('dark' as const) : bg.value }));
const boxClass = computed(() => sectionBgClass(bg.value === 'default' ? 'soft' : bg.value));
const decorTone = computed(() => sectionBgClass(bg.value === 'primary' ? 'dark' : 'primary'));
const cta = computed(() => props.section.ctaLabel || 'Ver productos');
const has = computed(() => !!(props.section.title || props.section.subtitle));
</script>

<template>
  <SectionShell v-if="has" :section="shellSection" class="relative isolate overflow-hidden" :class="variant === 'card' ? 'py-d4' : ''" :data-variant="variant">
    <!-- full -->
    <template v-if="variant === 'full'">
      <template v-if="photoFull">
        <div class="absolute inset-0 -z-10"><SectionMedia :src="media!" sizes="100vw" /></div>
        <div class="absolute inset-0 -z-10 bg-black/55" aria-hidden="true" />
      </template>
      <div v-else class="absolute inset-0 -z-10 opacity-[.1]" aria-hidden="true"><DecorPattern :pattern="pattern === 'none' ? 'dots' : pattern" /></div>
      <div class="wrap flex min-h-[340px] flex-col items-center justify-center py-16 text-center sm:min-h-[440px]" :class="photoFull && 'text-white'">
        <h2 :id="`s-${section.id}`" class="max-w-3xl font-heading text-3xl font-bold leading-tight !text-current sm:text-5xl">{{ section.title }}</h2>
        <p v-if="section.subtitle" class="mt-4 max-w-xl text-base opacity-90 sm:text-lg">{{ section.subtitle }}</p>
        <a href="#productos" class="btn btn-primary mt-7" :class="photoFull && 'vy-on-photo'">{{ cta }} <ArrowRight class="h-4 w-4" aria-hidden="true" /></a>
      </div>
    </template>

    <!-- card -->
    <div v-else-if="variant === 'card'" class="wrap">
      <div class="relative isolate grid items-center overflow-hidden rounded-theme-lg md:grid-cols-5" :class="boxClass">
        <div class="relative z-10 p-d4 sm:p-10 md:col-span-3">
          <h2 :id="`s-${section.id}`" class="font-heading text-2xl font-bold leading-tight sm:text-4xl">{{ section.title }}</h2>
          <p v-if="section.subtitle" class="mt-3 max-w-lg text-muted">{{ section.subtitle }}</p>
          <a href="#productos" class="btn btn-primary mt-6">{{ cta }} <ArrowRight class="h-4 w-4" aria-hidden="true" /></a>
        </div>
        <div class="relative h-48 md:col-span-2 md:h-full md:min-h-[260px]">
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
      <div class="relative aspect-[4/3] overflow-hidden rounded-theme-lg" :class="[variant === 'reverse' && 'md:order-2', !media && decorTone]">
        <SectionMedia v-if="media" :src="media" sizes="(max-width: 768px) 100vw, 50vw" />
        <div v-else class="absolute inset-0" aria-hidden="true">
          <div class="absolute inset-0 opacity-[.14]"><DecorPattern :pattern="pattern === 'none' ? 'grid' : pattern" :scale="1.3" /></div>
          <div class="absolute -left-10 -top-10 h-48 w-48 rounded-full bg-accent/75" />
          <span class="absolute bottom-4 right-6 font-heading text-7xl font-bold opacity-90 sm:text-8xl">{{ initials(store.name) }}</span>
        </div>
      </div>
      <div :class="variant === 'reverse' && 'md:order-1'">
        <h2 :id="`s-${section.id}`" class="font-heading text-3xl font-bold leading-tight sm:text-5xl">{{ section.title }}</h2>
        <p v-if="section.subtitle" class="mt-4 max-w-md text-base leading-relaxed text-muted sm:text-lg">{{ section.subtitle }}</p>
        <a href="#productos" class="btn btn-primary mt-7">{{ cta }} <ArrowRight class="h-4 w-4" aria-hidden="true" /></a>
      </div>
    </div>
  </SectionShell>
</template>

<style scoped>
.vy-on-photo {
  background-color: #fff !important;
  color: #111827 !important;
  box-shadow: none !important;
}
</style>
