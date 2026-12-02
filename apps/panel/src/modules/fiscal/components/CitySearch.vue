<script setup lang="ts">
import { MapPin, Sparkles } from 'lucide-vue-next';
import { computed, ref, useId, watch } from 'vue';
import Button from '@/components/ui/Button.vue';
import Input from '@/components/ui/Input.vue';
import { DANE_CITIES, daneCityName, searchDaneCities } from '@/modules/einvoicing/api';

/**
 * Buscador de municipio (código DANE): por nombre sin tildes, departamento o código. Si el municipio no está en la
 * lista corta se puede escribir el código de 5 dígitos directamente. `suggestedCode` ofrece un atajo «Usar …».
 */
const code = defineModel<string>({ required: true });
const props = defineProps<{ id: string; disabled?: boolean; invalid?: boolean; suggestedCode?: string | null; suggestedLabel?: string | null; knownName?: string | null; describedby?: string }>();

const uid = useId();
const listId = `${uid}-list`;
const query = ref('');
const open = ref(false);
const active = ref(-1);

const name = computed(() => daneCityName(code.value) ?? (code.value && props.knownName ? props.knownName : null));
const results = computed(() => (query.value.trim() ? searchDaneCities(query.value).slice(0, 8) : []));
const suggestionName = computed(() => (props.suggestedCode ? (daneCityName(props.suggestedCode) ?? props.suggestedLabel ?? props.suggestedCode) : null));

watch(query, (q) => {
  open.value = !!q.trim();
  active.value = -1;
  if (/^\d{5}$/.test(q.trim())) code.value = q.trim();
});

function pick(c: { code: string }) {
  code.value = c.code;
  query.value = '';
  open.value = false;
}
function onKey(e: KeyboardEvent) {
  if (!open.value || !results.value.length) return;
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    active.value = (active.value + 1) % results.value.length;
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    active.value = (active.value - 1 + results.value.length) % results.value.length;
  } else if (e.key === 'Enter' && active.value >= 0) {
    e.preventDefault();
    pick(results.value[active.value]!);
  } else if (e.key === 'Escape') {
    open.value = false;
  }
}
const total = DANE_CITIES.length;
</script>

<template>
  <div class="space-y-1.5">
    <p v-if="code" class="flex flex-wrap items-center gap-2 text-sm" data-testid="city-selected">
      <MapPin class="h-4 w-4 text-primary" aria-hidden="true" />
      <strong>{{ name ?? 'Municipio' }}</strong>
      <span class="font-mono text-xs text-fg-muted">DANE {{ code }}</span>
      <button v-if="!disabled" type="button" class="text-xs font-medium text-primary hover:underline" @click="code = ''">Cambiar</button>
    </p>
    <div v-if="!code || query" class="relative">
      <Input
        :id="id"
        v-model="query"
        role="combobox"
        :aria-expanded="open && results.length > 0"
        :aria-controls="listId"
        :aria-activedescendant="active >= 0 ? `${listId}-${active}` : undefined"
        aria-autocomplete="list"
        :aria-describedby="describedby"
        autocomplete="off"
        maxlength="40"
        :disabled="disabled"
        :invalid="invalid"
        :placeholder="`Escribe la ciudad o el código (ej.: Medellín o 05001)`"
        data-testid="city-search"
        @keydown="onKey"
        @blur="open = false"
      />
      <ul v-if="open && results.length" :id="listId" role="listbox" class="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-border bg-surface py-1 shadow-pop">
        <li
          v-for="(c, i) in results"
          :id="`${listId}-${i}`"
          :key="c.code"
          role="option"
          :aria-selected="i === active"
          :class="['cursor-pointer px-3 py-2 text-sm', i === active ? 'bg-muted' : 'hover:bg-muted/60']"
          @mousedown.prevent="pick(c)"
        >
          {{ c.name }} <span class="text-xs text-fg-muted">· {{ c.department }} · {{ c.code }}</span>
        </li>
      </ul>
      <p v-else-if="open && !/^\d{5}$/.test(query.trim())" class="mt-1 text-xs text-fg-muted" role="status">
        No está en las {{ total }} ciudades principales: escribe el código DANE de 5 dígitos.
      </p>
    </div>
    <div v-if="!code && suggestedCode && !disabled" class="flex flex-wrap items-center gap-2 text-xs" data-testid="city-suggestion">
      <Sparkles class="h-3.5 w-3.5 text-primary" aria-hidden="true" />
      <span class="text-fg-muted">Por la dirección registrada parece ser {{ suggestionName }}.</span>
      <Button variant="link" size="sm" @click="code = suggestedCode!">Usar {{ suggestionName }} ({{ suggestedCode }})</Button>
    </div>
  </div>
</template>
