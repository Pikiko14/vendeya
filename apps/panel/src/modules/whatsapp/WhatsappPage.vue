<script setup lang="ts">
import { formatCOP, formatDate } from '@vendeya/shared';
import { AlertTriangle, BadgeCheck, FlaskConical, LogOut, MessageCircle, Pencil, Plug, Plus, QrCode, RefreshCw, Send, Trash2, Unplug } from 'lucide-vue-next';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import PlanLock from '@/components/PlanLock.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import Dialog from '@/components/ui/Dialog.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Tabs from '@/components/ui/Tabs.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { confirm } from '@/composables/useConfirm';
import { notifyError } from '@/lib/notify';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { useLocationsStore } from '@/stores/locations';
import { useRealtime } from '@/stores/realtime';
import { toast } from '@/stores/toast';
import { launchMetaSignup, preloadMetaSdk } from './metaSignup';
import { CHANNEL_STATUS, PROVIDER_LABELS, TEMPLATE_STATUS, templateVarCount, whatsappApi, type Channel, type UsageSummary, type WaTemplate } from './api';

const auth = useAuthStore();
const locations = useLocationsStore();
void locations.ensure();
const tab = ref<'channels' | 'templates' | 'usage'>('channels');
const channels = ref<Channel[] | null>(null);
const cloudMode = ref<string>('');
const cloudCfg = ref<{ appId: string | null; configId: string | null; graphVersion: string } | null>(null);
/** Conexión con un clic: producción con la app de Meta y el Embedded Signup configurados. */
const oneClick = computed(() => cloudMode.value === 'live' && !!cloudCfg.value?.appId && !!cloudCfg.value?.configId);
const isOwner = computed(() => auth.hasRole('OWNER'));
const canBaileys = computed(() => auth.can('whatsappBaileys'));
const canCloud = computed(() => auth.can('whatsappCloud'));

async function loadChannels() {
  try {
    channels.value = await whatsappApi.channels();
  } catch (e) {
    notifyError(e, 'No pudimos cargar los canales');
    channels.value = [];
  }
}
onMounted(async () => {
  await loadChannels();
  const cfg = await whatsappApi.cloudConfig().catch(() => null);
  cloudMode.value = cfg?.mode ?? '';
  cloudCfg.value = cfg;
});
useRealtime('channel.status', () => void loadChannels());

// Sondeo cada 3 s mientras haya canales esperando QR o conectando.
let poll: ReturnType<typeof setInterval> | null = null;
const waiting = computed(() => channels.value?.some((c) => c.status === 'QR' || c.status === 'CONNECTING') ?? false);
watch(
  waiting,
  (w) => {
    if (w && !poll) poll = setInterval(loadChannels, 3000);
    if (!w && poll) {
      clearInterval(poll);
      poll = null;
    }
  },
  { immediate: true },
);
onBeforeUnmount(() => poll && clearInterval(poll));

/** Solo se muestran QR en data URL PNG generadas por nuestro gateway. */
const safeQr = (src: string | null) => (src && /^data:image\/(png|svg\+xml);base64,/.test(src) ? src : '');

// ── Baileys ──
const baileysOpen = ref(false);
const risk = ref('');
const baileys = ref({ name: 'WhatsApp principal', locationId: '', accept: false });
async function openBaileys() {
  baileys.value = { name: 'WhatsApp principal', locationId: '', accept: false };
  baileysOpen.value = true;
  if (!risk.value) risk.value = (await whatsappApi.riskNotice().catch(() => ({ text: '' }))).text;
}
async function createBaileys() {
  if (!baileys.value.accept) return toast.error('Debes aceptar el aviso de riesgos para continuar');
  try {
    const c = await whatsappApi.createBaileys({ name: baileys.value.name.trim(), locationId: baileys.value.locationId || undefined, acceptRisk: true });
    baileysOpen.value = false;
    await whatsappApi.connect(c.id);
    toast.info('Escanea el código QR', 'Abre WhatsApp › Dispositivos vinculados › Vincular un dispositivo.');
    await loadChannels();
  } catch (e) {
    notifyError(e, 'No se pudo crear el canal');
  }
}
async function connect(c: Channel) {
  try {
    await whatsappApi.connect(c.id);
    await loadChannels();
  } catch (e) {
    notifyError(e, 'No se pudo conectar');
  }
}
async function disconnect(c: Channel, logout: boolean) {
  const ok = await confirm({
    title: logout ? '¿Cerrar sesión de WhatsApp?' : '¿Desconectar el canal?',
    description: logout ? 'Tendrás que escanear el QR de nuevo para reconectar.' : 'Dejarás de recibir mensajes hasta reconectar.',
    confirmLabel: logout ? 'Cerrar sesión' : 'Desconectar',
    danger: true,
  });
  if (!ok) return;
  try {
    await whatsappApi.disconnect(c.id, logout);
    await loadChannels();
  } catch (e) {
    notifyError(e);
  }
}
// ── Editar conexión (sin eliminarla) ──
const editOpen = ref<Channel | null>(null);
const edit = ref({ name: '', locationId: '', token: '' });
const editSaving = ref(false);
function openEdit(c: Channel) {
  edit.value = { name: c.name, locationId: c.locationId ?? '', token: '' };
  editOpen.value = c;
}
async function saveEdit() {
  const c = editOpen.value;
  if (!c) return;
  const name = edit.value.name.trim();
  if (name.length < 2) return toast.error('Escribe un nombre para el canal');
  const token = edit.value.token.trim();
  if (token && token.length < 20) return toast.error('El token de Meta parece incompleto');
  editSaving.value = true;
  try {
    await whatsappApi.update(c.id, { name, locationId: edit.value.locationId || null });
    if (token && c.provider === 'CLOUD' && c.externalId && c.wabaId) {
      // Mismo número: se actualiza la conexión existente (no se crea otra ni cuenta como número nuevo).
      await whatsappApi.manual({ phoneNumberId: c.externalId, wabaId: c.wabaId, accessToken: token, name });
    }
    editOpen.value = null;
    toast.success('Conexión actualizada', token ? 'El token nuevo quedó guardado cifrado.' : undefined);
    await loadChannels();
  } catch (e) {
    notifyError(e, 'No se pudo actualizar la conexión');
  } finally {
    editSaving.value = false;
  }
}

async function removeChannel(c: Channel) {
  if (!(await confirm({ title: `¿Eliminar “${c.name}”?`, description: 'Las conversaciones se conservan. Si solo venció el token de Meta o quieres cambiar el nombre, mejor usa “Editar”: no tendrás que conectar el número de nuevo.', confirmLabel: 'Eliminar canal', danger: true }))) return;
  try {
    await whatsappApi.remove(c.id);
    await loadChannels();
  } catch (e) {
    notifyError(e);
  }
}

// ── Cloud API ──
const cloudOpen = ref(false);
const cloudTab = ref<'signup' | 'manual'>('signup');
const signup = ref({ code: '', phoneNumberId: '', wabaId: '', phoneNumber: '', name: 'WhatsApp oficial' });
const manual = ref({ phoneNumberId: '', wabaId: '', accessToken: '', phoneNumber: '', name: 'WhatsApp oficial' });
const showFields = ref(false);
const metaBusy = ref(false);
function openCloud() {
  showFields.value = cloudMode.value === 'simulated';
  const cfg = cloudCfg.value;
  if (oneClick.value && cfg?.appId && cfg.configId) void preloadMetaSdk({ appId: cfg.appId, configId: cfg.configId, graphVersion: cfg.graphVersion }).catch(() => undefined);
  signup.value = { code: '', phoneNumberId: '', wabaId: '', phoneNumber: '', name: 'WhatsApp oficial' };
  manual.value = { phoneNumberId: '', wabaId: '', accessToken: '', phoneNumber: '', name: 'WhatsApp oficial' };
  cloudOpen.value = true;
}
const opt = (s: string) => s.trim() || undefined;
async function connectWithMeta() {
  const cfg = cloudCfg.value;
  if (!cfg?.appId || !cfg.configId) return;
  metaBusy.value = true;
  let r: Awaited<ReturnType<typeof launchMetaSignup>>;
  try {
    // Sin await antes: la ventana debe abrirse en el mismo clic.
    r = await launchMetaSignup({ appId: cfg.appId, configId: cfg.configId, graphVersion: cfg.graphVersion });
  } catch (e) {
    metaBusy.value = false;
    return toast.error('No se pudo abrir la ventana de Meta', e instanceof Error ? e.message : undefined);
  }
  try {
    await whatsappApi.embedded({ ...r, name: opt(signup.value.name === 'WhatsApp oficial' ? '' : signup.value.name) });
    cloudOpen.value = false;
    toast.success('¡Tu WhatsApp quedó conectado!', 'Los mensajes de tus clientes llegarán al Chat Center.');
    await loadChannels();
  } catch (e) {
    notifyError(e, 'No se pudo conectar con Meta');
  } finally {
    metaBusy.value = false;
  }
}
async function submitSignup() {
  const s = signup.value;
  if (!s.code.trim() || !/^\d{5,25}$/.test(s.phoneNumberId) || !/^\d{5,25}$/.test(s.wabaId)) return toast.error('Completa el código y los IDs numéricos de Meta');
  try {
    await whatsappApi.embedded({ code: s.code.trim(), phoneNumberId: s.phoneNumberId, wabaId: s.wabaId, phoneNumber: opt(s.phoneNumber), name: opt(s.name) });
    cloudOpen.value = false;
    toast.success('WhatsApp Cloud API conectado');
    await loadChannels();
  } catch (e) {
    notifyError(e, 'No se pudo completar la conexión');
  }
}
async function submitManual() {
  const m = manual.value;
  if (!/^\d{5,25}$/.test(m.phoneNumberId) || !/^\d{5,25}$/.test(m.wabaId) || m.accessToken.trim().length < 20) return toast.error('Revisa los IDs y el token de acceso');
  try {
    await whatsappApi.manual({ phoneNumberId: m.phoneNumberId, wabaId: m.wabaId, accessToken: m.accessToken.trim(), phoneNumber: opt(m.phoneNumber), name: opt(m.name) });
    cloudOpen.value = false;
    toast.success('Canal configurado', 'El token se guardó cifrado.');
    await loadChannels();
  } catch (e) {
    notifyError(e, 'No se pudo configurar el canal');
  }
}

// ── Simulador (solo modo simulado) ──
const simOpen = ref<Channel | null>(null);
const sim = ref({ from: '3001234567', name: 'Cliente de prueba', text: 'Hola, ¿tienen domicilio?' });
async function simulate() {
  try {
    await whatsappApi.simulateInbound(simOpen.value!.id, { from: sim.value.from, name: sim.value.name || undefined, text: sim.value.text });
    toast.success('Mensaje simulado', 'Ábrelo en el Chat Center.');
    simOpen.value = null;
  } catch (e) {
    notifyError(e, 'No se pudo simular el mensaje');
  }
}

// ── Plantillas ──
const templates = ref<WaTemplate[] | null>(null);
const tplOpen = ref(false);
const tpl = ref({ name: '', category: 'UTILITY', language: 'es', body: '', channelId: '' });
async function loadTemplates() {
  if (!canCloud.value) return;
  try {
    templates.value = await whatsappApi.templates();
  } catch (e) {
    notifyError(e);
    templates.value = [];
  }
}
watch(tab, (t) => t === 'templates' && templates.value === null && loadTemplates());
async function createTemplate() {
  const t = tpl.value;
  if (!/^[a-z0-9_]{3,60}$/.test(t.name)) return toast.error('Nombre: minúsculas, números y guion bajo (3 a 60)');
  if (t.body.trim().length < 5) return toast.error('El mensaje es muy corto');
  try {
    await whatsappApi.createTemplate({ name: t.name, category: t.category, language: t.language, body: t.body.trim(), channelId: t.channelId || undefined });
    tplOpen.value = false;
    toast.success('Plantilla creada', 'Envíala a revisión de Meta para poder usarla.');
    await loadTemplates();
  } catch (e) {
    notifyError(e, 'No se pudo crear la plantilla');
  }
}
async function tplAction(t: WaTemplate, action: 'submit' | 'sync' | 'delete') {
  if (action === 'delete' && !(await confirm({ title: `¿Eliminar la plantilla ${t.name}?`, confirmLabel: 'Eliminar', danger: true }))) return;
  try {
    if (action === 'submit') await whatsappApi.submitTemplate(t.id);
    else if (action === 'sync') await whatsappApi.syncTemplate(t.id);
    else await whatsappApi.deleteTemplate(t.id);
    toast.success(action === 'submit' ? 'Enviada a revisión de Meta' : action === 'sync' ? 'Estado actualizado' : 'Plantilla eliminada');
    await loadTemplates();
  } catch (e) {
    notifyError(e);
  }
}

// ── Consumo ──
const usage = ref<UsageSummary | null>(null);
watch(tab, async (t) => {
  if (t !== 'usage' || usage.value) return;
  try {
    usage.value = await whatsappApi.usage();
  } catch (e) {
    notifyError(e);
  }
});

const cloudChannels = computed(() => (channels.value ?? []).filter((c) => c.provider === 'CLOUD'));
const waChannels = computed(() => (channels.value ?? []).filter((c) => c.type === 'WHATSAPP'));
const locationOptions = computed(() => [{ value: '', label: 'Todas las sedes' }, ...locations.options]);
</script>

<template>
  <div class="space-y-6">
    <PageHeader title="WhatsApp" description="Conecta tus números, gestiona plantillas y revisa el consumo del mes." />
    <Tabs
      v-model="tab"
      :tabs="[
        { value: 'channels', label: 'Canales', count: waChannels.length },
        { value: 'templates', label: 'Plantillas', locked: !canCloud },
        { value: 'usage', label: 'Consumo' },
      ]"
    />

    <template v-if="tab === 'channels'">
      <div class="grid gap-4 md:grid-cols-2">
        <Card>
          <div class="flex items-start gap-3">
            <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-success/10 text-success"><QrCode class="h-5 w-5" aria-hidden="true" /></span>
            <div class="flex-1">
              <p class="font-medium text-fg">Conexión por QR</p>
              <p class="text-sm text-fg-muted">Usa tu WhatsApp actual escaneando un código. Ideal para empezar. Plan Emprendedor.</p>
            </div>
          </div>
          <div class="mt-4">
            <PlanLock v-if="!canBaileys" feature="whatsappBaileys" compact />
            <Button v-else variant="outline" size="sm" @click="openBaileys"><Plus class="h-4 w-4" /> Conectar por QR</Button>
          </div>
        </Card>
        <Card>
          <div class="flex items-start gap-3">
            <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><BadgeCheck class="h-5 w-5" aria-hidden="true" /></span>
            <div class="flex-1">
              <p class="font-medium text-fg">WhatsApp Cloud API (oficial)</p>
              <p class="text-sm text-fg-muted">Conexión oficial de Meta: estable, multi-agente, plantillas y campañas. Planes Pro y Distribuidor.</p>
            </div>
          </div>
          <div class="mt-4">
            <PlanLock v-if="!canCloud" feature="whatsappCloud" compact />
            <Button v-else size="sm" @click="openCloud"><Plug class="h-4 w-4" /> Conectar con Meta</Button>
          </div>
        </Card>
      </div>

      <Card title="Tus canales" :padded="false">
        <div v-if="!channels" class="space-y-2 p-5"><Skeleton v-for="i in 2" :key="i" class="h-14" /></div>
        <EmptyState v-else-if="!channels.length" :icon="MessageCircle" title="Sin canales conectados" description="Conecta un número para recibir mensajes en el Chat Center." />
        <ul v-else class="mt-4 divide-y divide-border border-t border-border">
          <li v-for="c in channels" :key="c.id" class="px-5 py-4">
            <div class="flex flex-wrap items-center gap-3">
              <div class="min-w-0 flex-1">
                <p class="font-medium text-fg">{{ c.name }} <span class="text-sm font-normal text-fg-muted">· {{ PROVIDER_LABELS[c.provider] }}</span></p>
                <p class="text-xs text-fg-muted">{{ c.phoneNumber ?? 'Sin número' }}{{ c.locationId ? ` · ${locations.name(c.locationId)}` : '' }} · creado {{ formatDate(c.createdAt) }}</p>
                <p v-if="c.lastError" class="mt-1 flex items-center gap-1 text-xs text-danger"><AlertTriangle class="h-3 w-3" aria-hidden="true" />{{ c.lastError }}</p>
              </div>
              <Badge :variant="CHANNEL_STATUS[c.status].variant" dot>{{ CHANNEL_STATUS[c.status].label }}</Badge>
              <template v-if="c.type === 'WHATSAPP' && auth.hasRole('OWNER', 'ADMIN')">
                <Button v-if="c.status === 'DISCONNECTED' && c.provider === 'BAILEYS'" size="sm" variant="outline" @click="connect(c)"><RefreshCw class="h-4 w-4" /> Conectar</Button>
                <Button v-if="c.status === 'CONNECTED' && c.provider === 'BAILEYS'" size="sm" variant="ghost" @click="disconnect(c, false)"><Unplug class="h-4 w-4" /> Desconectar</Button>
                <Button v-if="c.provider === 'BAILEYS' && c.status !== 'DISCONNECTED'" size="sm" variant="ghost" @click="disconnect(c, true)"><LogOut class="h-4 w-4" /> Cerrar sesión</Button>
                <Button size="sm" variant="ghost" @click="openEdit(c)"><Pencil class="h-4 w-4" /> <span class="hidden sm:inline">Editar</span></Button>
                <Button size="sm" variant="ghost" @click="simOpen = c"><FlaskConical class="h-4 w-4" /> <span class="hidden sm:inline">Simular mensaje</span></Button>
                <Button v-if="isOwner" size="icon-sm" variant="ghost" :aria-label="`Eliminar ${c.name}`" @click="removeChannel(c)"><Trash2 class="h-4 w-4" /></Button>
              </template>
            </div>
            <div v-if="c.status === 'QR' || (c.status === 'CONNECTING' && c.provider === 'BAILEYS')" class="mt-4 flex flex-col items-center gap-3 rounded-xl border border-dashed border-border p-5 sm:flex-row sm:items-start">
              <img v-if="safeQr(c.qr)" :src="safeQr(c.qr)" alt="Código QR para vincular WhatsApp" class="h-48 w-48 rounded-xl border border-border bg-white p-2" />
              <div v-else class="flex h-48 w-48 items-center justify-center rounded-xl bg-muted text-sm text-fg-muted" role="status">Generando QR…</div>
              <ol class="list-decimal space-y-1 pl-5 text-sm text-fg-muted">
                <li>Abre WhatsApp en tu celular.</li>
                <li>Ve a <span class="font-medium text-fg">Dispositivos vinculados</span> › <span class="font-medium text-fg">Vincular un dispositivo</span>.</li>
                <li>Escanea este código. Se actualiza solo.</li>
              </ol>
            </div>
          </li>
        </ul>
      </Card>
    </template>

    <template v-else-if="tab === 'templates'">
      <PlanLock v-if="!canCloud" feature="whatsappCloud" title="Plantillas de WhatsApp" description="Las plantillas aprobadas por Meta requieren WhatsApp Cloud API (planes Pro y Distribuidor)." />
      <Card v-else title="Plantillas" description="Mensajes pre-aprobados por Meta para escribir fuera de la ventana de 24 horas y para campañas." :padded="false">
        <template v-if="auth.hasRole('OWNER', 'ADMIN')" #actions>
          <Button size="sm" @click="(tpl = { name: '', category: 'UTILITY', language: 'es', body: '', channelId: cloudChannels[0]?.id ?? '' }), (tplOpen = true)"><Plus class="h-4 w-4" /> Nueva plantilla</Button>
        </template>
        <div v-if="!templates" class="space-y-2 p-5"><Skeleton v-for="i in 2" :key="i" class="h-14" /></div>
        <EmptyState v-else-if="!templates.length" :icon="Send" title="Sin plantillas" description="Crea plantillas para confirmaciones de pedido, recordatorios de pago y campañas." />
        <ul v-else class="mt-4 divide-y divide-border border-t border-border">
          <li v-for="t in templates" :key="t.id" class="px-5 py-3">
            <div class="flex flex-wrap items-center gap-2">
              <p class="flex-1 font-mono text-sm font-medium text-fg">{{ t.name }} <Badge class="ml-1">{{ t.category === 'MARKETING' ? 'Marketing' : 'Utilidad' }}</Badge></p>
              <Badge :variant="TEMPLATE_STATUS[t.status].variant">{{ TEMPLATE_STATUS[t.status].label }}</Badge>
              <template v-if="auth.hasRole('OWNER', 'ADMIN')">
                <Button v-if="t.status === 'DRAFT' || t.status === 'REJECTED'" size="sm" variant="outline" @click="tplAction(t, 'submit')"><Send class="h-4 w-4" /> Enviar a revisión</Button>
                <Button v-if="t.status === 'PENDING'" size="sm" variant="ghost" @click="tplAction(t, 'sync')"><RefreshCw class="h-4 w-4" /> Actualizar estado</Button>
                <Button size="icon-sm" variant="ghost" :aria-label="`Eliminar ${t.name}`" @click="tplAction(t, 'delete')"><Trash2 class="h-4 w-4" /></Button>
              </template>
            </div>
            <p class="mt-1 whitespace-pre-wrap text-sm text-fg-muted">{{ t.body }}</p>
            <p v-if="t.rejectionReason" class="mt-1 text-xs text-danger">Motivo de rechazo: {{ t.rejectionReason }}</p>
          </li>
        </ul>
      </Card>
    </template>

    <template v-else>
      <Card v-if="!usage"><Skeleton :lines="4" /></Card>
      <template v-else>
        <p class="text-sm text-fg-muted">Mes {{ usage.month }} · Los mensajes de WhatsApp Cloud los cobra Meta directamente al comercio. Estimación con tarifas de referencia.</p>
        <EmptyState v-if="!usage.channels.length" :icon="MessageCircle" title="Sin consumo" description="Conecta un número de WhatsApp para ver su consumo." />
        <Card v-for="c in usage.channels" :key="c.id" :title="c.name" :description="`${PROVIDER_LABELS[c.provider as Channel['provider']] ?? c.provider}${c.phoneNumber ? ` · ${c.phoneNumber}` : ''}`">
          <div class="space-y-4">
            <div>
              <div class="mb-1 flex justify-between text-sm">
                <span class="text-fg-muted">Conversaciones de servicio</span>
                <span class="font-medium tabular-nums">{{ c.serviceMessages.toLocaleString('es-CO') }} / {{ c.freeServicePerMonth.toLocaleString('es-CO') }} gratis</span>
              </div>
              <div class="h-2.5 overflow-hidden rounded-full bg-muted" role="progressbar" :aria-valuenow="c.freePercentUsed" aria-valuemin="0" aria-valuemax="100" :aria-label="`Uso del cupo gratis: ${c.freePercentUsed}%`">
                <div :class="cn('h-full rounded-full', c.freePercentUsed >= 100 ? 'bg-danger' : c.freePercentUsed >= 80 ? 'bg-warning' : 'bg-success')" :style="{ width: `${Math.min(100, c.freePercentUsed)}%` }" />
              </div>
              <Alert v-if="c.freePercentUsed >= 80" variant="warning" class="mt-3">Usaste el {{ c.freePercentUsed }}% del cupo gratis del mes. Las conversaciones adicionales tienen costo en Meta.</Alert>
            </div>
            <dl class="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div class="rounded-lg bg-muted/40 p-3"><dt class="text-xs text-fg-muted">Plantillas de utilidad</dt><dd class="mt-0.5 font-semibold tabular-nums">{{ c.templatesUtility }}</dd></div>
              <div class="rounded-lg bg-muted/40 p-3"><dt class="text-xs text-fg-muted">Plantillas de marketing</dt><dd class="mt-0.5 font-semibold tabular-nums">{{ c.templatesMarketing }}</dd></div>
              <div class="rounded-lg bg-muted/40 p-3"><dt class="text-xs text-fg-muted">Desde anuncios</dt><dd class="mt-0.5 font-semibold tabular-nums">{{ c.referralConversations }}</dd></div>
              <div class="rounded-lg bg-muted/40 p-3"><dt class="text-xs text-fg-muted">Costo estimado</dt><dd class="mt-0.5 font-semibold tabular-nums">{{ formatCOP(c.estimatedCostCOP) }}</dd></div>
            </dl>
          </div>
        </Card>
      </template>
    </template>

    <Dialog v-model:open="baileysOpen" title="Conectar WhatsApp por QR" size="lg">
      <div class="space-y-4">
        <Alert variant="warning" title="Lee esto antes de continuar"><p class="whitespace-pre-wrap">{{ risk || 'Cargando aviso…' }}</p></Alert>
        <div class="grid gap-3 sm:grid-cols-2">
          <FormField label="Nombre del canal" for="b-name"><Input id="b-name" v-model="baileys.name" maxlength="60" /></FormField>
          <FormField label="Sede" for="b-loc"><Select id="b-loc" v-model="baileys.locationId" :options="locationOptions" /></FormField>
        </div>
        <Checkbox id="b-accept" v-model="baileys.accept">Entiendo los riesgos de la conexión por QR (no oficial) y los acepto.</Checkbox>
        <p v-if="!auth.emailVerified" class="text-xs text-warning">Debes verificar tu correo para conectar canales.</p>
      </div>
      <template #footer>
        <Button variant="outline" @click="baileysOpen = false">Cancelar</Button>
        <Button :disabled="!baileys.accept" @click="createBaileys"><QrCode class="h-4 w-4" /> Generar QR</Button>
      </template>
    </Dialog>

    <Dialog v-model:open="cloudOpen" title="Conectar WhatsApp Cloud API" size="lg">
      <Tabs v-model="cloudTab" :tabs="[{ value: 'signup', label: 'Registro integrado (Embedded Signup)' }, { value: 'manual', label: 'Configuración manual', disabled: !isOwner }]" class="mb-4" />
      <div v-if="cloudTab === 'signup'" class="space-y-4">
        <Alert v-if="cloudMode === 'simulated'" variant="info" title="Modo simulado">Escribe cualquier código e IDs numéricos (el código “invalid” simula un error). En producción este paso abre la ventana oficial de Meta.</Alert>
        <template v-else-if="oneClick">
          <ol class="space-y-2 text-sm text-fg-muted">
            <li class="flex gap-2"><span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">1</span><span>Toca <span class="font-medium text-fg">Abrir ventana de Meta</span> e inicia sesión con tu Facebook.</span></li>
            <li class="flex gap-2"><span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">2</span><span>Elige tu negocio y el número de WhatsApp que usarás para vender (o crea uno nuevo; te llegará un código por SMS).</span></li>
            <li class="flex gap-2"><span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">3</span><span>Termina los pasos y listo: VendeYa conecta tu número solo.</span></li>
          </ol>
          <Alert variant="info">El número que conectes aquí no puede estar abierto al mismo tiempo en la app de WhatsApp del celular. Meta le cobra a tu cuenta los mensajes que pasen el límite gratis.</Alert>
          <div class="flex flex-col items-center gap-2 py-2">
            <Button size="lg" :loading="metaBusy" :disabled="metaBusy" @click="connectWithMeta"><Plug class="h-4 w-4" /> Abrir ventana de Meta</Button>
            <button type="button" class="text-xs text-fg-muted underline" @click="showFields = !showFields">{{ showFields ? 'Ocultar datos manuales' : 'Soporte me dio los datos: ingresarlos a mano' }}</button>
          </div>
        </template>
        <template v-else>
          <Alert variant="warning" title="La conexión oficial aún no está activa">Estamos terminando la aprobación con Meta. Mientras tanto conecta tu WhatsApp con la opción <span class="font-medium">Conexión por QR</span>, o escríbenos y te ayudamos a conectarlo.</Alert>
          <button type="button" class="text-xs text-fg-muted underline" @click="showFields = !showFields">{{ showFields ? 'Ocultar datos manuales' : 'Soporte me dio los datos: ingresarlos a mano' }}</button>
        </template>
        <div v-if="showFields" class="grid gap-3 sm:grid-cols-2">
          <FormField label="Código de autorización" for="s-code" class="sm:col-span-2"><Input id="s-code" v-model="signup.code" autocomplete="off" spellcheck="false" /></FormField>
          <FormField label="Phone number ID" for="s-pn"><Input id="s-pn" v-model="signup.phoneNumberId" inputmode="numeric" /></FormField>
          <FormField label="WABA ID" for="s-waba"><Input id="s-waba" v-model="signup.wabaId" inputmode="numeric" /></FormField>
          <FormField label="Número" for="s-num" optional><Input id="s-num" v-model="signup.phoneNumber" type="tel" /></FormField>
          <FormField label="Nombre del canal" for="s-name"><Input id="s-name" v-model="signup.name" maxlength="60" /></FormField>
        </div>
      </div>
      <div v-else class="space-y-4">
        <Alert variant="info">Para expertos: usa un token de usuario del sistema de Meta. Se guarda cifrado (AES-256-GCM) y nunca se vuelve a mostrar.</Alert>
        <div class="grid gap-3 sm:grid-cols-2">
          <FormField label="Phone number ID" for="m-pn"><Input id="m-pn" v-model="manual.phoneNumberId" inputmode="numeric" /></FormField>
          <FormField label="WABA ID" for="m-waba"><Input id="m-waba" v-model="manual.wabaId" inputmode="numeric" /></FormField>
          <FormField label="Token de acceso" for="m-token" class="sm:col-span-2"><Input id="m-token" v-model="manual.accessToken" type="password" autocomplete="new-password" spellcheck="false" /></FormField>
          <FormField label="Número" for="m-num" optional><Input id="m-num" v-model="manual.phoneNumber" type="tel" /></FormField>
          <FormField label="Nombre del canal" for="m-name"><Input id="m-name" v-model="manual.name" maxlength="60" /></FormField>
        </div>
      </div>
      <template #footer>
        <Button variant="outline" @click="cloudOpen = false">Cancelar</Button>
        <Button v-if="cloudTab === 'signup' && showFields" @click="submitSignup"><Plug class="h-4 w-4" /> Conectar</Button>
        <Button v-else-if="cloudTab === 'manual'" @click="submitManual"><Plug class="h-4 w-4" /> Guardar configuración</Button>
      </template>
    </Dialog>

    <Dialog :open="!!editOpen" title="Editar conexión" description="Cambia el nombre, la sede o el token de Meta sin eliminar el canal: tus chats siguen aquí." size="md" @update:open="!$event && (editOpen = null)">
      <div class="space-y-3">
        <FormField label="Nombre del canal" for="ed-name"><Input id="ed-name" v-model="edit.name" maxlength="60" /></FormField>
        <FormField label="Sede" for="ed-loc" hint="Los chats de este número se asignan a esa sede."><Select id="ed-loc" v-model="edit.locationId" :options="locationOptions" /></FormField>
        <template v-if="editOpen?.provider === 'CLOUD'">
          <FormField v-if="isOwner" label="Nuevo token de Meta" for="ed-token" optional hint="Úsalo si Meta te dio un token nuevo (por ejemplo, venció el de prueba). Se guarda cifrado y no se vuelve a mostrar.">
            <Input id="ed-token" v-model="edit.token" type="password" autocomplete="new-password" spellcheck="false" placeholder="Déjalo vacío para conservar el actual" />
          </FormField>
          <p v-else class="text-xs text-fg-muted">Solo el propietario puede cambiar el token de Meta.</p>
          <div v-if="oneClick" class="rounded-xl border border-dashed border-border p-3 text-sm text-fg-muted">
            ¿Prefieres no copiar tokens? <button type="button" class="font-medium text-primary hover:underline" @click="(editOpen = null), openCloud()">Reconecta con la ventana de Meta</button>: si eliges el mismo número, se actualiza esta conexión.
          </div>
        </template>
      </div>
      <template #footer>
        <Button variant="outline" @click="editOpen = null">Cancelar</Button>
        <Button :loading="editSaving" @click="saveEdit">Guardar cambios</Button>
      </template>
    </Dialog>

    <Dialog :open="!!simOpen" title="Simular mensaje entrante" description="Solo en modo de desarrollo: inyecta un mensaje como si llegara de un cliente." size="sm" @update:open="!$event && (simOpen = null)">
      <div class="space-y-3">
        <FormField label="Celular del cliente" for="sim-from"><Input id="sim-from" v-model="sim.from" type="tel" /></FormField>
        <FormField label="Nombre" for="sim-name" optional><Input id="sim-name" v-model="sim.name" maxlength="80" /></FormField>
        <FormField label="Mensaje" for="sim-text"><Textarea id="sim-text" v-model="sim.text" :rows="3" maxlength="2000" /></FormField>
      </div>
      <template #footer>
        <Button variant="outline" @click="simOpen = null">Cancelar</Button>
        <Button @click="simulate"><Send class="h-4 w-4" /> Enviar al Chat Center</Button>
      </template>
    </Dialog>

    <Dialog v-model:open="tplOpen" title="Nueva plantilla" size="lg">
      <div class="grid gap-3 sm:grid-cols-2">
        <FormField label="Nombre" for="tp-name" hint="Minúsculas, números y guion bajo."><Input id="tp-name" v-model="tpl.name" maxlength="60" placeholder="confirmacion_pedido" /></FormField>
        <FormField label="Categoría" for="tp-cat"><Select id="tp-cat" v-model="tpl.category" :options="[{ value: 'UTILITY', label: 'Utilidad (pedidos, pagos)' }, { value: 'MARKETING', label: 'Marketing (promociones)' }]" /></FormField>
        <FormField label="Idioma" for="tp-lang"><Select id="tp-lang" v-model="tpl.language" :options="[{ value: 'es', label: 'Español' }, { value: 'es_CO', label: 'Español (Colombia)' }, { value: 'en_US', label: 'Inglés (EE. UU.)' }]" /></FormField>
        <FormField v-if="cloudChannels.length > 1" label="Número" for="tp-ch"><Select id="tp-ch" v-model="tpl.channelId" :options="cloudChannels.map((c) => ({ value: c.id, label: c.name }))" /></FormField>
        <FormField label="Mensaje" for="tp-body" class="sm:col-span-2" :hint="`Usa {{1}}, {{2}}… para variables, en orden. Variables: ${templateVarCount(tpl.body)}.`">
          <Textarea id="tp-body" v-model="tpl.body" :rows="5" maxlength="1024" placeholder="Hola {{1}}, tu pedido #{{2}} está confirmado. ¡Gracias por comprar en nuestra tienda!" />
        </FormField>
      </div>
      <template #footer>
        <Button variant="outline" @click="tplOpen = false">Cancelar</Button>
        <Button @click="createTemplate">Crear plantilla</Button>
      </template>
    </Dialog>
  </div>
</template>
