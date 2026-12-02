<script setup lang="ts">
import { formatCOP, formatDateTime } from '@vendeya/shared';
import { CheckCircle2, ExternalLink, FileUp, Paperclip, Pencil, Trash2, Undo2 } from 'lucide-vue-next';
import { computed, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Dialog from '@/components/ui/Dialog.vue';
import FormField from '@/components/ui/FormField.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Table from '@/components/ui/Table.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { confirm } from '@/composables/useConfirm';
import { openFile } from '@/lib/download';
import { toApiError } from '@/lib/errors';
import { notifyError } from '@/lib/notify';
import { toast } from '@/stores/toast';
import { accountingApi, accountingDay, lineAccount, sourceLabel, sourceRoute, sumDebitCredit, voucherNumber, type Voucher, type VoucherLine } from '../api';
import { VOUCHER_STATUS, voucherStatusLabel, voucherTypeLabel, type VoucherStatus } from '../labels';
import { useAccountingStore } from '../store';

const route = useRoute();
const router = useRouter();
const store = useAccountingStore();
const v = shallowRef<Voucher | null>(null);
const error = ref<string | null>(null);
const busy = ref<'' | 'post' | 'delete' | 'reverse' | 'upload'>('');
const reverseOpen = ref(false);
const reason = ref('');
const reasonError = ref<string | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);

async function load() {
  error.value = null;
  try {
    v.value = await accountingApi.voucher(String(route.params.id));
  } catch (e) {
    error.value = toApiError(e).message || 'No encontramos este movimiento.';
  }
}
watch(() => route.params.id, (id) => id && void load(), { immediate: true });

const lines = computed<VoucherLine[]>(() => v.value?.lines ?? []);
const totals = computed(() => sumDebitCredit(lines.value));
const isDraft = computed(() => v.value?.status === 'DRAFT');
const isPosted = computed(() => v.value?.status === 'POSTED');
const src = computed(() => (v.value?.source ? sourceRoute(v.value.source.type, v.value.source.id) : null));
const srcLabel = computed(() => v.value?.source?.label || sourceLabel(v.value?.source?.type));
const acc = (l: VoucherLine) => lineAccount(l) ?? store.accountById.get(l.accountId) ?? null;
const accLabel = (l: VoucherLine) => (acc(l) ? store.label(acc(l)) : l.accountId);
const accHint = (l: VoucherLine) => (acc(l) ? store.hint(acc(l)) : '');
const variant = (s: string) => VOUCHER_STATUS[s as VoucherStatus]?.variant ?? 'default';

async function post() {
  if (!v.value) return;
  busy.value = 'post';
  try {
    v.value = await accountingApi.postVoucher(v.value.id);
    toast.success('Movimiento contabilizado', `Quedó con el número ${voucherNumber(v.value)}.`);
  } catch (e) {
    notifyError(e, 'No se pudo contabilizar');
  } finally {
    busy.value = '';
  }
}

async function remove() {
  if (!v.value || !(await confirm({ title: '¿Eliminar este borrador?', description: 'Es un borrador: no afecta tu contabilidad. Esta acción no se puede deshacer.', confirmLabel: 'Eliminar', danger: true }))) return;
  busy.value = 'delete';
  try {
    await accountingApi.deleteVoucher(v.value.id);
    toast.success('Borrador eliminado');
    void router.replace({ name: 'accounting-vouchers' });
  } catch (e) {
    notifyError(e, 'No se pudo eliminar el borrador');
  } finally {
    busy.value = '';
  }
}

async function reverse() {
  const r = reason.value.trim();
  reasonError.value = r.length < 5 ? 'Cuéntanos el motivo (mínimo 5 caracteres)' : r.length > 300 ? 'Máximo 300 caracteres' : null;
  if (reasonError.value || !v.value) return;
  busy.value = 'reverse';
  try {
    const rev = await accountingApi.reverseVoucher(v.value.id, r);
    reverseOpen.value = false;
    reason.value = '';
    toast.success('Movimiento reversado', 'Creamos un movimiento con los valores invertidos.');
    void router.push({ name: 'accounting-voucher', params: { id: rev.id } });
  } catch (e) {
    notifyError(e, 'No se pudo reversar');
  } finally {
    busy.value = '';
  }
}

/** Los soportes del API requieren sesión: se abren con el token (blob); los externos (URL firmada) directo. */
function openAttachment(url: string) {
  if (url.startsWith('/api/')) void openFile(url.slice(4)).catch((e) => notifyError(e, 'No se pudo abrir el soporte'));
  else if (/^https?:\/\//.test(url)) window.open(url, '_blank', 'noopener');
}

const MAX_MB = 5;
async function upload(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file || !v.value) return;
  if (file.size > MAX_MB * 1024 * 1024) return void toast.error(`El archivo pesa más de ${MAX_MB} MB`);
  busy.value = 'upload';
  try {
    v.value = await accountingApi.attach(v.value.id, file);
    toast.success('Soporte adjuntado');
  } catch (err) {
    notifyError(err, 'No se pudo adjuntar el archivo');
  } finally {
    busy.value = '';
  }
}
</script>

<template>
  <div>
    <Alert v-if="error" variant="warning" title="No pudimos abrir el movimiento">
      {{ error }} <RouterLink :to="{ name: 'accounting-vouchers' }" class="ml-1 font-medium text-primary hover:underline">Volver a la lista</RouterLink>
    </Alert>
    <div v-else-if="!v" class="space-y-3"><Skeleton class="h-8 w-64" /><Skeleton class="h-48" /></div>
    <template v-else>
      <PageHeader
        :title="`${voucherTypeLabel(v.type, store.accountantMode)} ${voucherNumber(v)}`"
        :description="v.description || undefined"
        :back="{ name: 'accounting-vouchers' }"
        :back-label="store.accountantMode ? 'Comprobantes' : 'Movimientos contables'"
      >
        <template v-if="store.canManage" #actions>
          <template v-if="isDraft">
            <Button variant="ghost" :loading="busy === 'delete'" @click="remove"><Trash2 class="h-4 w-4" /> Eliminar</Button>
            <Button variant="outline" :to="{ name: 'accounting-voucher-edit', params: { id: v.id } }"><Pencil class="h-4 w-4" /> Editar</Button>
            <Button :loading="busy === 'post'" :disabled="totals.debit !== totals.credit || totals.debit === 0" @click="post"><CheckCircle2 class="h-4 w-4" /> Contabilizar</Button>
          </template>
          <Button v-else-if="isPosted && !v.reversedById" variant="outline" @click="reverseOpen = true"><Undo2 class="h-4 w-4" /> Reversar</Button>
        </template>
      </PageHeader>

      <div class="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <Badge :variant="variant(v.status)" dot>{{ voucherStatusLabel(v.status) }}</Badge>
        <span class="text-fg-muted">Fecha: <span class="text-fg">{{ accountingDay(v.date) }}</span></span>
        <span v-if="v.source" class="text-fg-muted">
          Origen:
          <RouterLink v-if="src" :to="src" class="inline-flex items-center gap-1 font-medium text-primary hover:underline">{{ srcLabel }} <ExternalLink class="h-3.5 w-3.5" aria-hidden="true" /></RouterLink>
          <span v-else class="text-fg">{{ srcLabel }} (automático)</span>
        </span>
        <span v-else class="text-fg-muted">Origen: <span class="text-fg">Registro manual</span></span>
      </div>

      <div class="mb-4 space-y-2">
        <Alert v-if="v.reversedById" variant="warning" title="Este movimiento fue reversado">
          {{ v.reverseReason ? `Motivo: ${v.reverseReason}.` : '' }}
          <RouterLink :to="{ name: 'accounting-voucher', params: { id: v.reversedById } }" class="ml-1 font-medium text-primary hover:underline">Ver el reverso {{ v.reversedByNumber ?? '' }}</RouterLink>
        </Alert>
        <Alert v-if="v.reversalOfId" variant="info" title="Este movimiento reversa otro">
          {{ v.reverseReason ? `Motivo: ${v.reverseReason}.` : '' }}
          <RouterLink :to="{ name: 'accounting-voucher', params: { id: v.reversalOfId } }" class="ml-1 font-medium text-primary hover:underline">Ver el original {{ v.reversalOfNumber ?? '' }}</RouterLink>
        </Alert>
        <Alert v-if="isDraft" variant="info">Es un borrador: todavía no afecta tu contabilidad. Revísalo y dale «Contabilizar».</Alert>
      </div>

      <Card :padded="false" title="Detalle" :description="store.accountantMode ? undefined : 'Débito: a dónde llega el valor · Crédito: de dónde sale.'">
        <Table caption="Líneas del movimiento" class="mt-3">
          <thead>
            <tr>
              <th>Cuenta</th>
              <th class="hidden md:table-cell">Tercero</th>
              <th class="hidden lg:table-cell">Centro de costo</th>
              <th class="text-right">Débito</th>
              <th class="text-right">Crédito</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(l, i) in lines" :key="l.id ?? i">
              <td>
                <p class="font-medium">{{ accLabel(l) }}</p>
                <p v-if="accHint(l)" class="text-xs text-fg-muted">{{ accHint(l) }}</p>
                <p v-if="l.description" class="text-xs text-fg-muted">{{ l.description }}</p>
                <p class="text-xs text-fg-muted md:hidden">{{ l.thirdPartyName }}</p>
              </td>
              <td class="hidden md:table-cell">{{ l.thirdPartyName ?? '—' }}<span v-if="l.thirdPartyDocument" class="block text-xs text-fg-muted">{{ l.thirdPartyDocument }}</span></td>
              <td class="hidden lg:table-cell">{{ l.costCenterName ?? '—' }}</td>
              <td class="text-right tabular-nums">{{ l.debit ? formatCOP(l.debit) : '' }}</td>
              <td class="text-right tabular-nums">{{ l.credit ? formatCOP(l.credit) : '' }}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr class="font-semibold">
              <td class="px-4 py-3">Totales</td>
              <td class="hidden md:table-cell" />
              <td class="hidden lg:table-cell" />
              <td class="px-4 py-3 text-right tabular-nums">{{ formatCOP(totals.debit) }}</td>
              <td class="px-4 py-3 text-right tabular-nums">{{ formatCOP(totals.credit) }}</td>
            </tr>
          </tfoot>
        </Table>
      </Card>

      <Card class="mt-6" title="Soportes" description="Facturas de compra, recibos o fotos que respaldan este movimiento (PDF o imagen, hasta 5 MB; máximo 10).">
        <template v-if="store.canManage" #actions>
          <input ref="fileInput" type="file" class="sr-only" accept="application/pdf,image/*" aria-label="Elegir soporte" @change="upload" />
          <Button variant="outline" size="sm" :loading="busy === 'upload'" @click="fileInput?.click()"><FileUp class="h-4 w-4" /> Adjuntar</Button>
        </template>
        <ul v-if="v.attachments?.length" class="space-y-2">
          <li v-for="(a, i) in v.attachments" :key="a.key ?? i" class="flex items-center gap-2 text-sm">
            <Paperclip class="h-4 w-4 text-fg-muted" aria-hidden="true" />
            <button v-if="a.url" type="button" class="text-primary hover:underline" @click="openAttachment(a.url)">{{ a.name || 'Soporte' }}</button>
            <span v-else>{{ a.name || 'Soporte' }}</span>
          </li>
        </ul>
        <p v-else class="text-sm text-fg-muted">Sin soportes adjuntos.</p>
      </Card>

      <p v-if="v.createdAt" class="mt-4 text-xs text-fg-muted">Creado el {{ formatDateTime(v.createdAt) }}</p>

      <Dialog v-model:open="reverseOpen" title="Reversar movimiento" description="Creamos un movimiento nuevo con los mismos valores invertidos. El original no se borra: así queda el rastro.">
        <form id="acc-reverse-form" novalidate @submit.prevent="reverse">
          <FormField label="Motivo" for="acc-reverse-reason" :error="reasonError" required hint="Ej.: la venta se registró dos veces.">
            <Textarea id="acc-reverse-reason" v-model="reason" :rows="3" maxlength="300" :invalid="!!reasonError" />
          </FormField>
        </form>
        <template #footer>
          <Button variant="ghost" @click="reverseOpen = false">Cancelar</Button>
          <Button type="submit" form="acc-reverse-form" variant="danger" :loading="busy === 'reverse'"><Undo2 class="h-4 w-4" /> Reversar</Button>
        </template>
      </Dialog>
    </template>
  </div>
</template>
