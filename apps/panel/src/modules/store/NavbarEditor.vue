<script setup lang="ts">
import { HEADER_CTAS, HEADER_HEIGHTS, HEADER_LAYOUTS, HEADER_SEARCH, HEADER_SURFACES, LOGO_SIZES, NAV_STYLES, type HeaderOptions, type Palette, type ThemeTokens } from '@vendeya/shared';
import { RotateCcw } from 'lucide-vue-next';
import { computed } from 'vue';
import Input from '@/components/ui/Input.vue';
import Switch from '@/components/ui/Switch.vue';
import { cn } from '@/lib/utils';
import HeaderSample from './HeaderSample.vue';
import {
  HEADER_CTA_DEFAULTS,
  HEADER_CTA_LABELS,
  HEADER_HEIGHT_LABELS,
  HEADER_LAYOUT_DESCRIPTIONS,
  HEADER_LAYOUT_LABELS,
  HEADER_SEARCH_LABELS,
  HEADER_SURFACE_LABELS,
  headerCustomized,
  headerFieldChanged,
  LOGO_SIZE_LABELS,
  NAV_STYLE_LABELS,
  resetHeader,
  resetHeaderField,
  resolveHeader,
  setHeaderField,
  surfaceContrast,
  surfaceCss,
} from './navbar';
import Segmented from './Segmented.vue';

/** Editor del navbar (distribución, fondo, tamaño, menú, buscador, botón y comportamiento). */
const props = defineProps<{ tokens: ThemeTokens; palette: Palette; errors?: Record<string, string> }>();
const t = computed(() => props.tokens);
const h = computed(() => resolveHeader(t.value));
const dark = computed(() => t.value.mode === 'dark');
const set = <K extends keyof HeaderOptions>(k: K, v: HeaderOptions[K] | undefined) => setHeaderField(t.value, k, v);
const changed = (k: keyof HeaderOptions) => headerFieldChanged(t.value, k);
const reset = (k: keyof HeaderOptions) => resetHeaderField(t.value, k);
const customized = computed(() => headerCustomized(t.value));
const chip = (on: boolean) => cn('flex min-w-0 flex-col items-center gap-1 rounded-lg border p-1.5 text-[11px] transition-colors', on ? 'border-primary bg-primary/10 text-primary' : 'border-border text-fg-muted hover:bg-muted');
const swatch = (s: (typeof HEADER_SURFACES)[number]) => {
  if (s === 'auto') return { background: `linear-gradient(135deg, ${props.palette.surface} 50%, ${props.palette.primary} 50%)` };
  return { background: s === 'glass' ? `linear-gradient(135deg, ${props.palette.primary}, ${props.palette.accent})` : surfaceCss(s, props.palette, dark.value)!.background };
};
const ctaError = computed(() => props.errors?.['header.ctaLabel']);
</script>

<template>
  <section class="space-y-4 rounded-xl border border-border p-3" aria-labelledby="nb-title" data-field="header">
    <div class="flex items-center justify-between gap-2">
      <h3 id="nb-title" class="text-[13px] font-semibold text-fg">Navbar</h3>
      <button type="button" class="inline-flex items-center gap-1 text-xs text-fg-muted hover:text-fg disabled:opacity-40" :disabled="!customized" @click="resetHeader(tokens)">
        <RotateCcw class="h-3.5 w-3.5" aria-hidden="true" /> Restablecer navbar
      </button>
    </div>

    <!-- Distribución -->
    <fieldset>
      <legend class="mb-1.5 flex w-full items-center justify-between text-[13px] font-medium text-fg">
        Distribución
        <button v-if="changed('layout')" type="button" class="text-fg-muted hover:text-fg" aria-label="Restablecer distribución" @click="reset('layout')"><RotateCcw class="h-3.5 w-3.5" /></button>
      </legend>
      <div class="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Distribución del navbar">
        <button v-for="l in HEADER_LAYOUTS" :key="l" type="button" role="radio" :aria-checked="h.layout === l" :title="HEADER_LAYOUT_DESCRIPTIONS[l]" :class="chip(h.layout === l)" @click="set('layout', l)">
          <HeaderSample :header-style="tokens.headerStyle" :palette="palette" :header="{ ...tokens.header, layout: l }" :dark="dark" />
          <span class="w-full truncate text-center">{{ HEADER_LAYOUT_LABELS[l] }}</span>
        </button>
      </div>
      <p class="mt-1.5 text-xs text-fg-muted">{{ HEADER_LAYOUT_DESCRIPTIONS[h.layout] }}</p>
    </fieldset>

    <!-- Fondo -->
    <fieldset>
      <legend class="mb-1.5 flex w-full items-center justify-between text-[13px] font-medium text-fg">
        Fondo
        <button v-if="changed('surface')" type="button" class="text-fg-muted hover:text-fg" aria-label="Restablecer fondo" @click="reset('surface')"><RotateCcw class="h-3.5 w-3.5" /></button>
      </legend>
      <div class="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Fondo del navbar">
        <button
          v-for="s in HEADER_SURFACES"
          :key="s"
          type="button"
          role="radio"
          :aria-checked="h.surface === s"
          :class="cn('inline-flex items-center gap-1.5 rounded-full border py-1 pl-1 pr-2.5 text-xs transition-colors', h.surface === s ? 'border-primary bg-primary/10 text-primary' : 'border-border text-fg-muted hover:bg-muted')"
          @click="set('surface', s)"
        >
          <span class="h-4 w-4 rounded-full border border-white ring-1 ring-border" :style="swatch(s)" aria-hidden="true" />
          {{ HEADER_SURFACE_LABELS[s] }}
          <span
            v-if="(s === 'primary' || s === 'accent' || s === 'dark') && surfaceContrast(s, palette)"
            :class="cn('rounded px-1 text-[10px] font-semibold', surfaceContrast(s, palette)!.ok ? 'bg-success/15 text-success' : 'bg-warning/15 text-warning')"
            :title="`Contraste del texto: ${surfaceContrast(s, palette)!.ratio}:1`"
            :data-contrast="s"
          >{{ surfaceContrast(s, palette)!.ok ? 'AA' : 'Bajo' }} {{ surfaceContrast(s, palette)!.ratio }}</span>
        </button>
      </div>
    </fieldset>

    <!-- Tamaño -->
    <div class="grid grid-cols-2 gap-3">
      <div class="relative">
        <Segmented :model-value="h.height" :options="HEADER_HEIGHTS" :labels="HEADER_HEIGHT_LABELS" label="Altura" wrap @update:model-value="set('height', $event)" />
        <button v-if="changed('height')" type="button" class="absolute right-0 top-0 text-fg-muted hover:text-fg" aria-label="Restablecer altura" @click="reset('height')"><RotateCcw class="h-3.5 w-3.5" /></button>
      </div>
      <div class="relative">
        <Segmented :model-value="h.logoSize" :options="LOGO_SIZES" :labels="LOGO_SIZE_LABELS" label="Tamaño del logo" wrap @update:model-value="set('logoSize', $event)" />
        <button v-if="changed('logoSize')" type="button" class="absolute right-0 top-0 text-fg-muted hover:text-fg" aria-label="Restablecer tamaño del logo" @click="reset('logoSize')"><RotateCcw class="h-3.5 w-3.5" /></button>
      </div>
    </div>
    <Switch id="nb-name" :model-value="h.showName" label="Mostrar el nombre de la tienda junto al logo" @update:model-value="set('showName', $event)" />

    <!-- Menú -->
    <div class="relative space-y-2" data-field="nav">
      <Segmented :model-value="h.navStyle" :options="NAV_STYLES" :labels="NAV_STYLE_LABELS" label="Menú (categorías)" wrap @update:model-value="set('navStyle', $event)">
        <template #option="{ value }">
          <span :class="cn('inline-block', value === 'pill' && 'rounded-full bg-fg/10 px-1.5', value === 'underline' && 'underline decoration-2 underline-offset-2', value === 'none' && 'line-through opacity-70')">{{ NAV_STYLE_LABELS[value] }}</span>
        </template>
      </Segmented>
      <button v-if="changed('navStyle')" type="button" class="absolute right-0 top-0 text-fg-muted hover:text-fg" aria-label="Restablecer menú" @click="reset('navStyle')"><RotateCcw class="h-3.5 w-3.5" /></button>
      <Switch v-if="h.navStyle !== 'none'" id="nb-upper" :model-value="h.navUppercase" label="Menú en MAYÚSCULAS" @update:model-value="set('navUppercase', $event)" />
    </div>

    <!-- Buscador -->
    <div class="relative" data-field="search">
      <Segmented :model-value="h.search" :options="HEADER_SEARCH" :labels="HEADER_SEARCH_LABELS" label="Buscador" @update:model-value="set('search', $event)" />
      <button v-if="changed('search')" type="button" class="absolute right-0 top-0 text-fg-muted hover:text-fg" aria-label="Restablecer buscador" @click="reset('search')"><RotateCcw class="h-3.5 w-3.5" /></button>
    </div>

    <!-- Botón destacado -->
    <div class="relative space-y-2" data-field="cta">
      <Segmented :model-value="h.cta" :options="HEADER_CTAS" :labels="HEADER_CTA_LABELS" label="Botón destacado" @update:model-value="set('cta', $event)" />
      <button v-if="changed('cta') || changed('ctaLabel')" type="button" class="absolute right-0 top-0 text-fg-muted hover:text-fg" aria-label="Restablecer botón" @click="reset('cta'); reset('ctaLabel')"><RotateCcw class="h-3.5 w-3.5" /></button>
      <div v-if="h.cta !== 'none'">
        <label for="nb-cta" class="mb-1 block text-xs text-fg">Texto del botón</label>
        <Input id="nb-cta" :model-value="tokens.header?.ctaLabel ?? ''" :placeholder="HEADER_CTA_DEFAULTS[h.cta]" maxlength="24" :invalid="!!ctaError" @update:model-value="set('ctaLabel', typeof $event === 'string' ? $event.slice(0, 24) : undefined)" />
        <p v-if="ctaError" class="mt-1 text-xs text-danger" role="alert">{{ ctaError }}</p>
        <p v-else class="mt-1 text-xs text-fg-muted">Vacío = «{{ HEADER_CTA_DEFAULTS[h.cta] }}». Máximo 24 caracteres.</p>
      </div>
    </div>

    <!-- Comportamiento -->
    <Switch id="nb-sticky" :model-value="h.sticky" label="Fija al hacer scroll" @update:model-value="set('sticky', $event)" />
    <Switch id="nb-divider" :model-value="h.divider" label="Línea divisoria inferior" @update:model-value="set('divider', $event)" />
  </section>
</template>
