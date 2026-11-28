import { reactive } from 'vue';

export interface ConfirmOptions {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

export const confirmState = reactive<{ open: boolean; options: ConfirmOptions; resolve: ((ok: boolean) => void) | null }>({
  open: false,
  options: { title: '' },
  resolve: null,
});

/** Confirmación accesible basada en promesa: `if (await confirm({ title: '¿Eliminar?' })) …`. */
export function confirm(options: ConfirmOptions): Promise<boolean> {
  confirmState.resolve?.(false);
  return new Promise((resolve) => {
    confirmState.options = options;
    confirmState.open = true;
    confirmState.resolve = resolve;
  });
}

export function settleConfirm(ok: boolean) {
  confirmState.resolve?.(ok);
  confirmState.resolve = null;
  confirmState.open = false;
}
