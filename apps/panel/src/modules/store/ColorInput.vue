<script setup lang="ts">
import { X } from 'lucide-vue-next';
import { ref, useId, watch } from 'vue';
import { cn } from '@/lib/utils';

/** Color #RRGGBB con selector nativo + campo de texto. `clearable` permite volver a «automático» (undefined). */
const model = defineModel<string | undefined>();
const props = defineProps<{ label: string; clearable?: boolean; placeholder?: string; error?: string | null; dataField?: string }>();
const id = useId();
const text = ref(model.value ?? '');
watch(model, (v) => (text.value = v ?? ''));

function onText(v: string) {
  text.value = v;
  const t = v.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(t)) model.value = t.toLowerCase();
  else if (!t && props.clearable) model.value = undefined;
}
</script>

<template>
  <div class="min-w-0">
    <label :for="id" class="mb-1 block text-xs font-medium text-fg">{{ label }}</label>
    <div :class="cn('flex h-9 items-center gap-1.5 rounded-lg border bg-surface px-1.5 shadow-sm', error ? 'border-danger' : 'border-border')">
      <input
        type="color"
        :value="model ?? '#ffffff'"
        class="h-6 w-7 shrink-0 cursor-pointer rounded border-0 bg-transparent"
        :aria-label="`${label}: selector de color`"
        @input="model = ($event.target as HTMLInputElement).value"
      />
      <input
        :id="id"
        :data-field="dataField"
        :value="text"
        :placeholder="placeholder ?? (clearable ? 'Automático' : '#000000')"
        maxlength="7"
        spellcheck="false"
        :aria-invalid="!!error || undefined"
        :aria-describedby="error ? `${id}-err` : undefined"
        class="h-full w-full min-w-0 bg-transparent font-mono text-xs uppercase text-fg placeholder:normal-case placeholder:text-fg-muted/70 focus:outline-none"
        @input="onText(($event.target as HTMLInputElement).value)"
        @blur="text = model ?? ''"
      />
      <button v-if="clearable && model" type="button" class="rounded p-0.5 text-fg-muted hover:text-fg" :aria-label="`Quitar ${label}`" @click="model = undefined"><X class="h-3.5 w-3.5" /></button>
    </div>
    <p v-if="error" :id="`${id}-err`" class="mt-1 text-xs text-danger" role="alert">{{ error }}</p>
  </div>
</template>
