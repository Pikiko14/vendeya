<script setup lang="ts">
import { ArrowRight, Flame, Sparkles, Trophy } from 'lucide-vue-next';
import { sectionVariant } from '@vendeya/shared';
import type { ProductList, StoreInfo, StoreSection } from '~/types/api';

/**
 * Destacados / Más vendidos / Ofertas (con cuenta regresiva). Se oculta si no hay productos.
 * Variantes: grid (cuadrícula), carousel (desplazamiento horizontal con botones),
 * showcase (un producto protagonista + otros más pequeños), bento (celdas de distintos tamaños con
 * foto a sangre) y rail (tarjetas grandes a sangre con scroll-snap, flechas y barra de progreso).
 */
const props = defineProps<{ section: StoreSection; store: StoreInfo }>();
const slug = useStoreSlug();
const { get } = useApi();
const theme = useStoreTheme();
const pv = usePreviewAttrs();
const kind = computed(() => props.section.type);
/** Productos elegidos (IA o comercio) en su orden; las ofertas siguen exigiendo precio de oferta vigente. */
const picked = computed(() => (props.section.productIds ?? []).slice(0, 12));
const query = computed(() => {
  if (picked.value.length) return { ids: picked.value.join(','), ...(kind.value === 'offers' ? { offers: true } : {}) };
  return kind.value === 'offers' ? { offers: true } : { featured: true };
});

const { data, status } = await useAsyncData(
  () => `hl:${slug.value}:${props.section.id}:${picked.value.join(',')}`,
  () => get<ProductList>(`/public/stores/${slug.value}/products`, { ...query.value, pageSize: 10 }),
  { default: () => null },
);
const items = computed(() => data.value?.items ?? []);
const ended = ref(false);
const title = computed(() => props.section.title || (kind.value === 'offers' ? 'Ofertas' : kind.value === 'bestsellers' ? 'Más vendidos' : 'Destacados'));
const icon = computed(() => (kind.value === 'offers' ? Flame : kind.value === 'bestsellers' ? Trophy : Sparkles));
const template = computed(() => theme.value.tokens.template);
const tokens = computed(() => theme.value.tokens);
// En mayorista las filas con cantidad rápida funcionan mejor que cualquier vitrina.
const variant = computed(() => (template.value === 'wholesale' ? 'grid' : sectionVariant(props.section)));
const cardTemplate = computed(() => (template.value === 'menu' ? 'grid' : template.value));
const ratio = (feature: boolean) => productImageRatio(cardTemplate.value, tokens.value.imageRatio, feature);
// Ofertas sin fondo definido conservan el fondo suave histórico.
const fallbackBg = computed(() => (kind.value === 'offers' && !props.section.background ? 'soft' : undefined));
const gridItems = computed(() => (template.value === 'wholesale' ? items.value.slice(0, 6) : items.value.slice(0, template.value === 'boutique' ? 5 : 10)));
const showcaseRest = computed(() => items.value.slice(1, 5));
const bentoItems = computed(() => items.value.slice(0, 8));
const railRatio = computed(() => (tokens.value.imageRatio === 'auto' ? '4/5' : ratio(true)));
// En la vista previa del editor la sección se muestra aunque no haya productos (con su texto "vacío").
const preview = useVyPreview();
const showEmpty = computed(() => preview.value && !items.value.length && status.value !== 'pending');
</script>

<template>
  <SectionShell v-if="(items.length || showEmpty) && !ended" :section="section" :fallback="fallbackBg" class="py-d4" :class="(section.background ?? fallbackBg ?? 'default') !== 'default' && 'py-d6'">
    <div class="wrap">
      <div class="vy-head mb-d2 flex flex-wrap items-end justify-between gap-3">
        <SectionHeader :section="section" :store="store" :title="title" :icon-fallback="icon" />
        <div v-if="kind === 'offers' && section.endsAt" class="rounded-full bg-accent px-4 py-2 text-on-accent shadow-sm">
          <CountdownTimer :ends-at="section.endsAt" :prefix="textOf(section, 'endsIn')" :ended-label="textOf(section, 'ended')" @done="ended = !preview" />
        </div>
        <a v-else href="#productos" class="inline-flex min-h-[44px] items-center gap-1 text-sm font-semibold text-primary-text hover:underline" v-bind="pv.field('texts.viewAll')">
          {{ textOf(section, 'viewAll') }} <ArrowRight class="h-4 w-4" aria-hidden="true" />
        </a>
      </div>

      <p v-if="showEmpty" class="rounded-theme-lg border border-dashed border-line px-6 py-10 text-center text-muted">{{ textOf(section, 'empty') || 'Pronto tendremos productos aquí' }}</p>

      <!-- Carrusel -->
      <template v-if="showEmpty" />
      <!-- Bento: un protagonista 2×2 y celdas combinadas sin huecos -->
      <ul
        v-else-if="variant === 'bento'"
        class="vy-bento grid auto-rows-[11.5rem] grid-cols-2 gap-3 sm:auto-rows-[14rem] sm:gap-4 md:auto-rows-[15.5rem] md:grid-cols-4"
      >
        <li v-for="(p, i) in bentoItems" :key="p.id" :class="bentoSpan(i, bentoItems.length)">
          <ProductTile
            :product="p"
            :size="bentoIsLarge(i, bentoItems.length) ? 'lg' : 'sm'"
            :eager="kind === 'featured' && i === 0"
            :sizes="bentoIsLarge(i, bentoItems.length) ? '(max-width: 768px) 100vw, 50vw' : '(max-width: 768px) 50vw, 25vw'"
          />
        </li>
      </ul>
      <template v-else-if="variant === 'rail'" />
      <ScrollRow v-else-if="variant === 'carousel'" :label="title">
        <li v-for="(p, i) in items" :key="p.id" class="shrink-0" :class="carouselItemClass(tokens.gridColumns)">
          <ProductCard :product="p" :template="cardTemplate" :card-style="tokens.cardStyle" :eager="kind === 'featured' && i < 2" :ratio="ratio(false)" class="h-full" />
        </li>
      </ScrollRow>

      <!-- Vitrina: un protagonista + 4 -->
      <div v-else-if="variant === 'showcase'" class="grid gap-3 sm:gap-5 lg:grid-cols-2">
        <ProductCard :product="items[0]!" :template="cardTemplate" :card-style="tokens.cardStyle" eager feature :ratio="ratio(true)" class="h-full" />
        <ul v-if="showcaseRest.length" class="grid grid-cols-2 content-start gap-3 sm:gap-5">
          <li v-for="p in showcaseRest" :key="p.id">
            <ProductCard :product="p" :template="cardTemplate" :card-style="tokens.cardStyle" :ratio="ratio(false)" class="h-full" />
          </li>
        </ul>
      </div>

      <!-- Cuadrícula -->
      <ProductCollection
        v-else
        :items="gridItems"
        :template="template"
        :card-style="tokens.cardStyle"
        :loading="status === 'pending'"
        :editorial="template === 'boutique' && kind === 'featured'"
        :eager-first="kind === 'featured' ? 2 : 0"
      />
    </div>
    <!-- Rail a sangre (fuera de .wrap para llegar a los bordes) -->
    <ProductRail v-if="variant === 'rail' && !showEmpty" :items="items" :label="title" :ratio="railRatio" :eager-first="kind === 'featured' ? 1 : 0" />
  </SectionShell>
</template>
