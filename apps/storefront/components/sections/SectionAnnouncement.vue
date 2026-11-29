<script setup lang="ts">
import { Sparkles } from 'lucide-vue-next';
import { sectionVariant } from '@vendeya/shared';
import type { StoreInfo, StoreSection } from '~/types/api';

/**
 * Barra delgada de anuncio sobre la cabecera. Variante 'accent': más llamativa, con ícono.
 * section.icon: ícono propio (null = sin ícono; ausente = el de la variante).
 */
const props = defineProps<{ section: StoreSection; store: StoreInfo }>();
const variant = computed(() => sectionVariant(props.section));
const pv = usePreviewAttrs();
/** undefined → comportamiento histórico (destellos solo en 'accent'); null → ninguno. */
const icon = computed(() => (props.section.icon === undefined ? (variant.value === 'accent' ? 'sparkles' : null) : props.section.icon));
</script>

<template>
  <SectionShell v-if="section.title" :section="section" as="div" fallback="primary" role="region" :label="`Anuncio: ${section.title}`">
    <div
      class="wrap vy-head flex min-h-[36px] items-center justify-center gap-2 py-1.5 text-center text-[13px] leading-snug"
      :class="variant === 'accent' ? 'font-bold uppercase tracking-[.14em] text-xs' : 'font-medium'"
    >
      <StoreIcon :name="icon" :fallback="null" class="h-3.5 w-3.5 shrink-0" />
      <p>
        <span v-if="section.eyebrow" class="mr-1.5 font-bold" v-bind="pv.field('eyebrow')">{{ section.eyebrow }}</span>
        <span v-bind="pv.field('title')">{{ section.title }}</span><span v-if="section.subtitle" class="hidden opacity-80 sm:inline" v-bind="pv.field('subtitle')"> · {{ section.subtitle }}</span>
      </p>
      <Sparkles v-if="variant === 'accent' && icon === 'sparkles'" class="hidden h-3.5 w-3.5 shrink-0 sm:block" aria-hidden="true" />
      <SectionButtons v-if="section.buttons?.length" :section="section" :store="store" class="ml-2 hidden !gap-2 sm:flex [&_.btn]:!min-h-[30px] [&_.btn]:!px-3 [&_.btn]:!py-1 [&_.btn]:text-xs" />
    </div>
  </SectionShell>
</template>
