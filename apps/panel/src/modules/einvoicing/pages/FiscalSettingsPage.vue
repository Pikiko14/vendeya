<script setup lang="ts">
import { CheckCircle2, KeyRound, ShieldCheck } from 'lucide-vue-next';
import { computed, reactive, ref, watch } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { notifyError } from '@/lib/notify';
import FiscalSummaryCard from '@/modules/fiscal/components/FiscalSummaryCard.vue';
import { useAuthStore } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { einvoicingApi, type ProviderEnvironment, type ProviderInput, type ProviderMode } from '../api';
import { useEInvoicingStore } from '../store';

/**
 * Configuración de Facturación electrónica. Los datos del emisor (NIT, razón social, régimen, responsabilidades, correo,
 * dirección y municipio) se editan solo en Configuración › Datos fiscales: aquí se ven en resumen. Quedan aquí el
 * proveedor tecnológico, la conservación de documentos y las retenciones sugeridas.
 */
const auth = useAuthStore();
const store = useEInvoicingStore();
void store.ensure();
const isOwner = computed(() => auth.hasRole('OWNER'));
const canEdit = computed(() => store.canEmit);

const errors = ref<Record<string, string>>({});
const ret = reactive({ retefuente: 2.5 as number | null, reteiva: 15 as number | null, reteica: null as number | null, years: 5 as number | null });
const saving = ref(false);
// Proveedor tecnológico (solo propietario). Las credenciales son de solo escritura.
const provider = reactive<{ mode: ProviderMode; environment: ProviderEnvironment; apiKey: string; apiSecret: string; softwareId: string; softwarePin: string; testSetId: string }>({
  mode: 'simulated',
  environment: 'HABILITACION',
  apiKey: '',
  apiSecret: '',
  softwareId: '',
  softwarePin: '',
  testSetId: '',
});

watch(
  () => store.settings,
  (s) => {
    if (!s) return;
    ret.retefuente = s.retentionDefaults.retefuenteBp / 100;
    ret.reteiva = s.retentionDefaults.reteivaBp / 100;
    ret.reteica = s.retentionDefaults.reteicaPerMilThousandths / 1000 || null;
    ret.years = s.retentionYears;
    provider.mode = s.provider.mode;
    provider.environment = s.provider.environment;
  },
  { immediate: true },
);


async function save() {
  const years = Number(ret.years);
  if (!Number.isInteger(years) || years < 5 || years > 20) {
    errors.value = { years: 'Entre 5 y 20 años (la ley exige mínimo 5).' };
    return toast.error('Revisa la conservación de documentos');
  }
  errors.value = {};
  saving.value = true;
  try {
    const s = await einvoicingApi.saveSettings({
      retentionYears: years,
      retentionDefaults: {
        retefuenteBp: Math.round(Number(ret.retefuente ?? 0) * 100),
        reteivaBp: Math.round(Number(ret.reteiva ?? 0) * 100),
        reteicaPerMilThousandths: Math.round(Number(ret.reteica ?? 0) * 1000),
      },
    });
    if (s && typeof s === 'object' && 'provider' in s) store.setSettings(s);
    else await store.loadSettings();
    toast.success('Retenciones y conservación guardadas');
  } catch (e) {
    notifyError(e, 'No se pudo guardar la configuración');
  } finally {
    saving.value = false;
  }
}

const providerSaving = ref(false);
const modeOptions = [
  { value: 'simulated' as const, label: 'Simulado (pruebas internas, sin DIAN)' },
  { value: 'live' as const, label: 'Proveedor tecnológico real' },
];
const envOptions = [
  { value: 'HABILITACION' as const, label: 'Habilitación (set de pruebas)' },
  { value: 'PRODUCCION' as const, label: 'Producción' },
];
const secretFields = [
  { key: 'apiKey', label: 'API key del proveedor' },
  { key: 'apiSecret', label: 'API secret' },
  { key: 'softwareId', label: 'Identificador del software (DIAN)' },
  { key: 'softwarePin', label: 'PIN del software' },
  { key: 'testSetId', label: 'TestSetId (set de pruebas)' },
] as const;

async function saveProvider() {
  if (provider.environment === 'PRODUCCION' && store.settings?.enablement.find((e) => e.step === 'TEST_SET')?.status !== 'DONE') {
    return toast.error('Primero aprueba el set de pruebas', 'Solo puedes pasar a producción cuando la DIAN acepte tu set de pruebas.');
  }
  const body: ProviderInput = { mode: provider.mode, environment: provider.environment };
  for (const f of secretFields) if (provider[f.key].trim()) body[f.key] = provider[f.key].trim();
  providerSaving.value = true;
  try {
    const s = await einvoicingApi.saveProvider(body);
    for (const f of secretFields) provider[f.key] = '';
    if (s && typeof s === 'object' && 'provider' in s) store.setSettings(s);
    else await store.loadSettings();
    toast.success('Proveedor tecnológico actualizado');
  } catch (e) {
    notifyError(e, 'No se pudo guardar el proveedor');
  } finally {
    providerSaving.value = false;
  }
}
</script>

<template>
  <div>
    <PageHeader title="Configuración de facturación" description="Tu proveedor tecnológico, las retenciones sugeridas y cuánto tiempo conservas tus documentos. Tus datos fiscales están en Configuración › Datos fiscales." />
    <Alert v-if="store.settingsError && !store.settings" variant="danger" title="No pudimos cargar la configuración">
      <Button variant="link" size="sm" @click="store.ensure(true)">Reintentar</Button>
    </Alert>
    <Card v-else-if="!store.settings"><Skeleton :lines="8" /></Card>
    <div v-else class="space-y-6">
      <FiscalSummaryCard
        module="einvoicing"
        title="Datos del emisor"
        description="Así sales en cada factura. Se editan una sola vez en Configuración › Datos fiscales y los usan todos los módulos."
        :rows="['document', 'legalName', 'tradeName', 'personType', 'regime', 'responsableIva', 'billingEmail', 'address', 'phone', 'city', 'responsibilities']"
        :missing="store.settings.fiscalMissing"
        edit-field="nit"
      />

      <form novalidate @submit.prevent="save">
        <Card title="Retenciones sugeridas y conservación" description="Se proponen al facturar a empresas que te retienen. Son informativas: no cambian el total de la factura.">
          <fieldset :disabled="!canEdit">
            <legend class="sr-only">Retenciones sugeridas y conservación</legend>
            <div class="grid gap-4 sm:grid-cols-4">
              <FormField label="Retención en la fuente" for="d-rf"><Input id="d-rf" v-model="ret.retefuente" type="number" min="0" max="100" step="0.01" suffix="%" /></FormField>
              <FormField label="ReteIVA" for="d-ri" hint="Sobre el IVA"><Input id="d-ri" v-model="ret.reteiva" type="number" min="0" max="100" step="0.01" suffix="%" /></FormField>
              <FormField label="ReteICA" for="d-rc" hint="Por mil"><Input id="d-rc" v-model="ret.reteica" type="number" min="0" max="100" step="0.01" suffix="‰" /></FormField>
              <FormField label="Conservar documentos" for="d-years" :error="errors.years" hint="Mínimo legal: 5 años"><Input id="d-years" v-model="ret.years" type="number" min="5" max="20" suffix="años" /></FormField>
            </div>
          </fieldset>
          <template v-if="canEdit" #footer><Button type="submit" :loading="saving" data-testid="einv-save-retentions">Guardar</Button></template>
        </Card>
      </form>

      <Card title="Proveedor tecnológico" description="El software autorizado por la DIAN que firma y transmite tus facturas.">
        <template #actions>
          <Badge :variant="store.settings.provider.configured ? 'success' : 'warning'" dot>{{ store.settings.provider.configured ? 'Configurado' : 'Sin configurar' }}</Badge>
          <Badge variant="outline">{{ store.settings.provider.environment === 'PRODUCCION' ? 'Producción' : 'Habilitación' }}</Badge>
        </template>
        <div class="mb-4 flex items-center gap-2 text-sm">
          <ShieldCheck class="h-4 w-4 text-fg-muted" aria-hidden="true" />
          <span>{{ store.settings.provider.name || 'Proveedor' }} · modo {{ store.settings.provider.mode === 'live' ? 'real' : 'simulado' }}</span>
        </div>
        <form v-if="isOwner" novalidate class="space-y-4" @submit.prevent="saveProvider">
          <div class="grid gap-4 sm:grid-cols-2">
            <FormField label="Modo" for="pv-mode"><Select id="pv-mode" v-model="provider.mode" :options="modeOptions" /></FormField>
            <FormField label="Ambiente DIAN" for="pv-env"><Select id="pv-env" v-model="provider.environment" :options="envOptions" /></FormField>
          </div>
          <Alert v-if="provider.mode === 'simulated'" variant="info">En modo simulado las facturas no se envían a la DIAN ni tienen validez fiscal. Úsalo para probar el flujo.</Alert>
          <div v-else class="grid gap-4 sm:grid-cols-2">
            <FormField v-for="f in secretFields" :key="f.key" :label="f.label" :for="`pv-${f.key}`" :hint="store.settings.provider.configured ? 'Déjalo vacío para conservar el valor guardado.' : undefined">
              <template #label-extra>
                <Badge v-if="store.settings.provider.configured" variant="success" class="gap-1"><CheckCircle2 class="h-3 w-3" aria-hidden="true" /> configurado</Badge>
              </template>
              <Input :id="`pv-${f.key}`" v-model="provider[f.key]" type="password" autocomplete="new-password" maxlength="300" :placeholder="store.settings.provider.configured ? '••••••••' : ''" />
            </FormField>
          </div>
          <p class="flex items-center gap-1.5 text-xs text-fg-muted"><KeyRound class="h-3.5 w-3.5" aria-hidden="true" /> Las credenciales se guardan cifradas y nunca se vuelven a mostrar.</p>
          <div class="flex justify-end"><Button type="submit" :loading="providerSaving">Guardar proveedor</Button></div>
        </form>
        <p v-else class="text-sm text-fg-muted">Solo el propietario del comercio puede cambiar el proveedor tecnológico y sus credenciales.</p>
      </Card>
    </div>
  </div>
</template>
