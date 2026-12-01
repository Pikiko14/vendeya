/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />
import 'vue-router';
import type { Role } from '@vendeya/shared';

declare module 'vue-router' {
  interface RouteMeta {
    /** Ruta accesible sin sesión. */
    public?: boolean;
    /** Roles permitidos (si se omite, cualquier rol con acceso a la app). */
    roles?: Role[];
    title?: string;
    /** Oculta la barra inferior (pantallas de flujo como tomar pedido). */
    hideNav?: boolean;
    /** Pantalla completa sin encabezado ni barra (punto de venta). */
    fullscreen?: boolean;
  }
}
