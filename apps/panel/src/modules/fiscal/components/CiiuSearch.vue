<script setup lang="ts">
import { Search } from 'lucide-vue-next';
import { onBeforeUnmount, ref, shallowRef, useId, watch } from 'vue';
import Badge from '@/components/ui/Badge.vue';
import Input from '@/components/ui/Input.vue';
import { fiscalApi, type CiiuOption } from '../api';

/**
 * Buscador de actividades CIIU (`GET /fiscal/ciiu`): por código o por texto. Con el municipio muestra la tarifa de ICA
 * de cada actividad. Si la actividad no aparece se puede escribir el código y elegirlo tal cual.
 */
const props = withDefaults(defineProps<{ id: string; cityCode?: string | null; disabled?: boolean; invalid?: boolean; placeholder?: string; describedby?: string }>(), {
  cityCode: null,
  placeholder: 'Busca por código o palabra (ej.: 4711 o ropa)',
});
const emit = defineEmits<{ select: [option: CiiuOption] }>();

const uid = useId();
const listId = `${uid}-list`;
const q = ref('');
const results = shallowRef<CiiuOption[]>([]);
const loading = ref(false);
const searched = ref(false);
const open = ref(false);
const active = ref(-1);
let timer: ReturnType<typeof setTimeout> | null = null;
let seq = 0;

async function search(term: string) {
  const my = ++seq;
  loading.value = true;
  try {
    const r = await fiscalApi.ciiu(term, props.cityCode);
    if (my !== seq) return;
    results.value = Array.isArray(r) ? r : [];
  } catch {
    if (my === seq) results.value = [];
  } finally {
    if (my === seq) {
      loading.value = false;
      searched.value = true;
      open.value = true;
      active.value = -1;
    }
  }
}

watch(q, (term) => {
  if (timer) clearTimeout(timer);
  const t = term.trim();
  if (t.length < 2) {
    results.value = [];
    open.value = false;
    searched.value = false;
    return;
  }
  timer = setTimeout(() => void search(t), 250);
});
onBeforeUnmount(() => timer && clearTimeout(timer));

/** Código escrito a mano (si no aparece en la lista). */
const typedCode = () => {
  const t = q.value.trim().toUpperCase();
  return /^[0-9A-Z]{3,6}$/.test(t) && !results.value.some((r) => r.code === t) ? t : null;
};

function pick(o: CiiuOption) {
  emit('select', o);
  q.value = '';
  results.value = [];
  open.value = false;
}
function pickTyped() {
  const c = typedCode();
  if (c) pick({ code: c, label: '', perMil: null, cityCode: null, residual: false, verified: false });
}
function onKey(e: KeyboardEvent) {
  const n = results.value.length;
  if (e.key === 'ArrowDown' && n) {
    e.preventDefault();
    open.value = true;
    active.value = (active.value + 1) % n;
  } else if (e.key === 'ArrowUp' && n) {
    e.preventDefault();
    active.value = (active.value - 1 + n) % n;
  } else if (e.key === 'Enter') {
    e.preventDefault();
    if (active.value >= 0 && results.value[active.value]) pick(results.value[active.value]!);
    else pickTyped();
  } else if (e.key === 'Escape') {
    open.value = false;
  }
}
defineExpose({ search });
</script>

<template>
  <div class="relative">
    <Input
      :id="id"
      v-model="q"
      role="combobox"
      :aria-expanded="open && results.length > 0"
      :aria-controls="listId"
      :aria-activedescendant="active >= 0 ? `${listId}-${active}` : undefined"
      aria-autocomplete="list"
      :aria-describedby="describedby"
      autocomplete="off"
      maxlength="60"
      :disabled="disabled"
      :invalid="invalid"
      :placeholder="placeholder"
      data-testid="ciiu-search"
      @keydown="onKey"
      @blur="open = false"
    />
    <Search class="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-fg-muted" aria-hidden="true" />
    <ul v-if="open && results.length" :id="listId" role="listbox" class="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-border bg-surface py-1 shadow-pop" data-testid="ciiu-results">
      <li
        v-for="(o, i) in results"
        :id="`${listId}-${i}`"
        :key="`${o.code}-${o.cityCode ?? ''}`"
        role="option"
        :aria-selected="i === active"
        :class="['cursor-pointer px-3 py-2 text-sm', i === active ? 'bg-muted' : 'hover:bg-muted/60']"
        @mousedown.prevent="pick(o)"
      >
        <span class="font-mono text-xs">{{ o.code }}</span> {{ o.label }}
        <span v-if="o.perMil !== null" class="ml-1 text-xs tabular-nums text-fg-muted">· {{ o.perMil.toLocaleString('es-CO') }} por mil</span>
        <Badge v-if="o.residual" variant="outline" class="ml-1">Demás actividades</Badge>
        <Badge v-if="o.perMil !== null && !o.verified" variant="warning" class="ml-1">Por validar</Badge>
      </li>
    </ul>
    <p v-else-if="searched && !loading && q.trim().length >= 2" class="mt-1 text-xs text-fg-muted" role="status" data-testid="ciiu-empty">
      No encontramos actividades con «{{ q.trim() }}» en los municipios cargados.
      <button v-if="typedCode()" type="button" class="font-medium text-primary hover:underline" @mousedown.prevent="pickTyped">Usar el código {{ typedCode() }}</button>
    </p>
    <p v-if="loading" class="sr-only" role="status">Buscando actividades…</p>
  </div>
</template>
