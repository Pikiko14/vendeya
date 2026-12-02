<script setup lang="ts">
import { formatCOP, RECEIVED_STATUS_LABELS, RECEIVED_STATUSES } from '@vendeya/shared';
import { FileUp, Search } from 'lucide-vue-next';
import { ref, shallowRef } from 'vue';
import { useRouter } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import Input from '@/components/ui/Input.vue';
import Pagination from '@/components/ui/Pagination.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Table from '@/components/ui/Table.vue';
import { usePaged } from '@/composables/usePaged';
import { accountingDay } from '@/modules/accounting/api';
import { friendlyCode, friendlyError, receivedStatusVariant, receptionApi, type BulkUploadResult } from '../api';
import FileDrop from '../components/FileDrop.vue';
import { usePurchasesStore } from '../store';

/** Facturas electrónicas de proveedores: carga del XML o ZIP (uno o varios) y lista con su estado RADIAN. */
const store = usePurchasesStore();
const router = useRouter();
const uploading = ref(false);
const uploadError = ref<string | null>(null);
const bulk = shallowRef<BulkUploadResult | null>(null);
const list = usePaged((p) => receptionApi.list({ ...p, supplier: p.q, q: undefined }), { status: '', linked: '' }, { errorTitle: 'No pudimos cargar las facturas recibidas' });

const statusOptions = [{ value: '', label: 'Todos los estados' }, ...RECEIVED_STATUSES.map((s) => ({ value: s, label: RECEIVED_STATUS_LABELS[s] }))];
const linkedOptions = [
  { value: '', label: 'Registradas y pendientes' },
  { value: 'false', label: 'Pendientes de registrar' },
  { value: 'true', label: 'Ya registradas como compra' },
];

async function onFiles(files: File[]) {
  uploadError.value = null;
  bulk.value = null;
  uploading.value = true;
  try {
    if (files.length === 1) {
      const doc = await receptionApi.upload(files[0]!);
      await router.push({ name: 'purchases-received-detail', params: { id: doc.id }, query: doc.duplicate ? { duplicada: '1' } : {} });
      return;
    }
    bulk.value = await receptionApi.uploadBulk(files.slice(0, 10));
    await list.load();
  } catch (e) {
    uploadError.value = friendlyError(e, 'No pudimos leer el archivo');
  } finally {
    uploading.value = false;
  }
}

defineExpose({ onFiles });
</script>

<template>
  <div>
    <PageHeader title="Facturas electrónicas recibidas" description="Sube el XML o el ZIP que te envía el proveedor por correo. Leemos los datos, te sugerimos los productos y la registras como compra en un clic." />

    <Card v-if="store.canManage" class="mb-6">
      <FileDrop accept=".xml,.zip,text/xml,application/xml,application/zip,application/x-zip-compressed" multiple title="Arrastra aquí el XML o ZIP de la factura" hint="Uno o varios (hasta 10). El PDF que viene en el ZIP se ignora." :disabled="uploading" @files="onFiles" />
      <div aria-live="polite" class="mt-3 space-y-2">
        <p v-if="uploading" class="text-sm text-fg-muted">Leyendo la factura…</p>
        <Alert v-if="uploadError" variant="danger" title="No pudimos cargar la factura" data-testid="rcv-error">{{ uploadError }}</Alert>
        <Alert v-if="bulk" :variant="bulk.failed ? 'warning' : 'success'" :title="`${bulk.created} nuevas · ${bulk.existing} ya estaban · ${bulk.failed} con error`" data-testid="rcv-bulk">
          <ul class="mt-1 space-y-1 text-sm">
            <li v-for="r in bulk.results" :key="r.fileName">
              <strong>{{ r.fileName }}</strong>:
              <RouterLink v-if="r.document" :to="{ name: 'purchases-received-detail', params: { id: r.document.id } }" class="text-primary hover:underline">{{ r.document.supplier.name }} · {{ r.document.number }}</RouterLink>
              <span v-else class="text-danger">{{ friendlyCode(r.error?.code, r.error?.message ?? 'Error') }}</span>
            </li>
          </ul>
        </Alert>
      </div>
    </Card>

    <Card :padded="false">
      <div class="grid gap-2 border-b border-border p-4 sm:grid-cols-[minmax(0,1fr)_13rem_13rem]">
        <Input v-model="list.q.value" type="search" placeholder="NIT o nombre del proveedor" aria-label="Buscar proveedor">
          <template #leading><Search class="ml-3 h-4 w-4 text-fg-muted" aria-hidden="true" /></template>
        </Input>
        <Select v-model="list.filters.status" :options="statusOptions" aria-label="Estado" />
        <Select v-model="list.filters.linked" :options="linkedOptions" aria-label="Registro" />
      </div>
      <div v-if="!list.loaded.value" class="space-y-2 p-4"><Skeleton v-for="i in 4" :key="i" class="h-12" /></div>
      <EmptyState v-else-if="!list.items.value.length" :icon="FileUp" title="Aún no hay facturas recibidas" description="Sube el XML o ZIP de la factura del proveedor." />
      <template v-else>
        <Table caption="Facturas recibidas" :class="list.loading.value && 'opacity-60'">
          <thead>
            <tr>
              <th>Proveedor</th>
              <th>Número</th>
              <th class="hidden sm:table-cell">Fecha</th>
              <th>Estado</th>
              <th class="text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="d in list.items.value" :key="d.id">
              <td class="font-medium"><RouterLink :to="{ name: 'purchases-received-detail', params: { id: d.id } }" class="hover:underline">{{ d.supplier.name }}</RouterLink></td>
              <td class="whitespace-nowrap">{{ d.number }}</td>
              <td class="hidden whitespace-nowrap sm:table-cell">{{ accountingDay(d.issueDate) }}</td>
              <td>
                <span class="flex flex-wrap gap-1">
                  <Badge :variant="receivedStatusVariant(d.status)">{{ d.statusLabel }}</Badge>
                  <Badge :variant="d.linked ? 'success' : 'outline'">{{ d.linked ? 'Registrada' : 'Sin registrar' }}</Badge>
                </span>
              </td>
              <td class="text-right tabular-nums">{{ formatCOP(d.totals.total) }}</td>
            </tr>
          </tbody>
        </Table>
        <div class="border-t border-border px-4"><Pagination v-model="list.page.value" :pages="list.pages.value" :total="list.total.value" :page-size="list.pageSize" /></div>
      </template>
    </Card>
  </div>
</template>
