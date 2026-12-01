<script setup lang="ts">
import { formatDateTime } from '@vendeya/shared';
import { ChevronLeft, ChevronRight, Lock, LockOpen } from 'lucide-vue-next';
import { computed, ref, shallowRef, watch } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Dialog from '@/components/ui/Dialog.vue';
import FormField from '@/components/ui/FormField.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { confirm } from '@/composables/useConfirm';
import { notifyError } from '@/lib/notify';
import { toast } from '@/stores/toast';
import { accountingApi, currentMonth, monthNameCap, periodKey, type Period } from '../api';
import HelpTip from '../components/HelpTip.vue';
import { useAccountingStore } from '../store';

const store = useAccountingStore();
const nowMonth = currentMonth();
const year = ref(Number(nowMonth.slice(0, 4)));
const periods = shallowRef<Period[]>([]);
const loading = ref(false);
const failed = ref(false);
const busy = ref('');

async function load() {
  loading.value = true;
  failed.value = false;
  try {
    periods.value = (await accountingApi.periods(year.value)).map((p) => ({ ...p, period: periodKey(p.period ?? '') }));
  } catch (e) {
    failed.value = true;
    notifyError(e, 'No pudimos cargar los meses');
  } finally {
    loading.value = false;
  }
}
watch(year, load, { immediate: true });

/** Los 12 meses del año hasta el actual (los que no existen en el servidor están abiertos). */
const months = computed(() => {
  const byKey = new Map(periods.value.map((p) => [p.period, p]));
  return Array.from({ length: 12 }, (_, i) => `${year.value}-${String(i + 1).padStart(2, '0')}`)
    .filter((m) => m <= nowMonth)
    .reverse()
    .map((m) => byKey.get(m) ?? ({ period: m, status: 'OPEN' } as Period));
});

async function close(p: Period) {
  const ok = await confirm({
    title: `¿Cerrar ${monthNameCap(p.period)}?`,
    description: 'Nadie podrá registrar ni cambiar movimientos con fechas de ese mes. Si luego necesitas corregir algo, el propietario o el contador lo pueden reabrir con un motivo.',
    confirmLabel: 'Cerrar mes',
  });
  if (!ok) return;
  busy.value = p.period;
  try {
    await accountingApi.closePeriod(p.period);
    toast.success(`${monthNameCap(p.period)} quedó cerrado`);
    await load();
  } catch (e) {
    notifyError(e, 'No se pudo cerrar el mes');
  } finally {
    busy.value = '';
  }
}

const reopenFor = ref<Period | null>(null);
const reopenOpen = computed({ get: () => !!reopenFor.value, set: (v: boolean) => !v && (reopenFor.value = null) });
const reason = ref('');
const reasonError = ref<string | null>(null);
function askReopen(p: Period) {
  reopenFor.value = p;
  reason.value = '';
  reasonError.value = null;
}
async function reopen() {
  const p = reopenFor.value;
  const r = reason.value.trim();
  reasonError.value = r.length < 5 ? 'Cuéntanos por qué lo reabres (mínimo 5 caracteres)' : r.length > 300 ? 'Máximo 300 caracteres' : null;
  if (reasonError.value || !p) return;
  busy.value = p.period;
  try {
    await accountingApi.reopenPeriod(p.period, r);
    toast.success(`${monthNameCap(p.period)} quedó abierto`, 'Queda registrado quién lo reabrió y por qué.');
    reopenFor.value = null;
    await load();
  } catch (e) {
    notifyError(e, 'No se pudo reabrir el mes');
  } finally {
    busy.value = '';
  }
}
</script>

<template>
  <div>
    <PageHeader :title="store.accountantMode ? 'Periodos contables' : 'Cierres de mes'" description="Cierra cada mes cuando ya lo revisaste (por ejemplo, después de declarar impuestos) para que nadie lo cambie por error.">
      <template #actions>
        <div class="inline-flex items-center gap-1 rounded-lg border border-border bg-surface p-0.5 shadow-sm" role="group" aria-label="Año">
          <Button variant="ghost" size="icon-sm" aria-label="Año anterior" @click="year--"><ChevronLeft class="h-4 w-4" /></Button>
          <span class="w-14 text-center text-sm font-medium tabular-nums" aria-live="polite">{{ year }}</span>
          <Button variant="ghost" size="icon-sm" aria-label="Año siguiente" :disabled="String(year) >= nowMonth.slice(0, 4)" @click="year++"><ChevronRight class="h-4 w-4" /></Button>
        </div>
      </template>
    </PageHeader>

    <Alert v-if="store.canManage && !store.canReopen" variant="info" class="mb-4">Puedes cerrar meses. Para reabrir uno, pídeselo al propietario o al contador.</Alert>

    <Card :padded="false">
      <template #header>
        <h3 class="flex items-center gap-1.5 text-[15px] font-semibold text-fg">Meses de {{ year }} <HelpTip topic="periods" /></h3>
      </template>
      <div v-if="loading && !periods.length" class="space-y-2 p-4"><Skeleton v-for="i in 4" :key="i" class="h-12" /></div>
      <p v-else-if="failed" class="p-5 text-sm text-fg-muted">No pudimos cargar los meses. <Button variant="link" size="sm" @click="load">Reintentar</Button></p>
      <p v-else-if="!months.length" class="p-5 text-sm text-fg-muted">No hay meses para mostrar en este año.</p>
      <ul v-else class="mt-3 divide-y divide-border">
        <li v-for="p in months" :key="p.period" class="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center">
          <div class="min-w-0 flex-1">
            <p class="flex items-center gap-2 font-medium text-fg">
              {{ monthNameCap(p.period) }}
              <Badge :variant="p.status === 'CLOSED' ? 'default' : 'success'" dot>{{ p.status === 'CLOSED' ? 'Cerrado' : 'Abierto' }}</Badge>
            </p>
            <p v-if="p.status === 'CLOSED' && p.closedAt" class="text-xs text-fg-muted">Cerrado el {{ formatDateTime(p.closedAt) }}{{ p.closedBy ? ` por ${p.closedBy}` : '' }}</p>
            <p v-else-if="p.reopenedAt" class="text-xs text-fg-muted">Reabierto el {{ formatDateTime(p.reopenedAt) }}{{ p.reopenedBy ? ` por ${p.reopenedBy}` : '' }}{{ p.reopenReason ? ` · Motivo: ${p.reopenReason}` : '' }}</p>
            <p v-if="p.vouchers !== undefined" class="text-xs text-fg-muted">
              {{ p.vouchers }} movimientos contabilizados<span v-if="p.drafts" class="text-warning"> · {{ p.drafts }} en borrador (contabilízalos o elimínalos antes de cerrar)</span>
            </p>
          </div>
          <template v-if="store.canManage">
            <Button v-if="p.status !== 'CLOSED'" variant="outline" size="sm" :loading="busy === p.period" :disabled="p.period === nowMonth" :title="p.period === nowMonth ? 'El mes actual se cierra cuando termine' : undefined" @click="close(p)">
              <Lock class="h-3.5 w-3.5" /> Cerrar mes
            </Button>
            <Button v-else-if="store.canReopen" variant="ghost" size="sm" :loading="busy === p.period" @click="askReopen(p)"><LockOpen class="h-3.5 w-3.5" /> Reabrir</Button>
          </template>
        </li>
      </ul>
    </Card>

    <Dialog v-model:open="reopenOpen" :title="reopenFor ? `Reabrir ${monthNameCap(reopenFor.period)}` : 'Reabrir mes'" description="Queda registrado quién lo reabrió y por qué. Recuerda cerrarlo de nuevo al terminar.">
      <form id="acc-reopen-form" novalidate @submit.prevent="reopen">
        <FormField label="Motivo" for="acc-reopen-reason" :error="reasonError" required hint="Ej.: corregir una factura de compra registrada con fecha errada.">
          <Textarea id="acc-reopen-reason" v-model="reason" :rows="3" maxlength="300" :invalid="!!reasonError" />
        </FormField>
      </form>
      <template #footer>
        <Button variant="ghost" @click="reopenFor = null">Cancelar</Button>
        <Button type="submit" form="acc-reopen-form" :loading="!!busy"><LockOpen class="h-4 w-4" /> Reabrir</Button>
      </template>
    </Dialog>
  </div>
</template>
