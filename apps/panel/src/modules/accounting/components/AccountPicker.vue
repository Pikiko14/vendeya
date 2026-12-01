<script setup lang="ts">
import { computed } from 'vue';
import { useAccountingStore } from '../store';
import SearchSelect, { type PickOption } from './SearchSelect.vue';

/** Selector de cuenta auxiliar (solo cuentas activas que reciben movimientos), con búsqueda por código o nombre. */
const model = defineModel<string | null>({ default: null });
/** `summaries`: incluye cuentas de resumen (clase, grupo, cuenta, subcuenta), p. ej. para el libro mayor. */
/** `prefix`: solo cuentas cuyo código empieza así (p. ej. "11" para caja, bancos y billeteras). */
const props = withDefaults(defineProps<{ id?: string; invalid?: boolean; disabled?: boolean; ariaLabel?: string; placeholder?: string; summaries?: boolean; prefix?: string }>(), {
  ariaLabel: 'Cuenta',
  placeholder: 'Busca por nombre o código',
  summaries: false,
});
const emit = defineEmits<{ select: [id: string | null] }>();
const store = useAccountingStore();
void store.ensureAccounts();

const options = computed<PickOption[]>(() =>
  store.accounts
    .filter((a) => (props.summaries || a.postable) && (a.active || a.id === model.value) && (!props.prefix || a.code.startsWith(props.prefix)))
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((a) => ({ value: a.id, label: store.label(a), hint: store.accountantMode ? store.hint(a) || undefined : `${a.code} · ${a.name}` })),
);
</script>

<template>
  <SearchSelect v-model="model" :id="id" :options="options" :invalid="invalid" :disabled="disabled" :aria-label="ariaLabel" :placeholder="placeholder" empty-text="No hay cuentas con ese nombre o código" @select="emit('select', $event?.value ?? null)" />
</template>
