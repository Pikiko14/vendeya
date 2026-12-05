<script setup lang="ts">
import { formatCOP, formatDate, formatDateTime } from '@vendeya/shared';
import { Camera, Coins, Copy, FileText, KeyRound, Lock, Megaphone, MessageSquareText, Sparkles, Wand2 } from 'lucide-vue-next';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Pagination from '@/components/ui/Pagination.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Table from '@/components/ui/Table.vue';
import Tabs from '@/components/ui/Tabs.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { confirm } from '@/composables/useConfirm';
import { usePaged } from '@/composables/usePaged';
import { toApiError } from '@/lib/errors';
import { notifyError } from '@/lib/notify';
import { productsApi, type ProductListItem } from '@/modules/products/api';
import { useAuthStore } from '@/stores/auth';
import { useDraftsStore } from '@/stores/drafts';
import { toast } from '@/stores/toast';
import { useUiStore } from '@/stores/ui';
import { AI_FEATURE_LABELS, aiApi, type AiJob, type AiStatus, type ProductSuggestion } from './api';

const auth = useAuthStore();
const ui = useUiStore();
const router = useRouter();
const drafts = useDraftsStore();
const status = ref<AiStatus | null>(null);
const tab = ref<'photo' | 'pricelist' | 'order' | 'marketing' | 'usage'>('photo');

async function loadStatus() {
  try {
    status.value = await aiApi.status();
  } catch (e) {
    notifyError(e, 'No pudimos cargar el estado de la IA');
  }
}
onMounted(loadStatus);
const allowed = computed(() => !!status.value?.allowed);

// ── Producto desde foto ──
const photo = ref<File | null>(null);
const photoUrl = ref<string | null>(null);
const barcode = ref('');
const suggestion = ref<ProductSuggestion | null>(null);
const busy = ref(false);
function onPhoto(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0];
  (e.target as HTMLInputElement).value = '';
  if (!f) return;
  if (f.size > 5 * 1024 * 1024) return toast.error('La foto supera 5 MB');
  photo.value = f;
  if (photoUrl.value) URL.revokeObjectURL(photoUrl.value);
  photoUrl.value = URL.createObjectURL(f);
  suggestion.value = null;
}
onBeforeUnmount(() => photoUrl.value && URL.revokeObjectURL(photoUrl.value));
async function analyze() {
  if (!photo.value) return;
  if (barcode.value && !/^\d{8,14}$/.test(barcode.value)) return toast.error('El código de barras debe tener de 8 a 14 dígitos');
  busy.value = true;
  try {
    suggestion.value = (await aiApi.productFromPhoto(photo.value, barcode.value || undefined)).suggestion;
    void loadStatus();
  } catch (e) {
    notifyError(e, 'No se pudo analizar la foto');
  } finally {
    busy.value = false;
  }
}
function useSuggestion() {
  if (!suggestion.value) return;
  drafts.product = { ...suggestion.value, barcode: barcode.value || undefined, source: 'ai' };
  void router.push({ name: 'product-new' });
}

// ── Lista de precios ──
const job = ref<AiJob | null>(null);
let poll: ReturnType<typeof setInterval> | null = null;
onBeforeUnmount(() => poll && clearInterval(poll));
async function onPriceList(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0];
  (e.target as HTMLInputElement).value = '';
  if (!f) return;
  if (f.size > 8 * 1024 * 1024) return toast.error('El archivo supera 8 MB');
  try {
    const r = await aiApi.priceList(f);
    job.value = { status: 'QUEUED' };
    if (poll) clearInterval(poll);
    let tries = 0;
    poll = setInterval(async () => {
      tries++;
      try {
        job.value = await aiApi.job(r.jobId);
      } catch {
        /* aún no disponible */
      }
      if (job.value?.status === 'DONE' || job.value?.status === 'FAILED' || tries > 90) {
        clearInterval(poll!);
        poll = null;
        void loadStatus();
      }
    }, 2000);
  } catch (err) {
    notifyError(err, 'No se pudo enviar el archivo');
  }
}
async function copyTable() {
  const rows = (job.value?.items ?? []).map((i) => `${i.name}\t${i.price}\t${i.unit ?? ''}`).join('\n');
  try {
    await navigator.clipboard.writeText(`Nombre\tPrecio\tUnidad\n${rows}`);
    toast.success('Tabla copiada', 'Pégala en la plantilla de importación de productos.');
  } catch {
    toast.error('No se pudo copiar');
  }
}

// ── Pedido desde texto ──
const orderText = ref('');
const orderDraft = ref<{ productId: string; quantity: number; note: string | null; name?: string }[] | null>(null);
async function extractOrder() {
  if (orderText.value.trim().length < 3) return toast.error('Pega el mensaje del cliente');
  busy.value = true;
  try {
    const r = await aiApi.orderFromText(orderText.value.trim());
    const names = new Map<string, string>();
    await Promise.all(r.items.map(async (i) => names.set(i.productId, (await productsApi.get(i.productId).catch(() => null))?.name ?? 'Producto')));
    orderDraft.value = r.items.map((i) => ({ ...i, name: names.get(i.productId) }));
    void loadStatus();
  } catch (e) {
    notifyError(e, 'No se pudo interpretar el pedido');
  } finally {
    busy.value = false;
  }
}
function createOrderFromDraft() {
  if (!orderDraft.value?.length) return;
  drafts.order = { items: orderDraft.value.map(({ productId, quantity, note }) => ({ productId, quantity, note })), source: 'ai' };
  void router.push({ name: 'order-new', query: { channel: 'WHATSAPP' } });
}

// ── Marketing ──
const mk = ref({ goal: '', channel: 'whatsapp', tone: 'cercano', productId: '' });
const mkTexts = ref<string[]>([]);
const productOptions = ref<{ value: string; label: string }[]>([{ value: '', label: 'Sin producto específico' }]);
onMounted(async () => {
  const r = await productsApi.list({ pageSize: 50, sort: 'name' }).catch(() => null);
  if (r) productOptions.value = [{ value: '', label: 'Sin producto específico' }, ...r.items.map((p: ProductListItem) => ({ value: p.id, label: p.name }))];
});
async function generate() {
  if (mk.value.goal.trim().length < 3) return toast.error('Cuéntale a la IA qué quieres lograr');
  busy.value = true;
  try {
    mkTexts.value = (await aiApi.marketing({ goal: mk.value.goal.trim(), channel: mk.value.channel, tone: mk.value.tone, productId: mk.value.productId || undefined })).texts;
    void loadStatus();
  } catch (e) {
    notifyError(e, 'No se pudieron generar los textos');
  } finally {
    busy.value = false;
  }
}
async function copy(t: string) {
  try {
    await navigator.clipboard.writeText(t);
    toast.success('Texto copiado');
  } catch {
    toast.error('No se pudo copiar');
  }
}

// ── Uso y créditos ──
const usage = usePaged(aiApi.usage, {}, { immediate: false });
const usageLoaded = ref(false);
function openUsage() {
  if (!usageLoaded.value) {
    usageLoaded.value = true;
    void usage.load();
  }
}
async function buy(p: AiStatus['packs'][number]) {
  if (!(await confirm({ title: `¿Comprar ${p.credits.toLocaleString('es-CO')} créditos?`, description: `Se cobrarán ${formatCOP(p.priceCOP)} a tu medio de pago registrado.`, confirmLabel: `Pagar ${formatCOP(p.priceCOP)}` }))) return;
  try {
    const r = await aiApi.purchase(p.code);
    toast.success('Créditos agregados', `Nuevo saldo: ${r.balance.toLocaleString('es-CO')} créditos.`);
    await loadStatus();
  } catch (e) {
    notifyError(e, 'No se pudo completar la compra');
  }
}

// ── Llave propia de Claude ──
const ownKey = computed(() => status.value?.ownKey ?? null);
const usingOwnKey = computed(() => !!ownKey.value?.configured);
const keyInput = ref('');
const keyFormOpen = ref(false);
const keyBusy = ref(false);
const keyError = ref<string | null>(null);
const fmtTokens = (n: number) => n.toLocaleString('es-CO');
const fmtUsd = (n: number) => `US$ ${n.toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: n > 0 && n < 0.01 ? 4 : 2 })}`;
function closeKeyForm() {
  keyFormOpen.value = false;
  keyInput.value = '';
  keyError.value = null;
}
async function saveKey() {
  const k = keyInput.value.trim();
  keyError.value = null;
  if (!k.startsWith('sk-ant-')) {
    keyError.value = 'La llave de Claude empieza por "sk-ant-". Cópiala completa desde console.anthropic.com → API Keys.';
    return;
  }
  keyBusy.value = true;
  try {
    const r = await aiApi.saveOwnKey(k);
    if (status.value) status.value.ownKey = r;
    closeKeyForm();
    toast.success('¡Llave guardada!', 'Desde ahora la IA usa tu cuenta de Claude y no gasta tus créditos.');
  } catch (e) {
    keyError.value = toApiError(e).messages[0] ?? 'No pudimos probar la llave. Intenta de nuevo.';
  } finally {
    keyBusy.value = false;
  }
}
async function removeKey() {
  if (
    !(await confirm({
      title: '¿Quitar tu llave de Claude?',
      description: 'La IA volverá a usar los créditos de VendeYa. Tu llave sigue activa en Anthropic: si ya no la vas a usar, bórrala también en console.anthropic.com.',
      confirmLabel: 'Quitar llave',
      danger: true,
    }))
  )
    return;
  keyBusy.value = true;
  try {
    const r = await aiApi.removeOwnKey();
    if (status.value) status.value.ownKey = r;
    toast.success('Llave quitada', 'La IA vuelve a usar tus créditos de VendeYa.');
  } catch (e) {
    notifyError(e, 'No se pudo quitar la llave');
  } finally {
    keyBusy.value = false;
  }
}

const TOOLS = [
  { icon: Camera, title: 'Productos desde una foto', text: 'Toma una foto y la IA propone nombre, marca, descripción y variantes.' },
  { icon: FileText, title: 'Importar listas de precios', text: 'Sube el PDF o la foto de la lista de tu proveedor y obtén la tabla.' },
  { icon: MessageSquareText, title: 'Pedidos desde texto o audio', text: 'Pega el mensaje del cliente y arma el pedido en segundos.' },
  { icon: Wand2, title: 'Lectura de comprobantes', text: 'Valida Nequi, Daviplata o Bancolombia contra el pedido.' },
  { icon: Megaphone, title: 'Textos de marketing', text: 'Mensajes para WhatsApp, Instagram y campañas.' },
  { icon: Sparkles, title: 'Bot con IA', text: 'Entiende pedidos en lenguaje natural cuando el asistente básico no puede.' },
];
</script>

<template>
  <div class="page-container max-w-6xl">
    <PageHeader title="Inteligencia artificial" description="Herramientas de IA con control de costos: cada uso descuenta créditos y queda registrado.">
      <template v-if="allowed && status" #actions>
        <span class="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-sm font-medium text-amber-900 dark:bg-amber-500/15 dark:text-amber-200">
          <Coins class="h-4 w-4" aria-hidden="true" /> {{ status.balance.toLocaleString('es-CO') }} créditos
        </span>
        <span v-if="usingOwnKey" class="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-sm font-medium text-emerald-900 dark:bg-emerald-500/15 dark:text-emerald-200">
          <KeyRound class="h-4 w-4" aria-hidden="true" /> Usando tu llave de Claude
        </span>
      </template>
    </PageHeader>

    <Skeleton v-if="!status" class="h-64" />

    <div v-else-if="!allowed" class="relative overflow-hidden rounded-2xl bg-slate-950 p-8 text-white">
      <div class="pointer-events-none absolute -right-20 -top-20 h-72 w-72 rounded-full bg-indigo-500/40 blur-3xl" />
      <div class="pointer-events-none absolute -bottom-24 left-10 h-64 w-64 rounded-full bg-amber-400/20 blur-3xl" />
      <div class="relative max-w-2xl">
        <Badge class="bg-white/10 text-white"><Lock class="h-3 w-3" aria-hidden="true" /> Exclusivo del plan Distribuidor</Badge>
        <h2 class="mt-4 text-2xl font-semibold tracking-tight">Vende más con IA, sin perder el control</h2>
        <p class="mt-2 text-slate-300">Incluye 1.000 créditos al mes. Tus datos no se usan para entrenar modelos.</p>
      </div>
      <ul class="relative mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <li v-for="t in TOOLS" :key="t.title" class="rounded-xl bg-white/5 p-4">
          <component :is="t.icon" class="h-5 w-5 text-amber-300" aria-hidden="true" />
          <p class="mt-2 font-medium">{{ t.title }}</p>
          <p class="mt-1 text-sm text-slate-400">{{ t.text }}</p>
        </li>
      </ul>
      <Button class="relative mt-8 bg-amber-400 text-slate-950 hover:bg-amber-300" @click="ui.showUpgrade({ feature: 'ai' })"><Sparkles class="h-4 w-4" /> Sube a Distribuidor</Button>
    </div>

    <template v-else>
      <Tabs
        v-model="tab"
        :tabs="[
          { value: 'photo', label: 'Producto desde foto', icon: Camera },
          { value: 'pricelist', label: 'Lista de precios', icon: FileText },
          { value: 'order', label: 'Pedido desde texto', icon: MessageSquareText },
          { value: 'marketing', label: 'Marketing', icon: Megaphone },
          { value: 'usage', label: 'Uso y créditos', icon: Coins },
        ]"
        class="mb-5"
        @update:model-value="$event === 'usage' && openUsage()"
      />

      <div v-if="tab === 'photo'" class="grid gap-6 lg:grid-cols-2">
        <Card title="Foto del producto" description="Una foto clara del empaque o la prenda. Opcional: el código de barras para buscar en la biblioteca y ahorrar créditos.">
          <label class="flex aspect-[4/3] cursor-pointer flex-col items-center justify-center gap-2 overflow-hidden rounded-xl border-2 border-dashed border-border text-sm text-fg-muted hover:border-primary">
            <img v-if="photoUrl" :src="photoUrl" alt="Foto seleccionada" class="h-full w-full object-contain" />
            <template v-else><Camera class="h-8 w-8" aria-hidden="true" /> Toca para tomar o elegir una foto</template>
            <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" class="sr-only" @change="onPhoto" />
          </label>
          <FormField label="Código de barras" for="ai-bc" optional class="mt-4"><Input id="ai-bc" v-model="barcode" inputmode="numeric" maxlength="14" /></FormField>
          <template #footer><Button :loading="busy" :disabled="!photo" @click="analyze"><Sparkles class="h-4 w-4" /> Analizar con IA</Button></template>
        </Card>
        <Card title="Sugerencia">
          <p v-if="!suggestion" class="text-sm text-fg-muted">Aquí verás la propuesta de la IA.</p>
          <div v-else class="space-y-3 text-sm">
            <Alert variant="warning" :icon="Sparkles">Sugerencia de IA: revisa antes de guardar.</Alert>
            <dl class="grid grid-cols-[7rem_1fr] gap-2">
              <dt class="text-fg-muted">Nombre</dt><dd class="font-medium">{{ suggestion.name }}</dd>
              <dt class="text-fg-muted">Marca</dt><dd>{{ suggestion.brand ?? '—' }}</dd>
              <dt class="text-fg-muted">Categoría</dt><dd>{{ suggestion.category ?? '—' }}</dd>
              <dt class="text-fg-muted">Descripción</dt><dd>{{ suggestion.description ?? '—' }}</dd>
              <dt class="text-fg-muted">Variantes</dt>
              <dd>
                <span v-if="!suggestion.attributes.length">—</span>
                <span v-for="a in suggestion.attributes" :key="a.name" class="block">{{ a.name }}: {{ a.values.join(', ') }}</span>
              </dd>
            </dl>
          </div>
          <template v-if="suggestion" #footer><Button @click="useSuggestion">Crear producto con esta sugerencia</Button></template>
        </Card>
      </div>

      <Card v-else-if="tab === 'pricelist'" title="Importar lista de precios del proveedor" description="PDF o foto de hasta 8 MB. Se procesa en segundo plano y el archivo se borra al terminar.">
        <label class="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm font-medium hover:bg-muted">
          <FileText class="h-4 w-4" aria-hidden="true" /> Subir PDF o foto
          <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" class="sr-only" @change="onPriceList" />
        </label>
        <div v-if="job" class="mt-5">
          <p v-if="job.status === 'QUEUED' || job.status === 'RUNNING'" class="text-sm text-fg-muted" role="status">Procesando… esto puede tardar un minuto.</p>
          <Alert v-else-if="job.status === 'FAILED'" variant="danger">No pudimos leer el documento. {{ job.error }}</Alert>
          <template v-else>
            <div class="mb-3 flex items-center justify-between">
              <p class="text-sm font-medium">{{ job.items?.length ?? 0 }} productos encontrados</p>
              <Button variant="outline" size="sm" @click="copyTable"><Copy class="h-4 w-4" /> Copiar tabla</Button>
            </div>
            <Table caption="Lista de precios extraída">
              <thead><tr><th>Producto</th><th>Unidad</th><th class="text-right">Precio</th></tr></thead>
              <tbody>
                <tr v-for="(it, i) in job.items" :key="i"><td>{{ it.name }}</td><td class="text-fg-muted">{{ it.unit ?? '—' }}</td><td class="text-right tabular-nums">{{ formatCOP(it.price) }}</td></tr>
              </tbody>
            </Table>
            <p class="mt-3 text-xs text-fg-muted">Revisa los precios y pégalos en la <RouterLink :to="{ name: 'products-import' }" class="text-primary hover:underline">plantilla de importación</RouterLink>.</p>
          </template>
        </div>
      </Card>

      <div v-else-if="tab === 'order'" class="grid gap-6 lg:grid-cols-2">
        <Card title="Mensaje del cliente" description="Pega el texto (o la transcripción del audio) tal como llegó.">
          <Textarea v-model="orderText" :rows="8" maxlength="2000" placeholder="Hola, me manda 2 paquetes de arroz diana de 500 y una panela, para el barrio Kennedy" />
          <template #footer><Button :loading="busy" @click="extractOrder"><Sparkles class="h-4 w-4" /> Interpretar pedido</Button></template>
        </Card>
        <Card title="Borrador">
          <p v-if="!orderDraft" class="text-sm text-fg-muted">La IA propondrá los productos del catálogo.</p>
          <p v-else-if="!orderDraft.length" class="text-sm text-fg-muted">No encontramos productos del catálogo en el mensaje.</p>
          <template v-else>
            <Alert variant="warning" :icon="Sparkles" class="mb-3">Borrador de IA: confirma productos y cantidades antes de crear el pedido.</Alert>
            <ul class="divide-y divide-border rounded-xl border border-border text-sm">
              <li v-for="(i, k) in orderDraft" :key="k" class="flex items-center justify-between px-3 py-2"><span>{{ i.name }}<span v-if="i.note" class="text-fg-muted"> · {{ i.note }}</span></span><span class="tabular-nums">×{{ i.quantity }}</span></li>
            </ul>
          </template>
          <template v-if="orderDraft?.length" #footer><Button @click="createOrderFromDraft">Abrir como nuevo pedido</Button></template>
        </Card>
      </div>

      <div v-else-if="tab === 'marketing'" class="grid gap-6 lg:grid-cols-2">
        <Card title="¿Qué quieres comunicar?">
          <div class="space-y-4">
            <FormField label="Objetivo" for="mk-goal"><Textarea id="mk-goal" v-model="mk.goal" :rows="3" maxlength="300" placeholder="Promocionar 20% de descuento en camisetas este fin de semana" /></FormField>
            <div class="grid grid-cols-2 gap-3">
              <FormField label="Canal" for="mk-ch"><Select id="mk-ch" v-model="mk.channel" :options="[{ value: 'whatsapp', label: 'WhatsApp' }, { value: 'instagram', label: 'Instagram' }, { value: 'facebook', label: 'Facebook' }, { value: 'tiktok', label: 'TikTok' }, { value: 'campaign', label: 'Campaña' }]" /></FormField>
              <FormField label="Tono" for="mk-tone"><Select id="mk-tone" v-model="mk.tone" :options="[{ value: 'cercano', label: 'Cercano' }, { value: 'formal', label: 'Formal' }, { value: 'divertido', label: 'Divertido' }, { value: 'premium', label: 'Premium' }]" /></FormField>
            </div>
            <FormField label="Producto" for="mk-prod" optional><Select id="mk-prod" v-model="mk.productId" :options="productOptions" /></FormField>
          </div>
          <template #footer><Button :loading="busy" @click="generate"><Wand2 class="h-4 w-4" /> Generar textos</Button></template>
        </Card>
        <Card title="Propuestas">
          <p v-if="!mkTexts.length" class="text-sm text-fg-muted">Generamos hasta 5 opciones para que elijas y edites.</p>
          <ul v-else class="space-y-3">
            <li v-for="(t, i) in mkTexts" :key="i" class="rounded-xl border border-border p-3 text-sm">
              <p class="whitespace-pre-wrap">{{ t }}</p>
              <button type="button" class="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline" @click="copy(t)"><Copy class="h-3.5 w-3.5" aria-hidden="true" /> Copiar</button>
            </li>
          </ul>
        </Card>
      </div>

      <div v-else class="space-y-6">
        <div class="grid gap-4 lg:grid-cols-3">
          <Card title="Saldo">
            <p class="text-3xl font-semibold tabular-nums">{{ status.balance.toLocaleString('es-CO') }}</p>
            <p class="text-sm text-fg-muted">créditos disponibles · proveedor {{ status.provider }}</p>
          </Card>
          <Card title="Últimos 30 días" class="lg:col-span-2">
            <p v-if="!status.usageLast30Days.length" class="text-sm text-fg-muted">Sin uso todavía.</p>
            <ul v-else class="grid gap-2 sm:grid-cols-2">
              <li v-for="u in status.usageLast30Days" :key="u.feature" class="flex justify-between rounded-lg bg-muted/40 px-3 py-2 text-sm">
                <span>{{ AI_FEATURE_LABELS[u.feature] ?? u.feature }}</span><span class="tabular-nums text-fg-muted">{{ u.calls }} usos · {{ u.credits }} créditos</span>
              </li>
            </ul>
          </Card>
        </div>
        <Card v-if="ownKey" title="Tu propia llave de Claude (opcional)">
          <div class="space-y-4 text-sm">
            <div class="flex flex-wrap items-center gap-2">
              <Badge :variant="usingOwnKey ? 'success' : 'default'" dot>{{ usingOwnKey ? 'Usando tu llave' : 'Usando créditos de VendeYa' }}</Badge>
              <span v-if="usingOwnKey" class="font-mono text-xs text-fg-muted">{{ ownKey.masked }}</span>
              <span v-if="usingOwnKey && ownKey.setAt" class="text-xs text-fg-muted">· guardada el {{ formatDate(ownKey.setAt) }}</span>
            </div>
            <p class="text-fg-muted">
              La IA de VendeYa funciona con Claude, de la empresa Anthropic. Si tienes tu propia cuenta en Anthropic, pega aquí tu llave: la IA usará tu cuenta,
              <strong class="text-fg">Anthropic te cobra directo</strong> (en dólares, a tu tarjeta) y <strong class="text-fg">no se gastan tus créditos de VendeYa</strong>.
              Si no la pones, todo sigue igual con tus créditos.
            </p>
            <details class="rounded-lg bg-muted/40 px-3 py-2">
              <summary class="cursor-pointer font-medium">¿Cómo saco mi llave?</summary>
              <ol class="mt-2 list-decimal space-y-1 pl-5 text-fg-muted">
                <li>Entra a <span class="font-medium text-fg">console.anthropic.com</span> y crea tu cuenta o inicia sesión.</li>
                <li>En <span class="font-medium text-fg">Billing</span> agrega una tarjeta y recarga saldo (por ejemplo US$ 5).</li>
                <li>Ve a <span class="font-medium text-fg">API Keys</span> → <span class="font-medium text-fg">Create Key</span>, ponle un nombre (por ejemplo "VendeYa") y cópiala. Empieza por <span class="font-mono">sk-ant-</span>.</li>
                <li>Pégala aquí y toca <span class="font-medium text-fg">Probar y guardar</span>.</li>
              </ol>
            </details>
            <p class="text-xs text-fg-muted">Guardamos tu llave cifrada y nunca la volvemos a mostrar completa: solo los últimos 4 caracteres. Las fotos de producto con IA siguen usando créditos.</p>

            <div v-if="usingOwnKey" class="grid gap-2 sm:grid-cols-3">
              <div class="rounded-lg bg-muted/40 px-3 py-2">
                <p class="text-xs text-fg-muted">Usos este mes</p>
                <p class="text-lg font-semibold tabular-nums">{{ fmtTokens(ownKey.month.calls) }}</p>
              </div>
              <div class="rounded-lg bg-muted/40 px-3 py-2">
                <p class="text-xs text-fg-muted">Tokens (texto procesado)</p>
                <p class="text-lg font-semibold tabular-nums">{{ fmtTokens(ownKey.month.inputTokens + ownKey.month.outputTokens) }}</p>
                <p class="text-xs text-fg-muted">{{ fmtTokens(ownKey.month.inputTokens) }} de entrada · {{ fmtTokens(ownKey.month.outputTokens) }} de salida</p>
              </div>
              <div class="rounded-lg bg-muted/40 px-3 py-2">
                <p class="text-xs text-fg-muted">Costo estimado en Anthropic</p>
                <p class="text-lg font-semibold tabular-nums">{{ fmtUsd(ownKey.month.costUsd) }}</p>
                <p class="text-xs text-fg-muted">Aproximado; el valor exacto está en tu cuenta de Anthropic.</p>
              </div>
            </div>

            <template v-if="ownKey.canManage">
              <form v-if="!usingOwnKey || keyFormOpen" class="space-y-3" @submit.prevent="saveKey">
                <FormField label="Tu llave de Claude" for="ai-own-key" :error="keyError ?? undefined" hint="Empieza por sk-ant-. Primero la probamos con Anthropic y solo se guarda si funciona.">
                  <Input id="ai-own-key" v-model="keyInput" type="password" autocomplete="off" spellcheck="false" maxlength="260" placeholder="sk-ant-…" :invalid="!!keyError" />
                </FormField>
                <div class="flex flex-wrap gap-2">
                  <Button type="submit" :loading="keyBusy" :disabled="!keyInput.trim()"><KeyRound class="h-4 w-4" /> Probar y guardar</Button>
                  <Button v-if="keyFormOpen" type="button" variant="outline" @click="closeKeyForm">Cancelar</Button>
                </div>
              </form>
              <div v-else class="flex flex-wrap gap-2">
                <Button variant="outline" @click="keyFormOpen = true">Cambiar llave</Button>
                <Button variant="outline" :loading="keyBusy" class="text-danger" @click="removeKey">Quitar llave</Button>
              </div>
            </template>
            <p v-else class="text-xs text-fg-muted">Solo el propietario del negocio puede poner, cambiar o quitar la llave.</p>
          </div>
        </Card>
        <Card v-if="status.packs.length" title="Comprar créditos adicionales">
          <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div v-for="p in status.packs" :key="p.code" class="rounded-xl border border-border p-4">
              <p class="text-xl font-semibold tabular-nums">{{ p.credits.toLocaleString('es-CO') }} créditos</p>
              <p class="text-sm text-fg-muted">{{ formatCOP(p.priceCOP) }}</p>
              <Button v-if="auth.hasRole('OWNER')" size="sm" class="mt-3" @click="buy(p)">Comprar</Button>
            </div>
          </div>
          <p v-if="!auth.hasRole('OWNER')" class="mt-3 text-xs text-fg-muted">Solo el propietario puede comprar créditos.</p>
        </Card>
        <Card title="Registro de uso" :padded="false">
          <div v-if="!usage.loaded.value" class="p-5"><Skeleton :lines="4" /></div>
          <p v-else-if="!usage.items.value.length" class="px-5 py-6 text-sm text-fg-muted">Sin registros.</p>
          <template v-else>
            <Table caption="Uso de IA" class="mt-4">
              <thead><tr><th>Fecha</th><th>Función</th><th class="hidden md:table-cell">Modelo</th><th class="text-right">Créditos</th><th>Resultado</th></tr></thead>
              <tbody>
                <tr v-for="u in usage.items.value" :key="u.id">
                  <td class="whitespace-nowrap tabular-nums text-fg-muted">{{ formatDateTime(u.createdAt) }}</td>
                  <td>{{ AI_FEATURE_LABELS[u.feature] ?? u.feature }}</td>
                  <td class="hidden font-mono text-xs text-fg-muted md:table-cell">{{ u.model }}</td>
                  <td class="text-right tabular-nums">{{ u.ownKey ? 'Tu llave' : u.credits }}</td>
                  <td><Badge :variant="u.success ? 'success' : 'danger'">{{ u.success ? (u.cacheHit ? `Caché (${u.cacheHit.toLowerCase()})` : 'OK') : 'Error' }}</Badge></td>
                </tr>
              </tbody>
            </Table>
            <div class="border-t border-border px-4"><Pagination v-model="usage.page.value" :pages="usage.pages.value" :total="usage.total.value" :page-size="usage.pageSize" /></div>
          </template>
        </Card>
      </div>
    </template>
  </div>
</template>
