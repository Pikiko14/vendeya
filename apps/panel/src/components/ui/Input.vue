<script setup lang="ts">
import { ref } from 'vue';
import { Eye, EyeOff } from 'lucide-vue-next';
import { cn } from '@/lib/utils';

defineOptions({ inheritAttrs: false });

const model = defineModel<string | number | null | undefined>();
const props = withDefaults(
  defineProps<{
    type?: string;
    invalid?: boolean;
    class?: string;
    /** Texto fijo a la izquierda (p. ej. "$" o "vendeya.co/t/"). */
    prefix?: string;
    suffix?: string;
  }>(),
  { type: 'text', invalid: false },
);

const reveal = ref(false);
const el = ref<HTMLInputElement | null>(null);
defineExpose({ focus: () => el.value?.focus() });

function onInput(e: Event) {
  const v = (e.target as HTMLInputElement).value;
  model.value = props.type === 'number' ? (v === '' ? null : Number(v)) : v;
}
</script>

<template>
  <div
    :class="
      cn(
        'flex h-9 items-center rounded-lg border bg-surface text-sm shadow-sm transition-colors',
        !/(^|\s)(w-|flex-1)/.test(props.class ?? '') && 'w-full',
        'focus-within:ring-2 focus-within:ring-ring/60 focus-within:border-ring',
        invalid ? 'border-danger focus-within:ring-danger/40' : 'border-border',
        props.class,
      )
    "
  >
    <span v-if="prefix" class="select-none whitespace-nowrap pl-3 text-fg-muted">{{ prefix }}</span>
    <slot name="leading" />
    <input
      ref="el"
      v-bind="$attrs"
      :type="type === 'password' && reveal ? 'text' : type"
      :value="model ?? ''"
      :aria-invalid="invalid || undefined"
      class="h-full w-full min-w-0 rounded-lg bg-transparent px-3 text-fg placeholder:text-fg-muted/70 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
      :class="{ 'pl-1': prefix }"
      @input="onInput"
    />
    <span v-if="suffix" class="select-none whitespace-nowrap pr-3 text-fg-muted">{{ suffix }}</span>
    <button
      v-if="type === 'password'"
      type="button"
      class="mr-1 rounded-md p-1.5 text-fg-muted hover:text-fg focus-visible:ring-2 focus-visible:ring-ring"
      :aria-label="reveal ? 'Ocultar contraseña' : 'Mostrar contraseña'"
      @click="reveal = !reveal"
    >
      <EyeOff v-if="reveal" class="h-4 w-4" />
      <Eye v-else class="h-4 w-4" />
    </button>
    <slot name="trailing" />
  </div>
</template>
