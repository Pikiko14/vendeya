<script setup lang="ts">
import {
  isSampleTestimonial,
  SECTION_BACKGROUNDS,
  SECTION_VARIANTS,
  sectionVariant,
  type Palette,
  type SectionBackground,
  type SectionStyle,
  type ThemeTokens,
} from '@vendeya/shared';
import { ArrowDown, ArrowUp, Copy, ExternalLink, Eye, EyeOff, RotateCcw, Sparkles, Trash2, Wand2 } from 'lucide-vue-next';
import { routerKey } from 'vue-router';
import { computed, inject, ref } from 'vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Switch from '@/components/ui/Switch.vue';
import Tabs from '@/components/ui/Tabs.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { cn } from '@/lib/utils';
import {
  BACKGROUND_LABELS,
  CATEGORY_SHAPE_LABELS,
  categoryDisplayOf,
  SECTION_LABELS,
  setCategoryDisplay,
  VARIANT_DESCRIPTIONS,
  VARIANT_LABELS,
  type EditableSection,
  type SectionVariantName,
} from './api';
import BannerEditor from './BannerEditor.vue';
import ButtonsEditor from './ButtonsEditor.vue';
import ColorInput from './ColorInput.vue';
import {
  contrastInfo,
  convertCtaToButtons,
  effectiveText,
  isWideImage,
  sectionTextKeys,
  setSectionStyle,
  setSectionText,
  templateHasSection,
  type InspectorTab,
} from './editor';
import HeroOptions from './HeroOptions.vue';
import IconPicker from './IconPicker.vue';
import ItemsEditor from './ItemsEditor.vue';
import { paletteFor } from './look';
import MediaUpload from './MediaUpload.vue';
import ShapeEditor from './ShapeEditor.vue';
import SpacingBackground from './SpacingBackground.vue';
import TextOverrides from './TextOverrides.vue';
import VariantGlyph from './VariantGlyph.vue';

/** Inspector de una sección: Contenido / Estilo / Avanzado. Edita la sección en sitio. */
const props = defineProps<{
  section: EditableSection;
  tokens: ThemeTokens;
  palette: Palette;
  errors: Record<string, string>;
  categories: { name: string; slug: string }[];
  /** Posición de la sección (para los botones subir/bajar). */
  index?: number;
  total?: number;
}>();
const emit = defineEmits<{ duplicate: []; remove: []; reset: []; move: [dir: -1 | 1]; ai: [] }>();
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
const pickedProducts = computed(() => (has('featured', 'offers', 'bestsellers') ? (s.value.productIds?.length ?? 0) : 0));
const pickedCategories = computed(() => (has('categories') ? (s.value.categoryIds?.length ?? 0) : 0));
const sampleTestimonials = computed(() => has('testimonials') && (s.value.items ?? []).some((i) => isSampleTestimonial(i)));
const isBanner = computed(() => has('imageBanner'));
const textHidden = computed(() => has('hero') && !!s.value.hero?.hideText);
const showText = computed(() => !isBanner.value);
const showBody = computed(() => !has('announcement', 'products', 'imageBanner'));
const showEyebrow = computed(() => !has('announcement', 'imageBanner'));
const showButtons = computed(() => !has('products', 'imageBanner'));
const hasItems = computed(() => has('benefits', 'gallery', 'brands', 'testimonials', 'faq'));
const hasImage = computed(() => has('hero', 'banner'));
const textKeys = computed(() => sectionTextKeys(s.value.type));
const titleLabel = computed(() => (s.value.type === 'announcement' ? 'Texto del anuncio' : 'Título'));

/** Sugerencia de «mostrar solo la imagen» cuando se sube una imagen ancha (tipo banner) a la portada. */
const suggestImageOnly = ref(false);
function onMainUploaded(m: { key: string; url: string; width: number; height: number }) {
  s.value.mediaKey = m.key;
  s.value.mediaUrl = m.url;
  suggestImageOnly.value = s.value.type === 'hero' && !s.value.hero?.hideText && isWideImage(m.width, m.height);
}
function clearMain() {
  delete s.value.mediaKey;
  s.value.mediaUrl = null;
  suggestImageOnly.value = false;
}
function applyImageOnly() {
  s.value.hero = { ...(s.value.hero ?? {}), hideText: true };
  suggestImageOnly.value = false;
}
// Categorías: imágenes y forma.
const catDisplay = computed(() => categoryDisplayOf(s.value));
const catShapes = Object.entries(CATEGORY_SHAPE_LABELS) as [keyof typeof CATEGORY_SHAPE_LABELS, string][];
const router = inject(routerKey, null);
/** Enlace a Productos › Categorías en otra pestaña (el editor sigue abierto con el autoguardado). */
const categoriesHref = computed(() => {
  try {
    return router?.resolve({ name: 'categories' }).href ?? '/productos/categorias';
  } catch {
    return '/productos/categorias';
  }
});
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
  setSectionStyle(s.value, k, v);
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

const showCols = computed(() => !has('announcement', 'hero', 'whatsapp', 'banner', 'imageBanner'));

// ── Avanzado ──
const canReset = computed(() => templateHasSection(s.value.type, props.tokens));
const errorList = computed(() => Object.entries(props.errors));
</script>

<template>
  <div class="space-y-4">
    <!-- Acciones rápidas de la sección -->
    <div class="flex flex-wrap items-center gap-1 rounded-lg bg-muted/50 p-1" role="toolbar" aria-label="Acciones de la sección">
      <Button variant="ghost" size="icon-sm" :disabled="index === undefined || index <= 0" aria-label="Subir sección" title="Subir sección" @click="emit('move', -1)"><ArrowUp class="h-4 w-4" /></Button>
      <Button variant="ghost" size="icon-sm" :disabled="index === undefined || total === undefined || index >= total - 1" aria-label="Bajar sección" title="Bajar sección" @click="emit('move', 1)"><ArrowDown class="h-4 w-4" /></Button>
      <Button variant="ghost" size="icon-sm" aria-label="Duplicar sección" title="Duplicar sección" @click="emit('duplicate')"><Copy class="h-4 w-4" /></Button>
      <Button variant="ghost" size="icon-sm" :aria-label="s.enabled ? 'Ocultar sección' : 'Mostrar sección'" :title="s.enabled ? 'Ocultar sección' : 'Mostrar sección'" :aria-pressed="!s.enabled" @click="s.enabled = !s.enabled">
        <Eye v-if="s.enabled" class="h-4 w-4" /><EyeOff v-else class="h-4 w-4" />
      </Button>
      <span class="flex-1" />
      <Button variant="ghost" size="sm" class="text-primary" data-testid="seccion-ia" title="Describe el cambio y la IA rediseña solo esta sección" @click="emit('ai')"><Sparkles class="h-4 w-4" /> Cambiar con IA</Button>
      <Button variant="ghost" size="icon-sm" class="text-danger" aria-label="Eliminar sección" title="Eliminar sección" @click="emit('remove')"><Trash2 class="h-4 w-4" /></Button>
    </div>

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
      <!-- Productos y categorías elegidos (por la IA o por ti); sin elección se muestran solos -->
      <div v-if="pickedProducts" class="flex items-center justify-between gap-2 rounded-lg bg-muted/50 p-2.5 text-xs text-fg-muted" data-testid="productos-elegidos">
        <span>Muestra {{ pickedProducts }} {{ pickedProducts === 1 ? 'producto elegido' : 'productos elegidos' }}.</span>
        <Button variant="ghost" size="sm" @click="s.productIds = undefined">Mostrar automáticamente</Button>
      </div>
      <div v-if="pickedCategories" class="flex items-center justify-between gap-2 rounded-lg bg-muted/50 p-2.5 text-xs text-fg-muted">
        <span>Muestra {{ pickedCategories }} {{ pickedCategories === 1 ? 'categoría elegida' : 'categorías elegidas' }}.</span>
        <Button variant="ghost" size="sm" @click="s.categoryIds = undefined">Mostrar todas</Button>
      </div>
      <Alert v-if="sampleTestimonials" variant="warning" class="text-xs" data-testid="testimonios-ejemplo">
        Estos testimonios son <strong>textos de ejemplo</strong>. Reemplázalos por opiniones reales de tus clientes antes de mostrar la sección; mientras tengan ejemplos, no se publican.
      </Alert>
      <BannerEditor v-if="isBanner" :section="s" :categories="categories" :errors="sub('slides')" />

      <!-- Portada: imagen primero, con el interruptor de «solo imagen» a la mano -->
      <div v-if="has('hero')" class="space-y-3" data-field="media">
        <p class="text-[13px] font-medium text-fg">Imagen de portada</p>
        <MediaUpload :url="s.mediaUrl" :has-key="!!s.mediaKey" label="Imagen de portada" removable @uploaded="onMainUploaded" @remove="clearMain" />
        <p class="text-xs text-fg-muted">JPG, PNG o WebP de hasta 5 MB. La optimizamos y quitamos los metadatos.</p>
        <Alert v-if="suggestImageOnly" variant="info" class="text-xs">
          <p>Tu imagen es ancha, como un banner. Si ya trae texto, muéstrala sola para que el título y los botones no la tapen.</p>
          <Button size="sm" variant="outline" class="mt-2" @click="applyImageOnly"><Sparkles class="h-4 w-4" /> Mostrar solo la imagen</Button>
        </Alert>
        <HeroOptions :section="s" part="media" :errors="errors" />
      </div>

      <p v-if="textHidden" class="rounded-lg bg-muted/60 p-2.5 text-xs text-fg-muted">
        Los textos y botones están ocultos en tu tienda. Los conservamos por si vuelves a mostrarlos.
      </p>
      <div v-if="showText" :class="cn('space-y-4', textHidden && 'opacity-50')">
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

      <div v-if="hasImage && !has('hero')" data-field="media">
        <p class="mb-1.5 text-[13px] font-medium text-fg">Imagen del banner</p>
        <MediaUpload :url="s.mediaUrl" :has-key="!!s.mediaKey" label="Imagen del banner" removable @uploaded="onMainUploaded" @remove="clearMain" />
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

      <section v-if="has('categories')" class="space-y-3 rounded-lg border border-border p-3" data-field="categoryDisplay">
        <h3 class="text-[13px] font-medium text-fg">Imágenes de las categorías</h3>
        <Switch
          :id="fid('cat-img')"
          :model-value="catDisplay.showImages"
          label="Mostrar imágenes de las categorías"
          description="Las categorías sin imagen muestran sus iniciales."
          @update:model-value="(v: boolean) => setCategoryDisplay(s, 'showImages', v)"
        />
        <fieldset v-if="catDisplay.showImages">
          <legend class="mb-1.5 text-xs font-medium text-fg">Forma</legend>
          <div class="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Forma de las imágenes de categoría">
            <button
              v-for="[shape, label] in catShapes"
              :key="shape"
              type="button"
              role="radio"
              :aria-checked="catDisplay.shape === shape"
              :class="cn('inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors', catDisplay.shape === shape ? 'border-primary bg-primary/10 text-primary' : 'border-border text-fg-muted hover:bg-muted')"
              @click="setCategoryDisplay(s, 'shape', shape)"
            >
              <span aria-hidden="true" :class="cn('inline-block h-3 w-3 border border-current', shape === 'circle' ? 'rounded-full' : shape === 'square' ? 'rounded-[2px]' : 'h-3.5 w-2.5 rounded-[3px]')" />{{ label }}
            </button>
          </div>
        </fieldset>
        <p class="text-xs text-fg-muted">
          Sube o cambia las imágenes en
          <a :href="categoriesHref" target="_blank" rel="noopener" class="inline-flex items-center gap-0.5 font-medium text-primary hover:underline">Productos › Categorías<ExternalLink class="h-3 w-3" aria-hidden="true" /></a>.
        </p>
        <p v-if="errors.categoryDisplay || errors['categoryDisplay.shape']" class="text-xs text-danger" role="alert">{{ errors.categoryDisplay || errors['categoryDisplay.shape'] }}</p>
      </section>

      <section v-if="hasItems" class="space-y-2">
        <h3 class="text-[13px] font-medium text-fg">Elementos</h3>
        <ItemsEditor :section="s" :errors="sub('items')" />
      </section>

      </div>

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

      <HeroOptions v-if="has('hero')" :section="s" part="layout" :errors="errors" />

      <SpacingBackground :section="s" :errors="errors" :show-align="!isBanner" :show-bg-image="!has('products', 'announcement')">
        <template #color>
      <fieldset v-if="s.type !== 'products'" class="space-y-3" data-field="style.bg">
        <legend class="mb-1.5 text-xs font-medium text-fg">Color de fondo</legend>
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

        </template>
      </SpacingBackground>

      <fieldset v-if="showCols" class="space-y-3">
        <legend class="mb-1.5 text-[13px] font-medium text-fg">Columnas</legend>
        <div class="grid grid-cols-2 gap-2">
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
        <ShapeEditor v-if="!isBanner" :model-value="st.card" label="Tarjetas" kind="card" :palette="palette" :base-radius="tokens.radius" :errors="sub('style.card')" data-field="style.card" @update:model-value="setStyle('card', $event)" />
        <ShapeEditor v-if="showButtons" :model-value="st.button" label="Botones" kind="button" :palette="palette" :base-radius="tokens.radius" :errors="sub('style.button')" data-field="style.button" @update:model-value="setStyle('button', $event)" />
      </fieldset>
    </div>

    <!-- ─────────── Avanzado ─────────── -->
    <div v-show="tab === 'advanced'" class="space-y-4">
      <div class="space-y-3">
        <p class="text-xs text-fg-muted">Para ocultarla solo en celulares o computadores, usa «Estilo › Espaciado y fondo».</p>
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
