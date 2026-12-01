<script setup lang="ts">
import { HERO_HEADER_MODES, HERO_HEIGHTS, TEXT_POSITIONS, TITLE_SIZES } from '@vendeya/shared';
import { computed, useId } from 'vue';
import Switch from '@/components/ui/Switch.vue';
import { cn } from '@/lib/utils';
import type { EditableHero, EditableSection } from './api';
import ColorInput from './ColorInput.vue';
import { HERO_MIN_TEXT_OVERLAY, heroOverlayContrast } from './editor';
import FocalPicker from './FocalPicker.vue';
import MediaUpload from './MediaUpload.vue';
import Segmented from './Segmented.vue';

/**
 * Opciones del hero (portada).
 * - `media`: «mostrar solo la imagen», imagen para celular y punto focal (pestaña Contenido).
 * - `layout`: posición del texto, capa de color con contraste, alto, tamaño del título y navbar (pestaña Estilo).
 */
const props = defineProps<{ section: EditableSection; part: 'media' | 'layout'; errors: Record<string, string> }>();
const id = useId();
const s = computed(() => props.section);
const h = computed<EditableHero>(() => s.value.hero ?? {});
const hasImage = computed(() => !!(s.value.mediaKey || s.value.mediaUrl));

function set<K extends keyof EditableHero>(k: K, v: EditableHero[K] | undefined) {
  const next: EditableHero = { ...(s.value.hero ?? {}) };
  if (v === undefined || v === false) delete next[k];
  else next[k] = v;
  if (Object.keys(next).length) s.value.hero = next;
  else delete s.value.hero;
}

const mobileUrl = computed(() => h.value.mediaUrlMobile ?? s.value.mediaUrlMobile ?? null);
function setMobile(m: { key: string; url: string } | null) {
  set('mediaKeyMobile', m?.key);
  set('mediaUrlMobile', m?.url ?? undefined);
  if (!m) s.value.mediaUrlMobile = null;
}

// ── Capa y contraste ──
const DEFAULT_OVERLAY = '#000000';
const DEFAULT_OPACITY = 40;
const overlay = computed(() => h.value.overlayColor ?? DEFAULT_OVERLAY);
const opacity = computed(() => h.value.overlayOpacity ?? DEFAULT_OPACITY);
const contrast = computed(() => heroOverlayContrast(overlay.value, opacity.value, { hasImage: hasImage.value, textVisible: !h.value.hideText }));

const POS_LABELS: Record<(typeof TEXT_POSITIONS)[number], string> = {
  'top-left': 'Arriba a la izquierda',
  'top-center': 'Arriba al centro',
  'top-right': 'Arriba a la derecha',
  'center-left': 'Centro a la izquierda',
  center: 'Centro',
  'center-right': 'Centro a la derecha',
  'bottom-left': 'Abajo a la izquierda',
  'bottom-center': 'Abajo al centro',
  'bottom-right': 'Abajo a la derecha',
};
const HEIGHT_OPTS = ['auto', ...HERO_HEIGHTS] as const;
const HEIGHT_LABELS = { auto: 'Auto', sm: 'Baja', md: 'Media', lg: 'Alta', xl: 'Muy alta', screen: 'Pantalla' } as const;
const TITLE_OPTS = ['auto', ...TITLE_SIZES] as const;
const TITLE_LABELS = { auto: 'Auto', sm: 'Pequeño', md: 'Mediano', lg: 'Grande', xl: 'Enorme' } as const;
const HEADER_LABELS = { auto: 'Automático', over: 'Encima del hero (transparente)', below: 'Arriba (sólido)' } as const;
const HEADER_HELP = {
  auto: 'Lo decide el estilo de cabecera que elegiste.',
  over: 'El menú queda sobre la imagen, sin fondo. Evítalo si tu imagen trae texto arriba.',
  below: 'El menú va en su propia franja y la imagen empieza debajo: nada se superpone.',
} as const;
</script>

<template>
  <!-- ───────── Imagen ───────── -->
  <div v-if="part === 'media'" class="space-y-3">
    <div :class="cn('rounded-lg border p-2.5', h.hideText ? 'border-primary bg-primary/5' : 'border-border')">
      <Switch
        :id="`${id}-ht`"
        :model-value="!!h.hideText"
        label="Mostrar solo la imagen (ocultar textos y botones)"
        description="Úsalo si tu imagen ya trae el texto: así nada se superpone."
        data-field="hero.hideText"
        @update:model-value="set('hideText', $event || undefined)"
      />
    </div>

    <div>
      <p class="mb-1 text-xs font-medium text-fg">Imagen para celular <span class="font-normal text-fg-muted">(opcional)</span></p>
      <MediaUpload :url="mobileUrl" :has-key="!!h.mediaKeyMobile" label="Imagen de portada para celular" compact removable data-field="hero.mediaKeyMobile" @uploaded="setMobile($event)" @remove="setMobile(null)" />
      <p class="mt-1 text-xs text-fg-muted">Una versión vertical se ve mejor en pantallas pequeñas.</p>
      <p v-if="errors['hero.mediaKeyMobile']" class="mt-1 text-xs text-danger" role="alert">{{ errors['hero.mediaKeyMobile'] }}</p>
    </div>

    <FocalPicker v-if="s.mediaUrl" :url="s.mediaUrl" :x="h.focalX" :y="h.focalY" label="Punto focal de la portada" @change="(v) => (set('focalX', v.focalX), set('focalY', v.focalY))" />
  </div>

  <!-- ───────── Distribución ───────── -->
  <div v-else class="space-y-4">
    <fieldset v-if="!h.hideText" data-field="hero.textPosition">
      <legend class="mb-1.5 text-[13px] font-medium text-fg">Posición del texto</legend>
      <div class="grid w-28 grid-cols-3 gap-1 rounded-lg bg-muted p-1" role="radiogroup" aria-label="Posición del texto">
        <button
          v-for="p in TEXT_POSITIONS"
          :key="p"
          type="button"
          role="radio"
          :aria-checked="(h.textPosition ?? null) === p"
          :aria-label="POS_LABELS[p]"
          :title="POS_LABELS[p]"
          :class="cn('flex h-7 items-center justify-center rounded-md transition-colors', h.textPosition === p ? 'bg-primary' : 'bg-surface hover:bg-primary/20')"
          @click="set('textPosition', h.textPosition === p ? undefined : p)"
        >
          <span :class="cn('h-1.5 w-3 rounded-full', h.textPosition === p ? 'bg-white' : 'bg-fg-muted/50')" />
        </button>
      </div>
      <p class="mt-1 text-xs text-fg-muted">{{ h.textPosition ? POS_LABELS[h.textPosition] : 'Automática (según el diseño)' }}</p>
    </fieldset>

    <fieldset class="space-y-2" data-field="hero.overlayColor">
      <legend class="mb-1 text-[13px] font-medium text-fg">Capa de color sobre la imagen</legend>
      <div class="flex items-end gap-2">
        <ColorInput class="flex-1" :model-value="h.overlayColor" label="Color de la capa" clearable placeholder="Negro" :error="errors['hero.overlayColor']" @update:model-value="set('overlayColor', $event)" />
        <div
          class="flex h-9 w-20 shrink-0 items-center justify-center rounded-lg border border-border text-xs font-semibold"
          :style="{ background: `linear-gradient(${overlay}${Math.round((contrast.effective / 100) * 255).toString(16).padStart(2, '0')}, ${overlay}${Math.round((contrast.effective / 100) * 255).toString(16).padStart(2, '0')}), linear-gradient(90deg, #fff, #000)`, color: contrast.text }"
          aria-hidden="true"
        >
          Aa
        </div>
      </div>
      <div>
        <label :for="`${id}-op`" class="mb-1 flex justify-between text-xs text-fg"><span>Opacidad de la capa</span><span class="text-fg-muted">{{ opacity }} %</span></label>
        <input :id="`${id}-op`" type="range" min="0" max="90" step="5" :value="opacity" data-field="hero.overlayOpacity" class="w-full accent-[rgb(var(--primary))]" @input="set('overlayOpacity', Number(($event.target as HTMLInputElement).value))" />
      </div>
      <p :class="cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium', contrast.pass ? 'bg-success/15 text-success' : 'bg-danger/15 text-danger')" role="status" data-contrast>
        Texto {{ contrast.ratio.toFixed(2) }}:1 · {{ contrast.pass ? 'Cumple AA' : 'Poco contraste' }}
      </p>
      <p v-if="hasImage && !h.hideText" class="text-xs text-fg-muted">
        Con texto visible sobre una imagen, tu tienda usa al menos {{ HERO_MIN_TEXT_OVERLAY }} % de opacidad para que se pueda leer<template v-if="contrast.raised"> (ahora se aplicará {{ contrast.effective }} %)</template>. Si tu imagen ya trae texto, mejor activa «Mostrar solo la imagen».
      </p>
    </fieldset>

    <Segmented :model-value="h.height ?? 'auto'" :options="HEIGHT_OPTS" :labels="HEIGHT_LABELS" label="Alto de la portada" wrap data-field="hero.height" @update:model-value="set('height', $event === 'auto' ? undefined : $event)" />
    <Segmented v-if="!h.hideText" :model-value="h.titleSize ?? 'auto'" :options="TITLE_OPTS" :labels="TITLE_LABELS" label="Tamaño del título" wrap data-field="hero.titleSize" @update:model-value="set('titleSize', $event === 'auto' ? undefined : $event)" />
    <div>
      <Segmented :model-value="h.headerMode ?? 'auto'" :options="HERO_HEADER_MODES" :labels="HEADER_LABELS" label="Menú de la tienda (navbar)" wrap data-field="hero.headerMode" @update:model-value="set('headerMode', $event === 'auto' ? undefined : $event)" />
      <p class="mt-1 text-xs text-fg-muted">{{ HEADER_HELP[h.headerMode ?? 'auto'] }}</p>
    </div>
  </div>
</template>
