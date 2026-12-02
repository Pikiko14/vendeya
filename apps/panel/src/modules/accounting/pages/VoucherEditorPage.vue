<script setup lang="ts">
import { ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { toApiError } from '@/lib/errors';
import { toast } from '@/stores/toast';
import { accountingApi, voucherNumber, type Voucher } from '../api';
import VoucherForm from '../components/VoucherForm.vue';
import { useAccountingStore } from '../store';

const route = useRoute();
const router = useRouter();
const store = useAccountingStore();
const voucher = shallowRef<Voucher | null>(null);
const state = ref<'loading' | 'ready' | 'error' | 'locked'>('ready');
const error = ref('');
/** `?tipo=saldos-iniciales` abre el formulario sencillo de saldos iniciales. */
const initialType = route.query.tipo === 'saldos-iniciales' ? ('OPENING' as const) : null;

watch(
  () => route.params.id,
  async (id) => {
    voucher.value = null;
    if (!id) return void (state.value = 'ready');
    state.value = 'loading';
    try {
      const v = await accountingApi.voucher(String(id));
      if (v.status !== 'DRAFT') {
        state.value = 'locked';
        voucher.value = v;
        return;
      }
      voucher.value = v;
      state.value = 'ready';
    } catch (e) {
      error.value = toApiError(e).message || 'No encontramos este borrador.';
      state.value = 'error';
    }
  },
  { immediate: true },
);

function onSaved(v: Voucher) {
  toast.success('Borrador guardado', 'Todavía no afecta tu contabilidad. Contabilízalo cuando esté listo.');
  void router.replace({ name: 'accounting-voucher', params: { id: v.id } });
}
function onPosted(v: Voucher) {
  toast.success('Movimiento contabilizado', `Quedó con el número ${voucherNumber(v)}.`);
  void router.replace({ name: 'accounting-voucher', params: { id: v.id } });
}
</script>

<template>
  <div>
    <PageHeader
      :title="route.params.id ? 'Editar borrador' : store.accountantMode ? 'Comprobante manual' : 'Movimiento manual'"
      description="Para gastos, ajustes o saldos iniciales que no vienen de una venta. Lo guardas como borrador y lo contabilizas cuando cuadre."
      :back="{ name: 'accounting-vouchers' }"
      :back-label="store.accountantMode ? 'Comprobantes' : 'Movimientos contables'"
    />
    <div v-if="state === 'loading'" class="space-y-3"><Skeleton class="h-24" /><Skeleton class="h-64" /></div>
    <Alert v-else-if="state === 'error'" variant="warning" title="No pudimos abrir el borrador">{{ error }}</Alert>
    <Alert v-else-if="state === 'locked'" variant="info" title="Este movimiento ya está contabilizado">
      Los movimientos contabilizados no se editan. Si algo quedó mal, ábrelo y usa «Reversar».
      <RouterLink v-if="voucher" :to="{ name: 'accounting-voucher', params: { id: voucher.id } }" class="ml-1 font-medium text-primary hover:underline">Abrir movimiento</RouterLink>
    </Alert>
    <VoucherForm v-else :key="voucher?.id ?? 'new'" :voucher="voucher" :initial-type="initialType" @saved="onSaved" @posted="onPosted" />
  </div>
</template>
