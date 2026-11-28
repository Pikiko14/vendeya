<script setup lang="ts">
import { Minus, Plus, Trash } from 'lucide-vue-next';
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

const props = defineProps<{ open: boolean; preset?: { variantId: string; locationId: string; label: string; onHand?: number } | null }>();
const emit = defineEmits<{ 'update:open': [v: boolean]; done: [] }>();
const locations = useLocationsStore();

type Mode = 'IN' | 'OUT' | 'WASTE';
const mode = ref<Mode>('IN');
const qty = ref<number | null>(1);
const reason = ref('');
const locationId = ref<string>('');
const variant = ref<{ id: string; label: string } | null>(null);
const saving = ref(false);

watch(
  () => props.open,
  (o) => {
    if (!o) return;
    mode.value = 'IN';
    qty.value = 1;
    reason.value = '';
    locationId.value = props.preset?.locationId ?? locations.list[0]?.id ?? '';
    variant.value = props.preset ? { id: props.preset.variantId, label: props.preset.label } : null;
  },
);

const delta = computed(() => (mode.value === 'IN' ? 1 : -1) * Math.abs(Number(qty.value) || 0));
const open = computed({ get: () => props.open, set: (v: boolean) => emit('update:open', v) });

function pick(v: PickedVariant) {
  variant.value = { id: v.variantId, label: `${v.productName}${v.title !== 'Única' ? ` · ${v.title}` : ''}` };
}

async function save() {
  if (!variant.value || !locationId.value) return toast.error('Elige el producto y la sede');
  if (!delta.value) return toast.error('La cantidad debe ser mayor que cero');
  if (reason.value.trim().length < 3) return toast.error('Escribe el motivo (mínimo 3 caracteres)');
  saving.value = true;
  try {
    const r = await inventoryApi.adjust({
      locationId: locationId.value,
      variantId: variant.value.id,
      quantity: delta.value,
      type: mode.value === 'WASTE' ? 'WASTE' : 'ADJUSTMENT',
      reason: reason.value.trim(),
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
      <div class="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Tipo de ajuste">
        <button
          v-for="m in [
            { v: 'IN', l: 'Sumar', i: Plus },
            { v: 'OUT', l: 'Restar', i: Minus },
            { v: 'WASTE', l: 'Merma', i: Trash },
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
      <FormField label="Cantidad (unidades)" for="adj-qty">
        <Input id="adj-qty" v-model="qty" type="number" min="1" class="w-32" />
      </FormField>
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
