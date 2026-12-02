<script setup lang="ts">
import { EXPENSE_CATEGORIES, formatCOP } from '@vendeya/shared';
import { FileText, Info, Package, Paperclip, Plus, Trash2, Wrench, X } from 'lucide-vue-next';
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import PageHeader from '@/components/PageHeader.vue';
import VariantPicker, { type PickedVariant } from '@/components/VariantPicker.vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import Checkbox from '@/components/ui/Checkbox.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Switch from '@/components/ui/Switch.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { toApiError } from '@/lib/errors';
import { useLocationsStore } from '@/stores/locations';
import { toast } from '@/stores/toast';
import HelpTip from '@/modules/accounting/components/HelpTip.vue';
import {
  addDays,
  applyUnit,
  asWholeExpenseLine,
  CATEGORY_OPTIONS,
  draftFromReceived,
  emptyPurchaseLine,
  friendlyError,
  lineTotals,
  purchaseFormErrors,
  purchasePayload,
  purchasesApi,
  receptionApi,
  TAX_OPTIONS,
  todayISO,
  unitOptions,
  withholdingExplanation,
  type DraftPurchaseLine,
  type PurchaseFormState,
  type PurchasePreview,
  type QuickSupplier,
} from '../api';
import SupplierPicker from '../components/SupplierPicker.vue';
import { usePurchasesStore } from '../store';

/**
 * Registrar una factura de compra: proveedor, número, fechas, sede y líneas (productos del catálogo o
 * gastos/servicios). El resumen (IVA, retenciones sugeridas y lo que quedas debiendo) lo calcula el servidor.
 * Con `?recibida=<id>` se prellena desde la factura electrónica cargada (borrador para revisar).
 */
const store = usePurchasesStore();
const locations = useLocationsStore();
const route = useRoute();
const router = useRouter();

const form = reactive<PurchaseFormState>({
  thirdPartyId: null,
  supplier: null,
  supplierInvoiceNumber: '',
  issueDate: todayISO(),
  dueDate: addDays(todayISO(), 30),
  locationId: '',
  cufe: '',
  receivedDocumentId: null,
  pendingReception: false,
  notes: '',
  noWithholdings: false,
  lines: [emptyPurchaseLine('product')],
});
const supplierLabel = ref<string | null>(null);
const tried = ref(false);
const saving = ref(false);
const serverError = ref<string | null>(null);
const duplicateId = ref<string | null>(null);
const files = ref<File[]>([]);
const preview = shallowRef<PurchasePreview | null>(null);
const previewError = ref<string | null>(null);
const previewing = ref(false);
const loadingDraft = ref(false);
const draftWarnings = ref<string[]>([]);

const errors = computed(() => purchaseFormErrors(form));
const shown = (k: string) => (tried.value ? errors.value[k] : undefined);
const ivaDeductible = computed(() => store.settings?.ivaDeductible ?? true);

onMounted(async () => {
  void store.ensure();
  await locations.ensure();
  if (!form.locationId) form.locationId = locations.list[0]?.id ?? '';
  const rid = typeof route.query.recibida === 'string' ? route.query.recibida : null;
  if (rid) await loadReceived(rid);
});

async function loadReceived(id: string) {
  loadingDraft.value = true;
  try {
    const doc = await receptionApi.get(id);
    if (doc.linked && doc.purchaseInvoiceId) {
      toast.info('Esta factura ya está registrada como compra');
      return void router.replace({ name: 'purchase-invoice', params: { id: doc.purchaseInvoiceId } });
    }
    const d = draftFromReceived(doc);
    Object.assign(form, d.form, { lines: d.lines.length ? d.lines : [emptyPurchaseLine()] });
    // Unidades de compra de los productos reconocidos (para cantidades decimales como 12,5 kg).
    const ids = [...new Set(form.lines.map((l) => l.variantId).filter((x): x is string => !!x))];
    if (ids.length) {
      try {
        const units = await purchasesApi.units(ids);
        for (const l of form.lines) l.units = units.find((u) => u.variantId === l.variantId) ?? null;
      } catch {
        // Sin unidades: el usuario puede registrar la línea como gasto por el total.
      }
    }
    if (!form.dueDate) form.dueDate = addDays(form.issueDate, 30);
    supplierLabel.value = d.supplierLabel;
    draftWarnings.value = doc.warnings ?? [];
  } catch (e) {
    serverError.value = friendlyError(e, 'No pudimos cargar la factura electrónica');
  } finally {
    loadingDraft.value = false;
  }
}

// ── Líneas ──
function addLine(kind: 'product' | 'expense') {
  form.lines.push(emptyPurchaseLine(kind));
}
function removeLine(i: number) {
  form.lines.splice(i, 1);
  if (!form.lines.length) form.lines.push(emptyPurchaseLine());
}
function setKind(l: DraftPurchaseLine, kind: 'product' | 'expense') {
  l.kind = kind;
  if (kind === 'expense') {
    if (!l.expenseCategory) l.expenseCategory = 'OTHER';
    if (!l.description && l.variantLabel) l.description = l.variantLabel.slice(0, 200);
  }
}
async function pickVariant(l: DraftPurchaseLine, v: PickedVariant) {
  l.variantId = v.variantId;
  l.variantLabel = `${v.productName}${v.title && v.title !== 'Única' ? ` · ${v.title}` : ''} · ${v.sku}`;
  l.units = null;
  applyUnit(l, null);
  try {
    l.units = (await purchasesApi.units([v.variantId]))[0] ?? null;
  } catch {
    l.units = null;
  }
}
function clearVariant(l: DraftPurchaseLine) {
  l.variantId = null;
  l.variantLabel = '';
  l.units = null;
  applyUnit(l, null);
}
const hasUnits = (l: DraftPurchaseLine) => (l.units?.units ?? []).some((u) => u.factor > 1);
function asExpense(i: number) {
  form.lines[i] = asWholeExpenseLine(form.lines[i]!);
}

// ── Proveedor ──
function clearQuickSupplier() {
  form.supplier = null;
}
function onPicked(t: { id: string; name: string } | null) {
  if (t) form.supplier = null;
  supplierLabel.value = t?.name ?? null;
}
const quickInitial = computed<Partial<QuickSupplier> | null>(() => form.supplier);

// ── Resumen del servidor ──
async function runPreview() {
  if (Object.keys(errors.value).length) {
    preview.value = null;
    return;
  }
  previewing.value = true;
  previewError.value = null;
  try {
    preview.value = await purchasesApi.preview(purchasePayload(form));
  } catch (e) {
    preview.value = null;
    previewError.value = friendlyError(e, 'No pudimos calcular el resumen');
  } finally {
    previewing.value = false;
  }
}
let previewTimer: ReturnType<typeof setTimeout> | undefined;
function schedulePreview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => void runPreview(), 500);
}
onBeforeUnmount(() => clearTimeout(previewTimer));
watch(() => JSON.stringify(purchasePayload(form)), schedulePreview);

const localTotal = computed(() => form.lines.reduce((s, l) => s + (lineTotals(l, ivaDeductible.value)?.total ?? 0), 0));

// ── Adjuntos ──
function onFiles(e: Event) {
  const el = e.target as HTMLInputElement;
  files.value = [...files.value, ...Array.from(el.files ?? [])].slice(0, 10);
  el.value = '';
}

async function submit() {
  tried.value = true;
  serverError.value = null;
  duplicateId.value = null;
  if (Object.keys(errors.value).length) return;
  saving.value = true;
  try {
    const inv = await purchasesApi.create(purchasePayload(form));
    let failed = 0;
    for (const f of files.value) {
      try {
        await purchasesApi.attach(inv.id, f);
      } catch {
        failed += 1;
      }
    }
    toast.success('Compra registrada', failed ? `${failed} adjunto(s) no se pudieron subir; súbelos desde el detalle.` : `Le debes ${formatCOP(inv.balance ?? inv.payable ?? 0)} a ${inv.supplier?.name ?? 'tu proveedor'}.`);
    await router.push({ name: 'purchase-invoice', params: { id: inv.id }, query: inv.suggestSupportDocument ? { soporte: '1' } : {} });
  } catch (e) {
    const err = toApiError(e);
    serverError.value = friendlyError(e, 'No se pudo registrar la compra');
    if (err.code === 'DUPLICATE_PURCHASE' && typeof err.details?.invoiceId === 'string') duplicateId.value = err.details.invoiceId;
  } finally {
    saving.value = false;
  }
}

defineExpose({ form, runPreview, submit });
</script>

<template>
  <div>
    <PageHeader title="Registrar compra" description="Copia los datos de la factura del proveedor. Mientras escribes te mostramos el IVA, las retenciones y cuánto le quedas debiendo." :back="{ name: 'purchases' }" back-label="Compras y gastos">
      <template #actions>
        <Button variant="outline" :to="{ name: 'purchases-received' }"><FileText class="h-4 w-4" /> Cargar factura electrónica</Button>
      </template>
    </PageHeader>

    <Alert v-if="form.receivedDocumentId" variant="info" class="mb-4" title="Borrador desde la factura electrónica">
      Revisa los productos: los que no reconocimos elígelos del catálogo o márcalos como gasto. Recordaremos tus elecciones para la próxima factura de este proveedor.
      <ul v-if="draftWarnings.length" class="mt-1 list-disc pl-5 text-xs">
        <li v-for="w in draftWarnings" :key="w">{{ w }}</li>
      </ul>
    </Alert>

    <form class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]" novalidate @submit.prevent="submit">
      <div class="min-w-0 space-y-6">
        <Card title="Proveedor y factura">
          <div class="space-y-4">
            <FormField label="Proveedor" for="pur-supplier" :error="shown('supplier')" required>
              <div v-if="form.supplier" class="flex items-center gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-sm" data-testid="pur-quick-supplier">
                <span class="min-w-0 flex-1"><strong>{{ form.supplier.name }}</strong> · {{ form.supplier.docType }} {{ form.supplier.docNumber }} <span class="text-fg-muted">(proveedor nuevo: se crea al registrar)</span></span>
                <Button variant="ghost" size="icon-sm" aria-label="Elegir otro proveedor" @click="clearQuickSupplier"><X class="h-4 w-4" /></Button>
              </div>
              <SupplierPicker v-else id="pur-supplier" v-model="form.thirdPartyId" :selected-label="supplierLabel" :invalid="!!shown('supplier')" :can-create="store.canManage" :initial="quickInitial" @picked="onPicked" />
            </FormField>
            <div class="grid gap-4 sm:grid-cols-2">
              <FormField label="Número de la factura" for="pur-number" :error="shown('supplierInvoiceNumber')" required>
                <Input id="pur-number" v-model="form.supplierInvoiceNumber" maxlength="40" placeholder="FE-1234" :invalid="!!shown('supplierInvoiceNumber')" />
              </FormField>
              <FormField label="Sede donde llega" for="pur-location" :error="shown('locationId')" required>
                <Select id="pur-location" v-model="form.locationId" :options="locations.options" placeholder="Elige la sede" :invalid="!!shown('locationId')" />
              </FormField>
              <FormField label="Fecha de la factura" for="pur-issue" :error="shown('issueDate')" required>
                <Input id="pur-issue" v-model="form.issueDate" type="date" :invalid="!!shown('issueDate')" />
              </FormField>
              <FormField label="Fecha de vencimiento" for="pur-due" :error="shown('dueDate')" hint="Cuándo le tienes que pagar. Si la dejas vacía son 30 días.">
                <Input id="pur-due" v-model="form.dueDate" type="date" :min="form.issueDate" :invalid="!!shown('dueDate')" />
              </FormField>
            </div>
            <FormField label="CUFE" for="pur-cufe" :error="shown('cufe')" optional hint="El código largo de la factura electrónica. Si no tiene, puede que necesites documento soporte.">
              <Input id="pur-cufe" v-model="form.cufe" maxlength="128" autocomplete="off" :invalid="!!shown('cufe')" />
            </FormField>
          </div>
        </Card>

        <Card title="Lo que compraste" description="Productos del catálogo (entran al inventario) o gastos y servicios.">
          <p v-if="loadingDraft" class="text-sm text-fg-muted" aria-live="polite">Cargando la factura…</p>
          <ul class="space-y-4" data-testid="pur-lines">
            <li v-for="(l, i) in form.lines" :key="l.key" class="rounded-lg border border-border p-3" :data-testid="`pur-line-${i}`">
              <div class="mb-3 flex flex-wrap items-center gap-2">
                <div role="radiogroup" :aria-label="`Tipo de la línea ${i + 1}`" class="inline-flex rounded-lg border border-border p-0.5">
                  <button type="button" role="radio" :aria-checked="l.kind === 'product'" :class="['inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium', l.kind === 'product' ? 'bg-primary text-primary-fg' : 'text-fg-muted hover:text-fg']" @click="setKind(l, 'product')">
                    <Package class="h-3.5 w-3.5" aria-hidden="true" /> Producto
                  </button>
                  <button type="button" role="radio" :aria-checked="l.kind === 'expense'" :class="['inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium', l.kind === 'expense' ? 'bg-primary text-primary-fg' : 'text-fg-muted hover:text-fg']" :data-testid="`pur-line-${i}-expense`" @click="setKind(l, 'expense')">
                    <Wrench class="h-3.5 w-3.5" aria-hidden="true" /> Gasto o servicio
                  </button>
                </div>
                <span v-if="form.receivedDocumentId && l.description" class="min-w-0 flex-1 truncate text-xs text-fg-muted">En la factura: {{ l.description }}<template v-if="l.supplierCode"> · código {{ l.supplierCode }}</template></span>
                <Button variant="ghost" size="icon-sm" class="ml-auto" :aria-label="`Quitar la línea ${i + 1}`" @click="removeLine(i)"><Trash2 class="h-4 w-4" /></Button>
              </div>

              <div v-if="l.kind === 'product'" class="mb-3">
                <div v-if="l.variantId" class="flex items-center gap-2 rounded-lg bg-muted/40 px-3 py-2 text-sm">
                  <span class="min-w-0 flex-1 truncate font-medium">{{ l.variantLabel || 'Producto elegido' }}</span>
                  <Button variant="ghost" size="sm" @click="clearVariant(l)">Cambiar</Button>
                </div>
                <VariantPicker v-else placeholder="Busca el producto de tu catálogo (nombre, SKU o código)" @pick="pickVariant(l, $event)" />
              </div>
              <div v-else class="mb-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
                <FormField label="¿Qué compraste?" :for="`pur-l-desc-${l.key}`">
                  <Input :id="`pur-l-desc-${l.key}`" v-model="l.description" maxlength="200" placeholder="Ej.: mantenimiento del aire acondicionado" />
                </FormField>
                <FormField label="Categoría" :for="`pur-l-cat-${l.key}`">
                  <Select :id="`pur-l-cat-${l.key}`" v-model="l.expenseCategory" :options="CATEGORY_OPTIONS" />
                </FormField>
              </div>

              <div class="grid grid-cols-2 gap-3" :class="l.kind === 'product' && hasUnits(l) ? 'sm:grid-cols-5' : 'sm:grid-cols-4'">
                <FormField label="Cantidad" :for="`pur-l-qty-${l.key}`" :hint="l.kind === 'product' ? 'Puedes usar decimales (12,5)' : undefined">
                  <Input :id="`pur-l-qty-${l.key}`" v-model="l.quantity" type="number" :min="l.kind === 'product' ? '0.001' : '1'" :step="l.kind === 'product' ? '0.001' : '1'" :inputmode="l.kind === 'product' ? 'decimal' : 'numeric'" :data-testid="`pur-line-${i}-qty`" />
                </FormField>
                <FormField v-if="l.kind === 'product' && hasUnits(l)" label="Unidad de compra" :for="`pur-l-unit-${l.key}`">
                  <Select :id="`pur-l-unit-${l.key}`" :model-value="l.saleUnitId ?? ''" :options="unitOptions(l)" :data-testid="`pur-line-${i}-unit`" @update:model-value="applyUnit(l, ($event as string) || null)" />
                </FormField>
                <FormField :label="l.unitName ? `Costo por ${l.unitName} sin IVA` : 'Costo unitario sin IVA'" :for="`pur-l-cost-${l.key}`"><Input :id="`pur-l-cost-${l.key}`" v-model="l.unitCost" type="number" min="0" step="1" inputmode="numeric" prefix="$" /></FormField>
                <FormField label="Descuento" :for="`pur-l-disc-${l.key}`"><Input :id="`pur-l-disc-${l.key}`" v-model="l.discount" type="number" min="0" step="1" inputmode="numeric" prefix="$" /></FormField>
                <FormField label="IVA" :for="`pur-l-tax-${l.key}`"><Select :id="`pur-l-tax-${l.key}`" v-model="l.taxCode" :options="TAX_OPTIONS" /></FormField>
              </div>
              <p v-if="l.kind === 'product' && l.unitFactor && l.unitFactor > 1 && lineTotals(l, ivaDeductible)" class="mt-2 text-xs text-fg-muted" :data-testid="`pur-line-${i}-base-qty`">
                Entran al inventario {{ Math.round(Number(l.quantity) * l.unitFactor).toLocaleString('es-CO') }} {{ l.units?.baseUnitName ?? 'unidades' }}.
              </p>
              <p v-if="lineTotals(l, ivaDeductible)" class="mt-2 text-right text-xs text-fg-muted">
                Base {{ formatCOP(lineTotals(l, ivaDeductible)!.base) }} + impuesto {{ formatCOP(lineTotals(l, ivaDeductible)!.tax) }} = <strong class="text-fg">{{ formatCOP(lineTotals(l, ivaDeductible)!.total) }}</strong>
              </p>
              <div v-if="shown(`line-${i}`)" class="mt-2 flex flex-wrap items-center gap-2">
                <p class="text-xs text-danger" role="alert">{{ shown(`line-${i}`) }}</p>
                <Button v-if="l.sourceQuantity" size="sm" variant="outline" @click="asExpense(i)">Registrar como gasto por el total</Button>
              </div>
              <p v-if="l.kind === 'expense' && l.expenseCategory && store.accountantMode" class="mt-1 text-xs text-fg-muted">Cuenta PUC por defecto: {{ EXPENSE_CATEGORIES[l.expenseCategory].account }}</p>
            </li>
          </ul>
          <p v-if="shown('lines')" class="mt-2 text-xs text-danger" role="alert">{{ shown('lines') }}</p>
          <div class="mt-4 flex flex-wrap gap-2">
            <Button variant="outline" size="sm" data-testid="pur-add-product" @click="addLine('product')"><Plus class="h-4 w-4" /> Producto</Button>
            <Button variant="outline" size="sm" data-testid="pur-add-expense" @click="addLine('expense')"><Plus class="h-4 w-4" /> Gasto o servicio</Button>
          </div>
        </Card>

        <Card>
          <div class="space-y-4">
            <Switch id="pur-pending" v-model="form.pendingReception" label="La mercancía aún no ha llegado" description="Queda «por recibir»: entra al inventario cuando alguien de la bodega confirme que llegó." />
            <FormField label="Notas" for="pur-notes" optional><Textarea id="pur-notes" v-model="form.notes" :rows="2" maxlength="500" /></FormField>
            <div>
              <label for="pur-files" class="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-primary hover:underline"><Paperclip class="h-4 w-4" aria-hidden="true" /> Adjuntar la factura (PDF, XML o foto)</label>
              <input id="pur-files" type="file" class="sr-only" accept="application/pdf,.xml,text/xml,application/xml,image/*" multiple @change="onFiles" />
              <ul v-if="files.length" class="mt-2 space-y-1 text-sm">
                <li v-for="(f, i) in files" :key="`${f.name}-${i}`" class="flex items-center gap-2">
                  <span class="min-w-0 flex-1 truncate">{{ f.name }}</span>
                  <Button variant="ghost" size="icon-sm" :aria-label="`Quitar ${f.name}`" @click="files.splice(i, 1)"><X class="h-3.5 w-3.5" /></Button>
                </li>
              </ul>
            </div>
          </div>
        </Card>
      </div>

      <aside class="lg:sticky lg:top-20 lg:self-start">
        <Card title="Resumen" data-testid="pur-summary">
          <div aria-live="polite" class="space-y-3 text-sm">
            <p v-if="previewing && !preview" class="text-fg-muted">Calculando…</p>
            <p v-else-if="!preview" class="text-fg-muted">
              Total aproximado: <strong class="text-fg">{{ formatCOP(localTotal) }}</strong>. Completa el proveedor, la sede y las líneas para ver las retenciones.
            </p>
            <template v-else>
              <dl class="space-y-1.5" :class="previewing && 'opacity-60'">
                <div class="flex justify-between"><dt>{{ store.term('Valor sin IVA', 'Subtotal (base gravable)') }}</dt><dd class="tabular-nums">{{ formatCOP(preview.totals.subtotal) }}</dd></div>
                <div v-if="preview.totals.discount" class="flex justify-between text-fg-muted"><dt>Descuentos</dt><dd class="tabular-nums">−{{ formatCOP(preview.totals.discount) }}</dd></div>
                <div class="flex justify-between">
                  <dt class="flex items-center gap-1">{{ store.term('IVA', 'IVA (24080201 descontable)') }}<HelpTip title="IVA de la compra" text="El IVA que pagas en las compras lo puedes descontar del IVA de tus ventas si eres responsable de IVA. Si no, se suma al costo." /></dt>
                  <dd class="tabular-nums">{{ formatCOP(preview.totals.tax) }}</dd>
                </div>
                <div class="flex justify-between font-medium"><dt>Total de la factura</dt><dd class="tabular-nums" data-testid="pur-total">{{ formatCOP(preview.totals.total) }}</dd></div>
              </dl>
              <div v-if="preview.withholdings.length" class="rounded-lg bg-muted/50 p-3" data-testid="pur-withholdings">
                <p class="flex items-center gap-1 font-medium">Retenciones sugeridas<HelpTip title="Retenciones" text="Si eres agente de retención, le descuentas una parte al proveedor y se la pagas a la DIAN o al municipio a nombre de él." align="end" /></p>
                <ul class="mt-1 space-y-1.5">
                  <li v-for="w in preview.withholdings" :key="`${w.kind}-${w.concept}`">
                    <span class="flex justify-between gap-2"><span>{{ w.label }}</span><span class="tabular-nums">−{{ formatCOP(w.amount) }}</span></span>
                    <span class="block text-xs text-fg-muted">{{ withholdingExplanation(w, formatCOP) }}</span>
                  </li>
                </ul>
              </div>
              <ul v-if="preview.notes?.length || (preview.reteIva && !preview.reteIva.retains && preview.reteIva.ruleId !== 'NOT_AGENT')" class="space-y-1 text-xs text-fg-muted" data-testid="pur-wh-notes">
                <li v-if="preview.reteIva && !preview.reteIva.retains && preview.reteIva.ruleId !== 'NOT_AGENT'">{{ preview.reteIva.reason }}</li>
                <li v-for="n in preview.notes" :key="n">{{ n }}</li>
              </ul>
              <label class="flex items-start gap-2 text-xs">
                <Checkbox id="pur-no-wh" v-model="form.noWithholdings" />
                <span>No aplicar retenciones en esta compra</span>
              </label>
              <div class="flex justify-between border-t border-border pt-2 text-base font-semibold"><span>{{ store.term('Le quedas debiendo', 'Cuenta por pagar (22050501)') }}</span><span class="tabular-nums" data-testid="pur-payable">{{ formatCOP(preview.totals.payable) }}</span></div>
              <Alert v-if="preview.suggestSupportDocument" variant="warning" :icon="Info" title="Este proveedor no factura" data-testid="pur-suggest-ds">
                Es persona natural no responsable de IVA y no hay CUFE: para llevar la compra como costo debes generar un documento soporte. Te lo ofrecemos al registrar.
              </Alert>
            </template>
            <p v-if="previewError" class="text-xs text-danger" role="alert">{{ previewError }}</p>
          </div>
          <template #footer>
            <div class="w-full space-y-2" aria-live="assertive">
              <p v-if="serverError" class="rounded-lg bg-danger/5 p-3 text-sm text-danger" role="alert">
                {{ serverError }}
                <RouterLink v-if="duplicateId" :to="{ name: 'purchase-invoice', params: { id: duplicateId } }" class="ml-1 font-medium underline">Ver la compra</RouterLink>
              </p>
              <p v-if="tried && Object.keys(errors).length" class="text-xs text-danger" role="alert">Revisa los campos marcados.</p>
              <Button type="submit" block size="lg" :loading="saving" :disabled="!store.canManage" data-testid="pur-submit">Registrar compra</Button>
            </div>
          </template>
        </Card>
      </aside>
    </form>
  </div>
</template>
