<script setup lang="ts">
import { formatCOP, ID_TYPES, SUPPORT_DOCUMENT_INFO, SUPPORT_SUPPLIER_RESIDENCY, TAX_CODES, type IdType, type TaxCode } from '@vendeya/shared';
import { ArrowRight, Plus, Trash2 } from 'lucide-vue-next';
import { computed, onMounted, reactive, ref, shallowRef } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import PlanLock from '@/components/PlanLock.vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { idempotencyKey } from '@/lib/download';
import { toast } from '@/stores/toast';
import { computeDv } from '@/modules/accounting/api';
import { friendlyError, isInt, purchasesApi, supportDocsApi, toCents, todayISO, type SupportDocumentInput } from '../api';
import SupplierPicker from '../components/SupplierPicker.vue';
import { usePurchasesStore } from '../store';

/** Nuevo documento soporte: a quién le compraste, qué y cuánto. Los valores se escriben en pesos (se envían en centavos). */
const store = usePurchasesStore();
const route = useRoute();
const router = useRouter();
const readiness = shallowRef<{ ready: boolean; issues: string[] } | null>(null);
const purchaseId = typeof route.query.compra === 'string' ? route.query.compra : null;
const key = idempotencyKey();

type Line = { key: number; description: string; quantity: number | null; unitPrice: number | null; taxCode: TaxCode };
let seq = 0;
const newLine = (): Line => ({ key: ++seq, description: '', quantity: 1, unitPrice: null, taxCode: 'EXCLUIDO' });
const form = reactive({
  mode: 'registered' as 'registered' | 'manual',
  thirdPartyId: null as string | null,
  supplierLabel: null as string | null,
  supplier: { personType: 'NATURAL' as 'NATURAL' | 'JURIDICA', idType: 'CC' as IdType, idNumber: '', name: '', address: '', cityCode: '', email: '', phone: '', residency: 'RESIDENT' as 'RESIDENT' | 'NON_RESIDENT' },
  lines: [newLine()] as Line[],
  purchaseDate: todayISO(),
  paymentMeans: 'CASH' as SupportDocumentInput['paymentMeans'],
  dueDate: '',
  notes: '',
});
const errors = ref<Record<string, string>>({});
const serverError = ref<string | null>(null);
const saving = ref(false);

onMounted(async () => {
  if (!store.hasEInvoicing) return;
  readiness.value = await supportDocsApi.readiness().catch(() => null);
  if (!purchaseId) return;
  try {
    const inv = await purchasesApi.invoice(purchaseId);
    if (inv.supplier) {
      form.thirdPartyId = inv.supplier.id;
      form.supplierLabel = inv.supplier.name;
    }
    form.purchaseDate = inv.issueDate <= todayISO() ? inv.issueDate : todayISO();
    form.lines = inv.lines.map((l) => {
      const code: TaxCode = l.taxCode === 'EXENTO' ? 'IVA_0' : l.taxCode && l.taxCode in TAX_CODES ? (l.taxCode as TaxCode) : 'EXCLUIDO';
      const rate = TAX_CODES[code].rate;
      return { key: ++seq, description: (l.description ?? 'Compra').slice(0, 300), quantity: l.quantity, unitPrice: Math.round(((l.unitCost ?? 0) * (100 + rate)) / 100), taxCode: code };
    });
  } catch (e) {
    serverError.value = friendlyError(e, 'No pudimos cargar la compra');
  }
});

const idOptions = (Object.keys(ID_TYPES) as IdType[]).map((k) => ({ value: k, label: ID_TYPES[k].label }));
const taxOptions = (Object.keys(TAX_CODES) as TaxCode[]).map((k) => ({ value: k, label: TAX_CODES[k].label }));
const meansOptions = [
  { value: 'CASH' as const, label: 'Efectivo' },
  { value: 'TRANSFER' as const, label: 'Transferencia' },
  { value: 'CARD' as const, label: 'Tarjeta' },
  { value: 'CREDIT' as const, label: 'A crédito' },
];
const residencyOptions = Object.entries(SUPPORT_SUPPLIER_RESIDENCY).map(([value, label]) => ({ value: value as 'RESIDENT' | 'NON_RESIDENT', label }));
const dv = computed(() => computeDv(form.supplier.idType, form.supplier.idNumber));
const total = computed(() => form.lines.reduce((s, l) => s + (isInt(l.quantity) && isInt(l.unitPrice) ? l.quantity * l.unitPrice : 0), 0));
const needsResolution = computed(() => readiness.value?.issues.some((i) => /resoluci/i.test(i)) ?? false);

function build(): SupportDocumentInput | null {
  const e: Record<string, string> = {};
  if (form.mode === 'registered' && !form.thirdPartyId) e.supplier = 'Elige el proveedor';
  if (form.mode === 'manual') {
    if (!/^[0-9A-Za-z-]{3,20}$/.test(form.supplier.idNumber.trim())) e.idNumber = 'Número de documento inválido';
    if (form.supplier.name.trim().length < 2) e.name = 'Escribe el nombre';
    if (form.supplier.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.supplier.email)) e.email = 'Correo no válido';
    if (form.supplier.cityCode && !/^\d{5}$/.test(form.supplier.cityCode)) e.cityCode = 'El código DANE tiene 5 dígitos';
  }
  form.lines.forEach((l, i) => {
    if (!l.description.trim()) e[`line-${i}`] = 'Escribe qué compraste';
    else if (!isInt(l.quantity) || l.quantity < 1) e[`line-${i}`] = 'Cantidad en unidades enteras';
    else if (!isInt(l.unitPrice) || l.unitPrice <= 0) e[`line-${i}`] = 'Escribe el precio en pesos enteros';
  });
  if (form.purchaseDate > todayISO()) e.purchaseDate = 'La fecha de la compra no puede ser futura';
  if (form.paymentMeans === 'CREDIT' && !form.dueDate) e.dueDate = 'Elige la fecha de pago';
  errors.value = e;
  if (Object.keys(e).length) return null;
  const b: SupportDocumentInput = {
    lines: form.lines.map((l) => ({ description: l.description.trim(), quantity: Number(l.quantity), unitPrice: toCents(Number(l.unitPrice)), taxCode: l.taxCode })),
    purchaseDate: form.purchaseDate,
    paymentMeans: form.paymentMeans,
  };
  if (form.mode === 'registered') b.thirdPartyId = form.thirdPartyId!;
  else {
    const s = form.supplier;
    b.supplier = { personType: s.personType, idType: s.idType, idNumber: s.idNumber.trim(), name: s.name.trim(), residency: s.residency };
    if (s.idType === 'NIT' && dv.value !== null) b.supplier.dv = dv.value;
    if (s.address.trim()) b.supplier.address = s.address.trim();
    if (s.cityCode.trim()) b.supplier.cityCode = s.cityCode.trim();
    if (s.email.trim()) b.supplier.email = s.email.trim();
    if (s.phone.trim()) b.supplier.phone = s.phone.trim();
  }
  if (form.paymentMeans === 'CREDIT') b.dueDate = form.dueDate;
  if (form.notes.trim()) b.notes = form.notes.trim();
  if (purchaseId) b.purchaseInvoiceId = purchaseId;
  return b;
}

async function submit() {
  serverError.value = null;
  const b = build();
  if (!b) return;
  saving.value = true;
  try {
    const d = await supportDocsApi.create(b, key);
    toast.success('Documento soporte enviado a la DIAN', d.fullNumber ?? undefined);
    for (const w of d.warnings ?? []) toast.warning(w);
    await router.push({ name: 'purchases-support-docs' });
  } catch (e) {
    serverError.value = friendlyError(e, 'No se pudo emitir el documento soporte');
  } finally {
    saving.value = false;
  }
}

defineExpose({ form, build });
</script>

<template>
  <div class="max-w-3xl">
    <PageHeader title="Nuevo documento soporte" :description="SUPPORT_DOCUMENT_INFO.explanation" :back="{ name: 'purchases-support-docs' }" back-label="Documento soporte" />
    <PlanLock v-if="!store.hasEInvoicing" feature="eInvoicing" />
    <form v-else class="space-y-6" novalidate @submit.prevent="submit">
      <Alert v-if="readiness && !readiness.ready" variant="warning" title="Antes de emitir te falta" data-testid="ds-form-readiness">
        <ul class="list-disc pl-5"><li v-for="i in readiness.issues" :key="i">{{ i }}</li></ul>
        <RouterLink :to="{ name: needsResolution ? 'einvoicing-resolutions' : 'einvoicing-enablement' }" class="mt-2 inline-flex items-center gap-1 font-medium text-primary hover:underline">
          {{ needsResolution ? 'Ir a Facturación › Resoluciones (tipo «Documento soporte»)' : 'Completar la facturación electrónica' }} <ArrowRight class="h-3.5 w-3.5" aria-hidden="true" />
        </RouterLink>
      </Alert>

      <Card title="¿A quién le compraste?">
        <div class="mb-4 inline-flex rounded-lg border border-border p-0.5" role="radiogroup" aria-label="Proveedor">
          <button type="button" role="radio" :aria-checked="form.mode === 'registered'" :class="['rounded-md px-3 py-1 text-sm', form.mode === 'registered' ? 'bg-primary text-primary-fg' : 'text-fg-muted']" @click="form.mode = 'registered'">Proveedor registrado</button>
          <button type="button" role="radio" :aria-checked="form.mode === 'manual'" :class="['rounded-md px-3 py-1 text-sm', form.mode === 'manual' ? 'bg-primary text-primary-fg' : 'text-fg-muted']" @click="form.mode = 'manual'">Escribir los datos</button>
        </div>
        <FormField v-if="form.mode === 'registered'" label="Proveedor" for="ds-supplier" :error="errors.supplier" required>
          <SupplierPicker id="ds-supplier" v-model="form.thirdPartyId" :selected-label="form.supplierLabel" :invalid="!!errors.supplier" />
        </FormField>
        <div v-else class="grid gap-4 sm:grid-cols-2">
          <FormField label="Tipo de documento" for="ds-idtype"><Select id="ds-idtype" v-model="form.supplier.idType" :options="idOptions" /></FormField>
          <FormField label="Número" for="ds-idnumber" :error="errors.idNumber" required :hint="form.supplier.idType === 'NIT' && dv !== null ? `DV: ${dv}` : undefined"><Input id="ds-idnumber" v-model="form.supplier.idNumber" maxlength="20" /></FormField>
          <FormField label="Nombre" for="ds-name" :error="errors.name" required class="sm:col-span-2"><Input id="ds-name" v-model="form.supplier.name" maxlength="200" /></FormField>
          <FormField label="Residencia" for="ds-res"><Select id="ds-res" v-model="form.supplier.residency" :options="residencyOptions" /></FormField>
          <FormField label="Municipio (código DANE)" for="ds-city" :error="errors.cityCode" optional><Input id="ds-city" v-model="form.supplier.cityCode" maxlength="5" inputmode="numeric" /></FormField>
          <FormField label="Dirección" for="ds-addr" optional><Input id="ds-addr" v-model="form.supplier.address" maxlength="200" /></FormField>
          <FormField label="Correo" for="ds-email" :error="errors.email" optional><Input id="ds-email" v-model="form.supplier.email" type="email" maxlength="200" /></FormField>
        </div>
      </Card>

      <Card title="¿Qué compraste?" description="Precio por unidad en pesos. Lo normal es «Excluido de IVA».">
        <ul class="space-y-3">
          <li v-for="(l, i) in form.lines" :key="l.key" class="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-[minmax(0,1fr)_5rem_9rem_10rem_auto] sm:items-end">
            <FormField label="Descripción" :for="`ds-l-d-${l.key}`"><Input :id="`ds-l-d-${l.key}`" v-model="l.description" maxlength="300" /></FormField>
            <FormField label="Cantidad" :for="`ds-l-q-${l.key}`"><Input :id="`ds-l-q-${l.key}`" v-model="l.quantity" type="number" min="1" step="1" /></FormField>
            <FormField label="Precio unitario" :for="`ds-l-p-${l.key}`"><Input :id="`ds-l-p-${l.key}`" v-model="l.unitPrice" type="number" min="1" step="1" prefix="$" /></FormField>
            <FormField label="Impuesto" :for="`ds-l-t-${l.key}`"><Select :id="`ds-l-t-${l.key}`" v-model="l.taxCode" :options="taxOptions" /></FormField>
            <Button variant="ghost" size="icon" :aria-label="`Quitar la línea ${i + 1}`" :disabled="form.lines.length === 1" @click="form.lines.splice(i, 1)"><Trash2 class="h-4 w-4" /></Button>
            <p v-if="errors[`line-${i}`]" class="text-xs text-danger sm:col-span-5" role="alert">{{ errors[`line-${i}`] }}</p>
          </li>
        </ul>
        <Button variant="outline" size="sm" class="mt-3" @click="form.lines.push(newLine())"><Plus class="h-4 w-4" /> Agregar línea</Button>
        <p class="mt-3 text-right text-sm">Total: <strong class="tabular-nums">{{ formatCOP(total) }}</strong></p>
      </Card>

      <Card>
        <div class="grid gap-4 sm:grid-cols-3">
          <FormField label="Fecha de la compra" for="ds-date" :error="errors.purchaseDate"><Input id="ds-date" v-model="form.purchaseDate" type="date" :max="todayISO()" /></FormField>
          <FormField label="Forma de pago" for="ds-means"><Select id="ds-means" v-model="form.paymentMeans" :options="meansOptions" /></FormField>
          <FormField v-if="form.paymentMeans === 'CREDIT'" label="Fecha de pago" for="ds-due" :error="errors.dueDate" required><Input id="ds-due" v-model="form.dueDate" type="date" :min="form.purchaseDate" /></FormField>
        </div>
        <FormField label="Notas" for="ds-notes" optional class="mt-4"><Textarea id="ds-notes" v-model="form.notes" :rows="2" maxlength="500" /></FormField>
        <p v-if="purchaseId" class="mt-3 text-xs text-fg-muted">Quedará vinculado a la compra.</p>
      </Card>

      <p v-if="serverError" class="rounded-lg bg-danger/5 p-3 text-sm text-danger" role="alert" aria-live="assertive">{{ serverError }}</p>
      <div class="flex justify-end">
        <Button type="submit" size="lg" :loading="saving" :disabled="!store.canManage" data-testid="ds-submit">Emitir documento soporte</Button>
      </div>
    </form>
  </div>
</template>
