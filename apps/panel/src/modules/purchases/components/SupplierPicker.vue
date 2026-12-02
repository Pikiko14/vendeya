<script setup lang="ts">
import { Plus } from 'lucide-vue-next';
import { ref } from 'vue';
import Button from '@/components/ui/Button.vue';
import SearchSelect, { type PickOption } from '@/modules/accounting/components/SearchSelect.vue';
import { accountingApi, docLabel, type ThirdParty } from '@/modules/accounting/api';
import type { QuickSupplier } from '../api';
import QuickSupplierDialog from './QuickSupplierDialog.vue';

/** Selector de proveedor (terceros con rol Proveedor) con creación rápida en el mismo formulario. */
const model = defineModel<string | null>({ default: null });
const props = withDefaults(
  defineProps<{ id?: string; invalid?: boolean; disabled?: boolean; selectedLabel?: string | null; canCreate?: boolean; initial?: Partial<QuickSupplier> | null; ariaLabel?: string }>(),
  { canCreate: true, ariaLabel: 'Proveedor' },
);
const emit = defineEmits<{ picked: [t: { id: string; name: string } | null] }>();
const dialog = ref(false);
const label = ref<string | null>(null);

async function search(q: string): Promise<PickOption[]> {
  const r = await accountingApi.thirdParties({ q, role: 'SUPPLIER', pageSize: 20 });
  return r.items.map((t) => ({ value: t.id, label: t.name, hint: docLabel(t) }));
}
function onSelect(o: PickOption | null) {
  label.value = o?.label ?? null;
  emit('picked', o ? { id: o.value, name: o.label } : null);
}
function onCreated(t: Pick<ThirdParty, 'id' | 'name'>) {
  label.value = t.name;
  model.value = t.id;
  emit('picked', { id: t.id, name: t.name });
}
</script>

<template>
  <div class="flex gap-2">
    <div class="min-w-0 flex-1">
      <SearchSelect
        :id="id"
        v-model="model"
        :search="search"
        :selected-label="label ?? props.selectedLabel"
        :invalid="invalid"
        :disabled="disabled"
        :aria-label="ariaLabel"
        placeholder="NIT, cédula o nombre"
        empty-text="No encontramos ese proveedor. Créalo con «Nuevo»."
        @select="onSelect"
      />
    </div>
    <Button v-if="canCreate && !disabled" variant="outline" data-testid="pur-sup-new" @click="dialog = true"><Plus class="h-4 w-4" /> Nuevo</Button>
    <QuickSupplierDialog v-model:open="dialog" :initial="initial" @saved="onCreated" />
  </div>
</template>
