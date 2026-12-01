<script setup lang="ts">
import { computed } from 'vue';
import { useAccountingStore } from '../store';
import SearchSelect, { type PickOption } from './SearchSelect.vue';

/** Selector de centro de costo (sede o área). */
const model = defineModel<string | null>({ default: null });
withDefaults(defineProps<{ id?: string; invalid?: boolean; disabled?: boolean; ariaLabel?: string; placeholder?: string }>(), { ariaLabel: 'Centro de costo', placeholder: 'Sede o área' });
const store = useAccountingStore();
void store.ensureAccounts();
const options = computed<PickOption[]>(() =>
  store.costCenters.filter((c) => c.active || c.id === model.value).map((c) => ({ value: c.id, label: c.name, hint: [c.code, c.locationName].filter(Boolean).join(' · ') || undefined })),
);
</script>

<template>
  <SearchSelect v-model="model" :id="id" :options="options" :invalid="invalid" :disabled="disabled" :aria-label="ariaLabel" :placeholder="placeholder" empty-text="No hay centros de costo" />
</template>
