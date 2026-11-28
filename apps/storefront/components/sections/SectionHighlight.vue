<script setup lang="ts">
import { ArrowRight, Flame, Sparkles, Trophy } from 'lucide-vue-next';
import type { ProductList, StoreInfo, StoreSection } from '~/types/api';

/** Destacados / Más vendidos / Ofertas (con cuenta regresiva). Se oculta si no hay productos. */
const props = defineProps<{ section: StoreSection; store: StoreInfo }>();
const slug = useStoreSlug();
const { get } = useApi();
const theme = useStoreTheme();
const kind = computed(() => props.section.type);
const query = computed(() => (kind.value === 'offers' ? { offers: true } : { featured: true }));

const { data, status } = await useAsyncData(
  () => `hl:${slug.value}:${props.section.id}`,
  () => get<ProductList>(`/public/stores/${slug.value}/products`, { ...query.value, pageSize: 10 }),
  { default: () => null },
);
const items = computed(() => data.value?.items ?? []);
const ended = ref(false);
const title = computed(() => props.section.title || (kind.value === 'offers' ? 'Ofertas' : kind.value === 'bestsellers' ? 'Más vendidos' : 'Destacados'));
const icon = computed(() => (kind.value === 'offers' ? Flame : kind.value === 'bestsellers' ? Trophy : Sparkles));
const template = computed(() => theme.value.tokens.template);
</script>

<template>
  <section v-if="items.length && !ended" class="py-d4" :class="kind === 'offers' && 'bg-primary-soft/60'" :aria-labelledby="`s-${section.id}`">
    <div class="wrap">
      <div class="mb-d2 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 :id="`s-${section.id}`" class="section-title flex items-center gap-2">
            <component :is="icon" class="h-6 w-6 text-primary-text" aria-hidden="true" />
            {{ title }}
          </h2>
          <p v-if="section.subtitle" class="mt-1 text-muted">{{ section.subtitle }}</p>
        </div>
        <div v-if="kind === 'offers' && section.endsAt" class="rounded-full bg-accent px-4 py-2 text-on-accent shadow-sm">
          <CountdownTimer :ends-at="section.endsAt" @done="ended = true" />
        </div>
        <a v-else href="#productos" class="inline-flex items-center gap-1 text-sm font-semibold text-primary-text hover:underline">
          Ver todo <ArrowRight class="h-4 w-4" aria-hidden="true" />
        </a>
      </div>
      <ProductCollection
        :items="template === 'wholesale' ? items.slice(0, 6) : items.slice(0, template === 'boutique' ? 5 : 10)"
        :template="template"
        :card-style="theme.tokens.cardStyle"
        :loading="status === 'pending'"
        :editorial="template === 'boutique' && kind === 'featured'"
        :eager-first="kind === 'featured' ? 2 : 0"
      />
    </div>
  </section>
</template>
