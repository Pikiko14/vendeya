# VendeYa — guía para Claude

SaaS colombiano de gestión comercial y venta por WhatsApp para comercios pequeños y distribuidores:
catálogo público, pedidos, inventario multisede, POS sin conexión, Chat Center + bot de WhatsApp,
facturación electrónica DIAN, contabilidad (PUC, NIIF Pymes), compras y gastos, e impuestos.
Producción: `https://vendeloya.tech` (catálogo y página promocional) y `https://app.vendeloya.tech` (panel).

Antes de implementar algo nuevo, usa la skill **vendeya-nueva-funcionalidad**. Para subir a producción,
**vendeya-desplegar**. Agentes disponibles en `.claude/agents/`.

## Reglas que no se negocian
1. **Amigable para un tendero.** Español de Colombia, lenguaje sencillo, término técnico solo como apoyo
   (en contabilidad e impuestos existe el "modo contador" con nombres técnicos y códigos PUC). Asistentes
   guiados, valores por defecto listos, todo automático por defecto, ayudas "?" con ejemplos en pesos,
   errores humanos y accionables, móvil primero. Verifica cada flujo como lo usaría alguien sin
   conocimientos técnicos ni contables (skill **vendeya-verificar-como-tendero**).
2. **Seguridad primero (OWASP).** Multi-tenant estricto con RLS, `merchantId` siempre del token, DTOs de
   entrada y salida explícitos, validación con class-validator/Zod, sin `$queryRawUnsafe` con datos del
   usuario, sin `v-html` sin sanitizar, archivos por el pipeline seguro (magic bytes + sharp), secretos
   cifrados (AES-256-GCM), webhooks con firma, idempotencia en dinero y documentos DIAN, auditoría de
   acciones sensibles. Detalle: `docs/security.md`.
3. **Nada de datos personales ni secretos en el repo.** El `.env` de producción vive solo en el VPS
   (permisos 600). Datos de contacto, llaves y certificados van por variables de entorno.
4. **Migraciones solo aditivas.** Nunca borrar ni renombrar columnas o tablas con datos; si una restricción
   o índice se reemplaza, se crea el nuevo antes y se documenta (skill **vendeya-migracion-segura**).
5. **Dinero en enteros (pesos COP)**, sin flotantes. Valores tributarios (UVT, tarifas, topes, calendario)
   parametrizables por año, validados con fuente oficial y documentados en `docs/impuestos.md`.
6. **Contabilidad inmutable.** Un comprobante contabilizado no se edita: se reversa. Toda contabilización
   automática es idempotente por documento de origen (skill **vendeya-contabilizacion**).
7. **Integraciones externas detrás de puertos** (Meta, pasarelas, IA, DIAN/proveedor tecnológico) con un
   adaptador simulado funcional y uno real. Modo por variable (`*_MODE=simulated|live`).

## Stack y estructura
Monorepo pnpm (`pnpm@9.15.9`, Node ≥ 22):
| Carpeta | Qué es |
|---|---|
| `apps/api` | NestJS + Prisma + PostgreSQL. Un módulo por dominio (`src/<dominio>/`). Registro en `src/feature-modules.ts` |
| `apps/worker` | Proceso de colas (BullMQ) y cron; usa el build del API (`src/worker.main.ts`) |
| `apps/wa-gateway` | Sesiones de WhatsApp por QR (Baileys), aislado, sin acceso a la base; habla con el API por cola firmada |
| `apps/panel` | Panel del comercio: Vue 3 + Vite + Pinia + Tailwind. Un módulo por carpeta en `src/modules/<dominio>/` (`routes.ts`, `api.ts`, `pages/`, `*.test.ts`) |
| `apps/ops` | PWA sin conexión para vendedor, bodeguero y POS (IndexedDB + cola de sincronización) |
| `apps/storefront` | Catálogo público y página promocional: Nuxt 3 SSR |
| `packages/shared` | Tipos, esquemas Zod, constantes (`PLAN_FEATURES`), cálculos compartidos (impuestos, contabilidad, POS, temas) |
| `infra/` | Caddy (dev, prod, vps), scripts de despliegue, endurecimiento, backups, firewall geográfico |
| `docs/` | security, deploy, whatsapp, facturacion, contabilidad, pos, impuestos |

## Convenciones del backend
- `prisma.db` aplica el tenant actual (RLS); `prisma.system` salta RLS y solo se usa en procesos de
  plataforma, webhooks o jobs que luego entran con `runAsMerchant(merchantId, ...)`.
- Modelo nuevo con `merchantId`: agrégalo a `apps/api/src/tenant-models.json` y crea en su migración
  `ENABLE` + `FORCE ROW LEVEL SECURITY` y la política `tenant_isolation` con `current_merchant()`.
- Funciones por plan: agrega la clave a `PLAN_FEATURES` (shared), protege con guard/`RequireFeature` en el
  backend y candado en el panel. **En producción los planes existentes no se actualizan solos**: el
  superadmin debe marcar la función en Plataforma → Planes (avísalo al usuario).
- Eventos: `EventBus.on` = efectos de negocio solo en el proceso que emite; `EventBus.onRealtime` = difusión
  a Socket.IO entre procesos por Redis. No mezcles.
- Evita N+1 hacia el API desde los clientes (Caddy limita 1200 peticiones/min por IP): crea endpoints masivos.
- Datos fiscales: una sola fuente en `src/fiscal` (negocio y cada sede). Ningún módulo pide de nuevo NIT,
  régimen, municipio, CIIU, ICA o INC: los lee de ahí.
- Nuevos orígenes externos (imágenes, scripts, iframes) requieren ajustar la CSP en
  `infra/caddy/security-headers.caddy` y `apps/storefront/server/plugins/csp-runtime.ts`.

## Comandos
```bash
pnpm install
docker compose up -d --build          # todo en local: http://localhost:8088 (usuarios demo en README.md)
pnpm --filter @vendeya/shared build    # antes de compilar apps que dependen de shared
pnpm --filter @vendeya/api lint        # tsc --noEmit
pnpm --filter @vendeya/api test -- test/phase21-taxes.e2e.ts   # e2e (requiere postgres y redis del docker local)
pnpm --filter @vendeya/panel test      # vitest
pnpm --filter @vendeya/panel lint      # vue-tsc
pnpm --filter @vendeya/storefront lint # nuxt typecheck
pnpm --filter @vendeya/ops test
```
Los e2e del API usan la base `vendeya_test` (ver `apps/api/test/setup-env.ts`); cada fase tiene su archivo
`test/phaseNN-*.e2e.ts`. Agrega una fase nueva por funcionalidad grande.

## Git y commits
- Rama `main`, remoto `origin` (GitHub). Commits pequeños y por tema, en español, estilo convencional:
  `feat(contabilidad): …`, `fix(pos): …`, `chore(deploy): …`, con cuerpo que explique el porqué.
- Si hay trabajo de otra sesión sin commitear en el árbol, commitea solo tus rutas (`git commit -- rutas`).
- No hagas push ni despliegues sin que el usuario lo pida.

## Estado y pendientes (actualízalo al terminar algo grande)
Hecho: catálogo y editor visual con plantillas, banners y CSS seguro; tienda con IA: "Crear plantilla con IA"
(3 créditos; los 16 tipos de sección, todos los tokens y textos globales; productos, categorías, marcas, domicilios,
pagos y horario REALES leídos en el API; ids ajenos descartados; ofertas solo con precio de oferta; CSS solo con
plan; imágenes opcionales a 5 créditos c/u cobrando solo las generadas, si no fotos de sus productos), "Ajustar con
IA" (3), "Nueva sección / Cambiar diseño con IA" (1 crédito, `aiCreditCost.storeSection`), todo saneado con
listas blancas y validado antes de cobrar; testimonios: la IA nunca inventa opiniones (ejemplos «Ejemplo: …»
ocultos, el catálogo no los muestra y el editor no deja publicarlos visibles); y "Mis plantillas"; pedidos; inventario y kardex; POS con
caja, arqueo, ventas del turno y control de stock; Chat Center en tiempo real y bot (básico sin IA; IA solo
plan Distribuidor); facturación DIAN (proveedor simulado); Wompi para planes y tiendas; R2 para archivos;
contabilidad fases 1–3 (núcleo, compras y gastos, impuestos A y B); datos fiscales unificados; página promocional;
cotizaciones (PDF, correo y WhatsApp, convertir en pedido); SEO del sitio principal (sitemap índice con todas las tiendas, páginas de soluciones en `utils/landing-topics.ts` con FAQ y datos estructurados); llave propia de Claude por comercio (sin créditos).
Ayuda en el panel: recorrido guiado (se ofrece una vez por usuario, guardado en `User.tourStatus`; filtra por rol y
marca con candado lo que no está en el plan) y centro de ayuda `/ayuda` con guías, buscador y enlaces "Ir a…". **Si cambias
una pantalla, actualiza su guía en `apps/panel/src/modules/help/guides.ts`** y, si agregas una opción al menú, su texto en `help/tour.ts`.

Pendiente:
- Contabilidad fase 4 (bancos y conciliación, cartera por edades, anticipos, flujo de caja), fase 5 (libros
  oficiales, estados financieros, activos fijos, cierre anual, exógena) y fase 6 (nómina electrónica).
- Facturación **directa a la DIAN** (UBL 2.1, firma XAdES con el certificado `.p12` de cada comercio,
  servicios web de habilitación y producción, set de pruebas, RADIAN y documento soporte reales). Hoy todo
  pasa por el adaptador simulado. Validar el modelo legal ("software propio") con abogado.
- Cloudflare delante del VPS (el servidor ya está preparado; faltan los pasos del usuario en Cloudflare).
- Que un contador público valide las cuentas por defecto (`docs/contabilidad.md`) y los datos municipales
  marcados "por validar" (`docs/impuestos.md`).
