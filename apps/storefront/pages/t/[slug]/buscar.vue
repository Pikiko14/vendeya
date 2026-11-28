<script setup lang="ts">
const route = useRoute();
const store = useStoreInfo();
const initialQuery = typeof route.query.q === 'string' ? route.query.q.slice(0, 80) : '';
useSeoMeta({ title: 'Buscar', robots: 'noindex, follow' });
</script>

<template>
  <div v-if="store">
    <div class="wrap pt-d3">
      <h1 class="text-3xl font-bold">Buscar en {{ store.name }}</h1>
      <p class="mt-1 text-muted">Escribe lo que necesitas; entendemos errores de escritura y sinónimos.</p>
    </div>
    <ProductBrowser :store="store" :initial-query="initialQuery" sync-query autofocus title="Resultados" anchor="resultados" />
  </div>
</template>
