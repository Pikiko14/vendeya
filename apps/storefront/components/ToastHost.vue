<script setup lang="ts">
import { CheckCircle2, X } from 'lucide-vue-next';

const { toasts, dismiss } = useToast();
const run = (id: number, fn?: () => void) => {
  fn?.();
  dismiss(id);
};
</script>

<template>
  <div class="pointer-events-none fixed inset-x-0 bottom-24 z-40 flex flex-col items-center gap-2 px-4 sm:bottom-6" role="status" aria-live="polite">
    <TransitionGroup enter-active-class="transition duration-300 ease-out" enter-from-class="translate-y-4 opacity-0" leave-active-class="transition duration-200" leave-to-class="opacity-0">
      <div v-for="t in toasts" :key="t.id" class="pointer-events-auto flex max-w-md items-center gap-3 rounded-full bg-ink py-2 pl-4 pr-2 text-sm text-bg shadow-2xl">
        <CheckCircle2 class="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
        <span class="min-w-0 flex-1 truncate">{{ t.text }}</span>
        <button v-if="t.action" type="button" class="shrink-0 rounded-full bg-bg/15 px-3 py-1.5 font-semibold hover:bg-bg/25" @click="run(t.id, t.action.onClick)">{{ t.action.label }}</button>
        <button type="button" class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-bg/15" aria-label="Cerrar aviso" @click="dismiss(t.id)">
          <X class="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>
