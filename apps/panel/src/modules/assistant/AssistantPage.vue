<script setup lang="ts">
import { Bot, MessageCircleQuestion, Pencil, Plus, RotateCcw, Send, ShoppingCart, Sparkles, Trash2, UserRound } from 'lucide-vue-next';
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue';
import ChipsInput from '@/components/ChipsInput.vue';
import PageHeader from '@/components/PageHeader.vue';
import PlanLock from '@/components/PlanLock.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Dialog from '@/components/ui/Dialog.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Switch from '@/components/ui/Switch.vue';
import Tabs from '@/components/ui/Tabs.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { confirm } from '@/composables/useConfirm';
import { notifyError } from '@/lib/notify';
import { cn, minutesToTime, timeToMinutes } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { useUiStore } from '@/stores/ui';
import { assistantApi, STATE_LABELS, type BotSettings, type Faq, type SimReply, type Synonym } from './api';

const auth = useAuthStore();
const ui = useUiStore();
const allowed = computed(() => auth.can('bot'));
const isAdmin = computed(() => auth.hasRole('OWNER', 'ADMIN'));
const canFaq = computed(() => auth.hasRole('OWNER', 'ADMIN', 'CHAT_AGENT'));
const tab = ref<'settings' | 'faqs' | 'synonyms' | 'simulator'>('simulator');

// ── Configuración ──
const loaded = ref(false);
const saving = ref(false);
const s = reactive({ enabled: true, name: '', tone: 'cercano' as 'cercano' | 'formal', greeting: '', offHoursMessage: '', orderConfirmation: '', hoursOn: false, from: '08:00', to: '20:00', handoffKeywords: [] as string[], aiEnabled: false });
const fieldRefs: Record<string, HTMLTextAreaElement | null> = {};

onMounted(async () => {
  if (!allowed.value) return;
  try {
    const [cfg, f, syn] = await Promise.all([assistantApi.settings(), assistantApi.faqs(), assistantApi.synonyms()]);
    fill(cfg);
    faqs.value = f;
    synonyms.value = syn;
  } catch (e) {
    notifyError(e, 'No pudimos cargar el asistente');
  } finally {
    loaded.value = true;
  }
});

function fill(c: BotSettings) {
  Object.assign(s, {
    enabled: c.enabled !== false,
    name: c.name ?? '',
    tone: c.tone ?? 'cercano',
    greeting: c.greeting ?? '',
    offHoursMessage: c.offHoursMessage ?? '',
    orderConfirmation: c.orderConfirmation ?? '',
    hoursOn: !!c.botHours,
    from: c.botHours ? minutesToTime(c.botHours.from) : '08:00',
    to: c.botHours ? minutesToTime(c.botHours.to === 1440 ? 0 : c.botHours.to) : '20:00',
    handoffKeywords: c.handoffKeywords ?? [],
    aiEnabled: !!c.aiEnabled,
  });
}

function insertVar(field: 'greeting' | 'offHoursMessage' | 'orderConfirmation', v: string) {
  const el = fieldRefs[field];
  const token = `{${v}}`;
  const start = el?.selectionStart ?? s[field].length;
  const end = el?.selectionEnd ?? s[field].length;
  s[field] = (s[field].slice(0, start) + token + s[field].slice(end)).slice(0, 500);
  void nextTick(() => {
    el?.focus();
    el?.setSelectionRange(start + token.length, start + token.length);
  });
}

async function saveSettings() {
  if (s.name && (s.name.trim().length < 2 || s.name.trim().length > 30)) return toast.error('El nombre del asistente debe tener entre 2 y 30 caracteres');
  saving.value = true;
  try {
    const body: BotSettings = {
      enabled: s.enabled,
      tone: s.tone,
      greeting: s.greeting.trim() || undefined,
      offHoursMessage: s.offHoursMessage.trim() || undefined,
      orderConfirmation: s.orderConfirmation.trim() || undefined,
      botHours: s.hoursOn ? { from: timeToMinutes(s.from), to: timeToMinutes(s.to) || 1440 } : null,
      handoffKeywords: s.handoffKeywords,
      aiEnabled: auth.can('ai') ? s.aiEnabled : false,
      ...(s.name.trim() ? { name: s.name.trim() } : {}),
    };
    fill(await assistantApi.setSettings(body));
    toast.success('Asistente actualizado');
  } catch (e) {
    notifyError(e, 'No se pudo guardar');
  } finally {
    saving.value = false;
  }
}

// ── FAQs ──
const faqs = ref<Faq[]>([]);
const faqOpen = ref(false);
const faqEditing = ref<Faq | null>(null);
const faqForm = ref({ question: '', variants: [] as string[], answer: '', active: true });
function openFaq(f?: Faq) {
  faqEditing.value = f ?? null;
  faqForm.value = f ? { question: f.question, variants: [...f.variants], answer: f.answer, active: f.active } : { question: '', variants: [], answer: '', active: true };
  faqOpen.value = true;
}
async function saveFaq() {
  const f = faqForm.value;
  if (f.question.trim().length < 3 || f.answer.trim().length < 2) return toast.error('Escribe la pregunta y la respuesta');
  try {
    const body = { question: f.question.trim(), variants: f.variants, answer: f.answer.trim(), active: f.active };
    if (faqEditing.value) await assistantApi.updateFaq(faqEditing.value.id, body);
    else await assistantApi.createFaq(body);
    faqs.value = await assistantApi.faqs();
    faqOpen.value = false;
    toast.success('Pregunta guardada');
  } catch (e) {
    notifyError(e);
  }
}
async function removeFaq(f: Faq) {
  if (!(await confirm({ title: '¿Eliminar esta pregunta?', description: f.question, confirmLabel: 'Eliminar', danger: true }))) return;
  try {
    await assistantApi.deleteFaq(f.id);
    faqs.value = faqs.value.filter((x) => x.id !== f.id);
  } catch (e) {
    notifyError(e);
  }
}

// ── Sinónimos ──
const synonyms = ref<Synonym[]>([]);
const syn = ref({ term: '', synonyms: [] as string[] });
async function addSynonym() {
  if (syn.value.term.trim().length < 2 || !syn.value.synonyms.length) return toast.error('Escribe el término y al menos un sinónimo');
  try {
    await assistantApi.createSynonym({ term: syn.value.term.trim(), synonyms: syn.value.synonyms });
    synonyms.value = await assistantApi.synonyms();
    syn.value = { term: '', synonyms: [] };
  } catch (e) {
    notifyError(e);
  }
}
async function removeSynonym(x: Synonym) {
  try {
    await assistantApi.deleteSynonym(x.id);
    synonyms.value = synonyms.value.filter((y) => y.id !== x.id);
  } catch (e) {
    notifyError(e);
  }
}

// ── Simulador ──
interface SimMsg {
  from: 'user' | 'bot';
  text: string;
  actions?: SimReply['actions'];
  handoff?: boolean;
}
const sim = ref<SimMsg[]>([]);
const simText = ref('');
const simChannel = ref<'WHATSAPP' | 'WEBCHAT'>('WHATSAPP');
const simState = ref('IDLE');
const simCart = ref<{ label: string; quantity: number }[]>([]);
const simBusy = ref(false);
const simBox = ref<HTMLElement | null>(null);
let resetNext = true;

async function simSend(text: string, display?: string) {
  if (!text.trim() || simBusy.value) return;
  sim.value.push({ from: 'user', text: display ?? text });
  simText.value = '';
  simBusy.value = true;
  try {
    const r = await assistantApi.simulate({ text, channel: simChannel.value, reset: resetNext || undefined, name: 'Cliente de prueba' });
    resetNext = false;
    for (const rep of r.replies) sim.value.push({ from: 'bot', text: rep.text, actions: rep.actions, handoff: rep.handoff });
    if (!r.replies.length) sim.value.push({ from: 'bot', text: '(El asistente no respondió: puede estar apagado o fuera de horario.)' });
    simState.value = r.state;
    simCart.value = r.cart;
  } catch (e) {
    notifyError(e, 'No se pudo simular');
  } finally {
    simBusy.value = false;
    await nextTick();
    simBox.value?.scrollTo({ top: simBox.value.scrollHeight, behavior: 'smooth' });
  }
}
function tapAction(i: number, title: string) {
  void simSend(`opt:${i + 1}`, title);
}
function simReset() {
  sim.value = [];
  simState.value = 'IDLE';
  simCart.value = [];
  resetNext = true;
}
watch(simChannel, simReset);
const lastActionsIndex = computed(() => {
  for (let i = sim.value.length - 1; i >= 0; i--) if (sim.value[i]!.from === 'bot' && sim.value[i]!.actions?.length) return i;
  return -1;
});
const SUGGESTIONS = ['Hola', 'Quiero ver el catálogo', '¿Hacen domicilios?', 'Quiero 2 camisetas talla M', 'Hablar con un asesor'];
const VARS = ['nombre', 'total', 'pedido'];
</script>

<template>
  <div class="page-container max-w-6xl">
    <PageHeader title="Asistente de ventas" description="Bot que atiende WhatsApp y el chat web: muestra el catálogo, arma el carrito y crea pedidos. Sin IA generativa: costo por mensaje $0." />
    <PlanLock v-if="!allowed" feature="bot" title="Asistente de ventas" description="Responde 24/7, muestra productos con botones y toma pedidos solo. Disponible desde el plan Emprendedor." />
    <template v-else>
      <Tabs
        v-model="tab"
        :tabs="[
          { value: 'simulator', label: 'Simulador', icon: Bot },
          { value: 'settings', label: 'Configuración' },
          { value: 'faqs', label: 'Preguntas frecuentes', count: faqs.length },
          { value: 'synonyms', label: 'Sinónimos', count: synonyms.length },
        ]"
        class="mb-5"
      />

      <div v-if="!loaded" class="space-y-3"><Skeleton class="h-40" /></div>

      <div v-else-if="tab === 'simulator'" class="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <Card :padded="false">
          <div class="flex items-center gap-2 border-b border-border px-4 py-3">
            <span class="flex h-9 w-9 items-center justify-center rounded-full bg-success/15 text-success"><Bot class="h-4 w-4" aria-hidden="true" /></span>
            <div class="flex-1">
              <p class="text-sm font-semibold text-fg">{{ s.name || 'Asistente' }}</p>
              <p class="text-xs text-fg-muted">Prueba con las mismas reglas, inventario y precios reales. No se envía nada a clientes.</p>
            </div>
            <Select v-model="simChannel" :options="[{ value: 'WHATSAPP', label: 'WhatsApp' }, { value: 'WEBCHAT', label: 'Chat web' }]" aria-label="Canal simulado" class="w-32" />
            <Button variant="ghost" size="icon-sm" aria-label="Reiniciar conversación" title="Reiniciar" @click="simReset"><RotateCcw class="h-4 w-4" /></Button>
          </div>
          <div ref="simBox" class="h-[460px] space-y-2 overflow-y-auto bg-[#efeae2] p-4 dark:bg-slate-950/60" aria-live="polite">
            <p v-if="!sim.length" class="mx-auto mt-20 max-w-xs text-center text-sm text-fg-muted">Escribe como lo haría un cliente. Los botones del bot se pueden tocar.</p>
            <div v-for="(m, i) in sim" :key="i" :class="cn('flex flex-col', m.from === 'user' ? 'items-end' : 'items-start')">
              <div :class="cn('max-w-[80%] rounded-2xl px-3 py-2 text-sm shadow-sm', m.from === 'user' ? 'rounded-br-md bg-[#d9fdd3] text-slate-900 dark:bg-emerald-900/60 dark:text-emerald-50' : 'rounded-bl-md bg-white text-slate-900 dark:bg-slate-800 dark:text-slate-100')">
                <p class="whitespace-pre-wrap break-words">{{ m.text }}</p>
                <p v-if="m.handoff" class="mt-1 flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-300"><UserRound class="h-3 w-3" aria-hidden="true" /> Pasa a un asesor humano</p>
              </div>
              <div v-if="m.actions?.length" class="mt-1.5 flex max-w-[85%] flex-wrap gap-1.5">
                <button
                  v-for="(a, j) in m.actions"
                  :key="a.id"
                  type="button"
                  :disabled="i !== lastActionsIndex || simBusy"
                  class="rounded-full border border-sky-300 bg-white px-3 py-1 text-xs font-medium text-sky-700 shadow-sm hover:bg-sky-50 disabled:opacity-50 dark:border-sky-700 dark:bg-slate-800 dark:text-sky-300"
                  :title="a.description"
                  @click="tapAction(j, a.title)"
                >
                  {{ a.title }}
                </button>
              </div>
            </div>
            <p v-if="simBusy" class="text-xs text-fg-muted" role="status">Escribiendo…</p>
          </div>
          <div class="border-t border-border p-3">
            <div class="mb-2 flex flex-wrap gap-1.5">
              <button v-for="sug in SUGGESTIONS" :key="sug" type="button" class="rounded-full border border-border px-2.5 py-0.5 text-xs text-fg-muted hover:text-fg" @click="simSend(sug)">{{ sug }}</button>
            </div>
            <form class="flex gap-2" @submit.prevent="simSend(simText)">
              <Input v-model="simText" placeholder="Escribe un mensaje como cliente…" aria-label="Mensaje de prueba" maxlength="1000" class="flex-1" />
              <Button type="submit" :loading="simBusy" :disabled="!simText.trim()" aria-label="Enviar"><Send v-if="!simBusy" class="h-4 w-4" /></Button>
            </form>
          </div>
        </Card>
        <div class="space-y-4">
          <Card title="Estado de la conversación">
            <Badge variant="primary">{{ STATE_LABELS[simState] ?? simState }}</Badge>
            <p class="mt-2 font-mono text-[11px] text-fg-muted">{{ simState }}</p>
          </Card>
          <Card>
            <template #header><p class="flex items-center gap-2 text-[15px] font-semibold text-fg"><ShoppingCart class="h-4 w-4" aria-hidden="true" /> Carrito</p></template>
            <p v-if="!simCart.length" class="text-sm text-fg-muted">Vacío</p>
            <ul v-else class="space-y-1.5 text-sm">
              <li v-for="(c, i) in simCart" :key="i" class="flex justify-between gap-2"><span class="truncate">{{ c.label }}</span><span class="tabular-nums text-fg-muted">×{{ c.quantity }}</span></li>
            </ul>
          </Card>
          <Alert v-if="!s.enabled" variant="warning">El asistente está apagado: actívalo en Configuración para que responda.</Alert>
        </div>
      </div>

      <form v-else-if="tab === 'settings'" class="space-y-6" @submit.prevent="saveSettings">
        <Card title="General">
          <fieldset :disabled="!isAdmin" class="grid gap-5 sm:grid-cols-2">
            <Switch id="bot-on" v-model="s.enabled" label="Asistente activo" description="Responde automáticamente en WhatsApp y chat web." class="sm:col-span-2" />
            <FormField label="Nombre del asistente" for="bot-name"><Input id="bot-name" v-model="s.name" maxlength="30" placeholder="Valen" /></FormField>
            <fieldset>
              <legend class="mb-1.5 text-[13px] font-medium text-fg">Tono</legend>
              <div class="inline-flex rounded-lg bg-muted p-0.5" role="radiogroup">
                <button v-for="t in [{ v: 'cercano', l: 'Cercano (tú)' }, { v: 'formal', l: 'Formal (usted)' }] as const" :key="t.v" type="button" role="radio" :aria-checked="s.tone === t.v" :class="cn('rounded-md px-3 py-1.5 text-sm', s.tone === t.v ? 'bg-surface font-medium text-fg shadow-sm' : 'text-fg-muted')" @click="s.tone = t.v">{{ t.l }}</button>
              </div>
            </fieldset>
            <div class="sm:col-span-2">
              <Switch id="bot-hours" v-model="s.hoursOn" label="Horario propio del asistente" description="Si está apagado, responde siempre (fuera del horario de la sede avisa que está cerrado)." />
              <div v-if="s.hoursOn" class="mt-3 flex items-center gap-2">
                <Input v-model="s.from" type="time" aria-label="Desde" class="w-32" /><span class="text-fg-muted">a</span><Input v-model="s.to" type="time" aria-label="Hasta" class="w-32" />
              </div>
            </div>
            <FormField label="Palabras para pasar a un humano" class="sm:col-span-2" hint="Además de “asesor”, “humano”, etc. Enter para agregar.">
              <ChipsInput v-model="s.handoffKeywords" :max="20" :max-length="40" placeholder="reclamo, garantía…" />
            </FormField>
          </fieldset>
        </Card>
        <Card title="Mensajes" description="Usa variables: se reemplazan por los datos reales del cliente y del pedido.">
          <fieldset :disabled="!isAdmin" class="space-y-5">
            <FormField v-for="f in [{ k: 'greeting', l: 'Saludo', p: '¡Hola {nombre}! 👋 Soy Valen de Moda Andina.' }, { k: 'offHoursMessage', l: 'Fuera de horario', p: 'Estamos cerrados. Déjanos tu pedido y lo confirmamos al abrir.' }, { k: 'orderConfirmation', l: 'Confirmación de pedido', p: '¡Listo {nombre}! Tu pedido #{pedido} por {total} quedó registrado.' }] as const" :key="f.k" :label="f.l" :for="`bot-${f.k}`">
              <template #label-extra>
                <span class="flex gap-1">
                  <button v-for="v in VARS" :key="v" type="button" class="rounded-md bg-primary/10 px-1.5 py-0.5 font-mono text-[11px] text-primary hover:bg-primary/20" :aria-label="`Insertar variable ${v}`" @click="insertVar(f.k, v)">{{ '{' + v + '}' }}</button>
                </span>
              </template>
              <textarea
                :id="`bot-${f.k}`"
                :ref="(el) => (fieldRefs[f.k] = el as HTMLTextAreaElement | null)"
                v-model="s[f.k]"
                rows="2"
                maxlength="500"
                :placeholder="f.p"
                class="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg shadow-sm placeholder:text-fg-muted/70 focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/60"
              />
            </FormField>
          </fieldset>
        </Card>
        <Card>
          <template #header><p class="flex items-center gap-2 text-[15px] font-semibold text-fg"><Sparkles class="h-4 w-4 text-amber-500" aria-hidden="true" /> IA avanzada</p></template>
          <Switch v-if="auth.can('ai')" id="bot-ai" v-model="s.aiEnabled" :disabled="!isAdmin" label="Usar IA cuando el asistente básico no entienda" description="Consume créditos de IA. Siempre con las mismas herramientas y precios del sistema." />
          <PlanLock v-else feature="ai" compact />
          <button v-if="!auth.can('ai')" type="button" class="mt-2 text-sm font-medium text-primary hover:underline" @click="ui.showUpgrade({ feature: 'ai' })">Sube a Distribuidor</button>
        </Card>
        <div v-if="isAdmin" class="flex justify-end"><Button type="submit" :loading="saving">Guardar configuración</Button></div>
      </form>

      <Card v-else-if="tab === 'faqs'" title="Preguntas frecuentes" description="El asistente responde estas preguntas aunque el cliente las escriba distinto (agrega variantes)." :padded="false">
        <template v-if="canFaq" #actions><Button size="sm" @click="openFaq()"><Plus class="h-4 w-4" /> Nueva pregunta</Button></template>
        <EmptyState v-if="!faqs.length" :icon="MessageCircleQuestion" title="Sin preguntas" description="Ej.: “¿Hacen domicilios?”, “¿Cuál es el horario?”, “¿Tienen garantía?”." />
        <ul v-else class="mt-4 divide-y divide-border border-t border-border">
          <li v-for="f in faqs" :key="f.id" class="flex items-start gap-3 px-5 py-3">
            <div class="min-w-0 flex-1">
              <p class="text-sm font-medium text-fg">{{ f.question }} <Badge v-if="!f.active" class="ml-1">Inactiva</Badge></p>
              <p class="mt-0.5 text-sm text-fg-muted">{{ f.answer }}</p>
              <p v-if="f.variants.length" class="mt-1 text-xs text-fg-muted">También: {{ f.variants.join(' · ') }}</p>
            </div>
            <template v-if="canFaq">
              <Button variant="ghost" size="icon-sm" :aria-label="`Editar ${f.question}`" @click="openFaq(f)"><Pencil class="h-4 w-4" /></Button>
              <Button variant="ghost" size="icon-sm" :aria-label="`Eliminar ${f.question}`" @click="removeFaq(f)"><Trash2 class="h-4 w-4" /></Button>
            </template>
          </li>
        </ul>
      </Card>

      <Card v-else title="Sinónimos" description="Palabras que tus clientes usan para referirse a tus productos (ej.: “buzo” = “saco”, “hoodie”).">
        <form v-if="isAdmin" class="mb-4 grid gap-2 sm:grid-cols-[12rem_1fr_auto]" @submit.prevent="addSynonym">
          <Input v-model="syn.term" maxlength="40" placeholder="Término (buzo)" aria-label="Término" />
          <ChipsInput v-model="syn.synonyms" :max="30" :max-length="40" placeholder="saco, hoodie, chaqueta…" />
          <Button type="submit"><Plus class="h-4 w-4" /> Agregar</Button>
        </form>
        <p v-if="!synonyms.length" class="text-sm text-fg-muted">Sin sinónimos todavía.</p>
        <ul v-else class="divide-y divide-border rounded-xl border border-border">
          <li v-for="x in synonyms" :key="x.id" class="flex items-center gap-3 px-4 py-2.5 text-sm">
            <span class="font-medium text-fg">{{ x.term }}</span>
            <span class="flex flex-1 flex-wrap gap-1"><Badge v-for="w in x.synonyms" :key="w">{{ w }}</Badge></span>
            <Button v-if="isAdmin" variant="ghost" size="icon-sm" :aria-label="`Eliminar ${x.term}`" @click="removeSynonym(x)"><Trash2 class="h-4 w-4" /></Button>
          </li>
        </ul>
      </Card>
    </template>

    <Dialog v-model:open="faqOpen" :title="faqEditing ? 'Editar pregunta' : 'Nueva pregunta frecuente'">
      <div class="space-y-4">
        <FormField label="Pregunta" for="faq-q"><Input id="faq-q" v-model="faqForm.question" maxlength="200" placeholder="¿Hacen domicilios?" data-autofocus /></FormField>
        <FormField label="Otras formas de preguntarlo" hint="Enter para agregar cada variante."><ChipsInput v-model="faqForm.variants" :max="20" :max-length="200" placeholder="mandan a domicilio, envían a casa…" /></FormField>
        <FormField label="Respuesta" for="faq-a"><Textarea id="faq-a" v-model="faqForm.answer" :rows="3" maxlength="1000" /></FormField>
        <Switch id="faq-active" v-model="faqForm.active" label="Activa" />
      </div>
      <template #footer>
        <Button variant="outline" @click="faqOpen = false">Cancelar</Button>
        <Button @click="saveFaq">Guardar</Button>
      </template>
    </Dialog>
  </div>
</template>
