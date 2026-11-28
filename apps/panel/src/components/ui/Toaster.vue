<script setup lang="ts">
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-vue-next';
import { useToastStore, type ToastVariant } from '@/stores/toast';

const store = useToastStore();
const icons: Record<ToastVariant, unknown> = { success: CheckCircle2, error: XCircle, info: Info, warning: AlertTriangle };
const colors: Record<ToastVariant, string> = {
  success: 'text-success',
  error: 'text-danger',
  info: 'text-primary',
  warning: 'text-warning',
};
</script>

<template>
  <div
    class="pointer-events-none fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-[60] flex flex-col items-center gap-2 px-4 md:bottom-auto md:top-16 md:left-auto md:right-4 md:items-end"
    aria-live="polite"
    aria-relevant="additions"
  >
    <TransitionGroup
      enter-active-class="transition duration-200 ease-out"
      enter-from-class="translate-y-2 opacity-0"
      leave-active-class="transition duration-150 ease-in"
      leave-to-class="opacity-0"
    >
      <div
        v-for="t in store.toasts"
        :key="t.id"
        :role="t.variant === 'error' ? 'alert' : 'status'"
        class="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border border-border bg-surface p-3.5 shadow-pop"
      >
        <component :is="icons[t.variant]" :class="['mt-0.5 h-5 w-5 shrink-0', colors[t.variant]]" aria-hidden="true" />
        <div class="min-w-0 flex-1">
          <p class="text-sm font-medium text-fg">{{ t.title }}</p>
          <p v-if="t.description" class="mt-0.5 text-sm text-fg-muted">{{ t.description }}</p>
          <button
            v-if="t.action"
            type="button"
            class="mt-2 text-sm font-medium text-primary hover:underline"
            @click="
              t.action.onClick();
              store.dismiss(t.id);
            "
          >
            {{ t.action.label }}
          </button>
        </div>
        <button type="button" class="rounded-md p-1 text-fg-muted hover:bg-muted hover:text-fg" aria-label="Cerrar notificación" @click="store.dismiss(t.id)">
          <X class="h-4 w-4" />
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>
