<script setup lang="ts">
import type { StoreSection } from '~/types/api';

/**
 * Envoltura común de las secciones: aplica el fondo elegido por el comercio.
 * 'soft' | 'primary' | 'accent' | 'dark' usan las clases .vy-bg-* que el motor de temas genera con
 * sectionPalette (contraste AA recalculado, también para el modo automático claro/oscuro); dentro
 * de ellas TODAS las variables de color cambian, así que textos, bordes y botones se adaptan solos.
 */
const props = withDefaults(
  defineProps<{ section: Pick<StoreSection, 'id' | 'type' | 'background'>; as?: string; fallback?: StoreSection['background']; labelledby?: string | false; label?: string }>(),
  { as: 'section', fallback: undefined, labelledby: undefined, label: undefined },
);
const bg = computed(() => props.section.background ?? props.fallback ?? 'default');
const bgClass = computed(() => sectionBgClass(bg.value));
const labelledBy = computed(() => (props.labelledby === false || props.label ? undefined : (props.labelledby ?? `s-${props.section.id}`)));
</script>

<template>
  <component
    :is="as"
    :class="bgClass"
    :data-section="section.type"
    :data-bg="bg"
    :aria-labelledby="as === 'section' ? labelledBy : undefined"
    :aria-label="label"
  >
    <slot :bg="bg" />
  </component>
</template>
