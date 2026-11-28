<script setup lang="ts" generic="T extends string">
import type { Component } from 'vue';
import { Lock } from 'lucide-vue-next';
import { cn } from '@/lib/utils';

const model = defineModel<T>({ required: true });
const props = defineProps<{
  tabs: { value: T; label: string; icon?: Component; locked?: boolean; disabled?: boolean; count?: number }[];
  label?: string;
}>();

function onKey(e: KeyboardEvent, idx: number) {
  const enabled = props.tabs.filter((t) => !t.disabled);
  if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
  e.preventDefault();
  const current = enabled.findIndex((t) => t.value === props.tabs[idx]!.value);
  let next = current;
  if (e.key === 'ArrowRight') next = (current + 1) % enabled.length;
  if (e.key === 'ArrowLeft') next = (current - 1 + enabled.length) % enabled.length;
  if (e.key === 'Home') next = 0;
  if (e.key === 'End') next = enabled.length - 1;
  model.value = enabled[next]!.value;
  const el = (e.currentTarget as HTMLElement).parentElement?.querySelector<HTMLElement>(`[data-value="${enabled[next]!.value}"]`);
  el?.focus();
}
</script>

<template>
  <div role="tablist" :aria-label="label" class="scrollbar-none -mx-1 flex gap-1 overflow-x-auto border-b border-border px-1">
    <button
      v-for="(t, i) in tabs"
      :key="t.value"
      type="button"
      role="tab"
      :data-value="t.value"
      :aria-selected="model === t.value"
      :tabindex="model === t.value ? 0 : -1"
      :disabled="t.disabled"
      :class="
        cn(
          'relative -mb-px inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-t-md disabled:opacity-40',
          model === t.value ? 'border-primary text-fg' : 'border-transparent text-fg-muted hover:text-fg',
        )
      "
      @click="model = t.value"
      @keydown="onKey($event, i)"
    >
      <component :is="t.icon" v-if="t.icon" class="h-4 w-4" aria-hidden="true" />
      {{ t.label }}
      <span v-if="t.count !== undefined" class="rounded-full bg-muted px-1.5 text-xs text-fg-muted">{{ t.count }}</span>
      <Lock v-if="t.locked" class="h-3.5 w-3.5 text-fg-muted" aria-label="Bloqueado por plan" />
    </button>
  </div>
</template>
