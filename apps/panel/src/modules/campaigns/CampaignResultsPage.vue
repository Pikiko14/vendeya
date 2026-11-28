<script setup lang="ts">
import { formatCOP, formatDateTime } from '@vendeya/shared';
import { Ban, MousePointerClick, RefreshCw, Reply, ShoppingBag, UserMinus, XCircle } from 'lucide-vue-next';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import FunnelChart from '@/components/FunnelChart.vue';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Dialog from '@/components/ui/Dialog.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { confirm } from '@/composables/useConfirm';
import { notifyError } from '@/lib/notify';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { CAMPAIGN_STATUS, campaignsApi, type CampaignResults } from './api';

const route = useRoute();
const auth = useAuthStore();
const r = ref<CampaignResults | null>(null);
let timer: ReturnType<typeof setInterval> | null = null;

async function load() {
  try {
    r.value = await campaignsApi.results(route.params.id as string);
  } catch (e) {
    notifyError(e, 'No pudimos cargar los resultados');
  }
}
onMounted(async () => {
  await load();
  timer = setInterval(() => {
    if (r.value && ['SCHEDULED', 'SENDING'].includes(r.value.campaign.status)) void load();
  }, 5000);
});
onBeforeUnmount(() => timer && clearInterval(timer));

const c = computed(() => r.value?.campaign);
const steps = computed(() =>
  r.value
    ? [
        { label: 'Destinatarios', value: r.value.campaign.recipientsCount },
        { label: 'Enviados', value: r.value.sent },
        { label: 'Entregados', value: r.value.delivered },
        { label: 'Leídos', value: r.value.read },
        { label: 'Respuestas', value: r.value.replies },
        { label: `Pedidos (${r.value.attributionWindowDays} días)`, value: r.value.attributedOrders },
      ]
    : [],
);

async function cancel() {
  if (!(await confirm({ title: '¿Cancelar la campaña?', description: 'Los mensajes pendientes no se enviarán.', confirmLabel: 'Cancelar campaña', cancelLabel: 'Volver', danger: true }))) return;
  try {
    await campaignsApi.cancel(c.value!.id);
    toast.success('Campaña cancelada');
    await load();
  } catch (e) {
    notifyError(e);
  }
}

const confirmOpen = ref(false);
const ack = ref(false);
async function confirmDraft() {
  try {
    await campaignsApi.confirm(c.value!.id, c.value!.estimatedCost);
    confirmOpen.value = false;
    toast.success('Campaña confirmada');
    await load();
  } catch (e) {
    notifyError(e, 'No se pudo confirmar');
  }
}
</script>

<template>
  <div class="page-container max-w-5xl">
    <PageHeader :title="c?.name ?? 'Campaña'" :back="{ name: 'campaigns' }" back-label="Campañas">
      <template v-if="c" #actions>
        <Badge :variant="CAMPAIGN_STATUS[c.status].variant" dot class="px-3 py-1 text-sm">{{ CAMPAIGN_STATUS[c.status].label }}</Badge>
        <Button variant="ghost" size="icon-sm" aria-label="Actualizar" @click="load"><RefreshCw class="h-4 w-4" /></Button>
        <Button v-if="c.status === 'DRAFT' && auth.hasRole('OWNER', 'ADMIN')" size="sm" @click="(ack = false), (confirmOpen = true)">Confirmar envío</Button>
        <Button v-if="['DRAFT', 'SCHEDULED', 'SENDING'].includes(c.status) && auth.hasRole('OWNER', 'ADMIN')" variant="outline" size="sm" @click="cancel"><Ban class="h-4 w-4" /> Cancelar</Button>
      </template>
    </PageHeader>
    <Skeleton v-if="!r" class="h-64" />
    <template v-else>
      <p class="mb-4 text-sm text-fg-muted">
        {{ c!.recipientsCount.toLocaleString('es-CO') }} destinatarios · costo estimado {{ formatCOP(c!.estimatedCost) }}{{ c!.budgetCap ? ` (tope ${formatCOP(c!.budgetCap)})` : '' }}
        <template v-if="c!.sentAt"> · enviada {{ formatDateTime(c!.sentAt) }}</template>
        <template v-else-if="c!.scheduledAt"> · programada {{ formatDateTime(c!.scheduledAt) }}</template>
      </p>
      <Alert v-if="c!.status === 'SENDING'" variant="info" class="mb-4">Enviando en lotes… los números se actualizan solos.</Alert>
      <div class="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card><p class="flex items-center gap-1.5 text-xs text-fg-muted"><ShoppingBag class="h-3.5 w-3.5" aria-hidden="true" /> Ventas atribuidas</p><p class="mt-1 text-xl font-semibold tabular-nums">{{ formatCOP(r.attributedRevenue) }}</p><p class="text-xs text-fg-muted">{{ r.attributedOrders }} pedido(s) en {{ r.attributionWindowDays }} días</p></Card>
        <Card><p class="flex items-center gap-1.5 text-xs text-fg-muted"><Reply class="h-3.5 w-3.5" aria-hidden="true" /> Respuestas</p><p class="mt-1 text-xl font-semibold tabular-nums">{{ r.replies }}</p></Card>
        <Card><p class="flex items-center gap-1.5 text-xs text-fg-muted"><MousePointerClick class="h-3.5 w-3.5" aria-hidden="true" /> Clics</p><p class="mt-1 text-xl font-semibold tabular-nums">{{ r.clicks }}</p></Card>
        <Card><p class="flex items-center gap-1.5 text-xs text-fg-muted"><XCircle class="h-3.5 w-3.5" aria-hidden="true" /> Fallidos / bajas</p><p class="mt-1 text-xl font-semibold tabular-nums">{{ r.failed }} <span class="text-sm font-normal text-fg-muted">/ <UserMinus class="inline h-3.5 w-3.5" aria-label="bajas" /> {{ r.optedOut }}</span></p></Card>
      </div>
      <Card title="Embudo de la campaña">
        <FunnelChart :steps="steps" label="Embudo: destinatarios, enviados, entregados, leídos, respuestas y pedidos" />
        <p v-if="r.pending" class="mt-3 text-xs text-fg-muted">{{ r.pending }} mensaje(s) pendientes de envío.</p>
      </Card>
    </template>

    <Dialog v-model:open="confirmOpen" title="Confirmar envío" size="sm">
      <div v-if="c" class="space-y-3 text-sm">
        <p>Se enviará a {{ c.recipientsCount.toLocaleString('es-CO') }} clientes con un costo estimado de <strong>{{ formatCOP(c.estimatedCost) }}</strong> (lo cobra Meta).</p>
        <Checkbox v-model="ack">Entiendo y acepto el costo estimado.</Checkbox>
      </div>
      <template #footer>
        <Button variant="outline" @click="confirmOpen = false">Volver</Button>
        <Button :disabled="!ack" @click="confirmDraft">Confirmar</Button>
      </template>
    </Dialog>
  </div>
</template>
