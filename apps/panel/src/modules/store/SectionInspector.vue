<script setup lang="ts">
import {
  ALIGNS,
  PADDINGS,
  SECTION_BACKGROUNDS,
  SECTION_VARIANTS,
  sectionVariant,
  WIDTHS,
  type Palette,
  type SectionBackground,
  type SectionStyle,
  type ThemeTokens,
} from '@vendeya/shared';
import { Copy, ImagePlus, RotateCcw, Trash2, Wand2 } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Switch from '@/components/ui/Switch.vue';
import Tabs from '@/components/ui/Tabs.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { notifyError } from '@/lib/notify';
import { cn } from '@/lib/utils';
import { toast } from '@/stores/toast';
import { BACKGROUND_LABELS, cleanStyle, SECTION_LABELS, storeApi, VARIANT_DESCRIPTIONS, VARIANT_LABELS, type EditableSection, type SectionVariantName } from './api';
import ButtonsEditor from './ButtonsEditor.vue';
import ColorInput from './ColorInput.vue';
import { contrastInfo, convertCtaToButtons, effectiveText, sectionTextKeys, setSectionText, templateHasSection, type InspectorTab } from './editor';
import IconPicker from './IconPicker.vue';
import ItemsEditor from './ItemsEditor.vue';
import { paletteFor } from './look';
import ShapeEditor from './ShapeEditor.vue';
import TextOverrides from './TextOverrides.vue';
import VariantGlyph from './VariantGlyph.vue';

/** Inspector de una sección: Contenido / Estilo / Avanzado. Edita la sección en sitio. */
const props = defineProps<{
  section: EditableSection;
  tokens: ThemeTokens;
  palette: Palette;
  errors: Record<string, string>;
  categories: { name: string; slug: string }[];
}>();
const emit = defineEmits<{ duplicate: []; remove: []; reset: [] }>();
const tab = defineModel<InspectorTab>('tab', { default: 'content' });

const s = computed(() => props.section);
const has = (...types: EditableSection['type'][]) => types.includes(s.value.type);
const sub = (prefix: string) =>
  Object.fromEntries(
    Object.entries(props.errors)
      .filter(([k]) => k === prefix || k.startsWith(`${prefix}.`))
      .map(([k, v]) => [k === prefix ? '' : k.slice(prefix.length + 1), v]),
  );
const fid = (k: string) => `si-${k}-${s.value.id}`;

// ── Contenido ──
const showBody = computed(() => !has('announcement', 'products'));
const showEyebrow = computed(() => !has('announcement'));
const showButtons = computed(() => !has('products'));
const hasItems = computed(() => has('benefits', 'gallery', 'brands', 'testimonials', 'faq'));
const hasImage = computed(() => has('hero', 'banner'));
const textKeys = computed(() => sectionTextKeys(s.value.type));
const titleLabel = computed(() => (s.value.type === 'announcement' ? 'Texto del anuncio' : 'Título'));

const uploading = ref(false);
async function uploadMain(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) return toast.error('La imagen supera 5 MB');
  uploading.value = true;
  try {
    const r = await storeApi.media(file);
    s.value.mediaKey = r.key;
    s.value.mediaUrl = r.url;
  } catch (err) {
    notifyError(err, 'No se pudo subir la imagen');
  } finally {
    uploading.value = false;
  }
}
function clearMain() {
  delete s.value.mediaKey;
  s.value.mediaUrl = null;
}
const endsAtLocal = computed(() => (s.value.endsAt ? new Date(new Date(s.value.endsAt).getTime() - 5 * 3_600_000).toISOString().slice(0, 16) : ''));
function setEndsAt(v: string | number | null | undefined) {
  if (v) s.value.endsAt = new Date(`${v}:00-05:00`).toISOString();
  else delete s.value.endsAt;
}

// ── Estilo ──
const variants = computed(() => SECTION_VARIANTS[s.value.type] as readonly SectionVariantName[]);
const currentVariant = computed(() => sectionVariant(s.value));
const st = computed<SectionStyle>(() => s.value.style ?? {});
function setStyle<K extends keyof SectionStyle>(k: K, v: SectionStyle[K] | undefined) {
  const next = { ...(s.value.style ?? {}) } as SectionStyle;
  if (v === undefined) delete next[k];
  else next[k] = v;
  const clean = cleanStyle(next);
  if (clean) s.value.style = clean;
  else delete s.value.style;
}
const custom = computed(() => !!st.value.bg);
const swatches = computed(() =>
  SECTION_BACKGROUNDS.map((bg) => {
    const p = paletteFor(props.palette, bg);
    return { bg, label: BACKGROUND_LABELS[bg], background: p.background, text: p.text, dot: p.primary };
  }),
);
const currentBg = computed<SectionBackground>(() => s.value.background ?? 'default');
function usePreset(bg: SectionBackground) {
  s.value.background = bg === 'default' ? undefined : bg;
  for (const k of ['bg', 'gradientTo', 'gradientAngle', 'text', 'accent'] as const) setStyle(k, undefined);
}
function useCustom() {
  const p = paletteFor(props.palette, s.value.background);
  setStyle('bg', p.background);
}
const ends = computed(() => (st.value.bg ? [st.value.bg, ...(st.value.gradientTo ? [st.value.gradientTo] : [])] : []));
const textContrast = computed(() => {
  const t = effectiveText(st.value);
  return t && ends.value.length ? contrastInfo(t, ends.value, 4.5) : null;
});
const accentContrast = computed(() => (st.value.accent && ends.value.length ? contrastInfo(st.value.accent, ends.value, 3) : null));
const previewBg = computed(() =>
  st.value.bg ? (st.value.gradientTo ? `linear-gradient(${st.value.gradientAngle ?? 135}deg, ${st.value.bg}, ${st.value.gradientTo})` : st.value.bg) : undefined,
);

const PADDING_LABELS = { none: 'Sin', sm: 'S', md: 'M', lg: 'L', xl: 'XL' } as const;
const ALIGN_LABELS = { left: 'Izquierda', center: 'Centro' } as const;
const WIDTH_LABELS = { narrow: 'Angosto', normal: 'Normal', wide: 'Ancho', full: 'Completo' } as const;
const showCols = computed(() => !has('announcement', 'hero', 'whatsapp', 'banner'));

// ── Avanzado ──
const canReset = computed(() => templateHasSection(s.value.type, props.tokens));
const errorList = computed(() => Object.entries(props.errors));
</script>

<template>
  <div class="space-y-4">
    <Tabs
      v-model="tab"
      label="Opciones de la sección"
      :tabs="[
        { value: 'content', label: 'Contenido' },
        { value: 'style', label: 'Estilo' },
        { value: 'advanced', label: 'Avanzado' },
      ]"
    />

    <Alert v-if="errorList.length" variant="danger" class="text-xs">
      Hay {{ errorList.length === 1 ? 'un campo' : `${errorList.length} campos` }} por corregir en esta sección: no se guardará ni publicará hasta resolverlo.
    </Alert>

    <!-- ─────────── Contenido ─────────── -->
    <div v-show="tab === 'content'" class="space-y-4">
      <FormField v-if="showEyebrow" label="Etiqueta superior" :for="fid('eyebrow')" :error="errors.eyebrow" hint="Texto pequeño sobre el título (opcional).">
        <Input :id="fid('eyebrow')" v-model="s.eyebrow" data-field="eyebrow" maxlength="60" :invalid="!!errors.eyebrow" />
      </FormField>
      <FormField :label="titleLabel" :for="fid('title')" :error="errors.title">
        <Input :id="fid('title')" v-model="s.title" data-field="title" maxlength="80" :invalid="!!errors.title" />
      </FormField>
      <FormField v-if="!has('announcement')" label="Subtítulo" :for="fid('subtitle')" :error="errors.subtitle">
        <Input :id="fid('subtitle')" v-model="s.subtitle" data-field="subtitle" maxlength="200" :invalid="!!errors.subtitle" />
      </FormField>
      <FormField v-if="showBody" label="Párrafo" :for="fid('body')" :error="errors.body" hint="Texto plano, hasta 600 caracteres.">
        <Textarea :id="fid('body')" v-model="s.body" data-field="body" :rows="3" maxlength="600" :invalid="!!errors.body" />
      </FormField>
      <div v-if="!has('products')">
        <p class="mb-1.5 text-[13px] font-medium text-fg">Ícono de la sección</p>
        <IconPicker v-model="s.icon" label="Ícono de la sección" data-field="icon" />
        <p v-if="errors.icon" class="mt-1 text-xs text-danger" role="alert">{{ errors.icon }}</p>
      </div>

      <FormField v-if="s.type === 'offers'" label="Termina (hora de Colombia)" :for="fid('end')" hint="Muestra una cuenta regresiva." :error="errors.endsAt">
        <Input :id="fid('end')" :model-value="endsAtLocal" data-field="endsAt" type="datetime-local" @update:model-value="setEndsAt" />
      </FormField>

      <div v-if="hasImage" data-field="media">
        <p class="mb-1.5 text-[13px] font-medium text-fg">{{ s.type === 'hero' ? 'Imagen de portada' : 'Imagen del banner' }}</p>
        <div class="flex items-center gap-3">
          <img v-if="s.mediaUrl" :src="s.mediaUrl" alt="Imagen de la sección" class="h-14 w-24 rounded-lg object-cover" />
          <label class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-muted">
            <ImagePlus class="h-4 w-4" aria-hidden="true" />{{ uploading ? 'Subiendo…' : s.mediaUrl || s.mediaKey ? 'Cambiar' : 'Subir imagen' }}
            <input type="file" accept="image/jpeg,image/png,image/webp" class="sr-only" :disabled="uploading" @change="uploadMain" />
          </label>
          <button v-if="s.mediaKey" type="button" class="text-sm text-danger hover:underline" @click="clearMain">Quitar</button>
        </div>
        <p class="mt-1 text-xs text-fg-muted">JPG, PNG o WebP de hasta 5 MB. La optimizamos y quitamos los metadatos.</p>
      </div>

      <section v-if="showButtons" class="space-y-2">
        <h3 class="text-[13px] font-medium text-fg">Botones</h3>
        <div v-if="s.ctaLabel && !s.buttons?.length" class="space-y-2 rounded-lg bg-muted/50 p-2.5">
          <FormField label="Texto del botón (versión anterior)" :for="fid('cta')" :error="errors.ctaLabel">
            <Input :id="fid('cta')" v-model="s.ctaLabel" data-field="ctaLabel" maxlength="30" />
          </FormField>
          <Button variant="outline" size="sm" @click="convertCtaToButtons(s)"><Wand2 class="h-4 w-4" /> Convertir en botones</Button>
          <p class="text-xs text-fg-muted">Con los botones nuevos eliges ícono, acción (WhatsApp, enlace, categoría…) y estilo.</p>
        </div>
        <ButtonsEditor v-else v-model="s.buttons" :categories="categories" :errors="sub('buttons')" />
      </section>

      <section v-if="hasItems" class="space-y-2">
        <h3 class="text-[13px] font-medium text-fg">Elementos</h3>
        <ItemsEditor :section="s" :errors="sub('items')" />
      </section>

      <section v-if="textKeys.length" class="space-y-2">
        <h3 class="text-[13px] font-medium text-fg">Textos internos</h3>
        <p class="text-xs text-fg-muted">Déjalos vacíos para usar el texto predeterminado.</p>
        <TextOverrides :entries="textKeys" :values="s.texts" :errors="sub('texts')" field-prefix="texts" @set="(k, v) => setSectionText(s, k, v)" />
      </section>
    </div>

    <!-- ─────────── Estilo ─────────── -->
    <div v-show="tab === 'style'" class="space-y-5">
      <fieldset v-if="variants.length > 1" data-field="variant">
        <legend class="mb-1.5 text-[13px] font-medium text-fg">Diseño de la sección</legend>
        <div class="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Diseño de la sección">
          <button
            v-for="v in variants"
            :key="v"
            type="button"
            role="radio"
            :aria-checked="currentVariant === v"
            :class="cn('inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors', currentVariant === v ? 'border-primary bg-primary/10 text-primary' : 'border-border text-fg-muted hover:bg-muted')"
            :title="VARIANT_DESCRIPTIONS[v]"
            @click="s.variant = v"
          >
            <VariantGlyph :variant="v" />{{ VARIANT_LABELS[v] }}
          </button>
        </div>
        <p class="mt-1.5 text-xs text-fg-muted">{{ VARIANT_DESCRIPTIONS[currentVariant as SectionVariantName] }}</p>
      </fieldset>

      <fieldset v-if="s.type !== 'products'" class="space-y-3" data-field="style.bg">
        <legend class="mb-1.5 text-[13px] font-medium text-fg">Fondo y colores</legend>
        <div class="inline-flex rounded-lg bg-muted p-0.5" role="radiogroup" aria-label="Tipo de fondo">
          <button type="button" role="radio" :aria-checked="!custom" :class="cn('rounded-md px-2.5 py-1 text-xs', !custom ? 'bg-surface font-medium text-fg shadow-sm' : 'text-fg-muted')" @click="usePreset(currentBg)">Predefinido</button>
          <button type="button" role="radio" :aria-checked="custom" :class="cn('rounded-md px-2.5 py-1 text-xs', custom ? 'bg-surface font-medium text-fg shadow-sm' : 'text-fg-muted')" @click="!custom && useCustom()">Personalizado</button>
        </div>
        <div v-if="!custom" class="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Fondo de la sección">
          <button
            v-for="w in swatches"
            :key="w.bg"
            type="button"
            role="radio"
            :aria-checked="currentBg === w.bg"
            :aria-label="w.label"
            :title="w.label"
            :class="cn('relative flex h-9 w-11 items-center justify-center rounded-lg border text-xs font-semibold transition', currentBg === w.bg ? 'border-primary ring-2 ring-primary ring-offset-1' : 'border-border hover:scale-105')"
            :style="{ background: w.background, color: w.text }"
            @click="usePreset(w.bg)"
          >
            Aa<span class="absolute bottom-1 right-1 h-1.5 w-1.5 rounded-full" :style="{ background: w.dot }" />
          </button>
        </div>
        <div v-else class="space-y-3">
          <div class="flex h-14 items-center justify-center gap-2 rounded-lg border border-border text-sm font-semibold" :style="{ background: previewBg, color: effectiveText(st) }" aria-hidden="true">
            Texto de ejemplo <span v-if="st.accent" class="rounded px-1.5 py-0.5 text-xs" :style="{ background: st.accent, color: st.bg }">Acento</span>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <ColorInput :model-value="st.bg" label="Fondo" data-field="style.bg" :error="errors['style.bg']" @update:model-value="setStyle('bg', $event)" />
            <ColorInput :model-value="st.gradientTo" label="Degradado hasta" clearable placeholder="Sin degradado" data-field="style.gradientTo" :error="errors['style.gradientTo']" @update:model-value="setStyle('gradientTo', $event)" />
          </div>
          <div v-if="st.gradientTo">
            <label :for="fid('angle')" class="mb-1 flex justify-between text-xs text-fg"><span>Ángulo del degradado</span><span class="text-fg-muted">{{ st.gradientAngle ?? 135 }}°</span></label>
            <input :id="fid('angle')" type="range" min="0" max="360" step="5" :value="st.gradientAngle ?? 135" class="w-full accent-[rgb(var(--primary))]" @input="setStyle('gradientAngle', Number(($event.target as HTMLInputElement).value))" />
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <ColorInput :model-value="st.text" label="Texto" clearable data-field="style.text" :error="errors['style.text']" @update:model-value="setStyle('text', $event)" />
              <p v-if="textContrast" :class="cn('mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium', textContrast.pass ? 'bg-success/15 text-success' : 'bg-danger/15 text-danger')" role="status">
                {{ textContrast.ratio.toFixed(2) }}:1 · {{ textContrast.pass ? 'Cumple AA' : 'No cumple AA' }}
              </p>
            </div>
            <div>
              <ColorInput :model-value="st.accent" label="Acento" clearable data-field="style.accent" :error="errors['style.accent']" @update:model-value="setStyle('accent', $event)" />
              <p v-if="accentContrast" :class="cn('mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium', accentContrast.pass ? 'bg-success/15 text-success' : 'bg-danger/15 text-danger')" role="status">
                {{ accentContrast.ratio.toFixed(2) }}:1 · {{ accentContrast.pass ? 'Cumple (3:1)' : 'Poco contraste' }}
              </p>
            </div>
          </div>
          <p class="text-xs text-fg-muted">El texto debe tener contraste 4.5:1 con el fondo (en ambos extremos del degradado); si no, no se puede guardar.</p>
        </div>
      </fieldset>

      <fieldset class="space-y-3">
        <legend class="mb-1.5 text-[13px] font-medium text-fg">Espaciado y distribución</legend>
        <div>
          <p class="mb-1 text-xs text-fg">Espacio vertical</p>
          <div class="inline-flex rounded-lg bg-muted p-0.5" role="radiogroup" aria-label="Espacio vertical" data-field="style.paddingY">
            <button type="button" role="radio" :aria-checked="!st.paddingY" :class="cn('rounded-md px-2 py-1 text-xs', !st.paddingY ? 'bg-surface font-medium text-fg shadow-sm' : 'text-fg-muted')" @click="setStyle('paddingY', undefined)">Auto</button>
            <button v-for="p in PADDINGS" :key="p" type="button" role="radio" :aria-checked="st.paddingY === p" :class="cn('rounded-md px-2 py-1 text-xs', st.paddingY === p ? 'bg-surface font-medium text-fg shadow-sm' : 'text-fg-muted')" @click="setStyle('paddingY', p)">{{ PADDING_LABELS[p] }}</button>
          </div>
        </div>
        <div class="flex flex-wrap gap-4">
          <div>
            <p class="mb-1 text-xs text-fg">Alineación</p>
            <div class="inline-flex rounded-lg bg-muted p-0.5" role="radiogroup" aria-label="Alineación" data-field="style.align">
              <button type="button" role="radio" :aria-checked="!st.align" :class="cn('rounded-md px-2 py-1 text-xs', !st.align ? 'bg-surface font-medium text-fg shadow-sm' : 'text-fg-muted')" @click="setStyle('align', undefined)">Auto</button>
              <button v-for="a in ALIGNS" :key="a" type="button" role="radio" :aria-checked="st.align === a" :class="cn('rounded-md px-2 py-1 text-xs', st.align === a ? 'bg-surface font-medium text-fg shadow-sm' : 'text-fg-muted')" @click="setStyle('align', a)">{{ ALIGN_LABELS[a] }}</button>
            </div>
          </div>
          <div>
            <p class="mb-1 text-xs text-fg">Ancho</p>
            <div class="inline-flex rounded-lg bg-muted p-0.5" role="radiogroup" aria-label="Ancho del contenido" data-field="style.width">
              <button type="button" role="radio" :aria-checked="!st.width" :class="cn('rounded-md px-2 py-1 text-xs', !st.width ? 'bg-surface font-medium text-fg shadow-sm' : 'text-fg-muted')" @click="setStyle('width', undefined)">Auto</button>
              <button v-for="w in WIDTHS" :key="w" type="button" role="radio" :aria-checked="st.width === w" :class="cn('rounded-md px-2 py-1 text-xs', st.width === w ? 'bg-surface font-medium text-fg shadow-sm' : 'text-fg-muted')" @click="setStyle('width', w)">{{ WIDTH_LABELS[w] }}</button>
            </div>
          </div>
        </div>
        <div v-if="showCols" class="grid grid-cols-2 gap-2">
          <div>
            <label :for="fid('cd')" class="mb-1 block text-xs text-fg">Columnas en computador</label>
            <select :id="fid('cd')" class="h-9 w-full rounded-lg border border-border bg-surface px-2 text-xs text-fg" :value="st.colsDesktop ?? ''" @change="setStyle('colsDesktop', Number(($event.target as HTMLSelectElement).value) || undefined)">
              <option value="">Auto</option>
              <option v-for="n in 6" :key="n" :value="n">{{ n }}</option>
            </select>
          </div>
          <div>
            <label :for="fid('cm')" class="mb-1 block text-xs text-fg">Columnas en celular</label>
            <select :id="fid('cm')" class="h-9 w-full rounded-lg border border-border bg-surface px-2 text-xs text-fg" :value="st.colsMobile ?? ''" @change="setStyle('colsMobile', Number(($event.target as HTMLSelectElement).value) || undefined)">
              <option value="">Auto</option>
              <option v-for="n in 3" :key="n" :value="n">{{ n }}</option>
            </select>
          </div>
        </div>
      </fieldset>

      <fieldset class="space-y-2">
        <legend class="mb-1.5 text-[13px] font-medium text-fg">Forma (solo en esta sección)</legend>
        <ShapeEditor :model-value="st.container" label="Contenedor de la sección" kind="container" :palette="palette" :base-radius="0" :errors="sub('style.container')" data-field="style.container" @update:model-value="setStyle('container', $event)" />
        <ShapeEditor :model-value="st.card" label="Tarjetas" kind="card" :palette="palette" :base-radius="tokens.radius" :errors="sub('style.card')" data-field="style.card" @update:model-value="setStyle('card', $event)" />
        <ShapeEditor v-if="showButtons" :model-value="st.button" label="Botones" kind="button" :palette="palette" :base-radius="tokens.radius" :errors="sub('style.button')" data-field="style.button" @update:model-value="setStyle('button', $event)" />
      </fieldset>
    </div>

    <!-- ─────────── Avanzado ─────────── -->
    <div v-show="tab === 'advanced'" class="space-y-4">
      <div class="space-y-3">
        <Switch :id="fid('hm')" :model-value="!!st.hideOnMobile" label="Ocultar en celulares" @update:model-value="setStyle('hideOnMobile', $event || undefined)" />
        <Switch :id="fid('hd')" :model-value="!!st.hideOnDesktop" label="Ocultar en computadores" @update:model-value="setStyle('hideOnDesktop', $event || undefined)" />
        <p v-if="errors['style.hideOnDesktop']" class="text-xs text-danger" role="alert">{{ errors['style.hideOnDesktop'] }}</p>
        <Switch :id="fid('en')" v-model="s.enabled" label="Sección visible" description="Si la ocultas, se guarda pero no se muestra en la tienda." />
      </div>
      <FormField label="Identificador" :for="fid('id')" hint="Se usa para enlazar a esta sección. No se puede cambiar.">
        <Input :id="fid('id')" :model-value="s.id" readonly class="font-mono" />
      </FormField>
      <p class="text-xs text-fg-muted">Tipo: {{ SECTION_LABELS[s.type] }}</p>
      <div class="flex flex-col gap-2">
        <Button variant="outline" @click="emit('reset')"><RotateCcw class="h-4 w-4" /> Restablecer sección</Button>
        <p class="-mt-1 text-xs text-fg-muted">{{ canReset ? 'Vuelve a los textos y estilo de tu plantilla para este tipo de sección.' : 'Vuelve a los valores iniciales de este tipo de sección.' }}</p>
        <Button variant="outline" @click="emit('duplicate')"><Copy class="h-4 w-4" /> Duplicar sección</Button>
        <Button variant="outline" class="text-danger" @click="emit('remove')"><Trash2 class="h-4 w-4" /> Eliminar sección</Button>
      </div>
    </div>
  </div>
</template>
