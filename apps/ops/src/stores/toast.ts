import { defineStore } from 'pinia';
import { ref } from 'vue';

export type ToastVariant = 'success' | 'error' | 'info' | 'warning';

export interface Toast {
  id: number;
  variant: ToastVariant;
  title: string;
  description?: string;
  action?: { label: string; onClick: () => void };
  duration: number;
}

let seq = 0;

export const useToastStore = defineStore('toast', () => {
  const toasts = ref<Toast[]>([]);

  function push(t: Omit<Toast, 'id' | 'duration'> & { duration?: number }) {
    const id = ++seq;
    const item: Toast = { duration: t.variant === 'error' ? 7000 : 4500, ...t, id };
    toasts.value = [...toasts.value.slice(-4), item];
    if (item.duration > 0) setTimeout(() => dismiss(id), item.duration);
    return id;
  }

  function dismiss(id: number) {
    toasts.value = toasts.value.filter((t) => t.id !== id);
  }

  return { toasts, push, dismiss };
});

/** Atajos de uso: toast.success("Guardado"). */
export const toast = {
  success: (title: string, description?: string) => useToastStore().push({ variant: 'success', title, description }),
  error: (title: string, description?: string) => useToastStore().push({ variant: 'error', title, description }),
  info: (title: string, description?: string) => useToastStore().push({ variant: 'info', title, description }),
  warning: (title: string, description?: string) => useToastStore().push({ variant: 'warning', title, description }),
  custom: (t: Omit<Toast, 'id' | 'duration'> & { duration?: number }) => useToastStore().push(t),
};
