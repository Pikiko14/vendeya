<script setup lang="ts">
import { accountingApi, docLabel } from '../api';
import SearchSelect, { type PickOption } from './SearchSelect.vue';

/** Selector de tercero con búsqueda en el servidor por documento o nombre. */
const model = defineModel<string | null>({ default: null });
withDefaults(defineProps<{ id?: string; invalid?: boolean; disabled?: boolean; ariaLabel?: string; selectedLabel?: string | null }>(), { ariaLabel: 'Tercero' });

async function search(q: string): Promise<PickOption[]> {
  const r = await accountingApi.thirdParties({ q, pageSize: 20 });
  return r.items.map((t) => ({ value: t.id, label: t.name, hint: docLabel(t) }));
}
</script>

<template>
  <SearchSelect v-model="model" :id="id" :search="search" :selected-label="selectedLabel" :invalid="invalid" :disabled="disabled" :aria-label="ariaLabel" placeholder="Documento o nombre" empty-text="No encontramos terceros. Créalo en Terceros." />
</template>
