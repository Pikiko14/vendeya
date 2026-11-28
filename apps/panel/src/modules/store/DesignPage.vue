<script setup lang="ts">
import {
  CARD_STYLES,
  COLOR_MODES,
  contrastRatio,
  DENSITIES,
  SECTION_TYPES,
  THEME_FONTS,
  THEME_TEMPLATES,
  themeTokensSchema,
  type SectionType,
  type StoreSection,
  type ThemeTokens,
} from '@vendeya/shared';
import { ArrowDown, ArrowUp, ExternalLink, Eye, EyeOff, GripVertical, ImagePlus, Monitor, Plus, Redo2, Smartphone, Trash2, Undo2, Upload } from 'lucide-vue-next';
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Switch from '@/components/ui/Switch.vue';
import Tabs from '@/components/ui/Tabs.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { notifyError } from '@/lib/notify';
import { cn } from '@/lib/utils';
import { productsApi } from '@/modules/products/api';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';
import StorePreview from './StorePreview.vue';
import { loadFont, SECTION_LABELS, storeApi, STOREFRONT_URL, TEMPLATE_INFO, type EditableSection } from './api';

const auth = useAuthStore();
const loading = ref(true);
const saving = ref(false);
const tab = ref<'theme' | 'sections' | 'brand'>('theme');
const device = ref<'phone' | 'desktop'>('phone');
const tokens = reactive<ThemeTokens>(themeTokensSchema.parse({}));
const sections = ref<EditableSection[]>([]);
const products = ref<{ id: string; name: string; price: number; thumbUrl: string | null; category?: string | null }[]>([]);
const logoUrl = ref<string | null>(null);
const expanded = ref<string | null>(null);

// ── Historial (deshacer / rehacer) ──
const snapshot = () => JSON.stringify({ tokens, sections: sections.value });
const past = ref<string[]>([]);
const future = ref<string[]>([]);
const current = ref('');
const saved = ref('');
let restoring = false;
const dirty = computed(() => current.value !== saved.value);

function restore(s: string) {
  restoring = true;
  const v = JSON.parse(s) as { tokens: ThemeTokens; sections: EditableSection[] };
  Object.assign(tokens, v.tokens);
  sections.value = v.sections;
  current.value = s;
  setTimeout(() => (restoring = false));
}
function undo() {
  const prev = past.value.pop();
  if (!prev) return;
  future.value.push(current.value);
  restore(prev);
}
function redo() {
  const next = future.value.pop();
  if (!next) return;
  past.value.push(current.value);
  restore(next);
}
let timer: ReturnType<typeof setTimeout> | undefined;
watch(
  [() => ({ ...tokens }), sections],
  () => {
    if (restoring) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      const s = snapshot();
      if (s === current.value) return;
      past.value = [...past.value.slice(-49), current.value];
      future.value = [];
      current.value = s;
    }, 300);
  },
  { deep: true },
);

function onKey(e: KeyboardEvent) {
  const t = e.target as HTMLElement;
  if (['INPUT', 'TEXTAREA'].includes(t.tagName)) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    if (e.shiftKey) redo();
    else undo();
  }
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
onBeforeRouteLeave(() => (dirty.value ? window.confirm('Tienes cambios sin publicar. ¿Salir de todas formas?') : true));

onMounted(async () => {
  try {
    const [t, p, prods] = await Promise.all([storeApi.theme(), storeApi.page(), productsApi.list({ pageSize: 8 }).catch(() => null)]);
    Object.assign(tokens, t.tokens);
    sections.value = p.sections;
    products.value = (prods?.items ?? []).map((x) => ({ id: x.id, name: x.name, price: x.priceFrom, thumbUrl: x.thumbUrl, category: x.category?.name }));
    current.value = saved.value = snapshot();
  } catch (e) {
    notifyError(e, 'No pudimos cargar el diseño');
  } finally {
    loading.value = false;
  }
});

watch(() => [tokens.fontHeading, tokens.fontBody], ([a, b]) => [a, b].forEach((f) => f && loadFont(f)), { immediate: true });

// ── Contraste ──
const primaryContrast = computed(() => contrastRatio(tokens.primary, tokens.mode === 'dark' ? '#0b0f17' : tokens.background));

// ── Secciones ──
const missingTypes = computed(() => SECTION_TYPES.filter((t) => !sections.value.some((s) => s.type === t) || ['testimonials', 'faq', 'featured'].includes(t)));
const addType = ref<SectionType | ''>('');
function addSection() {
  const type = addType.value;
  if (!type) return;
  if (sections.value.length >= 20) return toast.error('Máximo 20 secciones');
  let n = 1;
  while (sections.value.some((s) => s.id === (n === 1 ? type : `${type}-${n}`))) n++;
  const s: EditableSection = { id: n === 1 ? type : `${type}-${n}`, type, enabled: true, title: SECTION_LABELS[type].split(' (')[0] };
  sections.value = [...sections.value, s];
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
function addItem(s: EditableSection) {
  s.items = [...(s.items ?? []), { title: '', body: '', author: '' }];
}

const uploadingFor = ref<string | null>(null);
async function uploadHero(s: EditableSection, e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  (e.target as HTMLInputElement).value = '';
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) return toast.error('La imagen supera 5 MB');
  uploadingFor.value = s.id;
  try {
    const r = await storeApi.media(file);
    s.mediaKey = r.key;
    s.mediaUrl = r.url;
  } catch (err) {
    notifyError(err, 'No se pudo subir la imagen');
  } finally {
    uploadingFor.value = null;
  }
}

async function uploadLogo(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  (e.target as HTMLInputElement).value = '';
  if (!file) return;
  try {
    logoUrl.value = (await storeApi.logo(file)).url;
    toast.success('Logo actualizado');
  } catch (err) {
    notifyError(err, 'No se pudo subir el logo');
  }
}

/** Datos limpios para el API (sin campos de vista previa ni vacíos). */
function cleanSections(): StoreSection[] {
  return sections.value.map((s) => {
    const out: StoreSection = { id: s.id, type: s.type, enabled: s.enabled };
    if (s.title?.trim()) out.title = s.title.trim();
    if (s.subtitle?.trim()) out.subtitle = s.subtitle.trim();
    if (s.ctaLabel?.trim()) out.ctaLabel = s.ctaLabel.trim();
    if (s.mediaKey) out.mediaKey = s.mediaKey;
    if (s.endsAt) out.endsAt = new Date(s.endsAt).toISOString();
    const items = (s.items ?? []).filter((i) => i.title.trim()).map((i) => ({ title: i.title.trim(), ...(i.body?.trim() ? { body: i.body.trim() } : {}), ...(i.author?.trim() ? { author: i.author.trim() } : {}) }));
    if (items.length) out.items = items;
    return out;
  });
}

async function publish() {
  saving.value = true;
  try {
    const [t, p] = await Promise.all([storeApi.setTheme({ ...tokens }), storeApi.setPage(cleanSections())]);
    Object.assign(tokens, t.tokens);
    sections.value = p.sections;
    current.value = saved.value = snapshot();
    toast.success('Diseño publicado', 'Tu catálogo ya muestra los cambios.');
  } catch (e) {
    notifyError(e, 'No se pudo publicar el diseño');
  } finally {
    saving.value = false;
  }
}

/** endsAt (ISO) ⇄ datetime-local en hora de Colombia. */
const toLocal = (iso?: string) => (iso ? new Date(new Date(iso).getTime() - 5 * 3_600_000).toISOString().slice(0, 16) : '');
const fromLocal = (v: string) => (v ? new Date(`${v}:00-05:00`).toISOString() : undefined);

const templateOptions = THEME_TEMPLATES;
const fontOptions = THEME_FONTS.map((f) => ({ value: f, label: f }));
const MODE_LABELS = { light: 'Claro', dark: 'Oscuro', auto: 'Automático' } as const;
const DENSITY_LABELS = { compact: 'Compacta', comfortable: 'Cómoda', spacious: 'Amplia' } as const;
const CARD_LABELS = { minimal: 'Minimal', shadow: 'Con sombra', border: 'Con borde', 'full-image': 'Imagen completa' } as const;
const storeUrl = computed(() => `${STOREFRONT_URL}/t/${auth.currentMerchant?.slug ?? ''}`);
</script>

<template>
  <div class="page-container max-w-7xl">
    <PageHeader title="Diseño de la tienda" description="Personaliza tu catálogo con tokens de diseño seguros. La vista previa se actualiza en vivo.">
      <template #actions>
        <Button variant="ghost" size="icon" :disabled="!past.length" aria-label="Deshacer (Ctrl+Z)" title="Deshacer (Ctrl+Z)" @click="undo"><Undo2 class="h-4 w-4" /></Button>
        <Button variant="ghost" size="icon" :disabled="!future.length" aria-label="Rehacer (Ctrl+Shift+Z)" title="Rehacer" @click="redo"><Redo2 class="h-4 w-4" /></Button>
        <Button variant="outline" :href="storeUrl" target="_blank"><ExternalLink class="h-4 w-4" /> Ver tienda</Button>
        <Button :loading="saving" :disabled="!dirty" @click="publish"><Upload class="h-4 w-4" /> Publicar cambios</Button>
      </template>
    </PageHeader>

    <div v-if="loading" class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px]"><Skeleton class="h-96" /><Skeleton class="h-96" /></div>
    <div v-else class="grid items-start gap-6 xl:grid-cols-[420px_minmax(0,1fr)]">
      <div class="min-w-0 space-y-4">
        <Tabs
          v-model="tab"
          :tabs="[
            { value: 'theme', label: 'Tema' },
            { value: 'sections', label: 'Secciones', count: sections.length },
            { value: 'brand', label: 'Marca' },
          ]"
        />

        <template v-if="tab === 'theme'">
          <Card title="Plantilla">
            <div class="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Plantilla">
              <button
                v-for="t in templateOptions"
                :key="t"
                type="button"
                role="radio"
                :aria-checked="tokens.template === t"
                :class="cn('rounded-xl border p-3 text-left', tokens.template === t ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'border-border hover:bg-muted/50')"
                @click="tokens.template = t"
              >
                <span class="block text-sm font-medium text-fg">{{ TEMPLATE_INFO[t].label }}</span>
                <span class="block text-xs text-fg-muted">{{ TEMPLATE_INFO[t].description }}</span>
              </button>
            </div>
          </Card>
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
            <fieldset class="mt-4">
              <legend class="mb-1.5 text-[13px] font-medium text-fg">Modo de color</legend>
              <div class="inline-flex rounded-lg bg-muted p-0.5" role="radiogroup">
                <button v-for="m in COLOR_MODES" :key="m" type="button" role="radio" :aria-checked="tokens.mode === m" :class="cn('rounded-md px-3 py-1.5 text-sm', tokens.mode === m ? 'bg-surface font-medium text-fg shadow-sm' : 'text-fg-muted')" @click="tokens.mode = m">
                  {{ MODE_LABELS[m] }}
                </button>
              </div>
            </fieldset>
          </Card>
          <Card title="Tipografía y forma">
            <div class="grid gap-4 sm:grid-cols-2">
              <FormField label="Títulos" for="t-fh"><Select id="t-fh" v-model="tokens.fontHeading" :options="fontOptions" /></FormField>
              <FormField label="Texto" for="t-fb"><Select id="t-fb" v-model="tokens.fontBody" :options="fontOptions" /></FormField>
              <FormField :label="`Radio de bordes: ${tokens.radius}px`" for="t-radius" class="sm:col-span-2">
                <input id="t-radius" v-model.number="tokens.radius" type="range" min="0" max="24" step="1" class="w-full accent-[rgb(var(--primary))]" />
              </FormField>
              <FormField label="Densidad" for="t-density">
                <Select id="t-density" v-model="tokens.density" :options="DENSITIES.map((d) => ({ value: d, label: DENSITY_LABELS[d] }))" />
              </FormField>
              <FormField label="Tarjeta de producto" for="t-card">
                <Select id="t-card" v-model="tokens.cardStyle" :options="CARD_STYLES.map((c) => ({ value: c, label: CARD_LABELS[c] }))" />
              </FormField>
              <Switch id="t-wa" v-model="tokens.showWhatsappButton" label="Botón flotante de WhatsApp" class="sm:col-span-2" />
            </div>
          </Card>
        </template>

        <template v-else-if="tab === 'sections'">
          <p class="text-sm text-fg-muted">Arrastra para reordenar. Desactiva una sección para ocultarla sin perder su contenido.</p>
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
                  <span class="block text-xs text-fg-muted">{{ SECTION_LABELS[s.type] }}</span>
                </button>
                <Button variant="ghost" size="icon-sm" :aria-label="`Subir ${s.title}`" @click="move(i, -1)"><ArrowUp class="h-4 w-4" /></Button>
                <Button variant="ghost" size="icon-sm" :aria-label="`Bajar ${s.title}`" @click="move(i, 1)"><ArrowDown class="h-4 w-4" /></Button>
                <Button variant="ghost" size="icon-sm" :aria-label="s.enabled ? `Ocultar ${s.title}` : `Mostrar ${s.title}`" :aria-pressed="s.enabled" @click="s.enabled = !s.enabled">
                  <Eye v-if="s.enabled" class="h-4 w-4" /><EyeOff v-else class="h-4 w-4" />
                </Button>
              </div>
              <div v-if="expanded === s.id" class="space-y-3 border-t border-border p-3">
                <FormField label="Título" :for="`s-t-${s.id}`"><Input :id="`s-t-${s.id}`" v-model="s.title" maxlength="80" /></FormField>
                <FormField v-if="['hero', 'offers'].includes(s.type)" label="Subtítulo" :for="`s-st-${s.id}`"><Input :id="`s-st-${s.id}`" v-model="s.subtitle" maxlength="200" /></FormField>
                <FormField v-if="s.type === 'hero'" label="Texto del botón" :for="`s-cta-${s.id}`"><Input :id="`s-cta-${s.id}`" v-model="s.ctaLabel" maxlength="30" placeholder="Ver catálogo" /></FormField>
                <div v-if="s.type === 'hero'">
                  <p class="mb-1.5 text-[13px] font-medium text-fg">Imagen de portada</p>
                  <div class="flex items-center gap-3">
                    <img v-if="s.mediaUrl" :src="s.mediaUrl" alt="Imagen de portada" class="h-16 w-28 rounded-lg object-cover" />
                    <label class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-muted">
                      <ImagePlus class="h-4 w-4" aria-hidden="true" />{{ uploadingFor === s.id ? 'Subiendo…' : s.mediaUrl ? 'Cambiar' : 'Subir imagen' }}
                      <input type="file" accept="image/jpeg,image/png,image/webp" class="sr-only" @change="uploadHero(s, $event)" />
                    </label>
                    <button v-if="s.mediaKey" type="button" class="text-sm text-danger hover:underline" @click="(s.mediaKey = undefined), (s.mediaUrl = null)">Quitar</button>
                  </div>
                </div>
                <FormField v-if="s.type === 'offers'" label="Termina (hora de Colombia)" :for="`s-end-${s.id}`" hint="Muestra una cuenta regresiva.">
                  <Input :id="`s-end-${s.id}`" :model-value="toLocal(s.endsAt)" type="datetime-local" @update:model-value="s.endsAt = fromLocal(String($event ?? ''))" />
                </FormField>
                <div v-if="['testimonials', 'faq'].includes(s.type)" class="space-y-2">
                  <div v-for="(it, j) in s.items ?? []" :key="j" class="space-y-2 rounded-lg bg-muted/40 p-2">
                    <div class="flex gap-2">
                      <Input v-model="it.title" maxlength="120" :placeholder="s.type === 'faq' ? 'Pregunta' : 'Título'" :aria-label="`Elemento ${j + 1}: título`" class="flex-1" />
                      <Button variant="ghost" size="icon-sm" :aria-label="`Quitar elemento ${j + 1}`" @click="s.items = s.items!.filter((_, k) => k !== j)"><Trash2 class="h-4 w-4" /></Button>
                    </div>
                    <Textarea v-model="it.body" :rows="2" maxlength="600" :placeholder="s.type === 'faq' ? 'Respuesta' : 'Testimonio'" :aria-label="`Elemento ${j + 1}: texto`" />
                    <Input v-if="s.type === 'testimonials'" v-model="it.author" maxlength="60" placeholder="Nombre del cliente" :aria-label="`Elemento ${j + 1}: autor`" />
                  </div>
                  <Button v-if="(s.items?.length ?? 0) < 12" variant="outline" size="sm" @click="addItem(s)"><Plus class="h-4 w-4" /> Agregar {{ s.type === 'faq' ? 'pregunta' : 'testimonio' }}</Button>
                </div>
                <div class="flex justify-end">
                  <Button variant="ghost" size="sm" class="text-danger" @click="removeSection(i)"><Trash2 class="h-4 w-4" /> Eliminar sección</Button>
                </div>
              </div>
            </li>
          </ul>
          <div class="flex gap-2">
            <Select v-model="addType" :options="missingTypes.map((t) => ({ value: t as SectionType | '', label: SECTION_LABELS[t] }))" placeholder="Agregar sección…" aria-label="Tipo de sección" class="flex-1" />
            <Button variant="outline" :disabled="!addType" @click="addSection"><Plus class="h-4 w-4" /> Agregar</Button>
          </div>
        </template>

        <template v-else>
          <Card title="Logo" description="PNG, JPG o WebP de hasta 5 MB. Lo procesamos y quitamos los metadatos.">
            <div class="flex items-center gap-4">
              <img v-if="logoUrl" :src="logoUrl" alt="Logo de la tienda" class="h-16 w-16 rounded-xl border border-border object-cover" />
              <span v-else class="flex h-16 w-16 items-center justify-center rounded-xl border border-dashed border-border text-xs text-fg-muted">{{ auth.currentMerchant?.logoKey ? 'Cargado' : 'Sin logo' }}</span>
              <label class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted">
                <Upload class="h-4 w-4" aria-hidden="true" /> Subir logo
                <input type="file" accept="image/jpeg,image/png,image/webp" class="sr-only" @change="uploadLogo" />
              </label>
            </div>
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
        <div class="mb-3 flex items-center justify-between">
          <p class="text-sm font-medium text-fg">Vista previa <span v-if="dirty" class="ml-1 rounded-full bg-warning/15 px-2 py-0.5 text-xs text-warning">Sin publicar</span></p>
          <div class="inline-flex rounded-lg bg-muted p-0.5" role="radiogroup" aria-label="Dispositivo">
            <button type="button" role="radio" :aria-checked="device === 'phone'" :class="cn('flex items-center gap-1 rounded-md px-2.5 py-1 text-xs', device === 'phone' ? 'bg-surface text-fg shadow-sm' : 'text-fg-muted')" @click="device = 'phone'">
              <Smartphone class="h-3.5 w-3.5" /> Celular
            </button>
            <button type="button" role="radio" :aria-checked="device === 'desktop'" :class="cn('flex items-center gap-1 rounded-md px-2.5 py-1 text-xs', device === 'desktop' ? 'bg-surface text-fg shadow-sm' : 'text-fg-muted')" @click="device = 'desktop'">
              <Monitor class="h-3.5 w-3.5" /> Escritorio
            </button>
          </div>
        </div>
        <StorePreview :tokens="tokens" :sections="sections" :device="device" :store-name="auth.currentMerchant?.name ?? 'Mi tienda'" :logo-url="logoUrl" :products="products" />
      </div>
    </div>
  </div>
</template>
