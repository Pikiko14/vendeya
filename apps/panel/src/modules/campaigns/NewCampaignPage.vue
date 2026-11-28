<script setup lang="ts">
import { formatCOP } from '@vendeya/shared';
import { AlertTriangle, ArrowLeft, ArrowRight, Check, Info, Lightbulb, Send, Users, X } from 'lucide-vue-next';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import ChipsInput from '@/components/ChipsInput.vue';
import PageHeader from '@/components/PageHeader.vue';
import PlanLock from '@/components/PlanLock.vue';
import VariantPicker, { type PickedVariant } from '@/components/VariantPicker.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import Dialog from '@/components/ui/Dialog.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { toApiError } from '@/lib/errors';
import { notifyError } from '@/lib/notify';
import type { DeliveryZone } from '@/lib/types';
import { cn, debounce } from '@/lib/utils';
import { priceListsApi, type PriceList } from '@/modules/products/api';
import { zonesApi } from '@/modules/settings/api';
import { templateVarCount, whatsappApi, type Channel, type WaTemplate } from '@/modules/whatsapp/api';
import { useAuthStore } from '@/stores/auth';
import { useLocationsStore } from '@/stores/locations';
import { toast } from '@/stores/toast';
import { campaignsApi, type CampaignPreview, type Segment } from './api';

const auth = useAuthStore();
const router = useRouter();
const locations = useLocationsStore();
const allowed = computed(() => auth.can('campaigns'));
const step = ref(1);
const loading = ref(true);
const channels = ref<Channel[]>([]);
const templates = ref<WaTemplate[]>([]);
const zones = ref<DeliveryZone[]>([]);
const priceLists = ref<PriceList[]>([]);

const form = reactive({ name: '', channelId: '', templateId: '', variables: {} as Record<string, string>, budgetCap: null as number | null, scheduleOn: false, scheduledAt: '', productSlug: '' });
const seg = reactive({ tags: [] as string[], minDays: null as number | null, maxDays: null as number | null, products: [] as { id: string; name: string }[], locationId: '', zoneId: '', priceListId: '', visitDays: [] as number[] });

onMounted(async () => {
  if (!allowed.value) return;
  try {
    await locations.ensure();
    const [ch, tp, z, pl] = await Promise.allSettled([whatsappApi.channels(), whatsappApi.templates(), zonesApi.list(), priceListsApi.list()]);
    if (ch.status === 'fulfilled') channels.value = ch.value.filter((c) => c.provider === 'CLOUD' && c.type === 'WHATSAPP');
    if (tp.status === 'fulfilled') templates.value = tp.value.filter((t) => t.status === 'APPROVED' && t.category === 'MARKETING');
    if (z.status === 'fulfilled') zones.value = z.value;
    if (pl.status === 'fulfilled') priceLists.value = pl.value.filter((p) => !p.isDefault);
    form.channelId = channels.value.find((c) => c.status === 'CONNECTED')?.id ?? channels.value[0]?.id ?? '';
  } finally {
    loading.value = false;
  }
});

const template = computed(() => templates.value.find((t) => t.id === form.templateId) ?? null);
const varCount = computed(() => (template.value ? Math.max(template.value.variables.length, templateVarCount(template.value.body)) : 0));
watch(template, (t) => {
  form.variables = Object.fromEntries(Array.from({ length: varCount.value }, (_, i) => [String(i + 1), i === 0 ? '{nombre}' : '']));
  if (t && !form.name) form.name = t.name.replace(/_/g, ' ');
});
const previewText = computed(() => (template.value ? template.value.body.replace(/\{\{(\d+)\}\}/g, (_, n: string) => (form.variables[n] || `{{${n}}}`).replace('{nombre}', 'Laura')) : ''));

const segment = computed<Segment>(() => ({
  ...(seg.tags.length ? { tags: seg.tags } : {}),
  ...(seg.minDays !== null || seg.maxDays !== null ? { lastPurchase: { ...(seg.minDays !== null ? { minDays: Number(seg.minDays) } : {}), ...(seg.maxDays !== null ? { maxDays: Number(seg.maxDays) } : {}) } } : {}),
  ...(seg.products.length ? { productIds: seg.products.map((p) => p.id) } : {}),
  ...(seg.locationId ? { locationId: seg.locationId } : {}),
  ...(seg.zoneId ? { zoneId: seg.zoneId } : {}),
  ...(seg.priceListId ? { priceListId: seg.priceListId } : {}),
  ...(seg.visitDays.length ? { visitDays: seg.visitDays } : {}),
}));

const preview = ref<CampaignPreview | null>(null);
const previewing = ref(false);
const refreshPreview = debounce(async () => {
  previewing.value = true;
  try {
    preview.value = await campaignsApi.preview(segment.value);
  } catch (e) {
    notifyError(e, 'No pudimos calcular la audiencia');
  } finally {
    previewing.value = false;
  }
}, 400);
watch(segment, () => step.value >= 2 && refreshPreview(), { deep: true });
watch(step, (s) => s === 2 && !preview.value && refreshPreview());

function addProduct(v: PickedVariant) {
  if (!seg.products.some((p) => p.id === v.productId)) seg.products.push({ id: v.productId, name: v.productName });
}

function next() {
  if (step.value === 1) {
    if (!form.channelId) return toast.error('Necesitas un número conectado con WhatsApp Cloud API');
    if (!form.templateId) return toast.error('Elige una plantilla de marketing aprobada');
    if (Object.values(form.variables).some((v) => !v.trim())) return toast.error('Completa todas las variables de la plantilla');
    if (form.name.trim().length < 3) return toast.error('Ponle un nombre a la campaña (mínimo 3 caracteres)');
  }
  if (step.value === 2 && !preview.value?.recipients) return toast.error('El segmento no tiene destinatarios con autorización de marketing');
  step.value++;
}

// Crear y confirmar
const created = ref<{ id: string; cost: number; recipients: number } | null>(null);
const confirmOpen = ref(false);
const ack = ref(false);
const ackText = ref('');
const saving = ref(false);
async function create() {
  if (form.budgetCap !== null && preview.value && form.budgetCap > 0 && preview.value.estimatedCostCOP > form.budgetCap) return toast.error('El costo estimado supera tu tope de presupuesto');
  saving.value = true;
  try {
    const c = await campaignsApi.create({
      name: form.name.trim(),
      channelId: form.channelId,
      templateId: form.templateId,
      segment: segment.value,
      variables: form.variables,
      budgetCap: Number(form.budgetCap) || 0,
      ...(form.productSlug.trim() ? { productSlug: form.productSlug.trim() } : {}),
      ...(form.scheduleOn && form.scheduledAt ? { scheduledAt: new Date(`${form.scheduledAt}:00-05:00`).toISOString() } : {}),
    });
    created.value = { id: c.id, cost: c.preview.estimatedCostCOP, recipients: c.preview.recipients };
    ack.value = false;
    ackText.value = '';
    confirmOpen.value = true;
  } catch (e) {
    const err = toApiError(e);
    if (err.code === 'CAMPAIGNS_REQUIRE_CLOUD') toast.error('Las campañas requieren WhatsApp Cloud API', 'La conexión por QR no permite envíos masivos.');
    else notifyError(e, 'No se pudo crear la campaña');
  } finally {
    saving.value = false;
  }
}
async function confirmSend() {
  if (!created.value) return;
  saving.value = true;
  try {
    await campaignsApi.confirm(created.value.id, created.value.cost);
    toast.success(form.scheduleOn ? 'Campaña programada' : 'Campaña en envío', 'Te mostramos los resultados en tiempo real.');
    await router.replace({ name: 'campaign', params: { id: created.value.id } });
  } catch (e) {
    notifyError(e, 'No se pudo confirmar la campaña');
  } finally {
    saving.value = false;
  }
}
async function keepDraft() {
  confirmOpen.value = false;
  if (created.value) await router.replace({ name: 'campaign', params: { id: created.value.id } });
}

const DAYS = [
  { wd: 1, l: 'L' },
  { wd: 2, l: 'M' },
  { wd: 3, l: 'X' },
  { wd: 4, l: 'J' },
  { wd: 5, l: 'V' },
  { wd: 6, l: 'S' },
  { wd: 0, l: 'D' },
];
const STEPS = ['Mensaje', 'Audiencia', 'Envío'];
const varToken = (n: number) => `{{${n}}}`;
const isDistributor = computed(() => auth.plan?.code === 'DISTRIBUTOR');
const opt = <T extends { id: string; name: string }>(list: T[], all: string) => [{ value: '', label: all }, ...list.map((x) => ({ value: x.id, label: x.name }))];
</script>

<template>
  <div class="page-container max-w-6xl">
    <PageHeader title="Nueva campaña" :back="{ name: 'campaigns' }" back-label="Campañas" />
    <PlanLock v-if="!allowed" feature="campaigns" />
    <Skeleton v-else-if="loading" class="h-64" />
    <template v-else>
      <Alert v-if="!channels.length" variant="warning" title="Necesitas WhatsApp Cloud API" class="mb-6">
        Las campañas solo se envían por la conexión oficial de Meta. La conexión por QR no permite envíos masivos (pone en riesgo tu número).
        <RouterLink :to="{ name: 'settings-whatsapp' }" class="font-medium text-primary hover:underline">Conectar Cloud API</RouterLink>
      </Alert>

      <ol class="mb-6 flex items-center gap-2" aria-label="Pasos">
        <li v-for="(l, i) in STEPS" :key="l" class="flex flex-1 items-center gap-2">
          <span :class="cn('flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold', i + 1 < step ? 'bg-primary text-primary-fg' : i + 1 === step ? 'bg-primary/15 text-primary ring-2 ring-primary' : 'bg-muted text-fg-muted')" :aria-current="i + 1 === step ? 'step' : undefined">
            <Check v-if="i + 1 < step" class="h-4 w-4" /><template v-else>{{ i + 1 }}</template>
          </span>
          <span :class="cn('text-sm', i + 1 === step ? 'font-medium text-fg' : 'text-fg-muted')">{{ l }}</span>
          <span v-if="i < 2" class="h-px flex-1 bg-border" aria-hidden="true" />
        </li>
      </ol>

      <div class="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div class="min-w-0 space-y-6">
          <Card v-if="step === 1" title="Mensaje">
            <div class="space-y-4">
              <div class="grid gap-4 sm:grid-cols-2">
                <FormField label="Número de WhatsApp" for="c-ch"><Select id="c-ch" v-model="form.channelId" :options="channels.map((c) => ({ value: c.id, label: `${c.name}${c.phoneNumber ? ` · ${c.phoneNumber}` : ''}` }))" placeholder="Sin números Cloud" /></FormField>
                <FormField label="Plantilla de marketing" for="c-tp" :hint="templates.length ? undefined : 'No hay plantillas de marketing aprobadas.'">
                  <Select id="c-tp" v-model="form.templateId" :options="templates.map((t) => ({ value: t.id, label: t.name }))" placeholder="Elige una plantilla" />
                </FormField>
              </div>
              <p v-if="!templates.length" class="text-sm"><RouterLink :to="{ name: 'settings-whatsapp' }" class="font-medium text-primary hover:underline">Crea y envía a revisión una plantilla de marketing</RouterLink></p>
              <div v-if="template && varCount" class="space-y-3">
                <p class="text-[13px] font-medium text-fg">Variables</p>
                <div v-for="n in varCount" :key="n" class="flex items-center gap-2">
                  <span class="w-12 font-mono text-xs text-fg-muted" v-text="varToken(n)" />
                  <Input v-model="form.variables[String(n)]" maxlength="200" :aria-label="`Variable ${n}`" class="flex-1" />
                  <button type="button" class="rounded-md bg-primary/10 px-2 py-1 font-mono text-[11px] text-primary hover:bg-primary/20" :aria-label="`Usar nombre del cliente en la variable ${n}`" @click="form.variables[String(n)] = '{nombre}'">{nombre}</button>
                </div>
                <p class="text-xs text-fg-muted">{nombre} se reemplaza por el primer nombre de cada cliente.</p>
              </div>
              <FormField label="Nombre interno de la campaña" for="c-name"><Input id="c-name" v-model="form.name" maxlength="80" placeholder="Promo fin de semana" /></FormField>
            </div>
          </Card>

          <Card v-else-if="step === 2" title="Audiencia" description="Solo se incluyen clientes con autorización de marketing vigente (Ley 1581).">
            <div class="grid gap-4 sm:grid-cols-2">
              <FormField label="Etiquetas del cliente" class="sm:col-span-2"><ChipsInput v-model="seg.tags" :max="20" :max-length="30" placeholder="vip, mayorista…" /></FormField>
              <FormField label="Última compra hace al menos" for="s-min"><Input id="s-min" v-model="seg.minDays" type="number" min="0" max="3650" suffix="días" /></FormField>
              <FormField label="Última compra hace máximo" for="s-max"><Input id="s-max" v-model="seg.maxDays" type="number" min="0" max="3650" suffix="días" /></FormField>
              <FormField label="Compraron alguno de estos productos" class="sm:col-span-2">
                <VariantPicker placeholder="Agregar producto…" @pick="addProduct" />
                <div v-if="seg.products.length" class="mt-2 flex flex-wrap gap-1.5">
                  <span v-for="p in seg.products" :key="p.id" class="inline-flex items-center gap-1 rounded-md bg-muted py-0.5 pl-2 pr-1 text-xs">
                    {{ p.name }}<button type="button" class="rounded p-0.5 hover:bg-border" :aria-label="`Quitar ${p.name}`" @click="seg.products = seg.products.filter((x) => x.id !== p.id)"><X class="h-3 w-3" /></button>
                  </span>
                </div>
              </FormField>
              <FormField label="Sede" for="s-loc"><Select id="s-loc" v-model="seg.locationId" :options="opt(locations.list, 'Todas las sedes')" /></FormField>
              <FormField label="Zona de entrega" for="s-zone"><Select id="s-zone" v-model="seg.zoneId" :options="opt(zones, 'Todas las zonas')" /></FormField>
              <FormField label="Lista de precios" for="s-pl"><Select id="s-pl" v-model="seg.priceListId" :options="opt(priceLists, 'Cualquiera')" /></FormField>
              <fieldset v-if="isDistributor">
                <legend class="mb-1.5 text-[13px] font-medium text-fg">Días de visita (preventa)</legend>
                <div class="flex gap-1">
                  <button
                    v-for="d in DAYS"
                    :key="d.wd"
                    type="button"
                    :aria-pressed="seg.visitDays.includes(d.wd)"
                    :class="cn('h-9 w-9 rounded-lg text-sm font-medium', seg.visitDays.includes(d.wd) ? 'bg-primary text-primary-fg' : 'bg-muted text-fg-muted')"
                    @click="seg.visitDays = seg.visitDays.includes(d.wd) ? seg.visitDays.filter((x) => x !== d.wd) : [...seg.visitDays, d.wd]"
                  >
                    {{ d.l }}
                  </button>
                </div>
              </fieldset>
            </div>
          </Card>

          <Card v-else title="Presupuesto y envío">
            <div class="space-y-4">
              <FormField label="Tope de presupuesto" for="c-cap" :hint="form.budgetCap ? `No se enviará si el costo supera ${formatCOP(form.budgetCap)}.` : 'Opcional. Recomendado para evitar sorpresas.'">
                <Input id="c-cap" v-model="form.budgetCap" type="number" min="0" prefix="$" class="max-w-xs" />
              </FormField>
              <FormField label="Producto destacado (enlace del botón)" for="c-slug" optional hint="Dirección del producto en tu catálogo, por ejemplo camiseta-basica.">
                <Input id="c-slug" v-model="form.productSlug" maxlength="80" class="max-w-sm" />
              </FormField>
              <div>
                <Checkbox v-model="form.scheduleOn">Programar el envío</Checkbox>
                <Input v-if="form.scheduleOn" v-model="form.scheduledAt" type="datetime-local" aria-label="Fecha y hora de envío (Colombia)" class="mt-2 max-w-xs" />
              </div>
              <Alert variant="info" :icon="Info">Los mensajes de marketing los cobra Meta directamente a tu cuenta. El envío se hace en lotes para cuidar la calidad de tu número.</Alert>
            </div>
          </Card>

          <div class="flex justify-between">
            <Button v-if="step > 1" variant="ghost" @click="step--"><ArrowLeft class="h-4 w-4" /> Atrás</Button>
            <span v-else />
            <Button v-if="step < 3" :disabled="!channels.length" @click="next">Continuar <ArrowRight class="h-4 w-4" /></Button>
            <Button v-else :loading="saving" @click="create"><Send class="h-4 w-4" /> Revisar y confirmar</Button>
          </div>
        </div>

        <div class="min-w-0 space-y-4 lg:sticky lg:top-20">
          <Card title="Vista previa del mensaje">
            <div class="rounded-xl bg-[#efeae2] p-3 dark:bg-slate-950/60">
              <div class="rounded-xl rounded-tl-sm bg-white p-3 text-sm text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100">
                <p class="whitespace-pre-wrap">{{ previewText || 'Elige una plantilla para ver el mensaje.' }}</p>
              </div>
            </div>
          </Card>
          <Card v-if="step >= 2" title="Audiencia y costo">
            <div v-if="!preview" class="space-y-2"><Skeleton :lines="3" /></div>
            <dl v-else :class="['space-y-2 text-sm', previewing && 'opacity-60']" aria-live="polite">
              <div class="flex items-center justify-between"><dt class="flex items-center gap-1.5 text-fg-muted"><Users class="h-4 w-4" aria-hidden="true" /> Destinatarios</dt><dd class="text-lg font-semibold tabular-nums">{{ preview.recipients.toLocaleString('es-CO') }}</dd></div>
              <div class="flex justify-between"><dt class="text-fg-muted">Costo estimado</dt><dd class="font-semibold tabular-nums">{{ formatCOP(preview.estimatedCostCOP) }}</dd></div>
              <div class="flex justify-between text-xs"><dt class="text-fg-muted">Tarifa por mensaje</dt><dd class="tabular-nums">{{ formatCOP(preview.tariffCOP) }}</dd></div>
              <div class="flex justify-between text-xs"><dt class="text-fg-muted">Te quedan este mes</dt><dd class="tabular-nums">{{ preview.monthlyRemaining.toLocaleString('es-CO') }} de {{ preview.monthlyLimit.toLocaleString('es-CO') }}</dd></div>
              <Alert v-if="preview.recipients > preview.monthlyRemaining" variant="warning" :icon="AlertTriangle">Superas el cupo mensual de tu plan.</Alert>
              <div v-if="preview.sample.length" class="border-t border-border pt-2">
                <p class="mb-1 text-xs text-fg-muted">Ejemplos</p>
                <p v-for="r in preview.sample" :key="r.phone" class="text-xs">{{ r.name }} · {{ r.phone }}</p>
              </div>
            </dl>
            <p v-if="preview" class="mt-3 flex gap-2 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200"><Lightbulb class="h-4 w-4 shrink-0" aria-hidden="true" />{{ preview.recommendation }}</p>
          </Card>
        </div>
      </div>
    </template>

    <Dialog v-model:open="confirmOpen" title="Confirma el envío de la campaña" size="sm">
      <div v-if="created" class="space-y-4 text-sm">
        <div class="rounded-xl bg-muted/50 p-4 text-center">
          <p class="text-fg-muted">{{ created.recipients.toLocaleString('es-CO') }} destinatarios · costo estimado</p>
          <p class="mt-1 text-2xl font-semibold tabular-nums">{{ formatCOP(created.cost) }}</p>
          <Badge class="mt-2">Lo cobra Meta a tu cuenta de WhatsApp Business</Badge>
        </div>
        <Checkbox v-model="ack">Entiendo que este envío tiene un costo estimado de {{ formatCOP(created.cost) }} y que solo llegará a clientes que aceptaron marketing.</Checkbox>
        <FormField label="Escribe ENVIAR para confirmar" for="ack-text"><Input id="ack-text" v-model="ackText" autocomplete="off" /></FormField>
      </div>
      <template #footer>
        <Button variant="outline" @click="keepDraft">Guardar como borrador</Button>
        <Button :disabled="!ack || ackText.trim().toUpperCase() !== 'ENVIAR'" :loading="saving" @click="confirmSend"><Send class="h-4 w-4" /> {{ form.scheduleOn ? 'Programar' : 'Enviar ahora' }}</Button>
      </template>
    </Dialog>
  </div>
</template>
