<script setup lang="ts">
import { DOCUMENT_TYPES, formatDate, NUMBERING_ALERT_USED_PCT, RESOLUTION_ALERT_DAYS, type EDocumentType } from '@vendeya/shared';
import { CheckCircle2, Hash, KeyRound, Plus } from 'lucide-vue-next';
import { computed, reactive, ref } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Dialog from '@/components/ui/Dialog.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { confirm } from '@/composables/useConfirm';
import { notifyError } from '@/lib/notify';
import { cn } from '@/lib/utils';
import { toast } from '@/stores/toast';
import { einvoicingApi, type Resolution } from '../api';
import { useEInvoicingStore } from '../store';
import { resolutionErrors, type ResolutionForm } from '../resolutionForm';

const store = useEInvoicingStore();
const loaded = ref(false);
void store.ensure().then(() => (loaded.value = true));

const typeOptions = (Object.keys(DOCUMENT_TYPES) as EDocumentType[]).map((k) => ({ value: k, label: DOCUMENT_TYPES[k].label }));
const groups = computed(() =>
  (Object.keys(DOCUMENT_TYPES) as EDocumentType[])
    .map((t) => ({ type: t, items: store.resolutions.filter((r) => r.documentType === t).sort((a, b) => Number(b.active) - Number(a.active)) }))
    .filter((g) => g.items.length),
);
/** Ayuda por tipo: el documento soporte no pide clave técnica y sus notas de ajuste usan numeración interna. */
const typeHint = computed(() =>
  form.documentType === 'SUPPORT_DOCUMENT'
    ? 'Para compras a quien no factura. Prefijo sugerido: DS. No pide clave técnica.'
    : form.documentType === 'SUPPORT_ADJUSTMENT_NOTE'
      ? 'Las notas de ajuste al documento soporte usan numeración interna automática (NAS): normalmente no necesitas registrarla.'
      : undefined,
);
const usedWarn = (r: Resolution) => r.usedPct >= NUMBERING_ALERT_USED_PCT;
const expiryWarn = (r: Resolution) => r.daysToExpire <= RESOLUTION_ALERT_DAYS;
const remaining = (r: Resolution) => Math.max(0, r.rangeTo - r.nextNumber + 1);

async function activate(r: Resolution) {
  if (!(await confirm({ title: `¿Activar la resolución ${r.resolutionNumber}?`, description: `Las próximas ${DOCUMENT_TYPES[r.documentType].label.toLowerCase()}s usarán el prefijo ${r.prefix || '(sin prefijo)'} desde el número ${r.nextNumber}.`, confirmLabel: 'Activar' }))) return;
  try {
    await einvoicingApi.activateResolution(r.id);
    toast.success('Resolución activada');
    await store.loadResolutions();
  } catch (e) {
    notifyError(e, 'No se pudo activar la resolución');
  }
}

// Crear
const open = ref(false);
const form = reactive<ResolutionForm>({ documentType: 'INVOICE', resolutionNumber: '', prefix: '', rangeFrom: 1, rangeTo: null, validFrom: '', validTo: '', technicalKey: '' });
const errors = ref<Record<string, string>>({});
const saving = ref(false);
function openCreate() {
  Object.assign(form, { documentType: 'INVOICE', resolutionNumber: '', prefix: '', rangeFrom: 1, rangeTo: null, validFrom: '', validTo: '', technicalKey: '' });
  errors.value = {};
  open.value = true;
}
async function create() {
  const r = resolutionErrors(form);
  errors.value = r.errors;
  if (!r.ok) return;
  saving.value = true;
  try {
    await einvoicingApi.createResolution(r.data);
    open.value = false;
    toast.success('Resolución registrada', 'Actívala cuando quieras empezar a usarla.');
    await store.loadResolutions();
  } catch (e) {
    notifyError(e, 'No se pudo registrar la resolución');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div>
    <PageHeader title="Resoluciones de numeración" description="Los rangos que la DIAN te autorizó para numerar facturas y notas. Te avisamos antes de que se agoten o venzan.">
      <template v-if="store.canEmit" #actions><Button @click="openCreate"><Plus class="h-4 w-4" /> Registrar resolución</Button></template>
    </PageHeader>

    <Alert v-if="store.resolutionsError" variant="danger" class="mb-4" title="No pudimos cargar las resoluciones">
      <Button variant="link" size="sm" @click="store.loadResolutions()">Reintentar</Button>
    </Alert>
    <div v-if="!loaded && !store.resolutions.length" class="space-y-3"><Skeleton v-for="i in 2" :key="i" class="h-32" /></div>
    <Card v-else-if="!store.resolutions.length && !store.resolutionsError">
      <EmptyState :icon="Hash" title="Aún no tienes resoluciones" description="Solicita la numeración en el portal de la DIAN (Servicios en línea → Numeración de facturación) y regístrala aquí con su clave técnica.">
        <Button v-if="store.canEmit" @click="openCreate"><Plus class="h-4 w-4" /> Registrar resolución</Button>
      </EmptyState>
    </Card>

    <!-- Dos por fila en escritorio: cada tarjeta lleva el tipo de documento arriba. -->
    <ul v-if="groups.length" class="mb-6 grid gap-4 md:grid-cols-2">
      <template v-for="g in groups" :key="g.type">
        <li v-for="r in g.items" :key="r.id" class="flex flex-col">
          <h2 class="mb-1.5 text-xs font-semibold uppercase tracking-wide text-fg-muted">{{ DOCUMENT_TYPES[g.type].label }}</h2>
          <Card :class="cn('flex-1', r.active && 'ring-1 ring-primary/40')">
            <div class="flex flex-wrap items-start gap-2">
              <div class="min-w-0 flex-1">
                <p class="font-semibold">{{ r.prefix || 'Sin prefijo' }} · {{ r.rangeFrom.toLocaleString('es-CO') }}–{{ r.rangeTo.toLocaleString('es-CO') }}</p>
                <p class="text-xs text-fg-muted">Resolución {{ r.resolutionNumber }} · vigente {{ formatDate(`${r.validFrom.slice(0, 10)}T12:00:00-05:00`) }} a {{ formatDate(`${r.validTo.slice(0, 10)}T12:00:00-05:00`) }}</p>
              </div>
              <Badge v-if="r.active" variant="primary" dot>Activa</Badge>
              <Badge v-if="r.documentType === 'INVOICE'" :variant="r.technicalKeyConfigured ? 'success' : 'danger'" class="gap-1">
                <KeyRound class="h-3 w-3" aria-hidden="true" /> {{ r.technicalKeyConfigured ? 'Clave técnica configurada' : 'Falta clave técnica' }}
              </Badge>
            </div>
            <div class="mt-4">
              <div class="mb-1 flex justify-between text-xs">
                <span :class="usedWarn(r) ? 'font-medium text-warning' : 'text-fg-muted'">Usado {{ Math.round(r.usedPct) }} %</span>
                <span class="text-fg-muted">Siguiente: {{ r.prefix }}{{ r.nextNumber }} · quedan {{ remaining(r).toLocaleString('es-CO') }}</span>
              </div>
              <div
                class="h-2 overflow-hidden rounded-full bg-muted"
                role="progressbar"
                :aria-valuenow="Math.round(r.usedPct)"
                aria-valuemin="0"
                aria-valuemax="100"
                :aria-label="`Rango usado de la resolución ${r.resolutionNumber}`"
              >
                <div :class="cn('h-full rounded-full', usedWarn(r) ? 'bg-warning' : 'bg-primary')" :style="{ width: `${Math.min(100, Math.max(0, r.usedPct))}%` }" />
              </div>
            </div>
            <p :class="cn('mt-3 text-sm', r.daysToExpire < 0 ? 'font-medium text-danger' : expiryWarn(r) ? 'font-medium text-warning' : 'text-fg-muted')">
              {{ r.daysToExpire < 0 ? 'Vencida' : r.daysToExpire === 0 ? 'Vence hoy' : `Vence en ${r.daysToExpire} día${r.daysToExpire === 1 ? '' : 's'}` }}
            </p>
            <template v-if="store.canEmit && !r.active && r.daysToExpire >= 0" #footer>
              <Button size="sm" variant="outline" @click="activate(r)"><CheckCircle2 class="h-4 w-4" /> Activar</Button>
            </template>
          </Card>
        </li>
      </template>
    </ul>

    <Dialog v-model:open="open" title="Registrar resolución de numeración" description="Copia los datos del formulario 1876 de la DIAN." size="lg">
      <form id="res-form" novalidate class="grid gap-4 sm:grid-cols-2" @submit.prevent="create">
        <FormField label="Tipo de documento" for="r-type" :hint="typeHint"><Select id="r-type" v-model="form.documentType" :options="typeOptions" /></FormField>
        <FormField label="Número de resolución" for="r-num" :error="errors.resolutionNumber" required>
          <Input id="r-num" v-model="form.resolutionNumber" inputmode="numeric" maxlength="20" :invalid="!!errors.resolutionNumber" data-autofocus />
        </FormField>
        <FormField label="Prefijo" for="r-prefix" :error="errors.prefix" hint="Hasta 4 letras o números (ej.: SETP, FE).">
          <Input id="r-prefix" :model-value="form.prefix" maxlength="4" :invalid="!!errors.prefix" @update:model-value="form.prefix = String($event ?? '').toUpperCase()" />
        </FormField>
        <div class="grid grid-cols-2 gap-2">
          <FormField label="Desde" for="r-from" :error="errors.rangeFrom" required><Input id="r-from" v-model="form.rangeFrom" type="number" min="1" :invalid="!!errors.rangeFrom" /></FormField>
          <FormField label="Hasta" for="r-to" :error="errors.rangeTo" required><Input id="r-to" v-model="form.rangeTo" type="number" min="1" :invalid="!!errors.rangeTo" /></FormField>
        </div>
        <FormField label="Vigente desde" for="r-vf" :error="errors.validFrom" required><Input id="r-vf" v-model="form.validFrom" type="date" :invalid="!!errors.validFrom" /></FormField>
        <FormField label="Vigente hasta" for="r-vt" :error="errors.validTo" required><Input id="r-vt" v-model="form.validTo" type="date" :invalid="!!errors.validTo" /></FormField>
        <FormField
          label="Clave técnica"
          for="r-key"
          :error="errors.technicalKey"
          :required="form.documentType === 'INVOICE'"
          :optional="form.documentType !== 'INVOICE'"
          hint="La encuentras en el portal DIAN al consultar la numeración. Se guarda cifrada y no se vuelve a mostrar."
          class="sm:col-span-2"
        >
          <Input id="r-key" v-model="form.technicalKey" type="password" autocomplete="off" maxlength="200" :invalid="!!errors.technicalKey" />
        </FormField>
      </form>
      <template #footer>
        <Button variant="outline" @click="open = false">Cancelar</Button>
        <Button type="submit" form="res-form" :loading="saving">Registrar</Button>
      </template>
    </Dialog>
  </div>
</template>
