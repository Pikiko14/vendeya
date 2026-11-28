<script setup lang="ts">
import { clearError, type NuxtError } from '#app';

const props = defineProps<{ error: NuxtError }>();
const notFound = computed(() => props.error.statusCode === 404);
useHead({ title: notFound.value ? 'No encontrado' : 'Error', meta: [{ name: 'robots', content: 'noindex' }] });
const home = () => clearError({ redirect: '/' });
const back = () => {
  if (window.history.length > 1) window.history.back();
  else home();
};
</script>

<template>
  <main class="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
    <p class="font-heading text-7xl font-bold text-primary-text">{{ error.statusCode || 500 }}</p>
    <h1 class="text-2xl font-bold">{{ notFound ? (error.statusMessage === 'Tienda no encontrada' ? 'Esta tienda no existe o no está disponible' : 'No encontramos esta página') : 'Algo salió mal' }}</h1>
    <p class="max-w-md text-muted">
      {{ notFound ? 'Revisa el enlace o vuelve al inicio del catálogo.' : 'Estamos teniendo problemas para cargar el catálogo. Intenta de nuevo en un momento.' }}
    </p>
    <div class="flex gap-2">
      <button type="button" class="btn-outline" @click="back">Volver</button>
      <button v-if="!notFound" type="button" class="btn-primary" @click="clearError()">Reintentar</button>
    </div>
  </main>
</template>
