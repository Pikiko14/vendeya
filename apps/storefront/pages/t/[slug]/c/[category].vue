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
      <h1 class="mt-2 text-3xl font-bold sm:text-4xl">{{ category.name }}</h1>
    </div>
    <ProductBrowser :key="categorySlug" :store="store" :category="categorySlug" :title="`Productos en ${category.name}`" />
  </div>
</template>
