import type { Role } from '@vendeya/shared';
import type { RouteLocationNormalized, RouteLocationRaw } from 'vue-router';

/** Estado mínimo de sesión que necesita el guard (facilita las pruebas unitarias). */
export interface GuardAuth {
  isAuthenticated: boolean;
  onboardingPending: boolean;
  hasMerchant: boolean;
  isPlatformAdmin?: boolean;
  hasRole: (...roles: Role[]) => boolean;
}

type GuardTarget = Pick<RouteLocationNormalized, 'meta' | 'fullPath' | 'name'>;

/** Evita redirecciones abiertas: solo rutas internas que empiezan con "/" (no "//"). */
export function safeRedirect(value: unknown): string {
  if (typeof value !== 'string') return '/';
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/';
  return value;
}

/**
 * Decide si se puede entrar a la ruta. Devuelve `true` o la ruta a la que se debe redirigir.
 * Función pura: el router la llama con el store de sesión.
 */
export function resolveGuard(to: GuardTarget, auth: GuardAuth): true | RouteLocationRaw {
  const meta = to.meta ?? {};

  if (meta.public) {
    if (meta.guestOnly && auth.isAuthenticated) {
      if (!auth.hasMerchant && auth.isPlatformAdmin) return { name: 'platform' };
      return auth.onboardingPending ? { name: 'onboarding' } : { name: 'dashboard' };
    }
    return true;
  }

  if (!auth.isAuthenticated) {
    return to.fullPath && to.fullPath !== '/' ? { name: 'login', query: { redirect: to.fullPath } } : { name: 'login' };
  }

  if (meta.platformAdmin) return auth.isPlatformAdmin ? true : { name: 'forbidden' };

  if (!auth.hasMerchant) {
    if (auth.isPlatformAdmin && to.name !== 'profile') return { name: 'platform' };
    return to.name === 'no-merchant' || meta.allowDuringOnboarding ? true : { name: 'no-merchant' };
  }
  if (to.name === 'no-merchant') return { name: 'dashboard' };

  if (auth.onboardingPending && !meta.allowDuringOnboarding) return { name: 'onboarding' };
  if (!auth.onboardingPending && to.name === 'onboarding') return { name: 'dashboard' };

  // El cajero solo trabaja en la caja: su inicio es el punto de venta (el resumen muestra cifras que no le corresponden).
  if (to.name === 'dashboard' && auth.hasRole('CASHIER')) return { name: 'pos' };

  if (meta.roles?.length && !auth.hasRole(...meta.roles)) return { name: 'forbidden' };

  return true;
}
