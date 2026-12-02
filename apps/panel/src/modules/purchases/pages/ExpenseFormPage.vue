<script setup lang="ts">
import { EXPENSE_CATEGORIES, formatCOP, type ExpenseCategory } from '@vendeya/shared';
import { Camera, CheckCircle2, Sparkles, X } from 'lucide-vue-next';
import { computed, onMounted, reactive, ref } from 'vue';
import PageHeader from '@/components/PageHeader.vue';
import PlanLock from '@/components/PlanLock.vue';
import Button from '@/components/ui/Button.vue';
import Card from '@/components/ui/Card.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import { cn } from '@/lib/utils';
import { useLocationsStore } from '@/stores/locations';
import { expenseErrors, expensePayload, friendlyError, purchasesApi, todayISO, type ExpenseFormState, type PurchaseInvoice } from '../api';
import PaidFromField from '../components/PaidFromField.vue';
import SupplierPicker from '../components/SupplierPicker.vue';
import { usePurchasesStore } from '../store';

/** Gasto rápido desde el celular: valor, categoría, de dónde salió el dinero (o a crédito) y la foto del recibo. */
const store = usePurchasesStore();
const locations = useLocationsStore();

const blank = (): ExpenseFormState => ({ amount: null, iva: null, date: todayISO(), category: '', description: '', onCredit: false, method: 'CASH', fromAccountId: null, thirdPartyId: null, supplierInvoiceNumber: '', dueDate: '', locationId: locations.list.length === 1 ? locations.list[0]!.id : '' });
const form = reactive<ExpenseFormState>(blank());
const photo = ref<File | null>(null);
const tried = ref(false);
const saving = ref(false);
const reading = ref(false);
const serverError = ref<string | null>(null);
const aiNote = ref<string | null>(null);
const saved = ref<PurchaseInvoice | null>(null);
const photoFailed = ref(false);
const more = ref(false);
const supplierLabel = ref<string | null>(null);

onMounted(async () => {
  await locations.ensure();
  if (!form.locationId && locations.list.length === 1) form.locationId = locations.list[0]!.id;
});

const errors = computed(() => expenseErrors(form));
const shown = (k: string) => (tried.value ? errors.value[k] : undefined);
const categories = Object.keys(EXPENSE_CATEGORIES) as ExpenseCategory[];
const locationOptions = computed(() => [{ value: '', label: 'Sin sede' }, ...locations.options]);

function onPhoto(e: Event) {
  const el = e.target as HTMLInputElement;
  photo.value = el.files?.[0] ?? null;
  el.value = '';
}

async function readWithAi() {
  if (!photo.value) return;
  reading.value = true;
  aiNote.value = null;
  try {
    const r = await purchasesApi.aiDraft(photo.value);
    const d = r.draft;
    if (d.amount) form.amount = d.amount;
    if (d.iva) form.iva = d.iva;
    if (d.date) form.date = d.date;
    if (d.category && d.category in EXPENSE_CATEGORIES) form.category = d.category;
    if (d.description) form.description = d.description.slice(0, 200);
    if (d.supplierInvoiceNumber) form.supplierInvoiceNumber = d.supplierInvoiceNumber;
    const who = [d.supplierName, d.supplierDocument].filter(Boolean).join(' · ');
    aiNote.value = `Revisa los datos antes de guardar.${who ? ` En el recibo aparece: ${who}.` : ''}${r.note ? ` ${r.note}` : ''}`;
  } catch (e) {
    aiNote.value = friendlyError(e, 'No pudimos leer la foto. Escribe los datos.');
  } finally {
    reading.value = false;
  }
}

async function submit() {
  tried.value = true;
  serverError.value = null;
  if (Object.keys(errors.value).length) return;
  saving.value = true;
  try {
    const inv = await purchasesApi.createExpense(expensePayload(form));
    photoFailed.value = false;
    if (photo.value) {
      try {
        await purchasesApi.attach(inv.id, photo.value);
      } catch {
        photoFailed.value = true;
      }
    }
    saved.value = inv;
  } catch (e) {
    serverError.value = friendlyError(e, 'No se pudo registrar el gasto');
  } finally {
    saving.value = false;
  }
}

function another() {
  Object.assign(form, blank());
  photo.value = null;
  tried.value = false;
  saved.value = null;
  aiNote.value = null;
  supplierLabel.value = null;
}

defineExpose({ form, submit, photo });
</script>

<template>
  <div class="mx-auto max-w-xl pb-24 sm:pb-0">
    <PageHeader title="Registrar gasto" description="Arriendo, servicios, transporte, papelería… En menos de un minuto." :back="{ name: 'purchases' }" back-label="Compras y gastos" />

    <Card v-if="saved" data-testid="exp-success">
      <div class="flex flex-col items-center gap-3 py-6 text-center" role="status" aria-live="polite">
        <CheckCircle2 class="h-12 w-12 text-success" aria-hidden="true" />
        <p class="text-lg font-semibold">Gasto registrado</p>
        <p class="text-sm text-fg-muted">
          {{ formatCOP(saved.total ?? form.amount ?? 0) }} en {{ saved.expenseCategoryLabel ?? (form.category ? EXPENSE_CATEGORIES[form.category as ExpenseCategory].label : '') }}.
          {{ form.onCredit ? 'Quedó por pagar al proveedor.' : 'Ya quedó pagado.' }}
        </p>
        <p v-if="photoFailed" class="text-sm text-warning">La foto no se pudo subir; adjúntala desde el detalle.</p>
        <div class="flex w-full flex-col gap-2 sm:flex-row sm:justify-center">
          <Button size="lg" data-testid="exp-another" @click="another">Registrar otro</Button>
          <Button size="lg" variant="outline" :to="{ name: 'purchase-invoice', params: { id: saved.id } }">Ver el gasto</Button>
        </div>
      </div>
    </Card>

    <form v-else class="space-y-5" novalidate @submit.prevent="submit">
      <Card>
        <div class="space-y-5">
          <FormField label="¿Cuánto pagaste?" for="exp-amount" :error="shown('amount')" required hint="Con IVA incluido, como dice el recibo.">
            <Input id="exp-amount" v-model="form.amount" type="number" min="1" step="1" inputmode="numeric" prefix="$" class="h-12 text-lg" :invalid="!!shown('amount')" data-autofocus />
          </FormField>

          <fieldset>
            <legend class="text-[13px] font-medium text-fg">¿En qué gastaste? <span class="text-danger" aria-hidden="true">*</span></legend>
            <div class="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Categoría del gasto">
              <button
                v-for="c in categories"
                :key="c"
                type="button"
                role="radio"
                :aria-checked="form.category === c"
                :data-testid="`exp-cat-${c}`"
                :class="cn('min-h-[2.5rem] rounded-full border px-3.5 text-sm', form.category === c ? 'border-primary bg-primary text-primary-fg' : 'border-border bg-surface text-fg hover:bg-muted')"
                @click="form.category = c"
              >
                {{ EXPENSE_CATEGORIES[c].label }}
              </button>
            </div>
            <p v-if="shown('category')" class="mt-1 text-xs text-danger" role="alert">{{ shown('category') }}</p>
            <p v-if="form.category && store.accountantMode" class="mt-1 text-xs text-fg-muted">Cuenta PUC: {{ EXPENSE_CATEGORIES[form.category as ExpenseCategory].account }}</p>
          </fieldset>

          <FormField label="Descripción" for="exp-desc" optional :error="shown('description')">
            <Input id="exp-desc" v-model="form.description" maxlength="200" :placeholder="form.category ? EXPENSE_CATEGORIES[form.category as ExpenseCategory].label : 'Ej.: recibo de la luz de noviembre'" />
          </FormField>

          <FormField label="Fecha" for="exp-date" :error="shown('date')" required><Input id="exp-date" v-model="form.date" type="date" :max="todayISO()" /></FormField>
        </div>
      </Card>

      <Card>
        <fieldset class="space-y-4">
          <legend class="text-[13px] font-medium text-fg">¿Ya lo pagaste?</legend>
          <div class="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Forma de pago">
            <button type="button" role="radio" :aria-checked="!form.onCredit" data-testid="exp-paid" :class="cn('min-h-[3rem] rounded-lg border text-sm font-medium', !form.onCredit ? 'border-primary bg-primary/10 text-primary' : 'border-border')" @click="form.onCredit = false">Sí, ya lo pagué</button>
            <button type="button" role="radio" :aria-checked="form.onCredit" data-testid="exp-credit" :class="cn('min-h-[3rem] rounded-lg border text-sm font-medium', form.onCredit ? 'border-primary bg-primary/10 text-primary' : 'border-border')" @click="form.onCredit = true">No, lo debo (a crédito)</button>
          </div>
          <PaidFromField v-if="!form.onCredit" v-model:method="form.method" v-model:account-id="form.fromAccountId" id-prefix="exp-from" />
          <FormField :label="form.onCredit ? '¿A quién le debes?' : 'Proveedor'" for="exp-supplier" :error="shown('supplier')" :required="form.onCredit" :optional="!form.onCredit">
            <SupplierPicker id="exp-supplier" v-model="form.thirdPartyId" :selected-label="supplierLabel" :invalid="!!shown('supplier')" @picked="supplierLabel = $event?.name ?? null" />
          </FormField>
          <FormField v-if="form.onCredit" label="¿Cuándo lo pagas?" for="exp-due" optional hint="Si la dejas vacía son 30 días."><Input id="exp-due" v-model="form.dueDate" type="date" :min="form.date" /></FormField>
        </fieldset>
      </Card>

      <Card>
        <div class="space-y-4">
          <div>
            <p class="text-[13px] font-medium text-fg">Foto del recibo <span class="font-normal text-fg-muted">(opcional)</span></p>
            <div class="mt-2 flex flex-wrap items-center gap-2">
              <label for="exp-photo" class="inline-flex min-h-[2.75rem] cursor-pointer items-center gap-2 rounded-lg border border-border bg-surface px-4 text-sm font-medium shadow-sm hover:bg-muted focus-within:ring-2 focus-within:ring-ring">
                <Camera class="h-4 w-4" aria-hidden="true" /> {{ photo ? 'Cambiar foto' : 'Tomar o elegir foto' }}
              </label>
              <input id="exp-photo" type="file" class="sr-only" accept="image/*,application/pdf" capture="environment" @change="onPhoto" />
              <span v-if="photo" class="flex min-w-0 items-center gap-1 text-sm">
                <span class="truncate">{{ photo.name }}</span>
                <Button variant="ghost" size="icon-sm" aria-label="Quitar la foto" @click="photo = null"><X class="h-3.5 w-3.5" /></Button>
              </span>
            </div>
            <div class="mt-3">
              <Button v-if="store.hasAi" variant="outline" :disabled="!photo" :loading="reading" data-testid="exp-ai" @click="readWithAi"><Sparkles class="h-4 w-4" /> Leer la foto con IA</Button>
              <PlanLock v-else feature="ai" compact />
            </div>
            <p v-if="aiNote" class="mt-2 rounded-lg bg-primary/5 p-2 text-xs" aria-live="polite">{{ aiNote }}</p>
          </div>

          <button type="button" class="text-sm font-medium text-primary hover:underline" :aria-expanded="more" @click="more = !more">{{ more ? 'Menos datos' : 'Más datos (IVA, número de factura, sede)' }}</button>
          <div v-show="more" class="grid gap-4 sm:grid-cols-2">
            <FormField label="IVA incluido" for="exp-iva" :error="shown('iva')" optional hint="Si el recibo lo discrimina."><Input id="exp-iva" v-model="form.iva" type="number" min="0" step="1" inputmode="numeric" prefix="$" :invalid="!!shown('iva')" /></FormField>
            <FormField label="Número de factura" for="exp-number" :error="shown('supplierInvoiceNumber')" optional><Input id="exp-number" v-model="form.supplierInvoiceNumber" maxlength="40" /></FormField>
            <FormField label="Sede" for="exp-location" optional><Select id="exp-location" v-model="form.locationId" :options="locationOptions" /></FormField>
          </div>
        </div>
      </Card>

      <p v-if="serverError" class="rounded-lg bg-danger/5 p-3 text-sm text-danger" role="alert">{{ serverError }}</p>
      <div class="fixed inset-x-0 bottom-16 z-20 border-t border-border bg-surface/95 p-3 backdrop-blur sm:static sm:border-0 sm:bg-transparent sm:p-0">
        <Button type="submit" block size="lg" :loading="saving" data-testid="exp-submit">Guardar gasto{{ form.amount ? ` de ${formatCOP(form.amount)}` : '' }}</Button>
      </div>
    </form>
  </div>
</template>
