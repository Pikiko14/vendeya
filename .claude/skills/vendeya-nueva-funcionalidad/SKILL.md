---
name: vendeya-nueva-funcionalidad
description: Flujo completo para implementar una funcionalidad nueva en VendeYa (backend, migración con RLS, shared, panel u ops, pruebas, documentación y commit), amigable para el tendero y segura. Úsalo cuando el usuario pida agregar o cambiar un módulo, una pantalla o una regla de negocio en VendeYa.
---

# Implementar una funcionalidad en VendeYa

Lee `CLAUDE.md` primero. Usa los agentes del proyecto cuando el trabajo sea grande: `vendeya-contable`
(diseño y fuentes oficiales si toca contabilidad o impuestos), `vendeya-backend`, `vendeya-frontend`,
`vendeya-qa` y `vendeya-revisor-seguridad`. Si backend y panel van en paralelo, escribe primero un contrato
de API compartido (rutas, DTOs, ejemplos) para que ambos encajen.

## 1. Entender y diseñar
- Revisa qué existe: `git log --oneline -15`, el módulo más parecido en `apps/api/src/` y `apps/panel/src/modules/`,
  y la documentación de `docs/`.
- Define en lenguaje sencillo: qué problema resuelve para el tendero, qué ve en pantalla, qué pasa sin
  conexión, en qué planes aplica y qué roles pueden usarla.
- Si toca dinero, contabilidad, impuestos o DIAN: especificación con ejemplos numéricos que cuadran y
  fuentes oficiales (agente `vendeya-contable`).

## 2. Backend (`apps/api`)
1. Prisma schema + migración aditiva (skill `vendeya-migracion-segura`), modelo en `src/tenant-models.json`, RLS.
2. Módulo: controller, service, DTOs (entrada y salida), registro en `src/feature-modules.ts` si es un módulo nuevo.
3. Permisos `@Roles(...)`; si depende del plan, `RequireFeature(...)` y la clave en `PLAN_FEATURES` (shared).
4. Integraciones externas por puerto con adaptador simulado; salidas con `safeFetch`.
5. Contabilidad automática si aplica (skill `vendeya-contabilizacion`).
6. Auditoría de acciones sensibles; eventos (`on` para negocio, `onRealtime` para tiempo real).

## 3. Shared (`packages/shared`)
Tipos, esquemas Zod y cálculos que usan varios paquetes, con su test de vitest. Compila con
`pnpm --filter @vendeya/shared build` antes de compilar las apps.

## 4. Interfaz (panel, ops o storefront)
- Pantallas amigables: textos sencillos, ayudas "?", asistentes con valores por defecto, estados vacíos útiles,
  errores con acción, móvil primero, modo oscuro. En contabilidad e impuestos, "modo contador".
- Candado de plan y mensajes por rol. Nunca pedir datos fiscales que ya existen en Configuración.
- Si carga recursos de otro origen, ajusta la CSP.

## 5. Pruebas
- API: nuevo `apps/api/test/phaseNN-<tema>.e2e.ts` (siguiente número libre) con éxito, permisos, plan,
  multi-tenant, idempotencia y concurrencia si aplica.
- Panel u ops: tests de vitest de cálculos y componentes clave.
- `lint`, `test` y `build` de cada paquete tocado en verde.
- Verificación en el navegador (skill `vendeya-verificar-como-tendero`).
- Revisión de seguridad con `vendeya-revisor-seguridad` si toca permisos, dinero, archivos, IA o datos personales.

## 6. Documentación y cierre
- Actualiza el `docs/` que corresponda y la sección "Estado y pendientes" de `CLAUDE.md`.
- Commit en español, estilo convencional, solo con tus rutas: `git commit -m "feat(<dominio>): …" -- <rutas>`.
- Informa al usuario: qué cambió, cómo se usa, qué pruebas pasaron, qué quedó simulado o pendiente, y si hay
  que activar la función en Plataforma → Planes en producción. No hagas push ni despliegues sin que lo pida
  (para eso está la skill `vendeya-desplegar`).
