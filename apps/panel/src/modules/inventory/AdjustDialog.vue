<script setup lang="ts">
import { Minus, PackageOpen, Plus, Trash } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';
import VariantPicker, { type PickedVariant } from '@/components/VariantPicker.vue';
import Alert from '@/components/ui/Alert.vue';
import Button from '@/components/ui/Button.vue';
import Dialog from '@/components/ui/Dialog.vue';
import FormField from '@/components/ui/FormField.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import Textarea from '@/components/ui/Textarea.vue';
import { notifyError } from '@/lib/notify';
import { cn } from '@/lib/utils';
import { useLocationsStore } from '@/stores/locations';
import { toast } from '@/stores/toast';
import { inventoryApi } from './api';

const props = defineProps<{ open: boolean; preset?: { variantId: string; locationId: string; label: string; onHand?: number } | null; initialMode?: Mode }>();
const emit = defineEmits<{ 'update:open': [v: boolean]; done: [] }>();
const locations = useLocationsStore();

type Mode = 'IN' | 'OUT' | 'WASTE' | 'INITIAL';
const mode = ref<Mode>('IN');
const qty = ref<number | null>(1);
/** Costo por unidad del inventario inicial (vacío = el costo del producto). */
const unitCost = ref<number | null>(null);
const reason = ref('');
const locationId = ref<string>('');
const variant = ref<{ id: string; label: string } | null>(null);
const saving = ref(false);

watch(
  () => props.open,
  (o) => {
    if (!o) return;
    mode.value = props.initialMode ?? 'IN';
    qty.value = 1;
    unitCost.value = null;
    reason.value = mode.value === 'INITIAL' ? 'Inventario inicial' : '';
    locationId.value = props.preset?.locationId ?? locations.list[0]?.id ?? '';
    variant.value = props.preset ? { id: props.preset.variantId, label: props.preset.label } : null;
  },
  // Puede montarse ya abierto (p. ej. «?tipo=inicial» desde la importación o las entradas).
  { immediate: true },
);
// Si se abrió antes de que cargaran las sedes, toma la primera en cuanto lleguen.
watch(
  () => locations.list,
  (list) => {
    if (props.open && !locationId.value && list[0]) locationId.value = props.preset?.locationId ?? list[0].id;
  },
);

const delta = computed(() => (mode.value === 'IN' || mode.value === 'INITIAL' ? 1 : -1) * Math.abs(Number(qty.value) || 0));
watch(mode, (m, prev) => {
  if (m === 'INITIAL' && !reason.value.trim()) reason.value = 'Inventario inicial';
  if (prev === 'INITIAL' && reason.value === 'Inventario inicial') reason.value = '';
});
const open = computed({ get: () => props.open, set: (v: boolean) => emit('update:open', v) });

function pick(v: PickedVariant) {
  variant.value = { id: v.variantId, label: `${v.productName}${v.title !== 'Única' ? ` · ${v.title}` : ''}` };
}

async function save() {
  if (!variant.value || !locationId.value) return toast.error('Elige el producto y la sede');
  if (!delta.value) return toast.error('La cantidad debe ser mayor que cero');
  if (reason.value.trim().length < 3) return toast.error('Escribe el motivo (mínimo 3 caracteres)');
  const cost = unitCost.value === null || (unitCost.value as unknown) === '' ? undefined : Math.trunc(Number(unitCost.value));
  if (cost !== undefined && (!Number.isFinite(cost) || cost < 0)) return toast.error('El costo por unidad debe ser un valor en pesos, sin decimales');
  saving.value = true;
  try {
    const r = await inventoryApi.adjust({
      locationId: locationId.value,
      variantId: variant.value.id,
      quantity: delta.value,
      type: mode.value === 'WASTE' ? 'WASTE' : mode.value === 'INITIAL' ? 'INITIAL' : 'ADJUSTMENT',
      reason: reason.value.trim(),
      ...(mode.value === 'INITIAL' && cost !== undefined ? { unitCost: cost } : {}),
    });
    if (r.status === 'PENDING') toast.info('Ajuste enviado para aprobación', 'Un administrador debe aprobarlo antes de aplicar el cambio.');
    else toast.success('Ajuste aplicado');
    open.value = false;
    emit('done');
  } catch (e) {
    notifyError(e, 'No se pudo registrar el ajuste');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" title="Ajustar inventario" description="Corrige diferencias o registra mermas. Queda en el kardex y la auditoría.">
    <div class="space-y-4">
      <FormField v-if="!preset" label="Producto">
        <VariantPicker v-if="!variant" @pick="pick" />
        <div v-else class="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-sm">
          <span class="font-medium">{{ variant.label }}</span>
          <button type="button" class="text-primary hover:underline" @click="variant = null">Cambiar</button>
        </div>
      </FormField>
      <p v-else class="text-sm"><span class="font-medium text-fg">{{ preset.label }}</span><span v-if="preset.onHand !== undefined" class="text-fg-muted"> · {{ preset.onHand }} en bodega</span></p>
      <FormField v-if="!preset" label="Sede" for="adj-loc"><Select id="adj-loc" v-model="locationId" :options="locations.options" /></FormField>
      <div class="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Tipo de ajuste">
        <button
          v-for="m in [
            { v: 'IN', l: 'Sumar', i: Plus },
            { v: 'OUT', l: 'Restar', i: Minus },
            { v: 'WASTE', l: 'Merma', i: Trash },
            { v: 'INITIAL', l: 'Inventario inicial', i: PackageOpen },
          ] as const"
          :key="m.v"
          type="button"
          role="radio"
          :aria-checked="mode === m.v"
          :class="cn('flex items-center justify-center gap-1.5 rounded-lg border py-2 text-sm font-medium', mode === m.v ? 'border-primary bg-primary/5 text-primary' : 'border-border text-fg-muted')"
          @click="mode = m.v"
        >
          <component :is="m.i" class="h-4 w-4" aria-hidden="true" />{{ m.l }}
        </button>
      </div>
      <Alert v-if="mode === 'INITIAL'" variant="info" data-testid="adj-initial-help">
        Usa «Inventario inicial» para cargar la mercancía que ya tenías cuando empezaste a usar VendeYa. En la contabilidad queda como saldo con el que empiezas, no como ganancia.
      </Alert>
      <p v-else-if="mode === 'IN'" class="text-xs text-fg-muted">
        ¿Es la mercancía con la que empiezas? Elige <button type="button" class="font-medium text-primary hover:underline" @click="mode = 'INITIAL'">Inventario inicial</button>. Si es una compra a un proveedor, regístrala en Entradas.
      </p>
      <div class="grid gap-3 sm:grid-cols-2">
        <FormField label="Cantidad (unidades)" for="adj-qty">
          <Input id="adj-qty" v-model="qty" type="number" min="1" class="w-32" />
        </FormField>
        <FormField v-if="mode === 'INITIAL'" label="Costo por unidad" for="adj-cost" hint="Lo que te costó cada unidad. Si lo dejas vacío usamos el costo del producto." optional>
          <Input id="adj-cost" v-model="unitCost" type="number" min="0" step="1" prefix="$" class="w-40" />
        </FormField>
      </div>
      <FormField label="Motivo" for="adj-reason" required>
        <Textarea id="adj-reason" v-model="reason" :rows="2" maxlength="200" placeholder="Ej.: conteo físico, producto vencido, avería…" />
      </FormField>
      <Alert variant="info">Ajustes grandes de personal de bodega requieren aprobación de un administrador (ver Configuración › Ajustes).</Alert>
    </div>
    <template #footer>
      <Button variant="outline" @click="open = false">Cancelar</Button>
      <Button :loading="saving" @click="save">{{ delta >= 0 ? 'Sumar' : 'Restar' }} {{ Math.abs(delta) }} unidad(es)</Button>
    </template>
  </Dialog>
</template>
