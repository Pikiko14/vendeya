<script setup lang="ts">
import { FISCAL_RESPONSIBILITIES, ID_TYPES } from '@vendeya/shared';
import { ReceiptText } from 'lucide-vue-next';
import { onMounted, ref } from 'vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { toApiError } from '@/lib/errors';
import { notifyError } from '@/lib/notify';
import { toast } from '@/stores/toast';
import { daneCityName, einvoicingApi, type PartyView } from '../api';
import { draftFromParty, formatIdNumber, validateDraft, type FiscalDraft } from '../fiscal';
import FiscalPartyForm from './FiscalPartyForm.vue';

/** "Datos de facturación" en la ficha del cliente (GET/PUT /einvoicing/customers/:id/fiscal). */
const props = defineProps<{ customerId: string; customerName: string; email?: string | null; phone?: string | null; canEdit: boolean }>();

const party = ref<PartyView | null>(null);
const loading = ref(true);
const failed = ref(false);
const editing = ref(false);
const draft = ref<FiscalDraft>(draftFromParty(null));
const errors = ref<Record<string, string>>({});
const saving = ref(false);

async function load() {
  loading.value = true;
  failed.value = false;
  try {
    party.value = await einvoicingApi.customerFiscal(props.customerId);
  } catch (e) {
    // 404 = aún no tiene datos fiscales.
    if (toApiError(e).status !== 404) failed.value = true;
    party.value = null;
  } finally {
    loading.value = false;
  }
}
onMounted(load);

function edit() {
  draft.value = draftFromParty(party.value, { name: props.customerName, email: props.email ?? '', phone: props.phone?.replace(/^57/, '') ?? '' });
  errors.value = {};
  editing.value = true;
}

async function save() {
  const r = validateDraft(draft.value);
  if (!r.ok) {
    errors.value = r.errors;
    return toast.error('Revisa los datos de facturación');
  }
  saving.value = true;
  try {
    await einvoicingApi.saveCustomerFiscal(props.customerId, r.data);
    party.value = r.data;
    editing.value = false;
    toast.success('Datos de facturación guardados');
  } catch (e) {
    notifyError(e, 'No se pudieron guardar los datos de facturación');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Card title="Datos de facturación" description="Para emitirle facturas electrónicas a su nombre.">
    <template #actions>
      <Button variant="ghost" size="sm" :to="{ name: 'einvoicing', query: { customerId, customer: customerName } }"><ReceiptText class="h-4 w-4" /> Facturas</Button>
    </template>
    <Skeleton v-if="loading" :lines="3" />
    <div v-else-if="failed" class="text-sm text-fg-muted">
      No pudimos consultar los datos de facturación.
      <Button variant="link" size="sm" @click="load">Reintentar</Button>
    </div>
    <template v-else-if="editing">
      <FiscalPartyForm v-model="draft" :errors="errors" mode="customer" />
      <div class="mt-4 flex justify-end gap-2">
        <Button variant="ghost" @click="editing = false">Cancelar</Button>
        <Button :loading="saving" @click="save">Guardar</Button>
      </div>
    </template>
    <template v-else-if="party">
      <dl class="space-y-1 text-sm">
        <div><dt class="sr-only">Nombre</dt><dd class="font-medium">{{ party.name }}</dd></div>
        <div><dt class="sr-only">Documento</dt><dd class="text-fg-muted">{{ party.idType ? ID_TYPES[party.idType].label : '' }} {{ formatIdNumber(party) }}</dd></div>
        <div v-if="party.email"><dt class="sr-only">Correo</dt><dd class="text-fg-muted">{{ party.email }}</dd></div>
        <div v-if="party.cityCode || party.address"><dt class="sr-only">Dirección</dt><dd class="text-fg-muted">{{ [party.address, daneCityName(party.cityCode) ?? party.cityCode].filter(Boolean).join(' · ') }}</dd></div>
        <div v-if="party.responsibilities?.length"><dt class="sr-only">Responsabilidades</dt><dd class="text-xs text-fg-muted">{{ party.responsibilities.map((r) => FISCAL_RESPONSIBILITIES[r]).join(', ') }}</dd></div>
      </dl>
      <Button v-if="canEdit" variant="outline" size="sm" class="mt-3" @click="edit">Editar</Button>
    </template>
    <div v-else class="text-sm text-fg-muted">
      Sin datos de facturación. Se facturará como consumidor final hasta que los completes.
      <Button v-if="canEdit" variant="outline" size="sm" class="mt-3 block" @click="edit">Agregar datos</Button>
    </div>
  </Card>
</template>
