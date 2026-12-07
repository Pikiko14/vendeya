<script setup lang="ts">
import type { StoreDesign } from '@vendeya/shared';
import { AlertCircle, Check, Coins, ImagePlus, Info, Lock, Sparkles, Undo2, Wand2 } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Dialog from '@/components/ui/Dialog.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { toApiError } from '@/lib/errors';
import { aiApi } from '@/modules/ai/api';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { useUiStore } from '@/stores/ui';
import {
  AI_ADJUST_EXAMPLES,
  AI_SECTION_CREDITS,
  AI_SECTION_EDIT_EXAMPLES,
  AI_SECTION_EXAMPLES,
  AI_TEMPLATE_CREDITS,
  aiTemplateError,
  describeDesignChanges,
  SECTION_LABELS,
  storeApi,
  type AiAdjustResult,
  type AiAdjustScope,
  type AiImagesResult,
  type EditableSection,
} from './api';

/**
 * IA sobre el borrador, en lenguaje natural:
 * - «Ajustar con IA» (scope store): «pon todo en verde», «quita el banner de ofertas»…
 * - «Nueva sección con IA» (newSection): «una sección de preguntas sobre domicilios»…
 * - «Cambiar diseño con IA» (section): «hazla más llamativa», «cambia a 3 columnas»…
 * El resultado se aplica de una vez como borrador (con deshacer) y aquí se muestra qué cambió.
 */
const open = defineModel<boolean>('open', { default: false });
const props = defineProps<{
  scope: AiAdjustScope;
  /** Sección que se cambia (scope «section»). */
  section?: EditableSection | null;
  /** Dónde se inserta la sección nueva (índice). */
  position?: number;
  /** Diseño actual del editor (limpio, listo para el API). */
  getDesign: () => StoreDesign;
}>();
const emit = defineEmits<{ apply: [result: AiAdjustResult]; images: [result: AiImagesResult]; undo: [] }>();

const auth = useAuthStore();
const ui = useUiStore();
const allowed = computed(() => auth.can('ai'));

const instruction = ref('');
const loading = ref(false);
const loadingImages = ref(false);
const error = ref<{ message: string; upgrade?: boolean; buyCredits?: boolean } | null>(null);
const result = ref<AiAdjustResult | null>(null);
const changes = ref<string[]>([]);
const balance = ref<number | null>(null);
const imagesDone = ref(0);

const credits = computed(() => (props.scope === 'store' ? AI_TEMPLATE_CREDITS : AI_SECTION_CREDITS));
const title = computed(() => (props.scope === 'store' ? 'Ajustar con IA' : props.scope === 'newSection' ? 'Nueva sección con IA' : 'Cambiar diseño con IA'));
const sectionName = computed(() => (props.section ? props.section.title?.trim() || SECTION_LABELS[props.section.type].split(' (')[0] : ''));
const subtitle = computed(() =>
  props.scope === 'store'
    ? 'Escribe el cambio que quieres en tu tienda y la IA lo aplica a tu borrador.'
    : props.scope === 'newSection'
      ? 'Describe la sección que quieres; la IA la arma con tus productos y datos reales.'
      : `Describe cómo quieres que cambie «${sectionName.value}». El resto de tu tienda no se toca.`,
);
const examples = computed(() => (props.scope === 'store' ? AI_ADJUST_EXAMPLES : props.scope === 'newSection' ? AI_SECTION_EXAMPLES : AI_SECTION_EDIT_EXAMPLES));
const placeholder = computed(() => `Ej.: ${examples.value[0]!.toLowerCase()}`);
const tooShort = computed(() => instruction.value.trim().length < 3);
const notEnough = computed(() => balance.value !== null && balance.value < credits.value);
const estimate = computed(() => result.value?.images ?? null);

watch(open, async (v) => {
  if (!v) return;
  instruction.value = '';
  result.value = null;
  error.value = null;
  changes.value = [];
  imagesDone.value = 0;
  if (!allowed.value) return;
  try {
    balance.value = (await aiApi.status()).balance;
  } catch {
    balance.value = null;
  }
});

function showError(e: unknown) {
  const err = aiTemplateError(toApiError(e));
  error.value = err;
  if (err.upgrade) ui.showUpgrade({ feature: 'ai' });
}

async function submit() {
  if (!allowed.value) return ui.showUpgrade({ feature: 'ai' });
  if (tooShort.value) return (error.value = { message: 'Escribe qué quieres (por ejemplo: «pon todo en verde»).' });
  error.value = null;
  loading.value = true;
  try {
    const before = props.getDesign();
    const r = await storeApi.adjustDesign({
      instruction: instruction.value.trim(),
      design: before,
      scope: props.scope,
      ...(props.scope === 'section' && props.section ? { sectionId: props.section.id } : {}),
      ...(props.scope === 'newSection' && props.position !== undefined ? { position: props.position } : {}),
    });
    result.value = r;
    balance.value = r.balance;
    changes.value = r.design ? describeDesignChanges(before, r.design) : [];
    emit('apply', r);
    if (r.cached) toast.info('Ya habías pedido este cambio', 'Te mostramos el mismo resultado y no se usaron créditos.');
  } catch (e) {
    showError(e);
  } finally {
    loading.value = false;
  }
}

async function generateImages() {
  if (!result.value || !estimate.value?.slots) return;
  loadingImages.value = true;
  error.value = null;
  try {
    const r = await storeApi.generateImages({ design: props.getDesign(), ...(result.value.section ? { sectionId: result.value.section.id } : {}) });
    imagesDone.value += r.generated;
    balance.value = r.balance;
    const left = Math.max(0, estimate.value.slots - r.generated);
    result.value = { ...result.value, images: { ...estimate.value, slots: left, total: left * estimate.value.creditsEach } };
    emit('images', r);
    if (r.generated) toast.success(r.generated === 1 ? 'Se generó 1 imagen' : `Se generaron ${r.generated} imágenes`, `Se usaron ${r.credits} créditos.${r.message ? ` ${r.message}` : ''}`);
    else if (r.message) error.value = { message: r.message };
  } catch (e) {
    showError(e);
  } finally {
    loadingImages.value = false;
  }
}

function undo() {
  emit('undo');
  result.value = null;
  changes.value = [];
}
</script>

<template>
  <Dialog v-model:open="open" :title="title" :description="subtitle" size="md">
    <div v-if="!allowed" class="space-y-4 text-center">
      <div class="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary"><Lock class="h-5 w-5" aria-hidden="true" /></div>
      <p class="text-sm text-fg">Diseñar con IA está incluido en el plan <strong>Distribuidor</strong>.</p>
      <Button @click="ui.showUpgrade({ feature: 'ai' })"><Sparkles class="h-4 w-4" /> Conocer el plan</Button>
    </div>

    <!-- Paso 1: pedir el cambio -->
    <form v-else-if="!result" class="space-y-4" @submit.prevent="submit">
      <div class="space-y-1.5">
        <label for="ia-ajuste" class="text-sm font-medium text-fg">¿Qué quieres?</label>
        <Textarea id="ia-ajuste" v-model="instruction" :rows="3" :maxlength="400" :placeholder="placeholder" :disabled="loading" data-testid="ia-ajuste-texto" />
      </div>
      <div class="flex flex-wrap gap-1.5">
        <button v-for="ex in examples" :key="ex" type="button" class="rounded-full border border-border px-2.5 py-1 text-xs text-fg-muted transition-colors hover:border-primary/50 hover:text-fg" @click="instruction = ex">{{ ex }}</button>
      </div>
      <Alert v-if="notEnough && !error" variant="warning" :icon="Coins">
        <p>No te alcanzan los créditos de IA: necesitas {{ credits }} y tienes {{ balance }}.</p>
        <RouterLink :to="{ name: 'ai' }" class="mt-1 inline-block text-sm font-medium text-primary hover:underline" @click="open = false">Comprar créditos</RouterLink>
      </Alert>
      <Alert v-if="error" variant="danger" :icon="AlertCircle" data-testid="ia-ajuste-error">
        <p>{{ error.message }}</p>
        <RouterLink v-if="error.buyCredits" :to="{ name: 'ai' }" class="mt-1 inline-block text-sm font-medium text-primary hover:underline" @click="open = false">Comprar créditos</RouterLink>
      </Alert>
      <p v-if="loading" class="flex items-center gap-2 text-sm text-fg-muted" role="status"><Wand2 class="h-4 w-4 animate-pulse text-primary" aria-hidden="true" /> Aplicando tu cambio…</p>
    </form>

    <!-- Paso 2: aplicado como borrador -->
    <div v-else class="space-y-3" data-testid="ia-ajuste-listo">
      <p class="flex items-center gap-2 text-sm font-medium text-fg"><Check class="h-4 w-4 text-success" aria-hidden="true" /> Listo, ya lo ves en la vista previa.</p>
      <ul v-if="changes.length" class="list-disc space-y-0.5 pl-5 text-xs text-fg-muted">
        <li v-for="c in changes" :key="c">{{ c }}</li>
      </ul>
      <p v-else-if="result.section" class="text-xs text-fg-muted">
        {{ result.replaces ? 'Se cambió' : 'Se agregó' }} la sección «{{ result.section.title?.trim() || SECTION_LABELS[result.section.type].split(' (')[0] }}»<template v-if="result.summary?.products.length"> con {{ result.summary.products.map((p) => p.name).join(', ') }}</template>.
      </p>
      <Alert v-if="result.notes.length" variant="info" :icon="Info">
        <ul class="list-disc space-y-0.5 pl-4 text-xs">
          <li v-for="n in result.notes" :key="n">{{ n }}</li>
        </ul>
      </Alert>
      <div v-if="estimate && (estimate.slots || imagesDone)" class="flex flex-col gap-2 rounded-lg bg-muted/50 p-3 sm:flex-row sm:items-center sm:justify-between">
        <p class="text-xs text-fg-muted">
          <template v-if="estimate.slots">¿Quieres {{ estimate.slots === 1 ? 'una imagen generada' : `${estimate.slots} imágenes generadas` }} con IA? {{ estimate.total }} créditos ({{ estimate.creditsEach }} c/u); solo se cobran las que se generen.</template>
          <template v-else>Listo: se generaron {{ imagesDone }} imágenes.</template>
        </p>
        <Button v-if="estimate.slots" size="sm" variant="outline" :loading="loadingImages" @click="generateImages"><ImagePlus class="h-4 w-4" /> Generar</Button>
      </div>
      <Alert v-if="error" variant="danger" :icon="AlertCircle"><p>{{ error.message }}</p></Alert>
      <p class="text-xs text-fg-muted">Quedó en tu borrador: <strong>nada se publica</strong> hasta que presiones «Publicar».</p>
    </div>

    <template v-if="allowed" #footer>
      <div class="flex w-full flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p class="flex items-center gap-1.5 text-xs text-fg-muted" data-testid="ia-ajuste-creditos">
          <Coins class="h-3.5 w-3.5" aria-hidden="true" />
          Usa {{ credits }} {{ credits === 1 ? 'crédito' : 'créditos' }} de IA (0 con tu llave propia de Claude)<template v-if="balance !== null"> · te quedan {{ balance.toLocaleString('es-CO') }}</template>
        </p>
        <div v-if="!result" class="flex gap-2">
          <Button variant="outline" @click="open = false">Cancelar</Button>
          <Button :loading="loading" :disabled="tooShort || notEnough" data-testid="ia-ajuste-enviar" @click="submit"><Sparkles class="h-4 w-4" /> Aplicar con IA</Button>
        </div>
        <div v-else class="flex gap-2">
          <Button variant="outline" :disabled="loadingImages" @click="undo"><Undo2 class="h-4 w-4" /> Deshacer</Button>
          <Button :disabled="loadingImages" @click="open = false">Listo</Button>
        </div>
      </div>
    </template>
  </Dialog>
</template>
