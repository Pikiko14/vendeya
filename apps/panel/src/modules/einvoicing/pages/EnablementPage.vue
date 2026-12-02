<script setup lang="ts">
import { DOCUMENT_TYPES, ENABLEMENT_STEPS, formatDateTime, type EnablementStep } from '@vendeya/shared';
import { Check, CircleDashed, ExternalLink, FlaskConical, Loader } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import type { RouteLocationRaw } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import Alert from '@/components/ui/Alert.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Select from '@/components/ui/Select.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { notifyError } from '@/lib/notify';
import { cn } from '@/lib/utils';
import { toast } from '@/stores/toast';
import { ENABLEMENT_STATUS_LABELS, einvoicingApi, type EnablementItem, type EnablementStatus, type TestSetResult } from '../api';
import { useEInvoicingStore } from '../store';

const store = useEInvoicingStore();
void store.ensure();

interface StepInfo {
  title: string;
  what: string;
  how: string[];
  links: { label: string; href?: string; to?: RouteLocationRaw }[];
}

const INFO: Record<EnablementStep, StepInfo> = {
  RUT: {
    title: 'RUT actualizado con la responsabilidad de facturador',
    what: 'Tu RUT debe tener la responsabilidad 52 «Facturador electrónico» y tus datos (dirección, actividad, correo) al día.',
    how: ['Entra a «Servicios en línea» de la DIAN con tu usuario.', 'Actualiza el RUT y agrega la responsabilidad 52.', 'Descarga el RUT actualizado y copia esos datos en Configuración › Datos fiscales.'],
    links: [
      { label: 'Portal DIAN', href: 'https://www.dian.gov.co' },
      { label: 'Datos fiscales', to: { name: 'settings-fiscal', query: { campo: 'nit' } } },
    ],
  },
  DIAN_ENABLEMENT: {
    title: 'Habilitación como facturador electrónico',
    what: 'Te registras en el servicio de facturación electrónica de la DIAN y solicitas la numeración (resolución) con su clave técnica.',
    how: ['En el portal de facturación electrónica de la DIAN, regístrate como facturador.', 'Elige «Software de un proveedor tecnológico».', 'Solicita la numeración de facturas (formulario 1876) y regístrala en Resoluciones.'],
    links: [
      { label: 'Facturación electrónica DIAN', href: 'https://www.dian.gov.co/impuestos/factura-electronica' },
      { label: 'Resoluciones de numeración', to: { name: 'einvoicing-resolutions' } },
    ],
  },
  PROVIDER: {
    title: 'Elegir y configurar el proveedor tecnológico',
    what: 'El proveedor firma digitalmente tus facturas y las transmite a la DIAN. Necesitas sus credenciales y el identificador y PIN del software.',
    how: ['Contrata o activa el proveedor tecnológico.', 'Asocia el software del proveedor en el portal de la DIAN y anota el TestSetId.', 'El propietario guarda las credenciales en Facturación › Configuración → Proveedor tecnológico.'],
    links: [{ label: 'Proveedor tecnológico', to: { name: 'einvoicing-settings' } }],
  },
  TEST_SET: {
    title: 'Set de pruebas',
    what: 'La DIAN exige enviar un grupo de facturas y notas de prueba en el ambiente de habilitación antes de autorizarte.',
    how: ['Con el proveedor en ambiente de habilitación, ejecuta el set de pruebas desde aquí.', 'Verifica en el portal de la DIAN que el set quedó «Aceptado».'],
    links: [],
  },
  PRODUCTION: {
    title: 'Paso a producción',
    what: 'Con el set aceptado, la DIAN te habilita. Cambias el ambiente a Producción y desde ese momento tus facturas tienen validez fiscal.',
    how: ['Confirma en el portal de la DIAN que estás habilitado.', 'Cambia el ambiente del proveedor a «Producción» y activa tu resolución definitiva.'],
    links: [
      { label: 'Cambiar ambiente', to: { name: 'einvoicing-settings' } },
      { label: 'Activar resolución', to: { name: 'einvoicing-resolutions' } },
    ],
  },
};

const items = computed(() =>
  ENABLEMENT_STEPS.map((step) => ({ step, info: INFO[step], state: store.settings?.enablement.find((e) => e.step === step) ?? ({ step, status: 'PENDING', notes: null, updatedAt: null } as EnablementItem) })),
);
const doneCount = computed(() => items.value.filter((i) => i.state.status === 'DONE').length);
const statusOptions = (Object.keys(ENABLEMENT_STATUS_LABELS) as EnablementStatus[]).map((k) => ({ value: k, label: ENABLEMENT_STATUS_LABELS[k] }));
const saving = ref<EnablementStep | null>(null);

async function setStatus(step: EnablementStep, status: EnablementStatus) {
  saving.value = step;
  try {
    await einvoicingApi.setEnablement(step, { status });
    await store.loadSettings();
    toast.success('Paso actualizado');
  } catch (e) {
    notifyError(e, 'No se pudo actualizar el paso');
  } finally {
    saving.value = null;
  }
}

const testing = ref(false);
const testResult = ref<TestSetResult | null>(null);
async function runTestSet() {
  testing.value = true;
  testResult.value = null;
  try {
    testResult.value = await einvoicingApi.runTestSet();
    await store.loadSettings();
  } catch (e) {
    notifyError(e, 'No se pudo ejecutar el set de pruebas');
  } finally {
    testing.value = false;
  }
}
const resultOk = (s?: string) => !!s && /ACCEPT|OK|PASS|APROB/i.test(s);
const DOC_LABELS: Record<string, string> = Object.fromEntries(Object.entries(DOCUMENT_TYPES).map(([k, v]) => [k, v.label]));
const passed = (r: TestSetResult) => r.passed ?? (r.accepted !== undefined ? (r.rejected ?? 0) === 0 && r.accepted > 0 : undefined);
</script>

<template>
  <div>
    <PageHeader title="Asistente de habilitación DIAN" description="Los pasos para empezar a facturar electrónicamente, explicados sin enredos. Marca cada uno a medida que avances." />

    <Alert v-if="store.settingsError && !store.settings" variant="danger" title="No pudimos cargar el estado de la habilitación">
      <Button variant="link" size="sm" @click="store.ensure(true)">Reintentar</Button>
    </Alert>
    <Skeleton v-else-if="!store.settings" :lines="8" />
    <template v-else>
      <Alert v-if="store.settings.ready" variant="success" class="mb-6" title="¡Listo para facturar!">Tu configuración está completa. Ya puedes facturar pedidos en un clic.</Alert>
      <Alert v-else variant="warning" class="mb-6" title="Antes de emitir facturas, resuelve esto">
        <ul class="list-disc space-y-0.5 pl-4">
          <li v-for="i in store.settings.readinessIssues" :key="i">{{ i }}</li>
        </ul>
        <p v-if="!store.settings.readinessIssues.length">Completa los pasos pendientes.</p>
      </Alert>

      <p class="mb-3 text-sm text-fg-muted">{{ doneCount }} de {{ items.length }} pasos listos</p>
      <div class="mb-6 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" :aria-valuenow="doneCount" aria-valuemin="0" :aria-valuemax="items.length" aria-label="Avance de la habilitación">
        <div class="h-full rounded-full bg-success transition-all" :style="{ width: `${(doneCount / items.length) * 100}%` }" />
      </div>

      <ol class="space-y-4">
        <li v-for="(it, i) in items" :key="it.step">
          <Card>
            <div class="flex flex-wrap items-start gap-3">
              <span
                :class="
                  cn(
                    'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold',
                    it.state.status === 'DONE' ? 'bg-success text-white' : it.state.status === 'IN_PROGRESS' ? 'bg-primary/10 text-primary' : 'bg-muted text-fg-muted',
                  )
                "
                aria-hidden="true"
              >
                <Check v-if="it.state.status === 'DONE'" class="h-4 w-4" /><Loader v-else-if="it.state.status === 'IN_PROGRESS'" class="h-4 w-4" /><span v-else>{{ i + 1 }}</span>
              </span>
              <div class="min-w-0 flex-1">
                <h2 class="font-semibold">{{ it.info.title }}</h2>
                <p class="mt-1 text-sm text-fg-muted">{{ it.info.what }}</p>
                <ul class="mt-2 list-disc space-y-0.5 pl-5 text-sm">
                  <li v-for="h in it.info.how" :key="h">{{ h }}</li>
                </ul>
                <div v-if="it.info.links.length" class="mt-3 flex flex-wrap gap-2">
                  <template v-for="l in it.info.links" :key="l.label">
                    <Button v-if="l.href" variant="outline" size="sm" :href="l.href" target="_blank" rel="noopener noreferrer">{{ l.label }} <ExternalLink class="h-3.5 w-3.5" aria-hidden="true" /></Button>
                    <Button v-else variant="outline" size="sm" :to="l.to">{{ l.label }}</Button>
                  </template>
                </div>
                <div v-if="it.step === 'TEST_SET'" class="mt-4 space-y-3">
                  <Button v-if="store.canEmit" :loading="testing" @click="runTestSet"><FlaskConical class="h-4 w-4" /> Ejecutar set de pruebas</Button>
                  <div v-if="testResult" class="rounded-lg border border-border p-3 text-sm" aria-live="polite">
                    <p class="font-medium" :class="passed(testResult) === false ? 'text-danger' : passed(testResult) ? 'text-success' : ''">
                      {{ passed(testResult) === true ? 'Set de pruebas aceptado' : passed(testResult) === false ? 'El set de pruebas tuvo rechazos' : 'Resultado del set de pruebas' }}
                      <span v-if="testResult.accepted !== undefined" class="font-normal text-fg-muted"> · {{ testResult.accepted }} aceptados, {{ testResult.rejected ?? 0 }} rechazados</span>
                    </p>
                    <p v-if="testResult.message" class="text-fg-muted">{{ testResult.message }}</p>
                    <ul v-if="testResult.results?.length" class="mt-2 divide-y divide-border">
                      <li v-for="(r, j) in testResult.results" :key="r.documentKey ?? j" class="flex flex-wrap items-center gap-2 py-1.5">
                        <span class="flex-1">{{ DOC_LABELS[r.type ?? ''] ?? r.type ?? 'Documento' }} {{ r.fullNumber ?? '' }}</span>
                        <Badge :variant="resultOk(r.status) ? 'success' : 'danger'">{{ r.status === 'ACCEPTED' ? 'Aceptado' : r.status === 'REJECTED' ? 'Rechazado' : (r.status ?? '—') }}</Badge>
                        <p v-for="er in r.errors ?? []" :key="er.code" class="w-full text-xs text-danger">{{ er.code }} · {{ er.message }}</p>
                        <p v-if="r.message" class="w-full text-xs text-fg-muted">{{ r.message }}</p>
                      </li>
                    </ul>
                  </div>
                </div>
                <p v-if="it.state.notes" class="mt-3 rounded-lg bg-muted/50 p-2 text-sm">{{ it.state.notes }}</p>
                <p v-if="it.state.updatedAt" class="mt-2 text-xs text-fg-muted">Actualizado {{ formatDateTime(it.state.updatedAt) }}</p>
              </div>
              <div class="w-full sm:w-40">
                <Select
                  v-if="store.canEmit"
                  :model-value="it.state.status"
                  :options="statusOptions"
                  :disabled="saving === it.step"
                  :aria-label="`Estado del paso: ${it.info.title}`"
                  @update:model-value="setStatus(it.step, $event as EnablementStatus)"
                />
                <Badge v-else :variant="it.state.status === 'DONE' ? 'success' : it.state.status === 'IN_PROGRESS' ? 'primary' : 'default'">
                  <CircleDashed v-if="it.state.status === 'PENDING'" class="mr-1 h-3 w-3" aria-hidden="true" />{{ ENABLEMENT_STATUS_LABELS[it.state.status] }}
                </Badge>
              </div>
            </div>
          </Card>
        </li>
      </ol>
    </template>
  </div>
</template>
