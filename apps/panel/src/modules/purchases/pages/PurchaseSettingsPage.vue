<script setup lang="ts">
import { RETEIVA_AGENT_TYPES, WITHHOLDING_CONCEPTS, type ExpenseCategory, type ReteIvaAgentType } from '@vendeya/shared';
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
import Switch from '@/components/ui/Switch.vue';
import Table from '@/components/ui/Table.vue';
import { toast } from '@/stores/toast';
import AccountPicker from '@/modules/accounting/components/AccountPicker.vue';
import HelpTip from '@/modules/accounting/components/HelpTip.vue';
import { friendlyError, purchasesApi } from '../api';
import { usePurchasesStore } from '../store';

/** Configuración de compras: si practicas retenciones, la tarifa de ReteICA, el IVA descontable y la cuenta de cada categoría de gasto. */
const store = usePurchasesStore();
void store.ensure();
const form = reactive({ withholdingAgent: false, reteIvaAgent: false, reteIvaAgentType: '' as ReteIvaAgentType | '', reteIcaPerMil: 0 as number | null, reteIcaMinGoodsUvt: 0 as number | null, reteIcaMinServicesUvt: 0 as number | null, ivaDeductible: true });
const agentTypeOptions = [
  { value: '' as const, label: 'Según mi RUT (O-13 = gran contribuyente; si no, agente designado)' },
  ...(Object.keys(RETEIVA_AGENT_TYPES) as ReteIvaAgentType[]).map((k) => ({ value: k, label: RETEIVA_AGENT_TYPES[k].label })),
];
const uvtOk = (v: number | null) => v === null || (v >= 0 && v <= 1000 && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6);
const accounts = ref<Record<string, string | null>>({});
const error = ref<string | null>(null);
const saving = ref(false);
const readonly = computed(() => !store.canManage);

watch(
  () => store.settings,
  (s) => {
    if (!s) return;
    Object.assign(form, { withholdingAgent: s.withholdingAgent, reteIvaAgent: s.reteIvaAgent, reteIvaAgentType: s.reteIvaAgentType ?? '', reteIcaPerMil: s.reteIcaPerMil, reteIcaMinGoodsUvt: s.reteIcaMinGoodsUvt ?? 0, reteIcaMinServicesUvt: s.reteIcaMinServicesUvt ?? 0, ivaDeductible: s.ivaDeductible });
    accounts.value = Object.fromEntries(s.expenseCategories.map((c) => [c.category, c.account?.id ?? null]));
  },
  { immediate: true },
);

async function save() {
  error.value = null;
  const ica = Number(form.reteIcaPerMil ?? 0);
  if (!(ica >= 0 && ica <= 30) || Math.abs(ica * 1000 - Math.round(ica * 1000)) > 1e-6) {
    error.value = 'La tarifa de ReteICA va de 0 a 30 por mil, con máximo tres decimales.';
    return;
  }
  if (!uvtOk(form.reteIcaMinGoodsUvt) || !uvtOk(form.reteIcaMinServicesUvt)) {
    error.value = 'Las bases de ReteICA van en UVT, de 0 a 1.000, con máximo dos decimales.';
    return;
  }
  const s = store.settings;
  const changed = (s?.expenseCategories ?? [])
    .filter((c) => accounts.value[c.category] && accounts.value[c.category] !== (c.account?.id ?? null))
    .map((c) => ({ category: c.category as ExpenseCategory, accountId: accounts.value[c.category]! }));
  saving.value = true;
  try {
    const r = await purchasesApi.saveSettings({
      withholdingAgent: form.withholdingAgent,
      reteIvaAgent: form.reteIvaAgent,
      reteIvaAgentType: form.reteIvaAgentType || null,
      reteIcaPerMil: ica,
      reteIcaMinGoodsUvt: Number(form.reteIcaMinGoodsUvt ?? 0),
      reteIcaMinServicesUvt: Number(form.reteIcaMinServicesUvt ?? 0),
      ivaDeductible: form.ivaDeductible,
      ...(changed.length ? { expenseAccounts: changed } : {}),
    });
    store.setSettings(r);
    toast.success('Configuración guardada');
  } catch (e) {
    error.value = friendlyError(e, 'No se pudo guardar');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div>
    <PageHeader title="Retenciones y categorías" description="Por defecto no practicas retenciones y el IVA de tus compras es descontable. Cámbialo solo si tu contador te lo indica." />
    <div v-if="!store.settings && !store.settingsError" class="space-y-3"><Skeleton class="h-40" /><Skeleton class="h-64" /></div>
    <Alert v-else-if="store.settingsError" variant="warning" title="No pudimos cargar la configuración"><Button variant="link" size="sm" @click="store.ensure(true)">Reintentar</Button></Alert>
    <form v-else class="space-y-6" novalidate @submit.prevent="save">
      <Card title="Retenciones que practicas">
        <div class="space-y-4">
          <Switch id="pur-set-agent" v-model="form.withholdingAgent" :disabled="readonly" label="Soy agente de retención en la fuente" description="Le descuentas al proveedor un porcentaje y se lo pagas a la DIAN (por ejemplo, si eres persona jurídica)." />
          <Switch id="pur-set-reteiva" v-model="form.reteIvaAgent" :disabled="readonly" label="Practico ReteIVA" description="Grandes contribuyentes, agentes designados por la DIAN y entidades del Estado. No se le retiene a otro gran contribuyente o agente." />
          <FormField v-if="form.reteIvaAgent" label="¿Por qué practicas ReteIVA?" for="pur-set-reteiva-type" :hint="form.reteIvaAgentType ? RETEIVA_AGENT_TYPES[form.reteIvaAgentType].help : 'Lo tomamos de las responsabilidades de tu RUT en Facturación electrónica.'">
            <Select id="pur-set-reteiva-type" v-model="form.reteIvaAgentType" :options="agentTypeOptions" :disabled="readonly" />
          </FormField>
          <FormField label="ReteICA (por mil)" for="pur-set-ica" hint="La tarifa de industria y comercio de tu municipio. 0 si no la practicas.">
            <Input id="pur-set-ica" v-model="form.reteIcaPerMil" type="number" min="0" max="30" step="0.001" suffix="‰" class="w-40" :disabled="readonly" />
          </FormField>
          <div v-if="Number(form.reteIcaPerMil) > 0" class="grid gap-4 sm:grid-cols-2">
            <FormField label="Base mínima ReteICA en compras" for="pur-set-ica-goods" hint="En UVT, según tu municipio (en Bogotá, 27). 0 = sin base.">
              <Input id="pur-set-ica-goods" v-model="form.reteIcaMinGoodsUvt" type="number" min="0" max="1000" step="0.01" suffix="UVT" class="w-40" :disabled="readonly" />
            </FormField>
            <FormField label="Base mínima ReteICA en servicios" for="pur-set-ica-services" hint="En UVT, según tu municipio (en Bogotá, 4). 0 = sin base.">
              <Input id="pur-set-ica-services" v-model="form.reteIcaMinServicesUvt" type="number" min="0" max="1000" step="0.01" suffix="UVT" class="w-40" :disabled="readonly" />
            </FormField>
          </div>
          <Switch id="pur-set-iva" v-model="form.ivaDeductible" :disabled="readonly" label="Soy responsable de IVA (el IVA de mis compras es descontable)" description="Apágalo si no eres responsable de IVA: el IVA se suma al costo o al gasto. Si eres responsable, le retienes IVA a los proveedores del Régimen Simple." />
        </div>
      </Card>

      <Card v-if="store.settings?.withholdingYear" :title="`Bases y tarifas ${store.settings.withholdingYear.year}`" :padded="false">
        <template #actions><Badge v-if="!store.settings.withholdingYear.verified" variant="warning">Por validar con tu contador</Badge></template>
        <p class="px-5 pb-3 text-sm text-fg-muted">
          UVT {{ store.settings.withholdingYear.uvt.toLocaleString('es-CO') }} · ReteIVA {{ store.settings.withholdingYear.reteivaRate }} % del IVA
          <template v-if="store.settings.withholdingYear.period"> · Vigentes hoy: {{ store.settings.withholdingYear.period.label }}<span v-if="store.accountantMode" class="block text-xs">{{ store.settings.withholdingYear.period.source }}</span></template>
        </p>
        <Table caption="Conceptos de retención">
          <thead><tr><th>Concepto</th><th class="text-right">Desde</th><th class="text-right">Tarifa</th></tr></thead>
          <tbody>
            <tr v-for="c in store.settings.withholdingYear.concepts" :key="c.concept">
              <td>{{ c.label }}<span class="block text-xs text-fg-muted">{{ WITHHOLDING_CONCEPTS[c.concept]?.help }}</span></td>
              <td class="text-right tabular-nums">${{ c.basePesos.toLocaleString('es-CO') }}<span v-if="store.accountantMode" class="block text-xs text-fg-muted">{{ c.baseUvt }} UVT</span></td>
              <td class="text-right tabular-nums">
                {{ c.rate }} %<span v-if="c.aiu" class="text-xs text-fg-muted"> del AIU</span>
                <span v-if="c.nonDeclarantRate !== undefined && c.nonDeclarantRate !== null" class="block text-xs text-fg-muted">No declarantes {{ c.nonDeclarantRate }} %</span>
                <span v-if="c.naturalRate !== undefined && c.naturalRate !== null" class="block text-xs text-fg-muted">Personas naturales {{ c.naturalRate }} %<template v-if="c.highAmountRate"> ({{ c.highAmountRate }} % si pasan {{ c.highAmountUvt?.toLocaleString('es-CO') }} UVT en el año)</template></span>
              </td>
            </tr>
          </tbody>
        </Table>
      </Card>

      <Card title="Categorías de gasto" description="A qué cuenta contable va cada categoría. Ya vienen configuradas.">
        <template #actions><HelpTip title="Categorías" text="Cuando registras un gasto eliges una categoría sencilla (arriendo, publicidad…). Aquí decides a qué cuenta del PUC llega." align="end" /></template>
        <Alert v-if="!store.settings?.accountingConfigured" variant="info" class="mb-3">Configura primero la contabilidad para cambiar las cuentas.</Alert>
        <ul class="divide-y divide-border">
          <li v-for="c in store.settings?.expenseCategories ?? []" :key="c.category" class="grid gap-2 py-3 sm:grid-cols-[12rem_minmax(0,1fr)] sm:items-center">
            <label :for="`pur-set-acc-${c.category}`" class="text-sm font-medium">{{ c.label }}<span v-if="store.accountantMode" class="block text-xs font-normal text-fg-muted">Por defecto {{ c.defaultAccountCode }} · {{ WITHHOLDING_CONCEPTS[c.withholdingConcept]?.label }}</span></label>
            <AccountPicker :id="`pur-set-acc-${c.category}`" v-model="accounts[c.category]" :disabled="readonly || !store.settings?.accountingConfigured" :aria-label="`Cuenta de ${c.label}`" />
          </li>
        </ul>
      </Card>

      <p v-if="error" class="rounded-lg bg-danger/5 p-3 text-sm text-danger" role="alert">{{ error }}</p>
      <div v-if="!readonly" class="flex justify-end"><Button type="submit" :loading="saving">Guardar</Button></div>
    </form>
  </div>
</template>
