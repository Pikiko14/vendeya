<script setup lang="ts">
import {
  BUTTON_STYLES,
  CARD_STYLES,
  COLOR_MODES,
  COMPONENT_KINDS,
  contrastRatio,
  DENSITIES,
  findTemplate,
  GRID_COLUMNS,
  HEADING_CASES,
  IMAGE_RATIOS,
  MOTIONS,
  PATTERNS,
  THEME_FONTS,
  THEME_TEMPLATES,
  TYPE_LEVELS,
  type ComponentKind,
  type ComponentStyle,
  type Palette,
  type ThemeTokens,
  type TypeLevel,
  type TypeLevelStyle,
} from '@vendeya/shared';
import { ChevronDown, RotateCcw } from 'lucide-vue-next';
import { computed } from 'vue';
import Alert from '@/components/ui/Alert.vue';
import FormField from '@/components/ui/FormField.vue';
import Select from '@/components/ui/Select.vue';
import Switch from '@/components/ui/Switch.vue';
import { cn } from '@/lib/utils';
import {
  BUTTON_LABELS,
  CARD_DESCRIPTIONS,
  CARD_LABELS,
  DENSITY_LABELS,
  fontStack,
  GRID_COLUMN_LABELS,
  HEADING_CASE_LABELS,
  IMAGE_RATIO_LABELS,
  MODE_LABELS,
  MOTION_DESCRIPTIONS,
  MOTION_LABELS,
  PATTERN_DESCRIPTIONS,
  PATTERN_LABELS,
  SUGGESTED_PALETTES,
  TEMPLATE_INFO,
} from './api';
import HeaderStylePicker from './HeaderStylePicker.vue';
import { buttonCss, cardCss } from './look';
import PatternBg from './PatternBg.vue';
import Segmented from './Segmented.vue';
import ShapeEditor from './ShapeEditor.vue';

/** Estilos globales: colores, tipografías, tipografía por nivel, formas de componentes y productos. */
const props = defineProps<{ tokens: ThemeTokens; palette: Palette; errors: Record<string, string> }>();
const t = computed(() => props.tokens);

// ── Colores ──
const primaryContrast = computed(() => contrastRatio(t.value.primary, t.value.mode === 'dark' ? '#0b0f17' : t.value.background));
const currentTemplate = computed(() => (t.value.preset ? findTemplate(t.value.preset) : undefined));
const templateColors = computed(() => (currentTemplate.value ? { name: `Plantilla ${currentTemplate.value.name}`, ...currentTemplate.value.tokens } : null));
function applyPalette(c: { primary: string; accent: string; background: string }) {
  t.value.primary = c.primary;
  t.value.accent = c.accent;
  t.value.background = c.background;
}
const paletteActive = (c: { primary: string; accent: string; background: string }) => (['primary', 'accent', 'background'] as const).every((k) => t.value[k].toLowerCase() === c[k].toLowerCase());
const fontOptions = THEME_FONTS.map((f) => ({ value: f, label: f }));
const layoutOptions = THEME_TEMPLATES.map((x) => ({ value: x, label: `${TEMPLATE_INFO[x].label} — ${TEMPLATE_INFO[x].description}` }));

// ── Tipografía por nivel ──
const LEVEL_LABELS: Record<TypeLevel, string> = { heading: 'Títulos', subheading: 'Subtítulos', body: 'Texto', button: 'Botones' };
const LEVEL_SAMPLE: Record<TypeLevel, string> = { heading: 'Nueva colección', subheading: 'Lo más pedido de la semana', body: 'Así se verán los textos de tu tienda.', button: 'Agregar al carrito' };
const LEVEL_BASE: Record<TypeLevel, { size: number; weight: number; font: 'heading' | 'body' }> = {
  heading: { size: 22, weight: 700, font: 'heading' },
  subheading: { size: 15, weight: 600, font: 'heading' },
  body: { size: 13, weight: 400, font: 'body' },
  button: { size: 13, weight: 600, font: 'body' },
};
const level = (l: TypeLevel): TypeLevelStyle => t.value.typography?.[l] ?? {};
function setLevel<K extends keyof TypeLevelStyle>(l: TypeLevel, k: K, v: TypeLevelStyle[K] | undefined) {
  const cur: TypeLevelStyle = { ...level(l) };
  if (v === undefined) delete cur[k];
  else cur[k] = v;
  const typo = { ...(t.value.typography ?? {}) };
  if (Object.keys(cur).length) typo[l] = cur;
  else delete typo[l];
  t.value.typography = typo;
}
function resetLevel(l: TypeLevel) {
  const typo = { ...(t.value.typography ?? {}) };
  delete typo[l];
  t.value.typography = typo;
}
function sampleCss(l: TypeLevel) {
  const st = level(l);
  const base = LEVEL_BASE[l];
  const fontKey = st.font ?? base.font;
  const upper = st.uppercase ?? (l === 'heading' && t.value.headingCase === 'upper');
  return {
    fontFamily: fontStack(fontKey === 'heading' ? t.value.fontHeading : t.value.fontBody),
    fontSize: `${Math.round((base.size * (st.scale ?? 100)) / 100)}px`,
    fontWeight: String(st.weight ?? base.weight),
    letterSpacing: st.tracking !== undefined ? `${st.tracking / 1000}em` : undefined,
    textTransform: upper ? 'uppercase' : undefined,
  };
}

// ── Formas ──
const KIND_LABELS: Record<ComponentKind, string> = { card: 'Tarjetas', button: 'Botones', input: 'Campos (buscador)', image: 'Imágenes', badge: 'Etiquetas (descuentos)', section: 'Secciones' };
function setShape(k: ComponentKind, v: ComponentStyle | undefined) {
  const comps = { ...(t.value.components ?? {}) };
  if (v) comps[k] = v;
  else delete comps[k];
  t.value.components = comps;
}
const sub = (prefix: string) =>
  Object.fromEntries(
    Object.entries(props.errors)
      .filter(([k]) => k.startsWith(`${prefix}.`))
      .map(([k, v]) => [k.slice(prefix.length + 1), v]),
  );
const errorCount = computed(() => Object.keys(props.errors).length);
</script>

<template>
  <div class="space-y-3">
    <Alert v-if="errorCount" variant="danger" class="text-xs">Hay valores fuera de rango en los estilos globales. Corrígelos para poder guardar.</Alert>

    <details class="group rounded-xl border border-border" open>
      <summary class="flex cursor-pointer list-none items-center justify-between p-3 text-sm font-semibold text-fg">Colores <ChevronDown class="h-4 w-4 transition group-open:rotate-180" aria-hidden="true" /></summary>
      <div class="space-y-3 border-t border-border p-3">
        <div class="grid grid-cols-3 gap-2">
          <label v-for="c in [{ k: 'primary', l: 'Principal' }, { k: 'accent', l: 'Acento' }, { k: 'background', l: 'Fondo' }] as const" :key="c.k" class="block">
            <span class="mb-1 block text-xs font-medium text-fg">{{ c.l }}</span>
            <span class="flex items-center gap-1.5 rounded-lg border border-border bg-surface p-1 shadow-sm">
              <input v-model="tokens[c.k]" type="color" class="h-7 w-8 cursor-pointer rounded border-0 bg-transparent" :aria-label="`Color ${c.l}`" />
              <span class="font-mono text-[10px] uppercase text-fg-muted">{{ tokens[c.k] }}</span>
            </span>
          </label>
        </div>
        <Alert v-if="primaryContrast < 3" variant="info" class="text-xs">El color principal tiene poco contraste con el fondo; lo ajustamos automáticamente para cumplir WCAG AA.</Alert>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="c in templateColors ? [templateColors, ...SUGGESTED_PALETTES] : SUGGESTED_PALETTES"
            :key="c.name"
            type="button"
            :aria-pressed="paletteActive(c)"
            :class="cn('inline-flex items-center gap-1.5 rounded-full border py-1 pl-1 pr-2.5 text-xs transition-colors', paletteActive(c) ? 'border-primary bg-primary/10 text-primary' : 'border-border text-fg-muted hover:bg-muted')"
            @click="applyPalette(c)"
          >
            <span class="flex -space-x-1" aria-hidden="true">
              <span v-for="col in [c.primary, c.accent, c.background]" :key="col" class="h-4 w-4 rounded-full border border-white ring-1 ring-border" :style="{ background: col }" />
            </span>
            {{ c.name }}
          </button>
        </div>
        <Segmented v-model="tokens.mode" :options="COLOR_MODES" :labels="MODE_LABELS" label="Modo de color" />
      </div>
    </details>

    <details class="group rounded-xl border border-border" open>
      <summary class="flex cursor-pointer list-none items-center justify-between p-3 text-sm font-semibold text-fg">Tipografía <ChevronDown class="h-4 w-4 transition group-open:rotate-180" aria-hidden="true" /></summary>
      <div class="space-y-4 border-t border-border p-3">
        <div class="grid grid-cols-2 gap-3">
          <FormField label="Fuente de títulos" for="gs-fh"><Select id="gs-fh" v-model="tokens.fontHeading" :options="fontOptions" /></FormField>
          <FormField label="Fuente de texto" for="gs-fb"><Select id="gs-fb" v-model="tokens.fontBody" :options="fontOptions" /></FormField>
        </div>
        <Segmented v-model="tokens.headingCase" :options="HEADING_CASES" :labels="HEADING_CASE_LABELS" label="Títulos en" />

        <div v-for="l in TYPE_LEVELS" :key="l" class="space-y-2 rounded-lg border border-border p-3">
          <div class="flex items-center justify-between">
            <p class="text-[13px] font-medium text-fg">{{ LEVEL_LABELS[l] }}</p>
            <button v-if="tokens.typography?.[l]" type="button" class="inline-flex items-center gap-1 text-xs text-fg-muted hover:text-fg" :aria-label="`Restablecer ${LEVEL_LABELS[l]}`" @click="resetLevel(l)"><RotateCcw class="h-3.5 w-3.5" aria-hidden="true" /> Restablecer</button>
          </div>
          <p class="truncate rounded-md px-2 py-1.5" :style="{ ...sampleCss(l), background: palette.background, color: palette.text }">{{ LEVEL_SAMPLE[l] }}</p>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label :for="`gs-${l}-font`" class="mb-1 block text-xs text-fg">Fuente</label>
              <select :id="`gs-${l}-font`" class="h-9 w-full rounded-lg border border-border bg-surface px-2 text-xs text-fg" :value="level(l).font ?? ''" @change="setLevel(l, 'font', (($event.target as HTMLSelectElement).value || undefined) as TypeLevelStyle['font'])">
                <option value="">Auto</option>
                <option value="heading">De títulos ({{ tokens.fontHeading }})</option>
                <option value="body">De texto ({{ tokens.fontBody }})</option>
              </select>
            </div>
            <div>
              <label :for="`gs-${l}-w`" class="mb-1 block text-xs text-fg">Grosor</label>
              <select :id="`gs-${l}-w`" class="h-9 w-full rounded-lg border border-border bg-surface px-2 text-xs text-fg" :value="level(l).weight ?? ''" @change="setLevel(l, 'weight', Number(($event.target as HTMLSelectElement).value) || undefined)">
                <option value="">Auto</option>
                <option v-for="w in [300, 400, 500, 600, 700, 800, 900]" :key="w" :value="w">{{ w }}</option>
              </select>
            </div>
          </div>
          <div>
            <label :for="`gs-${l}-s`" class="mb-1 flex justify-between text-xs text-fg"><span>Tamaño</span><span class="text-fg-muted">{{ level(l).scale ?? 100 }}%</span></label>
            <input :id="`gs-${l}-s`" type="range" min="75" max="175" step="5" :value="level(l).scale ?? 100" class="w-full accent-[rgb(var(--primary))]" @input="setLevel(l, 'scale', Number(($event.target as HTMLInputElement).value))" />
          </div>
          <div>
            <label :for="`gs-${l}-t`" class="mb-1 flex justify-between text-xs text-fg"><span>Espaciado entre letras</span><span class="text-fg-muted">{{ ((level(l).tracking ?? 0) / 1000).toFixed(2) }} em</span></label>
            <input :id="`gs-${l}-t`" type="range" min="-50" max="300" step="10" :value="level(l).tracking ?? 0" class="w-full accent-[rgb(var(--primary))]" @input="setLevel(l, 'tracking', Number(($event.target as HTMLInputElement).value))" />
          </div>
          <Switch :id="`gs-${l}-u`" :model-value="!!level(l).uppercase" label="MAYÚSCULAS" @update:model-value="setLevel(l, 'uppercase', $event || undefined)" />
          <p v-for="(msg, k) in sub(`typography.${l}`)" :key="k" class="text-xs text-danger" role="alert">{{ msg }}</p>
        </div>
      </div>
    </details>

    <details class="group rounded-xl border border-border">
      <summary class="flex cursor-pointer list-none items-center justify-between p-3 text-sm font-semibold text-fg">Formas y bordes <ChevronDown class="h-4 w-4 transition group-open:rotate-180" aria-hidden="true" /></summary>
      <div class="space-y-3 border-t border-border p-3">
        <FormField :label="`Redondeo general: ${tokens.radius}px`" for="gs-radius">
          <input id="gs-radius" v-model.number="tokens.radius" type="range" min="0" max="24" step="1" class="w-full accent-[rgb(var(--primary))]" />
        </FormField>
        <Segmented v-model="tokens.buttonStyle" :options="BUTTON_STYLES" :labels="BUTTON_LABELS" label="Estilo de botones" wrap>
          <template #option="{ value }">
            <span class="inline-block px-2 py-0.5 text-[11px] font-semibold" :style="buttonCss({ ...tokens, buttonStyle: value }, palette)">{{ BUTTON_LABELS[value] }}</span>
          </template>
        </Segmented>
        <ShapeEditor
          v-for="k in COMPONENT_KINDS"
          :key="k"
          :model-value="tokens.components?.[k]"
          :label="KIND_LABELS[k]"
          :kind="k"
          :palette="palette"
          :base-radius="tokens.radius"
          :errors="sub(`components.${k}`)"
          @update:model-value="setShape(k, $event)"
        />
      </div>
    </details>

    <details class="group rounded-xl border border-border">
      <summary class="flex cursor-pointer list-none items-center justify-between p-3 text-sm font-semibold text-fg">Portada y productos <ChevronDown class="h-4 w-4 transition group-open:rotate-180" aria-hidden="true" /></summary>
      <div class="space-y-4 border-t border-border p-3">
        <fieldset>
          <legend class="mb-1.5 text-[13px] font-medium text-fg">Patrón decorativo de la portada</legend>
          <div class="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Patrón decorativo">
            <button
              v-for="pt in PATTERNS"
              :key="pt"
              type="button"
              role="radio"
              :aria-checked="tokens.pattern === pt"
              :title="PATTERN_DESCRIPTIONS[pt]"
              :class="cn('flex w-[54px] flex-col items-center gap-1 rounded-lg border p-1.5 text-[11px] transition-colors', tokens.pattern === pt ? 'border-primary bg-primary/10 text-primary' : 'border-border text-fg-muted hover:bg-muted')"
              @click="tokens.pattern = pt"
            >
              <span class="relative block h-7 w-full overflow-hidden rounded" :style="{ background: palette.primarySoft, color: palette.primaryText }"><PatternBg :pattern="pt" :opacity="pt === 'noise' ? 0.45 : 0.5" :scale="0.6" :colors="[palette.primary, palette.accent, palette.primaryText]" /></span>
              {{ PATTERN_LABELS[pt] }}
            </button>
          </div>
          <p class="mt-1.5 text-xs text-fg-muted">{{ PATTERN_DESCRIPTIONS[tokens.pattern] }}</p>
        </fieldset>
        <HeaderStylePicker v-model="tokens.headerStyle" :palette="palette" />
        <FormField label="Distribución de productos" for="gs-layout">
          <Select id="gs-layout" v-model="tokens.template" :options="layoutOptions" />
        </FormField>
        <fieldset>
          <legend class="mb-1.5 text-[13px] font-medium text-fg">Tarjeta de producto</legend>
          <div class="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Tarjeta de producto">
            <button
              v-for="c in CARD_STYLES"
              :key="c"
              type="button"
              role="radio"
              :aria-checked="tokens.cardStyle === c"
              :title="CARD_DESCRIPTIONS[c]"
              :class="cn('flex min-w-0 flex-col items-center gap-1 rounded-lg border p-1.5 text-[11px] transition-colors', tokens.cardStyle === c ? 'border-primary bg-primary/10 text-primary' : 'border-border text-fg-muted hover:bg-muted')"
              @click="tokens.cardStyle = c"
            >
              <span class="relative flex h-10 w-full items-center justify-center overflow-hidden rounded" :style="{ background: c === 'glass' ? `linear-gradient(135deg, ${palette.primary}, ${palette.accent})` : palette.background }" aria-hidden="true">
                <span class="relative block h-7 w-6" :style="cardCss(c, palette, 4)" :data-card="c">
                  <span class="block h-4 w-full" :style="{ background: c === 'glass' ? 'rgb(255 255 255 / .35)' : palette.primarySoft }" />
                  <span v-if="c !== 'full-image'" class="mx-[3px] mt-[3px] block h-[2px] rounded opacity-50" :style="{ background: c === 'glass' ? '#fff' : palette.text }" />
                  <span v-else class="absolute inset-x-0 bottom-0 block h-3 bg-gradient-to-t from-black/60" />
                </span>
              </span>
              <span class="w-full truncate text-center">{{ CARD_LABELS[c] }}</span>
            </button>
          </div>
          <p class="mt-1.5 text-xs text-fg-muted">{{ CARD_DESCRIPTIONS[tokens.cardStyle] }}</p>
        </fieldset>
        <FormField label="Espaciado" for="gs-density">
          <Select id="gs-density" v-model="tokens.density" :options="DENSITIES.map((d) => ({ value: d, label: DENSITY_LABELS[d] }))" />
        </FormField>
        <Segmented v-model="tokens.imageRatio" :options="IMAGE_RATIOS" :labels="IMAGE_RATIO_LABELS" label="Forma de las fotos" wrap />
        <Segmented v-model="tokens.gridColumns" :options="GRID_COLUMNS" :labels="GRID_COLUMN_LABELS" label="Columnas en computador" />
      </div>
    </details>

    <details class="group rounded-xl border border-border">
      <summary class="flex cursor-pointer list-none items-center justify-between p-3 text-sm font-semibold text-fg">Animaciones <ChevronDown class="h-4 w-4 transition group-open:rotate-180" aria-hidden="true" /></summary>
      <div class="space-y-2 border-t border-border p-3">
        <Segmented v-model="tokens.motion" :options="MOTIONS" :labels="MOTION_LABELS" label="Movimiento al hacer scroll y al pasar el cursor" wrap />
        <p class="text-xs text-fg-muted">{{ MOTION_DESCRIPTIONS[tokens.motion ?? 'subtle'] }}.</p>
        <p class="text-xs text-fg-muted">Respeta la opción «reducir movimiento» del dispositivo de tus clientes: si la tienen activada, no verán animaciones.</p>
      </div>
    </details>
  </div>
</template>
