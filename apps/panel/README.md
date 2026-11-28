# @vendeya/panel — Panel del comercio

Vue 3.5 + Vite + TypeScript estricto + Pinia + Vue Router + Tailwind 3.4 + VeeValidate/Zod + Axios.
Kit de componentes propio (estilo shadcn) en `src/components/ui/`.

## Cómo correrlo

```bash
# desde la raíz del monorepo
corepack pnpm@9.15.9 install
# API en http://localhost:3000 (ver apps/api)
corepack pnpm@9.15.9 --filter @vendeya/panel dev     # http://localhost:5173 (proxy /api y /api/socket.io → 127.0.0.1:3000)
# Otra instancia del API:  VENDEYA_API=http://127.0.0.1:3010 npx vite
# URL del catálogo público (botón "Ver tienda"): VITE_STOREFRONT_URL (por defecto, el mismo origen del panel; con vite dev usa http://localhost:3001)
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
  stores/realtime.ts   Socket.IO (path /api/socket.io, token en `auth`); los eventos traen solo IDs → refetch
  stores/locations.ts  caché de sedes para filtros y selectores
  composables/usePaged lista paginada con filtros y búsqueda con debounce
  modules/<área>/      routes.ts (PanelModule) + páginas + api.ts del área
    auth/ onboarding/ dashboard/ settings/ profile/        (fase 1)
    products/   productos, variantes (matriz), unidades, imágenes, categorías, listas de precios, Excel
    inventory/  existencias, kardex, entradas, ajustes con aprobación, traslados*, conteos*, alertas, proveedores
    store/      diseño de la tienda con vista previa en vivo + deshacer, secciones, logo, dominio propio*
    orders/     pedidos, detalle con pagos/comprobantes/recibo, nuevo pedido con cotización; customers/ (Ley 1581)
    chat/       Chat Center (3 columnas, tiempo real, plantillas, respuestas rápidas, métricas)
    whatsapp/   canales QR / Cloud API, plantillas, consumo, simulador (modo simulado)
    assistant/  asistente de ventas: configuración, FAQs, sinónimos y simulador con botones
    ai/         IA (Distribuidor): producto desde foto, listas de precios, pedido desde texto, marketing, créditos
    campaigns/  campañas Cloud API: asistente de 3 pasos con costo en vivo, confirmación y resultados (embudo)
    billing/    retorno de la pasarela (/plan/pago-simulado); el plan está en Configuración › Plan
    reports/    reportes de ventas/margen, inventario, embudo del catálogo, campañas y exportación a Excel
    platform/   panel de plataforma (/plataforma, solo isPlatformAdmin): métricas, comercios, planes, ajustes, alertas, costos
    (* funciones con candado según el plan)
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
- CSP recomendada para el host del panel (Caddy):
  ```
  default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none';
  img-src 'self' data: blob: https://tile.openstreetmap.org <S3_PUBLIC_ENDPOINT>;
  connect-src 'self' wss://<host-del-panel>;
  style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;  font-src 'self' https://fonts.gstatic.com;
  media-src 'self' blob:;  form-action 'self'
  ```
  - `img-src`: `data:` (QR de MFA y de WhatsApp, vista previa blur), `blob:` (PDF/descargas),
    teselas de OpenStreetMap y el endpoint público de MinIO/S3 de las URLs firmadas
    (en desarrollo `http://localhost:9000`).
  - `style-src 'unsafe-inline'`: Vue aplica estilos dinámicos (`:style`) y Leaflet posiciona capas;
    las fuentes curadas del editor de tienda se cargan desde Google Fonts.
  - `connect-src`: el WebSocket de Socket.IO va por el mismo host (`/api/socket.io`).
  - La cámara (lector de códigos) requiere `Permissions-Policy: camera=(self)`.
- Refresh entre pestañas serializado con Web Locks (el refresh token rota y el backend detecta reutilización).
- Errores `PLAN_FEATURE_REQUIRED` / `PLAN_LIMIT_REACHED` abren el diálogo de mejora;
  `EMAIL_NOT_VERIFIED` muestra un aviso con "Reenviar correo"; `ACCOUNT_LOCKED` se muestra en el login.

## Despliegue detrás de Caddy

El build (`dist/`) es estático y usa `base: '/'`: se sirve en la raíz del host del panel.

```caddyfile
panel.vendeya.co {
  encode zstd gzip
  handle /api/* {
    reverse_proxy api:3000      # incluye /api/socket.io (Caddy hace el upgrade a WebSocket solo)
  }
  handle {
    root * /srv/panel
    try_files {path} /index.html   # SPA: todas las rutas sirven index.html
    file_server
    @assets path /assets/*
    header @assets Cache-Control "public, max-age=31536000, immutable"
    header /index.html Cache-Control "no-cache"
  }
}
```

El cliente de Socket.IO se conecta al mismo origen en `/api/socket.io` (WebSocket con
respaldo de long-polling), así que no requiere CORS ni otra configuración en el panel.
