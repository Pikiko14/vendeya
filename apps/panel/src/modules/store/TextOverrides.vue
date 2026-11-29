<script setup lang="ts">
import { RotateCcw } from 'lucide-vue-next';
import { useId } from 'vue';
import Input from '@/components/ui/Input.vue';
import { TEXT_LABELS } from './editor';

/** Textos internos editables: el marcador muestra el texto predeterminado; vacío = predeterminado. */
const props = defineProps<{
  entries: { key: string; def: string }[];
  values: Record<string, string | undefined> | undefined;
  errors?: Record<string, string>;
  /** Prefijo de `data-field` (p. ej. "texts" o "copy"). */
  fieldPrefix: string;
}>();
const emit = defineEmits<{ set: [key: string, value: string] }>();
const id = useId();
</script>

<template>
  <div class="space-y-3">
    <div v-for="e in props.entries" :key="e.key">
      <div class="mb-1 flex items-center justify-between gap-2">
        <label :for="`${id}-${e.key}`" class="text-xs font-medium text-fg">{{ TEXT_LABELS[e.key] ?? e.key }}</label>
        <button
          v-if="values?.[e.key]"
          type="button"
          class="inline-flex items-center gap-1 text-[11px] text-fg-muted hover:text-fg"
          :aria-label="`Restablecer ${TEXT_LABELS[e.key] ?? e.key}`"
          @click="emit('set', e.key, '')"
        >
          <RotateCcw class="h-3 w-3" aria-hidden="true" /> Restablecer
        </button>
      </div>
      <Input
        :id="`${id}-${e.key}`"
        :data-field="`${fieldPrefix}.${e.key}`"
        :model-value="values?.[e.key] ?? ''"
        :placeholder="e.def || 'Sin texto'"
        maxlength="300"
        :invalid="!!errors?.[e.key]"
        @update:model-value="emit('set', e.key, String($event ?? ''))"
      />
      <p v-if="errors?.[e.key]" class="mt-1 text-xs text-danger" role="alert">{{ errors[e.key] }}</p>
    </div>
  </div>
</template>
