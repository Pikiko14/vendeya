<script setup lang="ts">
import { formatDate, formatDateTime, SOURCE_KINDS } from '@vendeya/shared';
import { CheckCircle2, ExternalLink, History, RotateCw } from 'lucide-vue-next';
import { ref, shallowRef } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { confirm } from '@/composables/useConfirm';
import { notifyError } from '@/lib/notify';
import { toast } from '@/stores/toast';
import { accountingApi, firstDayOfMonth, sourceLabel, sourceRoute, todayISO, type PendingItem } from '../api';
import HelpTip from '../components/HelpTip.vue';
import { useAccountingStore } from '../store';

const store = useAccountingStore();
const kindLabel = (k: string | null | undefined) => (k ? ((SOURCE_KINDS as Record<string, string>)[k] ?? '') : '');
const items = shallowRef<PendingItem[]>([]);
const loading = ref(true);
const failed = ref(false);
const retrying = ref<Set<string>>(new Set());
const retryingAll = ref(false);

async function load() {
  loading.value = true;
  failed.value = false;
  try {
    items.value = await accountingApi.pending();
  } catch (e) {
    failed.value = true;
    notifyError(e, 'No pudimos cargar los pendientes');
  } finally {
    loading.value = false;
  }
}
void load();

async function retry(p: PendingItem, quiet = false) {
  retrying.value = new Set([...retrying.value, p.id]);
  try {
    const r = await accountingApi.retry(p.id);
    if (!r?.status || r.status === 'POSTED' || r.status === 'SKIPPED') {
      items.value = items.value.filter((x) => x.id !== p.id);
      if (!quiet) toast.success(r?.status === 'SKIPPED' ? 'Ya no requiere asiento' : 'Contabilizado', r?.status === 'SKIPPED' ? (r.reason ?? undefined) : 'La operación quedó registrada.');
      return true;
    }
    items.value = items.value.map((x) => (x.id === p.id ? { ...x, reason: r.reason ?? x.reason, attempts: (x.attempts ?? 0) + 1 } : x));
    if (!quiet) toast.warning('Sigue pendiente', r.reason ?? 'Revisa el motivo: probablemente falta una regla o una cuenta.');
    return false;
  } catch (e) {
    if (!quiet) notifyError(e, 'No se pudo reintentar');
    return false;
  } finally {
    const s = new Set(retrying.value);
    s.delete(p.id);
    retrying.value = s;
  }
}
async function retryAll() {
  retryingAll.value = true;
  let ok = 0;
  for (const p of [...items.value]) if (await retry(p, true)) ok++;
  retryingAll.value = false;
  toast.info(`${ok} de ${ok + items.value.length} operaciones enviadas a contabilizar`);
  await load();
}

// ── Contabilizar documentos anteriores ──
const from = ref(store.settings?.startDate?.slice(0, 10) ?? firstDayOfMonth());
const fromError = ref<string | null>(null);
const backfilling = ref(false);
async function backfill() {
  fromError.value = !/^\d{4}-\d{2}-\d{2}$/.test(from.value) ? 'Elige la fecha' : from.value > todayISO() ? 'La fecha no puede ser futura' : null;
  if (fromError.value) return;
  const ok = await confirm({
    title: 'Contabilizar documentos anteriores',
    description: `Registramos las ventas, pagos y movimientos de inventario desde el ${from.value} que aún no estén contabilizados. Lo ya contabilizado no se duplica. Los meses cerrados se saltan.`,
    confirmLabel: 'Contabilizar',
  });
  if (!ok) return;
  backfilling.value = true;
  try {
    const r = await accountingApi.backfill(from.value);
    toast.success(r.queued ? `${r.queued} documentos en cola` : 'No había documentos por contabilizar', r.queued ? 'Se procesan en segundo plano; vuelve en unos minutos.' : undefined);
  } catch (e) {
    notifyError(e, 'No se pudo iniciar la contabilización');
  } finally {
    backfilling.value = false;
  }
}
</script>

<template>
  <div class="space-y-6">
    <PageHeader title="Pendientes por contabilizar" description="Operaciones que no se pudieron registrar solas. No se pierden: corrige lo que dice el motivo y dale «Reintentar».">
      <template #actions>
        <HelpTip topic="pending" align="end" />
        <Button v-if="store.canManage && items.length > 1" variant="outline" :loading="retryingAll" @click="retryAll"><RotateCw class="h-4 w-4" /> Reintentar todos</Button>
      </template>
    </PageHeader>

    <Card :padded="false">
      <div v-if="loading && !items.length" class="space-y-2 p-4"><Skeleton v-for="i in 4" :key="i" class="h-14" /></div>
      <p v-else-if="failed" class="p-5 text-sm text-fg-muted">No pudimos cargar los pendientes. <Button variant="link" size="sm" @click="load">Reintentar</Button></p>
      <EmptyState v-else-if="!items.length" :icon="CheckCircle2" title="No tienes nada pendiente" description="Nada quedó trabado: lo que se ha registrado hasta ahora se contabilizó sin problemas." />
      <ul v-else class="divide-y divide-border" aria-live="polite">
        <li v-for="p in items" :key="p.id" class="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium text-fg">
              {{ p.label || [kindLabel(p.kind), sourceLabel(p.sourceType)].filter(Boolean).join(' · ') }}
              <RouterLink v-if="sourceRoute(p.sourceType, p.sourceId)" :to="sourceRoute(p.sourceType, p.sourceId)!" class="ml-1 inline-flex items-center gap-0.5 text-xs font-normal text-primary hover:underline">
                Ver documento <ExternalLink class="h-3 w-3" aria-hidden="true" />
              </RouterLink>
            </p>
            <p class="mt-0.5 text-sm text-fg">{{ p.reason || 'Aún no se ha procesado. Dale «Reintentar».' }}</p>
            <p class="text-xs text-fg-muted">{{ p.sourceDate ? `Fecha del documento: ${formatDate(`${p.sourceDate}T12:00:00`)}` : '' }}{{ p.updatedAt ? ` · Último intento: ${formatDateTime(p.updatedAt)}` : '' }}{{ p.attempts ? ` · ${p.attempts} intento(s)` : '' }}</p>
          </div>
          <div v-if="store.canManage" class="flex gap-2">
            <Button variant="ghost" size="sm" :to="{ name: 'accounting-rules' }">Revisar reglas</Button>
            <Button variant="outline" size="sm" :loading="retrying.has(p.id)" @click="retry(p)"><RotateCw class="h-3.5 w-3.5" /> Reintentar</Button>
          </div>
        </li>
      </ul>
    </Card>

    <Card v-if="store.canManage" title="Contabilizar documentos anteriores" description="Si empezaste a usar la contabilidad hace poco, registra aquí las ventas y movimientos de antes. Es seguro repetirlo: nada se duplica.">
      <Alert v-if="!store.configured" variant="info" class="mb-4">Primero configura la contabilidad desde Inicio.</Alert>
      <form class="flex flex-col gap-3 sm:flex-row sm:items-end" novalidate @submit.prevent="backfill">
        <FormField label="Contabilizar documentos anteriores desde…" for="acc-backfill-from" :error="fromError">
          <Input id="acc-backfill-from" v-model="from" type="date" :max="todayISO()" class="w-48" :invalid="!!fromError" />
        </FormField>
        <Button type="submit" :loading="backfilling" :disabled="!store.configured" :class="fromError ? 'sm:mb-5' : ''"><History class="h-4 w-4" /> Contabilizar</Button>
      </form>
    </Card>
  </div>
</template>
