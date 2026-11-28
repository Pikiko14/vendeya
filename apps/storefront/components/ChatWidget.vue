<script setup lang="ts">
import { timeCO } from '~/utils/format';
import { MessageCircle, X, Send, Loader2, Bot } from 'lucide-vue-next';
import type { ChatMessage } from '~/types/api';

/**
 * Chat web con el bot/agentes de la tienda. Token de sesión anónimo y acotado en sessionStorage.
 * Los mensajes se muestran SIEMPRE como texto plano (interpolación escapada, sin v-html).
 * Si el backend de chat no existe (404) el widget se oculta.
 */
const props = defineProps<{ storeName: string; botName: string }>();
const slug = useStoreSlug();
const config = useRuntimeConfig();
const base = config.public.apiUrl;
const uid = useId();

const available = ref(false);
const open = ref(false);
const token = ref<string | null>(null);
const messages = ref<ChatMessage[]>([]);
const name = ref('');
const consent = ref(false);
const draft = ref('');
const starting = ref(false);
const sending = ref(false);
const error = ref<string | null>(null);
const log = ref<HTMLElement | null>(null);
const input = ref<HTMLTextAreaElement | null>(null);
const policyOpen = ref(false);
let poller: ReturnType<typeof setInterval> | undefined;

const tokenKey = computed(() => `vendeya:chat:${slug.value}`);
const lastAt = computed(() => messages.value.reduce<string | null>((m, x) => (!m || x.createdAt > m ? x.createdAt : m), null));
const lastActions = computed(() => {
  const last = messages.value[messages.value.length - 1];
  return last && last.direction === 'OUT' && last.actions?.length ? last.actions.slice(0, 6) : [];
});

const ss = {
  get: (k: string) => {
    try {
      return sessionStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string | null) => {
    try {
      v === null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v);
    } catch {
      /* sin almacenamiento */
    }
  },
};

const status = (e: unknown) => (e as { statusCode?: number; status?: number })?.statusCode ?? (e as { status?: number })?.status ?? 0;

function merge(list: ChatMessage[]) {
  const byId = new Map(messages.value.map((m) => [m.id, m]));
  for (const m of list) if (m && typeof m.id === 'string' && typeof m.content === 'string') byId.set(m.id, m);
  messages.value = [...byId.values()].filter((m) => !m.id.startsWith('tmp-') || !list.some((x) => x.content === m.content && x.senderType === 'CUSTOMER')).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

async function scrollDown() {
  await nextTick();
  log.value?.scrollTo({ top: log.value.scrollHeight, behavior: 'smooth' });
}

async function poll() {
  if (!token.value) return;
  try {
    const r = await $fetch<{ messages: ChatMessage[] }>('/public/chat/messages', {
      baseURL: base,
      query: lastAt.value ? { after: lastAt.value } : undefined,
      headers: { 'X-Chat-Token': token.value },
    });
    const before = messages.value.length;
    merge(Array.isArray(r?.messages) ? r.messages : []);
    if (messages.value.length !== before) scrollDown();
  } catch (e) {
    const s = status(e);
    if (s === 401 || s === 403 || s === 404) {
      token.value = null;
      ss.set(tokenKey.value, null);
      stopPolling();
    }
  }
}

function startPolling() {
  stopPolling();
  poll();
  poller = setInterval(poll, 4000);
}
function stopPolling() {
  clearInterval(poller);
  poller = undefined;
}

async function startSession() {
  error.value = null;
  if (!consent.value) {
    error.value = 'Para chatear debes autorizar el tratamiento de tus datos.';
    return;
  }
  starting.value = true;
  try {
    const r = await $fetch<{ sessionToken: string; conversationId: string }>(`/public/stores/${slug.value}/chat/sessions`, {
      baseURL: base,
      method: 'POST',
      body: { ...(name.value.trim().length >= 2 ? { name: name.value.trim().slice(0, 60) } : {}), consent: true },
    });
    if (!r?.sessionToken) throw new Error('sin token');
    token.value = r.sessionToken;
    ss.set(tokenKey.value, r.sessionToken);
    startPolling();
    await nextTick();
    input.value?.focus();
  } catch (e) {
    if (status(e) === 404) {
      available.value = false;
      open.value = false;
      ss.set('vendeya:chat-ok', '0');
      return;
    }
    error.value = apiError(e, 'No pudimos iniciar el chat. Intenta de nuevo.').messages.join(' ');
  } finally {
    starting.value = false;
  }
}

async function send(text?: string) {
  const content = (text ?? draft.value).trim().slice(0, 1000);
  if (!content || !token.value || sending.value) return;
  sending.value = true;
  error.value = null;
  const tmp: ChatMessage = { id: `tmp-${Date.now()}`, direction: 'IN', content, senderType: 'CUSTOMER', createdAt: new Date().toISOString() };
  messages.value = [...messages.value, tmp];
  if (!text) draft.value = '';
  scrollDown();
  try {
    const r = await $fetch<{ message: ChatMessage }>('/public/chat/messages', {
      baseURL: base,
      method: 'POST',
      body: { content },
      headers: { 'X-Chat-Token': token.value },
    });
    messages.value = messages.value.filter((m) => m.id !== tmp.id);
    if (r?.message) merge([r.message]);
  } catch (e) {
    messages.value = messages.value.filter((m) => m.id !== tmp.id);
    if (!text) draft.value = content;
    error.value = apiError(e, 'No se pudo enviar el mensaje.').messages.join(' ');
  } finally {
    sending.value = false;
  }
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    send();
  }
}

watch(open, async (v) => {
  if (v) {
    if (token.value) startPolling();
    await nextTick();
    (token.value ? input.value : (document.getElementById(`${uid}-consent`) as HTMLElement | null))?.focus();
  } else stopPolling();
});

onMounted(() => {
  token.value = ss.get(tokenKey.value);
  const cached = ss.get('vendeya:chat-ok');
  if (cached) {
    available.value = cached === '1';
    return;
  }
  // Sondeo perezoso: ¿existe el backend de chat? (401/400 = sí existe; 404 = no)
  const probe = () =>
    $fetch('/public/chat/messages', { baseURL: base, headers: { 'X-Chat-Token': token.value ?? 'probe' } })
      .then(() => true)
      .catch((e) => status(e) !== 404 && status(e) !== 0)
      .then((ok) => {
        available.value = ok;
        ss.set('vendeya:chat-ok', ok ? '1' : '0');
      });
  const w = window as Window & { requestIdleCallback?: (cb: () => void) => void };
  w.requestIdleCallback ? w.requestIdleCallback(probe) : setTimeout(probe, 1500);
});
onBeforeUnmount(stopPolling);

const who = (m: ChatMessage) => (m.senderType === 'CUSTOMER' ? 'Tú' : m.senderType === 'BOT' ? props.botName : props.storeName);
</script>

<template>
  <div v-if="available">
    <button
      v-if="!open"
      type="button"
      class="flex h-14 w-14 items-center justify-center rounded-full bg-primary text-on-primary shadow-xl ring-4 ring-bg/50 transition hover:scale-105 active:scale-95"
      aria-label="Abrir chat con la tienda"
      aria-haspopup="dialog"
      @click="open = true"
    >
      <MessageCircle class="h-6 w-6" aria-hidden="true" />
    </button>

    <Transition enter-active-class="transition duration-200 ease-out" enter-from-class="translate-y-4 opacity-0" leave-active-class="transition duration-150" leave-to-class="translate-y-4 opacity-0">
      <section
        v-if="open"
        role="dialog"
        :aria-labelledby="`${uid}-title`"
        class="fixed inset-0 z-50 flex flex-col bg-bg text-ink shadow-2xl sm:inset-auto sm:bottom-6 sm:right-6 sm:h-[560px] sm:max-h-[calc(100dvh-3rem)] sm:w-[380px] sm:rounded-theme-lg sm:border sm:border-line"
        @keydown.esc="open = false"
      >
        <header class="flex items-center gap-3 bg-primary px-4 py-3 text-on-primary sm:rounded-t-theme-lg">
          <span class="flex h-9 w-9 items-center justify-center rounded-full bg-on-primary/15"><Bot class="h-5 w-5" aria-hidden="true" /></span>
          <div class="min-w-0 flex-1">
            <h2 :id="`${uid}-title`" class="truncate text-base font-bold !text-current">{{ botName }} · {{ storeName }}</h2>
            <p class="text-xs opacity-85">Normalmente respondemos en minutos</p>
          </div>
          <button type="button" class="flex h-10 w-10 items-center justify-center rounded-full hover:bg-on-primary/15" aria-label="Cerrar chat" @click="open = false">
            <X class="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        <!-- Inicio: consentimiento -->
        <form v-if="!token" class="flex flex-1 flex-col justify-end gap-3 p-4" novalidate @submit.prevent="startSession">
          <p class="rounded-theme bg-surface p-3 text-sm">¡Hola! 👋 Soy {{ botName }}. Pregúntame por productos, precios, domicilios o el estado de tu pedido.</p>
          <div>
            <label :for="`${uid}-name`" class="label">Tu nombre <span class="font-normal text-muted">(opcional)</span></label>
            <input :id="`${uid}-name`" v-model="name" class="input" maxlength="60" autocomplete="given-name" />
          </div>
          <label class="flex items-start gap-2.5 text-sm">
            <input :id="`${uid}-consent`" v-model="consent" type="checkbox" class="mt-0.5 h-5 w-5 shrink-0 accent-[rgb(var(--c-primary))]" />
            <span>
              Autorizo el tratamiento de mis datos conforme a la
              <button type="button" class="font-semibold text-primary-text underline" @click="policyOpen = true">Política de datos</button>.
              Algunas respuestas las da un asistente automático.
            </span>
          </label>
          <p v-if="error" class="field-error" role="alert">{{ error }}</p>
          <button type="submit" class="btn-primary w-full" :disabled="starting">
            <Loader2 v-if="starting" class="h-4 w-4 animate-spin" aria-hidden="true" /> Empezar chat
          </button>
        </form>

        <!-- Conversación -->
        <template v-else>
          <div ref="log" class="flex-1 space-y-2 overflow-y-auto bg-surface/60 p-4" role="log" aria-live="polite" aria-relevant="additions">
            <p v-if="!messages.length" class="text-center text-sm text-muted">Escribe tu mensaje para empezar.</p>
            <div v-for="m in messages" :key="m.id" class="flex" :class="m.senderType === 'CUSTOMER' ? 'justify-end' : 'justify-start'">
              <div
                class="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-[15px] leading-snug"
                :class="m.senderType === 'CUSTOMER' ? 'rounded-br-md bg-primary text-on-primary' : 'rounded-bl-md bg-bg text-ink shadow-sm ring-1 ring-line'"
              >
                <span class="sr-only">{{ who(m) }}: </span>{{ m.content }}
                <span class="mt-0.5 block text-right text-[10px] opacity-70" aria-hidden="true">{{ timeCO(m.createdAt) }}</span>
              </div>
            </div>
          </div>
          <div v-if="lastActions.length" class="flex flex-wrap gap-2 border-t border-line px-3 py-2">
            <button v-for="a in lastActions" :key="a.id" type="button" class="chip !min-h-[36px] !py-1.5 text-xs" :disabled="sending" @click="send(a.title)">{{ a.title }}</button>
          </div>
          <p v-if="error" class="px-4 pt-2 text-sm text-danger" role="alert">{{ error }}</p>
          <form class="flex items-end gap-2 border-t border-line p-3 pb-[max(.75rem,env(safe-area-inset-bottom))]" @submit.prevent="send()">
            <label :for="`${uid}-msg`" class="sr-only">Escribe un mensaje</label>
            <textarea :id="`${uid}-msg`" ref="input" v-model="draft" rows="1" maxlength="1000" class="input max-h-32 min-h-[46px] resize-none" placeholder="Escribe un mensaje…" @keydown="onKey" />
            <button type="submit" class="btn-primary !h-[46px] !w-[46px] !px-0" :disabled="!draft.trim() || sending" aria-label="Enviar mensaje">
              <Loader2 v-if="sending" class="h-4 w-4 animate-spin" aria-hidden="true" />
              <Send v-else class="h-4 w-4" aria-hidden="true" />
            </button>
          </form>
        </template>
      </section>
    </Transition>
    <DataPolicyModal :open="policyOpen" :store-name="storeName" @close="policyOpen = false" />
  </div>
</template>
