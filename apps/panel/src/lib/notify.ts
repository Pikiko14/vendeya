import { toast } from '@/stores/toast';
import { toApiError } from './errors';

/** Códigos que ya maneja el interceptor global (diálogo de mejora, banner de correo, etc.). */
export const GLOBALLY_HANDLED = new Set(['PLAN_FEATURE_REQUIRED', 'PLAN_LIMIT_REACHED', 'EMAIL_NOT_VERIFIED']);

/** Muestra el error del backend en un toast (salvo los que ya tienen un manejo global). */
export function notifyError(e: unknown, title = 'No se pudo completar la acción') {
  const err = toApiError(e);
  if (GLOBALLY_HANDLED.has(err.code) || err.status === 401) return;
  if (err.messages.length > 1) toast.error(title, err.messages.join(' · '));
  else toast.error(err.messages[0] ?? title);
}
