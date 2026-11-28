<script setup lang="ts">
import { derivePalette, formatCOP, themeTokensSchema } from '@vendeya/shared';
import { ImagePlus, ShoppingBag } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import type { Merchant } from '@/lib/types';
import { initials } from '@/lib/utils';
import StepShell from './StepShell.vue';

const props = defineProps<{ merchant: Merchant; saving: boolean }>();
const emit = defineEmits<{ next: []; back: [] }>();

const primary = ref('#4f46e5');
const accent = ref('#f59e0b');
const presets = [
  ['#4f46e5', '#f59e0b'],
  ['#0f766e', '#f97316'],
  ['#be123c', '#fbbf24'],
  ['#1d4ed8', '#22c55e'],
  ['#111827', '#e11d48'],
  ['#7c3aed', '#06b6d4'],
];

// Paleta con contraste AA garantizado (misma lógica que el catálogo público).
const palette = computed(() => derivePalette(themeTokensSchema.parse({ primary: primary.value, accent: accent.value })));
</script>

<template>
  <StepShell
    title="Dale estilo a tu marca"
    description="Elige los colores de tu tienda. Te mostramos cómo se vería tu catálogo."
    :saving="saving"
    show-back
    @submit="emit('next')"
    @back="emit('back')"
  >
    <div class="grid gap-6 md:grid-cols-2">
      <div class="space-y-5">
        <div>
          <p class="mb-2 text-[13px] font-medium text-fg">Combinaciones sugeridas</p>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="[p, a] in presets"
              :key="p + a"
              type="button"
              class="flex h-9 w-14 overflow-hidden rounded-lg border border-border ring-offset-2 ring-offset-surface focus-visible:ring-2 focus-visible:ring-ring"
              :class="{ 'ring-2 ring-primary': p === primary && a === accent }"
              :aria-label="`Usar combinación ${p} y ${a}`"
              :aria-pressed="p === primary && a === accent"
              @click="
                primary = p;
                accent = a;
              "
            >
              <span class="h-full flex-1" :style="{ background: p }" />
              <span class="h-full w-4" :style="{ background: a }" />
            </button>
          </div>
        </div>
        <div class="grid grid-cols-2 gap-4">
          <label class="block">
            <span class="mb-1.5 block text-[13px] font-medium text-fg">Color principal</span>
            <span class="flex items-center gap-2 rounded-lg border border-border bg-surface p-1.5 shadow-sm">
              <input v-model="primary" type="color" class="h-7 w-9 cursor-pointer rounded border-0 bg-transparent" aria-label="Color principal" />
              <span class="font-mono text-xs uppercase text-fg-muted">{{ primary }}</span>
            </span>
          </label>
          <label class="block">
            <span class="mb-1.5 block text-[13px] font-medium text-fg">Color de acento</span>
            <span class="flex items-center gap-2 rounded-lg border border-border bg-surface p-1.5 shadow-sm">
              <input v-model="accent" type="color" class="h-7 w-9 cursor-pointer rounded border-0 bg-transparent" aria-label="Color de acento" />
              <span class="font-mono text-xs uppercase text-fg-muted">{{ accent }}</span>
            </span>
          </label>
        </div>
        <div class="flex gap-3 rounded-xl border border-dashed border-border p-4">
          <ImagePlus class="h-5 w-5 shrink-0 text-fg-muted" aria-hidden="true" />
          <p class="text-sm text-fg-muted">
            Podrás subir el logo en <span class="font-medium text-fg">Tienda &gt; Diseño</span>, donde también confirmarás estos colores, la tipografía y la
            plantilla de tu catálogo.
          </p>
        </div>
      </div>

      <div class="rounded-2xl border border-border p-3" :style="{ background: palette.background }" aria-label="Vista previa del catálogo">
        <div class="flex items-center gap-2 rounded-xl px-3 py-2.5" :style="{ background: palette.surface, color: palette.text }">
          <span class="flex h-8 w-8 items-center justify-center rounded-lg text-xs font-bold" :style="{ background: palette.primary, color: palette.onPrimary }">
            {{ initials(props.merchant.name) }}
          </span>
          <span class="text-sm font-semibold">{{ props.merchant.name }}</span>
          <ShoppingBag class="ml-auto h-4 w-4" aria-hidden="true" />
        </div>
        <div class="mt-3 rounded-xl p-4" :style="{ background: palette.primarySoft, color: palette.text }">
          <p class="text-xs font-medium" :style="{ color: palette.primaryText }">Nueva colección</p>
          <p class="mt-1 text-lg font-semibold">Pide fácil y rápido</p>
          <span class="mt-3 inline-block rounded-lg px-3 py-1.5 text-xs font-semibold" :style="{ background: palette.primary, color: palette.onPrimary }">Ver catálogo</span>
        </div>
        <div class="mt-3 grid grid-cols-2 gap-3">
          <div v-for="n in 2" :key="n" class="rounded-xl p-2" :style="{ background: palette.surface, color: palette.text }">
            <div class="relative h-16 rounded-lg" :style="{ background: palette.border }">
              <span v-if="n === 1" class="absolute left-1.5 top-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold" :style="{ background: palette.accent, color: palette.onAccent }">-20%</span>
            </div>
            <p class="mt-2 text-xs font-medium">Producto {{ n }}</p>
            <p class="text-xs font-semibold" :style="{ color: palette.primaryText }">{{ formatCOP(n === 1 ? 39900 : 54900) }}</p>
          </div>
        </div>
      </div>
    </div>
  </StepShell>
</template>
