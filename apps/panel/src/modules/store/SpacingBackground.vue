<script setup lang="ts">
import { ALIGNS, PADDINGS, WIDTHS } from '@vendeya/shared';
import { Monitor, Smartphone } from 'lucide-vue-next';
import { computed, useId } from 'vue';
import Switch from '@/components/ui/Switch.vue';
import { cn } from '@/lib/utils';
import type { EditableSection, EditableStyle } from './api';
import { paddingOf, setPadding, setSectionStyle } from './editor';
import MediaUpload from './MediaUpload.vue';

/**
 * «Espaciado y fondo» de una sección: espacio arriba/abajo independientes, ancho, alineación,
 * imagen de fondo con capa de color y visibilidad por dispositivo. El color de fondo va en el slot.
 */
const props = defineProps<{ section: EditableSection; errors: Record<string, string>; showAlign?: boolean; showBgImage?: boolean }>();
const id = useId();
const s = computed(() => props.section);
const st = computed<EditableStyle>(() => s.value.style ?? {});
const set = <K extends keyof EditableStyle>(k: K, v: EditableStyle[K] | undefined) => setSectionStyle(s.value, k, v);

const PADDING_LABELS = { none: 'Sin', sm: 'S', md: 'M', lg: 'L', xl: 'XL' } as const;
const ALIGN_LABELS = { left: 'Izquierda', center: 'Centro' } as const;
const WIDTH_LABELS = { narrow: 'Angosto', normal: 'Contenido', wide: 'Ancho', full: 'Completo' } as const;
const WIDTH_HELP = {
  narrow: 'Columna estrecha, ideal para textos.',
  normal: 'Alineado con el resto del contenido de la tienda.',
  wide: 'Un poco más ancho que el contenido.',
  full: 'De borde a borde de la pantalla.',
} as const;
const SIDES = [
  { side: 'top', label: 'Espacio arriba' },
  { side: 'bottom', label: 'Espacio abajo' },
] as const;

function setBgImage(m: { key: string; url: string } | null) {
  set('bgMediaKey', m?.key);
  set('bgMediaUrl', m?.url ?? undefined);
  if (m && st.value.bgMediaOverlay === undefined) set('bgMediaOverlay', 40);
}
</script>

<template>
  <fieldset class="space-y-4" data-field="style.spacing">
    <legend class="mb-1.5 text-[13px] font-medium text-fg">Espaciado y fondo</legend>

    <!-- Espaciado -->
    <div class="grid gap-3">
      <div v-for="x in SIDES" :key="x.side">
        <p class="mb-1 text-xs text-fg">{{ x.label }}</p>
        <div class="inline-flex rounded-lg bg-muted p-0.5" role="radiogroup" :aria-label="x.label" :data-field="x.side === 'top' ? 'style.paddingTop' : 'style.paddingBottom'">
          <button type="button" role="radio" :aria-checked="!paddingOf(st, x.side)" :class="cn('rounded-md px-2 py-1 text-xs', !paddingOf(st, x.side) ? 'bg-surface font-medium text-fg shadow-sm' : 'text-fg-muted')" @click="setPadding(s, x.side, undefined)">Auto</button>
          <button
            v-for="p in PADDINGS"
            :key="p"
            type="button"
            role="radio"
            :aria-checked="paddingOf(st, x.side) === p"
            :class="cn('rounded-md px-2 py-1 text-xs', paddingOf(st, x.side) === p ? 'bg-surface font-medium text-fg shadow-sm' : 'text-fg-muted')"
            @click="setPadding(s, x.side, p)"
          >
            {{ PADDING_LABELS[p] }}
          </button>
        </div>
      </div>
    </div>

    <div>
      <p class="mb-1 text-xs text-fg">Ancho</p>
      <div class="inline-flex flex-wrap rounded-lg bg-muted p-0.5" role="radiogroup" aria-label="Ancho de la sección" data-field="style.width">
        <button type="button" role="radio" :aria-checked="!st.width" :class="cn('rounded-md px-2 py-1 text-xs', !st.width ? 'bg-surface font-medium text-fg shadow-sm' : 'text-fg-muted')" @click="set('width', undefined)">Auto</button>
        <button v-for="w in WIDTHS" :key="w" type="button" role="radio" :aria-checked="st.width === w" :class="cn('rounded-md px-2 py-1 text-xs', st.width === w ? 'bg-surface font-medium text-fg shadow-sm' : 'text-fg-muted')" @click="set('width', w)">{{ WIDTH_LABELS[w] }}</button>
      </div>
      <p v-if="st.width" class="mt-1 text-xs text-fg-muted">{{ WIDTH_HELP[st.width] }}</p>
    </div>

    <div v-if="showAlign">
      <p class="mb-1 text-xs text-fg">Alineación del texto</p>
      <div class="inline-flex rounded-lg bg-muted p-0.5" role="radiogroup" aria-label="Alineación" data-field="style.align">
        <button type="button" role="radio" :aria-checked="!st.align" :class="cn('rounded-md px-2 py-1 text-xs', !st.align ? 'bg-surface font-medium text-fg shadow-sm' : 'text-fg-muted')" @click="set('align', undefined)">Auto</button>
        <button v-for="a in ALIGNS" :key="a" type="button" role="radio" :aria-checked="st.align === a" :class="cn('rounded-md px-2 py-1 text-xs', st.align === a ? 'bg-surface font-medium text-fg shadow-sm' : 'text-fg-muted')" @click="set('align', a)">{{ ALIGN_LABELS[a] }}</button>
      </div>
    </div>

    <!-- Fondo: color (slot) o imagen -->
    <slot name="color" />

    <div v-if="showBgImage" class="space-y-2" data-field="style.bgMediaKey">
      <p class="text-xs font-medium text-fg">Imagen de fondo <span class="font-normal text-fg-muted">(opcional)</span></p>
      <MediaUpload :url="st.bgMediaUrl" :has-key="!!st.bgMediaKey" label="Imagen de fondo de la sección" compact removable @uploaded="setBgImage($event)" @remove="setBgImage(null)" />
      <p v-if="errors['style.bgMediaKey']" class="text-xs text-danger" role="alert">{{ errors['style.bgMediaKey'] }}</p>
      <div v-if="st.bgMediaKey">
        <label :for="`${id}-ov`" class="mb-1 flex justify-between text-xs text-fg"><span>Capa de color sobre la imagen</span><span class="text-fg-muted">{{ st.bgMediaOverlay ?? 0 }} %</span></label>
        <input :id="`${id}-ov`" type="range" min="0" max="90" step="5" :value="st.bgMediaOverlay ?? 0" data-field="style.bgMediaOverlay" class="w-full accent-[rgb(var(--primary))]" @input="set('bgMediaOverlay', Number(($event.target as HTMLInputElement).value))" />
        <p class="text-xs text-fg-muted">La capa usa el color de fondo de la sección y ayuda a que el texto se lea sobre la foto.</p>
      </div>
    </div>

    <!-- Visibilidad por dispositivo -->
    <div class="space-y-2 rounded-lg bg-muted/40 p-2.5">
      <p class="text-xs font-medium text-fg">Dónde se muestra</p>
      <div class="flex items-center gap-2">
        <Smartphone class="h-4 w-4 text-fg-muted" aria-hidden="true" />
        <Switch :id="`${id}-hm`" :model-value="!!st.hideOnMobile" label="Ocultar en celulares" @update:model-value="set('hideOnMobile', $event || undefined)" />
      </div>
      <div class="flex items-center gap-2">
        <Monitor class="h-4 w-4 text-fg-muted" aria-hidden="true" />
        <Switch :id="`${id}-hd`" :model-value="!!st.hideOnDesktop" label="Ocultar en computadores" @update:model-value="set('hideOnDesktop', $event || undefined)" />
      </div>
      <p v-if="errors['style.hideOnDesktop']" class="text-xs text-danger" role="alert">{{ errors['style.hideOnDesktop'] }}</p>
    </div>
  </fieldset>
</template>
