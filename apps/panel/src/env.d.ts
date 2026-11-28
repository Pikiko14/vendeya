/// <reference types="vite/client" />
import 'vue-router';
import type { Role, PlanFeature } from '@vendeya/shared';

declare module 'vue-router' {
  interface RouteMeta {
    /** Ruta accesible sin sesión. */
    public?: boolean;
    /** Solo para visitantes sin sesión (login, registro). */
    guestOnly?: boolean;
    /** Roles permitidos (si se omite, cualquier rol del comercio). */
    roles?: Role[];
    /** Función de plan requerida (se muestra bloqueada si no la tiene). */
    feature?: PlanFeature;
    /** Layout: 'app' (por defecto en rutas privadas), 'auth', 'bare'. */
    layout?: 'app' | 'auth' | 'bare';
    /** Permite entrar aunque el onboarding no haya terminado. */
    allowDuringOnboarding?: boolean;
    title?: string;
    /** La página ocupa todo el alto disponible (p. ej. Chat Center), sin scroll de la ventana. */
    fullHeight?: boolean;
    /** Solo administradores de la plataforma (no requiere comercio). */
    platformAdmin?: boolean;
  }
}
