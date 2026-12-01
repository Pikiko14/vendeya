<script setup lang="ts">
/**
 * Imagen o video (mp4/webm) subido por el comercio, siempre cubriendo su contenedor.
 * `srcMobile`: imagen alternativa para pantallas < 768 px (<picture> + <source media>).
 * `position`: punto focal ya validado (utils/hero.ts → focalPosition), para object-position.
 */
const props = withDefaults(defineProps<{ src: string; srcMobile?: string | null; alt?: string; eager?: boolean; sizes?: string; position?: string | null }>(), {
  srcMobile: null,
  alt: '',
  eager: false,
  sizes: '100vw',
  position: null,
});
const isVideo = computed(() => /\.(mp4|webm)(\?|$)/i.test(props.src));
const mobile = computed(() => (props.srcMobile && !/\.(mp4|webm)(\?|$)/i.test(props.srcMobile) ? props.srcMobile : null));
const posStyle = computed(() => (props.position && /^\d{1,3}% \d{1,3}%$/.test(props.position) ? { objectPosition: props.position } : undefined));
</script>

<template>
  <video v-if="isVideo" :src="src" class="h-full w-full object-cover" :style="posStyle" autoplay muted loop playsinline aria-hidden="true" />
  <picture v-else-if="mobile" class="contents">
    <source media="(max-width: 767px)" :srcset="mobile" />
    <img
      :src="src"
      :alt="alt"
      :sizes="sizes"
      class="h-full w-full object-cover"
      :style="posStyle"
      :loading="eager ? 'eager' : 'lazy'"
      :fetchpriority="eager ? 'high' : undefined"
      decoding="async"
    />
  </picture>
  <img
    v-else
    :src="src"
    :alt="alt"
    :sizes="sizes"
    class="h-full w-full object-cover"
    :style="posStyle"
    :loading="eager ? 'eager' : 'lazy'"
    :fetchpriority="eager ? 'high' : undefined"
    decoding="async"
  />
</template>
