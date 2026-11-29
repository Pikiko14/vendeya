<script setup lang="ts">
import type { StoreSection } from '~/types/api';

/**
 * Envoltura común de las secciones.
 *  - Fondo predefinido: 'soft' | 'primary' | 'accent' | 'dark' usan las clases .vy-bg-* que el motor
 *    de temas genera con sectionPalette (contraste AA, también en modo automático).
 *  - Estilo propio (section.style): clases vy-s-{id} (forma, espaciado, ancho, columnas,
 *    componentes) y vy-sc-{id} (colores con paleta AA derivada); el CSS lo genera
 *    utils/section-style.ts y lo inserta el layout de la tienda. Con colors="inner" los colores
 *    no van en la franja sino en la caja interior (variantes "tarjeta"), vía el slot `colorClass`.
 *  - Visibilidad por dispositivo y alineación (data-align).
 *  - Vista previa del editor: data-vy-section / data-vy-label para seleccionar la sección.
 */
const props = withDefaults(
  defineProps<{
    section: Pick<StoreSection, 'id' | 'type' | 'background' | 'style'>;
    as?: string;
    fallback?: StoreSection['background'];
    labelledby?: string | false;
    label?: string;
    colors?: 'shell' | 'inner';
  }>(),
  { as: 'section', fallback: undefined, labelledby: undefined, label: undefined, colors: 'shell' },
);

const SECTION_LABELS: Record<string, string> = {
  hero: 'Portada',
  announcement: 'Anuncio',
  featured: 'Destacados',
  categories: 'Categorías',
  offers: 'Ofertas',
  bestsellers: 'Más vendidos',
  banner: 'Banner',
  benefits: 'Beneficios',
  gallery: 'Galería',
  brands: 'Marcas',
  testimonials: 'Testimonios',
  whatsapp: 'WhatsApp',
  info: 'Información',
  faq: 'Preguntas frecuentes',
  products: 'Productos',
};

const preview = useVyPreview();
const bg = computed(() => props.section.background ?? props.fallback ?? 'default');
const custom = computed(() => !!props.section.style?.bg);
const colorClass = computed(() => sectionColorClass(props.section.id));
const classes = computed(() => [
  'vy-shell',
  // Con colores propios en la franja, la clase de fondo predefinido sobra (la propia gana igual).
  custom.value && props.colors === 'shell' ? '' : sectionBgClass(bg.value),
  sectionClass(props.section.id),
  custom.value && props.colors === 'shell' ? colorClass.value : '',
  sectionVisibilityClass(props.section.style),
]);
const align = computed(() => (props.section.style?.align === 'center' || props.section.style?.align === 'left' ? props.section.style.align : undefined));
const labelledBy = computed(() => (props.labelledby === false || props.label ? undefined : (props.labelledby ?? `s-${props.section.id}`)));
</script>

<template>
  <component
    :is="as"
    :class="classes"
    :data-section="section.type"
    :data-bg="custom ? 'custom' : bg"
    :data-align="align"
    :data-vy-section="preview ? section.id : undefined"
    :data-vy-label="preview ? (SECTION_LABELS[section.type] ?? section.type) : undefined"
    :aria-labelledby="as === 'section' ? labelledBy : undefined"
    :aria-label="label"
  >
    <slot :bg="bg" :custom="custom" :color-class="custom && colors === 'inner' ? colorClass : ''" />
  </component>
</template>
