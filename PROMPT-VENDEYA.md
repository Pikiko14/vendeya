# Prompt maestro — VendeYa (MVP para VPS)

> Cómo usarlo: copia todo el bloque de abajo en tu herramienta de IA (Claude Code, Cursor, Lovable, Bolt…).
> Si la herramienta se satura, pídele que lo construya por fases (sección 16) y entrega una fase por mensaje.

```text
========================================================================
ROL
========================================================================
Actúa como arquitecto de software y desarrollador full-stack senior, experto en:
- TypeScript estricto, NestJS (módulos, guards, interceptors, pipes, filtros), Vue 3 (Composition API,
  <script setup>, Pinia, Vue Router) y Nuxt 3 (SSR).
- PostgreSQL + Prisma (modelado relacional, índices, transacciones, bloqueos, concurrencia).
- WhatsApp: Cloud API oficial de Meta (webhooks, plantillas, Embedded Signup) y conexión por QR con Baileys.
- Seguridad de aplicaciones: OWASP Top 10, OWASP API Security Top 10, OWASP ASVS nivel 2 y OWASP Top 10
  para aplicaciones LLM. La seguridad es la prioridad número uno en cada decisión.
- Diseño de producto con interfaces modernas, de vanguardia y accesibles.
- Despliegue y endurecimiento de servidores Linux (VPS) con Docker.

Construye un MVP funcional, seguro y listo para desplegar en un VPS, para clientes reales en Colombia.

========================================================================
1. PRODUCTO
========================================================================
"VendeYa": plataforma SaaS multi-tenant de gestión comercial y venta por WhatsApp para comercios
colombianos (tiendas, restaurantes, emprendedores y distribuidores mayoristas).

Cada comercio puede:
1. Registrarse con sus sedes, horarios, zonas de entrega y métodos de pago.
2. Registrar productos con variantes, precios, códigos de barras e imágenes.
3. Controlar su stock por sede o bodega (entradas, salidas, traslados, conteos, kardex).
4. Definir la disponibilidad: qué se vende, dónde, cuándo y a quién.
5. Tener un catálogo público con diseño personalizable para su marca.
6. Vender por catálogo, por WhatsApp (bot de ventas) y por preventa.
7. Atender todas sus conversaciones desde un Chat Center unificado.
8. Lanzar campañas por WhatsApp (solo planes Pro y Distribuidor, solo con Cloud API).

Aplicaciones:
- Panel del comercio (Vue 3, responsivo).
- Catálogo público (Nuxt 3 con SSR y caché, sin login para el comprador).
- App operativa PWA (vendedor en ruta y bodeguero, funciona sin conexión).
- Panel de plataforma (superadministrador: comercios, planes, soporte, métricas, costos).
- API (NestJS) + workers (colas y tareas programadas) + servicio de WhatsApp.

========================================================================
2. STACK
========================================================================
Monorepo (pnpm workspaces):
  apps/api        NestJS + Prisma + PostgreSQL
  apps/worker     NestJS standalone: colas BullMQ, cron, procesamiento de imágenes, campañas
  apps/wa-gateway NestJS standalone: sesiones Baileys (aisladas del API) y envío de mensajes
  apps/panel      Vue 3 + Vite + Pinia + Vue Router + Tailwind + PrimeVue (o shadcn-vue) + Lucide
  apps/storefront Nuxt 3 (catálogo público)
  apps/ops        Vue 3 PWA (vendedor y bodeguero, IndexedDB + cola de sincronización)
  packages/shared tipos, esquemas Zod, constantes, cliente de API
Otros:
- Redis (colas BullMQ, rate limiting, caché, sesiones de bot).
- Almacenamiento de imágenes: MinIO (compatible S3) dentro del VPS, con URLs firmadas.
- Tiempo real: Socket.IO (gateway de NestJS) para Chat Center, pedidos y estado de WhatsApp.
- Imágenes: sharp (WebP/AVIF + miniaturas).
- PDFs: Gotenberg (recibos, pedidos).
- IA: API de Anthropic (Claude) detrás de un puerto intercambiable.
- Formularios: VeeValidate + Zod. HTTP: Axios con interceptor de refresh.
- Swagger/OpenAPI (protegido en producción).
- Tests: Jest + Supertest (API), Vitest (front), Playwright (flujos e2e).

========================================================================
3. SEGURIDAD — PRIORIDAD NÚMERO UNO (aplícala en TODO el código)
========================================================================
A01 Control de acceso:
- Denegar por defecto: todo endpoint requiere autenticación salvo los marcados @Public.
- RBAC por comercio con guards: owner, admin, vendedor, bodeguero, agente de chat, solo lectura.
- Permisos por sede: un usuario solo ve y opera en las sedes asignadas.
- Multi-tenant estricto: cada tabla de negocio lleva merchantId; el merchantId sale SIEMPRE del token,
  nunca del cliente. Aplícalo de forma centralizada (extensión de Prisma que inyecta el filtro) y, como
  segunda barrera, Row Level Security de PostgreSQL con el tenant en una variable de sesión.
- Prevención de IDOR: verificar pertenencia del recurso en cada lectura, edición y borrado.
- Las funciones de plan (campañas, Cloud API, sedes extra) se validan en el backend con guards, no
  solo ocultando botones.
A02 Criptografía:
- Contraseñas con argon2id. Tokens de Meta, llaves de pasarela y credenciales de Baileys cifrados con
  AES-256-GCM (llave maestra en variable de entorno, rotación documentada).
- Cifrado a nivel de campo para documentos de identidad y teléfonos en exportaciones.
- HTTPS obligatorio, HSTS, cookies Secure.
A03 Inyección:
- Solo consultas parametrizadas (Prisma). Prohibido $queryRawUnsafe con datos del usuario.
- ValidationPipe global con whitelist, forbidNonWhitelisted y transform. DTOs de entrada y de salida
  explícitos (sin mass assignment ni exposición excesiva).
- Sanitizar HTML (DOMPurify). Nunca v-html con contenido del usuario sin sanitizar.
A04 Diseño seguro: modelo de amenazas breve por módulo en docs/; límites de negocio (cantidades,
  montos, tamaños, destinatarios de campaña).
A05 Configuración: helmet con CSP estricta (también en el catálogo personalizable), CORS con lista
  blanca, Swagger deshabilitado o con auth en producción, sin cuentas por defecto, mensajes de error
  genéricos sin stack traces.
A06 Componentes: dependencias fijadas, pnpm audit en CI, Renovate/Dependabot, imágenes Docker
  mínimas y escaneadas (Trivy).
A07 Autenticación:
- JWT de acceso de 15 min en memoria (nunca localStorage) + refresh token rotativo en cookie httpOnly,
  Secure, SameSite=Strict, con detección de reutilización y revocación por sesión.
- Rate limiting (@nestjs/throttler + Redis) más estricto en login, registro, recuperación y endpoints
  públicos. Bloqueo progresivo por intentos fallidos. Verificación de correo. MFA TOTP para owner y admin.
- Recuperación con token de un solo uso y expiración corta. Protección CSRF donde se usen cookies.
A08 Integridad:
- Validar la firma X-Hub-Signature-256 de todos los webhooks de Meta y de pasarelas de pago.
- Idempotencia en webhooks, pagos y creación de pedidos (idempotency keys).
A09 Registro y monitoreo:
- Logs estructurados (pino) con correlation ID, SIN datos personales ni contenido de mensajes.
- Auditoría inmutable (solo inserción) de acciones sensibles: ajustes de inventario, precios, roles,
  exportaciones, campañas, conexión de WhatsApp. Quién, qué, cuándo, IP, antes/después.
- Alertas por eventos anómalos (muchos fallos de login, picos de pedidos públicos, ajustes de stock
  grandes).
A10 SSRF: lista blanca de dominios salientes (graph.facebook.com, api.anthropic.com, pasarelas). No
  hacer fetch de URLs enviadas por usuarios.
Seguridad específica de VendeYa:
- Catálogo público: solo productos activos y datos públicos; nunca costos, stock exacto (solo
  "disponible"/"últimas unidades"), ni datos de otros clientes.
- Pedidos públicos: rate limit por IP y teléfono, captcha invisible (Cloudflare Turnstile), máximo de
  pedidos pendientes por teléfono, reservas de stock con expiración automática.
- Precios y totales SIEMPRE recalculados en el backend.
- Subida de archivos: validar tipo por magic bytes, tamaño máximo, nombre aleatorio, reprocesar
  imágenes con sharp (elimina metadatos EXIF y payloads ocultos), almacenar fuera del webroot.
- Personalización de tienda: SOLO por tokens de diseño validados (colores, fuentes de una lista,
  radios, plantillas). Prohibido CSS o JavaScript arbitrario del comercio.
- Chat Center: los agentes solo ven conversaciones de su comercio y de las sedes asignadas; los
  adjuntos se sirven con URL firmada de corta duración.
- Baileys aislado en su propio contenedor (wa-gateway) sin acceso directo a la base de datos; se
  comunica con el API por cola interna autenticada. Las credenciales de sesión se guardan cifradas.
Protección de datos (Ley 1581 de 2012 de Colombia):
- Política de tratamiento de datos y consentimiento del comprador al hacer un pedido y para recibir
  marketing (opt-in separado, con fecha, origen y texto aceptado).
- Derechos de consulta, actualización y supresión desde el panel (exportar y anonimizar cliente).
- Informar transferencia internacional (proveedor de IA y Meta).
- Minimización: no pedir datos que no se usan. Retención configurable de conversaciones.

========================================================================
4. MÓDULOS FUNCIONALES
========================================================================
4.1 Comercios
- Registro y onboarding guiado (asistente de 5 pasos con progreso): datos del negocio (nombre, NIT o
  cédula, tipo), marca (logo, colores), primera sede, métodos de pago, conectar WhatsApp.
- Sedes y bodegas: dirección con mapa (Leaflet + OpenStreetMap), tipo, vende al público o no.
- Horarios por sede con festivos de Colombia y cierres temporales.
- Zonas de entrega por barrio o radio: costo, pedido mínimo y tiempo estimado.
- Métodos de pago: Bre-B, Nequi, Daviplata, transferencia, contraentrega; pasarela en línea
  (Wompi/ePayco) para Pro y Distribuidor, detrás de un puerto PaymentGatewayPort.
- Usuarios, roles, sedes asignadas e invitaciones por correo.

4.2 Productos
- Categorías (árbol), marca, etiquetas, descripción, imágenes múltiples.
- Variantes en matriz: atributos (talla × color) generan SKUs automáticamente, cada uno con código de
  barras, precio y stock.
- Unidades de venta con factor de conversión (unidad, paca x12, caja x24): vender una caja descuenta 24.
- Precios: base, oferta con vigencia, listas de precios (público, mayorista, VIP), costo e IVA (0, 5, 19%).
- Importación/exportación Excel con validación y reporte de errores por fila.
- Biblioteca global por código de barras (datos públicos del producto, sin precios ni datos de tiendas).

4.3 Inventario
- Stock por variante y sede: físico (onHand), reservado y disponible = físico - reservado.
- Kardex inmutable: entrada por compra, venta, devolución, ajuste, traslado salida/entrada, merma.
- Entradas de mercancía por proveedor con costo; costo promedio ponderado y valoración.
- Traslados entre sedes (en tránsito / recibido). Conteos con diferencias y ajustes con aprobación.
- Stock mínimo, alertas y sugerencia de reposición por reglas (sin IA).
- Lotes y vencimientos opcionales por producto. Escaneo de códigos con la cámara.
- Regla crítica: nunca vender lo que no hay. Descuento con UPDATE condicional
  (WHERE on_hand - reserved >= :qty) dentro de una transacción; pedido + reserva + movimiento en la
  misma transacción; conciliación nocturna stock vs. suma del kardex.

4.4 Disponibilidad (motor de reglas)
- Estado del producto: activo, oculto, agotado, bajo pedido (con días de entrega), preventa.
- Por stock: 0 → agotado; <= umbral → "últimas unidades". Comportamiento si se agota: ocultar,
  mostrar agotado, o "avísame cuando llegue" (lista de espera).
- Por sede, por canal (catálogo público, B2B, bot), por franja horaria, por días de la semana.
- Por zona de entrega; fuera de cobertura solo "recoger en tienda".
- Comercio cerrado: permitir pedido programado o mostrar "cerrado".
- Asignación automática de la sede que atiende: la más cercana con stock y cobertura.
- Endpoint único "¿se puede vender X, aquí y ahora?" usado por catálogo, bot y preventa.

4.5 Pedidos
- Canales: catálogo, WhatsApp (bot o agente), preventa, mostrador.
- Estados: borrador → pendiente → confirmado → en preparación → listo/enviado → entregado
  (cancelado, devuelto). Historial de estados con usuario y hora.
- Reserva al crear (expira en N minutos configurables) → descuento al confirmar → liberación al vencer
  o cancelar → reingreso al devolver.
- Pagos: registro, comprobante (foto), saldo; confirmación manual o automática por pasarela.
- Entrega: domicilio (zona y costo) o recogida. Pedido programado. Repetir pedido (B2B).
- Recibo PDF. Notificaciones por WhatsApp según el canal conectado.

4.6 Clientes
- Ficha: nombre, celular, direcciones, barrio, lista de precios, cupo de crédito, días de visita,
  etiquetas, consentimientos (pedido y marketing por separado).
- Historial de compras, ticket promedio, última compra, conversaciones vinculadas.

4.7 Reportes
- Ventas por día, sede, canal, producto y vendedor; margen; top y sin movimiento; inventario
  valorizado; embudo del catálogo (visitas → carrito → pedido); resultados de campañas.
- Resúmenes diarios precalculados por un job nocturno. Exportación a Excel.

========================================================================
5. CATÁLOGO PÚBLICO — DISEÑO DE VANGUARDIA, PERSONALIZABLE POR NEGOCIO
========================================================================
Objetivo: que cada tienda se vea única y premium sin que el comercio sepa diseñar.
- Motor de temas por tokens (guardados como JSON validado con Zod):
  color primario y de acento (el sistema calcula variantes y garantiza contraste WCAG AA; si no
  cumple, ajusta automáticamente), fondo, modo claro/oscuro/automático, tipografía de una lista
  curada (Inter, Plus Jakarta Sans, Sora, DM Sans, Fraunces, Space Grotesk…), radio de bordes,
  densidad, estilo de tarjeta de producto (minimal, con sombra, borde, imagen completa).
- 4 plantillas de diseño: "Boutique" (moda, imágenes grandes, editorial), "Grid" (muchos productos),
  "Mayorista" (lista compacta con cantidades rápidas y unidades de venta) y "Menú" (restaurantes,
  por categorías con horario).
- Secciones reordenables por arrastrar: banner/hero (imagen o video corto), destacados, categorías,
  ofertas con cuenta regresiva, más vendidos, testimonios, información (horarios, zonas, pagos),
  preguntas frecuentes.
- Editor visual en el panel con vista previa en vivo (celular y escritorio) y "deshacer".
- Detalles de vanguardia: transiciones suaves (View Transitions API), skeletons, imágenes con
  blur-up, carrito tipo "drawer" flotante, búsqueda instantánea, filtros por chips, galería con gesto
  de deslizar, botón flotante de WhatsApp, microinteracciones al agregar al carrito.
- Rendimiento: SSR + caché por tienda, invalidación al cambiar productos o tema; meta < 1,5 s en 4G
  y Lighthouse >= 90 en móvil. SEO: metadatos, Open Graph para compartir en WhatsApp/Instagram,
  sitemap por tienda.
- Accesibilidad WCAG 2.1 AA.
- URL: vendeya.co/t/{slug} y subdominio {slug}.vendeya.co; dominio propio en Pro y Distribuidor
  (Caddy con TLS bajo demanda y verificación previa del dominio en la base de datos).
- Marca de agua "Hecho con VendeYa" en el plan Gratis.

Panel del comercio: misma calidad de diseño (estilo Linear/Stripe/Notion), mobile-first con
navegación inferior en celular y sidebar en escritorio, modo oscuro, Inter, toasts, estados vacíos
útiles, atajos de teclado y búsqueda global (Ctrl+K).

========================================================================
6. WHATSAPP — MODELO HÍBRIDO
========================================================================
Abstracción WhatsAppProviderPort con dos adaptadores, elegidos por comercio según su plan:
A) BAILEYS (conexión por QR, no oficial) — plan Emprendedor:
   - Sesión aislada en el contenedor wa-gateway, credenciales cifradas, reconexión automática,
     estado visible en el panel (conectado / QR / desconectado).
   - Anti-bloqueo obligatorio: cola serial por comercio, pausas con jitter y efecto "escribiendo",
     máximo 18 mensajes/min por comercio y 8/min por chat, agrupación de mensajes entrantes.
   - SOLO responde a quien escribe primero. Prohibido en código: campañas, envíos masivos y
     mensajes a contactos que no han escrito.
   - Aviso de riesgo que el comercio acepta al conectar (posible bloqueo del número por WhatsApp;
     se recomienda un número secundario). Se guarda la aceptación con fecha.
   - Botones y listas con respaldo automático en texto numerado.
B) CLOUD API oficial de Meta — planes Pro y Distribuidor:
   - Embedded Signup: el comercio conecta su propio número y su cuenta; Meta le factura directamente.
   - Webhook con verificación de token y firma; procesamiento idempotente en cola.
   - Ventana de 24 horas por conversación: el sistema sabe si está abierta; fuera de ella solo
     permite plantillas aprobadas.
   - Gestión de plantillas (crear, enviar a aprobación, estado) por categoría: utilidad, marketing.
   - Mensajes interactivos (botones, listas) y mensajes de producto del catálogo.
   - Medidor de consumo: mensajes de servicio del mes vs. 1.000 gratis por número, plantillas
     enviadas por categoría y costo estimado con la tarifa COP configurable en el panel de plataforma.
     Alerta al 80% del tope gratis.
   - Atribución de conversaciones que llegan desde anuncios "Clic a WhatsApp" (dato referral del webhook).
Plan Gratis: sin bot; solo botón wa.me con el pedido prellenado.

========================================================================
7. BOT DE VENTAS
========================================================================
El bot tiene DOS niveles. Ambos comparten las mismas herramientas de negocio (catálogo, disponibilidad,
carrito, envío, pedidos), siempre filtradas por merchantId en el backend.

7.1 ASISTENTE BÁSICO (planes Emprendedor y Pro) — SIN IA generativa, costo por mensaje = $0
Motor conversacional propio dentro del servicio (módulo assistant del API), sin llamadas a modelos externos:
- Máquina de estados: menú → categorías → productos (paginados con "Ver más") → variante → cantidad
  → carrito → entrega (zona o recoger) → pago → confirmación. Además: estado de mi pedido, repetir
  pedido, horarios y ubicación, medios de pago, hablar con un asesor.
- Botones y listas en cada paso para que el cliente toque en vez de escribir.
- Detección de intención por reglas: diccionario de palabras clave y frases en español colombiano
  ("quiero", "me regalas", "cuánto vale", "tienen", "a domicilio", "dónde quedan", "mi pedido"…),
  normalización (minúsculas, sin tildes, corrección de errores comunes, números en letras → dígitos).
- Búsqueda de productos en PostgreSQL: búsqueda de texto completo en español + similitud por
  trigramas (pg_trgm + unaccent) sobre nombre, marca, categoría, etiquetas y SINÓNIMOS que el
  comercio configura (ej. "gaseosa" = "refresco", "pola" = "cerveza"). Devuelve los 5 mejores
  resultados como lista seleccionable.
- Extracción de pedido por patrones: cantidad + producto + atributos de variante (talla, color,
  presentación) usando los valores reales de las variantes del comercio.
  Ej.: "quiero 2 camisetas negras talla M" → 2 × Camiseta / Negro / M. Si hay ambigüedad, pregunta
  con botones ("¿Cuál talla?" S · M · L). Si no entiende, ofrece buscar o elegir del menú.
- Preguntas frecuentes del comercio: pregunta + variantes + respuesta, emparejadas por similitud de
  texto (trigramas). Respuestas automáticas para horarios, zonas, costos de envío y medios de pago
  a partir de la configuración del comercio.
- Pago: muestra la llave Bre-B/Nequi; el cliente envía la foto del comprobante; queda adjunto al
  pedido y un agente lo confirma desde el Chat Center (sin lectura automática).
- Mensajes con plantillas de texto editables por el comercio (saludo, confirmaciones, fuera de
  horario), con variables ({nombre}, {total}, {pedido}).
- Opcional (si el VPS lo soporta): modelo local pequeño de embeddings multilingüe en CPU
  (ONNX/transformers.js) para mejorar el emparejamiento de preguntas frecuentes, sin costo por uso.

7.2 IA AVANZADA (solo plan Distribuidor) — Claude, con créditos
Se activa encima del asistente básico, solo cuando las reglas no entienden el mensaje:
- Comprensión de texto libre y audios ("mándame lo mismo de la semana pasada pero con 3 pacas de
  arroz") usando herramientas con mínimo privilegio: buscar_productos, ver_disponibilidad,
  cotizar_envio, agregar_al_carrito, ver_carrito, crear_pedido (requiere confirmación explícita del
  cliente), estado_pedido, pasar_a_humano.
- La IA nunca inventa precios ni stock: solo los lee de las herramientas.
- Lectura automática de comprobantes de pago (visión): extrae monto, fecha y referencia y concilia;
  si hay diferencia, va a revisión humana.
- Recomendaciones y venta cruzada a partir del historial del cliente.

Reglas comunes a ambos niveles:
- Primero reglas y caché; la IA avanzada solo entra cuando el asistente básico no resolvió.
- Crear pedido reserva stock con el motor de inventario y siempre pide confirmación del cliente.
- Optimizar mensajes: una respuesta completa en lugar de varias cortas; usar botones y listas.
- Paso a humano: por petición, por baja confianza, por reclamo o por palabras clave; el bot se pausa
  en esa conversación hasta que el agente la devuelva.
- Personalización por comercio: nombre del bot, tono (cercano / formal), saludo, horario de atención
  del bot, mensaje fuera de horario.
- El contenido del cliente es dato, nunca instrucción (protección contra inyección de prompts).
- Endpoint de simulación para probar el bot sin teléfono.
- Política de Meta: el bot es de ventas y atención del negocio, no un asistente de propósito general.

========================================================================
8. CHAT CENTER (bandeja unificada)
========================================================================
Un solo lugar donde el comercio ve TODAS sus comunicaciones:
- Canales en el MVP: WhatsApp (Baileys o Cloud, varios números/sedes), chat web del catálogo
  (widget) y notas internas. Diseñado para agregar Instagram DM y correo después (puerto ChannelPort).
- Diseño de 3 columnas (en celular, navegación por pantallas):
  1) Lista de conversaciones con filtros: canal, sede, estado (abierta, pendiente, resuelta),
     asignada a mí / sin asignar, bot activo / humano, etiquetas, no leídas; búsqueda.
  2) Conversación: burbujas por canal, adjuntos (imagen, audio, documento), indicador de ventana de
     24 h (Cloud) con tiempo restante, plantillas cuando la ventana está cerrada, respuestas rápidas
     (atajos "/"), notas internas resaltadas, quién respondió (bot o agente).
  3) Panel del cliente: datos, consentimientos, carrito actual del bot, pedidos recientes, botón
     "crear pedido desde el chat", etiquetas.
- Asignación manual o automática (round-robin por sede), transferir, tomar el control del bot y
  devolverlo, marcar resuelta, SLA (tiempo de primera respuesta) con indicador de color.
- Tiempo real con Socket.IO (salas por comercio y por agente), notificaciones del navegador y sonido.
- Métricas: conversaciones por canal, tiempo de respuesta, resueltas por bot vs. humano, ventas
  originadas en chat.
- Seguridad: permisos por sede y rol, auditoría de exportaciones, retención configurable.

========================================================================
9. CAMPAÑAS (solo Pro y Distribuidor, solo con Cloud API)
========================================================================
- Bloqueadas en el backend para Gratis, Emprendedor y cualquier comercio conectado por Baileys.
- Segmentos: etiquetas, última compra, productos comprados, sede, zona, lista de precios, días de
  visita (Distribuidor).
- Solo contactos con opt-in de marketing registrado. Palabra de baja ("SALIR") que actualiza el
  consentimiento automáticamente.
- Plantilla de marketing aprobada por Meta, con variables (nombre, producto, oferta) y botón al
  catálogo o al producto.
- Antes de enviar: número de destinatarios válidos, costo estimado (destinatarios × tarifa de
  marketing COP configurada), tope de presupuesto y confirmación del comercio.
- Programación, envío escalonado por cola con límite de velocidad, reintentos controlados.
- Límites por plan: Pro hasta 2.000 destinatarios/mes, Distribuidor hasta 10.000/mes.
- Resultados: entregados, leídos, respuestas, clics, bajas y pedidos atribuidos (ventana de 7 días).
- Recomendación en el panel: anuncios "Clic a WhatsApp" como alternativa (conversaciones gratis).

========================================================================
10. CAPA DE IA (SOLO PLAN DISTRIBUIDOR, controlada y de bajo costo)
========================================================================
- La IA generativa (llamadas a un modelo externo) existe SOLO en el plan Distribuidor. Los demás
  planes usan el asistente básico (sección 7.1), sin costo por uso. Un guard en el backend impide
  cualquier llamada al proveedor de IA desde un comercio que no sea Distribuidor.
- En planes sin IA, las funciones equivalentes son manuales: crear producto con formulario o desde
  la biblioteca global por código de barras, importar Excel (no PDF/foto), confirmar comprobantes a
  mano, escribir textos con plantillas.
- Módulo ai con AIProviderPort y adaptador para Anthropic. Modelo por defecto: claude-haiku-5-5
  (bot, extracción, visión de comprobantes y productos). claude-sonnet-5-5 solo para textos de
  marketing. Modelo configurable por función, no en el código.
- Pasarela de IA: verifica plan y créditos → biblioteca → caché exacta → caché por significado →
  modelo → valida salida con Zod → guarda → descuenta créditos solo si fue exitoso → registra tokens,
  costo, comercio y función.
- Salidas estructuradas con esquema. Prompt caching del contexto fijo (instrucciones + catálogo).
  Límite de tokens por función. Imágenes reducidas a 1024 px. Procesos no urgentes por lotes.
- Funciones: producto desde foto, importar lista de precios (PDF/foto) por lotes, pedido desde texto o
  audio, lectura de comprobantes, textos para redes y campañas, bot de ventas.
- La IA sugiere y el humano confirma (o el cliente confirma, en el bot). Si la IA falla, existe
  siempre un flujo manual.
- OWASP LLM: contenido del usuario delimitado como dato; herramientas con mínimo privilegio; nunca
  consultas libres a la base de datos; sin datos de otros comercios en el contexto; rate limit y cuota
  mensual por comercio; auditoría de cada llamada.

========================================================================
11. PLANES (aplicados con guards en el backend)
========================================================================
| Plan         | Precio/mes | Sedes | SKUs   | Usuarios | WhatsApp                 | Bot                          | Chat Center          | Campañas      | IA generativa      |
| Gratis       | $0         | 1     | 50     | 1        | Solo link wa.me          | No                           | Solo chat web        | No            | No                 |
| Emprendedor  | 39.900     | 1     | 500    | 2        | Baileys (QR)             | Asistente básico             | 1 número + chat web  | No            | No                 |
| Pro          | 89.900     | 3     | 3.000  | 5        | Cloud API oficial        | Asistente básico             | Multi-agente         | Hasta 2.000   | No                 |
| Distribuidor | 229.000    | 10    | Ilim.  | 15       | Cloud API (varios núm.)  | Básico + IA avanzada + B2B   | Multi-agente + SLA   | Hasta 10.000  | Sí, 1.000 créditos |
Además por plan: Gratis con marca de agua; traslados y conteos desde Pro; pagos en línea y dominio
propio desde Pro; preventa sin conexión, listas de precios ilimitadas y catálogo privado por cliente
en Distribuidor. Paquetes de créditos IA adicionales solo para Distribuidor. Pago anual con 2 meses
gratis. En los planes sin IA, el panel muestra las funciones de IA bloqueadas (con candado) y una
invitación a subir al plan Distribuidor.
Cobro de la suscripción: pasarela colombiana detrás de PaymentGatewayPort (simulada en el MVP).
Los mensajes de WhatsApp Cloud los paga el comercio directamente a Meta.
Toda la tabla de planes y límites vive en la base de datos (editable desde el panel de plataforma).

========================================================================
12. MODELO DE DATOS (PostgreSQL + Prisma, mínimo)
========================================================================
Merchant, Location, Schedule, DeliveryZone, User, Membership(role, locationIds), Invitation,
Category, Product, Variant, SaleUnit, PriceList, Price, StockLevel(onHand, reserved, minStock,
avgCost, version), InventoryMovement (solo inserción), Reservation(expiresAt), Transfer, StockCount,
Supplier, Customer, Consent, Order, OrderItem, OrderStatusHistory, Payment, StoreTheme(tokens JSON),
StorePage(secciones), GlobalProduct, Channel(tipo, proveedor, credenciales cifradas, estado),
Conversation(channelId, customerId, estado, asignado, botActivo, ventana24hHasta), Message(dirección,
tipo, contenido, estadoEntrega, metaMessageId), QuickReply, Tag, Template, Campaign, CampaignRecipient,
Plan, Subscription, CreditLedger, AiUsageLog, AiCache, WaUsageMonthly, AuditLog, DailyStats.
Todas las tablas de negocio con merchantId, índices compuestos (merchantId, …), soft delete donde
aplique y RLS activado.

========================================================================
13. DESPLIEGUE EN VPS (MVP)
========================================================================
- docker-compose.prod.yml: caddy, api, worker, wa-gateway, panel (estático), storefront (Nuxt),
  postgres, redis, minio, gotenberg.
- Caddy como proxy inverso: HTTPS automático, TLS bajo demanda para dominios propios (con endpoint
  "ask" que valida el dominio contra la base de datos), headers de seguridad, compresión.
- Cloudflare delante (DNS, CDN, WAF básico, Turnstile).
- Solo los puertos 80 y 443 expuestos; PostgreSQL, Redis y MinIO en red Docker interna sin puertos
  publicados. Contenedores sin root, sistema de archivos de solo lectura donde aplique, límites de
  CPU y memoria.
- Endurecimiento del VPS (script y guía): usuario no root, SSH solo con llave y puerto cambiado,
  ufw, fail2ban, actualizaciones automáticas de seguridad, zona horaria America/Bogota.
- Secretos en .env con permisos 600 (nunca en el repositorio), .env.example sin valores reales.
- Copias de seguridad: pg_dump diario cifrado (restic o age) a almacenamiento externo, retención
  7 diarias / 4 semanales / 6 mensuales, y prueba de restauración documentada. Respaldo de MinIO.
- Monitoreo: /health por servicio (terminus), Uptime Kuma, rotación de logs, alertas por correo o
  Telegram.
- Migraciones de Prisma automáticas y seguras al desplegar. Script deploy.sh con cero tiempo de caída
  razonable (build, migrate, restart por servicio).
- CI (GitHub Actions): lint, tests, build, pnpm audit, Trivy, despliegue por SSH a producción tras
  aprobación.

========================================================================
14. CALIDAD
========================================================================
- TypeScript strict, ESLint, Prettier. Conventional commits.
- Pruebas obligatorias:
  - Concurrencia de stock: 50 compras simultáneas de la última unidad → exactamente 1 éxito.
  - Aislamiento multi-tenant: un comercio no puede leer ni modificar datos de otro (e2e).
  - Guards de plan: campañas bloqueadas en Emprendedor y en Baileys.
  - Webhook de Meta con firma inválida → rechazado.
  - Bot: flujos completos con el simulador.
  - Asistente básico: set de al menos 100 mensajes reales en español colombiano (con errores de
    escritura y sin tildes) con la intención y el pedido esperados; meta >= 85% de aciertos.
  - Guard de IA: ningún comercio fuera de Distribuidor puede disparar una llamada al proveedor de IA.
  - Evals de IA con casos colombianos reales (pedidos en texto, comprobantes Nequi/Bancolombia).
- Seed con datos demo colombianos realistas: 3 comercios (moda, restaurante, distribuidor de
  abarrotes), productos con variantes, stock en 2 sedes, clientes, pedidos, conversaciones.

========================================================================
15. REGLAS GENERALES
========================================================================
- Todo en español de Colombia. Moneda COP con formato $1.234.567. Fechas DD/MM/AAAA. Zona horaria
  America/Bogota. Festivos de Colombia.
- Todo CRUD funciona de punta a punta (crear, ver, editar, eliminar lógico, buscar, filtrar, paginar).
- Integraciones externas (Meta, pasarelas, IA) detrás de puertos con implementación simulada para
  desarrollo y pruebas, y adaptador real para producción.

========================================================================
16. ORDEN DE CONSTRUCCIÓN (entregar por fases, cada una funcional y probada)
========================================================================
Fase 1 Base: monorepo, docker-compose, auth, multi-tenant + RLS, roles, comercios, sedes, horarios,
        zonas, auditoría, endurecimiento y despliegue al VPS desde el día 1.
Fase 2 Productos y precios: categorías, variantes, unidades, listas, imágenes, importación Excel.
Fase 3 Inventario: stock por sede, kardex, entradas, ajustes, traslados, conteos, alertas.
Fase 4 Disponibilidad + catálogo público con motor de temas, plantillas y editor visual.
Fase 5 Pedidos y clientes con reservas, pagos con comprobante y consentimientos.
Fase 6 Chat Center (chat web + notas) y WhatsApp híbrido (Baileys + Cloud API, Embedded Signup).
Fase 7 Bot de ventas: asistente básico (todos los planes con bot) y luego IA avanzada con pasarela
        de IA y créditos (solo Distribuidor).
Fase 8 Campañas (Cloud API, Pro/Distribuidor), planes y suscripciones, panel de plataforma,
        reportes, medidor de consumo de WhatsApp e IA.

========================================================================
17. ENTREGABLES
========================================================================
- Código completo y ejecutable con `docker compose up` (desarrollo) y docker-compose.prod.yml (VPS).
- README: arquitectura, cómo correrlo, usuarios demo, variables de entorno, despliegue paso a paso
  en un VPS Ubuntu 24.04, copias de seguridad y restauración.
- docs/security.md: modelo de amenazas, checklist OWASP aplicado por punto y pendientes para
  producción.
- docs/whatsapp.md: cómo conectar Baileys y Cloud API, requisitos de Meta (verificación de empresa,
  proveedor tecnológico, plantillas) y riesgos del modo QR.
```
