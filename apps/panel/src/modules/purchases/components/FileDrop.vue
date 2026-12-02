<script setup lang="ts">
import { UploadCloud } from 'lucide-vue-next';
import { ref, useId } from 'vue';
import { cn } from '@/lib/utils';

/** Zona para arrastrar o elegir archivos (accesible con teclado: el botón abre el selector). */
const props = withDefaults(defineProps<{ accept?: string; multiple?: boolean; title?: string; hint?: string; disabled?: boolean; capture?: 'environment' | 'user' }>(), {
  accept: '',
  multiple: false,
  title: 'Arrastra el archivo aquí o elígelo',
});
const emit = defineEmits<{ files: [files: File[]] }>();
const over = ref(false);
const input = ref<HTMLInputElement | null>(null);
const id = useId();

function take(list: FileList | null | undefined) {
  const files = Array.from(list ?? []);
  if (!files.length || props.disabled) return;
  emit('files', props.multiple ? files : files.slice(0, 1));
}
function onDrop(e: DragEvent) {
  over.value = false;
  take(e.dataTransfer?.files);
}
function onChange(e: Event) {
  const el = e.target as HTMLInputElement;
  take(el.files);
  el.value = '';
}
</script>

<template>
  <div
    :class="cn('flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-6 text-center transition-colors', over ? 'border-primary bg-primary/5' : 'border-border bg-muted/20', disabled && 'opacity-60')"
    @dragover.prevent="over = true"
    @dragleave.prevent="over = false"
    @drop.prevent="onDrop"
  >
    <UploadCloud class="h-8 w-8 text-primary" aria-hidden="true" />
    <label :for="id" class="cursor-pointer text-sm font-medium text-fg">{{ title }}</label>
    <p v-if="hint" class="text-xs text-fg-muted">{{ hint }}</p>
    <button type="button" class="mt-1 rounded-lg border border-border bg-surface px-3 py-1.5 text-sm font-medium shadow-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" :disabled="disabled" @click="input?.click()">
      Elegir {{ multiple ? 'archivos' : 'archivo' }}
    </button>
    <input :id="id" ref="input" type="file" class="sr-only" :accept="accept" :multiple="multiple" :capture="capture" :disabled="disabled" data-testid="file-input" @change="onChange" />
  </div>
</template>
