<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { categoryBlurStyle, categoryImage, categoryImgAttrs } from '~/utils/category-media';

/**
 * Imagen de una categoría con blur-up (data URL de fondo → fade-in), srcset 480w/800w, dimensiones
 * declaradas (sin CLS) y carga diferida. Sin imagen (o si falla) muestra el slot: el estilo actual
 * de la variante (iniciales/color), dentro del MISMO contenedor para que los conjuntos mixtos se alineen.
 * La imagen es decorativa (alt="") porque el nombre de la categoría siempre es visible al lado.
 * Importaciones explícitas (no auto-imports) para poder renderizarlo en las pruebas unitarias.
 */
const props = withDefaults(
  defineProps<{
    category: { imageUrl?: string | null; imageThumbUrl?: string | null; imageBlur?: string | null };
    /** false = solo el respaldo (showImages: false). */
    show?: boolean;
    shape?: string;
    sizes: string;
    eager?: boolean;
    /** Clases extra del <img> (p. ej. zoom al pasar el cursor). */
    imgClass?: string;
  }>(),
  { show: true, shape: 'circle', eager: false, imgClass: '' },
);

const failed = ref(false);
const loaded = ref(false);
const img = ref<HTMLImageElement | null>(null);
const view = computed(() => (props.show && !failed.value ? categoryImage(props.category) : null));
const attrs = computed(() => (view.value ? categoryImgAttrs(view.value, { shape: props.shape, sizes: props.sizes, eager: props.eager }) : {}));
const style = computed(() => categoryBlurStyle(view.value));
watch(() => props.category, () => {
  failed.value = false;
  loaded.value = false;
});
onMounted(() => {
  if (img.value?.complete && img.value.naturalWidth > 0) loaded.value = true;
});
</script>

<template>
  <span class="relative block overflow-hidden" :style="style" :data-cat-image="view ? '' : undefined">
    <img
      v-if="view"
      ref="img"
      v-bind="attrs"
      class="absolute inset-0 h-full w-full object-cover transition-[opacity,transform] duration-500"
      :class="[loaded ? 'opacity-100' : 'opacity-0', imgClass]"
      @load="loaded = true"
      @error="failed = true"
    />
    <slot v-else />
  </span>
</template>
