<script setup lang="ts">
import { AlertCircle, Coins, ImagePlus, Info, Lock, RefreshCw, Save, Sparkles, Wand2 } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import Dialog from '@/components/ui/Dialog.vue';
import Input from '@/components/ui/Input.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { toApiError } from '@/lib/errors';
import { notifyError } from '@/lib/notify';
import { aiApi } from '@/modules/ai/api';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { useUiStore } from '@/stores/ui';
import {
  AI_IMAGE_CREDITS,
  AI_MAX_IMAGES,
  AI_TEMPLATE_CREDITS,
  AI_TEMPLATE_EXAMPLES,
  aiTemplateError,
  asStoreTemplate,
  cleanCustomCss,
  SECTION_LABELS,
  storeApi,
  toDesignPayload,
  type AiTemplateProposal,
  type EditableDesign,
} from './api';
import { paletteOf } from './look';
import TemplateThumb from './TemplateThumb.vue';
import { useSavedTemplates } from './useSavedTemplates';

/**
 * "Crear plantilla con IA": el comercio describe su negocio con sus palabras y la IA arma la tienda
 * completa con sus productos, categorías, marcas y datos reales (domicilios, pagos, horario). Antes
 * de usarla se ve qué incluye; opcionalmente se generan imágenes para portada y banners (créditos de
 * imagen aparte, con el total a la vista). Se prueba en el editor como borrador (con deshacer).
 */
const open = defineModel<boolean>('open', { default: false });
const emit = defineEmits<{ apply: [proposal: { name: string; design: EditableDesign; prompt: string }] }>();

const auth = useAuthStore();
const ui = useUiStore();
const saved = useSavedTemplates();
const allowed = computed(() => auth.can('ai'));

const description = ref('');
const wantImages = ref(false);
const attempt = ref(0);
const generating = ref(false);
const generatingImages = ref(false);
const saving = ref(false);
const savedId = ref<string | null>(null);
const proposal = ref<(AiTemplateProposal & { prompt: string }) | null>(null);
const name = ref('');
const error = ref<{ message: string; upgrade?: boolean; buyCredits?: boolean } | null>(null);
const balance = ref<number | null>(null);
const imagesDone = ref(0);

const MIN = 10;
const MAX = 600;
const tooShort = computed(() => description.value.trim().length < MIN);
const notEnough = computed(() => balance.value !== null && balance.value < AI_TEMPLATE_CREDITS);
const preview = computed(() => (proposal.value ? asStoreTemplate({ name: name.value || proposal.value.name, design: proposal.value.design }, { ai: true }) : null));
const swatches = computed(() => {
  if (!proposal.value) return [];
  const p = paletteOf(proposal.value.design.tokens);
  return [p.primary, p.accent, p.background];
});
const sectionNames = computed(() => (proposal.value?.design.sections ?? []).filter((s) => s.enabled !== false).map((s) => SECTION_LABELS[s.type].split(' (')[0]));
const hiddenNames = computed(() => (proposal.value?.design.sections ?? []).filter((s) => s.enabled === false).map((s) => SECTION_LABELS[s.type].split(' (')[0]));
const summary = computed(() => proposal.value?.summary ?? null);
const estimate = computed(() => proposal.value?.images ?? null);
const imageCredits = computed(() => estimate.value?.total ?? 0);
const canPayImages = computed(() => balance.value === null || balance.value >= (estimate.value?.creditsEach ?? AI_IMAGE_CREDITS));

watch(open, async (v) => {
  if (!v || !allowed.value) return;
  error.value = null;
  try {
    balance.value = (await aiApi.status()).balance;
  } catch {
    balance.value = null; // el saldo es informativo: el API verifica los créditos al generar
  }
});

function showError(e: unknown) {
  const err = aiTemplateError(toApiError(e));
  error.value = err;
  if (err.upgrade) ui.showUpgrade({ feature: 'ai' });
}

async function generate(next = false) {
  if (!allowed.value) return ui.showUpgrade({ feature: 'ai' });
  if (tooShort.value) return (error.value = { message: `Cuéntanos un poco más de tu negocio (mínimo ${MIN} letras).` });
  error.value = null;
  generating.value = true;
  const att = next ? attempt.value + 1 : 0;
  try {
    const r = await storeApi.generateTemplate(description.value.trim(), att, { images: wantImages.value });
    attempt.value = att;
    proposal.value = { ...r, prompt: description.value.trim() };
    name.value = r.name;
    savedId.value = null;
    imagesDone.value = 0;
    balance.value = r.balance;
    if (r.cached) toast.info('Ya habías pedido esta plantilla', 'Te mostramos la misma propuesta y no se usaron créditos. Usa «Otra idea» si quieres una distinta.');
  } catch (e) {
    showError(e);
  } finally {
    generating.value = false;
  }
}

/** Genera las imágenes de portada, banners y galería (cobra solo las que se generan). */
async function generateImages() {
  const p = proposal.value;
  if (!p || !estimate.value?.slots) return;
  error.value = null;
  generatingImages.value = true;
  try {
    const design = toDesignPayload(p.design.tokens, p.design.sections, p.design.copy as Record<string, string>, { customCss: p.design.customCss });
    const r = await storeApi.generateImages({ design, description: p.prompt });
    proposal.value = { ...p, design: r.design, images: { ...estimate.value, slots: Math.max(0, estimate.value.slots - r.generated), total: Math.max(0, estimate.value.slots - r.generated) * estimate.value.creditsEach } };
    imagesDone.value += r.generated;
    balance.value = r.balance;
    savedId.value = null;
    if (r.generated) toast.success(`${r.generated === 1 ? 'Se generó 1 imagen' : `Se generaron ${r.generated} imágenes`}`, `Se usaron ${r.credits} créditos.${r.message ? ` ${r.message}` : ''}`);
    else if (r.message) error.value = { message: r.message };
  } catch (e) {
    showError(e);
  } finally {
    generatingImages.value = false;
  }
}

function useIt() {
  if (!proposal.value) return;
  emit('apply', { name: name.value.trim() || proposal.value.name, design: proposal.value.design, prompt: proposal.value.prompt });
}

async function save() {
  if (!proposal.value || savedId.value) return;
  saving.value = true;
  try {
    const d = proposal.value.design;
    const design = toDesignPayload(d.tokens, d.sections, d.copy as Record<string, string>, { customCss: cleanCustomCss(d.customCss) });
    const t = await storeApi.saveTemplate({ name: (name.value.trim() || proposal.value.name).slice(0, 60), source: 'AI', prompt: proposal.value.prompt, design });
    saved.add(t);
    savedId.value = t.id;
    toast.success('Guardada en «Mis plantillas»', 'Puedes usarla cuando quieras desde la galería de plantillas.');
  } catch (e) {
    notifyError(e, 'No se pudo guardar la plantilla');
  } finally {
    saving.value = false;
  }
}

function restart() {
  proposal.value = null;
  error.value = null;
  savedId.value = null;
}
</script>

<template>
  <Dialog v-model:open="open" title="Crear plantilla con IA" description="Describe tu negocio con tus palabras y la IA arma tu tienda con tus productos reales." size="lg">
    <!-- Sin IA en el plan: invitación -->
    <div v-if="!allowed" class="space-y-4 text-center">
      <div class="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary"><Lock class="h-5 w-5" aria-hidden="true" /></div>
      <p class="text-sm text-fg">Crear plantillas con IA está incluido en el plan <strong>Distribuidor</strong>.</p>
      <p class="text-xs text-fg-muted">Mientras tanto, puedes elegir cualquiera de las plantillas listas de la galería.</p>
      <Button @click="ui.showUpgrade({ feature: 'ai' })"><Sparkles class="h-4 w-4" /> Conocer el plan</Button>
    </div>

    <!-- Paso 1: describir -->
    <div v-else-if="!proposal" class="space-y-4">
      <div class="space-y-1.5">
        <label for="ia-descripcion" class="text-sm font-medium text-fg">¿Cómo es tu negocio y cómo quieres que se vea tu tienda?</label>
        <Textarea id="ia-descripcion" v-model="description" :rows="4" :maxlength="MAX" placeholder="Ej.: tienda de tecnología gamer, oscura y moderna, con banner de ofertas" :disabled="generating" />
        <div class="flex justify-between text-[11px] text-fg-muted">
          <span>Habla de lo que vendes y el estilo (colores, elegante, alegre…). Tus productos, categorías, domicilios y medios de pago los tomamos de tu tienda.</span>
          <span class="tabular-nums">{{ description.length }}/{{ MAX }}</span>
        </div>
      </div>
      <div>
        <p class="mb-1.5 text-xs font-medium text-fg-muted">Ideas para empezar:</p>
        <div class="flex flex-wrap gap-1.5">
          <button v-for="ex in AI_TEMPLATE_EXAMPLES" :key="ex" type="button" class="rounded-full border border-border px-2.5 py-1 text-xs text-fg-muted transition-colors hover:border-primary/50 hover:text-fg" @click="description = ex">{{ ex }}</button>
        </div>
      </div>
      <div class="rounded-lg bg-muted/50 p-3">
        <Checkbox v-model="wantImages" data-testid="ia-imagenes">
          Generar imágenes para banners y portada
          <span class="block text-xs text-fg-muted">
            Después de ver la propuesta te mostramos cuántas imágenes son y su costo exacto: {{ AI_IMAGE_CREDITS }} créditos por imagen (máximo {{ AI_MAX_IMAGES }}, hasta {{ AI_IMAGE_CREDITS * AI_MAX_IMAGES }} créditos). Solo se cobran las que se generen. Sin esta opción usamos las fotos de tus productos.
          </span>
        </Checkbox>
      </div>
      <Alert v-if="notEnough && !error" variant="warning" :icon="Coins">
        <p>No te alcanzan los créditos de IA: necesitas {{ AI_TEMPLATE_CREDITS }} y tienes {{ balance }}.</p>
        <RouterLink :to="{ name: 'ai' }" class="mt-1 inline-block text-sm font-medium text-primary hover:underline" @click="open = false">Comprar créditos</RouterLink>
      </Alert>
      <Alert v-if="error" variant="danger" :icon="AlertCircle">
        <p>{{ error.message }}</p>
        <RouterLink v-if="error.buyCredits" :to="{ name: 'ai' }" class="mt-1 inline-block text-sm font-medium text-primary hover:underline" @click="open = false">Comprar créditos</RouterLink>
      </Alert>
      <p v-if="generating" class="flex items-center gap-2 text-sm text-fg-muted" role="status"><Wand2 class="h-4 w-4 animate-pulse text-primary" aria-hidden="true" /> Diseñando tu tienda con tus productos… puede tardar unos segundos.</p>
    </div>

    <!-- Paso 2: propuesta y qué incluye -->
    <div v-else class="space-y-4">
      <div class="overflow-hidden rounded-xl border border-border"><TemplateThumb v-if="preview" :template="preview" /></div>
      <div class="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <div class="space-y-1">
          <label for="ia-nombre" class="text-xs font-medium text-fg-muted">Nombre de la plantilla</label>
          <Input id="ia-nombre" v-model="name" maxlength="60" />
        </div>
        <div class="flex items-center gap-2 text-xs text-fg-muted">
          Colores
          <span class="flex -space-x-1" aria-hidden="true"><span v-for="(c, i) in swatches" :key="i" class="h-4 w-4 rounded-full border border-white ring-1 ring-border" :style="{ background: c }" /></span>
          · Letras: {{ proposal.design.tokens.fontHeading }}
        </div>
      </div>

      <div class="space-y-1.5 rounded-lg border border-border p-3 text-xs text-fg-muted" data-testid="ia-incluye">
        <p class="text-sm font-medium text-fg">Qué incluye</p>
        <p><span class="font-medium text-fg">Secciones:</span> {{ sectionNames.join(' · ') }}</p>
        <p v-if="hiddenNames.length"><span class="font-medium text-fg">Ocultas para que las completes:</span> {{ hiddenNames.join(' · ') }}</p>
        <p v-if="summary?.products.length"><span class="font-medium text-fg">Tus productos:</span> {{ summary.products.map((p) => p.name).join(', ') }}</p>
        <p v-if="summary?.categories.length"><span class="font-medium text-fg">Tus categorías:</span> {{ summary.categories.map((c) => c.name).join(', ') }}</p>
        <p v-if="summary?.brands.length"><span class="font-medium text-fg">Tus marcas:</span> {{ summary.brands.join(', ') }}</p>
        <p v-if="summary?.productPhotos"><span class="font-medium text-fg">Fotos:</span> usa {{ summary.productPhotos }} {{ summary.productPhotos === 1 ? 'foto' : 'fotos' }} de tus productos.</p>
        <p v-if="summary?.sampleTestimonials" class="text-warning">Los testimonios quedan ocultos con textos de ejemplo: reemplázalos por opiniones reales de tus clientes.</p>
        <p v-if="proposal.design.customCss?.source"><span class="font-medium text-fg">Estilos:</span> incluye CSS personalizado revisado.</p>
      </div>

      <Alert v-if="proposal.notes?.length" variant="info" :icon="Info" data-testid="ia-avisos">
        <ul class="list-disc space-y-0.5 pl-4 text-xs">
          <li v-for="n in proposal.notes" :key="n">{{ n }}</li>
        </ul>
      </Alert>

      <!-- Imágenes con IA: total exacto antes de cobrar -->
      <div v-if="estimate && (estimate.slots || imagesDone)" class="flex flex-col gap-2 rounded-lg bg-muted/50 p-3 sm:flex-row sm:items-center sm:justify-between" data-testid="ia-imagenes-estimado">
        <p class="text-xs text-fg-muted">
          <template v-if="estimate.slots">
            <span class="font-medium text-fg">Imágenes con IA:</span> {{ estimate.slots }} {{ estimate.slots === 1 ? 'imagen' : 'imágenes' }} para portada, banners y galería · {{ imageCredits }} créditos ({{ estimate.creditsEach }} c/u). Solo se cobran las que se generen.
          </template>
          <template v-else>Listo: se generaron {{ imagesDone }} imágenes.</template>
        </p>
        <Button v-if="estimate.slots" size="sm" :variant="wantImages ? 'primary' : 'outline'" :loading="generatingImages" :disabled="!canPayImages" @click="generateImages">
          <ImagePlus class="h-4 w-4" /> Generar {{ estimate.slots === 1 ? 'imagen' : `${estimate.slots} imágenes` }}
        </Button>
      </div>

      <p class="rounded-lg bg-muted/50 p-3 text-xs text-fg-muted">
        Al usarla, la verás en la vista previa del editor. <strong>Nada se publica</strong> hasta que presiones «Publicar», y puedes deshacer. Luego cambias textos, fotos y colores a tu gusto.
      </p>
      <Alert v-if="error" variant="danger" :icon="AlertCircle">
        <p>{{ error.message }}</p>
        <RouterLink v-if="error.buyCredits" :to="{ name: 'ai' }" class="mt-1 inline-block text-sm font-medium text-primary hover:underline" @click="open = false">Comprar créditos</RouterLink>
      </Alert>
    </div>

    <template v-if="allowed" #footer>
      <div class="flex w-full flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p class="flex items-center gap-1.5 text-xs text-fg-muted" data-testid="ia-creditos">
          <Coins class="h-3.5 w-3.5" aria-hidden="true" />
          Usa {{ AI_TEMPLATE_CREDITS }} créditos de IA<template v-if="balance !== null"> · te quedan {{ balance.toLocaleString('es-CO') }}</template>
        </p>
        <div v-if="!proposal" class="flex gap-2">
          <Button variant="outline" @click="open = false">Cancelar</Button>
          <Button :loading="generating" :disabled="tooShort || notEnough" @click="generate()"><Sparkles class="h-4 w-4" /> Crear plantilla</Button>
        </div>
        <div v-else class="flex flex-wrap gap-2">
          <Button variant="ghost" size="sm" :disabled="generating || generatingImages" @click="restart">Cambiar descripción</Button>
          <Button variant="outline" size="sm" :loading="generating" :disabled="notEnough || generatingImages" title="Genera otra propuesta (usa créditos)" @click="generate(true)"><RefreshCw class="h-4 w-4" /> Otra idea</Button>
          <Button variant="outline" size="sm" :loading="saving" :disabled="!!savedId || generatingImages" @click="save"><Save class="h-4 w-4" /> {{ savedId ? 'Guardada' : 'Guardar en Mis plantillas' }}</Button>
          <Button size="sm" :disabled="generatingImages" @click="useIt"><Wand2 class="h-4 w-4" /> Usar en mi tienda</Button>
        </div>
      </div>
    </template>
  </Dialog>
</template>
