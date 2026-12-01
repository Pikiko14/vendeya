<script setup lang="ts">
import { TAX_CODES } from '@vendeya/shared';
import { Copy, Trash2 } from 'lucide-vue-next';
import { nextTick, useId } from 'vue';
import Button from '@/components/ui/Button.vue';
import Input from '@/components/ui/Input.vue';
import Select from '@/components/ui/Select.vue';
import { formatCents } from '../api';
import { lineFieldErrors, type LineForm } from '../lines';
import { duplicateLine, lineGross, TAX_OPTIONS } from '../manualInvoice';
import QtyStepper from './QtyStepper.vue';

/**
 * Líneas de la factura manual: tabla en escritorio (≥ lg) y tarjetas apiladas en celular.
 * Precios en pesos con el impuesto incluido; el total de cada línea sale del mismo cálculo que el resumen.
 */
const lines = defineModel<LineForm[]>({ required: true });
const props = withDefaults(defineProps<{ showErrors?: boolean; max?: number }>(), { showErrors: false, max: 100 });
const emit = defineEmits<{ removed: [description: string] }>();

const uid = useId();
const fid = (view: 't' | 'c', field: string, key: number) => `${uid}-${view}-${field}-${key}`;
const errs = (l: LineForm) => (props.showErrors ? lineFieldErrors(l) : {});
/** Nombre accesible estable (no cambia mientras se escribe la descripción). */
const lineName = (_l: LineForm, i: number) => `línea ${i + 1}`;

function remove(key: number) {
  const l = lines.value.find((x) => x.key === key);
  const i = lines.value.findIndex((x) => x.key === key);
  lines.value = lines.value.filter((x) => x.key !== key);
  emit('removed', l?.description.trim() || `Línea ${i + 1}`);
  const next = lines.value[Math.min(i, lines.value.length - 1)];
  if (next) void focusLine(next.key);
}
function duplicate(key: number) {
  if (lines.value.length >= props.max) return;
  const r = duplicateLine(lines.value, key);
  lines.value = r.lines;
  void focusLine(r.key, 'quantity');
}

/** Enfoca un campo de la línea en la vista visible (tabla o tarjeta). */
async function focusLine(key: number, field: 'description' | 'quantity' = 'description') {
  await nextTick();
  for (const view of ['t', 'c'] as const) {
    const el = document.getElementById(fid(view, field, key));
    if (el && el.offsetParent !== null) {
      el.focus();
      if (el instanceof HTMLInputElement && field === 'description') el.select();
      el.scrollIntoView?.({ block: 'nearest' });
      return;
    }
  }
}
defineExpose({ focusLine });
</script>

<template>
  <div class="lines-root">
    <!-- Escritorio: tabla (cuando el contenedor mide ≥ 56rem, sin importar si la barra lateral está abierta) -->
    <div class="lines-table">
      <table class="w-full table-fixed border-collapse text-sm">
        <caption class="sr-only">Líneas de la factura. Precios en pesos con impuesto incluido.</caption>
        <colgroup>
          <col />
          <col class="w-[7rem]" />
          <col class="w-[8rem]" />
          <col class="w-[7.5rem]" />
          <col class="w-[8.75rem]" />
          <col class="w-[6.5rem]" />
          <col class="w-[4.75rem]" />
        </colgroup>
        <thead>
          <tr class="border-b border-border bg-muted/40 text-left text-xs font-medium text-fg-muted">
            <th scope="col" class="whitespace-nowrap px-2 py-2 pl-5">Descripción</th>
            <th scope="col" class="whitespace-nowrap px-2 py-2 text-center">Cantidad</th>
            <th scope="col" class="whitespace-nowrap px-2 py-2"><abbr title="Precio unitario con impuesto incluido" class="no-underline">Precio unit.</abbr></th>
            <th scope="col" class="whitespace-nowrap px-2 py-2">Descuento</th>
            <th scope="col" class="whitespace-nowrap px-2 py-2">Impuesto</th>
            <th scope="col" class="whitespace-nowrap px-2 py-2 text-right">Total</th>
            <th scope="col" class="px-2 py-2 pr-5"><span class="sr-only">Acciones</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(l, i) in lines" :key="l.key" class="border-b border-border align-top last:border-b-0">
            <td class="px-2 py-2 pl-5">
              <Input :id="fid('t', 'description', l.key)" v-model="l.description" maxlength="300" placeholder="Producto o servicio" :aria-label="`Descripción de la línea ${i + 1}`" :invalid="!!errs(l).description" />
              <p v-if="l.sku" class="mt-1 truncate pl-1 text-xs text-fg-muted">SKU {{ l.sku }}</p>
            </td>
            <td class="px-2 py-2">
              <QtyStepper :id="fid('t', 'quantity', l.key)" v-model="l.quantity" :label="`Cantidad de la ${lineName(l, i)}`" :invalid="!!errs(l).quantity" />
            </td>
            <td class="px-2 py-2">
              <Input v-model="l.unitPrice" type="number" min="0" step="0.01" inputmode="decimal" prefix="$" :aria-label="`Precio unitario con impuesto de la ${lineName(l, i)}`" :invalid="!!errs(l).unitPrice" />
            </td>
            <td class="px-2 py-2">
              <Input v-model="l.discount" type="number" min="0" step="0.01" inputmode="decimal" prefix="$" placeholder="0" :aria-label="`Descuento de la ${lineName(l, i)}`" :invalid="!!errs(l).discount" />
              <p v-if="errs(l).discount" class="mt-1 text-xs text-danger">{{ errs(l).discount }}</p>
            </td>
            <td class="px-2 py-2">
              <Select v-model="l.taxCode" :options="TAX_OPTIONS" :title="TAX_CODES[l.taxCode].label" :aria-label="`Impuesto de la ${lineName(l, i)}`" />
            </td>
            <td class="px-2 py-2 text-right">
              <span class="block h-9 whitespace-nowrap font-medium leading-9 tabular-nums">{{ lineGross(l) === null ? '—' : formatCents(lineGross(l)) }}</span>
            </td>
            <td class="px-2 py-2 pr-5">
              <div class="flex justify-end gap-0.5">
                <Button variant="ghost" size="icon-sm" :disabled="lines.length >= max" :aria-label="`Duplicar la ${lineName(l, i)}`" title="Duplicar" @click="duplicate(l.key)"><Copy class="h-4 w-4" /></Button>
                <Button variant="ghost" size="icon-sm" :aria-label="`Quitar la ${lineName(l, i)}`" title="Quitar" @click="remove(l.key)"><Trash2 class="h-4 w-4" /></Button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Celular y tableta: tarjetas -->
    <ul class="lines-cards space-y-3 px-4 pb-4 pt-3 sm:px-5" aria-label="Líneas de la factura">
      <li v-for="(l, i) in lines" :key="l.key" class="rounded-lg border border-border p-3">
        <div class="flex items-start gap-2">
          <div class="min-w-0 flex-1">
            <label :for="fid('c', 'description', l.key)" class="mb-1 block text-xs font-medium text-fg-muted">Descripción</label>
            <Input :id="fid('c', 'description', l.key)" v-model="l.description" maxlength="300" placeholder="Producto o servicio" :invalid="!!errs(l).description" />
            <p v-if="l.sku" class="mt-1 truncate text-xs text-fg-muted">SKU {{ l.sku }}</p>
          </div>
          <div class="flex shrink-0 gap-0.5 pt-5">
            <Button variant="ghost" size="icon-sm" :disabled="lines.length >= max" :aria-label="`Duplicar la ${lineName(l, i)}`" @click="duplicate(l.key)"><Copy class="h-4 w-4" /></Button>
            <Button variant="ghost" size="icon-sm" :aria-label="`Quitar la ${lineName(l, i)}`" @click="remove(l.key)"><Trash2 class="h-4 w-4" /></Button>
          </div>
        </div>
        <div class="mt-3 grid grid-cols-2 gap-3">
          <div>
            <label :for="fid('c', 'quantity', l.key)" class="mb-1 block text-xs font-medium text-fg-muted">Cantidad</label>
            <QtyStepper :id="fid('c', 'quantity', l.key)" v-model="l.quantity" :label="`Cantidad de la ${lineName(l, i)}`" :invalid="!!errs(l).quantity" />
          </div>
          <div>
            <label :for="fid('c', 'price', l.key)" class="mb-1 block text-xs font-medium text-fg-muted">Precio unit. (c/imp.)</label>
            <Input :id="fid('c', 'price', l.key)" v-model="l.unitPrice" type="number" min="0" step="0.01" inputmode="decimal" prefix="$" :invalid="!!errs(l).unitPrice" />
          </div>
          <div>
            <label :for="fid('c', 'discount', l.key)" class="mb-1 block text-xs font-medium text-fg-muted">Descuento</label>
            <Input :id="fid('c', 'discount', l.key)" v-model="l.discount" type="number" min="0" step="0.01" inputmode="decimal" prefix="$" placeholder="0" :invalid="!!errs(l).discount" />
          </div>
          <div>
            <label :for="fid('c', 'tax', l.key)" class="mb-1 block text-xs font-medium text-fg-muted">Impuesto</label>
            <Select :id="fid('c', 'tax', l.key)" v-model="l.taxCode" :options="TAX_OPTIONS" :title="TAX_CODES[l.taxCode].label" />
          </div>
        </div>
        <p v-if="errs(l).discount" class="mt-1 text-xs text-danger">{{ errs(l).discount }}</p>
        <div class="mt-3 flex items-center justify-between border-t border-border pt-2 text-sm">
          <span class="text-fg-muted">Total de la línea</span>
          <span class="font-semibold tabular-nums">{{ lineGross(l) === null ? '—' : formatCents(lineGross(l)) }}</span>
        </div>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.lines-root {
  container-type: inline-size;
}
.lines-table {
  display: none;
}
@container (min-width: 56rem) {
  .lines-table {
    display: block;
  }
  .lines-cards {
    display: none;
  }
}
</style>
