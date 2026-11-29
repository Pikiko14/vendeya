<script setup lang="ts">
import { Search, X, Loader2, PackageSearch } from 'lucide-vue-next';
import type { ProductCard, ProductList, StoreInfo, StoreSection } from '~/types/api';

/**
 * Catálogo con búsqueda instantánea (debounce, tolerante a errores en el servidor),
 * chips de filtro (categorías / ofertas) y "Ver más". En la plantilla Menú, sin filtros,
 * agrupa por categoría con navegación fija.
 */
const props = withDefaults(
  defineProps<{
    store: StoreInfo;
    category?: string;
    initialQuery?: string;
    syncQuery?: boolean;
    title?: string;
    subtitle?: string;
    showChips?: boolean;
    autofocus?: boolean;
    anchor?: string;
    /** Sección "products" que se está dibujando (textos, eyebrow, párrafo, ícono, botones). */
    section?: StoreSection | null;
  }>(),
  { category: '', initialQuery: '', syncQuery: false, title: '', subtitle: '', showChips: true, autofocus: false, anchor: 'productos', section: null },
);

const slug = useStoreSlug();
const { get } = useApi();
const theme = useStoreTheme();
const route = useRoute();
const router = useRouter();
const template = computed(() => theme.value.tokens.template);
const pageSize = computed(() => (template.value === 'menu' ? 60 : template.value === 'wholesale' ? 40 : 24));

const q = ref(props.initialQuery);
const activeQ = ref(props.initialQuery);
const activeCategory = ref(props.category);
const offers = ref(false);
const items = ref<ProductCard[]>([]);
const total = ref(0);
const page = ref(1);
const pages = ref(1);
const loading = ref(false);
const loadingMore = ref(false);
const failed = ref(false);
const searchInput = ref<HTMLInputElement | null>(null);
const uid = useId();
const pv = usePreviewAttrs();
/** Textos editables: los de esta sección o, en búsqueda/categoría, los de la sección de productos del inicio. */
const textSection = computed<StoreSection>(() => props.section ?? props.store.sections.find((s) => s.type === 'products') ?? { id: 'products', type: 'products' });
const t = (key: string) => textOf(textSection.value, key);
const placeholder = computed(() => textSection.value.texts?.searchPlaceholder || (template.value === 'menu' ? 'Busca un plato o bebida…' : t('searchPlaceholder')));
const headIcon = computed(() => (props.section?.icon ? iconComponent(props.section.icon) : null));

const params = (p: number) => ({ q: activeQ.value.trim() || undefined, category: activeCategory.value || undefined, offers: offers.value || undefined, page: p, pageSize: pageSize.value });

const { data: initial } = await useAsyncData(
  () => `pb:${slug.value}:${props.category}:${props.initialQuery}:${pageSize.value}`,
  () => get<ProductList>(`/public/stores/${slug.value}/products`, params(1)),
  { default: () => null },
);
const apply = (list: ProductList | null, append = false) => {
  if (!list) return;
  items.value = append ? [...items.value, ...list.items.filter((i) => !items.value.some((x) => x.id === i.id))] : list.items;
  total.value = list.total;
  page.value = list.page;
  pages.value = list.pages;
};
apply(initial.value);

let seq = 0;
async function load(append = false) {
  const my = ++seq;
  append ? (loadingMore.value = true) : (loading.value = true);
  failed.value = false;
  try {
    const list = await get<ProductList>(`/public/stores/${slug.value}/products`, params(append ? page.value + 1 : 1));
    if (my === seq) apply(list, append);
  } catch {
    if (my === seq) failed.value = true;
  } finally {
    if (my === seq) {
      loading.value = false;
      loadingMore.value = false;
    }
  }
}

let debounce: ReturnType<typeof setTimeout> | undefined;
watch(q, (v) => {
  clearTimeout(debounce);
  debounce = setTimeout(() => {
    if (v.trim() === activeQ.value.trim()) return;
    activeQ.value = v.slice(0, 80);
    if (props.syncQuery) router.replace({ query: { ...route.query, q: activeQ.value.trim() || undefined } });
    load();
  }, 300);
});
onBeforeUnmount(() => clearTimeout(debounce));

function toggleCategory(c: string) {
  activeCategory.value = activeCategory.value === c ? props.category : c;
  load();
}
function toggleOffers() {
  offers.value = !offers.value;
  load();
}
function clearSearch() {
  q.value = '';
  searchInput.value?.focus();
}

onMounted(() => {
  if (props.autofocus) searchInput.value?.focus();
});

const chips = computed(() => (props.category ? props.store.categories.filter((c) => c.parentId && props.store.categories.find((p) => p.id === c.parentId)?.slug === props.category) : props.store.categories.filter((c) => !c.parentId)));
const filtering = computed(() => !!activeQ.value.trim() || activeCategory.value !== props.category || offers.value);

/** Menú: agrupar por categoría (en el orden de la tienda) cuando no hay filtros. */
const groups = computed(() => {
  if (template.value !== 'menu' || filtering.value || props.category) return null;
  const byId = new Map<string, ProductCard[]>();
  for (const p of items.value) {
    const key = p.categoryId ?? '_';
    byId.set(key, [...(byId.get(key) ?? []), p]);
  }
  const out = props.store.categories.filter((c) => byId.has(c.id)).map((c) => ({ id: c.id, slug: c.slug, name: c.name, items: byId.get(c.id)! }));
  if (byId.has('_')) out.push({ id: '_', slug: 'otros', name: 'Otros', items: byId.get('_')! });
  return out.length > 1 ? out : null;
});

const resultText = computed(() => {
  if (loading.value) return 'Buscando…';
  if (!filtering.value) return '';
  return total.value === 1 ? '1 producto encontrado' : `${total.value} productos encontrados`;
});
</script>

<template>
  <section :id="anchor" class="wrap scroll-mt-20 py-d4" :aria-labelledby="`${uid}-title`">
    <div class="vy-head mb-d2 flex flex-wrap items-end justify-between gap-3">
      <div class="vy-head">
        <p v-if="section?.eyebrow" class="vy-eyebrow mb-2 text-primary-text" v-bind="pv.field('eyebrow')">{{ section.eyebrow }}</p>
        <h2 :id="`${uid}-title`" class="section-title" :class="headIcon && 'flex items-center gap-2'" v-bind="pv.field('title')">
          <component :is="headIcon" v-if="headIcon" class="h-6 w-6 text-primary-text" aria-hidden="true" />
          {{ title || (template === 'menu' ? 'Nuestro menú' : 'Todos los productos') }}
        </h2>
        <p v-if="subtitle" class="vy-sub mt-1 text-muted" v-bind="pv.field('subtitle')">{{ subtitle }}</p>
        <p v-if="section?.body" class="vy-body mt-2 max-w-2xl whitespace-pre-line text-muted" v-bind="pv.field('body')">{{ section.body }}</p>
        <SectionButtons v-if="section?.buttons?.length" :section="section" :store="store" class="mt-4" />
      </div>
    </div>

    <div class="sticky top-[60px] z-20 -mx-4 mb-d2 space-y-2 bg-bg/90 px-4 py-2 backdrop-blur-md sm:mx-0 sm:rounded-theme sm:px-0">
      <form role="search" class="relative" @submit.prevent="activeQ = q; load()">
        <label :for="`${uid}-q`" class="sr-only">Buscar productos</label>
        <Search class="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" aria-hidden="true" />
        <input
          :id="`${uid}-q`"
          ref="searchInput"
          v-model="q"
          type="search"
          enterkeyhint="search"
          autocomplete="off"
          maxlength="80"
          :placeholder="placeholder"
          class="input !rounded-full !pl-11 !pr-11"
        />
        <Loader2 v-if="loading" class="absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted" aria-hidden="true" />
        <button v-else-if="q" type="button" class="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-muted hover:bg-ink/5" aria-label="Limpiar búsqueda" @click="clearSearch">
          <X class="h-4 w-4" aria-hidden="true" />
        </button>
      </form>
      <div v-if="showChips && (chips.length || true)" class="no-scrollbar flex gap-2 overflow-x-auto pb-0.5" role="group" aria-label="Filtros">
        <template v-if="groups">
          <a v-for="g in groups" :key="g.id" :href="`#cat-${g.slug}`" class="chip">{{ g.name }}</a>
        </template>
        <template v-else>
          <button v-if="!category" type="button" class="chip" :aria-pressed="!activeCategory && !offers" @click="activeCategory = ''; offers = false; load()">{{ t('allFilter') }}</button>
          <button v-for="c in chips" :key="c.id" type="button" class="chip" :aria-pressed="activeCategory === c.slug" @click="toggleCategory(c.slug)">{{ c.name }}</button>
          <button type="button" class="chip" :aria-pressed="offers" @click="toggleOffers">🔥 Ofertas</button>
        </template>
      </div>
    </div>

    <p class="sr-only" aria-live="polite">{{ resultText }}</p>
    <p v-if="filtering && !loading" class="mb-3 text-sm text-muted" aria-hidden="true">{{ resultText }}</p>

    <div v-if="groups" class="space-y-d4">
      <div v-for="g in groups" :id="`cat-${g.slug}`" :key="g.id" class="scroll-mt-40">
        <h3 class="mb-3 flex items-center gap-3 font-heading text-xl font-bold">
          {{ g.name }}
          <span class="h-px flex-1 bg-line" aria-hidden="true" />
        </h3>
        <ProductCollection :items="g.items" :template="template" :card-style="theme.tokens.cardStyle" />
      </div>
    </div>
    <ProductCollection v-else :items="items" :template="template" :card-style="theme.tokens.cardStyle" :loading="loading">
      <template #empty>
        <div class="flex flex-col items-center gap-3 rounded-theme-lg border border-dashed border-line px-6 py-14 text-center">
          <PackageSearch class="h-10 w-10 text-muted" aria-hidden="true" />
          <p class="font-semibold">{{ failed ? 'No pudimos cargar los productos' : filtering ? t('empty') : 'Aún no hay productos publicados' }}</p>
          <p class="max-w-sm text-sm text-muted">{{ failed ? 'Revisa tu conexión e intenta de nuevo.' : filtering ? 'Prueba con otra palabra o quita los filtros.' : 'Vuelve pronto o escríbenos por WhatsApp.' }}</p>
          <button v-if="failed" type="button" class="btn-outline" @click="load()">Reintentar</button>
          <button v-else-if="filtering" type="button" class="btn-outline" @click="q = ''; activeQ = ''; activeCategory = category; offers = false; load()">Quitar filtros</button>
        </div>
      </template>
    </ProductCollection>

    <div v-if="page < pages && !groups" class="mt-d4 flex justify-center">
      <button type="button" class="btn-outline min-w-[200px]" :disabled="loadingMore" @click="load(true)">
        <Loader2 v-if="loadingMore" class="h-4 w-4 animate-spin" aria-hidden="true" />
        {{ t('loadMore') }}
      </button>
    </div>
  </section>
</template>
