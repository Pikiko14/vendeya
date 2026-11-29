# VendeYa

Plataforma SaaS multi-tenant de gestión comercial y venta por WhatsApp para comercios colombianos
(tiendas, restaurantes, emprendedores y distribuidores): productos con variantes, inventario multisede
con kardex, disponibilidad, catálogo público personalizable, pedidos, Chat Center unificado, bot de
ventas, campañas y planes Gratis / Emprendedor / Pro / Distribuidor.

La especificación completa está en [`PROMPT-VENDEYA.md`](PROMPT-VENDEYA.md). Seguridad:
[`docs/security.md`](docs/security.md). WhatsApp: [`docs/whatsapp.md`](docs/whatsapp.md).

## Arquitectura

```
apps/api         NestJS 11 + Prisma 6 + PostgreSQL 16 (REST + Socket.IO)
apps/worker      NestJS standalone: colas BullMQ (wa-gateway, webhooks de Meta, campañas, IA) y cron
apps/wa-gateway  NestJS standalone: sesiones Baileys aisladas (sin acceso a la BD), cola firmada
apps/panel       Vue 3 + Vite + Pinia + Router + Tailwind (panel del comercio y de plataforma)
apps/storefront  Nuxt 3 SSR (catálogo público /t/{slug}, subdominios y dominios propios)
apps/ops         Vue 3 PWA offline (vendedor en ruta y bodeguero; IndexedDB + cola de sincronización)
packages/shared  tipos, esquemas Zod, constantes, formatos COP/fechas, festivos de Colombia, UI de WhatsApp
infra/           Caddy (TLS, rate limit, CSP), roles de PostgreSQL, scripts de VPS, backups
```

Servicios: PostgreSQL (RLS multi-tenant), Redis (colas, rate limit, caché, sesiones del bot), MinIO
(imágenes privadas con URL firmada), Gotenberg (PDF), Caddy. Integraciones externas detrás de puertos
con adaptador simulado y real: Meta Cloud API, Turnstile, pasarela de pagos (Wompi) y Anthropic (Claude).

Decisiones clave:
* **Multi-tenant doble barrera**: extensión de Prisma que inyecta `merchantId` del token + Row Level Security de PostgreSQL con el rol `vendeya_app` (sin BYPASSRLS). Procesos de sistema usan el rol `vendeya_system` de forma explícita.
* **Nunca vender lo que no hay**: UPDATE condicional en transacción + CHECK constraints + kardex inmutable.
* **60 plantillas de tienda** (`packages/shared/src/templates.ts`) en 17 rubros: cada una es solo datos (tokens + secciones con variante y fondo), validados con Zod. El comercio elige una en *Tienda → Diseño*, conserva si quiere sus colores y contenido, y luego personaliza colores, logo, tipografías, cabecera, botones y secciones (15 tipos con varias variantes cada uno). Las tiendas nuevas arrancan con la plantilla de su tipo de negocio.
* **IA generativa solo en Distribuidor**; Emprendedor y Pro usan el asistente básico por reglas (costo $0).

## Correr en local

Requisitos: Docker Desktop, Node 22+ y corepack (`corepack enable`).

### Todo con Docker
```bash
docker compose up --build
```
* Panel del comercio: http://localhost:8088
* App operativa: http://localhost:8088/ops/
* Catálogo: http://localhost:8088/t/moda-andina · /t/sabor-paisa · /t/el-surtidor
* API y Swagger: http://localhost:8088/api/docs · Correos (Mailpit): http://localhost:8025

El servicio `migrate` aplica las migraciones y siembra los datos demo antes de iniciar el API.

### Desarrollo con recarga
```bash
corepack pnpm@9.15.9 install
docker compose up -d postgres redis minio gotenberg mailpit
cp apps/api/.env.example apps/api/.env      # ajustar si hace falta (usar 127.0.0.1, no localhost)
corepack pnpm@9.15.9 --filter @vendeya/shared build
cd apps/api && npx prisma migrate deploy && npx nest build && SEED_DEMO=true node dist/prisma/seed.js && node dist/src/main.js
corepack pnpm@9.15.9 --filter @vendeya/panel dev        # http://localhost:5173
corepack pnpm@9.15.9 --filter @vendeya/storefront dev   # http://localhost:3001/t/moda-andina
corepack pnpm@9.15.9 --filter @vendeya/ops dev          # http://localhost:5174/ops/
```

### Pruebas
```bash
cd apps/api && npx jest            # e2e contra PostgreSQL/Redis reales (base vendeya_test)
corepack pnpm@9.15.9 -r test       # shared, gateway, panel, storefront, ops
```
Pruebas obligatorias (sección 14) en `apps/api/test/`: concurrencia de stock (50 compras simultáneas →
1 éxito, por motor y por endpoint público), aislamiento multi-tenant y RLS, guards de plan (campañas
en Emprendedor y Baileys), firma de webhook de Meta, flujos del bot con el simulador, set de 111
mensajes del asistente básico (≥ 85 %), guard de IA. Los evals de IA con el modelo real están en
`test/ai-evals/` y requieren `AI_MODE=live` y `ANTHROPIC_API_KEY`.

## Usuarios demo (solo desarrollo; contraseña `VendeYa-Demo-2026`)

| Usuario | Rol | Comercio (plan) |
|---|---|---|
| admin@vendeya.demo | Superadmin de plataforma | — |
| moda@vendeya.demo | Propietaria | Moda Andina (Pro, Cloud API simulada) |
| vendedor.moda@vendeya.demo / chat.moda@vendeya.demo | Vendedor / Agente de chat | Moda Andina |
| restaurante@vendeya.demo | Propietario | Sabor Paisa (Emprendedor, Baileys) |
| cocina@vendeya.demo | Bodeguero | Sabor Paisa |
| distribuidor@vendeya.demo | Propietario | Distribuidora El Surtidor (Distribuidor, IA, 1.000 créditos) |
| admin.surtidor@vendeya.demo · vendedor.ruta@vendeya.demo · bodega@vendeya.demo · agente@vendeya.demo | Admin / Vendedor / Bodeguero / Agente | El Surtidor |

Los datos demo solo se crean con `SEED_DEMO=true` y nunca en producción.

## Variables de entorno
Ver [`.env.example`](.env.example) (producción) y `apps/api/.env.example` (desarrollo). El API valida
la configuración al arrancar y se niega a iniciar en producción con secretos de desarrollo.

## Despliegue (Railway o VPS)

`bash infra/scripts/deploy-to.sh railway [--setup]` o `bash infra/scripts/deploy-to.sh vps [ref]`.
Guía completa, requisitos y diferencias entre ambos destinos: [`docs/deploy.md`](docs/deploy.md).

## Despliegue en un VPS Ubuntu 24.04 (paso a paso)

1. **DNS en Cloudflare**: registros `A` para `vendeya.co`, `*.vendeya.co`, `app.vendeya.co` y `files.vendeya.co` apuntando al VPS (proxy naranja activado). Crear un token de API con permiso `Zone:DNS:Edit` (certificado comodín). Activar "Always Use HTTPS", WAF administrado y Bot Fight Mode.
2. **Endurecer el VPS** (como root, una vez):
   ```bash
   curl -fsSLO https://raw.githubusercontent.com/<org>/vendeya/main/infra/scripts/harden-vps.sh
   SSH_PORT=2222 DEPLOY_USER=vendeya PUBKEY="ssh-ed25519 AAAA..." bash harden-vps.sh
   ```
   Crea un usuario no root con llave SSH, cambia el puerto SSH, desactiva contraseñas y root, configura ufw (solo SSH/80/443), fail2ban, actualizaciones automáticas, zona horaria America/Bogota e instala Docker.
3. **Código y secretos** (como `vendeya`):
   ```bash
   sudo mkdir -p /opt/vendeya && sudo chown vendeya: /opt/vendeya
   git clone https://github.com/<org>/vendeya.git /opt/vendeya && cd /opt/vendeya
   cp .env.example .env && chmod 600 .env && nano .env   # generar con: openssl rand -base64 32
   ```
   Definir `SEED_ADMIN_EMAIL/PASSWORD` solo para el primer despliegue (luego borrarlos).
4. **Primer despliegue**:
   ```bash
   bash infra/scripts/deploy.sh main
   ```
   Construye las imágenes, hace backup, levanta PostgreSQL/Redis/MinIO/Gotenberg, ejecuta `prisma migrate deploy` + planes, y reinicia servicio por servicio esperando el healthcheck.
5. **Verificar**: `https://app.vendeya.co/api/health` → `{"status":"ok"}`; iniciar sesión como superadmin y activar MFA.
6. **Meta / WhatsApp**: configurar la app y el webhook según [`docs/whatsapp.md`](docs/whatsapp.md).
7. **Copias de seguridad**: definir `RESTIC_*` en `.env` y programar
   `30 3 * * * cd /opt/vendeya && bash infra/scripts/backup.sh >> /var/log/vendeya-backup.log 2>&1`
   (pg_dump + MinIO + sesiones, cifrado por restic, retención 7 diarias / 4 semanales / 6 mensuales).
8. **Monitoreo**: Uptime Kuma (u otro) sobre `/api/health` y el catálogo; alertas por Telegram con `ALERT_TELEGRAM_*`. Los logs rotan (json-file 20 MB × 5).
9. **CI/CD**: `.github/workflows/ci.yml` corre lint, tests, build, `pnpm audit` y Trivy; el despliegue por SSH requiere aprobación en el entorno `production` de GitHub.

### Prueba de restauración (mensual, en un servidor de pruebas)
```bash
bash infra/scripts/restore.sh latest --minio
curl -fsS https://app.<dominio-de-pruebas>/api/health
```
Verificar inicio de sesión, un pedido reciente, imágenes del catálogo y `GET /api/inventory/reconcile` vacío.

### Actualizaciones
`bash infra/scripts/deploy.sh <tag|rama>` (o desde GitHub Actions). Las migraciones deben ser aditivas
(agregar columnas/tablas) para no romper la versión anterior mientras se reinicia.

## Licencia
Propietario — todos los derechos reservados.
