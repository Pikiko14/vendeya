<script setup lang="ts">
import { HEADER_STYLES, type HeaderOptions, type Palette, type ThemeTokens } from '@vendeya/shared';
import { cn } from '@/lib/utils';
import { HEADER_DESCRIPTIONS, HEADER_LABELS } from './api';
import HeaderSample from './HeaderSample.vue';

/** Selector del estilo de cabecera con una muestra diminuta de cada opción. */
const model = defineModel<ThemeTokens['headerStyle']>({ required: true });
defineProps<{ palette: Palette; label?: string; header?: HeaderOptions }>();
</script>

<template>
  <fieldset>
    <legend class="mb-1.5 text-[13px] font-medium text-fg">{{ label ?? 'Estilo de la cabecera' }}</legend>
    <div class="grid grid-cols-3 gap-1.5" role="radiogroup" :aria-label="label ?? 'Estilo de la cabecera'">
      <button
        v-for="h in HEADER_STYLES"
        :key="h"
        type="button"
        role="radio"
        :aria-checked="model === h"
        :title="HEADER_DESCRIPTIONS[h]"
        :class="cn('flex min-w-0 flex-col items-center gap-1 rounded-lg border p-1.5 text-[11px] transition-colors', model === h ? 'border-primary bg-primary/10 text-primary' : 'border-border text-fg-muted hover:bg-muted')"
        @click="model = h"
      >
        <HeaderSample :header-style="h" :palette="palette" :header="header" />
        <span class="w-full truncate text-center">{{ HEADER_LABELS[h] }}</span>
      </button>
    </div>
    <p class="mt-1.5 text-xs text-fg-muted">{{ HEADER_DESCRIPTIONS[model] }}</p>
  </fieldset>
</template>
