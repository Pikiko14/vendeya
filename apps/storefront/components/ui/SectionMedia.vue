<script setup lang="ts">
/** Imagen o video (mp4/webm) subido por el comercio, siempre cubriendo su contenedor. */
const props = withDefaults(defineProps<{ src: string; alt?: string; eager?: boolean; sizes?: string }>(), { alt: '', eager: false, sizes: '100vw' });
const isVideo = computed(() => /\.(mp4|webm)(\?|$)/i.test(props.src));
</script>

<template>
  <video v-if="isVideo" :src="src" class="h-full w-full object-cover" autoplay muted loop playsinline aria-hidden="true" />
  <img
    v-else
    :src="src"
    :alt="alt"
    :sizes="sizes"
    class="h-full w-full object-cover"
    :loading="eager ? 'eager' : 'lazy'"
    :fetchpriority="eager ? 'high' : undefined"
    decoding="async"
  />
</template>
