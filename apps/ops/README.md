# @vendeya/ops — App operativa (PWA)

PWA en Vue 3 para el **vendedor en ruta** (preventa en tiendas, plan Distribuidor) y el **bodeguero**.
Funciona sin conexión: datos en IndexedDB y una cola de sincronización con idempotencia.

```bash
corepack pnpm@9.15.9 --filter @vendeya/ops dev     # http://localhost:5174/ops/ (proxy /api → 127.0.0.1:3000)
corepack pnpm@9.15.9 --filter @vendeya/ops build   # vue-tsc + vite build (dist/ con sw.js y manifest)
corepack pnpm@9.15.9 --filter @vendeya/ops test    # vitest + fake-indexeddb
```

- Se publica bajo **`/ops/`** (Caddy): `base`, rutas, `start_url`, `scope` y el service worker usan esa base.
- `VENDEYA_API` cambia el destino del proxy. Si sirves en otro puerto (`--port 5175`), el API rechaza el
  refresh por `Origin`; para desarrollo puedes usar `VENDEYA_DEV_ORIGIN=http://localhost:5174`.
- `?debugOffline=1` activa en **Ajustes → Pruebas** un interruptor "Simular sin conexión" (el cliente HTTP
  falla como sin red). Útil para probar la cola sin apagar el API.

## Roles

| Rol | Pantallas |
| --- | --- |
| SELLER | Mi ruta, cliente, tomar pedido, cola |
| WAREHOUSE | Escanear, conteos, traslados, stock bajo |
| OWNER / ADMIN | Ambas (inicio con selector) |
| Otros | Mensaje: la app es para vendedores y bodegueros |

## Cómo funciona sin conexión

- **App shell** precacheado por Workbox (`registerType: 'autoUpdate'`). Las respuestas del API **no** se
  guardan en el service worker; los datos viven en IndexedDB (`vendeya-ops`).
- **Sesión**: el token de acceso solo está en memoria. Al abrir con red se renueva con la cookie de refresh
  (`POST /api/auth/refresh` + `X-Vendeya-Csrf: 1`). Para abrir sin red se guarda en IndexedDB un perfil
  mínimo (nombre, rol, comercio, funciones del plan), nunca credenciales. Sin red se trabaja con datos
  locales y banner "Sin conexión"; al volver la red se renueva la sesión y se sincroniza. Si el refresh es
  rechazado (401/403) se pide ingresar de nuevo y la cola se conserva (mismo usuario y comercio).
- **Datos locales** (solo del comercio activo): catálogo (con unidades de venta del detalle de cada producto,
  solo se vuelven a pedir los que cambiaron), listas de precios con sus precios, clientes con días de visita,
  sedes, conteos descargados y alertas. Se refrescan en segundo plano (si tienen más de 10 min, o con
  "Sincronizar"); la UI muestra "datos de hace X min".
- **Borrado**: al cerrar sesión se borra toda la base local (incluida la cola; se avisa si hay pendientes) y
  también si cambia el usuario o el comercio de la sesión.

## Cola de sincronización (idempotencia)

Cada operación se guarda en el store `queue` con un **Idempotency-Key UUID generado una sola vez** al crearla.

| Resultado del envío | Efecto |
| --- | --- |
| 2xx | Sale de la cola y pasa a `sent` (historial, últimas 100) |
| Red caída, 5xx, 401, 408, 429 | Sigue `pending` (intentos +1) y se detiene el ciclo; se reintenta luego con la **misma** clave |
| 4xx de negocio (409 `ORDER_NOT_AVAILABLE`, 403 `PLAN_FEATURE_REQUIRED`, 400…) | `failed` con los mensajes del servidor; el usuario puede **editar y reintentar** (misma clave) o descartar |

- Pedido de preventa: `POST /api/orders` con `Idempotency-Key` y `channel: 'PRESALE'`. Si la respuesta se
  pierde, el reintento devuelve el mismo pedido: **nunca se duplica**.
- Conteos: `PUT /api/inventory/counts/:id/items` (idempotente: fija la cantidad). Los cambios del mismo
  conteo se fusionan en una sola operación pendiente.
- Disparadores: evento `online` (y el interruptor de pruebas), cada 60 s con conexión, botón "Sincronizar",
  y al guardar un pedido con red. Ejecución single-flight; lo que quedó "enviando" al cerrar la app vuelve a
  pendiente al abrir.
- Precios en el teléfono: **referenciales** (lista del cliente → oferta → base; unidad de venta: precio
  propio o unitario × factor, igual que el API). El precio definitivo lo calcula el servidor.

## Qué necesita conexión

- Ingresar por primera vez (y tras cerrar sesión), crear clientes.
- Verificar disponibilidad (`POST /orders/quote`), historial de pedidos del servidor, "Repetir último pedido"
  cuando no hay pedidos de ese cliente hechos en el equipo.
- Bodega: stock por sede en la consulta por código (sin red se busca en el catálogo local, sin stock),
  iniciar y **cerrar** conteos (cerrar envía antes lo pendiente), recibir traslados, alertas actualizadas.

## Escáner

`BarcodeDetector` + cámara trasera cuando el navegador lo soporta (Chrome/Edge Android); si no, campo
manual (sirve también con lectores Bluetooth/USB). En un conteo, escanear suma 1 al producto.
