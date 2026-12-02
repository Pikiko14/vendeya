<script setup lang="ts">
import { CERTIFICATE_ISSUE_RULES, formatCOP, formatDateTime, taxPeriodFor, taxPeriodsOfYear } from '@vendeya/shared';
import { AlertTriangle, Download, Eye, Mail } from 'lucide-vue-next';
import { computed, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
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
import Tabs from '@/components/ui/Tabs.vue';
import { accountingDay } from '@/modules/accounting/api';
import { toast } from '@/stores/toast';
import { friendlyError, periodLabelCap, previousTaxPeriod, taxesApi, todayISO, type CertificateCandidate, type CertificateContent, type CertificateKind, type CertificateLog } from '../api';
import { useTaxesStore } from '../store';

/**
 * Certificados de retención para tus proveedores: retención en la fuente (anual) y retención de IVA (bimestral).
 * Vista previa, PDF, envío por correo con confirmación e historial (incluye los que se enviaron solos).
 */
const route = useRoute();
const router = useRouter();
const store = useTaxesStore();
const today = todayISO();
const year = Number(today.slice(0, 4));

const defaultPeriod = (k: CertificateKind) =>
  k === 'RETEFUENTE' ? String(Number(today.slice(5, 7)) <= CERTIFICATE_ISSUE_RULES.RETEFUENTE.deadlineMonth ? year - 1 : year) : previousTaxPeriod(taxPeriodFor('IVA', today, 'BIMESTRAL'))!;

const kind = computed<CertificateKind>({
  get: () => (route.query.tipo === 'RETEIVA' ? 'RETEIVA' : 'RETEFUENTE'),
  set: (k) => void router.replace({ query: { ...route.query, tipo: k, periodo: defaultPeriod(k) } }),
});
const period = computed<string>({
  get: () => (typeof route.query.periodo === 'string' && route.query.periodo ? route.query.periodo : defaultPeriod(kind.value)),
  set: (p) => void router.replace({ query: { ...route.query, tipo: kind.value, periodo: p } }),
});
const periodOptions = computed(() => {
  if (kind.value === 'RETEFUENTE') return [year, year - 1, year - 2].map((y) => ({ value: String(y), label: `Año ${y}` }));
  const now = taxPeriodFor('IVA', today, 'BIMESTRAL');
  const keys = [year, year - 1].flatMap((y) => taxPeriodsOfYear('IVA', y, 'BIMESTRAL').reverse()).filter((k) => k <= now);
  if (!keys.includes(period.value)) keys.unshift(period.value);
  return keys.map((k) => ({ value: k, label: periodLabelCap(k) }));
});

const list = shallowRef<CertificateCandidate[]>([]);
const log = shallowRef<CertificateLog[]>([]);
const loading = ref(true);
const error = ref<string | null>(null);

async function load() {
  loading.value = true;
  error.value = null;
  const [c, l] = await Promise.allSettled([taxesApi.certificates(kind.value, period.value), taxesApi.certificateLog()]);
  if (c.status === 'fulfilled') list.value = c.value;
  else error.value = friendlyError(c.reason, 'No pudimos cargar los certificados');
  log.value = l.status === 'fulfilled' ? l.value : [];
  loading.value = false;
}
watch(() => [kind.value, period.value] as const, load, { immediate: true });

const names = computed(() => new Map(list.value.map((c) => [c.thirdPartyId, c.name])));
const ACTION_LABEL = { DOWNLOAD: 'Descargado', EMAIL: 'Enviado por correo', AUTO_EMAIL: 'Enviado automáticamente' } as const;
const kindShort = (k: CertificateKind) => (k === 'RETEIVA' ? 'Retención de IVA' : 'Retención en la fuente');

// ── Vista previa ──
const preview = shallowRef<CertificateContent | null>(null);
const previewFor = shallowRef<CertificateCandidate | null>(null);
const previewLoading = ref(false);
const previewOpen = computed({ get: () => !!previewFor.value, set: (v) => !v && ((previewFor.value = null), (preview.value = null)) });
async function openPreview(c: CertificateCandidate) {
  previewFor.value = c;
  preview.value = null;
  previewLoading.value = true;
  try {
    preview.value = await taxesApi.certificate(c.thirdPartyId, kind.value, period.value);
  } catch (e) {
    toast.error('No pudimos armar el certificado', friendlyError(e));
    previewFor.value = null;
  } finally {
    previewLoading.value = false;
  }
}

async function download(c: CertificateCandidate) {
  try {
    await taxesApi.downloadCertificate(c.thirdPartyId, kind.value, period.value, c.name);
  } catch (e) {
    toast.error('No se pudo descargar', friendlyError(e));
  }
}
async function viewPdf(c: CertificateCandidate) {
  try {
    await taxesApi.openCertificate(c.thirdPartyId, kind.value, period.value);
  } catch (e) {
    toast.error('No se pudo abrir el PDF', friendlyError(e));
  }
}

// ── Envío por correo (con confirmación) ──
const sendFor = shallowRef<CertificateCandidate | null>(null);
const sendTo = ref('');
const sendTried = ref(false);
const sending = ref(false);
const sendError = ref<string | null>(null);
const sendOpen = computed({ get: () => !!sendFor.value, set: (v) => !v && (sendFor.value = null) });
const emailError = computed(() => (!sendTo.value.trim() ? 'Escribe el correo del proveedor' : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(sendTo.value.trim()) ? 'Correo inválido' : null));
function askSend(c: CertificateCandidate) {
  previewFor.value = null;
  sendFor.value = c;
  sendTo.value = c.email ?? '';
  sendTried.value = false;
  sendError.value = null;
}
async function send() {
  sendTried.value = true;
  sendError.value = null;
  const c = sendFor.value;
  if (!c || emailError.value) return;
  sending.value = true;
  try {
    const to = sendTo.value.trim();
    const r = await taxesApi.sendCertificate({ thirdPartyId: c.thirdPartyId, kind: kind.value, period: period.value, ...(to !== (c.email ?? '') ? { to } : {}) });
    toast.success('Certificado enviado', `A ${r.to}`);
    sendFor.value = null;
    await load();
  } catch (e) {
    sendError.value = friendlyError(e, 'No se pudo enviar el certificado');
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <div>
    <PageHeader title="Certificados de retención" description="El documento que les das a tus proveedores para que descuenten lo que les retuviste en sus impuestos." />

    <Tabs v-model="kind" :tabs="[{ value: 'RETEFUENTE', label: 'Retención en la fuente (anual)' }, { value: 'RETEIVA', label: 'Retención de IVA (cada dos meses)' }]" label="Tipo de certificado" />

    <div class="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <FormField label="Periodo" for="tax-cert-period" class="sm:w-64"><Select id="tax-cert-period" v-model="period" :options="periodOptions" /></FormField>
      <p class="text-xs text-fg-muted sm:max-w-md">
        <template v-if="kind === 'RETEFUENTE'">Se entrega cada año, a más tardar el {{ CERTIFICATE_ISSUE_RULES.RETEFUENTE.deadline }}.</template>
        <template v-else>Es obligatorio: se entrega dentro de los {{ CERTIFICATE_ISSUE_RULES.RETEIVA.daysAfterPeriod }} días siguientes a cada bimestre.</template>
        <template v-if="store.profile?.autoCertificates"> VendeYa los envía solo a los proveedores con correo (puedes cambiarlo en <RouterLink :to="{ name: 'taxes-profile' }" class="font-medium text-primary hover:underline">tus datos tributarios</RouterLink>).</template>
      </p>
    </div>

    <div class="mt-4">
      <div v-if="loading" class="space-y-2"><Skeleton v-for="i in 3" :key="i" class="h-16" /></div>
      <EmptyState v-else-if="error" :icon="AlertTriangle" title="No pudimos cargar los certificados" :description="error"><Button @click="load">Reintentar</Button></EmptyState>
      <EmptyState v-else-if="!list.length" title="No hay retenciones en este periodo" description="Cuando les retengas a tus proveedores, aparecerán aquí para expedir su certificado." />
      <ul v-else class="divide-y divide-border rounded-xl border border-border bg-surface" data-testid="cert-list">
        <li v-for="c in list" :key="c.thirdPartyId" class="flex flex-col gap-2 p-3 text-sm sm:flex-row sm:items-center" :data-testid="`cert-${c.thirdPartyId}`">
          <div class="min-w-0 flex-1">
            <p class="font-medium">{{ c.name }}</p>
            <p class="text-xs text-fg-muted">
              {{ c.document ?? 'Sin documento' }} · {{ c.email ?? 'sin correo' }}
              <template v-if="c.lastSentAt"> · enviado el {{ accountingDay(c.lastSentAt.slice(0, 10)) }} a {{ c.lastSentTo }}</template>
            </p>
          </div>
          <span class="font-semibold tabular-nums">{{ formatCOP(c.total) }}</span>
          <div class="flex flex-wrap gap-1">
            <Button size="sm" variant="outline" :aria-label="`Ver el certificado de ${c.name}`" data-testid="cert-preview" @click="openPreview(c)"><Eye class="h-3.5 w-3.5" aria-hidden="true" /> Ver</Button>
            <Button size="sm" variant="outline" :aria-label="`Descargar el certificado de ${c.name}`" @click="download(c)"><Download class="h-3.5 w-3.5" aria-hidden="true" /> PDF</Button>
            <Button v-if="store.canManage" size="sm" :aria-label="`Enviar el certificado a ${c.name}`" data-testid="cert-send" @click="askSend(c)"><Mail class="h-3.5 w-3.5" aria-hidden="true" /> Enviar</Button>
          </div>
        </li>
      </ul>
    </div>

    <Card class="mt-6" data-testid="cert-log">
      <template #header><h2 class="text-base font-semibold">Historial de envíos</h2></template>
      <ul v-if="log.length" class="divide-y divide-border text-sm">
        <li v-for="(l, i) in log.slice(0, 30)" :key="l.id ?? i" class="flex flex-wrap items-center gap-2 py-2">
          <span class="min-w-0 flex-1">
            <span class="font-medium">{{ (l.thirdPartyId && names.get(l.thirdPartyId)) || 'Proveedor' }}</span>
            <span class="text-fg-muted"> · {{ kindShort(l.kind) }} · {{ periodLabelCap(l.period) }}</span>
            <span v-if="l.sentTo" class="block text-xs text-fg-muted">{{ l.sentTo }}</span>
          </span>
          <Badge :variant="l.action === 'AUTO_EMAIL' ? 'primary' : l.action === 'EMAIL' ? 'success' : 'outline'">{{ ACTION_LABEL[l.action] }}</Badge>
          <span class="text-xs text-fg-muted">{{ formatDateTime(l.createdAt) }}</span>
        </li>
      </ul>
      <p v-else class="text-sm text-fg-muted">Aún no has descargado ni enviado certificados.</p>
    </Card>

    <Dialog v-model:open="previewOpen" size="xl" :title="previewFor ? `Certificado de ${previewFor.name}` : 'Certificado'" :description="preview ? `${kindShort(preview.kind)} · ${preview.periodLabel}` : undefined">
      <div v-if="previewLoading" class="space-y-2"><Skeleton class="h-6" /><Skeleton class="h-24" /></div>
      <div v-else-if="preview" class="space-y-4 text-sm" data-testid="cert-content">
        <Alert v-if="preview.missing?.length" variant="warning" title="Le faltan datos al certificado">
          <ul class="list-disc pl-4"><li v-for="m in preview.missing" :key="m">{{ m }}</li></ul>
        </Alert>
        <div class="grid gap-3 sm:grid-cols-2">
          <div><p class="text-xs text-fg-muted">Quien retuvo</p><p class="font-medium">{{ preview.agent.name }}</p><p>NIT {{ preview.agent.nit }}<template v-if="preview.agent.dv !== null && preview.agent.dv !== undefined">-{{ preview.agent.dv }}</template></p><p v-if="preview.agent.address" class="text-fg-muted">{{ preview.agent.address }}</p></div>
          <div><p class="text-xs text-fg-muted">A quien le retuviste</p><p class="font-medium">{{ preview.withheld.name }}</p><p>{{ preview.withheld.docType ?? '' }} {{ preview.withheld.docNumber }}</p></div>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full min-w-[26rem]">
            <caption class="sr-only">Conceptos retenidos</caption>
            <thead class="text-left text-xs text-fg-muted"><tr><th scope="col" class="font-medium">Concepto</th><th scope="col" class="text-right font-medium">Base</th><th scope="col" class="text-right font-medium">Tarifa</th><th scope="col" class="text-right font-medium">Retenido</th></tr></thead>
            <tbody class="divide-y divide-border">
              <tr v-for="(c, i) in preview.concepts" :key="i">
                <td class="py-1">{{ c.label }}</td>
                <td class="py-1 text-right tabular-nums">{{ formatCOP(c.base) }}</td>
                <td class="py-1 text-right tabular-nums">{{ c.rate !== null && c.rate !== undefined ? `${c.rate} %` : '—' }}</td>
                <td class="py-1 text-right tabular-nums">{{ formatCOP(c.amount) }}</td>
              </tr>
            </tbody>
            <tfoot><tr class="font-semibold"><td class="pt-2" colspan="3">Total retenido</td><td class="pt-2 text-right tabular-nums">{{ formatCOP(preview.total) }}</td></tr></tfoot>
          </table>
        </div>
        <p class="text-xs text-fg-muted">Expedido el {{ accountingDay(preview.issuedAt.slice(0, 10)) }}<template v-if="preview.city"> en {{ preview.city }}</template>. {{ preview.signatureNote }}</p>
      </div>
      <template #footer>
        <Button variant="ghost" @click="previewOpen = false">Cerrar</Button>
        <Button v-if="previewFor" variant="outline" @click="viewPdf(previewFor)"><Eye class="h-3.5 w-3.5" aria-hidden="true" /> Ver PDF</Button>
        <Button v-if="previewFor" variant="outline" @click="download(previewFor)"><Download class="h-3.5 w-3.5" aria-hidden="true" /> Descargar</Button>
        <Button v-if="previewFor && store.canManage" @click="askSend(previewFor)"><Mail class="h-3.5 w-3.5" aria-hidden="true" /> Enviar por correo</Button>
      </template>
    </Dialog>

    <Dialog v-model:open="sendOpen" title="Enviar certificado por correo" :description="sendFor ? `${kindShort(kind)} · ${periodLabelCap(period)}` : undefined">
      <form v-if="sendFor" id="tax-cert-send" class="space-y-4" novalidate @submit.prevent="send">
        <p class="text-sm">
          Vamos a enviarle a <strong>{{ sendFor.name }}</strong> el certificado por <strong>{{ formatCOP(sendFor.total) }}</strong> retenidos, en PDF adjunto.
        </p>
        <FormField label="Correo del proveedor" for="tax-cert-to" required :error="sendTried ? emailError : null" :hint="sendFor.email ? undefined : 'El proveedor no tiene correo guardado: escríbelo.'">
          <Input id="tax-cert-to" v-model="sendTo" type="email" autocomplete="email" maxlength="200" :invalid="sendTried && !!emailError" data-testid="cert-send-to" />
        </FormField>
        <p v-if="sendError" class="rounded-lg bg-danger/5 p-3 text-sm text-danger" role="alert">{{ sendError }}</p>
      </form>
      <template #footer>
        <Button variant="ghost" @click="sendOpen = false">Cancelar</Button>
        <Button type="submit" form="tax-cert-send" :loading="sending" data-testid="cert-send-confirm">Sí, enviar</Button>
      </template>
    </Dialog>
  </div>
</template>
