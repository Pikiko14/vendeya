# Punto de venta (POS)

Venta de mostrador para los planes **Pro** y **Distribuidor** (función de plan `pos`): cajas por sede,
turnos con base y arqueo, ventas rápidas con pagos mixtos, documento equivalente electrónico POS o
factura electrónica, modo sin conexión con sincronización idempotente, anulaciones con supervisor y
reportes. El API vive en `apps/api/src/pos/*`; la pantalla de caja es la PWA `apps/ops`.

Dinero en **pesos enteros** (igual que los pedidos); la facturación electrónica convierte a centavos.

## 1. Arquitectura

```
apps/ops (PWA)  ── IndexedDB: catálogo, turno, cola ──▶  /api/pos/*  ──▶  PosModule
                                                              │
     pos.service (cajas, configuración, catálogo offline, clientes)
     pos-sessions.service (apertura, movimientos, totales, cierre, informe Z)
     pos-sales.service (venta, tirilla, envío, anulación)
     pos-supervisor.service (PIN + token de aprobación)
     pos-sync.service (cola offline)          pos-reports.service (reportes + xlsx)
                                                              │
     StockEngine + kardex · Order (canal COUNTER) · EInvoicingService (POS/INVOICE, notas, cola,
     PDF, correo) · AuditService · AlertService · StorageService (informe Z) · RLS multi-tenant
```

- Núcleo determinístico compartido (`packages/shared/src/pos.ts`): `computePosTotals` (descuento
  global repartido por línea con mayor residuo), `settlePayments` (pagos mixtos y cambio; solo el
  efectivo da cambio), `expectedCash`, `countCash`, esquemas de venta/turno/movimiento/cierre. El
  dispositivo y el servidor calculan igual; **el servidor siempre recalcula**.
- Una venta crea, en **una sola transacción**: pedido (`channel: 'COUNTER'`, estado `DELIVERED`, pago
  `PAID`, pagos `CONFIRMED` por medio), salida de inventario de la sede de la caja (motor de stock +
  kardex), consumo del token de supervisor, documento electrónico (numeración con bloqueo de fila) y el
  registro `PosSale` (instantánea de líneas para reimprimir). Después: cola de envío al proveedor,
  alertas, auditoría y evento `order.created`.

### Modelo de datos (migración `20261203120000_pos`)

| Tabla | Para qué | Reglas |
|---|---|---|
| `CashRegister` | Caja de una sede | Nombre único por sede |
| `CashSession` | Turno: base, dispositivo, conteo por denominaciones, otros medios, esperado/contado/diferencia por medio, informe Z, pendientes de sincronización | `clientId` único por comercio; **una sesión `OPEN` por caja y por usuario+dispositivo** (índices únicos parciales); cerrada = inmutable (trigger: solo se adjunta el informe Z); nunca se borra |
| `CashMovement` | Ingreso, egreso, retiro a caja fuerte, devolución por anulación (`REFUND`, con medio de pago) | Solo inserción; `clientId` único |
| `PosSale` | Venta: turno, pedido, documento, número provisional, offline, hora del dispositivo, totales, pagos, cambio, líneas, advertencias, faltante | `clientId` único; **nunca se borra** y solo pasa `COMPLETED → VOIDED` (trigger) |
| `PosSupervisorPin` | PIN de supervisor por comercio (argon2) | Bloqueo 15 min tras 5 fallos |
| `PosApproval` | Aprobaciones emitidas (jti del token) | Un solo uso (`usedAt`) |
| `ElectronicDocument.contingency` | Documento emitido en contingencia | Inmutable (trigger `edoc_guard`) |

Todas con `merchantId`, en `tenant-models.json` y con RLS `FORCE` (`tenant_isolation`).

## 2. API (`/api/pos`)

| Método y ruta | Roles | Notas |
|---|---|---|
| `GET /registers` | venta + contador + solo lectura | Cajas de las sedes del usuario: `{id, name, locationId, locationName, active, busy, openSession}`; `openSession` solo si es del usuario o es supervisor |
| `POST /registers`, `PATCH /registers/:id` | dueño, admin | No se desactiva una caja con turno abierto |
| `GET /settings`, `PUT`/`PATCH /settings` | lectura: venta + contador + solo lectura; escritura: dueño, admin | `{discountSupervisorPct, defaultDocument, receiptFooter, einvoicingReady, einvoicingIssues}` |
| `GET /catalog?locationId=` | venta | Instantánea offline **sin costos**: `{version, generatedAt, location, categories, products[], settings}`; `version` = hash de los datos |
| `GET /customers?q=`, `POST /customers` | venta | Búsqueda liviana (`hasFiscalData`) y alta rápida (si el celular existe devuelve ese cliente) |
| `POST /sessions/open` | venta | Idempotente por `clientId`; 409 `REGISTER_BUSY` / `DEVICE_SESSION_OPEN` con mensaje legible |
| `GET /sessions/current?deviceId=` | venta | Turno abierto + `salesCount`, `totalsByMethod`, `cashExpected`; **404 `NO_OPEN_SESSION`** si no hay |
| `GET /sessions`, `GET /sessions/:id` | venta + contador + solo lectura | Cajero/vendedor: solo sus turnos |
| `POST /sessions/:clientId/movements` | venta (dueño del turno) | Idempotente; 409 `SESSION_CLOSED` |
| `POST /sessions/:clientId/close` | dueño del turno, o dueño/admin | 409 `PENDING_OPS` salvo `forceWithPending`; idempotente |
| `GET /sessions/:id/z-report` | venta + contador + solo lectura | `{ url }` firmada (5 min) |
| `POST /sales` | venta (dueño del turno) | Idempotente por `clientId` (`replayed: true`) |
| `GET /sales/:id/receipt`, `POST /sales/:id/send` | venta (+ lectura para la tirilla) | Tirilla con CUFE/CUDE y QR **solo si el documento fue aceptado** |
| `POST /sales/:id/void` | venta + token `void` | Nota crédito, reingreso de stock, devolución en el turno actual |
| `POST /sync` | venta | Cola offline (ver §3) |
| `POST /supervisor/pin` | dueño, admin | PIN propio de 4–6 dígitos (rechaza 1111, 1234…) |
| `POST /supervisor/approve` | venta | `{userEmail, pin, action, amount, saleClientId?}` → `{token, expiresAt, supervisorName}` |
| `GET /reports`, `GET /reports/export` | dueño, admin, contador, solo lectura | `{byRegister, byCashier, byMethod, byHour, sessions, totals, sales}` / xlsx |

Errores: `{ statusCode, code, message, details? }`. `details` lleva datos estructurados de errores de
negocio 4xx (p. ej. `PRICE_MISMATCH → details.lines[{variantId, expected, received}]`,
`PENDING_OPS → details.pending`, `SUPERVISOR_REQUIRED → details.discountPct`).

## 3. Modelo sin conexión

- **Identificadores del cliente**: turno, venta y movimiento llevan un UUID generado **una sola vez**
  en el dispositivo (`clientId`); es la llave de idempotencia en el servidor (únicos por comercio). Reenviar
  cualquier operación devuelve el mismo resultado (`replayed: true`) y no duplica pedido, stock ni documento.
- **Números provisionales**: la tirilla offline usa `C<caja>-<consecutivo>` (p. ej. `C1-000123`). El
  número DIAN se asigna al sincronizar (la tirilla reimpresa lo muestra). Los huecos en los números
  provisionales de un turno indican ventas que el servidor no ha recibido.
- **Orden de sincronización**: `POST /sync {deviceId, ops:[{seq, kind, payload}]}` procesa por `seq`
  (`openSession → sale/movement → closeSession`). Cada operación responde `{seq, kind, ok, result|error}`;
  `error = {status, code, message, retryable}` (5xx/408/423/429 son reintentables). Si una operación de
  un turno falla, **las siguientes de ese turno se omiten** (`SKIPPED_PREVIOUS_FAILED`) y las ventas o
  movimientos fallidos quedan como **pendientes** del turno.
- **Ventas que llegan por `/sync` se tratan como offline** (ya ocurrieron en la tienda): no se rechazan
  por stock ni por cambios de precio; sí se rechazan si los pagos no cuadran o los datos son inválidos.
- **Conflictos de precio**: en línea, un precio distinto al vigente responde 409 `PRICE_MISMATCH`
  (actualiza el catálogo). Offline, si se cobró menos, la diferencia se registra como **descuento**
  (cuenta para la regla del supervisor) y si se cobró más se respeta lo cobrado; ambos con advertencia y
  alerta `pos.price_mismatch`.
- **Cierre**: si el servidor sabe de pendientes (operaciones fallidas en `/sync` o huecos en los
  números provisionales) el cierre responde 409 `PENDING_OPS`; el dispositivo, tras advertir
  explícitamente al cajero, reenvía con `forceWithPending: true` (queda `closedWithPending` + alerta).
- **Ventas tardías**: una venta offline que llega después del cierre del turno se acepta (ya ocurrió),
  con advertencia y alerta `pos.sale_after_close`; **no cambia el arqueo cerrado** (inmutable), pero sí
  aparece en reportes. Los movimientos sobre turnos cerrados se rechazan (`SESSION_CLOSED`).
- **Apertura offline en conflicto** (otra persona abrió la caja en línea): la apertura falla con
  `REGISTER_BUSY` y las ventas del turno quedan pendientes; requiere resolución manual del supervisor
  (cerrar el turno en conflicto y reenviar).

### Control de stock y sobreventa (decisión)

El POS **no vende más de lo disponible** en la sede de la caja (`onHand − reserved`, convertido con el
factor de la unidad de venta: 2 "Caja x24" = 48 unidades). El descuento es un `UPDATE` condicional, así
que dos cajas vendiendo la última unidad a la vez → solo una lo logra. La base de datos impide stock
negativo (`onHand >= reserved >= 0`, CHECK) y **no se relaja**:

- **En línea**: sin existencias suficientes → 409 `INSUFFICIENT_STOCK` con el producto, lo pedido y lo
  disponible (`details: { variantId, name, requested, available }`); nada se guarda.
- **Bajo pedido** (`ON_DEMAND`): no controla stock; se vende siempre.
- **Permiso "Permitir vender sin stock"** (Configuración del POS, `allowOversell`): apagado por defecto;
  solo propietario/administrador lo cambian y queda auditado (`pos.settings`). Encendido, la venta en
  línea sin existencias se acepta como sobreventa (igual que la offline).
- **Offline sincronizada**: la venta **se acepta** (el producto ya salió de la tienda). Se descuenta
  solo lo disponible, se registra en el kardex un movimiento `SALE` de cantidad 0 con nota
  `SOBREVENTA: venta POS … N unidad(es) sin existencia registrada`, se marca la venta `shortage`, se
  genera la alerta HIGH `pos.stock_shortage` y la respuesta trae la advertencia "Sobreventa: …".
  *Desviación consciente*: el stock queda en 0, no negativo; el faltante vive en el kardex y la alerta.
  Corrección posterior: conteo o ajuste de inventario.
- **Pantalla de venta**: muestra el disponible por producto, bloquea cantidades por encima y deshabilita
  los agotados (salvo bajo pedido o permiso activo). Sin conexión valida contra el catálogo en caché y lo
  descuenta localmente en cada venta (y lo devuelve al anular).
- Tienda, bot y pedidos del panel ya usan el mismo motor (`reserve`/`issue` condicionales): no sobrevenden.

### Ventas del turno

`GET /api/pos/sessions/:clientId/sales?q=&method=`: ventas del turno (la más reciente primero) con
número, cliente, total, medios, estado, documento DIAN y nota crédito; `totals` netos **sin anuladas**
(cuadran con el arqueo). El cajero solo ve sus turnos (otro turno → 404); supervisores ven todos.
Anular exige PIN de supervisor y motivo, y **solo** ventas de un turno abierto (`409 SESSION_CLOSED`);
emite nota crédito, devuelve stock con kardex y registra la devolución de efectivo en ese turno.

### Cierre de caja con diferencia (confirmación, umbral y PIN)

Caso real que lo motivó: una cajera cerró dos turnos contando $0 con efectivo esperado y quedó un
"faltante" de $1.520.500. Ahora el cierre protege contra errores de conteo:

- **Confirmación en palabras**: si lo contado no coincide con lo esperado, la app de caja muestra
  "Vas a registrar un faltante (o sobrante) de $X… ¿Contaste bien los billetes y monedas?" con dos
  botones grandes: **Volver a contar** y **Sí, cerrar con faltante/sobrante**.
- **Caja en $0**: contar $0 cuando se esperaba efectivo exige además marcar "Confirmo que la caja quedó
  sin efectivo"; sin esa casilla el botón de cierre no se activa.
- **Umbral** (`cashDiffSupervisorThreshold`, Configuración del POS en el panel; pesos enteros, **$50.000
  por defecto**, 0 = cualquier diferencia; solo propietario/administrador, auditado en `pos.settings`):
  si |diferencia de efectivo| lo supera, el cierre necesita **motivo** (mínimo 5 caracteres) y el **PIN
  de un supervisor** (acción `cash_close_diff`, monto = diferencia absoluta, ligado al turno). El
  umbral llega a la caja en `settings` del catálogo.
- **Validado en el servidor** (`POST /api/pos/sessions/:clientId/close` y `closeSession` de `/sync`):
  en línea, sin aprobación válida → `403 CLOSE_APPROVAL_REQUIRED`; sin motivo → `400
  CLOSE_REASON_REQUIRED`; token ya usado → `403 APPROVAL_USED`. Si la caja recibe ese rechazo al
  sincronizar el cierre, el turno vuelve a quedar abierto en el equipo para pedir la aprobación.
- **Sin conexión** (`offline: true` en el cierre): no se puede pedir el PIN, pero el cierre **nunca se
  pierde**: se acepta, queda marcado `closeUnapproved = true` y se levanta la alerta HIGH
  `pos.close_diff_unapproved`.
- Se guarda en el turno: `closeReason`, `closeApprovedById` (supervisor), `closeApprovalId`
  (`PosApproval` consumida) y `closeUnapproved` (migración `20261210120000_pos_close_approval`).
  Aparecen en el informe Z y en la auditoría `pos.session.close`. `closedById` sigue siendo quien cerró.

### Contingencia DIAN

Las ventas offline emiten su documento al sincronizar con `contingency = true`, **fecha/hora de emisión
= hora de la venta** (`createdAt` del dispositivo, acotada a no estar en el futuro) y leyenda de
contingencia en el XML y el PDF. Detalle y puntos a validar con el proveedor en `docs/facturacion.md` §3.1.

## 4. Seguridad

- Guard de plan `@RequireFeature('pos')` en el controlador + `assertFeature('pos')` en los servicios.
- **RBAC**: el rol `CASHIER` (Cajero) es **denegado por defecto** en todo el API (`CASHIER_POS_ONLY`):
  solo entra a endpoints cuyo `@Roles` lo incluye (los del POS). Siempre queda limitado a sus sedes
  asignadas (aunque tenga `allLocations`), debe invitarse con al menos una sede, no se conecta al
  tiempo real del panel y nunca recibe costos (el catálogo y las tirillas no los incluyen).
- Decisión de roles: venden `OWNER`, `ADMIN`, `SELLER`, `CASHIER`; `WAREHOUSE` no; `ACCOUNTANT` y
  `READONLY` solo consultan (reportes, turnos, informes Z, tirillas). Un cajero/vendedor solo ve y opera
  **sus** turnos; dueño y administrador pueden cerrar el turno de otro.
- **Supervisor**: PIN propio (argon2id) de dueños/administradores, bloqueo tras 5 intentos, límite por
  comercio+correo y throttler HTTP; token HMAC-SHA256 de **10 minutos, un solo uso** (fila `PosApproval`
  consumida dentro de la transacción), limitado a la acción (`discount`/`void`/`cash_close_diff`), al monto máximo y
  opcionalmente a la venta. Requerido cuando el descuento total supera `discountSupervisorPct` (10 %
  por defecto), siempre para anular y al cerrar caja con una diferencia sobre `cashDiffSupervisorThreshold`. Offline: el token debía estar vigente a la hora de la venta (y
  tener menos de 72 h); si no, la venta se acepta con advertencia y alerta HIGH `pos.discount_unapproved`.
- Auditoría: apertura, movimientos, cierre (con diferencias), cada venta, anulación, aprobaciones y
  rechazos de supervisor, PIN, configuración y exportaciones. Alertas: faltante, diferencia de arqueo ≥
  $50.000, cierre con pendientes, cierre con diferencia sobre el umbral sin aprobación, descuentos sin aprobación, PIN bloqueado, POS sin documento.
- Multi-tenant: inyección de `merchantId` + RLS en todas las tablas nuevas; claves de comprobantes de
  movimientos deben empezar por `m/<merchantId>/`.

## 5. Qué es real y qué es simulado

| Componente | Estado |
|---|---|
| Cajas, turnos, arqueo por denominaciones, informe Z (PDF con Gotenberg y respaldo nativo), reportes y xlsx | Real |
| Recalculo de precios/impuestos, pagos mixtos, supervisor, idempotencia, sincronización, faltantes | Real |
| Inventario y kardex, pedido de mostrador, anulación con reingreso y devolución | Real |
| Documento equivalente POS: numeración, CUDE, QR, PDF, nota crédito, contingencia | Real en VendeYa; **transmisión simulada** (proveedor simulado) |
| Datáfono, Nequi, Bre-B | **No integrados**: se registran el medio y la referencia que digita el cajero |
| Impresión de tirillas | La API entrega los datos (`receipt`); la impresión es del cliente (PWA) |

## 6. Pendiente para producción

- Validar con el proveedor tecnológico el documento equivalente POS (perfil, campos propios, CUDE) y la
  operación en contingencia (numeración/talonario, marca, plazos) — `docs/facturacion.md` §3.1.
- Agregar `'POS'` no es necesario en `ORDER_CHANNELS` (se usa `COUNTER`); el panel identifica las
  ventas POS por `PosSale.orderId`.
- Integración con datáfonos y conciliación de pagos digitales; cierre de turno de caja ciego (sin mostrar
  el esperado) como opción.
- Resolución asistida de conflictos offline (apertura en conflicto, ventas tardías) desde el panel.
- Precios por lista del cliente en caja (hoy el POS usa la lista por defecto → oferta → precio base).
- Límite de efectivo en caja con alerta de retiro, y devoluciones parciales (hoy la anulación es total).
- Pruebas de carga de `/sync` con lotes grandes y de concurrencia sobre la numeración POS.

## 7. Demo (`SEED_DEMO=true`)

Moda Andina y El Surtidor: una caja por sede, resolución `POS` (prefijo `POS`) y PIN de supervisor de
los dueños **`2468`**. Moda Andina: cajero `cajero.moda@vendeya.demo` (contraseña `VendeYa-Demo-2026`)
en la sede principal y un turno cerrado de ayer con 3 ventas (efectivo, mixta efectivo+tarjeta, Nequi),
documentos equivalentes POS aceptados, un retiro a caja fuerte y un faltante de $500 en el arqueo.
