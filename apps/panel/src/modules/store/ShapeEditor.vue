<script setup lang="ts">
import { BORDER_STYLES, SHADOWS, type ComponentStyle, type Palette } from '@vendeya/shared';
import { RotateCcw } from 'lucide-vue-next';
import { computed, useId } from 'vue';
import { cn } from '@/lib/utils';
import ColorInput from './ColorInput.vue';

/**
 * Forma de un tipo de componente (radio, borde y sombra) con muestra en vivo. Los campos vacíos
 * usan el valor de la plantilla ("Auto").
 */
const model = defineModel<ComponentStyle | undefined>();
const props = defineProps<{
  label: string;
  kind: 'card' | 'button' | 'input' | 'image' | 'badge' | 'section' | 'container';
  palette: Palette;
  baseRadius: number;
  errors?: Record<string, string>;
  dataField?: string;
}>();
const id = useId();

const BORDER_LABELS = { none: 'Sin borde', solid: 'Continuo', dashed: 'Guiones', dotted: 'Puntos' } as const;
const SHADOW_LABELS = { none: 'Ninguna', soft: 'Suave', medium: 'Media', strong: 'Fuerte' } as const;
const SHADOW_CSS = { none: 'none', soft: '0 1px 4px rgb(15 23 42 / .10)', medium: '0 4px 14px rgb(15 23 42 / .16)', strong: '0 10px 28px rgb(15 23 42 / .26)' } as const;

function set<K extends keyof ComponentStyle>(k: K, v: ComponentStyle[K] | undefined) {
  const next: ComponentStyle = { ...(model.value ?? {}) };
  if (v === undefined || (v as unknown) === '') delete next[k];
  else next[k] = v;
  model.value = Object.keys(next).length ? next : undefined;
}
const customized = computed(() => !!model.value && Object.keys(model.value).length > 0);

const sample = computed(() => {
  const st = model.value ?? {};
  const radius = st.radius ?? (props.kind === 'button' || props.kind === 'badge' ? Math.min(props.baseRadius, 14) : props.baseRadius);
  const width = st.borderWidth ?? (st.borderStyle && st.borderStyle !== 'none' ? 1 : props.kind === 'input' ? 1 : 0);
  const style = st.borderStyle ?? (width ? 'solid' : 'none');
  const css: Record<string, string> = {
    borderRadius: `${props.kind === 'badge' && st.radius === undefined ? 999 : radius}px`,
    border: style === 'none' || !width ? 'none' : `${width}px ${style} ${st.borderColor ?? props.palette.border}`,
    boxShadow: SHADOW_CSS[st.shadow ?? (props.kind === 'card' ? 'soft' : 'none')],
  };
  return css;
});
</script>

<template>
  <div class="space-y-3 rounded-lg border border-border p-3" :data-field="dataField">
    <div class="flex items-center justify-between gap-2">
      <p class="text-[13px] font-medium text-fg">{{ label }}</p>
      <button v-if="customized" type="button" class="inline-flex items-center gap-1 text-xs text-fg-muted hover:text-fg" :aria-label="`Restablecer ${label}`" @click="model = undefined">
        <RotateCcw class="h-3.5 w-3.5" aria-hidden="true" /> Restablecer
      </button>
    </div>

    <!-- Muestra en vivo -->
    <div class="flex h-16 items-center justify-center rounded-md p-2" :style="{ background: palette.background, color: palette.text }" aria-hidden="true">
      <div v-if="kind === 'button'" class="px-4 py-1.5 text-xs font-semibold" :style="{ ...sample, background: palette.primary, color: palette.onPrimary }">Comprar</div>
      <div v-else-if="kind === 'badge'" class="px-2.5 py-0.5 text-[11px] font-semibold" :style="{ ...sample, background: palette.accent, color: palette.onAccent }">-20%</div>
      <div v-else-if="kind === 'input'" class="w-40 px-2 py-1.5 text-[11px]" :style="{ ...sample, background: palette.surface, color: palette.muted }">Buscar productos…</div>
      <div v-else-if="kind === 'image'" class="h-12 w-16" :style="{ ...sample, background: `linear-gradient(135deg, ${palette.primarySoft}, ${palette.primary})` }" />
      <div v-else class="flex h-12 w-28 flex-col justify-end p-1.5" :style="{ ...sample, background: palette.surface }">
        <span class="h-1.5 w-14 rounded-full" :style="{ background: palette.text, opacity: 0.7 }" />
        <span class="mt-1 h-1.5 w-9 rounded-full" :style="{ background: palette.primary }" />
      </div>
    </div>

    <div>
      <label :for="`${id}-r`" class="mb-1 flex justify-between text-xs text-fg"><span>Redondeo</span><span class="text-fg-muted">{{ model?.radius ?? 'Auto' }}{{ model?.radius !== undefined ? ' px' : '' }}</span></label>
      <input :id="`${id}-r`" type="range" min="0" max="40" step="1" :value="model?.radius ?? baseRadius" class="w-full accent-[rgb(var(--primary))]" @input="set('radius', Number(($event.target as HTMLInputElement).value))" />
    </div>
    <div class="grid grid-cols-2 gap-2">
      <div>
        <label :for="`${id}-bs`" class="mb-1 block text-xs text-fg">Borde</label>
        <select :id="`${id}-bs`" class="h-9 w-full rounded-lg border border-border bg-surface px-2 text-xs text-fg" :value="model?.borderStyle ?? ''" @change="set('borderStyle', (($event.target as HTMLSelectElement).value || undefined) as ComponentStyle['borderStyle'])">
          <option value="">Auto</option>
          <option v-for="b in BORDER_STYLES" :key="b" :value="b">{{ BORDER_LABELS[b] }}</option>
        </select>
      </div>
      <div>
        <label :for="`${id}-bw`" class="mb-1 flex justify-between text-xs text-fg"><span>Grosor</span><span class="text-fg-muted">{{ model?.borderWidth ?? 'Auto' }}{{ model?.borderWidth !== undefined ? ' px' : '' }}</span></label>
        <input :id="`${id}-bw`" type="range" min="0" max="4" step="1" :value="model?.borderWidth ?? 0" class="mt-2 w-full accent-[rgb(var(--primary))]" @input="set('borderWidth', Number(($event.target as HTMLInputElement).value))" />
      </div>
    </div>
    <ColorInput :model-value="model?.borderColor" label="Color del borde" clearable :error="errors?.borderColor" @update:model-value="set('borderColor', $event)" />
    <fieldset>
      <legend class="mb-1 text-xs text-fg">Sombra</legend>
      <div class="flex flex-wrap gap-1" role="radiogroup" :aria-label="`Sombra: ${label}`">
        <button
          type="button"
          role="radio"
          :aria-checked="!model?.shadow"
          :class="cn('rounded-md border px-2 py-1 text-[11px]', !model?.shadow ? 'border-primary bg-primary/10 text-primary' : 'border-border text-fg-muted hover:bg-muted')"
          @click="set('shadow', undefined)"
        >
          Auto
        </button>
        <button
          v-for="sh in SHADOWS"
          :key="sh"
          type="button"
          role="radio"
          :aria-checked="model?.shadow === sh"
          :class="cn('rounded-md border px-2 py-1 text-[11px]', model?.shadow === sh ? 'border-primary bg-primary/10 text-primary' : 'border-border text-fg-muted hover:bg-muted')"
          @click="set('shadow', sh)"
        >
          {{ SHADOW_LABELS[sh] }}
        </button>
      </div>
    </fieldset>
  </div>
</template>
