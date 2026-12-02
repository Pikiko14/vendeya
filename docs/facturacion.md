# Facturación electrónica DIAN

Disponible en los planes **Pro** y **Distribuidor** (función de plan `eInvoicing`). Convierte un pedido
en factura electrónica de venta con un clic, con notas crédito y débito, representación gráfica (PDF),
entrega al cliente y reportes para el contador.

> **VendeYa no firma ni transmite documentos a la DIAN.** Todo pasa por un **proveedor tecnológico
> autorizado** detrás del puerto `EInvoicingProviderPort`. Hoy está implementado un proveedor
> **simulado** completo y el esqueleto del adaptador real. Antes de producción hay que completar y
> validar el adaptador con el proveedor elegido (ver la lista de verificación al final).

## 1. Marco normativo (validar con el proveedor y el contador)

| Tema | Referencia | Estado en VendeYa |
|---|---|---|
| Sistema de facturación electrónica | Resolución DIAN 000165 de 2023 (y sus modificaciones) | Flujo, estados y notas modelados según la resolución |
| Formato técnico | Anexo Técnico de Factura Electrónica de Venta v1.9, UBL 2.1 | XML con la estructura del anexo (simulado) |
| CUFE / CUDE | SHA-384, sección del anexo sobre el código único | Implementado exactamente (ver §4) |
| Código QR | Cadena del anexo + URL `catalogo-vpfe(-hab).dian.gov.co/document/searchqr?documentkey=…` | Implementado |
| Documento equivalente electrónico POS | La Resolución 000165 de 2023 también regula los documentos equivalentes electrónicos (tiquete de máquina registradora con sistema POS) | **Implementado desde el punto de venta** (tipo `POS`, código 20, CUDE con el PIN del software, consumidor final por defecto); ver §3.1 y `docs/pos.md`. Detalles técnicos a **validar con el proveedor** |
| Conservación de documentos | Código de Comercio art. 60 y Ley 962 de 2005 art. 28 (10 años para libros y papeles del comerciante); Estatuto Tributario art. 632 y art. 46 Ley 962 (plazo fiscal, menor) | Configurable por comercio, **10 años por defecto** (`retentionYears`, 5–20) |
| Parámetros por año (UVT, retenciones) | Resolución DIAN anual de UVT; DUR 1625 de 2016 y Decreto 0572 de 2025 para retenciones | Tabla `FiscalYearParams`, editable en plataforma; **`verified=false`** mientras no se confirme |
| Eventos de la factura (RADIAN): acuse 030, recibo del bien 032, aceptación expresa 033, reclamo 031 | Resolución DIAN 000165 de 2023 (eventos y registro de la factura como título valor), Código de Comercio arts. 772–774, Decreto 1074 de 2015 | **Implementado** sobre facturas recibidas de proveedores (§8); transmisión **simulada** |
| Documento soporte en adquisiciones a no obligados a facturar y nota de ajuste | Resolución DIAN 000167 de 2021 y su anexo técnico (CUDS SHA-384) | **Implementado** (§9); transmisión **simulada**; el proveedor real queda como esqueleto |

Los valores iniciales cargados son: UVT 2025 = $49.799 (Resolución DIAN 000193 de 2024) y UVT 2026
= $52.374 (por confirmar); retención en la fuente por compras 2,5 % con base de 27 UVT y ReteIVA 15 %.
El Decreto 0572 de 2025 modificó bases mínimas de retención: por eso ambos años quedan sin verificar
y la vista previa avisa que las retenciones son **informativas** (las practica el comprador).

Los códigos de rechazo del proveedor simulado (FAJ43b, FAK24, FAK46, FAJ73, FAU14, FAD06, FAD09e,
CBG03) imitan el estilo de las reglas de validación del anexo; **los códigos y textos reales los
entrega el proveedor/DIAN**.

## 2. Arquitectura

```
Panel ──REST──▶ EInvoicingController (/api/einvoicing, @RequireFeature('eInvoicing') + @Roles)
                    │
                    ├─ EInvoicingSettingsService   perfil fiscal, proveedor (cifrado), habilitación,
                    │                              resoluciones, parámetros por año, datos fiscales del cliente
                    ├─ EInvoicingService           vista previa, emisión, numeración, notas, reintentos,
                    │                              webhook, alertas, conciliación
                    ├─ EInvoicingDeliveryService   PDF (Gotenberg + respaldo nativo), XML/PDF en MinIO,
                    │                              correo con adjuntos, enlace firmado por WhatsApp/Chat
                    └─ EInvoicingReportsService    reportes y Excel para el contador
                              │
                    BullMQ cola `einvoicing` ──▶ worker (EInvoicingWorkerExtension)
                              │                     send → EInvoicingProviderPort.send()
                              ▼
        EInvoicingProviderPort ── SimulatedEInvoicingProvider (completo)
                               └─ LiveEInvoicingProvider (esqueleto, safeFetch + lista blanca)
                              │
Proveedor ──POST /api/webhooks/einvoicing (HMAC-SHA256 + timestamp)──▶ acuse ACCEPTED/REJECTED
```

Archivos: `apps/api/src/einvoicing/*` (puerto, `ubl.ts` con CUFE/QR/XML, adaptadores, servicios,
controlador y módulo), migración `apps/api/prisma/migrations/20261201120000_einvoicing`, seed demo
`apps/api/prisma/seed-einvoicing.ts`, pruebas `apps/api/test/phase10-einvoicing.e2e.ts`. El motor
tributario (bases, impuestos, retenciones, NIT/DV) vive en `packages/shared/src/einvoice.ts`.

### Flujo de un documento

1. **Vista previa** (`POST /invoices/preview`): calcula líneas, bases, impuestos por tributo/tarifa y
   retenciones informativas a partir de pedidos y/o líneas libres. No asigna número. Devuelve
   advertencias (cliente sin datos fiscales → consumidor final, totales que no cuadran con el pedido,
   parámetros sin verificar…).
2. **Emisión** (`POST /invoices` con `Idempotency-Key`): en **una transacción** bloquea los pedidos
   (`FOR UPDATE`), verifica que no estén ya facturados, toma el consecutivo de la resolución activa
   con bloqueo de fila y crea el documento en estado `QUEUED`. Se encola el trabajo `send`.
3. **Worker** (`send`, 8 intentos con backoff exponencial desde 15 s): construye el documento UBL,
   llama al proveedor, guarda el XML en MinIO, pasa a `SENT` con CUFE/QR/número de seguimiento.
4. **Acuse** (webhook): `ACCEPTED` → genera el PDF y lo envía por correo al adquiriente; si es una
   nota crédito total, la factura pasa a `VOIDED`. `REJECTED` → guarda los errores con mensaje
   legible en español; el documento **conserva su número**.
5. **Reintento** (`POST /invoices/:id/retry`): para `REJECTED` se reenvía con el mismo número
   (la DIAN no validó ese consecutivo) refrescando solo los datos del adquiriente; para fallas
   transitorias del proveedor se reencola.

Estados: `DRAFT` (reservado) → `QUEUED` → `SENT` → `ACCEPTED` | `REJECTED`; `ACCEPTED` → `VOIDED`.
Cada cambio queda en `ElectronicDocumentEvent` (solo inserción) y se emite el evento de tiempo real
`einvoice.status` (`{ documentId, status }`) a la sala del comercio.

### Numeración sin huecos

- `NumberingResolution` guarda resolución, prefijo, rango, vigencia, clave técnica (cifrada) y
  `nextNumber`. Un índice único parcial garantiza **una sola numeración activa por tipo**.
- La emisión hace `SELECT … FOR UPDATE` sobre la resolución activa, valida vigencia (fecha de
  Colombia) y rango, incrementa `nextNumber` y crea el documento en la **misma transacción**: si algo
  falla, el número no se consume; dos emisiones concurrentes nunca comparten número (probado con 30
  emisiones simultáneas).
- Errores claros: `RANGE_EXHAUSTED`, `RESOLUTION_EXPIRED`, `RESOLUTION_NOT_YET_VALID`,
  `NO_ACTIVE_RESOLUTION` (o `EINVOICING_NOT_READY` con la lista de pendientes).
- Las notas crédito/débito no requieren autorización de numeración de la DIAN: si no hay una
  numeración activa para notas se crea un consecutivo interno (`NC`, `ND`). *Validar con el proveedor
  si exige prefijos específicos.*
- Alertas diarias (worker 2:30 a. m., candado distribuido, una por día y resolución): rango usado
  ≥ 90 % (`einvoicing.numbering_range_low`) y vencimiento en ≤ 30 días
  (`einvoicing.resolution_expiring`) vía `AlertService`.

### Inmutabilidad

- Trigger `edoc_guard` en PostgreSQL: con `status <> 'DRAFT'` no se puede cambiar ningún campo fiscal
  (número, fechas, emisor, líneas, totales, impuestos, retenciones, pedidos, referencias…). Solo
  cambian estado, CUFE/QR/seguimiento del proveedor, archivos, intentos y errores. El adquiriente
  solo se puede corregir en la transición `REJECTED → QUEUED` (reenvío). Tampoco se pueden borrar
  documentos emitidos. El historial de eventos es de solo inserción.
- En la API, `PATCH/PUT/DELETE /invoices/:id` responden 409 `DOCUMENT_IMMUTABLE`: las correcciones
  se hacen con notas crédito (total → anula; parcial por líneas/cantidades, sin superar lo facturado
  ni el saldo) y notas débito.

### Almacenamiento y conservación

XML y PDF se guardan en el bucket privado (`m/{comercio}/einvoices/{año}/{id}.xml|pdf`) y solo se
entregan con URLs firmadas de 5 minutos. Cada documento guarda `retainUntil = emisión +
retentionYears`; ningún proceso borra estos objetos (la anonimización de clientes por Ley 1581 no
toca documentos fiscales, que se conservan por obligación legal). *Para producción se recomienda
activar Object Lock/versionado en el bucket.*

### Seguridad

- Roles: emitir, notas, enviar y reintentar → OWNER, ADMIN, ACCOUNTANT (Contador). Configuración
  fiscal, resoluciones y habilitación → OWNER, ADMIN. Credenciales del proveedor → solo OWNER.
  Consulta → además READONLY. SELLER, WAREHOUSE y CHAT_AGENT no acceden. El rol ACCOUNTANT es de
  solo lectura en el resto del sistema (no crea productos, pedidos ni inventario) y ve todas las sedes.
- Plan: `@RequireFeature('eInvoicing')` en el controlador + verificación en el servicio.
- Multi-tenant: inyección de `merchantId` + RLS en las 6 tablas nuevas; `FiscalYearParams` es
  global y de solo lectura para la aplicación.
- Secretos (API key/secret, PIN del software, clave técnica, documento del cliente) cifrados con
  AES-256-GCM; la API solo devuelve `configured: true` / `technicalKeyConfigured: true`. La
  auditoría registra emisiones, notas, reintentos, envíos, cambios de configuración (sin valores).
- Webhook `POST /api/webhooks/einvoicing`: cabeceras `X-Provider-Signature` (HMAC-SHA256 hex de
  `"{timestamp}.{cuerpo}"`) y `X-Provider-Timestamp` (segundos Unix); comparación en tiempo constante,
  ventana anti-replay de 5 minutos e idempotencia por `eventId` (tabla `WebhookEvent`). Secreto en
  `EINVOICING_WEBHOOK_SECRET` (obligatorio cambiarlo en producción).
- Enlaces por WhatsApp/Chat: `/api/public/einvoices/{token}` con HMAC y vigencia de 72 horas,
  redirige a una URL firmada de corta duración.

## 3. Contingencia

- **Proveedor tecnológico caído** (timeout, 5xx, 429): el documento sigue `QUEUED` con
  `PROVIDER_UNAVAILABLE` y mensaje legible; BullMQ reintenta con backoff exponencial; al tercer
  intento se genera alerta MEDIUM y al agotar los intentos una alerta HIGH (“contingencia”). Cada 5
  minutos el worker reencola los documentos en contingencia y concilia con `getStatus` los documentos
  `SENT` sin acuse después de 30 minutos.
- **Contingencia DIAN (tipos 03 y 04)**: cuando la falla es de la DIAN o del facturador, la norma
  permite expedir documentos en contingencia y transmitirlos después (tipo de operación/factura de
  contingencia del anexo, con plazos de transmisión posteriores). En VendeYa el documento ya tiene
  número y fecha de emisión al quedar en cola, por lo que puede entregarse al cliente y transmitirse
  cuando se restablezca el servicio. **Pendiente con el proveedor real**: marcar el documento con el
  tipo de contingencia que corresponda (03 facturador / 04 DIAN), la representación gráfica con la
  leyenda requerida y el plazo de transmisión exigido por el anexo vigente.
- Credenciales inválidas (`PROVIDER_NOT_CONFIGURED`): no se reintenta; alerta HIGH hasta corregirlas.

### 3.1 Documento equivalente POS y contingencia del punto de venta

- **Emisión**: cada venta del POS (`POST /api/pos/sales`) crea en la MISMA transacción el pedido, la
  salida de inventario y el documento: `POS` (documento equivalente electrónico, **consumidor final**
  `222222222222`) o `INVOICE` (factura con los datos fiscales del cliente, si los tiene; si no, a
  consumidor final con advertencia). La numeración usa la resolución activa de tipo `POS` (se registra
  con `POST /api/einvoicing/resolutions`, `documentType: "POS"`; la clave técnica no es obligatoria) con
  el mismo bloqueo de fila que las facturas: sin huecos.
- **CUDE**: el código del documento equivalente usa el **PIN del software** (no la clave técnica),
  igual que las notas; el XML se marca `CUDE-SHA384` y el perfil "documento equivalente electrónico del
  tiquete de máquina registradora con sistema P.O.S." con `InvoiceTypeCode` 20. **Validar con el
  proveedor**: CustomizationID/ProfileID exactos del anexo de documento equivalente, campos propios del
  POS (placa/ubicación de la caja, cajero, subtotal por medio de pago) y si el CUDE incluye los mismos
  campos que el CUFE.
- **Listo para emitir** (`posReadiness`): plan con facturación + perfil fiscal con dirección y DANE +
  resolución `POS` activa, vigente y con rango + proveedor configurado. Si no está listo, la venta se
  registra **sin documento** (tirilla "sin validez fiscal") con advertencia y alerta
  `pos.einvoicing_not_ready`; nunca se bloquea la caja. Si el comercio sí emite y la caja pide `NONE`,
  se emite `POS` igualmente.
- **Anulación**: siempre con nota crédito total (concepto 2) sobre el documento aceptado; si el
  documento sigue en cola o enviado, la anulación responde 409 `DOCUMENT_PENDING` hasta el acuse; si fue
  rechazado no hay nota (no tuvo efecto fiscal).
- **Contingencia del POS**: las ventas registradas sin conexión llegan por `/api/pos/sync` y su
  documento se crea con `contingency = true` (columna inmutable), **fecha y hora de emisión = la hora de
  la venta en el dispositivo** y una nota en el XML; la representación gráfica muestra la leyenda "Emitido
  en contingencia". El número DIAN se asigna al sincronizar (la tirilla offline lleva un número
  provisional `C1-000123`). **Validar con el proveedor**: (a) si el POS debe usar numeración de
  contingencia propia/talonario durante la caída y referenciarla después; (b) la marca exacta en el XML
  (tipo de operación/nota) y la leyenda; (c) el plazo máximo de transmisión posterior; (d) la tolerancia
  de la DIAN a fechas de emisión anteriores a la transmisión.

## 4. Qué es real y qué es simulado

| Componente | Estado |
|---|---|
| Cálculo tributario (bases desde precios con IVA, IVA 19/5/0, excluido, INC 8, redondeo, retenciones con base en UVT) | **Real** (`computeInvoice`, centavos enteros) |
| CUFE (SHA-384 de NumFac+FecFac+HorFac+ValFac+01+ValIva+04+ValINC+03+ValICA+ValTot+NitOFE+NumAdq+ClTec+TipoAmbiente) y CUDE (PIN del software en lugar de la clave técnica) | **Real** (algoritmo del anexo) |
| Cadena y URL del QR | **Real** |
| XML UBL 2.1 (UBLExtensions/DianExtensions, CustomizationID, ProfileExecutionID, UUID, partes con esquema tributario y responsabilidades, PaymentMeans, TaxTotal por tributo/tarifa, WithholdingTaxTotal, LegalMonetaryTotal, líneas; notas con BillingReference y DiscrepancyResponse) | Estructura real; **sin firma** (el espacio de `ds:Signature` queda para el proveedor) y **sin validar contra los XSD** |
| Numeración, inmutabilidad, estados, notas, saldo, reportes, PDF, correo, enlace por chat | **Real** |
| Firma XAdES-EPES, transmisión a la DIAN, acuse (ApplicationResponse), AttachedDocument | **Simulado** (proveedor simulado; acuse asíncrono por la misma ruta del webhook) |
| Set de pruebas de habilitación | **Simulado** |
| Adaptador de proveedor real | Esqueleto (`live.provider.ts`) con `safeFetch` y TODOs |
| Documento equivalente POS (emisión desde la caja, CUDE, QR, nota crédito de anulación, contingencia offline) | **Real** en VendeYa; transmisión **simulada** como el resto |
| Recepción de facturas de proveedores (lectura segura del XML/AttachedDocument/ZIP, extracción, sugerencia de productos) | **Real** (§8) |
| Eventos RADIAN (CUDE del evento, XML ApplicationResponse, orden legal, plazo de 3 días hábiles) | Reglas y CUDE **reales**; respuesta de la DIAN **simulada** (acepta siempre que el CUFE tenga forma SHA-384) |
| Documento soporte y nota de ajuste (numeración DS/NAS, CUDS, XML tipo 05/95, PDF, estados) | **Real** en VendeYa; transmisión **simulada**; en modo real responde «no configurado» |

Valores mágicos del simulador: adquiriente con documento `999999999` o nombre con “RECHAZAR” →
rechazo `FAJ43b`; NIT sin correo → `FAK24`; código DANE inexistente → `FAK46`/`FAJ73`; observaciones
con `[SIMULAR-CAIDA]` (siempre) o `[SIMULAR-CAIDA-1]` (solo el primer intento) → proveedor no
disponible.

## 5. Lista de verificación con el proveedor real

- [ ] Contrato y credenciales por ambiente (habilitación/producción); URL base en
      `EINVOICING_PROVIDER_URL` (queda en la lista blanca de salida automáticamente).
- [ ] Modelo de firma: certificado del proveedor (mandato) o del comercio; custodia del certificado
      fuera de VendeYa.
- [ ] Formato de envío (XML sin firmar vs. JSON propio) y mapeo de respuesta y errores DIAN.
- [ ] `SoftwareProvider`/`ProviderID` y `SoftwareSecurityCode` con el NIT y software del proveedor.
- [ ] Set de pruebas con el `TestSetId` de la DIAN y paso a producción.
- [ ] Verificación del CUFE/CUDE devuelto contra el calculado (el adaptador ya lo exige).
- [ ] URL del QR y textos obligatorios de la representación gráfica vigentes.
- [ ] Validación del XML contra los XSD/reglas del anexo vigente (v1.9 o posterior).
- [ ] Entrega al adquiriente: AttachedDocument + ApplicationResponse (en la simulación se adjunta el
      XML de la factura) y eventos RADIAN si se requieren (acuse, recibo, aceptación).
- [ ] Timeouts, límites de tasa, reintentos e idempotencia del lado del proveedor.
- [ ] Webhooks: cabeceras y algoritmo de firma reales, IPs de origen, reintentos del proveedor.
- [ ] Contingencia 03/04: marcación, leyendas y plazos.
- [ ] Prefijos/consecutivos de notas crédito y débito exigidos por el proveedor.
- [ ] Documento equivalente POS: CustomizationID/ProfileID, campos propios del POS y contingencia (§3.1).
- [ ] Confirmar parámetros tributarios del año (UVT, bases y tarifas) y marcarlos `verified`.
- [ ] **Eventos RADIAN** (`sendReceptionEvent` en `live.provider.ts`, hoy lanza «no configurado»): endpoint
      del proveedor para ApplicationResponse, firma del evento (certificado del comercio o mandato),
      datos de la persona que recibe (032), ubicación exacta del concepto del reclamo (031), respuesta
      síncrona o por webhook, verificación del CUDE, consulta de eventos ya registrados en RADIAN.
- [ ] **Documento soporte** (`send` con tipo `SUPPORT_DOCUMENT`/`SUPPORT_ADJUSTMENT_NOTE`, hoy lanza «no
      configurado»): validar contra el anexo vigente el XML (CustomizationID 10/11, ProfileID, tipo 05/95,
      `InvoicePeriod` por línea, partes), el CUDS, el QR y los textos de la representación gráfica.
- [ ] Recepción por correo/buzón del proveedor (descarga automática de facturas recibidas) si se contrata.

## 6. API (resumen)

Todo bajo `/api/einvoicing`, montos en **centavos**:
`GET/PUT /settings`, `PUT /settings/provider` (OWNER), `PATCH /enablement/:step`,
`POST /enablement/test-set`, `GET/POST /resolutions`, `POST /resolutions/:id/activate`,
`GET /fiscal-years`, `GET/PUT /customers/:id/fiscal`, `POST /invoices/preview`,
`POST /invoices` (Idempotency-Key), `GET /invoices`, `GET /invoices/:id`, `POST /invoices/:id/retry`,
`GET /invoices/:id/pdf|xml` (`{ url }`), `POST /invoices/:id/send`, `POST /invoices/:id/credit-notes`,
`POST /invoices/:id/debit-notes`, `GET /reports`, `GET /reports/export` (xlsx).
Plataforma: `GET/PUT /api/platform/fiscal-years/:year`. Pedidos: `invoiceId`, `invoiceStatus` e
`invoiceNumber` en lista y detalle. Productos: `taxCode` (manda sobre `taxRate`; INC_8 → 8 %).
Domicilio: se factura como línea aparte **excluida** (cuadra con el IVA del pedido; validar con el
contador).

Recepción, RADIAN y documento soporte (detalle completo de cuerpos, respuestas y códigos de error en el
contrato del panel): `POST /received/upload` (multipart `file`), `POST /received/upload/bulk` (`files`,
hasta 10), `GET /received`, `GET /received/:id`, `GET /received/:id/original`,
`POST /received/:id/events`, `GET /support-documents/readiness`, `POST /support-documents`
(Idempotency-Key), `GET /support-documents`, `GET /support-documents/:id`, `GET /support-documents/:id/pdf|xml`,
`POST /support-documents/:id/retry`, `POST /support-documents/:id/adjustment-notes`.

## 7. Demo

Con `SEED_DEMO=true`: Moda Andina (Pro) y El Surtidor (Distribuidor) quedan con perfil fiscal,
habilitación avanzada, resolución de habilitación activa (prefijo `SETP`) y facturas en distintos
estados (aceptadas, una rechazada con `FAJ43b` y una anulada con nota crédito `NC1`). Sabor Paisa
usa INC 8 % en sus productos, pero su plan (Emprendedor) no incluye facturación. Moda Andina y El
Surtidor tienen además resolución `POS` (prefijo `POS`) y Moda Andina un turno de caja cerrado con
documentos equivalentes POS aceptados (ver `docs/pos.md`).

## 8. Recepción de facturas de proveedores y eventos RADIAN

Cuando un proveedor le vende al comercio, le envía su factura electrónica (normalmente un ZIP por correo
con el **AttachedDocument** de la DIAN y el PDF). En **Compras** el comercio sube ese archivo y VendeYa:

1. **Lee el archivo de forma segura** (`reception-parser.ts`, parser `saxes` sin resolución de entidades):
   - rechaza cualquier `DOCTYPE`/`ENTITY` antes de parsear (sin XXE ni «billion laughs»), también dentro
     de la factura embebida; rechaza UTF-16 y codificaciones raras;
   - límites: XML 2 MB, ZIP 5 MB, máx. 10 entradas y 3 XML por ZIP, 60 000 elementos, 48 niveles,
     1000 líneas; en el ZIP solo se descomprimen los `.xml` y con tope de 2 MB **en flujo** (aunque la
     cabecera mienta); sin rutas `..`/absolutas (zip slip) ni ZIP anidados.
2. **Valida** UBL 2.1, CustomizationID, ProfileID, CUFE (SHA-384 de 96 caracteres), número, fecha, NIT y
   **DV del proveedor**, y que el **NIT del comprador sea el del comercio** (si no, error claro). En el
   AttachedDocument verifica que el CUFE del contenedor coincida y lee si la DIAN ya lo validó (código 02).
3. **Extrae** proveedor (régimen, responsabilidades, correo, dirección), número, fechas, moneda, líneas
   (cantidad, precio sin impuestos, descuento, IVA/INC, código del proveedor, código de barras GTIN),
   impuestos, retenciones informadas y totales. Montos exactos en centavos; la API los entrega también
   en pesos enteros para prellenar la compra.
   También recibe **notas crédito y débito** del proveedor (ver §8.1).
4. **Sugiere el producto** de cada línea: equivalencias del proveedor (`SupplierProductCode`, las aprende
   Compras), código de barras único o SKU igual al código del proveedor.
5. **Guarda** el original en el almacenamiento privado (descarga por URL firmada de 5 minutos) y la
   factura en `ReceivedDocument`, **única por comercio + CUFE** (subirla otra vez devuelve la misma).
   Cuando Compras registra la compra emite `einvoice.received.linked` y aquí queda el vínculo.

### Eventos RADIAN (lo que el comercio le responde al proveedor ante la DIAN)

| Evento | En palabras sencillas | Regla |
|---|---|---|
| **030** Acuse de recibo | Confirma que recibiste la factura (no que la aceptas). | Primero |
| **032** Recibo del bien o servicio | Confirma que recibiste la mercancía o el servicio. | Después del 030 |
| **033** Aceptación expresa | Aceptas la factura: queda lista para cobro o para negociarse (título valor). | Después del 032; excluye el 031 |
| **031** Reclamo | Reclamas porque algo no está bien: 01 inconsistencias, 02 mercancía no entregada totalmente, 03 parcialmente, 04 servicio no prestado. | Después del 032 y dentro de **3 días hábiles**; excluye el 033 |

Cada evento se envía una sola vez (también lo impide la base de datos), lleva consecutivo `RAD` del
comercio, CUDE (SHA-384 de número + fecha + hora + NIT del comercio + NIT del proveedor + código +
número de la factura + tipo 01 + PIN del software) y XML `ApplicationResponse`; queda en un historial de
solo inserción y en la auditoría.

Notas legales (validar con el contador): la factura es **título valor** cuando está aceptada. Si después
del 032 pasan 3 días hábiles sin aceptar ni reclamar, opera la **aceptación tácita** (evento 034, que
registra el **proveedor**, no el comercio): por eso VendeYa ya no deja reclamar pasado ese plazo.
Hacer los eventos es importante para descontar costos y el IVA de la compra, y para que el proveedor
pueda negociar la factura (factoring).

**Simulado**: la respuesta de la DIAN (acepta de inmediato si el CUFE tiene forma válida; con
`[SIMULAR-CAIDA]` en la nota simula caída del proveedor). **Real**: orden, plazos, CUDE y XML.
El proveedor real debe implementar `sendReceptionEvent` (ver §5).

### 8.1 Notas crédito y débito del proveedor

El proveedor corrige su factura con una **nota crédito** (devolución, descuento, ajuste de precio,
anulación) o una **nota débito** (intereses, gastos por cobrar, cambio del valor). Se cargan igual que las
facturas: XML UBL 2.1 `CreditNote` / `DebitNote`, dentro del AttachedDocument o en un ZIP, y se pueden
mezclar con facturas en la carga masiva. **Mismas defensas** que la factura (sin DTD/entidades, límites,
ZIP seguro, DV del proveedor, NIT del comprador = comercio, CUDE del contenedor = el de la nota).

- **Qué se lee**: CUDE (`cbc:UUID`, SHA-384), número, fechas, `CreditNoteTypeCode` (solo **91**; otro tipo,
  p. ej. 95, → `UNSUPPORTED_DOCUMENT`), factura que corrige (`BillingReference/InvoiceDocumentReference`:
  número, CUFE, fecha), concepto (`DiscrepancyResponse`: código y descripción, con su nombre según el anexo
  técnico: crédito 1–6, débito 1–4), líneas (`CreditedQuantity` / `DebitedQuantity`), impuestos y totales
  (`LegalMonetaryTotal`; en la nota débito `RequestedMonetaryTotal`). Si falta la referencia o el concepto
  queda como advertencia.
- **Cómo se guarda**: `ReceivedDocument` con `kind` = `INVOICE | CREDIT_NOTE | DEBIT_NOTE`; el CUDE va en
  `cufe`, así la unicidad **comercio + CUFE/CUDE** también hace idempotente la nota. Se relaciona con la
  factura recibida que corrige (`referencedDocumentId`) por CUFE o, si la nota no lo trae, por número del
  mismo proveedor; si la nota llega **antes** que la factura, se relaciona cuando la factura se carga.
  Migración `20261214120000_einvoice_reception_notes` (aditiva; la tabla ya tiene RLS forzada).
- **RADIAN no aplica a notas**: los eventos 030/032/033/031 son de la factura (título valor). La nota no
  muestra botones; el API responde `409 RADIAN_NOT_FOR_NOTES`. Su estado visible es «Recibida».
- **Registro en Compras (sin cambiar la API de Compras)**:
  - **Nota crédito** → `POST /api/purchases/credit-notes` sobre la **compra que registró la factura
    original**. El detalle trae `creditNoteDraft` con el cuerpo listo: cada línea de la nota se empareja
    con una línea de la compra (código del proveedor, código de barras, descripción o única línea);
    conceptos 1 (devolución) y 2 (anulación) → unidades (`quantity`, sale del inventario); los demás →
    valor sin IVA (`amount`, con tope en lo que queda por acreditar). El panel envía el **CUDE** como `cufe`
    y así la nota queda vinculada (`purchaseCreditNoteId`). Requisitos: la factura original cargada y
    registrada como compra, no anulada ni pendiente de recepción.
  - **Nota débito** → **compra nueva** del mismo proveedor con `POST /api/purchases/invoices`
    (`supplierInvoiceNumber` = número de la nota, `cufe` = CUDE, `receivedDocumentId` = la nota y `notes`
    que la relaciona con la factura original). Sus líneas se prellenan como gasto/cargo (no mueven
    inventario). Compras emite `einvoice.received.linked` y la nota queda vinculada a esa compra.
  - Compras no tiene hoy «compra complementaria» ni ajuste de costo de inventario por nota débito: si la
    nota débito cambia el costo de mercancía, el contador debe reclasificarlo (pendiente). Tampoco hay un campo de Compras que guarde el vínculo
    nota débito → compra original: queda en el texto de `notes` y en `reference` de la nota recibida.

## 9. Documento soporte en adquisiciones a no obligados a facturar

Cuando el comercio le compra a alguien que **no está obligado a facturar** (por ejemplo, un campesino o
una persona natural no responsable de IVA), es el **comercio** quien genera el documento soporte para poder
tomar la compra como costo o gasto (y el IVA descontable si aplica). El vendedor va como
`AccountingSupplierParty` y el comercio como adquiriente (`AccountingCustomerParty`).

- **Numeración**: requiere resolución autorizada por la DIAN, igual que la factura: se registra en
  Resoluciones con el tipo «Documento soporte» (prefijo sugerido `DS`; no pide clave técnica). Las notas
  de ajuste usan un consecutivo interno `NAS`.
- **Emisión**: `POST /api/einvoicing/support-documents` con el proveedor (tercero registrado o sus datos),
  las líneas (en centavos; por defecto **excluidas** de IVA), retenciones informativas y, si aplica, la
  compra (`purchaseInvoiceId`, emite `einvoice.support_document.issued`). Se reutiliza el flujo de la
  factura: cola, estados `QUEUED → SENT → ACCEPTED/REJECTED`, webhook firmado, PDF y XML.
- **CUDS** = SHA-384(NumDS + FecDS + HorDS + ValDS + 01 + ValIva + ValTotal + documento del vendedor +
  NIT del comercio + PIN del software + ambiente). XML tipo **05** (nota de ajuste: `CreditNote` tipo **95**
  con referencia al CUDS), CustomizationID 10 (residente) / 11 (no residente), `InvoicePeriod` por línea.
- **Nota de ajuste**: sobre un documento soporte aceptado (conceptos 1 a 5; el 2 es anulación total). La
  nota total aceptada deja el documento soporte **anulado** (`VOIDED`).
- El documento soporte **no es una venta**: no sale en la lista de facturas ni en los reportes de
  facturación y no dispara la contabilización de ventas (lo contabiliza Compras con la compra).
- Si el tercero está marcado como responsable de IVA se avisa: debe expedir factura electrónica.
- Limitación: como en la factura, un documento soporte rechazado se reenvía con el mismo número, pero los
  datos del vendedor no se pueden corregir (contenido inmutable): se anula con nota o se genera otro.

**Simulado**: transmisión y validación (rechazo con documento `999999999` o nombre con «RECHAZAR»,
código `DSAJ43b`). En modo **real** el adaptador responde «no configurado» hasta implementarlo (ver §5).

## 10. Datos fiscales unificados (emisor)

Desde la migración `20261220110000_fiscal_unified` los datos del emisor (tipo de persona, documento y DV, razón social,
nombre comercial, régimen, responsabilidades del RUT, correo de facturación, dirección, municipio y teléfono) ya no se
guardan en `FiscalProfile.party`: se leen de los **datos fiscales unificados** (`BusinessFiscalProfile`, servicio
`apps/api/src/fiscal/fiscal-profile.service.ts`), que también usan Contabilidad, Impuestos, Compras y el POS.
`EInvoicingSettingsService.profile()` arma el emisor desde ahí; `FiscalProfile` conserva solo lo del proveedor
(modo, ambiente, credenciales cifradas), la conservación y las retenciones sugeridas.

- Se editan en `PUT /api/fiscal/business` (Configuración → Datos fiscales). `PUT /einvoicing/settings` sigue aceptando
  `party` por una versión (proxy: escribe en los datos unificados) y conserva `retentionYears`/`retentionDefaults`.
- Régimen en la factura: `RESPONSABLE_IVA` si es responsable de IVA; si no, `SIMPLE` o `NO_RESPONSABLE_IVA`.
- `GET /einvoicing/settings` trae `fiscalMissing` (datos que faltan, con el enlace para completarlos).
- Contrato completo: `fiscal-unificado-api.md`.
