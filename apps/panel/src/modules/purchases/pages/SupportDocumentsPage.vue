<script setup lang="ts">
import { formatCOP, SUPPORT_ADJUSTMENT_REASONS, SUPPORT_DOCUMENT_INFO, type SupportAdjustmentReason } from '@vendeya/shared';
import { ArrowRight, FileCheck2, FileCode2, FileText, Plus, RotateCw, SquarePen } from 'lucide-vue-next';
import { computed, onMounted, reactive, ref, shallowRef } from 'vue';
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
import Pagination from '@/components/ui/Pagination.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Table from '@/components/ui/Table.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { usePaged } from '@/composables/usePaged';
import { toast } from '@/stores/toast';
import { accountingDay } from '@/modules/accounting/api';
import { dianStatusVariant, friendlyError, fromCents, isInt, supportDocsApi, type SupportDocumentItem } from '../api';
import { usePurchasesStore } from '../store';

/** Documentos soporte (compras a quien no factura) y sus notas de ajuste: estado DIAN, PDF/XML y ajustes. */
const store = usePurchasesStore();
const readiness = shallowRef<{ ready: boolean; issues: string[] } | null>(null);
const list = usePaged(supportDocsApi.list, { type: '' }, { errorTitle: 'No pudimos cargar los documentos soporte', immediate: store.hasEInvoicing });

onMounted(async () => {
  if (!store.hasEInvoicing) return;
  readiness.value = await supportDocsApi.readiness().catch(() => null);
});
const needsResolution = computed(() => readiness.value?.issues.some((i) => /resoluci/i.test(i)) ?? false);
const typeOptions = [
  { value: '', label: 'Documentos y notas' },
  { value: 'SUPPORT_DOCUMENT', label: 'Documentos soporte' },
  { value: 'SUPPORT_ADJUSTMENT_NOTE', label: 'Notas de ajuste' },
];

async function openFile(d: SupportDocumentItem, kind: 'pdf' | 'xml') {
  try {
    const r = await supportDocsApi.fileUrl(d.id, kind);
    window.open(r.url, '_blank', 'noopener');
  } catch (e) {
    toast.error(friendlyError(e, 'El archivo aún no está listo'));
  }
}
async function retry(d: SupportDocumentItem) {
  try {
    await supportDocsApi.retry(d.id);
    toast.success('Reenviado a la DIAN');
    await list.load();
  } catch (e) {
    toast.error(friendlyError(e));
  }
}

// ── Nota de ajuste ──
const adj = shallowRef<SupportDocumentItem | null>(null);
const adjOpen = computed({ get: () => !!adj.value, set: (v: boolean) => !v && (adj.value = null) });
const adjForm = reactive({ reason: '1' as SupportAdjustmentReason, description: '', full: false });
const adjQty = ref<Record<number, number | null>>({});
const adjLines = shallowRef<{ lineNumber: number; description: string; quantity: number }[]>([]);
const adjError = ref<string | null>(null);
const saving = ref(false);
const reasonOptions = (Object.keys(SUPPORT_ADJUSTMENT_REASONS) as SupportAdjustmentReason[]).map((k) => ({ value: k, label: SUPPORT_ADJUSTMENT_REASONS[k] }));

async function openAdjust(d: SupportDocumentItem) {
  adj.value = d;
  Object.assign(adjForm, { reason: '1', description: '', full: false });
  adjQty.value = {};
  adjError.value = null;
  adjLines.value = [];
  try {
    const full = await supportDocsApi.get(d.id);
    adjLines.value = (full.lines ?? []).map((l, i) => ({ lineNumber: l.lineNumber ?? i + 1, description: l.description, quantity: l.quantity }));
  } catch {
    /* sin líneas: solo nota total */
  }
}
async function saveAdjust() {
  if (!adj.value) return;
  adjError.value = null;
  if (adjForm.description.trim().length < 3) return void (adjError.value = 'Describe el ajuste');
  const full = adjForm.full || adjForm.reason === '2';
  const lines = full ? undefined : adjLines.value.filter((l) => isInt(adjQty.value[l.lineNumber]) && adjQty.value[l.lineNumber]! > 0).map((l) => ({ lineNumber: l.lineNumber, quantity: adjQty.value[l.lineNumber]! }));
  if (!full && !lines?.length) return void (adjError.value = 'Indica las cantidades a ajustar o marca la nota como total');
  saving.value = true;
  try {
    await supportDocsApi.adjust(adj.value.id, { reason: adjForm.reason, description: adjForm.description.trim(), ...(full ? { full: true } : { lines }) });
    toast.success('Nota de ajuste enviada a la DIAN');
    adj.value = null;
    await list.load();
  } catch (e) {
    adjError.value = friendlyError(e, 'No se pudo crear la nota de ajuste');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div>
    <PageHeader title="Documento soporte" :description="SUPPORT_DOCUMENT_INFO.explanation">
      <template v-if="store.canManage && store.hasEInvoicing" #actions><Button :to="{ name: 'support-doc-new' }"><Plus class="h-4 w-4" /> Nuevo documento soporte</Button></template>
    </PageHeader>

    <PlanLock v-if="!store.hasEInvoicing" feature="eInvoicing" title="Documento soporte electrónico" description="Se transmite a la DIAN con tu facturación electrónica. Disponible en los planes Pro y Distribuidor." />
    <template v-else>
      <Alert v-if="readiness && !readiness.ready" variant="warning" class="mb-4" title="Aún no puedes emitir documentos soporte" data-testid="ds-readiness">
        <ul class="list-disc pl-5"><li v-for="i in readiness.issues" :key="i">{{ i }}</li></ul>
        <RouterLink :to="{ name: needsResolution ? 'einvoicing-resolutions' : 'einvoicing-enablement' }" class="mt-2 inline-flex items-center gap-1 font-medium text-primary hover:underline">
          {{ needsResolution ? 'Registrar la resolución del documento soporte' : 'Completar la facturación electrónica' }} <ArrowRight class="h-3.5 w-3.5" aria-hidden="true" />
        </RouterLink>
      </Alert>

      <Card :padded="false">
        <div class="grid gap-2 border-b border-border p-4 sm:grid-cols-[minmax(0,1fr)_14rem]">
          <Input v-model="list.q.value" type="search" placeholder="Número o proveedor" aria-label="Buscar documentos" />
          <Select v-model="list.filters.type" :options="typeOptions" aria-label="Tipo" />
        </div>
        <div v-if="!list.loaded.value" class="space-y-2 p-4"><Skeleton v-for="i in 3" :key="i" class="h-12" /></div>
        <EmptyState v-else-if="!list.items.value.length" :icon="FileCheck2" title="Aún no hay documentos soporte" description="Créalo cuando le compres a alguien que no factura." />
        <template v-else>
          <Table caption="Documentos soporte" :class="list.loading.value && 'opacity-60'">
            <thead><tr><th>Número</th><th>Proveedor</th><th>Estado DIAN</th><th class="text-right">Valor</th><th><span class="sr-only">Acciones</span></th></tr></thead>
            <tbody>
              <tr v-for="d in list.items.value" :key="d.id">
                <td class="whitespace-nowrap font-medium">{{ d.fullNumber ?? 'En proceso' }}<span class="block text-xs font-normal text-fg-muted">{{ d.typeLabel }} · {{ accountingDay(d.issueDate ?? d.createdAt?.slice(0, 10)) }}</span></td>
                <td>{{ d.supplier?.name }}<span v-if="d.supplier?.idNumber" class="block text-xs text-fg-muted">{{ d.supplier.idType }} {{ d.supplier.idNumber }}</span></td>
                <td>
                  <Badge :variant="dianStatusVariant(d.status)">{{ d.statusLabel ?? d.status }}</Badge>
                  <span v-if="d.status === 'REJECTED' && d.lastErrorMessage" class="block max-w-xs text-xs text-danger">{{ d.lastErrorMessage }}</span>
                </td>
                <td class="text-right tabular-nums">{{ formatCOP(fromCents(d.payable)) }}</td>
                <td class="text-right">
                  <span class="inline-flex gap-1">
                    <Button variant="ghost" size="icon-sm" :aria-label="`PDF de ${d.fullNumber ?? 'documento'}`" :disabled="!d.cufe" @click="openFile(d, 'pdf')"><FileText class="h-4 w-4" /></Button>
                    <Button variant="ghost" size="icon-sm" :aria-label="`XML de ${d.fullNumber ?? 'documento'}`" :disabled="!d.cufe" @click="openFile(d, 'xml')"><FileCode2 class="h-4 w-4" /></Button>
                    <Button v-if="store.canManage && d.status === 'REJECTED'" variant="ghost" size="icon-sm" aria-label="Reintentar" @click="retry(d)"><RotateCw class="h-4 w-4" /></Button>
                    <Button v-if="store.canManage && d.type === 'SUPPORT_DOCUMENT' && d.status === 'ACCEPTED'" variant="ghost" size="sm" @click="openAdjust(d)"><SquarePen class="h-4 w-4" /> Nota de ajuste</Button>
                  </span>
                </td>
              </tr>
            </tbody>
          </Table>
          <div class="border-t border-border px-4"><Pagination v-model="list.page.value" :pages="list.pages.value" :total="list.total.value" :page-size="list.pageSize" /></div>
        </template>
      </Card>
    </template>

    <Dialog v-model:open="adjOpen" variant="sheet" size="lg" :title="`Nota de ajuste a ${adj?.fullNumber ?? ''}`" :description="SUPPORT_DOCUMENT_INFO.adjustmentExplanation">
      <form id="ds-adj" class="space-y-4" novalidate @submit.prevent="saveAdjust">
        <FormField label="Concepto" for="ds-adj-reason" required><Select id="ds-adj-reason" v-model="adjForm.reason" :options="reasonOptions" /></FormField>
        <FormField label="Descripción" for="ds-adj-desc" required><Textarea id="ds-adj-desc" v-model="adjForm.description" :rows="2" maxlength="500" /></FormField>
        <label v-if="adjForm.reason !== '2'" class="flex items-center gap-2 text-sm"><Checkbox id="ds-adj-full" v-model="adjForm.full" /> Ajustar todo el documento</label>
        <ul v-if="!adjForm.full && adjForm.reason !== '2' && adjLines.length" class="divide-y divide-border rounded-lg border border-border">
          <li v-for="l in adjLines" :key="l.lineNumber" class="grid grid-cols-[minmax(0,1fr)_7rem] items-center gap-2 p-3 text-sm">
            <label :for="`ds-adj-l-${l.lineNumber}`">{{ l.description }} <span class="block text-xs text-fg-muted">Cantidad: {{ l.quantity }}</span></label>
            <Input :id="`ds-adj-l-${l.lineNumber}`" v-model="adjQty[l.lineNumber]" type="number" min="1" :max="l.quantity" step="1" />
          </li>
        </ul>
        <p v-if="adjError" class="rounded-lg bg-danger/5 p-3 text-sm text-danger" role="alert">{{ adjError }}</p>
      </form>
      <template #footer>
        <Button variant="ghost" @click="adj = null">Cancelar</Button>
        <Button type="submit" form="ds-adj" :loading="saving">Enviar nota de ajuste</Button>
      </template>
    </Dialog>
  </div>
</template>
