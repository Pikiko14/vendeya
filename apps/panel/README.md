# @vendeya/panel — Panel del comercio

Vue 3.5 + Vite + TypeScript estricto + Pinia + Vue Router + Tailwind 3.4 + VeeValidate/Zod + Axios.
Kit de componentes propio (estilo shadcn) en `src/components/ui/`.

## Cómo correrlo

```bash
# desde la raíz del monorepo
corepack pnpm@9.15.9 install
# API en http://localhost:3000 (ver apps/api)
corepack pnpm@9.15.9 --filter @vendeya/panel dev     # http://localhost:5173 (proxy /api → :3000)
corepack pnpm@9.15.9 --filter @vendeya/panel test    # vitest
corepack pnpm@9.15.9 --filter @vendeya/panel build   # vue-tsc + vite build → dist/
```

Usuarios demo (contraseña `VendeYa-Demo-2026`): `moda@vendeya.demo` (Pro), `restaurante@vendeya.demo`
(Emprendedor), `distribuidor@vendeya.demo` (Distribuidor), `admin@vendeya.demo` (plataforma).

## Estructura

```
src/
  main.ts              arranque: Pinia, hooks del cliente HTTP, router
  App.vue              elige layout según route.meta.layout ('app' | 'auth' | 'bare')
  lib/api.ts           Axios: Bearer en memoria, refresh single-flight ante 401, errores tipados
  lib/errors.ts        ApiError { status, code, messages[], requestId }
  stores/auth.ts       sesión (token SOLO en memoria), /auth/me, plan, can(feature), hasRole(...)
  stores/ui.ts         tema (claro/oscuro/sistema), sidebar, paleta de comandos, diálogo de mejora
  router/              index.ts agrega las rutas de todos los módulos; guards.ts es una función pura
  layouts/             AppLayout (sidebar + barra inferior móvil + banners), AuthLayout, BareLayout
  components/ui/       Button, Input, Select, Dialog/Sheet, Tabs, Table, Toaster, CommandPalette…
  components/          LocationMap (Leaflet/OSM), ScheduleEditor, PaymentMethodsEditor, PlanLock…
  modules/<área>/      routes.ts (PanelModule) + páginas + api.ts del área
    auth/  onboarding/  dashboard/  settings/  profile/
```

## Agregar un módulo

1. Crea `src/modules/<area>/routes.ts` exportando un `PanelModule`:
   ```ts
   export const productsModule: PanelModule = {
     name: 'products',
     routes: [{ path: '/productos', name: 'products', component: () => import('./ProductsPage.vue'),
                meta: { title: 'Productos', roles: ['OWNER', 'ADMIN', 'SELLER'] } }],
     nav: [{ id: 'products', label: 'Productos', to: { name: 'products' }, icon: Package,
             order: 100, mobile: true, shortcut: 'p' }],
     commands: [/* acciones para Ctrl+K */],
   };
   ```
2. Agrégalo a la lista de `src/modules/index.ts`. Rutas, sidebar, barra inferior, atajos `g + tecla`
   y búsqueda global se conectan solos. `nav[].feature` muestra el ítem con candado si el plan no lo
   incluye; dentro de la página usa `<PlanLock feature="…" />`.

## Seguridad

- Access token solo en memoria; al cargar se restaura con `POST /api/auth/refresh`
  (cookie httpOnly + `X-Vendeya-Csrf: 1`). Nada sensible en localStorage (solo tema y sidebar).
- Sin `v-html`. Redirecciones post-login validadas (`safeRedirect`). Inicializador de tema en un
  archivo externo (`public/theme-init.js`) para no requerir `'unsafe-inline'` en la CSP.
- CSP del host del panel: debe permitir `img-src 'self' data: https://tile.openstreetmap.org`
  (teselas del mapa y QR de MFA) y `connect-src 'self'`.
- Errores `PLAN_FEATURE_REQUIRED` / `PLAN_LIMIT_REACHED` abren el diálogo de mejora;
  `EMAIL_NOT_VERIFIED` muestra un aviso con "Reenviar correo"; `ACCOUNT_LOCKED` se muestra en el login.
