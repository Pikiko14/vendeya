<script setup lang="ts">
import {
  applyTemplate,
  BUTTON_STYLES,
  CARD_STYLES,
  COLOR_MODES,
  contrastRatio,
  derivePalette,
  DENSITIES,
  findTemplate,
  GRID_COLUMNS,
  HEADER_STYLES,
  HEADING_CASES,
  IMAGE_RATIOS,
  PATTERNS,
  TEMPLATE_CATEGORIES,
  THEME_FONTS,
  THEME_TEMPLATES,
  themeTokensSchema,
  type SectionType,
  type StoreTemplate,
  type ThemeTokens,
} from '@vendeya/shared';
import { ArrowDown, ArrowUp, ExternalLink, Eye, EyeOff, GripVertical, LayoutTemplate, Monitor, Plus, Redo2, Smartphone, Undo2, Upload } from 'lucide-vue-next';
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import Dialog from '@/components/ui/Dialog.vue';
import FormField from '@/components/ui/FormField.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Switch from '@/components/ui/Switch.vue';
import Tabs from '@/components/ui/Tabs.vue';
import { notifyError } from '@/lib/notify';
import { cn, initials } from '@/lib/utils';
import { productsApi } from '@/modules/products/api';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';
import {
  addableTypes,
  BUTTON_LABELS,
  CARD_LABELS,
  cleanSections,
  colorsCustomized,
  contentCustomized,
  DENSITY_LABELS,
  fontStack,
  GRID_COLUMN_LABELS,
  HEADER_LABELS,
  HEADING_CASE_LABELS,
  IMAGE_RATIO_LABELS,
  loadFont,
  MAX_SECTIONS,
  MODE_LABELS,
  newSection,
  PATTERN_LABELS,
  SECTION_LABELS,
  storeApi,
  STOREFRONT_URL,
  SUGGESTED_PALETTES,
  TEMPLATE_INFO,
  type EditableSection,
} from './api';
import { buttonCss } from './look';
import PatternBg from './PatternBg.vue';
import SectionEditor from './SectionEditor.vue';
import Segmented from './Segmented.vue';
import StorePreview from './StorePreview.vue';
import TemplateGallery from './TemplateGallery.vue';
import TemplateThumb from './TemplateThumb.vue';
import { useDesignHistory } from './useDesignHistory';

type Tab = 'templates' | 'theme' | 'sections' | 'brand';
const auth = useAuthStore();
const loading = ref(true);
const saving = ref(false);
const tab = ref<Tab>('templates');
const device = ref<'phone' | 'desktop'>('phone');
const tokens = reactive<ThemeTokens>(themeTokensSchema.parse({}));
const sections = ref<EditableSection[]>([]);
const products = ref<{ id: string; name: string; price: number; thumbUrl: string | null; category?: string | null }[]>([]);
const logoUrl = ref<string | null>(null);
const expanded = ref<string | null>(null);

// ── Historial (deshacer / rehacer) ──
const { past, future, dirty, undo, redo, commit, markSaved } = useDesignHistory(tokens, sections);

function onKey(e: KeyboardEvent) {
  const t = e.target as HTMLElement;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    if (e.shiftKey) redo();
    else undo();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    redo();
  }
}
function onBeforeUnload(e: BeforeUnloadEvent) {
  if (dirty.value) e.preventDefault();
}
onMounted(() => {
  window.addEventListener('keydown', onKey);
  window.addEventListener('beforeunload', onBeforeUnload);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  window.removeEventListener('beforeunload', onBeforeUnload);
});
onBeforeRouteLeave(() => (dirty.value ? window.confirm('Tienes cambios sin publicar. ¿Salir de todas formas?') : true));

onMounted(async () => {
  try {
    const slug = auth.currentMerchant?.slug;
    const [t, p, prods, info] = await Promise.all([
      storeApi.theme(),
      storeApi.page(),
      productsApi.list({ pageSize: 8 }).catch(() => null),
      slug && auth.currentMerchant?.logoKey ? storeApi.publicInfo(slug).catch(() => null) : Promise.resolve(null),
    ]);
    Object.assign(tokens, t.tokens);
    sections.value = p.sections;
    products.value = (prods?.items ?? []).map((x) => ({ id: x.id, name: x.name, price: x.priceFrom, thumbUrl: x.thumbUrl, category: x.category?.name }));
    logoUrl.value = info?.logoUrl ?? null;
    markSaved(true);
  } catch (e) {
    notifyError(e, 'No pudimos cargar el diseño');
  } finally {
    loading.value = false;
  }
});

watch(() => [tokens.fontHeading, tokens.fontBody], ([a, b]) => [a, b].forEach((f) => f && loadFont(f)), { immediate: true });

// ── Plantillas ──
const currentTemplate = computed(() => (tokens.preset ? findTemplate(tokens.preset) : undefined));
const pending = ref<StoreTemplate | null>(null);
const keepColors = ref(true);
const keepContent = ref(true);
const applyOpen = computed({
  get: () => !!pending.value,
  set: (v: boolean) => {
    if (!v) pending.value = null;
  },
});
function chooseTemplate(t: StoreTemplate) {
  keepColors.value = colorsCustomized(tokens);
  keepContent.value = contentCustomized(tokens, sections.value);
  pending.value = t;
}
function confirmTemplate() {
  const t = pending.value;
  if (!t) return;
  commit(); // registra cambios pendientes para poder volver justo antes de la plantilla
  const next = applyTemplate(t, { tokens: { ...tokens }, sections: sections.value }, { keepColors: keepColors.value, keepContent: keepContent.value });
  Object.assign(tokens, next.tokens);
  sections.value = next.sections;
  commit();
  pending.value = null;
  expanded.value = null;
  toast.success(`Plantilla «${t.name}» aplicada`, 'Revisa la vista previa y publica cuando estés listo. Puedes deshacer con Ctrl+Z.');
}

// ── Tema ──
const palette = computed(() => derivePalette(tokens));
const primaryContrast = computed(() => contrastRatio(tokens.primary, tokens.mode === 'dark' ? '#0b0f17' : tokens.background));
const fontOptions = THEME_FONTS.map((f) => ({ value: f, label: f }));
const layoutOptions = THEME_TEMPLATES.map((t) => ({ value: t, label: `${TEMPLATE_INFO[t].label} — ${TEMPLATE_INFO[t].description}` }));
function applyPalette(c: { primary: string; accent: string; background: string }) {
  tokens.primary = c.primary;
  tokens.accent = c.accent;
  tokens.background = c.background;
}
const paletteActive = (c: { primary: string; accent: string; background: string }) =>
  (['primary', 'accent', 'background'] as const).every((k) => tokens[k].toLowerCase() === c[k].toLowerCase());
const templateColors = computed(() => (currentTemplate.value ? { name: `Plantilla ${currentTemplate.value.name}`, ...currentTemplate.value.tokens } : null));

// ── Secciones ──
const addOptions = computed(() => addableTypes(sections.value).map((t) => ({ value: t as SectionType | '', label: SECTION_LABELS[t] })));
const addType = ref<SectionType | ''>('');
function addSection() {
  const type = addType.value;
  if (!type) return;
  if (sections.value.length >= MAX_SECTIONS) return toast.error(`Máximo ${MAX_SECTIONS} secciones`);
  const s = newSection(type, sections.value);
  // El anuncio siempre va de primero (se muestra sobre el encabezado).
  sections.value = type === 'announcement' ? [s, ...sections.value] : [...sections.value, s];
  expanded.value = s.id;
  addType.value = '';
}
function move(i: number, d: -1 | 1) {
  const j = i + d;
  if (j < 0 || j >= sections.value.length) return;
  const next = [...sections.value];
  [next[i], next[j]] = [next[j]!, next[i]!];
  sections.value = next;
}
const dragFrom = ref<number | null>(null);
const dragOver = ref<number | null>(null);
function drop(to: number) {
  const from = dragFrom.value;
  dragFrom.value = dragOver.value = null;
  if (from === null || from === to) return;
  const next = [...sections.value];
  const [m] = next.splice(from, 1);
  next.splice(to, 0, m!);
  sections.value = next;
}
function removeSection(i: number) {
  sections.value = sections.value.filter((_, j) => j !== i);
}

// ── Marca ──
const uploadingLogo = ref(false);
async function uploadLogo(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  (e.target as HTMLInputElement).value = '';
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) return toast.error('El logo supera 5 MB');
  uploadingLogo.value = true;
  try {
    logoUrl.value = (await storeApi.logo(file)).url;
    toast.success('Logo actualizado', 'Ya se muestra en el encabezado de tu tienda.');
  } catch (err) {
    notifyError(err, 'No se pudo subir el logo');
  } finally {
    uploadingLogo.value = false;
  }
}

async function publish() {
  saving.value = true;
  try {
    commit();
    const [t, p] = await Promise.all([storeApi.setTheme({ ...tokens }), storeApi.setPage(cleanSections(sections.value))]);
    Object.assign(tokens, t.tokens);
    sections.value = p.sections;
    markSaved();
    toast.success('Diseño publicado', 'Tu catálogo ya muestra los cambios.');
  } catch (e) {
    notifyError(e, 'No se pudo publicar el diseño');
  } finally {
    saving.value = false;
  }
}

const storeName = computed(() => auth.currentMerchant?.name ?? 'Mi tienda');
const storeUrl = computed(() => `${STOREFRONT_URL}/t/${auth.currentMerchant?.slug ?? ''}`);
const wide = computed(() => tab.value === 'templates');
const previewDevice = computed(() => (wide.value ? 'phone' : device.value));
</script>

<template>
  <div class="page-container max-w-[1400px]">
    <PageHeader title="Diseño de la tienda" description="Elige una plantilla y personaliza colores, logo y secciones. La vista previa se actualiza en vivo.">
      <template #actions>
        <Button variant="ghost" size="icon" :disabled="!past.length" aria-label="Deshacer (Ctrl+Z)" title="Deshacer (Ctrl+Z)" @click="undo"><Undo2 class="h-4 w-4" /></Button>
        <Button variant="ghost" size="icon" :disabled="!future.length" aria-label="Rehacer (Ctrl+Shift+Z)" title="Rehacer (Ctrl+Shift+Z)" @click="redo"><Redo2 class="h-4 w-4" /></Button>
        <Button variant="outline" :href="storeUrl" target="_blank"><ExternalLink class="h-4 w-4" /> Ver tienda</Button>
        <Button :loading="saving" :disabled="!dirty" @click="publish"><Upload class="h-4 w-4" /> Publicar cambios</Button>
      </template>
    </PageHeader>

    <div v-if="loading" class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px]"><Skeleton class="h-96" /><Skeleton class="h-96" /></div>
    <div v-else :class="cn('grid items-start gap-6', wide ? 'xl:grid-cols-[minmax(0,1fr)_380px]' : 'xl:grid-cols-[440px_minmax(0,1fr)]')">
      <div class="min-w-0 space-y-4">
        <Tabs
          v-model="tab"
          label="Secciones del editor de diseño"
          :tabs="[
            { value: 'templates', label: 'Plantillas', icon: LayoutTemplate },
            { value: 'theme', label: 'Tema' },
            { value: 'sections', label: 'Secciones', count: sections.length },
            { value: 'brand', label: 'Marca' },
          ]"
        />

        <!-- ─────────── Plantillas ─────────── -->
        <template v-if="tab === 'templates'">
          <div v-if="currentTemplate" class="flex items-center gap-3 rounded-xl border border-border bg-surface p-3 shadow-card">
            <div class="w-24 shrink-0 overflow-hidden rounded-lg border border-border"><TemplateThumb :template="currentTemplate" /></div>
            <div class="min-w-0 flex-1">
              <p class="text-xs text-fg-muted">Tu tienda parte de la plantilla</p>
              <p class="truncate text-sm font-semibold text-fg">{{ currentTemplate.name }} <span class="font-normal text-fg-muted">· {{ TEMPLATE_CATEGORIES[currentTemplate.category] }}</span></p>
            </div>
            <Button variant="outline" size="sm" @click="tab = 'theme'">Personalizar</Button>
          </div>
          <TemplateGallery :current="tokens.preset" @select="chooseTemplate" />
        </template>

        <!-- ─────────── Tema ─────────── -->
        <template v-else-if="tab === 'theme'">
          <Card title="Colores">
            <div class="grid grid-cols-3 gap-3">
              <label v-for="c in [{ k: 'primary', l: 'Principal' }, { k: 'accent', l: 'Acento' }, { k: 'background', l: 'Fondo' }] as const" :key="c.k" class="block">
                <span class="mb-1.5 block text-[13px] font-medium text-fg">{{ c.l }}</span>
                <span class="flex items-center gap-2 rounded-lg border border-border bg-surface p-1.5 shadow-sm">
                  <input v-model="tokens[c.k]" type="color" class="h-7 w-9 cursor-pointer rounded border-0 bg-transparent" :aria-label="`Color ${c.l}`" />
                  <span class="font-mono text-[11px] uppercase text-fg-muted">{{ tokens[c.k] }}</span>
                </span>
              </label>
            </div>
            <Alert v-if="primaryContrast < 3" variant="info" class="mt-3">El color principal tiene poco contraste con el fondo; lo ajustamos automáticamente para cumplir WCAG AA.</Alert>
            <p class="mb-1.5 mt-4 text-[13px] font-medium text-fg">Combinaciones sugeridas</p>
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
            <div class="mt-4">
              <Segmented v-model="tokens.mode" :options="COLOR_MODES" :labels="MODE_LABELS" label="Modo de color" />
            </div>
          </Card>

          <Card title="Tipografía">
            <div class="grid gap-4 sm:grid-cols-2">
              <FormField label="Títulos" for="t-fh"><Select id="t-fh" v-model="tokens.fontHeading" :options="fontOptions" /></FormField>
              <FormField label="Texto" for="t-fb"><Select id="t-fb" v-model="tokens.fontBody" :options="fontOptions" /></FormField>
            </div>
            <div class="mt-3 rounded-lg border border-border p-3" :style="{ background: palette.background, color: palette.text }">
              <p class="text-lg font-bold leading-tight" :style="{ fontFamily: fontStack(tokens.fontHeading), textTransform: tokens.headingCase === 'upper' ? 'uppercase' : 'none', letterSpacing: tokens.headingCase === 'upper' ? '0.06em' : undefined }">Nueva colección</p>
              <p class="mt-0.5 text-sm" :style="{ fontFamily: fontStack(tokens.fontBody), color: palette.muted }">Así se verán los textos de tu tienda.</p>
            </div>
            <div class="mt-4">
              <Segmented v-model="tokens.headingCase" :options="HEADING_CASES" :labels="HEADING_CASE_LABELS" label="Títulos en" />
            </div>
          </Card>

          <Card title="Estilo">
            <div class="space-y-4">
              <Segmented v-model="tokens.headerStyle" :options="HEADER_STYLES" :labels="HEADER_LABELS" label="Encabezado" wrap />
              <Segmented v-model="tokens.buttonStyle" :options="BUTTON_STYLES" :labels="BUTTON_LABELS" label="Botones" wrap>
                <template #option="{ value }">
                  <span class="inline-block px-2 py-0.5 text-[11px] font-semibold" :style="buttonCss({ ...tokens, buttonStyle: value }, palette)">{{ BUTTON_LABELS[value] }}</span>
                </template>
              </Segmented>
              <fieldset>
                <legend class="mb-1.5 text-[13px] font-medium text-fg">Patrón decorativo de la portada</legend>
                <div class="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Patrón decorativo">
                  <button
                    v-for="pt in PATTERNS"
                    :key="pt"
                    type="button"
                    role="radio"
                    :aria-checked="tokens.pattern === pt"
                    :class="cn('flex w-[58px] flex-col items-center gap-1 rounded-lg border p-1.5 text-[11px] transition-colors', tokens.pattern === pt ? 'border-primary bg-primary/10 text-primary' : 'border-border text-fg-muted hover:bg-muted')"
                    @click="tokens.pattern = pt"
                  >
                    <span class="relative block h-8 w-full overflow-hidden rounded" :style="{ background: palette.primarySoft, color: palette.primaryText }"><PatternBg :pattern="pt" :opacity="0.5" :scale="0.6" /></span>
                    {{ PATTERN_LABELS[pt] }}
                  </button>
                </div>
              </fieldset>
              <FormField :label="`Redondeo de bordes: ${tokens.radius}px`" for="t-radius">
                <input id="t-radius" v-model.number="tokens.radius" type="range" min="0" max="24" step="1" class="w-full accent-[rgb(var(--primary))]" />
              </FormField>
            </div>
          </Card>

          <Card title="Productos">
            <div class="space-y-4">
              <FormField label="Distribución de productos" for="t-layout" hint="Avanzado: cómo se listan los productos en tu catálogo.">
                <Select id="t-layout" v-model="tokens.template" :options="layoutOptions" />
              </FormField>
              <div class="grid gap-4 sm:grid-cols-2">
                <FormField label="Tarjeta de producto" for="t-card">
                  <Select id="t-card" v-model="tokens.cardStyle" :options="CARD_STYLES.map((c) => ({ value: c, label: CARD_LABELS[c] }))" />
                </FormField>
                <FormField label="Espaciado" for="t-density">
                  <Select id="t-density" v-model="tokens.density" :options="DENSITIES.map((d) => ({ value: d, label: DENSITY_LABELS[d] }))" />
                </FormField>
              </div>
              <Segmented v-model="tokens.imageRatio" :options="IMAGE_RATIOS" :labels="IMAGE_RATIO_LABELS" label="Forma de las fotos" wrap />
              <Segmented v-model="tokens.gridColumns" :options="GRID_COLUMNS" :labels="GRID_COLUMN_LABELS" label="Columnas en computador" />
              <Switch id="t-wa" v-model="tokens.showWhatsappButton" label="Botón flotante de WhatsApp" />
            </div>
          </Card>
        </template>

        <!-- ─────────── Secciones ─────────── -->
        <template v-else-if="tab === 'sections'">
          <p class="text-sm text-fg-muted">Arrastra para reordenar. Oculta una sección para guardarla sin mostrarla. Abre cada una para cambiar su estilo, fondo y contenido.</p>
          <ul class="space-y-2">
            <li
              v-for="(s, i) in sections"
              :key="s.id"
              :class="cn('rounded-xl border bg-surface shadow-card transition-colors', dragOver === i ? 'border-primary' : 'border-border', !s.enabled && 'opacity-60')"
              draggable="true"
              @dragstart="dragFrom = i"
              @dragover.prevent="dragOver = i"
              @dragleave="dragOver = null"
              @drop.prevent="drop(i)"
            >
              <div class="flex items-center gap-2 p-3">
                <GripVertical class="h-4 w-4 shrink-0 cursor-grab text-fg-muted" aria-hidden="true" />
                <button type="button" class="min-w-0 flex-1 text-left" :aria-expanded="expanded === s.id" @click="expanded = expanded === s.id ? null : s.id">
                  <span class="block truncate text-sm font-medium text-fg">{{ s.title || SECTION_LABELS[s.type] }}</span>
                  <span class="block text-xs text-fg-muted">{{ SECTION_LABELS[s.type] }}<template v-if="!s.enabled"> · oculta</template></span>
                </button>
                <Button variant="ghost" size="icon-sm" :aria-label="`Subir ${s.title || SECTION_LABELS[s.type]}`" :disabled="i === 0" @click="move(i, -1)"><ArrowUp class="h-4 w-4" /></Button>
                <Button variant="ghost" size="icon-sm" :aria-label="`Bajar ${s.title || SECTION_LABELS[s.type]}`" :disabled="i === sections.length - 1" @click="move(i, 1)"><ArrowDown class="h-4 w-4" /></Button>
                <Button variant="ghost" size="icon-sm" :aria-label="s.enabled ? `Ocultar ${s.title || SECTION_LABELS[s.type]}` : `Mostrar ${s.title || SECTION_LABELS[s.type]}`" :aria-pressed="s.enabled" @click="s.enabled = !s.enabled">
                  <Eye v-if="s.enabled" class="h-4 w-4" /><EyeOff v-else class="h-4 w-4" />
                </Button>
              </div>
              <div v-if="expanded === s.id" class="border-t border-border p-3">
                <SectionEditor :section="s" :palette="palette" @remove="removeSection(i)" />
              </div>
            </li>
          </ul>
          <div class="flex gap-2">
            <Select v-model="addType" :options="addOptions" placeholder="Agregar sección…" aria-label="Tipo de sección" class="flex-1" />
            <Button variant="outline" :disabled="!addType || sections.length >= MAX_SECTIONS" @click="addSection"><Plus class="h-4 w-4" /> Agregar</Button>
          </div>
          <p class="text-xs text-fg-muted">{{ sections.length }}/{{ MAX_SECTIONS }} secciones</p>
        </template>

        <!-- ─────────── Marca ─────────── -->
        <template v-else>
          <Card title="Logo" description="Aparece en el encabezado de tu tienda. PNG, JPG o WebP de hasta 5 MB; lo procesamos y quitamos los metadatos.">
            <div class="flex items-center gap-4">
              <img v-if="logoUrl" :src="logoUrl" alt="Logo de la tienda" class="h-20 w-20 rounded-xl border border-border object-cover" />
              <span v-else class="flex h-20 w-20 items-center justify-center rounded-xl border border-dashed border-border text-center text-xs text-fg-muted">{{ auth.currentMerchant?.logoKey ? 'Logo cargado' : 'Sin logo' }}</span>
              <label class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted">
                <Upload class="h-4 w-4" aria-hidden="true" /> {{ uploadingLogo ? 'Subiendo…' : logoUrl || auth.currentMerchant?.logoKey ? 'Cambiar logo' : 'Subir logo' }}
                <input type="file" accept="image/jpeg,image/png,image/webp" class="sr-only" :disabled="uploadingLogo" @change="uploadLogo" />
              </label>
            </div>
            <p class="mb-1.5 mt-5 text-[13px] font-medium text-fg">Así se ve en el encabezado</p>
            <div
              class="flex items-center gap-2 rounded-lg px-3 py-2.5"
              :style="tokens.headerStyle === 'bold' ? { background: palette.primary, color: palette.onPrimary } : { background: palette.surface, color: palette.text, border: `1px solid ${palette.border}` }"
              :class="['centered', 'split'].includes(tokens.headerStyle) && 'justify-center'"
            >
              <img v-if="logoUrl" :src="logoUrl" alt="" class="h-8 w-8 object-cover" :style="{ borderRadius: `${tokens.radius}px` }" />
              <span v-else class="flex h-8 w-8 items-center justify-center text-xs font-bold" :style="tokens.headerStyle === 'bold' ? { background: palette.onPrimary, color: palette.primary, borderRadius: `${tokens.radius}px` } : { background: palette.primary, color: palette.onPrimary, borderRadius: `${tokens.radius}px` }">{{ initials(storeName) }}</span>
              <span class="text-sm font-semibold" :style="{ fontFamily: fontStack(tokens.fontHeading) }">{{ storeName }}</span>
            </div>
            <p class="mt-2 text-xs text-fg-muted">
              El logo se publica de inmediato. El estilo del encabezado ({{ HEADER_LABELS[tokens.headerStyle] }}) lo cambias en
              <button type="button" class="font-medium text-primary hover:underline" @click="tab = 'theme'">Tema</button>.
            </p>
          </Card>
          <Card title="Dirección de tu tienda">
            <p class="text-sm text-fg-muted">Tu catálogo está en</p>
            <a :href="storeUrl" target="_blank" rel="noopener noreferrer" class="mt-1 inline-flex items-center gap-1.5 break-all font-medium text-primary hover:underline">{{ storeUrl }} <ExternalLink class="h-3.5 w-3.5" aria-hidden="true" /></a>
            <p class="mt-3 text-sm text-fg-muted">
              ¿Quieres tu propio dominio?
              <RouterLink :to="{ name: 'store-domain' }" class="font-medium text-primary hover:underline">Configura un dominio propio</RouterLink>
            </p>
          </Card>
        </template>
      </div>

      <div class="min-w-0 xl:sticky xl:top-20">
        <div class="mb-3 flex items-center justify-between gap-2">
          <p class="text-sm font-medium text-fg">Vista previa <span v-if="dirty" class="ml-1 rounded-full bg-warning/15 px-2 py-0.5 text-xs text-warning">Sin publicar</span></p>
          <div v-if="!wide" class="inline-flex rounded-lg bg-muted p-0.5" role="radiogroup" aria-label="Dispositivo">
            <button type="button" role="radio" :aria-checked="device === 'phone'" :class="cn('flex items-center gap-1 rounded-md px-2.5 py-1 text-xs', device === 'phone' ? 'bg-surface text-fg shadow-sm' : 'text-fg-muted')" @click="device = 'phone'">
              <Smartphone class="h-3.5 w-3.5" /> Celular
            </button>
            <button type="button" role="radio" :aria-checked="device === 'desktop'" :class="cn('flex items-center gap-1 rounded-md px-2.5 py-1 text-xs', device === 'desktop' ? 'bg-surface text-fg shadow-sm' : 'text-fg-muted')" @click="device = 'desktop'">
              <Monitor class="h-3.5 w-3.5" /> Escritorio
            </button>
          </div>
        </div>
        <StorePreview :tokens="tokens" :sections="sections" :device="previewDevice" :store-name="storeName" :logo-url="logoUrl" :products="products" />
      </div>
    </div>

    <Dialog v-model:open="applyOpen" :title="pending ? `Usar la plantilla «${pending.name}»` : ''" :description="pending ? TEMPLATE_CATEGORIES[pending.category] : ''" size="md">
      <div v-if="pending" class="space-y-4">
        <div class="overflow-hidden rounded-xl border border-border"><TemplateThumb :template="pending" /></div>
        <p class="text-sm text-fg-muted">{{ pending.description }}</p>
        <div class="space-y-2.5 rounded-lg bg-muted/50 p-3">
          <Checkbox v-model="keepColors">
            Conservar mis colores
            <span class="block text-xs text-fg-muted">Mantiene tu color principal, de acento y de fondo.</span>
          </Checkbox>
          <Checkbox v-model="keepContent">
            Conservar mis textos e imágenes
            <span class="block text-xs text-fg-muted">Usa tus títulos, fotos y elementos en las secciones del mismo tipo.</span>
          </Checkbox>
        </div>
        <p class="text-xs text-fg-muted">Las secciones que la plantilla no usa se guardan ocultas, no se pierden. Nada se publica hasta que presiones «Publicar cambios», y puedes deshacer.</p>
      </div>
      <template #footer>
        <Button variant="outline" @click="pending = null">Cancelar</Button>
        <Button @click="confirmTemplate"><LayoutTemplate class="h-4 w-4" /> Aplicar plantilla</Button>
      </template>
    </Dialog>
  </div>
</template>
