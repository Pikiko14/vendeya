<script setup lang="ts">
useSeoMeta({
  title: 'Catálogos VendeYa',
  description: 'Catálogos en línea de comercios colombianos: pide fácil y paga con Nequi, Bre-B o contraentrega.',
  robots: 'noindex, follow',
});
const siteUrl = useRuntimeConfig().public.siteUrl as string;
const siteHost = new URL(siteUrl).host;
</script>

<template>
  <main class="flex min-h-dvh flex-col items-center justify-center gap-5 px-6 text-center">
    <svg viewBox="0 0 64 64" class="h-14 w-14" aria-hidden="true"><rect width="64" height="64" rx="14" fill="#4f46e5" /><path d="M18 22l14 22 14-22" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" /></svg>
    <h1 class="text-3xl font-bold">Catálogos VendeYa</h1>
    <p class="max-w-md text-muted">Abre el enlace del catálogo que te compartió el comercio (por ejemplo <span class="font-mono">{{ siteHost }}/t/mi-tienda</span>).</p>
    <a :href="siteUrl" class="btn-primary">¿Tienes un negocio? Crea tu catálogo gratis</a>
  </main>
</template>
