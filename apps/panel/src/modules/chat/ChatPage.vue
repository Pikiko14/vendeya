<script setup lang="ts">
import ChatMediaAudio from './ChatMediaAudio.vue';
import ChatMediaImage from './ChatMediaImage.vue';
import ChatMediaVideo from './ChatMediaVideo.vue';
import { formatCOP, formatDate, formatDateTime, ORDER_STATUS_LABELS, type OrderStatus } from '@vendeya/shared';
import {
  ArrowLeft,
  BarChart3,
  Bell,
  BellOff,
  Bot,
  CheckCheck,
  Clock,
  FileText,
  Hand,
  ImagePlus,
  Inbox,
  MessageSquare,
  MessagesSquare,
  Mic,
  Paperclip,
  Phone,
  Reply,
  RotateCcw,
  RotateCw,
  Search,
  Send,
  ShoppingBag,
  Sparkles,
  Square,
  StickyNote,
  User,
  UserCheck,
  X,
} from 'lucide-vue-next';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import ChipsInput from '@/components/ChipsInput.vue';
import Alert from '@/components/ui/Alert.vue';
import Avatar from '@/components/ui/Avatar.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Dialog from '@/components/ui/Dialog.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Sheet from '@/components/ui/Sheet.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Switch from '@/components/ui/Switch.vue';
import { usePaged } from '@/composables/usePaged';
import { toApiError } from '@/lib/errors';
import { notifyError } from '@/lib/notify';
import type { TeamMember } from '@/lib/types';
import { cn, debounce } from '@/lib/utils';
import { currentConsent, customersApi, type Customer } from '@/modules/customers/api';
import { statusVariant } from '@/modules/orders/api';
import { teamApi } from '@/modules/settings/api';
import { templateVarCount, whatsappApi, type Channel, type WaTemplate } from '@/modules/whatsapp/api';
import { useAuthStore } from '@/stores/auth';
import { useRealtime, useRealtimeStore } from '@/stores/realtime';
import { toast } from '@/stores/toast';
import { useUiStore } from '@/stores/ui';
import { chatApi, playPing, SLA_STYLES, STATUS_LABELS, type ChatMessage, type Conversation, type ConversationStatus, type QuickReply, type Tag } from './api';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const activeId = computed(() => (route.params.id as string | undefined) ?? null);
const canAct = computed(() => auth.hasRole('OWNER', 'ADMIN', 'SELLER', 'CHAT_AGENT'));
const realtime = useRealtimeStore();
const ui = useUiStore();

// ── Lista ──
const list = usePaged(chatApi.list, { status: 'OPEN', assigned: '', mode: '', channelId: '', tag: '', unread: '' }, { pageSize: 30, errorTitle: 'No pudimos cargar las conversaciones' });
const channels = ref<Channel[]>([]);
const tags = ref<Tag[]>([]);
const quickReplies = ref<QuickReply[]>([]);
const members = ref<TeamMember[]>([]);
const channelOf = (id: string) => channels.value.find((c) => c.id === id);
const unreadOnly = computed({ get: () => list.filters.unread === 'true', set: (v: boolean) => (list.filters.unread = v ? 'true' : '') });

onMounted(async () => {
  const [ch, tg, qr, team] = await Promise.allSettled([whatsappApi.channels(), chatApi.tagList(), chatApi.quickReplies(), auth.hasRole('OWNER', 'ADMIN') ? teamApi.list() : Promise.resolve(null)]);
  if (ch.status === 'fulfilled') channels.value = ch.value;
  if (tg.status === 'fulfilled') tags.value = tg.value;
  if (qr.status === 'fulfilled') quickReplies.value = qr.value;
  if (team.status === 'fulfilled' && team.value) members.value = team.value.members;
});

// ── Conversación activa ──
const conv = ref<Conversation | null>(null);
const messages = ref<ChatMessage[]>([]);
const loadingThread = ref(false);
const hasMore = ref(false);
const thread = ref<HTMLElement | null>(null);
const customer = ref<Customer | null>(null);
const infoOpen = ref(false);

async function scrollBottom() {
  await nextTick();
  thread.value?.scrollTo({ top: thread.value.scrollHeight });
}

async function openConversation(id: string) {
  loadingThread.value = true;
  customer.value = null;
  try {
    const [c, m] = await Promise.all([chatApi.get(id), chatApi.messages(id, { limit: 50 })]);
    conv.value = c;
    messages.value = m;
    hasMore.value = m.length === 50;
    await scrollBottom();
    if (c.unreadCount && canAct.value) void chatApi.read(id).then(() => list.load());
    if (c.customerId) customer.value = await customersApi.get(c.customerId).catch(() => null);
  } catch (e) {
    notifyError(e, 'No pudimos abrir la conversación');
    conv.value = null;
  } finally {
    loadingThread.value = false;
  }
}
watch(activeId, (id) => (id ? openConversation(id) : ((conv.value = null), (messages.value = []))), { immediate: true });

async function loadOlder() {
  if (!conv.value || !messages.value[0]) return;
  const before = messages.value[0].createdAt;
  const el = thread.value;
  const prevHeight = el?.scrollHeight ?? 0;
  const older = await chatApi.messages(conv.value.id, { before, limit: 50 }).catch(() => []);
  hasMore.value = older.length === 50;
  messages.value = [...older, ...messages.value];
  await nextTick();
  if (el) el.scrollTop = el.scrollHeight - prevHeight;
}

async function refreshThread() {
  if (!conv.value) return;
  const id = conv.value.id;
  const [c, m] = await Promise.all([chatApi.get(id), chatApi.messages(id, { limit: 50 })]).catch(() => [null, null] as const);
  if (!c || !m || conv.value?.id !== id) return;
  const atBottom = thread.value ? thread.value.scrollHeight - thread.value.scrollTop - thread.value.clientHeight < 80 : true;
  conv.value = c;
  messages.value = m;
  if (atBottom) await scrollBottom();
  if (c.unreadCount && canAct.value && !document.hidden) void chatApi.read(id);
}

// ── Tiempo real y notificaciones ──
const notifyEnabled = ref(typeof Notification !== 'undefined' && Notification.permission === 'granted');
async function enableNotifications() {
  if (typeof Notification === 'undefined') return toast.info('Tu navegador no soporta notificaciones');
  const p = await Notification.requestPermission();
  notifyEnabled.value = p === 'granted';
  if (p !== 'granted') toast.info('No se activaron las notificaciones', 'Puedes permitirlas desde la configuración del navegador.');
}
const refreshList = debounce(() => void list.load(), 400);
useRealtime('message.created', async (p) => {
  refreshList();
  if (p.conversationId === conv.value?.id) await refreshThread();
  if (p.direction === 'IN' && document.hidden) {
    playPing();
    if (notifyEnabled.value) {
      const c = await chatApi.get(p.conversationId!).catch(() => null);
      const n = new Notification(`Nuevo mensaje de ${c?.contactName ?? 'un cliente'}`, { body: 'Abre VendeYa para responder', tag: p.conversationId, icon: '/favicon.svg' });
      n.onclick = () => {
        window.focus();
        void router.push({ name: 'chat-conversation', params: { id: p.conversationId } });
      };
    }
  }
});
useRealtime('conversation.updated', (p) => {
  refreshList();
  if (p.conversationId === conv.value?.id) void chatApi.get(p.conversationId).then((c) => (conv.value = c)).catch(() => undefined);
});

// ── Ventana de 24 h (Cloud API) ──
const now = ref(Date.now());
const clock = setInterval(() => (now.value = Date.now()), 30_000);
onBeforeUnmount(() => clearInterval(clock));
const isCloud = computed(() => !!conv.value && channelOf(conv.value.channelId)?.provider === 'CLOUD');
const windowLeft = computed(() => (conv.value?.windowExpiresAt ? new Date(conv.value.windowExpiresAt).getTime() - now.value : -1));
const windowOpen = computed(() => !isCloud.value || windowLeft.value > 0);
const fmtLeft = (ms: number) => {
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return h ? `${h} h ${m} min` : `${m} min`;
};

// ── Composer ──
const mode = ref<'reply' | 'note'>('reply');
const text = ref('');
const sending = ref(false);
const composer = ref<HTMLTextAreaElement | null>(null);
const qrFilter = computed(() => (text.value.startsWith('/') && !text.value.includes(' ') ? text.value.slice(1).toLowerCase() : null));
const qrMatches = computed(() => (qrFilter.value === null ? [] : quickReplies.value.filter((q) => q.shortcut.toLowerCase().startsWith(qrFilter.value!)).slice(0, 6)));
const qrIndex = ref(0);
watch(qrFilter, () => (qrIndex.value = 0));

function applyQuickReply(q: QuickReply) {
  const firstName = (conv.value?.contactName ?? '').split(' ')[0] ?? '';
  text.value = q.content.replace(/\{nombre\}/g, firstName);
  void nextTick(() => composer.value?.focus());
}

function onComposerKey(e: KeyboardEvent) {
  if (qrMatches.value.length) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      qrIndex.value = (qrIndex.value + 1) % qrMatches.value.length;
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      qrIndex.value = (qrIndex.value - 1 + qrMatches.value.length) % qrMatches.value.length;
      return;
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      applyQuickReply(qrMatches.value[qrIndex.value]!);
      return;
    }
  }
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    void send();
  }
}

// Responder (citar) un mensaje, como en WhatsApp.
const replyingTo = ref<ChatMessage | null>(null);
function startReply(m: ChatMessage) {
  mode.value = 'reply';
  replyingTo.value = m;
  void nextTick(() => composer.value?.focus());
}
function quoted(id?: string | null) {
  return id ? messages.value.find((x) => x.id === id) ?? null : null;
}
const quoteLabel = (m: ChatMessage) => (m.direction === 'IN' ? conv.value?.contactName || 'Cliente' : m.senderType === 'BOT' ? 'Bot' : 'Tú');
watch(() => conv.value?.id, () => (replyingTo.value = null));

async function send() {
  const body = text.value.trim();
  if (!body || !conv.value || sending.value) return;
  sending.value = true;
  try {
    if (mode.value === 'note') await chatApi.note(conv.value.id, body);
    else await chatApi.send(conv.value.id, body, replyingTo.value?.id);
    text.value = '';
    replyingTo.value = null;
    await refreshThread();
    await scrollBottom();
  } catch (e) {
    const err = toApiError(e);
    if (err.code === 'WINDOW_CLOSED') {
      toast.warning('La ventana de 24 horas está cerrada', 'Envía una plantilla aprobada para retomar la conversación.');
      openTemplates();
    } else notifyError(e, 'No se pudo enviar el mensaje');
  } finally {
    sending.value = false;
  }
}

// ── Fotos, audios y reenvíos (solo WhatsApp) ──
const isWhatsapp = computed(() => !!conv.value && channelOf(conv.value.channelId)?.type === 'WHATSAPP');
const fileInput = ref<HTMLInputElement | null>(null);
const uploading = ref(false);

async function sendMediaFile(file: File) {
  if (!conv.value || uploading.value) return;
  if (file.size > 16 * 1024 * 1024) return toast.error('El archivo pesa demasiado (máximo 16 MB)');
  uploading.value = true;
  try {
    // El texto escrito se usa como pie de foto.
    const caption = file.type.startsWith('image/') ? text.value.trim() || undefined : undefined;
    await chatApi.sendMedia(conv.value.id, file, caption);
    if (caption) text.value = '';
    await refreshThread();
    await scrollBottom();
  } catch (e) {
    const err = toApiError(e);
    if (err.code === 'WINDOW_CLOSED') {
      toast.warning('La ventana de 24 horas está cerrada', 'Envía una plantilla aprobada para retomar la conversación.');
      openTemplates();
    } else notifyError(e, 'No se pudo enviar el archivo');
  } finally {
    uploading.value = false;
  }
}
function onPickFile(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0];
  (e.target as HTMLInputElement).value = '';
  if (f) void sendMediaFile(f);
}

// Nota de voz con el micrófono del navegador (el servidor la convierte al formato de WhatsApp).
const recording = ref(false);
const recordSecs = ref(0);
let recorder: MediaRecorder | null = null;
let chunks: Blob[] = [];
let recTimer: ReturnType<typeof setInterval> | null = null;
let cancelRec = false;
const MAX_REC_SECS = 300;

function stopTracks() {
  recorder?.stream.getTracks().forEach((t) => t.stop());
}
async function startRecording() {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return toast.error('Tu navegador no permite grabar audio. Adjunta un archivo de audio.');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mime = ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus', 'audio/mp4'].find((t) => MediaRecorder.isTypeSupported(t));
    recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    chunks = [];
    cancelRec = false;
    recorder.ondataavailable = (ev) => ev.data.size && chunks.push(ev.data);
    recorder.onstop = () => {
      stopTracks();
      if (recTimer) clearInterval(recTimer);
      recording.value = false;
      if (cancelRec || !chunks.length) return;
      const type = recorder?.mimeType || 'audio/webm';
      const ext = type.includes('ogg') ? 'ogg' : type.includes('mp4') ? 'm4a' : 'webm';
      void sendMediaFile(new File(chunks, `nota-de-voz.${ext}`, { type }));
    };
    recorder.start();
    recording.value = true;
    recordSecs.value = 0;
    recTimer = setInterval(() => {
      recordSecs.value++;
      if (recordSecs.value >= MAX_REC_SECS) recorder?.stop();
    }, 1000);
  } catch {
    toast.error('No pudimos usar el micrófono', 'Permite el acceso al micrófono en tu navegador e inténtalo de nuevo.');
  }
}
function stopRecording(send = true) {
  cancelRec = !send;
  if (recorder && recorder.state !== 'inactive') recorder.stop();
}
onBeforeUnmount(() => stopRecording(false));
const recLabel = computed(() => `${Math.floor(recordSecs.value / 60)}:${String(recordSecs.value % 60).padStart(2, '0')}`);

const retrying = ref<string | null>(null);
async function retry(m: ChatMessage) {
  if (!conv.value || retrying.value) return;
  retrying.value = m.id;
  try {
    await chatApi.retry(conv.value.id, m.id);
    await refreshThread();
  } catch (e) {
    const err = toApiError(e);
    if (err.code === 'WINDOW_CLOSED') {
      toast.warning('La ventana de 24 horas está cerrada', 'Envía una plantilla aprobada para retomar la conversación.');
      openTemplates();
    } else notifyError(e, 'No se pudo reenviar');
  } finally {
    retrying.value = null;
  }
}

// ── Plantillas ──
const templatesOpen = ref(false);
const templates = ref<WaTemplate[]>([]);
const chosen = ref<WaTemplate | null>(null);
const vars = ref<string[]>([]);
async function openTemplates() {
  templatesOpen.value = true;
  chosen.value = null;
  try {
    templates.value = (await whatsappApi.templates()).filter((t) => t.status === 'APPROVED');
  } catch (e) {
    notifyError(e, 'No pudimos cargar las plantillas');
  }
}
function chooseTemplate(t: WaTemplate) {
  chosen.value = t;
  vars.value = Array.from({ length: Math.max(t.variables.length, templateVarCount(t.body)) }, (_, i) => (i === 0 ? (conv.value?.contactName ?? '').split(' ')[0] ?? '' : ''));
}
const preview = computed(() => (chosen.value ? chosen.value.body.replace(/\{\{(\d+)\}\}/g, (_, n: string) => vars.value[Number(n) - 1] || `{{${n}}}`) : ''));
async function sendTemplate() {
  if (!chosen.value || !conv.value) return;
  if (vars.value.some((v) => !v.trim())) return toast.error('Completa todas las variables');
  try {
    await chatApi.template(conv.value.id, chosen.value.id, vars.value.map((v) => v.trim()));
    templatesOpen.value = false;
    toast.success('Plantilla enviada');
    await refreshThread();
  } catch (e) {
    notifyError(e, 'No se pudo enviar la plantilla');
  }
}

// ── Acciones ──
async function act(fn: () => Promise<unknown>, ok: string) {
  try {
    await fn();
    toast.success(ok);
    await refreshThread();
    void list.load();
  } catch (e) {
    notifyError(e);
  }
}
const assignTo = (userId: string | null) => act(() => chatApi.assign(conv.value!.id, userId), userId ? (userId === auth.user?.id ? 'Tomaste la conversación' : 'Conversación asignada') : 'Conversación sin asignar');
const takeControl = () => act(async () => {
  await chatApi.bot(conv.value!.id, false);
  if (!conv.value!.assignedToId) await chatApi.assign(conv.value!.id, auth.user!.id);
}, 'Tomaste el control: el bot está en pausa');
const returnToBot = () => act(() => chatApi.bot(conv.value!.id, true), 'La conversación volvió al bot');
const setStatus = (s: ConversationStatus) => act(() => chatApi.status(conv.value!.id, s), s === 'RESOLVED' ? 'Conversación resuelta' : 'Conversación reabierta');
const saveTags = debounce((t: string[]) => void chatApi.tags(conv.value!.id, t).then(() => list.load()).catch(notifyError), 600);
const convTags = computed({
  get: () => conv.value?.tags ?? [],
  set: (t: string[]) => {
    if (!conv.value) return;
    conv.value = { ...conv.value, tags: t };
    saveTags(t);
  },
});
const memberName = (id: string | null) => (id ? (id === auth.user?.id ? 'Tú' : (members.value.find((m) => m.user.id === id)?.user.name ?? 'Otro agente')) : 'Sin asignar');
const assignOptions = computed(() => [{ value: '', label: 'Sin asignar' }, ...members.value.filter((m) => ['OWNER', 'ADMIN', 'CHAT_AGENT', 'SELLER'].includes(m.role)).map((m) => ({ value: m.user.id, label: m.user.name }))]);

async function openAttachment(m: ChatMessage) {
  try {
    const r = await chatApi.attachment(conv.value!.id, m.id);
    window.open(r.url, '_blank', 'noopener,noreferrer');
  } catch (e) {
    notifyError(e, 'No se pudo abrir el adjunto');
  }
}

/** Abre el pedido nuevo armado desde el chat: "auto" (bot y mensajes, gratis) o "ai" (IA, Distribuidor). */
function createOrder(draft: 'auto' | 'ai' = 'auto') {
  const c = conv.value!;
  if (draft === 'ai' && !auth.can('ai')) return ui.showUpgrade({ feature: 'ai' });
  void router.push({
    name: 'order-new',
    query: {
      channel: 'CHAT',
      conversationId: c.id,
      draft,
      ...(c.customerId ? { customerId: c.customerId } : { name: c.contactName ?? '', phone: c.contactPhone ?? '' }),
    },
  });
}

const channelOptions = computed(() => [{ value: '', label: 'Todos los canales' }, ...channels.value.map((c) => ({ value: c.id, label: c.name }))]);
const tagOptions = computed(() => [{ value: '', label: 'Todas las etiquetas' }, ...tags.value.map((t) => ({ value: t.name, label: t.name }))]);
const timeAgo = (iso: string) => {
  const m = Math.round((now.value - new Date(iso).getTime()) / 60_000);
  if (m < 1) return 'ahora';
  if (m < 60) return `${m} min`;
  if (m < 1440) return `${Math.floor(m / 60)} h`;
  return formatDate(iso).slice(0, 5);
};
const bubbleClass = (m: ChatMessage) =>
  m.direction === 'NOTE'
    ? 'mx-auto w-full max-w-lg border border-amber-300/60 bg-amber-50 text-amber-950 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100'
    : m.senderType === 'SYSTEM'
      ? 'mx-auto bg-transparent text-center text-xs text-fg-muted'
      : m.direction === 'IN'
        ? 'mr-auto bg-surface border border-border text-fg rounded-bl-md'
        : m.senderType === 'BOT'
          ? 'ml-auto bg-muted text-fg rounded-br-md'
          : 'ml-auto bg-primary text-primary-fg rounded-br-md';
</script>

<template>
  <div class="flex min-h-0 flex-1 overflow-hidden">
    <!-- Lista -->
    <aside :class="cn('flex w-full shrink-0 flex-col border-r border-border bg-surface md:w-72 xl:w-80', activeId && 'hidden md:flex')" aria-label="Conversaciones">
      <div class="space-y-2 border-b border-border p-3">
        <div class="flex items-center justify-between">
          <h1 class="flex items-center gap-2 text-base font-semibold text-fg">
            Chat Center
            <span :class="cn('inline-flex items-center gap-1 text-[11px] font-normal', realtime.connected ? 'text-success' : 'text-fg-muted')" role="status">
              <span :class="cn('h-1.5 w-1.5 rounded-full', realtime.connected ? 'bg-success' : 'bg-fg-muted')" aria-hidden="true" />{{ realtime.connected ? 'En vivo' : 'Sin conexión en vivo' }}
            </span>
          </h1>
          <div class="flex items-center gap-1">
            <Button variant="ghost" size="icon-sm" :aria-label="notifyEnabled ? 'Notificaciones activas' : 'Activar notificaciones'" :title="notifyEnabled ? 'Notificaciones activas' : 'Activar notificaciones'" @click="enableNotifications">
              <Bell v-if="notifyEnabled" class="h-4 w-4 text-primary" /><BellOff v-else class="h-4 w-4" />
            </Button>
            <Button v-if="auth.hasRole('OWNER', 'ADMIN', 'CHAT_AGENT')" variant="ghost" size="icon-sm" :to="{ name: 'chat-metrics' }" aria-label="Métricas del chat" title="Métricas"><BarChart3 class="h-4 w-4" /></Button>
            <Button variant="ghost" size="icon-sm" :to="{ name: 'chat-settings' }" aria-label="Respuestas rápidas y etiquetas" title="Respuestas rápidas"><MessageSquare class="h-4 w-4" /></Button>
          </div>
        </div>
        <Input v-model="list.q.value" type="search" placeholder="Buscar nombre o celular" aria-label="Buscar conversaciones">
          <template #leading><Search class="ml-3 h-4 w-4 text-fg-muted" aria-hidden="true" /></template>
        </Input>
        <div class="grid grid-cols-3 gap-1 rounded-lg bg-muted p-0.5 text-xs" role="radiogroup" aria-label="Estado">
          <button v-for="s in ['OPEN', 'PENDING', 'RESOLVED'] as const" :key="s" type="button" role="radio" :aria-checked="list.filters.status === s" :class="cn('rounded-md py-1', list.filters.status === s ? 'bg-surface font-medium text-fg shadow-sm' : 'text-fg-muted')" @click="list.filters.status = s">
            {{ STATUS_LABELS[s] }}s
          </button>
        </div>
        <div class="grid grid-cols-2 gap-1.5">
          <Select v-model="list.filters.assigned" :options="[{ value: '', label: 'Todos' }, { value: 'me', label: 'Mías' }, { value: 'unassigned', label: 'Sin asignar' }]" aria-label="Asignación" />
          <Select v-model="list.filters.mode" :options="[{ value: '', label: 'Bot y humano' }, { value: 'bot', label: 'Con bot' }, { value: 'human', label: 'Con agente' }]" aria-label="Modo" />
          <Select v-model="list.filters.channelId" :options="channelOptions" aria-label="Canal" />
          <Select v-model="list.filters.tag" :options="tagOptions" aria-label="Etiqueta" />
        </div>
        <Switch id="unread-only" v-model="unreadOnly" label="Solo sin leer" />
      </div>
      <div class="flex-1 overflow-y-auto">
        <div v-if="!list.loaded.value" class="space-y-2 p-3"><Skeleton v-for="i in 6" :key="i" class="h-14" /></div>
        <EmptyState v-else-if="!list.items.value.length" :icon="Inbox" title="Bandeja vacía" description="Las conversaciones de WhatsApp y del chat web llegan aquí en tiempo real." />
        <ul v-else>
          <li v-for="c in list.items.value" :key="c.id">
            <RouterLink
              :to="{ name: 'chat-conversation', params: { id: c.id } }"
              :aria-current="c.id === activeId ? 'true' : undefined"
              :class="cn('flex gap-3 border-b border-border px-3 py-3 transition-colors', c.id === activeId ? 'bg-primary/5' : 'hover:bg-muted/50')"
            >
              <Avatar :name="c.contactName ?? c.contactPhone" />
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-2">
                  <p :class="cn('flex-1 truncate text-sm', c.unreadCount ? 'font-semibold text-fg' : 'font-medium text-fg')">{{ c.contactName ?? c.contactPhone ?? 'Visitante' }}</p>
                  <span class="shrink-0 text-[11px] text-fg-muted">{{ timeAgo(c.lastMessageAt) }}</span>
                </div>
                <p class="truncate text-xs text-fg-muted">
                  <span v-if="c.lastMessage?.direction === 'OUT'">{{ c.lastMessage.senderType === 'BOT' ? 'Bot: ' : 'Tú: ' }}</span>
                  <span v-else-if="c.lastMessage?.direction === 'NOTE'">Nota: </span>{{ c.lastMessage?.content ?? 'Sin mensajes' }}
                </p>
                <div class="mt-1 flex flex-wrap items-center gap-1">
                  <Badge v-if="c.botActive" variant="outline" class="px-1.5 text-[10px]"><Bot class="h-3 w-3" aria-hidden="true" /> Bot</Badge>
                  <Badge v-if="c.sla.state !== 'none' && c.sla.state !== 'ok'" :variant="SLA_STYLES[c.sla.state].variant" class="px-1.5 text-[10px]">{{ SLA_STYLES[c.sla.state].label }} · {{ c.sla.minutes }} min</Badge>
                  <Badge v-for="t in c.tags.slice(0, 2)" :key="t" class="px-1.5 text-[10px]">{{ t }}</Badge>
                  <span class="ml-auto truncate text-[10px] text-fg-muted">{{ channelOf(c.channelId)?.name }}</span>
                  <span v-if="c.unreadCount" class="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[11px] font-semibold text-primary-fg">{{ c.unreadCount }}</span>
                </div>
              </div>
            </RouterLink>
          </li>
        </ul>
        <div v-if="list.pages.value > list.page.value" class="p-3"><Button variant="ghost" block size="sm" @click="list.page.value++">Ver más</Button></div>
      </div>
    </aside>

    <!-- Hilo -->
    <section :class="cn('flex min-w-0 flex-1 flex-col bg-bg', !activeId && 'hidden md:flex')" aria-label="Conversación">
      <EmptyState v-if="!activeId" :icon="MessagesSquare" title="Elige una conversación" description="Responde a tus clientes, toma el control del bot o crea pedidos desde el chat." class="m-auto" />
      <template v-else>
        <header class="flex items-center gap-2 border-b border-border bg-surface px-3 py-2.5">
          <Button variant="ghost" size="icon-sm" class="md:hidden" aria-label="Volver a la lista" :to="{ name: 'chat' }"><ArrowLeft class="h-4 w-4" /></Button>
          <template v-if="conv">
            <Avatar :name="conv.contactName ?? conv.contactPhone" />
            <button type="button" class="min-w-0 flex-1 text-left" @click="infoOpen = true">
              <p class="truncate text-sm font-semibold text-fg">{{ conv.contactName ?? conv.contactPhone ?? 'Visitante' }}</p>
              <p class="truncate text-xs text-fg-muted">{{ channelOf(conv.channelId)?.name ?? 'Canal' }} · {{ memberName(conv.assignedToId) }} · {{ STATUS_LABELS[conv.status] }}</p>
            </button>
            <template v-if="canAct">
              <Button v-if="conv.botActive" size="sm" variant="outline" @click="takeControl"><Hand class="h-4 w-4" /> <span class="hidden sm:inline">Tomar control</span></Button>
              <Button v-else size="sm" variant="ghost" @click="returnToBot"><Bot class="h-4 w-4" /> <span class="hidden sm:inline">Devolver al bot</span></Button>
              <Button v-if="conv.status !== 'RESOLVED'" size="sm" @click="setStatus('RESOLVED')"><CheckCheck class="h-4 w-4" /> <span class="hidden sm:inline">Resolver</span></Button>
              <Button v-else size="sm" variant="outline" @click="setStatus('OPEN')"><RotateCcw class="h-4 w-4" /> <span class="hidden sm:inline">Reabrir</span></Button>
            </template>
            <Button variant="ghost" size="icon-sm" class="2xl:hidden" aria-label="Ver datos del cliente" @click="infoOpen = true"><User class="h-4 w-4" /></Button>
          </template>
        </header>

        <div v-if="isCloud && conv" :class="cn('flex items-center gap-2 px-4 py-1.5 text-xs', windowOpen ? 'bg-success/10 text-success' : 'bg-warning/10 text-warning')">
          <Clock class="h-3.5 w-3.5" aria-hidden="true" />
          <span v-if="windowOpen">Ventana de 24 h abierta · quedan {{ fmtLeft(windowLeft) }}</span>
          <span v-else>Ventana de 24 h cerrada: solo puedes enviar plantillas aprobadas.</span>
        </div>

        <div ref="thread" class="flex-1 space-y-2 overflow-y-auto px-4 py-4" aria-live="polite">
          <div v-if="loadingThread" class="space-y-3"><Skeleton v-for="i in 5" :key="i" :class="i % 2 ? 'ml-auto h-10 w-2/3' : 'h-10 w-1/2'" /></div>
          <template v-else>
            <div v-if="hasMore" class="text-center"><Button variant="ghost" size="sm" @click="loadOlder">Cargar mensajes anteriores</Button></div>
            <div v-for="m in messages" :key="m.id" :class="cn('flex w-full flex-col', m.direction === 'IN' ? 'items-start' : m.direction === 'NOTE' || m.senderType === 'SYSTEM' ? 'items-center' : 'items-end')">
              <div :class="cn('group/msg relative max-w-[85%] rounded-2xl px-3.5 py-2 text-sm shadow-sm sm:max-w-[70%]', bubbleClass(m))">
                <button
                  v-if="canAct && (m.direction === 'IN' || m.direction === 'OUT') && m.senderType !== 'SYSTEM' && m.metaMessageId"
                  type="button"
                  :class="cn('absolute top-1 rounded-full border border-border bg-surface p-1 text-fg-muted opacity-0 shadow-sm transition-opacity hover:text-primary focus:opacity-100 group-hover/msg:opacity-100', m.direction === 'IN' ? '-right-8' : '-left-8')"
                  aria-label="Responder este mensaje"
                  title="Responder"
                  @click="startReply(m)"
                >
                  <Reply class="h-3.5 w-3.5" />
                </button>
                <div v-if="m.replyToId" class="mb-1 rounded-lg border-l-4 border-primary/60 bg-black/5 px-2 py-1 text-xs dark:bg-white/10">
                  <template v-if="quoted(m.replyToId)">
                    <span class="block font-semibold text-primary">{{ quoteLabel(quoted(m.replyToId)!) }}</span>
                    <span class="line-clamp-2 text-fg-muted">{{ quoted(m.replyToId)!.content }}</span>
                  </template>
                  <span v-else class="text-fg-muted">Respuesta a un mensaje anterior</span>
                </div>
                <p v-if="m.direction === 'NOTE'" class="mb-0.5 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide"><StickyNote class="h-3 w-3" aria-hidden="true" /> Nota interna</p>
                <p v-else-if="m.senderType === 'BOT'" class="mb-0.5 flex items-center gap-1 text-[11px] font-medium text-fg-muted"><Bot class="h-3 w-3" aria-hidden="true" /> Bot</p>
                <p v-if="!(m.hasMedia && /^\[(Imagen|Audio|Nota de voz|Video|Sticker)\]$/.test(m.content))" class="whitespace-pre-wrap break-words">{{ m.content }}</p>
                <ChatMediaImage v-if="m.type === 'IMAGE' && m.hasMedia" :key="m.id" :conversation-id="conv!.id" :message-id="m.id" />
                <div v-else-if="m.type === 'STICKER' && m.hasMedia" class="w-32"><ChatMediaImage :key="`s-${m.id}`" :conversation-id="conv!.id" :message-id="m.id" /></div>
                <ChatMediaAudio v-else-if="m.type === 'AUDIO' && m.hasMedia" :key="`a-${m.id}`" :conversation-id="conv!.id" :message-id="m.id" />
                <ChatMediaVideo v-else-if="m.type === 'VIDEO' && m.hasMedia" :key="`v-${m.id}`" :conversation-id="conv!.id" :message-id="m.id" />
                <button v-else-if="m.hasMedia" type="button" class="mt-1 inline-flex items-center gap-1 rounded-lg border border-current/20 bg-surface/60 px-2 py-1 text-xs font-medium text-fg hover:underline" @click="openAttachment(m)"><Paperclip class="h-3 w-3" aria-hidden="true" /> {{ m.type === 'DOCUMENT' ? 'Abrir documento' : 'Ver adjunto' }}</button>
                <div v-if="m.interactive?.length" class="mt-2 flex flex-wrap gap-1">
                  <span v-for="a in m.interactive" :key="a.id" class="rounded-full border border-current/20 bg-surface/60 px-2 py-0.5 text-xs text-fg">{{ a.title }}</span>
                </div>
              </div>
              <span class="mt-0.5 px-1 text-[10px] text-fg-muted">
                {{ formatDateTime(m.createdAt).slice(11) }}
                <template v-if="m.direction === 'OUT' && m.senderType !== 'SYSTEM'"> · <span :class="m.deliveryStatus === 'FAILED' && 'text-danger'" :title="m.deliveryStatus === 'FAILED' ? m.error ?? undefined : undefined">{{ m.deliveryStatus === 'FAILED' ? 'Error al enviar' : m.deliveryStatus === 'QUEUED' ? 'Enviando…' : m.deliveryStatus === 'READ' ? 'Leído' : m.deliveryStatus === 'DELIVERED' ? 'Entregado' : 'Enviado' }}</span></template>
                <button
                  v-if="m.direction === 'OUT' && m.deliveryStatus === 'FAILED' && canAct && ['TEXT', 'INTERACTIVE', 'IMAGE', 'AUDIO'].includes(m.type)"
                  type="button"
                  class="ml-1 inline-flex items-center gap-0.5 font-medium text-primary hover:underline disabled:opacity-50"
                  :disabled="retrying === m.id"
                  @click="retry(m)"
                >
                  <RotateCw :class="cn('h-3 w-3', retrying === m.id && 'animate-spin')" aria-hidden="true" /> Reenviar
                </button>
              </span>
            </div>
          </template>
        </div>

        <footer v-if="conv && canAct" class="border-t border-border bg-surface p-3">
          <div class="mb-2 flex items-center gap-1">
            <button type="button" :aria-pressed="mode === 'reply'" :class="cn('rounded-md px-2.5 py-1 text-xs font-medium', mode === 'reply' ? 'bg-muted text-fg' : 'text-fg-muted')" @click="mode = 'reply'">Responder</button>
            <button type="button" :aria-pressed="mode === 'note'" :class="cn('rounded-md px-2.5 py-1 text-xs font-medium', mode === 'note' ? 'bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-200' : 'text-fg-muted')" @click="mode = 'note'">Nota interna</button>
            <span class="ml-auto hidden text-[11px] text-fg-muted xl:inline">Escribe <span class="kbd">/</span> para respuestas rápidas · <span class="kbd">Shift</span>+<span class="kbd">Enter</span> nueva línea</span>
          </div>
          <div v-if="replyingTo && mode === 'reply'" class="mb-2 flex items-start gap-2 rounded-xl border-l-4 border-primary bg-muted/60 px-3 py-2 text-xs">
            <Reply class="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
            <div class="min-w-0 flex-1">
              <span class="block font-semibold text-primary">Respondiendo a {{ quoteLabel(replyingTo) }}</span>
              <span class="line-clamp-2 text-fg-muted">{{ replyingTo.content }}</span>
            </div>
            <button type="button" class="rounded p-0.5 text-fg-muted hover:text-fg" aria-label="Cancelar respuesta" @click="replyingTo = null"><X class="h-3.5 w-3.5" /></button>
          </div>
          <div v-if="mode === 'reply' && !windowOpen" class="flex items-center gap-2">
            <Alert variant="warning" class="flex-1">La ventana de 24 horas está cerrada.</Alert>
            <Button @click="openTemplates"><FileText class="h-4 w-4" /> Enviar plantilla</Button>
          </div>
          <div v-else class="relative flex items-end gap-2">
            <ul v-if="qrMatches.length" class="absolute bottom-full left-0 mb-2 w-full max-w-md overflow-hidden rounded-xl border border-border bg-surface p-1 shadow-pop" role="listbox" aria-label="Respuestas rápidas">
              <li v-for="(q, i) in qrMatches" :key="q.id">
                <button type="button" role="option" :aria-selected="i === qrIndex" :class="cn('w-full rounded-lg px-3 py-2 text-left text-sm', i === qrIndex && 'bg-muted')" @mousedown.prevent="applyQuickReply(q)">
                  <span class="font-mono text-xs text-primary">/{{ q.shortcut }}</span>
                  <span class="block truncate text-fg-muted">{{ q.content }}</span>
                </button>
              </li>
            </ul>
            <textarea
              ref="composer"
              v-model="text"
              rows="1"
              maxlength="4096"
              :placeholder="mode === 'note' ? 'Nota visible solo para tu equipo…' : 'Escribe un mensaje…'"
              :aria-label="mode === 'note' ? 'Nota interna' : 'Mensaje'"
              :class="cn('max-h-40 min-h-[40px] flex-1 resize-none rounded-xl border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring/60', mode === 'note' ? 'border-amber-300 bg-amber-50/60 dark:border-amber-500/30 dark:bg-amber-500/5' : 'border-border bg-surface')"
              @keydown="onComposerKey"
              @input="(e) => (((e.target as HTMLTextAreaElement).style.height = 'auto'), ((e.target as HTMLTextAreaElement).style.height = `${(e.target as HTMLTextAreaElement).scrollHeight}px`))"
            />
            <template v-if="mode === 'reply' && isWhatsapp">
              <input ref="fileInput" type="file" accept="image/jpeg,image/png,image/webp,audio/*" class="sr-only" tabindex="-1" @change="onPickFile" />
              <Button variant="ghost" size="icon" :loading="uploading" :disabled="recording" aria-label="Adjuntar foto o audio" title="Adjuntar foto o audio (lo que escribas va como pie de foto)" @click="fileInput?.click()"><ImagePlus v-if="!uploading" class="h-4 w-4" /></Button>
              <Button v-if="!recording" variant="ghost" size="icon" :disabled="uploading" aria-label="Grabar nota de voz" title="Grabar nota de voz" @click="startRecording"><Mic class="h-4 w-4" /></Button>
              <span v-else class="flex items-center gap-1 rounded-full bg-danger/10 py-1 pl-2.5 pr-1 text-xs font-medium text-danger" role="status">
                <span class="h-2 w-2 animate-pulse rounded-full bg-danger" aria-hidden="true" /> {{ recLabel }}
                <button type="button" class="rounded-full p-1 hover:bg-danger/10" aria-label="Cancelar grabación" @click="stopRecording(false)"><X class="h-3.5 w-3.5" /></button>
                <button type="button" class="rounded-full bg-danger p-1 text-white" aria-label="Detener y enviar nota de voz" @click="stopRecording(true)"><Square class="h-3 w-3" /></button>
              </span>
            </template>
            <Button v-if="isCloud" variant="ghost" size="icon" aria-label="Enviar plantilla" @click="openTemplates"><FileText class="h-4 w-4" /></Button>
            <Button size="icon" :loading="sending" :disabled="!text.trim()" :aria-label="mode === 'note' ? 'Guardar nota' : 'Enviar'" @click="send"><Send v-if="!sending" class="h-4 w-4" /></Button>
          </div>
        </footer>
      </template>
    </section>

    <!-- Panel del cliente -->
    <aside v-if="conv" class="hidden w-80 shrink-0 overflow-y-auto border-l border-border bg-surface p-4 2xl:block" aria-label="Datos del cliente">
      <div class="space-y-5">
        <div class="text-center">
          <Avatar :name="conv.contactName ?? conv.contactPhone" size="lg" class="mx-auto" />
          <p class="mt-2 font-semibold text-fg">{{ conv.contactName ?? 'Visitante' }}</p>
          <p v-if="conv.contactPhone" class="flex items-center justify-center gap-1 text-sm text-fg-muted"><Phone class="h-3.5 w-3.5" aria-hidden="true" />{{ conv.contactPhone }}</p>
        </div>
        <Button v-if="canAct" block title="Arma el pedido con el carrito del bot o los productos que el cliente nombró" @click="createOrder('auto')"><ShoppingBag class="h-4 w-4" /> Crear pedido desde el chat</Button>
        <Button v-if="canAct" block variant="outline" class="mt-2" :title="auth.can('ai') ? 'La IA lee la conversación y arma el pedido' : 'Disponible en el plan Distribuidor'" @click="createOrder('ai')"><Sparkles class="h-4 w-4 text-amber-500" /> Armar pedido con IA</Button>
        <div v-if="canAct" class="space-y-2">
          <p class="text-xs font-medium uppercase tracking-wide text-fg-muted">Asignación</p>
          <Select v-if="members.length" :model-value="conv.assignedToId ?? ''" :options="assignOptions" aria-label="Asignar a" @update:model-value="assignTo(($event as string) || null)" />
          <Button v-else-if="conv.assignedToId !== auth.user?.id" variant="outline" size="sm" block @click="assignTo(auth.user!.id)"><UserCheck class="h-4 w-4" /> Tomar conversación</Button>
          <p v-else class="text-sm text-fg-muted">Asignada a ti.</p>
        </div>
        <div class="space-y-2">
          <p class="text-xs font-medium uppercase tracking-wide text-fg-muted">Etiquetas</p>
          <ChipsInput v-model="convTags" :max="20" :max-length="30" placeholder="Agregar etiqueta" />
          <div v-if="tags.length" class="flex flex-wrap gap-1">
            <button v-for="t in tags.filter((x) => !convTags.includes(x.name))" :key="t.id" type="button" class="rounded-full border border-border px-2 py-0.5 text-xs text-fg-muted hover:text-fg" @click="convTags = [...convTags, t.name]">+ {{ t.name }}</button>
          </div>
        </div>
        <div v-if="customer" class="space-y-3">
          <div class="flex items-center justify-between">
            <p class="text-xs font-medium uppercase tracking-wide text-fg-muted">Cliente</p>
            <RouterLink :to="{ name: 'customer', params: { id: customer.id } }" class="text-xs font-medium text-primary hover:underline">Ver ficha</RouterLink>
          </div>
          <div class="grid grid-cols-2 gap-2 text-center">
            <div class="rounded-lg bg-muted/50 p-2"><p class="text-xs text-fg-muted">Pedidos</p><p class="font-semibold tabular-nums">{{ customer.ordersCount }}</p></div>
            <div class="rounded-lg bg-muted/50 p-2"><p class="text-xs text-fg-muted">Ticket prom.</p><p class="font-semibold tabular-nums">{{ formatCOP(customer.avgTicket) }}</p></div>
          </div>
          <p class="text-xs text-fg-muted">
            Datos: {{ currentConsent(customer.consents, 'ORDER_DATA')?.granted ? 'autorizado' : 'sin autorización' }} · Marketing:
            {{ currentConsent(customer.consents, 'MARKETING')?.granted ? 'acepta' : 'no acepta' }}
          </p>
          <ul class="space-y-1">
            <li v-for="o in customer.orders.slice(0, 5)" :key="o.id">
              <RouterLink :to="{ name: 'order', params: { id: o.id } }" class="flex items-center justify-between rounded-lg px-2 py-1.5 text-sm hover:bg-muted/50">
                <span>#{{ o.number }} <Badge :variant="statusVariant(o.status as OrderStatus)" class="ml-1">{{ ORDER_STATUS_LABELS[o.status as OrderStatus] ?? o.status }}</Badge></span>
                <span class="tabular-nums">{{ formatCOP(o.total) }}</span>
              </RouterLink>
            </li>
          </ul>
        </div>
        <p v-else class="rounded-lg bg-muted/40 p-3 text-xs text-fg-muted">Este contacto aún no está vinculado a un cliente. Se vincula al crear su primer pedido.</p>
      </div>
    </aside>

    <Sheet v-model:open="infoOpen" :title="conv?.contactName ?? 'Contacto'">
      <div v-if="conv" class="space-y-4 text-sm">
        <p v-if="conv.contactPhone" class="flex items-center gap-2"><Phone class="h-4 w-4 text-fg-muted" aria-hidden="true" />{{ conv.contactPhone }}</p>
        <Button v-if="canAct" block @click="(infoOpen = false), createOrder('auto')"><ShoppingBag class="h-4 w-4" /> Crear pedido desde el chat</Button>
        <Button v-if="canAct" block variant="outline" class="mt-2" @click="(infoOpen = false), createOrder('ai')"><Sparkles class="h-4 w-4 text-amber-500" /> Armar pedido con IA</Button>
        <Button v-if="canAct && conv.assignedToId !== auth.user?.id" variant="outline" block @click="assignTo(auth.user!.id)"><UserCheck class="h-4 w-4" /> Tomar conversación</Button>
        <div>
          <p class="mb-1 text-xs font-medium uppercase tracking-wide text-fg-muted">Etiquetas</p>
          <ChipsInput v-model="convTags" :max="20" :max-length="30" placeholder="Agregar etiqueta" />
        </div>
        <div v-if="customer">
          <p class="mb-1 text-xs font-medium uppercase tracking-wide text-fg-muted">Cliente</p>
          <p>{{ customer.ordersCount }} pedidos · ticket promedio {{ formatCOP(customer.avgTicket) }}</p>
          <RouterLink :to="{ name: 'customer', params: { id: customer.id } }" class="font-medium text-primary hover:underline">Ver ficha del cliente</RouterLink>
        </div>
      </div>
    </Sheet>

    <Dialog v-model:open="templatesOpen" title="Enviar plantilla de WhatsApp" description="Las plantillas aprobadas por Meta permiten escribir fuera de la ventana de 24 horas." size="lg">
      <div v-if="!chosen">
        <p v-if="!templates.length" class="py-6 text-center text-sm text-fg-muted">
          No tienes plantillas aprobadas.
          <RouterLink :to="{ name: 'settings-whatsapp' }" class="font-medium text-primary hover:underline">Crea una en WhatsApp</RouterLink>.
        </p>
        <ul v-else class="divide-y divide-border rounded-xl border border-border">
          <li v-for="t in templates" :key="t.id">
            <button type="button" class="w-full px-4 py-3 text-left hover:bg-muted/50" @click="chooseTemplate(t)">
              <p class="font-mono text-sm font-medium text-fg">{{ t.name }} <Badge class="ml-1">{{ t.category === 'MARKETING' ? 'Marketing' : 'Utilidad' }}</Badge></p>
              <p class="mt-0.5 line-clamp-2 text-sm text-fg-muted">{{ t.body }}</p>
            </button>
          </li>
        </ul>
      </div>
      <div v-else class="space-y-4">
        <button type="button" class="inline-flex items-center gap-1 text-sm text-fg-muted hover:text-fg" @click="chosen = null"><X class="h-3.5 w-3.5" /> Elegir otra</button>
        <FormField v-for="(_, i) in vars" :key="i" :label="`Variable {{${i + 1}}}`" :for="`tv-${i}`"><Input :id="`tv-${i}`" v-model="vars[i]" maxlength="200" /></FormField>
        <div class="rounded-xl bg-[#e7fbe9] p-3 text-sm text-slate-900 dark:bg-emerald-900/30 dark:text-emerald-50">
          <p class="whitespace-pre-wrap">{{ preview }}</p>
        </div>
      </div>
      <template v-if="chosen" #footer>
        <Button variant="outline" @click="templatesOpen = false">Cancelar</Button>
        <Button @click="sendTemplate"><Send class="h-4 w-4" /> Enviar plantilla</Button>
      </template>
    </Dialog>
  </div>
</template>
