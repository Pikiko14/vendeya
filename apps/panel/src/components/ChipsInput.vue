<script setup lang="ts">
import { X } from 'lucide-vue-next';
import { ref } from 'vue';

const model = defineModel<string[]>({ default: () => [] });
const props = withDefaults(defineProps<{ id?: string; placeholder?: string; max?: number; maxLength?: number; invalid?: boolean }>(), {
  max: 200,
  maxLength: 80,
});
const draft = ref('');

function add(raw: string) {
  const parts = raw
    .split(/[,\n;]/)
    .map((p) => p.trim().slice(0, props.maxLength))
    .filter(Boolean);
  const next = [...model.value];
  for (const p of parts) if (!next.some((n) => n.toLowerCase() === p.toLowerCase()) && next.length < props.max) next.push(p);
  model.value = next;
  draft.value = '';
}

function onKey(e: KeyboardEvent) {
  if ((e.key === 'Enter' || e.key === ',') && draft.value.trim()) {
    e.preventDefault();
    add(draft.value);
  } else if (e.key === 'Backspace' && !draft.value && model.value.length) {
    model.value = model.value.slice(0, -1);
  }
}

function onPaste(e: ClipboardEvent) {
  const text = e.clipboardData?.getData('text') ?? '';
  if (/[,\n;]/.test(text)) {
    e.preventDefault();
    add(text);
  }
}
</script>

<template>
  <div
    :class="[
      'flex min-h-9 w-full flex-wrap items-center gap-1.5 rounded-lg border bg-surface px-2 py-1.5 shadow-sm focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/60',
      invalid ? 'border-danger' : 'border-border',
    ]"
  >
    <span v-for="(c, i) in model" :key="c" class="inline-flex items-center gap-1 rounded-md bg-muted py-0.5 pl-2 pr-1 text-xs font-medium text-fg">
      {{ c }}
      <button type="button" class="rounded p-0.5 text-fg-muted hover:bg-border hover:text-fg" :aria-label="`Quitar ${c}`" @click="model = model.filter((_, j) => j !== i)">
        <X class="h-3 w-3" />
      </button>
    </span>
    <input
      :id="id"
      v-model="draft"
      type="text"
      :maxlength="maxLength"
      :placeholder="model.length ? '' : placeholder"
      class="h-6 min-w-[8rem] flex-1 bg-transparent px-1 text-sm text-fg placeholder:text-fg-muted/70 focus:outline-none"
      @keydown="onKey"
      @paste="onPaste"
      @blur="draft.trim() && add(draft)"
    />
  </div>
</template>
