<script setup lang="ts">
import type { StoreDesign } from '@vendeya/shared';
import { AlertCircle, Coins, Lock, RefreshCw, Save, Sparkles, Wand2 } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Dialog from '@/components/ui/Dialog.vue';
import Input from '@/components/ui/Input.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { toApiError } from '@/lib/errors';
import { notifyError } from '@/lib/notify';
import { aiApi } from '@/modules/ai/api';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { useUiStore } from '@/stores/ui';
import { AI_TEMPLATE_CREDITS, AI_TEMPLATE_EXAMPLES, aiTemplateError, asStoreTemplate, SECTION_LABELS, storeApi, type AiTemplateProposal } from './api';
import { paletteOf } from './look';
import TemplateThumb from './TemplateThumb.vue';
import { useSavedTemplates } from './useSavedTemplates';

/**
 * "Crear plantilla con IA": el comercio describe su negocio con sus palabras y la IA propone colores,
 * letras y secciones. Se puede probar en el editor, guardar en "Mis plantillas" o pedir otra idea.
 */
const open = defineModel<boolean>('open', { default: false });
const emit = defineEmits<{ apply: [proposal: { name: string; design: StoreDesign; prompt: string }] }>();

const auth = useAuthStore();
const ui = useUiStore();
const saved = useSavedTemplates();
const allowed = computed(() => auth.can('ai'));

const description = ref('');
const attempt = ref(0);
const generating = ref(false);
const saving = ref(false);
const savedId = ref<string | null>(null);
const proposal = ref<(AiTemplateProposal & { prompt: string }) | null>(null);
const name = ref('');
const error = ref<{ message: string; upgrade?: boolean; buyCredits?: boolean } | null>(null);
const balance = ref<number | null>(null);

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
const sectionNames = computed(() => (proposal.value?.design.sections ?? []).filter((s) => s.enabled).map((s) => SECTION_LABELS[s.type]));

watch(open, async (v) => {
  if (!v || !allowed.value) return;
  error.value = null;
  try {
    balance.value = (await aiApi.status()).balance;
  } catch {
    balance.value = null; // el saldo es informativo: el API verifica los créditos al generar
  }
});

async function generate(next = false) {
  if (!allowed.value) return ui.showUpgrade({ feature: 'ai' });
  if (tooShort.value) return (error.value = { message: `Cuéntanos un poco más de tu negocio (mínimo ${MIN} letras).` });
  error.value = null;
  generating.value = true;
  const att = next ? attempt.value + 1 : 0;
  try {
    const r = await storeApi.generateTemplate(description.value.trim(), att);
    attempt.value = att;
    proposal.value = { ...r, prompt: description.value.trim() };
    name.value = r.name;
    savedId.value = null;
    balance.value = r.balance;
    if (r.cached) toast.info('Ya habías pedido esta plantilla', 'Te mostramos la misma propuesta y no se usaron créditos. Usa «Otra idea» si quieres una distinta.');
  } catch (e) {
    const err = aiTemplateError(toApiError(e));
    error.value = err;
    if (err.upgrade) ui.showUpgrade({ feature: 'ai' });
  } finally {
    generating.value = false;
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
    const t = await storeApi.saveTemplate({ name: (name.value.trim() || proposal.value.name).slice(0, 60), source: 'AI', prompt: proposal.value.prompt, design: proposal.value.design });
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
  <Dialog v-model:open="open" title="Crear plantilla con IA" description="Describe tu negocio con tus palabras y la IA arma colores, letras y secciones." size="lg">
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
          <span>Habla de lo que vendes, el estilo (colores, elegante, alegre…) y si quieres ofertas o domicilios.</span>
          <span class="tabular-nums">{{ description.length }}/{{ MAX }}</span>
        </div>
      </div>
      <div>
        <p class="mb-1.5 text-xs font-medium text-fg-muted">Ideas para empezar:</p>
        <div class="flex flex-wrap gap-1.5">
          <button v-for="ex in AI_TEMPLATE_EXAMPLES" :key="ex" type="button" class="rounded-full border border-border px-2.5 py-1 text-xs text-fg-muted transition-colors hover:border-primary/50 hover:text-fg" @click="description = ex">{{ ex }}</button>
        </div>
      </div>
      <Alert v-if="notEnough && !error" variant="warning" :icon="Coins">
        <p>No te alcanzan los créditos de IA: necesitas {{ AI_TEMPLATE_CREDITS }} y tienes {{ balance }}.</p>
        <RouterLink :to="{ name: 'ai' }" class="mt-1 inline-block text-sm font-medium text-primary hover:underline" @click="open = false">Comprar créditos</RouterLink>
      </Alert>
      <Alert v-if="error" variant="danger" :icon="AlertCircle">
        <p>{{ error.message }}</p>
        <RouterLink v-if="error.buyCredits" :to="{ name: 'ai' }" class="mt-1 inline-block text-sm font-medium text-primary hover:underline" @click="open = false">Comprar créditos</RouterLink>
      </Alert>
      <p v-if="generating" class="flex items-center gap-2 text-sm text-fg-muted" role="status"><Wand2 class="h-4 w-4 animate-pulse text-primary" aria-hidden="true" /> Diseñando tu tienda… puede tardar unos segundos.</p>
    </div>

    <!-- Paso 2: propuesta -->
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
      <p class="text-xs text-fg-muted"><span class="font-medium text-fg">Secciones:</span> {{ sectionNames.join(' · ') }}</p>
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
          <Button variant="ghost" size="sm" :disabled="generating" @click="restart">Cambiar descripción</Button>
          <Button variant="outline" size="sm" :loading="generating" :disabled="notEnough" title="Genera otra propuesta (usa créditos)" @click="generate(true)"><RefreshCw class="h-4 w-4" /> Otra idea</Button>
          <Button variant="outline" size="sm" :loading="saving" :disabled="!!savedId" @click="save"><Save class="h-4 w-4" /> {{ savedId ? 'Guardada' : 'Guardar en Mis plantillas' }}</Button>
          <Button size="sm" @click="useIt"><Wand2 class="h-4 w-4" /> Usar en mi tienda</Button>
        </div>
      </div>
    </template>
  </Dialog>
</template>
