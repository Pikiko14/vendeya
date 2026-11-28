<script setup lang="ts">
import { CheckCircle2, Info, TriangleAlert, X, XCircle } from 'lucide-vue-next';
import { useToastStore } from '@/stores/toast';

const store = useToastStore();
const icons = { success: CheckCircle2, error: XCircle, info: Info, warning: TriangleAlert };
const tone = { success: 'text-success', error: 'text-danger', info: 'text-primary', warning: 'text-warning' };
</script>

<template>
  <div class="pointer-events-none fixed inset-x-0 top-2 z-[60] flex flex-col items-center gap-2 px-3" role="region" aria-live="polite" aria-label="Notificaciones">
    <div
      v-for="t in store.toasts"
      :key="t.id"
      class="pointer-events-auto flex w-full max-w-md animate-slide-up items-start gap-3 rounded-xl border border-border bg-surface p-3 shadow-pop"
      :role="t.variant === 'error' ? 'alert' : 'status'"
    >
      <component :is="icons[t.variant]" class="mt-0.5 h-5 w-5 shrink-0" :class="tone[t.variant]" aria-hidden="true" />
      <div class="min-w-0 flex-1">
        <p class="font-semibold">{{ t.title }}</p>
        <p v-if="t.description" class="mt-0.5 text-sm text-fg-muted">{{ t.description }}</p>
        <button v-if="t.action" class="mt-1 text-sm font-semibold text-primary" @click="t.action.onClick(); store.dismiss(t.id)">{{ t.action.label }}</button>
      </div>
      <button class="-m-1 rounded-lg p-2 text-fg-muted hover:bg-muted" aria-label="Cerrar" @click="store.dismiss(t.id)"><X class="h-4 w-4" /></button>
    </div>
  </div>
</template>
