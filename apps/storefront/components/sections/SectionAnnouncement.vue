<script setup lang="ts">
import { Sparkles } from 'lucide-vue-next';
import { sectionVariant } from '@vendeya/shared';
import type { StoreSection } from '~/types/api';

/** Barra delgada de anuncio sobre la cabecera. Variante 'accent': más llamativa, con ícono. */
const props = defineProps<{ section: StoreSection }>();
const variant = computed(() => sectionVariant(props.section));
</script>

<template>
  <SectionShell v-if="section.title" :section="section" as="div" fallback="primary" role="region" :label="`Anuncio: ${section.title}`">
    <div
      class="wrap flex min-h-[36px] items-center justify-center gap-2 py-1.5 text-center text-[13px] leading-snug"
      :class="variant === 'accent' ? 'font-bold uppercase tracking-[.14em] text-xs' : 'font-medium'"
    >
      <Sparkles v-if="variant === 'accent'" class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <p>
        {{ section.title }}<span v-if="section.subtitle" class="hidden opacity-80 sm:inline"> · {{ section.subtitle }}</span>
      </p>
      <Sparkles v-if="variant === 'accent'" class="hidden h-3.5 w-3.5 shrink-0 sm:block" aria-hidden="true" />
    </div>
  </SectionShell>
</template>
