<script setup lang="ts">
import { CircleHelp } from 'lucide-vue-next';
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue';
import { cn } from '@/lib/utils';
import { HELP } from '../labels';

/** Ayuda "?" con una explicación corta y un ejemplo en pesos. Se abre con clic o teclado y se cierra con Escape. */
const props = withDefaults(defineProps<{ topic?: keyof typeof HELP | string; title?: string; text?: string; example?: string; align?: 'start' | 'end' }>(), { align: 'start' });

const open = ref(false);
const root = ref<HTMLElement | null>(null);
const btn = ref<HTMLButtonElement | null>(null);
const id = useId();
const content = computed(() => {
  const h = props.topic ? HELP[props.topic] : undefined;
  return { title: props.title ?? h?.title ?? 'Ayuda', text: props.text ?? h?.text ?? '', example: props.example ?? h?.example };
});

function onDoc(e: MouseEvent) {
  if (root.value && !root.value.contains(e.target as Node)) open.value = false;
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && open.value) {
    e.stopPropagation();
    open.value = false;
    btn.value?.focus();
  }
}
watch(open, (v) => {
  if (v) document.addEventListener('mousedown', onDoc);
  else document.removeEventListener('mousedown', onDoc);
});
onBeforeUnmount(() => document.removeEventListener('mousedown', onDoc));
</script>

<template>
  <span ref="root" class="relative inline-flex align-middle" @keydown="onKey">
    <button
      ref="btn"
      type="button"
      class="inline-flex h-5 w-5 items-center justify-center rounded-full text-fg-muted transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      :aria-label="`Ayuda: ${content.title}`"
      :aria-expanded="open"
      :aria-controls="id"
      @click.stop.prevent="open = !open"
    >
      <CircleHelp class="h-4 w-4" aria-hidden="true" />
    </button>
    <span
      v-if="open"
      :id="id"
      role="note"
      :class="cn('absolute top-6 z-30 w-72 max-w-[80vw] rounded-lg border border-border bg-surface p-3 text-left text-xs font-normal normal-case leading-relaxed tracking-normal text-fg shadow-pop', align === 'end' ? 'right-0' : 'left-0')"
    >
      <span class="block text-sm font-semibold">{{ content.title }}</span>
      <span class="mt-1 block text-fg-muted">{{ content.text }}</span>
      <span v-if="content.example" class="mt-2 block rounded-md bg-muted/60 p-2"><span class="font-medium">Ejemplo:</span> {{ content.example }}</span>
    </span>
  </span>
</template>
