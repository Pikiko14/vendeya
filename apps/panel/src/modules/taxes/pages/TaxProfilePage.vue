<script setup lang="ts">
import { AlertTriangle, ArrowRight } from 'lucide-vue-next';
import { computed, reactive, ref } from 'vue';
import ChipsInput from '@/components/ChipsInput.vue';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FormField from '@/components/ui/FormField.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Switch from '@/components/ui/Switch.vue';
import HelpTip from '@/modules/accounting/components/HelpTip.vue';
import FiscalSummaryCard from '@/modules/fiscal/components/FiscalSummaryCard.vue';
import { useFiscalStore } from '@/modules/fiscal/store';
import { toast } from '@/stores/toast';
import { friendlyError, periodicityLabel, taxesApi, type TaxProfile } from '../api';
import EstablishmentsCard from '../components/EstablishmentsCard.vue';
import TaxProfileBCard from '../components/TaxProfileBCard.vue';
import { useTaxesStore } from '../store';

/**
 * Configuración de Impuestos. Los datos fiscales (NIT, tipo de persona, régimen, responsable de IVA, gran contribuyente,
 * municipio, periodicidad del IVA) se editan solo en Configuración › Datos fiscales; aquí se ven en resumen. Quedan aquí
 * los avisos de vencimiento, el envío automático de certificados y los ingresos del año anterior que escribe el contador.
 */
const store = useTaxesStore();
const fiscal = useFiscalStore();
const loading = ref(true);
const error = ref<string | null>(null);
const p = computed(() => store.profile);
const readonly = computed(() => !store.canManage);

const form = reactive({ notifyEmails: [] as string[], autoCertificates: true });
const tried = ref(false);
const saving = ref(false);
const saveError = ref<string | null>(null);

function fill(x: TaxProfile) {
  Object.assign(form, { notifyEmails: [...(x.notifyEmails ?? [])], autoCertificates: x.autoCertificates !== false });
}

async function load() {
  loading.value = true;
  error.value = null;
  await store.ensureProfile(true);
  if (store.profile) fill(store.profile);
  else error.value = 'No pudimos cargar tus datos tributarios';
  loading.value = false;
}

const errors = computed(() => {
  const e: Record<string, string> = {};
  const bad = form.notifyEmails.find((m) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m));
  if (bad) e.notifyEmails = `Correo inválido: ${bad}`;
  else if (form.notifyEmails.length > 5) e.notifyEmails = 'Máximo 5 correos';
  return e;
});

async function save() {
  tried.value = true;
  saveError.value = null;
  if (Object.keys(errors.value).length) return;
  saving.value = true;
  try {
    const r = await taxesApi.saveProfile({ notifyEmails: form.notifyEmails, autoCertificates: form.autoCertificates });
    store.setProfile(r);
    fill(r);
    toast.success('Avisos guardados');
  } catch (e) {
    saveError.value = friendlyError(e, 'No se pudieron guardar tus avisos');
  } finally {
    saving.value = false;
  }
}
void load();
</script>

<template>
  <div>
    <PageHeader :title="store.term('Avisos y datos fiscales', 'Configuración de impuestos')" description="Con tus datos fiscales calculamos tus fechas de vencimiento y armamos los borradores de tus declaraciones. Se editan una sola vez en Configuración › Datos fiscales." />

    <div v-if="loading" class="space-y-3"><Skeleton class="h-64" /><Skeleton class="h-48" /></div>
    <EmptyState v-else-if="error" :icon="AlertTriangle" title="No pudimos cargar tus datos" :description="error"><Button @click="load">Reintentar</Button></EmptyState>
    <div v-else-if="p" class="space-y-5">
      <Alert v-if="readonly" variant="info">Tienes acceso de solo lectura: puedes ver los datos, pero no cambiarlos.</Alert>

      <FiscalSummaryCard
        module="taxes"
        :title="store.term('Tus datos fiscales', 'Perfil tributario')"
        :rows="['document', 'legalName', 'personType', 'regime', 'responsableIva', 'granContribuyente', 'periodicity', 'city', 'withholdingAgent', 'reteIvaAgent', 'inc', 'bags']"
        edit-field="nit"
      />

      <Card v-if="p.responsableIva" data-testid="periodicity">
        <template #header>
          <div class="flex w-full flex-wrap items-center justify-between gap-2">
            <h2 class="flex items-center gap-1 text-base font-semibold">
              ¿Cada cuánto declaras IVA?
              <HelpTip title="Periodicidad del IVA" text="Bimestral (cada dos meses) si eres gran contribuyente o si tus ingresos del año anterior igualan o superan el tope en UVT; cuatrimestral (cada cuatro meses) en los demás casos." />
            </h2>
            <Badge v-if="p.periodicityConfirmed" variant="success" dot data-testid="periodicity-confirmed">Confirmada: {{ periodicityLabel(p.periodicity) }}</Badge>
            <Badge v-else variant="warning" dot>Sin confirmar</Badge>
          </div>
        </template>
        <p v-if="p.suggestion" class="text-sm" data-testid="periodicity-suggestion">
          <span class="font-medium">Te sugerimos: {{ periodicityLabel(p.suggestion.periodicity) }}.</span> {{ p.suggestion.reason }}
        </p>
        <p class="mt-2 text-sm text-fg-muted">La periodicidad se confirma con tu contador en Datos fiscales, junto con el resto de tus datos ante la DIAN.</p>
        <Button v-if="fiscal.canView" class="mt-3" variant="outline" size="sm" :to="{ name: 'settings-fiscal', query: { campo: 'ivaPeriodicity' } }" data-testid="periodicity-edit">
          {{ p.periodicityConfirmed ? 'Cambiar en Datos fiscales' : 'Confirmar en Datos fiscales' }} <ArrowRight class="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </Card>
      <Alert v-else variant="info" title="No declaras IVA">Tu negocio no está marcado como responsable de IVA, así que no tienes que presentar el formulario 300.</Alert>

      <Card title="Avisos y certificados" description="Esto es solo de Impuestos: a quién avisamos antes de cada vencimiento y si enviamos solos los certificados." data-testid="profile-form">
        <form id="tax-profile-form" class="space-y-4" novalidate @submit.prevent="save">
          <FormField label="Correos adicionales para los avisos" for="tax-emails" optional :error="tried ? errors.notifyEmails : null" hint="Hasta 5. Por ejemplo, el de tu contador. Los dueños y administradores ya los reciben.">
            <ChipsInput id="tax-emails" v-model="form.notifyEmails" :max="5" :max-length="200" placeholder="correo@ejemplo.com" :invalid="tried && !!errors.notifyEmails" />
          </FormField>
          <Switch id="tax-auto-cert" v-model="form.autoCertificates" :disabled="readonly" label="Enviar solos los certificados de retención" description="La retención de IVA cada dos meses y la retención en la fuente del año, a los proveedores con correo." />
          <p v-if="saveError" class="rounded-lg bg-danger/5 p-3 text-sm text-danger" role="alert">{{ saveError }}</p>
          <div v-if="!readonly" class="flex justify-end"><Button type="submit" :loading="saving" data-testid="profile-save">Guardar avisos</Button></div>
        </form>
      </Card>

      <TaxProfileBCard />
      <EstablishmentsCard />
    </div>
  </div>
</template>
