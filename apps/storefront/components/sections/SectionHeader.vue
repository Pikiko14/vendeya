<script setup lang="ts">
import type { Component } from 'vue';
import type { StoreInfo, StoreSection } from '~/types/api';

/**
 * Encabezado común de sección: eyebrow, título (con ícono), subtítulo, párrafo y botones.
 * Ícono: section.icon (null = ninguno; ausente = `iconFallback`). Todo es texto plano.
 */
const props = withDefaults(
  defineProps<{
    section: StoreSection;
    store?: StoreInfo | null;
    title: string;
    titleClass?: string;
    iconFallback?: Component | null;
    iconClass?: string;
    srOnlyTitle?: boolean;
  }>(),
  { store: null, titleClass: 'section-title', iconFallback: null, iconClass: 'h-6 w-6 text-primary-text', srOnlyTitle: false },
);
const pv = usePreviewAttrs();
const icon = computed<Component | null>(() => (props.section.icon === null ? null : (iconComponent(props.section.icon) ?? props.iconFallback)));
const hasButtons = computed(() => !!props.store && !!props.section.buttons?.length);
</script>

<template>
  <div class="vy-head">
    <p v-if="section.eyebrow" class="vy-eyebrow mb-2 text-primary-text" v-bind="pv.field('eyebrow')">{{ section.eyebrow }}</p>
    <h2 :id="`s-${section.id}`" :class="[srOnlyTitle ? 'sr-only' : titleClass, icon && !srOnlyTitle && 'flex items-center gap-2']" v-bind="pv.field('title')">
      <component :is="icon" v-if="icon && !srOnlyTitle" :class="iconClass" aria-hidden="true" />
      {{ title }}
    </h2>
    <p v-if="section.subtitle" class="vy-sub mt-1 text-muted" v-bind="pv.field('subtitle')">{{ section.subtitle }}</p>
    <p v-if="section.body" class="vy-body mt-2 max-w-2xl whitespace-pre-line text-muted" v-bind="pv.field('body')">{{ section.body }}</p>
    <SectionButtons v-if="hasButtons" :section="section" :store="store!" class="mt-4" />
    <slot />
  </div>
</template>
