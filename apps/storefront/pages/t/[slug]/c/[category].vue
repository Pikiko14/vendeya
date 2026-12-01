<script setup lang="ts">
import { ChevronLeft } from 'lucide-vue-next';

const route = useRoute();
const store = useStoreInfo();
const { to } = useStoreLinks();
const categorySlug = computed(() => String(route.params.category ?? ''));
const category = computed(() => store.value?.categories.find((c) => c.slug === categorySlug.value));
if (!category.value) throw createError({ statusCode: 404, statusMessage: 'Categoría no encontrada', fatal: true });
const parent = computed(() => store.value?.categories.find((c) => c.id === category.value?.parentId));
const canonical = useCanonical(`/c/${categorySlug.value}`);

const title = category.value.name;
const description = `${category.value.name} en ${store.value!.name}. Mira precios y pide en línea.`;
useSeoMeta({ title, description, ogTitle: `${title} · ${store.value!.name}`, ogDescription: description, ogUrl: () => canonical.value, twitterCard: 'summary' });
useHead({ link: [{ rel: 'canonical', href: () => canonical.value }] });
/** Imagen de la categoría (si tiene): encabezado tipo banner; sin imagen, el título de siempre. */
const hasImage = computed(() => !!categoryImage(category.value));
</script>

<template>
  <div v-if="store && category">
    <div class="wrap pt-d3">
      <nav aria-label="Ruta de navegación" class="text-sm text-muted">
        <ol class="flex flex-wrap items-center gap-1">
          <li><NuxtLink :to="to('')" class="inline-flex items-center gap-1 hover:text-ink"><ChevronLeft class="h-4 w-4" aria-hidden="true" />Inicio</NuxtLink></li>
          <li v-if="parent" aria-hidden="true">/</li>
          <li v-if="parent"><NuxtLink :to="to(`/c/${parent.slug}`)" class="hover:text-ink">{{ parent.name }}</NuxtLink></li>
        </ol>
      </nav>
      <div
        v-if="hasImage"
        class="mt-3 grid overflow-hidden rounded-theme-lg border border-line bg-surface sm:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:grid-cols-[minmax(0,1fr)_minmax(0,30rem)]"
        data-cat-header
      >
        <div class="order-2 flex flex-col justify-center p-5 sm:order-1 sm:p-8">
          <h1 class="text-3xl font-bold sm:text-4xl lg:text-5xl">{{ category.name }}</h1>
          <p class="mt-2 text-sm text-muted">{{ store.name }}</p>
        </div>
        <CategoryThumb
          :category="category"
          shape="card"
          eager
          sizes="(min-width: 1024px) 480px, (min-width: 640px) 352px, 100vw"
          class="order-1 aspect-[16/9] w-full sm:order-2 sm:aspect-auto sm:min-h-[200px] lg:min-h-[260px]"
        />
      </div>
      <h1 v-else class="mt-2 text-3xl font-bold sm:text-4xl">{{ category.name }}</h1>
    </div>
    <ProductBrowser :key="categorySlug" :store="store" :category="categorySlug" :title="`Productos en ${category.name}`" />
  </div>
</template>
