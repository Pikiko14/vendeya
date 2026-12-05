# VendeYa — WhatsApp (modelo híbrido)

VendeYa conecta WhatsApp de dos formas, según el plan del comercio. Ambas pasan por el mismo
puerto de canales (`ChannelSenderService`) y el mismo Chat Center y bot.

| | Baileys (QR, no oficial) | Cloud API oficial de Meta |
|---|---|---|
| Plan | Emprendedor | Pro y Distribuidor |
| Conexión | Escanear un QR desde el panel | Embedded Signup (número y cuenta del comercio) |
| Quién paga los mensajes | Nadie (WhatsApp Web) | El comercio, directamente a Meta |
| Botones y listas | Respaldo automático en texto numerado | Nativos (≤3 botones o lista paginada) |
| Campañas | **Prohibidas** (bloqueadas en API y en el gateway) | Sí, con plantillas de marketing aprobadas |
| Riesgo de bloqueo | Existe (ver abajo) | No |

## 1. Conectar por QR (Baileys)

1. El propietario/administrador verifica su correo.
2. Panel → WhatsApp → "Conectar por QR". Se muestra el **aviso de riesgo**: el número puede ser bloqueado por WhatsApp; se recomienda un número secundario. La aceptación se guarda con fecha y usuario (y queda en la auditoría).
3. Se genera el QR (válido ~60 s). En el teléfono: WhatsApp → Dispositivos vinculados → Vincular dispositivo.
4. El estado pasa a **Conectado**. La sesión vive en el contenedor `wa-gateway`, cifrada en disco; se reconecta automáticamente con backoff exponencial y se restaura tras reinicios.

**Reglas anti-bloqueo (obligatorias en código, `apps/wa-gateway/src/anti-ban.ts`, adaptado de app-calendar):**
* Cola serial por comercio, pausa mínima entre envíos con jitter y efecto "escribiendo" proporcional al texto.
* Máximo 18 mensajes/min por comercio y 8/min por chat (si se alcanza, el envío espera).
* Agrupación de mensajes entrantes del mismo chat (debounce) antes de responder.
* **Solo responde a quien escribe primero**: el gateway registra quién escribió y rechaza cualquier envío a otros números; el API además exige un mensaje entrante previo en la conversación.
* Solo chats privados (se ignoran grupos, estados y canales).

**Riesgos del modo QR:** WhatsApp no autoriza clientes no oficiales; puede bloquear el número temporal o permanentemente, sobre todo con números nuevos, mucho volumen o reportes de spam. No hay garantía de entrega de botones (por eso el texto numerado). Para operación crítica, migrar a Cloud API (plan Pro).

## 2. Cloud API oficial (Meta)

### Requisitos en Meta
1. **Meta Business Manager** del proveedor (VendeYa) con **verificación de empresa** completada.
2. Una **App de Meta** tipo "Business" con el producto WhatsApp; para que cada comercio conecte su propio número, VendeYa debe operar como **proveedor tecnológico (Tech Provider)** y habilitar **Embedded Signup** (Facebook Login for Business con `config_id`).
3. Permisos aprobados en App Review: `whatsapp_business_management` y `whatsapp_business_messaging`.
4. Webhook de la app: `https://app.<DOMINIO>/api/webhooks/meta` con el token de verificación `META_VERIFY_TOKEN`; suscribirse a `messages` y `message_template_status_update`.
5. Variables: `META_APP_ID`, `META_APP_SECRET` (valida `X-Hub-Signature-256`), `META_VERIFY_TOKEN`, `META_CONFIG_ID` (configuration ID del Embedded Signup) y `META_MODE=live`. Sin `META_APP_ID` o `META_CONFIG_ID` el panel muestra "La conexión oficial aún no está activa" y sugiere el QR.
6. En la app de Meta: dominio `app.vendeloya.tech` en *Allowed domains* / *Valid OAuth redirect URIs* de Facebook Login for Business.

### Conectar un comercio
* Panel → WhatsApp → "Conectar con Meta" → **Abrir ventana de Meta**: el panel carga el SDK de Facebook (`apps/panel/src/modules/whatsapp/metaSignup.ts`), abre `FB.login` con `config_id` y escucha el mensaje `WA_EMBEDDED_SIGNUP` (solo de `*.facebook.com`). El API además lee el número y el nombre verificado de Meta y **registra el número** (`/register`) con un PIN de verificación en dos pasos generado y guardado cifrado. La CSP del panel permite `connect.facebook.net` y `*.facebook.com`, y COOP es `same-origin-allow-popups` para que la ventana de Meta pueda avisarle al panel. El panel recibe `code`, `phone_number_id` y `waba_id` y los envía a `POST /api/whatsapp/cloud/embedded-signup`; el API intercambia el código por el token, lo **cifra** (AES-256-GCM), suscribe la app al WABA y deja el canal Conectado.
* Alternativa (soporte): `POST /api/whatsapp/cloud/manual` con un token permanente de usuario del sistema (solo propietario).
* El comercio paga sus conversaciones directamente a Meta (método de pago en su WABA).

### Funcionamiento
* **Webhook**: firma HMAC-SHA256 con el App Secret comparada en tiempo constante; firma inválida → 403. Meta recibe 200 de inmediato y el procesamiento ocurre en la cola `meta-webhooks` del worker, de forma **idempotente** (cada id de mensaje/estado se procesa una sola vez).
* **Ventana de 24 h**: cada mensaje del cliente abre/renueva `windowExpiresAt`. Con la ventana cerrada, el Chat Center solo permite **plantillas aprobadas** (`WINDOW_CLOSED`).
* **Plantillas**: crear en el panel (categoría utilidad o marketing, variables `{{1}}`, `{{2}}`…), enviar a aprobación y sincronizar estado (también llega por webhook).
* **Estados de entrega**: enviado/entregado/leído/fallido actualizan el mensaje y los destinatarios de campañas.
* **Anuncios "Clic a WhatsApp"**: el dato `referral` del webhook se guarda en la conversación (atribución) y se cuenta en el medidor.
* **Medidor de consumo** (`GET /api/whatsapp/usage`): mensajes de servicio del mes frente a los 1.000 gratis por número, plantillas por categoría y costo estimado con la tarifa COP configurable en el panel de plataforma. Alerta al 80 %.

### Campañas (Pro/Distribuidor, solo Cloud API)
Solo contactos con opt-in de marketing vigente; antes de enviar se muestran destinatarios, costo estimado (destinatarios × tarifa de marketing), tope de presupuesto y límite mensual del plan (Pro 2.000, Distribuidor 10.000); el envío es escalonado por cola con reintentos. La palabra **SALIR** da de baja al contacto automáticamente. Botón de la plantilla recomendado: URL `https://app.<DOMINIO>/api/public/c/{{1}}` (registra el clic y redirige a la tienda). Como alternativa se recomienda pautar anuncios "Clic a WhatsApp", cuyas conversaciones no pagan plantilla de marketing.

## 3. Modo simulado (desarrollo y demos)
* `META_MODE=simulated`: el adaptador `SimulatedMeta` registra los envíos sin red; Embedded Signup acepta cualquier código (excepto `invalid`).
* `WA_GATEWAY_MODE=simulated`: el gateway muestra un QR de prueba y "conecta" a los 4 s.
* Panel → WhatsApp → "Simular mensaje entrante" (`POST /api/whatsapp/channels/:id/simulate-inbound`) y el simulador del bot (`POST /api/assistant/simulate`) permiten probar el Chat Center y el bot sin teléfono.

## 4. Plan Gratis
Sin bot ni WhatsApp conectado: el catálogo ofrece el botón **wa.me** con el pedido prellenado (el pedido se registra igual en VendeYa).

## 5. Documentos PDF (cotizaciones)
El Chat Center envía documentos PDF que genera VendeYa (hoy: **cotizaciones**, Pedidos → Cotizaciones → "Por WhatsApp"):
* **Cloud API**: se sube a `/{phone-number-id}/media` y se envía `type: document` con `filename` y pie (`caption`). Solo con la ventana de 24 h abierta; si está cerrada, el panel explica que se envíe por correo o se escriba primero con una plantilla aprobada.
* **QR (Baileys)**: el API encola `document` (base64, solo `application/pdf`, máx. ~10 MB) con `fileName`; el gateway lo envía como `{ document, mimetype, fileName, caption }`. Solo a contactos que escribieron primero.
* Queda en el historial como mensaje `DOCUMENT` con el PDF en almacenamiento privado (`mediaKey`), se puede abrir desde el chat y reenviar si falló.
* Sin conversación con el cliente, el panel ofrece copiar el texto con un enlace firmado al PDF (`/api/public/quotes/<token>`, vence 7 días después de la vigencia, máximo 30 días) o abrir `wa.me` con el mensaje listo.
