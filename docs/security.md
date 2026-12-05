# VendeYa — Seguridad

La seguridad es la prioridad número uno. Este documento resume el modelo de amenazas, cómo se aplica
cada punto de OWASP (Top 10 2021, API Security Top 10, ASVS nivel 2 y Top 10 para LLM) y qué falta
antes de operar con clientes reales.

## 1. Arquitectura de confianza

```
Internet ─▶ Cloudflare (WAF/CDN/DDoS) ─▶ Caddy (TLS, rate limit, CSP) ─▶ api / storefront
                                                             │
                     red "internal" (sin salida a internet): postgres · redis · minio · gotenberg
                                                             │
           red "egress" (salida restringida): api · worker (Meta, Anthropic, Turnstile, pasarela)
                                              wa-gateway (WhatsApp Web; SIN acceso a la base de datos)
```

* Solo Caddy publica puertos (80/443). PostgreSQL, Redis y MinIO no tienen puertos publicados.
* Contenedores sin root, `no-new-privileges`, `cap_drop: ALL`, sistema de archivos de solo lectura y límites de CPU/memoria.
* wa-gateway no conoce credenciales de la base de datos: habla con el API por colas de Redis con mensajes firmados (HMAC-SHA256 + marca de tiempo, ventana de 10 min). Sus credenciales de sesión de Baileys se guardan cifradas (AES-256-GCM, `WA_SESSION_KEY`).

## 2. Modelo de amenazas por módulo (resumen)

| Módulo | Amenaza principal | Controles |
|---|---|---|
| Auth | Fuerza bruta, robo de sesión, reutilización de refresh | argon2id, bloqueo progresivo, rate limit (Caddy + throttler Redis), MFA TOTP con anti-reutilización, JWT 15 min en memoria, refresh rotativo httpOnly/Secure/SameSite=Strict con detección de reutilización (revoca la sesión completa; ventana de gracia de 30 s solo si el token sucesor nunca se usó, para la carrera de recargar la página con un refresh en vuelo), CSRF (cabecera propia + Origin) |
| Multi-tenant | Fuga de datos entre comercios (IDOR) | merchantId SIEMPRE del token; extensión de Prisma que inyecta/sobrescribe merchantId; RLS de PostgreSQL forzado (`app.merchant_id` por transacción) con rol `vendeya_app` sin BYPASSRLS; el hash de contraseña no es legible por el rol de aplicación (permisos por columna) |
| Roles y sedes | Escalamiento horizontal/vertical | Guard global deny-by-default; RBAC (owner, admin, vendedor, bodeguero, agente, solo lectura); filtro por sedes asignadas en inventario, pedidos y Chat Center; solo el propietario asigna owner/admin |
| Planes | Uso de funciones no pagadas | `@RequireFeature` + verificación en servicios (campañas, Cloud API, IA, traslados…) y límites numéricos (sedes, SKUs, usuarios, números, destinatarios) |
| Inventario | Sobreventa / manipulación | UPDATE condicional `onHand - reserved >= qty` en transacción + CHECK constraints; kardex inmutable (trigger); ajustes grandes con aprobación y alerta; conciliación nocturna |
| Catálogo público | Scraping de costos/stock, abuso | Solo datos públicos (sin costos ni stock exacto); caché por tienda; rate limit; tokens de diseño validados con Zod (sin CSS/JS arbitrario) |
| Pedidos públicos | Bots, manipulación de precios, duplicados | Turnstile, Idempotency-Key, rate limit por IP y por celular, máximo de pendientes por celular, precios/totales recalculados en backend, `forbidNonWhitelisted` |
| Archivos | Malware, EXIF/GPS, decompression bombs | Tipo por magic bytes, tamaño máximo, re-codificación con sharp (sin metadatos), `limitInputPixels`, nombres aleatorios, bucket privado, URL firmada (5 min para comprobantes/adjuntos) |
| WhatsApp | Webhooks falsos, bloqueo del número | Firma X-Hub-Signature-256 (tiempo constante), idempotencia por id de evento, verificación de token; Baileys solo responde a quien escribe primero (barrera doble: API y gateway), anti-bloqueo |
| IA | Inyección de prompts, costo, fuga | Solo Distribuidor (guard HTTP + pasarela), contenido del cliente delimitado como dato, herramientas de mínimo privilegio (sin SQL libre), crear pedido exige confirmación, validación Zod de la salida, créditos/cuotas/rate limit, auditoría de cada llamada |
| Panel de plataforma | Abuso de superadmin | Rutas `@PlatformAdmin`, uso explícito del cliente de sistema, auditoría de cada acción |

## 3. Checklist OWASP aplicado

**A01 Control de acceso** — Guard global (todo autenticado salvo `@Public`), RBAC, permisos por sede, multi-tenant con extensión de Prisma + RLS (probado en `test/phase1-auth-tenancy.e2e.ts`: un comercio no lee ni modifica datos de otro, y RLS bloquea aunque se omita el filtro en código), guards de plan en backend.

**A02 Criptografía** — argon2id (19 MiB, t=2) con rehash; AES-256-GCM con identificador de llave (`v1:<kid>:…`) para tokens de Meta, llaves de pasarela, llaves propias de Claude de cada comercio (`MerchantAiSettings.anthropicKeyEnc`, nunca se devuelven al panel: solo `sk-ant-…XXXX`), credenciales de Baileys y documentos de identidad; exportaciones con celulares enmascarados por defecto; HTTPS/HSTS en Caddy; cookies Secure.

**A03 Inyección** — Solo Prisma y `$queryRaw` con plantilla etiquetada (parametrizada). No existe `$queryRawUnsafe` con datos de usuario (solo en la limpieza de la base de pruebas). `ValidationPipe` con `whitelist`, `forbidNonWhitelisted` y `transform`; DTOs de entrada; selects explícitos de salida. El panel y el catálogo no usan `v-html` con contenido del usuario. Exportaciones Excel neutralizan fórmulas.

**A04 Diseño seguro** — Límites de negocio en `packages/shared/src/schemas.ts` (ítems, cantidades, montos, tamaño de archivos, destinatarios de campaña); este modelo de amenazas.

**A05 Configuración** — helmet con CSP `default-src 'none'` en el API; CSP estricta en panel (Caddy) y catálogo (nonces por petición con nuxt-security); CORS con lista blanca; Swagger deshabilitado en producción o con autenticación básica obligatoria; sin cuentas por defecto (superadmin solo si se definen `SEED_ADMIN_*`); errores genéricos sin stack traces (`AllExceptionsFilter`); la configuración se valida al arrancar y rechaza secretos de desarrollo en producción.

**A06 Componentes** — Lockfile congelado, `pnpm audit` y Trivy en CI, Renovate, imágenes base slim y fijadas.

**A07 Autenticación** — Ver tabla. Recuperación con token de un solo uso (30 min, hash SHA-256 en BD) y respuesta idéntica exista o no la cuenta; verificación de correo obligatoria para acciones sensibles (WhatsApp, campañas, invitaciones); MFA TOTP y `MFA_ENFORCED=true` en producción; revocación de sesiones al cambiar/restablecer contraseña o al retirar a un miembro.

**A08 Integridad** — Firmas de webhooks de Meta, pasarelas y suscripciones; idempotencia en webhooks (`WebhookEvent` único), pagos (`gatewayRef` único) y pedidos (`Idempotency-Key`).

**A09 Registro y monitoreo** — pino con correlation ID (`x-request-id`), sin cuerpos, cabeceras de autorización ni contenido de mensajes; auditoría inmutable (trigger que impide UPDATE/DELETE) de inventario, precios, roles, exportaciones, campañas, WhatsApp e IA con quién/qué/cuándo/IP/antes/después; alertas (`SecurityAlert` + Telegram) por fallos de login, reutilización de refresh, picos de pedidos públicos, ajustes de stock grandes, descuadres de kardex y 80 % del cupo gratis de WhatsApp.

**A10 SSRF** — `safeFetch` con lista blanca (graph.facebook.com, api.anthropic.com, Turnstile, Wompi/ePayco, Telegram, Gotenberg interno), HTTPS obligatorio, sin redirecciones; nunca se hace fetch de URLs enviadas por usuarios (el dominio propio se verifica solo por DNS TXT). La red `internal` no tiene salida.

**DoS / abuso** — Cloudflare delante; Caddy con rate limit por IP real (general, auth y pedidos públicos), límites de cuerpo y timeouts; throttler con Redis por endpoint; paginación obligatoria con tope de 100; límites de tamaño en JSON (512 KB) y archivos; `headersTimeout`/`requestTimeout` contra slowloris; `statement_timeout` e `idle_in_transaction_session_timeout` en PostgreSQL; Redis con `maxmemory`.

**OWASP LLM** — LLM01 inyección: contenido en `<mensaje_cliente>`/`<documento>`, reglas en el sistema, herramientas acotadas; LLM02 salida insegura: validación Zod y nunca ejecución; LLM06 información sensible: solo datos del comercio, sin otros clientes; LLM08 agencia excesiva: `crear_pedido` solo prepara el resumen; LLM10 consumo: créditos, cuota, rate limit, límite de tokens y caché.

**Ley 1581 de 2012** — Consentimiento de datos y opt-in de marketing separados (fecha, origen, texto, IP; tabla de solo inserción); palabra de baja SALIR; exportar y anonimizar desde el panel; retención configurable de conversaciones (job nocturno); la política informa la transferencia internacional (Meta/WhatsApp y proveedor de IA); minimización de datos.

## 4. Rotación de la llave maestra (APP_ENCRYPTION_KEY)

1. Generar una nueva llave (`openssl rand -base64 32`).
2. Mover la actual a `APP_ENCRYPTION_KEY_PREVIOUS` y poner la nueva en `APP_ENCRYPTION_KEY`; desplegar. El servicio descifra con ambas (cada valor guarda el id de su llave) y cifra con la nueva.
3. Re-cifrar: reguardar credenciales de WhatsApp/pasarela desde el panel (o ejecutar un script que recorra `Channel.credentialsEnc`, `Merchant.paymentGatewayEnc`, `MerchantAiSettings.anthropicKeyEnc`, `Customer.documentEnc`, `User.mfaSecretEnc` usando `CryptoService.needsRotation`).
4. Quitar `APP_ENCRYPTION_KEY_PREVIOUS` y desplegar.

## 5. Pendientes antes de producción

* Pruebas de penetración externas y revisión de dependencias críticas (Baileys es no oficial).
* Revisión legal de la política de tratamiento de datos y términos; registro de la base de datos ante la SIC si aplica.
* Activar Turnstile, Wompi y Meta en modo real con sus llaves; verificación de empresa en Meta.
* Script de re-cifrado automatizado para la rotación de llaves (hoy manual, punto 4.3).
* Monitoreo externo (Uptime Kuma) y envío de logs a un sistema central con retención.
* WAF administrado y reglas de Cloudflare (bloqueo por país/bots) ajustadas al tráfico real.
* Escáner antivirus (ClamAV) para PDFs subidos (las imágenes ya se re-codifican).
* Dependencias con avisos abiertos (pnpm audit, 28/11/2026): `deepmerge-ts` (solo lo usa la CLI de Prisma durante el build/migraciones, no en tiempo de ejecución) y `zod` 3 (el parche existe solo en zod 4; mitigado con cuerpo máximo de 512 KB y `.max()` en todos los arreglos validados). Migrar a zod 4 y Prisma 7 cuando sea viable.
* Pruebas de carga para validar p95 < 200 ms en el VPS objetivo (localmente las lecturas típicas responden en ~10–20 ms).
