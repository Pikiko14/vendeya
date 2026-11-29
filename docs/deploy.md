# Despliegue de VendeYa: Railway o VPS

Un solo comando para ambos destinos:

```bash
bash infra/scripts/deploy-to.sh railway --setup     # Railway, primera vez (crea servicios, volúmenes, dominios)
bash infra/scripts/deploy-to.sh railway             # Railway, despliegues siguientes (o: … railway api web)
VPS_HOST=1.2.3.4 bash infra/scripts/deploy-to.sh vps main   # VPS por SSH (o en el propio VPS sin VPS_HOST)
```

| | Railway | VPS (Ubuntu 24.04 + Docker) |
|---|---|---|
| Mantenimiento del servidor | Ninguno (PaaS) | Tú (parches, firewall, backups) — scripts incluidos |
| TLS | Railway (automático por dominio) | Caddy + Let's Encrypt (comodín vía Cloudflare) |
| Dominios propios de comercios | Se agregan uno a uno en Railway (límite por servicio) | Automático (TLS bajo demanda verificado por el API) |
| PostgreSQL / Redis | Administrados por Railway | Contenedores con volúmenes y restic |
| Archivos | Cloudflare R2 (recomendado) o MinIO con volumen | MinIO con volumen |
| Costo | Por uso (CPU/RAM/egreso) | Fijo (tamaño del VPS) |

---

## A. Railway

### Qué necesitas antes de empezar
1. **Cuenta de Railway** con plan de pago (Hobby o Pro): son 5–7 servicios más Postgres y Redis; el plan de prueba no alcanza.
2. **CLI**: `npm i -g @railway/cli` → `railway login` → `railway init -n vendeya` (o `railway link` si ya creaste el proyecto).
3. **Dominio** con DNS editable (Cloudflare recomendado). Usarás `app.TU_DOMINIO` (panel), `TU_DOMINIO` y `*.TU_DOMINIO` (catálogo).
4. **Almacenamiento S3**: un bucket privado en **Cloudflare R2** (sin costo de egreso) con un token de API (Access Key + Secret) de lectura/escritura sobre ese bucket. Alternativa: `STORAGE=minio` y el script levanta MinIO con volumen.
5. **Correo SMTP** (Resend, Amazon SES, Brevo, Mailgun…) para verificación de cuentas y recuperación de contraseña.
6. Opcional según el plan comercial: llaves reales de Meta (WhatsApp Cloud API), Anthropic (IA), Wompi (pagos) y Cloudflare Turnstile. Mientras tanto quedan en modo `simulated`.

### Empezar sin dominio propio (dominio gratuito de Railway)
Con `DOMAIN=railway` en `.env.railway` todo queda en un solo host `https://<algo>.up.railway.app`:
panel en `/`, app operativa en `/ops/`, tiendas en `/t/{slug}` y API en `/api`. No necesitas DNS.
Después del primer despliegue, mira el dominio con `railway domain --service web` y agrégalo a los
*Hostnames* de tu widget de Turnstile. Limitaciones: sin subdominios por tienda ni dominios propios
de comercios, y el correo debe salir de un remitente verificado en tu proveedor SMTP.
Para pasar a tu dominio después: pon `DOMAIN=tudominio.com` y ejecuta de nuevo con `--setup`.

Antes de desplegar puedes simular todo con `bash infra/scripts/deploy-to.sh railway --setup --dry-run`
(muestra servicios, variables —secretos ocultos— y dominios sin tocar Railway).

### Pasos
1. En la raíz del repo: `cp infra/railway/env.railway.example .env.railway && chmod 600 .env.railway` y complétalo.
   Contraseñas de BD: `openssl rand -hex 32`. Llaves base64: `openssl rand -base64 32`.
   Define `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` solo para el primer despliegue.
2. `bash infra/scripts/deploy-to.sh railway --setup`. El script:
   - agrega **Postgres** y **Redis** (deja sus nombres por defecto: `Postgres` y `Redis`, el script los referencia así);
   - crea los servicios `api`, `worker`, `wa-gateway`, `storefront`, `web` (+ `gotenberg`, `minio` si aplica), cada uno con su Dockerfile (`RAILWAY_DOCKERFILE_PATH`);
   - crea los volúmenes (`wa-gateway:/data/sessions`, `minio:/data`);
   - carga las variables (usa referencias `${{Postgres.…}}`, `${{Redis.REDIS_URL}}` y la red privada `*.railway.internal`);
   - pide a Railway los dominios `app.DOMINIO`, `DOMINIO`, `*.DOMINIO` en el servicio `web`;
   - sube el código y despliega (`railway up`).
3. **DNS**: crea los registros CNAME que Railway muestra para cada dominio (en Cloudflare, en modo "solo DNS" hasta que Railway emita el certificado; luego puedes activar el proxy).
4. El servicio `api` arranca con `RUN_MIGRATIONS=true`: crea/actualiza los roles `vendeya_app` (sin BYPASSRLS) y `vendeya_system`, aplica `prisma migrate deploy` y siembra los planes (y el superadmin si lo definiste). Revisa `railway logs --service api`.
5. Verifica `https://app.DOMINIO/api/health` → `{"status":"ok"}`, inicia sesión como superadmin, **activa MFA** y luego **vacía** `SEED_ADMIN_*` en `.env.railway` y despliega `api` de nuevo.
6. WhatsApp Cloud API: webhook `https://app.DOMINIO/api/webhooks/meta` (ver `docs/whatsapp.md`).

### Despliegues siguientes
`bash infra/scripts/deploy-to.sh railway` (todos) o `… railway api storefront web` (algunos). También puedes conectar el repositorio de GitHub a cada servicio en Railway para desplegar al hacer push (cada servicio ya tiene su `RAILWAY_DOCKERFILE_PATH`).

### Particularidades de Railway (tenlas en cuenta)
- **Dominios propios de comercios** (`tienda.com`): Railway no permite TLS bajo demanda; agrégalos al servicio `web` (`railway domain tienda.com --service web`) cuando el comercio lo verifique en el panel. Hay un límite de dominios por servicio según el plan.
- **wa-gateway (Baileys)** debe tener **una sola réplica** y su volumen; si se reinicia, las sesiones cifradas se recuperan del volumen.
- **Copias de seguridad**: activa los backups de Postgres de Railway (plan Pro) o programa `pg_dump` hacia R2 con restic (ver `infra/scripts/backup.sh`).
- **Rate limit**: Caddy limita por IP real (`X-Real-IP` del borde de Railway). Si pones Cloudflare con proxy delante, agrega reglas de WAF y Bot Fight Mode.
- **Red privada**: los servicios escuchan en `::` (`HOST=::`), necesario para `*.railway.internal`.
- El primer despliegue tarda (se construyen 5 imágenes). Si un servicio no encuentra a otro, espera a que el destino quede "Active" y redepliega el que falló.

---

## B. VPS propio
Sigue la sección "Despliegue en un VPS Ubuntu 24.04" del [README](../README.md): `harden-vps.sh` (una vez), `.env` con permisos 600 y luego
`bash infra/scripts/deploy-to.sh vps main` (por SSH con `VPS_HOST`, `VPS_USER`, `VPS_PORT`, `VPS_DIR`) o `bash infra/scripts/deploy.sh main` estando en el servidor.
