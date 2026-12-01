<script setup lang="ts">
import { X } from 'lucide-vue-next';
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue';

/** Diálogo modal accesible del POS (Esc cierra, foco al abrir). */
const props = withDefaults(defineProps<{ title: string; size?: 'sm' | 'md' | 'lg' | 'xl'; closable?: boolean }>(), { size: 'md', closable: true });
const emit = defineEmits<{ close: [] }>();
const panel = ref<HTMLElement | null>(null);
const widths = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' };

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && props.closable) {
    e.stopPropagation();
    emit('close');
  }
}
onMounted(async () => {
  window.addEventListener('keydown', onKey, true);
  await nextTick();
  const first = panel.value?.querySelector<HTMLElement>('[autofocus], input:not([type=hidden]), select, textarea, button.btn-primary');
  (first ?? panel.value)?.focus();
});
onBeforeUnmount(() => window.removeEventListener('keydown', onKey, true));
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4" data-pos-modal @click.self="closable && emit('close')">
      <div
        ref="panel"
        class="flex max-h-[95dvh] w-full animate-zoom-in flex-col rounded-t-2xl border border-border bg-surface shadow-pop sm:rounded-2xl"
        :class="widths[size]"
        role="dialog"
        aria-modal="true"
        :aria-label="title"
        tabindex="-1"
      >
        <div class="flex items-center gap-2 border-b border-border px-4 py-3">
          <h2 class="flex-1 text-lg font-bold">{{ title }}</h2>
          <button v-if="closable" class="-mr-1 flex h-10 w-10 items-center justify-center rounded-lg text-fg-muted hover:bg-muted" aria-label="Cerrar" @click="emit('close')"><X class="h-5 w-5" /></button>
        </div>
        <div class="min-h-0 flex-1 overflow-y-auto p-4">
          <slot />
        </div>
        <div v-if="$slots.footer" class="border-t border-border p-4">
          <slot name="footer" />
        </div>
      </div>
    </div>
  </Teleport>
</template>
