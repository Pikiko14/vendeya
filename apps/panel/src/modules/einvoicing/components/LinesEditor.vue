<script setup lang="ts">
import { TAX_CODES, type TaxCode } from '@vendeya/shared';
import { Plus, Trash2 } from 'lucide-vue-next';
import { useId } from 'vue';
import Button from '@/components/ui/Button.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import { blankLine, type LineForm } from '../lines';

/** Editor de líneas en pesos, con IVA/INC incluido en el precio (igual que en los pedidos). */
const lines = defineModel<LineForm[]>({ required: true });
withDefaults(defineProps<{ discount?: boolean; max?: number }>(), { discount: true, max: 100 });

const uid = useId();
const taxOptions = (Object.keys(TAX_CODES) as TaxCode[]).map((k) => ({ value: k, label: TAX_CODES[k].label }));
const add = () => (lines.value = [...lines.value, blankLine(lines.value.at(-1)?.taxCode)]);
const remove = (key: number) => (lines.value = lines.value.filter((l) => l.key !== key));
</script>

<template>
  <div class="space-y-3">
    <div v-for="(l, i) in lines" :key="l.key" class="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-12">
      <div class="sm:col-span-12 lg:col-span-4">
        <label :for="`${uid}-d-${l.key}`" class="mb-1 block text-xs font-medium text-fg-muted">Descripción</label>
        <Input :id="`${uid}-d-${l.key}`" v-model="l.description" maxlength="300" placeholder="Producto o servicio" />
      </div>
      <div class="sm:col-span-3 lg:col-span-1">
        <label :for="`${uid}-q-${l.key}`" class="mb-1 block text-xs font-medium text-fg-muted">Cant.</label>
        <Input :id="`${uid}-q-${l.key}`" v-model="l.quantity" type="number" min="1" step="1" inputmode="numeric" />
      </div>
      <div class="sm:col-span-4 lg:col-span-2">
        <label :for="`${uid}-p-${l.key}`" class="mb-1 block text-xs font-medium text-fg-muted">Precio unitario (imp. incl.)</label>
        <Input :id="`${uid}-p-${l.key}`" v-model="l.unitPrice" type="number" min="0" step="0.01" prefix="$" />
      </div>
      <div v-if="discount" class="sm:col-span-5 lg:col-span-2">
        <label :for="`${uid}-x-${l.key}`" class="mb-1 block text-xs font-medium text-fg-muted">Descuento de la línea</label>
        <Input :id="`${uid}-x-${l.key}`" v-model="l.discount" type="number" min="0" step="0.01" prefix="$" />
      </div>
      <div :class="discount ? 'sm:col-span-10 lg:col-span-2' : 'sm:col-span-4 lg:col-span-4'">
        <label :for="`${uid}-t-${l.key}`" class="mb-1 block text-xs font-medium text-fg-muted">Impuesto</label>
        <Select :id="`${uid}-t-${l.key}`" v-model="l.taxCode" :options="taxOptions" />
      </div>
      <div class="flex items-end justify-end sm:col-span-2 lg:col-span-1">
        <Button variant="ghost" size="icon" :disabled="lines.length <= 1" :aria-label="`Quitar línea ${i + 1}`" @click="remove(l.key)"><Trash2 class="h-4 w-4" /></Button>
      </div>
    </div>
    <Button variant="outline" size="sm" :disabled="lines.length >= max" @click="add"><Plus class="h-4 w-4" /> Agregar línea</Button>
  </div>
</template>
