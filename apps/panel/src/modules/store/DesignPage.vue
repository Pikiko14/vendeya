<script setup lang="ts">
import {
  applyTemplate,
  derivePalette,
  findTemplate,
  PANEL_SOURCE,
  PREVIEW_QUERY,
  TEMPLATE_CATEGORIES,
  themeTokensSchema,
  type PreviewDevice,
  type PreviewSelection,
  type SectionType,
  type StoreCopy,
  type StoreDesign,
  type StoreTemplate,
  type ThemeTokens,
} from '@vendeya/shared';
import {
  AlertCircle,
  Check,
  CloudOff,
  ExternalLink,
  Eye,
  LayoutTemplate,
  Loader2,
  Monitor,
  MoreHorizontal,
  Pencil,
  Redo2,
  RotateCcw,
  Sparkles,
  Smartphone,
  Tablet,
  Trash2,
  Undo2,
  Upload,
  Wand2,
} from 'lucide-vue-next';
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';
import Button from '@/components/ui/Button.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import Dialog from '@/components/ui/Dialog.vue';
import DropdownItem from '@/components/ui/DropdownItem.vue';
import DropdownMenu from '@/components/ui/DropdownMenu.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { confirm } from '@/composables/useConfirm';
import { toApiError } from '@/lib/errors';
import { notifyError } from '@/lib/notify';
import { cn } from '@/lib/utils';
import { productsApi } from '@/modules/products/api';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { useUiStore } from '@/stores/ui';
import {
  AI_TEMPLATE_CREDITS,
  asStoreTemplate,
  colorsCustomized,
  contentCustomized,
  loadFont,
  MAX_SECTIONS,
  newSection,
  SECTION_LABELS,
  storeApi,
  STOREFRONT_URL,
  toDesignPayload,
  type AiAdjustResult,
  type AiAdjustScope,
  type AiImagesResult,
  type CustomCss,
  type EditableDesign,
  type EditableSection,
  type SavedTemplate,
} from './api';
import AiAdjustDialog from './AiAdjustDialog.vue';
import AiTemplateDialog from './AiTemplateDialog.vue';
import MyTemplates from './MyTemplates.vue';
import {
  buildPreviewMedia,
  customCssAccess,
  describeErrorKey,
  duplicateSection,
  errorsFor,
  fieldSelectors,
  FOOTER_TEXT_KEYS,
  isFixedLayer,
  layerLabel,
  moveInList,
  resetSection,
  resetToTemplate,
  tabForField,
  validateDesign,
  type EditorView,
  type InspectorTab,
} from './editor';
import FixedInspector from './FixedInspector.vue';
import GlobalStyles from './GlobalStyles.vue';
import LayersPanel from './LayersPanel.vue';
import PreviewFrame from './PreviewFrame.vue';
import SectionInspector from './SectionInspector.vue';
import TemplateGallery from './TemplateGallery.vue';
import TemplateThumb from './TemplateThumb.vue';
import { timeAgo, useAutosave } from './useAutosave';
import { useDesignHistory } from './useDesignHistory';
import { useCssCheck } from './useCssCheck';
import { usePreviewBridge } from './usePreviewBridge';

/** El editor de CSS (y su validador con css-tree) se carga solo al abrir ese panel. */
const CustomCssPanel = defineAsyncComponent(() => import('./CustomCssPanel.vue'));

const auth = useAuthStore();
const ui = useUiStore();
const loading = ref(true);
const loadError = ref(false);
const publishing = ref(false);
const tokens = reactive<ThemeTokens>(themeTokensSchema.parse({}));
const sections = ref<EditableSection[]>([]);
const copy = ref<Record<string, string>>({});
const customCss = ref<CustomCss | null>(null);
const hasDraft = ref(false);
const publishedAt = ref<string | null>(null);
const products = ref<{ id: string; name: string; price: number; thumbUrl: string | null; category?: string | null }[]>([]);
const categories = ref<{ name: string; slug: string }[]>([]);
const logoUrl = ref<string | null>(null);

const view = ref<EditorView>({ kind: 'layer', id: '@header' });
const inspectorTab = ref<InspectorTab>('content');
const device = ref<PreviewDevice>('mobile');
const mobileView = ref<'edit' | 'preview'>('edit');
const inspectorEl = ref<HTMLElement | null>(null);

const slug = computed(() => auth.currentMerchant?.slug ?? '');
const storeName = computed(() => auth.currentMerchant?.name ?? 'Mi tienda');
const storeUrl = computed(() => `${STOREFRONT_URL}/t/${slug.value}`);
const storeOrigin = (() => {
  try {
    return new URL(STOREFRONT_URL).origin;
  } catch {
    return window.location.origin;
  }
})();
const previewSrc = computed(() => `${storeUrl.value}?${PREVIEW_QUERY}=1`);
const palette = computed(() => derivePalette(tokens));

// ── CSS personalizado (Pro / Distribuidor, dueño o administrador) ──
const cssAccess = computed(() => customCssAccess((f) => auth.can(f), auth.role));
/** Solo se envía con acceso: sin plan, el API rechaza CSS y el publicado se conserva tal cual. */
const cssForPayload = computed(() => (cssAccess.value === 'ok' ? customCss.value : null));
/** Origen de las imágenes de la tienda (para validar `url()` en el navegador; el API tiene la última palabra). */
const assetsOrigin = computed(() => {
  const urls = [logoUrl.value, ...sections.value.flatMap((s) => [s.mediaUrl, s.style?.bgMediaUrl, ...(s.slides ?? []).map((b) => b.mediaUrl)])];
  for (const u of urls) {
    if (!u || !/^https?:\/\//i.test(u)) continue;
    try {
      return new URL(u).origin;
    } catch {
      /* siguiente */
    }
  }
  return null;
});
const cssCheck = useCssCheck({
  source: () => customCss.value?.source ?? '',
  active: () => cssAccess.value === 'ok',
  assetsOrigin: () => assetsOrigin.value,
  server: (source) => storeApi.validateCss(source),
});

// ── Diseño derivado: carga útil limpia, validación y huella ──
const payload = computed(() => toDesignPayload(tokens, sections.value, copy.value, { customCss: cssForPayload.value }));
const payloadKey = computed(() => JSON.stringify(payload.value));
const validation = computed(() => {
  const v = validateDesign(tokens, sections.value, copy.value, cssForPayload.value);
  const n = cssForPayload.value?.source.trim() ? cssCheck.issues.value.length : 0;
  if (!n) return v;
  const errors = { ...v.errors, '@customCss': n === 1 ? 'El CSS tiene un error' : `El CSS tiene ${n} errores` };
  const first = v.first ?? { key: '@customCss', message: errors['@customCss'] };
  return { ok: false, errors, first };
});
const media = computed(() => buildPreviewMedia(sections.value, logoUrl.value));

// ── Historial ──
const history = useDesignHistory(tokens, sections, { copy, customCss });
const { past, future, undo, redo, commit } = history;

// ── Autoguardado del borrador ──
const autosave = useAutosave({
  source: () => payloadKey.value,
  canSave: () => validation.value.ok && !cssCheck.checking.value,
  save: async () => {
    const r = await storeApi.saveDraft(payload.value);
    hasDraft.value = true;
    return r.draftUpdatedAt;
  },
  delay: 1500,
});
const now = ref(Date.now());
const clock = setInterval(() => (now.value = Date.now()), 30_000);
const statusText = computed(() => {
  switch (autosave.status.value) {
    case 'saving':
      return 'Guardando…';
    case 'pending':
      return 'Cambios sin guardar';
    case 'saved':
      return `Borrador guardado ${timeAgo(autosave.savedAt.value, now.value)}`;
    case 'error':
      return 'Error al guardar el borrador';
    case 'invalid':
      return 'Corrige los errores para guardar';
    default:
      return hasDraft.value ? 'Borrador guardado' : 'Todo publicado';
  }
});
const canPublish = computed(() => !publishing.value && validation.value.ok && !cssCheck.checking.value && (hasDraft.value || autosave.unsaved.value));
// Al terminar la revisión del CSS se reintenta el autoguardado que quedó en espera.
watch(cssCheck.checking, (busy) => {
  if (!busy) autosave.schedule();
});

// ── Vista previa en vivo ──
const previewRef = ref<InstanceType<typeof PreviewFrame> | null>(null);
const frameKey = ref(0);
const frameEl = computed(() => (previewRef.value?.frame as HTMLIFrameElement | null | undefined) ?? null);
const selectedId = computed(() => (view.value.kind === 'layer' ? view.value.id : view.value.kind === 'css' ? '@css' : '@global'));
let selectFromStore = false;
const bridge = usePreviewBridge({
  storeOrigin,
  frame: frameEl,
  version: () => `${payloadKey.value}|${JSON.stringify(media.value)}`,
  payload: () => ({ source: PANEL_SOURCE, type: 'design', design: payload.value, media: media.value }),
  selection: () => (view.value.kind === 'layer' ? { sectionId: view.value.id } : null),
  onSelect: (sel) => selectFromPreview(sel),
});
function reloadPreview() {
  bridge.fallback.value = false;
  frameKey.value++;
  bridge.start();
}

// ── Carga ──
function applyDesign(d: EditableDesign) {
  const next = themeTokensSchema.parse(d.tokens ?? {});
  for (const k of Object.keys(tokens) as (keyof ThemeTokens)[]) if (!(k in next)) delete tokens[k];
  Object.assign(tokens, next);
  sections.value = JSON.parse(JSON.stringify(d.sections ?? [])) as EditableSection[];
  copy.value = { ...((d.copy ?? {}) as Record<string, string>) };
  customCss.value = d.customCss && typeof d.customCss.source === 'string' ? { source: d.customCss.source, enabled: !!d.customCss.enabled } : null;
}

async function load() {
  loading.value = true;
  loadError.value = false;
  try {
    const [d, prods, info] = await Promise.all([
      storeApi.design(),
      productsApi.list({ pageSize: 8 }).catch(() => null),
      slug.value ? storeApi.publicInfo(slug.value).catch(() => null) : Promise.resolve(null),
    ]);
    applyDesign(d.draft ?? d.published);
    hasDraft.value = !!d.draft;
    publishedAt.value = d.publishedAt;
    products.value = (prods?.items ?? []).map((x) => ({ id: x.id, name: x.name, price: x.priceFrom, thumbUrl: x.thumbUrl, category: x.category?.name }));
    logoUrl.value = info?.logoUrl ?? null;
    categories.value = (info?.categories ?? []).map((c) => ({ name: c.name, slug: c.slug }));
    history.markSaved(true);
    autosave.markSaved(d.draft ? d.draftUpdatedAt : null);
  } catch (e) {
    loadError.value = true;
    notifyError(e, 'No pudimos cargar el diseño');
  } finally {
    loading.value = false;
  }
  await nextTick();
  bridge.start();
}

watch(() => [tokens.fontHeading, tokens.fontBody], ([a, b]) => [a, b].forEach((f) => f && loadFont(f)), { immediate: true });

// ── Selección ──
const selectedSection = computed(() => (view.value.kind === 'layer' ? sections.value.find((s) => s.id === (view.value as { id: string }).id) : undefined));

function selectLayer(id: string) {
  view.value = { kind: 'layer', id };
  inspectorTab.value = 'content';
}
watch(selectedId, (id) => {
  if (selectFromStore) {
    selectFromStore = false;
    return;
  }
  bridge.select(id === '@global' || id === '@css' ? null : { sectionId: id });
});

async function focusField(field?: string, item?: number) {
  await nextTick();
  const root = inspectorEl.value;
  if (!root) return;
  for (const sel of fieldSelectors(field, item)) {
    const el = root.querySelector<HTMLElement>(sel);
    if (!el) continue;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const target = el.matches('input, textarea, select, button') ? el : el.querySelector<HTMLElement>('input, textarea, select, button');
    target?.focus({ preventScroll: true });
    return;
  }
}

function selectFromPreview(sel: PreviewSelection) {
  if (!isFixedLayer(sel.sectionId) && !sections.value.some((s) => s.id === sel.sectionId)) return;
  if (selectedId.value !== sel.sectionId) selectFromStore = true;
  view.value = { kind: 'layer', id: sel.sectionId, field: sel.field, item: sel.item };
  inspectorTab.value = tabForField(sel.field);
  mobileView.value = 'edit';
  void focusField(sel.field, sel.item);
}

function goToError(key: string) {
  if (key.startsWith('@customCss')) view.value = { kind: 'css' };
  else if (key.startsWith('@tokens')) view.value = { kind: 'global' };
  else if (key.startsWith('@copy')) {
    const k = key.split('.')[1] ?? '';
    selectLayer((FOOTER_TEXT_KEYS as string[]).includes(k) ? '@footer' : '@header');
    void focusField(`copy.${k}`);
  } else if (!key.startsWith('@')) {
    const [id, ...rest] = key.split('.');
    const field = rest.join('.');
    view.value = { kind: 'layer', id: id!, field };
    inspectorTab.value = tabForField(field);
    void focusField(field || undefined);
  }
  mobileView.value = 'edit';
}

// ── Capas ──
function moveSection(from: number, to: number) {
  sections.value = moveInList(sections.value, from, to);
}
function moveSelected(dir: -1 | 1) {
  const s = selectedSection.value;
  if (!s) return;
  const i = sections.value.indexOf(s);
  moveSection(i, i + dir);
  bridge.select({ sectionId: s.id });
}
function toggleSection(i: number) {
  const s = sections.value[i];
  if (s) s.enabled = !s.enabled;
}
function duplicateAt(i: number) {
  if (sections.value.length >= MAX_SECTIONS) return toast.error(`Máximo ${MAX_SECTIONS} secciones`);
  const s = sections.value[i];
  if (!s) return;
  const copyS = duplicateSection(s, sections.value);
  const next = [...sections.value];
  next.splice(i + 1, 0, copyS);
  sections.value = next;
  selectLayer(copyS.id);
}
async function removeAt(i: number) {
  const s = sections.value[i];
  if (!s) return;
  const ok = await confirm({ title: `¿Eliminar «${layerLabel(s)}»?`, description: 'Puedes recuperarla con Deshacer (Ctrl+Z) mientras no recargues la página. Si solo quieres que no se vea, ocúltala.', confirmLabel: 'Eliminar', danger: true });
  if (!ok) return;
  sections.value = sections.value.filter((_, j) => j !== i);
  if (selectedId.value === s.id) view.value = { kind: 'global' };
}
function addSection(type: SectionType) {
  if (sections.value.length >= MAX_SECTIONS) return toast.error(`Máximo ${MAX_SECTIONS} secciones`);
  const s = newSection(type, sections.value);
  const next = [...sections.value];
  const at = type === 'announcement' ? 0 : selectedSection.value ? sections.value.indexOf(selectedSection.value) + 1 : next.length;
  next.splice(at, 0, s);
  sections.value = next;
  selectLayer(s.id);
}
function resetSelected() {
  const s = selectedSection.value;
  if (!s) return;
  const i = sections.value.indexOf(s);
  confirm({ title: '¿Restablecer esta sección?', description: 'Se reemplazan sus textos, botones, elementos y estilo por los de la plantilla. Puedes deshacer.', confirmLabel: 'Restablecer' }).then((ok) => {
    if (!ok) return;
    const next = [...sections.value];
    next[i] = resetSection(s, tokens);
    sections.value = next;
    toast.success('Sección restablecida');
  });
}

// ── Plantillas ──
const galleryOpen = ref(false);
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
/** Extra de plantillas propias o de la IA: textos globales y CSS (las del catálogo no traen). */
const pendingExtra = ref<{ source: 'ai' | 'mine'; copy?: StoreCopy; customCss?: CustomCss } | null>(null);
const pendingLabel = computed(() => (!pending.value ? '' : pendingExtra.value?.source === 'ai' ? 'Creada con IA' : pendingExtra.value ? 'Mis plantillas' : TEMPLATE_CATEGORIES[pending.value.category]));
function chooseTemplate(t: StoreTemplate) {
  keepColors.value = colorsCustomized(tokens);
  keepContent.value = contentCustomized(tokens, sections.value);
  pendingExtra.value = null;
  pending.value = t;
}

// ── Plantillas con IA y "Mis plantillas" ──
const aiOpen = ref(false);
function openAi() {
  if (!auth.can('ai')) return ui.showUpgrade({ feature: 'ai' });
  aiOpen.value = true;
}
/** Diseño actual (para guardarlo como plantilla propia). */
const currentDesign = (): StoreDesign => payload.value;
function useAiTemplate(p: { name: string; design: EditableDesign }) {
  aiOpen.value = false;
  // Lo que pidió el comercio es el estilo de la IA: por defecto no se mezclan sus colores ni textos.
  keepColors.value = false;
  keepContent.value = false;
  pendingExtra.value = { source: 'ai', copy: p.design.copy, customCss: p.design.customCss };
  pending.value = asStoreTemplate(p, { ai: true });
}

// ── IA sobre el borrador: ajustar la tienda, nueva sección o cambiar una sección ──
const adjustOpen = ref(false);
const adjustScope = ref<AiAdjustScope>('store');
const adjustSection = ref<EditableSection | null>(null);
const adjustPosition = ref<number | undefined>(undefined);
function openAdjust(scope: AiAdjustScope, section: EditableSection | null = null) {
  if (!auth.can('ai')) return ui.showUpgrade({ feature: 'ai' });
  if (!validation.value.ok) return toast.error('Primero corrige los errores del diseño', 'La IA trabaja sobre tu borrador y este tiene campos por corregir.');
  adjustScope.value = scope;
  adjustSection.value = section;
  if (scope === 'newSection') {
    // Debajo de la sección seleccionada o, si no hay, antes del listado de productos.
    const sel = sections.value.findIndex((x) => x.id === selectedId.value);
    const prod = sections.value.findIndex((x) => x.type === 'products');
    adjustPosition.value = sel >= 0 ? sel + 1 : prod >= 0 ? prod : sections.value.length;
  }
  adjustOpen.value = true;
}
/** Aplica el resultado de la IA como borrador (un solo paso de deshacer). */
function applyAdjust(r: AiAdjustResult) {
  commit();
  if (r.design) applyDesign(r.design);
  else if (r.section) {
    const next = [...sections.value];
    const i = r.replaces ? next.findIndex((x) => x.id === r.replaces) : -1;
    if (i >= 0) next.splice(i, 1, r.section);
    else next.splice(Math.min(r.position ?? next.length, next.length), 0, r.section);
    sections.value = next;
    view.value = { kind: 'layer', id: r.section.id };
  }
  commit();
}
function applyAiImages(r: AiImagesResult) {
  commit();
  applyDesign(r.design);
  commit();
}
function useSavedTemplate(t: SavedTemplate) {
  keepColors.value = false;
  keepContent.value = false;
  pendingExtra.value = { source: 'mine', copy: t.design.copy, customCss: t.design.customCss };
  pending.value = asStoreTemplate(t);
}
function confirmTemplate() {
  const t = pending.value;
  if (!t) return;
  commit();
  const next = applyTemplate(t, { tokens: { ...tokens }, sections: sections.value }, { keepColors: keepColors.value, keepContent: keepContent.value });
  Object.assign(tokens, next.tokens);
  sections.value = next.sections;
  const extra = pendingExtra.value;
  if (extra?.copy && !keepContent.value) copy.value = { ...copy.value, ...(extra.copy as Record<string, string>) };
  if (extra?.customCss && cssAccess.value === 'ok') customCss.value = { ...extra.customCss };
  commit();
  pending.value = null;
  pendingExtra.value = null;
  galleryOpen.value = false;
  view.value = { kind: 'global' };
  toast.success(`Plantilla «${t.name}» aplicada`, 'Se guarda como borrador. Publica cuando estés listo; puedes deshacer con Ctrl+Z.');
}
async function resetTemplate() {
  if (!currentTemplate.value) return toast.info('Tu tienda no parte de una plantilla', 'Elige una en «Plantillas».');
  const ok = await confirm({
    title: `¿Restablecer la plantilla «${currentTemplate.value.name}»?`,
    description: 'Vuelven los colores, estilos, textos y secciones originales de la plantilla. Tus secciones con fotos se conservan ocultas. Puedes deshacer.',
    confirmLabel: 'Restablecer plantilla',
    danger: true,
  });
  if (!ok) return;
  const r = resetToTemplate({ ...tokens }, sections.value);
  if (!r) return;
  commit();
  for (const k of Object.keys(tokens) as (keyof ThemeTokens)[]) if (!(k in r.tokens)) delete tokens[k];
  Object.assign(tokens, r.tokens);
  sections.value = r.sections;
  commit();
  view.value = { kind: 'global' };
  toast.success('Plantilla restablecida');
}

// ── Logo (se publica de inmediato) ──
const uploadingLogo = ref(false);
async function uploadLogo(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) return toast.error('El logo supera 5 MB');
  uploadingLogo.value = true;
  try {
    logoUrl.value = (await storeApi.logo(file)).url;
    toast.success('Logo actualizado', 'Ya se muestra en la cabecera de tu tienda.');
  } catch (err) {
    notifyError(err, 'No se pudo subir el logo');
  } finally {
    uploadingLogo.value = false;
  }
}

// ── Publicar / descartar ──
async function publish() {
  if (!validation.value.ok) {
    const f = validation.value.first;
    toast.error('Corrige los errores antes de publicar', f ? `${describeErrorKey(f.key, sections.value)}: ${f.message}` : undefined);
    if (f) goToError(f.key);
    return;
  }
  publishing.value = true;
  try {
    commit();
    await autosave.settle();
    const r = await storeApi.publish(payload.value);
    applyDesign(r.published);
    hasDraft.value = false;
    publishedAt.value = r.publishedAt;
    history.markSaved();
    autosave.markSaved(null);
    toast.custom({
      variant: 'success',
      title: 'Diseño publicado',
      description: 'Tu tienda ya muestra los cambios.',
      action: { label: 'Ver tienda', onClick: () => window.open(storeUrl.value, '_blank', 'noopener') },
    });
  } catch (e) {
    if (!(await showCssRejection(e))) notifyError(e, 'No se pudo publicar el diseño');
  } finally {
    publishing.value = false;
  }
}

/**
 * Si el servidor rechazó el CSS personalizado, muestra sus errores por línea en el panel de CSS.
 * Usa los errores de la respuesta y, si no vienen, los pide al validador del servidor.
 */
async function showCssRejection(e: unknown): Promise<boolean> {
  const src = cssForPayload.value?.source ?? '';
  if (!src.trim()) return false;
  const err = toApiError(e);
  let list = err.errors ?? [];
  if (!list.length && err.status === 400 && /css/i.test(err.messages.join(' '))) {
    const r = await storeApi.validateCss(src).catch(() => null);
    list = r && !r.ok ? r.errors : [];
  }
  if (!list.length) return false;
  cssCheck.setServerIssues(list);
  view.value = { kind: 'css' };
  mobileView.value = 'edit';
  toast.error('El servidor rechazó el CSS personalizado', 'Revisa las líneas marcadas en «CSS personalizado».');
  return true;
}
async function discard() {
  const ok = await confirm({
    title: '¿Descartar los cambios sin publicar?',
    description: 'Se borra el borrador y el editor vuelve al diseño que tu tienda muestra ahora. No se puede deshacer.',
    confirmLabel: 'Descartar cambios',
    danger: true,
  });
  if (!ok) return;
  try {
    await autosave.settle();
    const r = await storeApi.discardDraft();
    applyDesign(r.published);
    hasDraft.value = false;
    history.markSaved(true);
    autosave.markSaved(null);
    toast.success('Cambios descartados');
  } catch (e) {
    notifyError(e, 'No se pudieron descartar los cambios');
  }
}

// ── Teclado, salida y visibilidad ──
function onKey(e: KeyboardEvent) {
  const t = e.target as HTMLElement;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable) return;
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
  if (autosave.unsaved.value) {
    void autosave.flush();
    e.preventDefault();
  }
}
function onHide() {
  if (document.visibilityState === 'hidden') void autosave.flush();
}
function onBlur() {
  void autosave.flush();
}
onMounted(() => {
  window.addEventListener('keydown', onKey);
  window.addEventListener('beforeunload', onBeforeUnload);
  window.addEventListener('blur', onBlur);
  document.addEventListener('visibilitychange', onHide);
  void load();
});
onBeforeUnmount(() => {
  clearInterval(clock);
  window.removeEventListener('keydown', onKey);
  window.removeEventListener('beforeunload', onBeforeUnload);
  window.removeEventListener('blur', onBlur);
  document.removeEventListener('visibilitychange', onHide);
});
onBeforeRouteLeave(async () => {
  if (!autosave.unsaved.value) return true;
  if (await autosave.flush()) return true;
  return window.confirm('Hay cambios que no se pudieron guardar en el borrador. ¿Salir de todas formas?');
});

const errorTotal = computed(() => Object.keys(validation.value.errors).length);
const DEVICES = [
  { value: 'mobile', label: 'Móvil', icon: Smartphone },
  { value: 'tablet', label: 'Tableta', icon: Tablet },
  { value: 'desktop', label: 'Escritorio', icon: Monitor },
] as const;
</script>

<template>
  <div class="flex h-full min-h-0 flex-1 flex-col">
    <!-- ─────────── Barra superior ─────────── -->
    <div class="flex flex-wrap items-center gap-2 border-b border-border bg-surface px-3 py-2 sm:px-4">
      <div class="mr-auto min-w-0">
        <h1 class="truncate text-base font-semibold text-fg">Diseño de la tienda</h1>
        <p class="flex items-center gap-1.5 text-xs text-fg-muted" role="status" aria-live="polite">
          <Loader2 v-if="autosave.status.value === 'saving'" class="h-3 w-3 animate-spin" aria-hidden="true" />
          <CloudOff v-else-if="autosave.status.value === 'error'" class="h-3 w-3 text-danger" aria-hidden="true" />
          <AlertCircle v-else-if="autosave.status.value === 'invalid'" class="h-3 w-3 text-danger" aria-hidden="true" />
          <Check v-else-if="autosave.status.value === 'saved'" class="h-3 w-3 text-success" aria-hidden="true" />
          <span :class="autosave.status.value === 'error' || autosave.status.value === 'invalid' ? 'text-danger' : ''">{{ statusText }}</span>
          <button v-if="autosave.status.value === 'error'" type="button" class="font-medium text-primary hover:underline" @click="autosave.flush()">Reintentar</button>
          <span v-if="hasDraft" class="rounded-full bg-warning/15 px-1.5 text-[11px] text-warning">Sin publicar</span>
        </p>
      </div>

      <button v-if="errorTotal" type="button" class="inline-flex items-center gap-1 rounded-full bg-danger/10 px-2.5 py-1 text-xs font-medium text-danger hover:bg-danger/15" @click="validation.first && goToError(validation.first.key)">
        <AlertCircle class="h-3.5 w-3.5" aria-hidden="true" /> {{ errorTotal }} {{ errorTotal === 1 ? 'error' : 'errores' }}
      </button>

      <div class="hidden items-center rounded-lg bg-muted p-0.5 md:inline-flex" role="radiogroup" aria-label="Dispositivo de la vista previa">
        <button
          v-for="d in DEVICES"
          :key="d.value"
          type="button"
          role="radio"
          :aria-checked="device === d.value"
          :aria-label="d.label"
          :title="d.label"
          :class="cn('flex items-center gap-1 rounded-md px-2 py-1 text-xs', device === d.value ? 'bg-surface text-fg shadow-sm' : 'text-fg-muted hover:text-fg')"
          @click="device = d.value"
        >
          <component :is="d.icon" class="h-3.5 w-3.5" aria-hidden="true" /><span class="hidden 2xl:inline">{{ d.label }}</span>
        </button>
      </div>

      <div class="inline-flex rounded-lg bg-muted p-0.5 lg:hidden" role="radiogroup" aria-label="Mostrar">
        <button type="button" role="radio" :aria-checked="mobileView === 'edit'" :class="cn('flex items-center gap-1 rounded-md px-2 py-1 text-xs', mobileView === 'edit' ? 'bg-surface text-fg shadow-sm' : 'text-fg-muted')" @click="mobileView = 'edit'"><Pencil class="h-3.5 w-3.5" aria-hidden="true" /> Editar</button>
        <button type="button" role="radio" :aria-checked="mobileView === 'preview'" :class="cn('flex items-center gap-1 rounded-md px-2 py-1 text-xs', mobileView === 'preview' ? 'bg-surface text-fg shadow-sm' : 'text-fg-muted')" @click="mobileView = 'preview'"><Eye class="h-3.5 w-3.5" aria-hidden="true" /> Vista previa</button>
      </div>

      <Button variant="ghost" size="icon" :disabled="!past.length" aria-label="Deshacer (Ctrl+Z)" title="Deshacer (Ctrl+Z)" @click="undo"><Undo2 class="h-4 w-4" /></Button>
      <Button variant="ghost" size="icon" :disabled="!future.length" aria-label="Rehacer (Ctrl+Shift+Z)" title="Rehacer (Ctrl+Shift+Z)" @click="redo"><Redo2 class="h-4 w-4" /></Button>
      <Button variant="outline" size="sm" :title="auth.can('ai') ? 'Describe tu tienda y la IA arma colores, textos y secciones' : 'Disponible en el plan Distribuidor'" @click="openAi"><Sparkles class="h-4 w-4 text-amber-500" /><span class="hidden sm:inline">Plantilla con IA</span></Button>
      <Button variant="outline" size="sm" data-testid="ajustar-ia" :title="auth.can('ai') ? 'Escribe un cambio («pon todo en verde») y la IA lo aplica a tu borrador' : 'Disponible en el plan Distribuidor'" @click="openAdjust('store')"><Wand2 class="h-4 w-4 text-amber-500" /><span class="hidden sm:inline">Ajustar con IA</span></Button>
      <Button variant="outline" size="sm" :href="storeUrl" target="_blank" aria-label="Ver tienda (se abre en otra pestaña)"><ExternalLink class="h-4 w-4" /><span class="hidden sm:inline">Ver tienda</span></Button>
      <DropdownMenu align="end">
        <template #trigger>
          <Button variant="outline" size="icon-sm" aria-label="Más acciones"><MoreHorizontal class="h-4 w-4" /></Button>
        </template>
        <DropdownItem :icon="LayoutTemplate" @select="galleryOpen = true">Cambiar plantilla</DropdownItem>
        <DropdownItem :icon="Sparkles" @select="openAi">Crear plantilla con IA</DropdownItem>
        <DropdownItem :icon="Wand2" @select="openAdjust('store')">Ajustar con IA</DropdownItem>
        <DropdownItem :icon="Sparkles" @select="openAdjust('newSection')">Nueva sección con IA</DropdownItem>
        <DropdownItem :icon="RotateCcw" :disabled="!currentTemplate" @select="resetTemplate">Restablecer plantilla</DropdownItem>
        <DropdownItem :icon="Trash2" :disabled="!hasDraft" danger @select="discard">Descartar cambios</DropdownItem>
      </DropdownMenu>
      <Button size="sm" :loading="publishing" :disabled="!canPublish" @click="publish"><Upload class="h-4 w-4" /> Publicar</Button>
    </div>

    <div v-if="loading" class="grid flex-1 gap-4 p-4 lg:grid-cols-[240px_1fr_320px]"><Skeleton class="h-96" /><Skeleton class="h-96" /><Skeleton class="h-96" /></div>
    <div v-else-if="loadError" class="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <p class="text-sm text-fg-muted">No pudimos cargar el diseño de tu tienda.</p>
      <Button variant="outline" @click="load">Reintentar</Button>
    </div>

    <div v-else class="flex min-h-0 flex-1">
      <!-- Capas (escritorio ancho) -->
      <aside class="hidden w-60 shrink-0 overflow-y-auto border-r border-border bg-surface p-3 xl:block" aria-label="Capas">
        <LayersPanel
          :sections="sections"
          :selected="selectedId"
          :errors="validation.errors"
          :preset="currentTemplate?.name"
          :css-access="cssAccess"
          @select="selectLayer"
          @global="view = { kind: 'global' }"
          @css="view = { kind: 'css' }"
          @templates="galleryOpen = true"
          @move="moveSection"
          @toggle="toggleSection"
          @duplicate="duplicateAt"
          @remove="removeAt"
          @add="addSection"
          @add-ai="openAdjust('newSection')"
        />
      </aside>

      <!-- Vista previa -->
      <section :class="cn('min-w-0 flex-1 flex-col bg-muted/40 p-2 sm:p-3', mobileView === 'preview' ? 'flex' : 'hidden lg:flex')" aria-label="Vista previa">
        <div class="mb-2 flex items-center justify-center gap-1 md:hidden" role="radiogroup" aria-label="Dispositivo de la vista previa">
          <button
            v-for="d in DEVICES"
            :key="d.value"
            type="button"
            role="radio"
            :aria-checked="device === d.value"
            :class="cn('flex items-center gap-1 rounded-md px-2 py-1 text-xs', device === d.value ? 'bg-surface text-fg shadow-sm' : 'text-fg-muted')"
            @click="device = d.value"
          >
            <component :is="d.icon" class="h-3.5 w-3.5" aria-hidden="true" />{{ d.label }}
          </button>
        </div>
        <PreviewFrame
          ref="previewRef"
          :key="frameKey"
          class="flex-1"
          :src="previewSrc"
          :device="device"
          :ready="bridge.ready.value"
          :fallback="bridge.fallback.value"
          :invalid="bridge.invalid.value"
          :tokens="tokens"
          :sections="sections"
          :store-name="storeName"
          :logo-url="logoUrl"
          :products="products"
          @retry="reloadPreview"
        />
      </section>

      <!-- Inspector -->
      <aside
        ref="inspectorEl"
        :class="cn('min-h-0 w-full shrink-0 overflow-y-auto border-l border-border bg-surface lg:w-[340px] xl:w-[360px]', mobileView === 'edit' ? 'block' : 'hidden lg:block')"
        aria-label="Propiedades"
      >
        <!-- Capas cuando no hay columna propia -->
        <details class="border-b border-border p-3 xl:hidden" :open="mobileView === 'edit'">
          <summary class="cursor-pointer text-sm font-semibold text-fg">Capas</summary>
          <div class="mt-2">
            <LayersPanel
              :sections="sections"
              :selected="selectedId"
              :errors="validation.errors"
              :preset="currentTemplate?.name"
              :css-access="cssAccess"
              @select="selectLayer"
              @global="view = { kind: 'global' }"
              @css="view = { kind: 'css' }"
              @templates="galleryOpen = true"
              @move="moveSection"
              @toggle="toggleSection"
              @duplicate="duplicateAt"
              @remove="removeAt"
              @add="addSection"
              @add-ai="openAdjust('newSection')"
            />
          </div>
        </details>

        <div class="p-4">
          <template v-if="view.kind === 'global'">
            <h2 class="mb-3 text-[15px] font-semibold text-fg">Estilos globales</h2>
            <GlobalStyles :tokens="tokens" :palette="palette" :errors="errorsFor(validation.errors, '@tokens')" />
          </template>
          <template v-else-if="view.kind === 'css'">
            <h2 class="mb-3 text-[15px] font-semibold text-fg">CSS personalizado</h2>
            <CustomCssPanel v-model="customCss" :access="cssAccess" :issues="cssCheck.issues.value" :checking="cssCheck.checking.value" :server-status="cssCheck.serverStatus.value" />
          </template>
          <template v-else-if="view.id === '@header' || view.id === '@footer'">
            <h2 class="mb-3 text-[15px] font-semibold text-fg">{{ view.id === '@header' ? 'Cabecera' : 'Pie de página' }}</h2>
            <FixedInspector
              :layer="view.id"
              :tokens="tokens"
              :palette="palette"
              :copy="copy"
              :errors="errorsFor(validation.errors, view.id)"
              :logo-url="logoUrl"
              :has-logo="!!auth.currentMerchant?.logoKey"
              :store-name="storeName"
              :store-url="storeUrl"
              :uploading-logo="uploadingLogo"
              @upload-logo="uploadLogo"
            />
          </template>
          <template v-else-if="selectedSection">
            <div class="mb-3">
              <h2 class="truncate text-[15px] font-semibold text-fg">{{ layerLabel(selectedSection) }}</h2>
              <p class="text-xs text-fg-muted">{{ SECTION_LABELS[selectedSection.type] }}<template v-if="!selectedSection.enabled"> · oculta</template></p>
            </div>
            <SectionInspector
              :key="selectedSection.id"
              v-model:tab="inspectorTab"
              :section="selectedSection"
              :tokens="tokens"
              :palette="palette"
              :errors="errorsFor(validation.errors, selectedSection.id)"
              :categories="categories"
              :index="sections.indexOf(selectedSection)"
              :total="sections.length"
              @move="moveSelected"
              @duplicate="duplicateAt(sections.indexOf(selectedSection))"
              @remove="removeAt(sections.indexOf(selectedSection))"
              @reset="resetSelected"
              @ai="openAdjust('section', selectedSection)"
            />
          </template>
          <p v-else class="text-sm text-fg-muted">Selecciona una capa a la izquierda o haz clic sobre un elemento de la vista previa.</p>
        </div>
      </aside>
    </div>

    <!-- Galería de plantillas -->
    <Dialog v-model:open="galleryOpen" title="Plantillas" description="Elige un punto de partida; luego personalizas todo." size="xl">
      <TemplateGallery :current="tokens.preset" show-ai :ai-locked="!auth.can('ai')" :ai-credits="AI_TEMPLATE_CREDITS" @select="chooseTemplate" @ai="openAi">
        <template #mine>
          <MyTemplates :current-design="currentDesign" :store-name="storeName" @use="useSavedTemplate" />
        </template>
      </TemplateGallery>
    </Dialog>

    <AiTemplateDialog v-model:open="aiOpen" @apply="useAiTemplate" />
    <AiAdjustDialog v-model:open="adjustOpen" :scope="adjustScope" :section="adjustSection" :position="adjustPosition" :get-design="currentDesign" @apply="applyAdjust" @images="applyAiImages" @undo="undo" />
    <Dialog v-model:open="applyOpen" :title="pending ? `Usar la plantilla «${pending.name}»` : ''" :description="pendingLabel" size="md">
      <div v-if="pending" class="space-y-4">
        <div class="overflow-hidden rounded-xl border border-border"><TemplateThumb :template="pending" /></div>
        <p class="text-sm text-fg-muted">{{ pending.description }}</p>
        <p v-if="pendingExtra" class="text-xs text-fg-muted">Trae sus propios colores, letras, secciones y textos de ejemplo. Después cambias lo que quieras.</p>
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
        <p class="text-xs text-fg-muted">Las secciones que la plantilla no usa se guardan ocultas, no se pierden. Nada se publica hasta que presiones «Publicar», y puedes deshacer.</p>
      </div>
      <template #footer>
        <Button variant="outline" @click="pending = null">Cancelar</Button>
        <Button @click="confirmTemplate"><LayoutTemplate class="h-4 w-4" /> Aplicar plantilla</Button>
      </template>
    </Dialog>
  </div>
</template>
