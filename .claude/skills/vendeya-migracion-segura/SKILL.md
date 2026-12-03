---
name: vendeya-migracion-segura
description: Cómo escribir migraciones de Prisma/PostgreSQL en VendeYa sin romper producción — solo aditivas, con RLS por comercio, restricciones e índices, y datos existentes preservados. Úsalo cada vez que cambies apps/api/prisma/schema.prisma.
---

# Migraciones seguras en VendeYa

## Reglas
1. **Solo aditivas.** Agrega tablas, columnas (nullable o con default), índices y restricciones. No borres ni
   renombres columnas o tablas con datos. Si algo deja de usarse, queda sin uso y se documenta; se elimina en
   una migración futura separada y acordada con el usuario.
2. **Reemplazar índices o restricciones**: primero `CREATE` del nuevo, luego `DROP` del viejo, con un comentario
   que explique el reemplazo. El `CHECK` nuevo debe aceptar todos los valores que ya existen.
3. **Datos existentes**: si hay que combinarlos o rellenarlos, hazlo en código idempotente (al arrancar o en el
   primer uso, con auditoría) o en SQL que no borre; nunca `DELETE`/`TRUNCATE` sobre datos de clientes.
4. **Montos** en `Int` (pesos). Fechas con zona en `DateTime`; el negocio opera en America/Bogota.

## Pasos
1. Edita `apps/api/prisma/schema.prisma` siguiendo los modelos vecinos (`merchantId @db.Uuid`, índices
   `@@index([merchantId, ...])`, `deletedAt` si aplica soft delete).
2. Crea la migración: carpeta `apps/api/prisma/migrations/<AAAAMMDDHHMMSS>_<nombre>/migration.sql`
   (genérala con `prisma migrate dev --create-only` contra la base local y revísala a mano).
3. Para cada tabla nueva con `merchantId`, agrega al final:
   ```sql
   ALTER TABLE "MiTabla" ENABLE ROW LEVEL SECURITY;
   ALTER TABLE "MiTabla" FORCE ROW LEVEL SECURITY;
   CREATE POLICY tenant_isolation ON "MiTabla" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
   ```
   y agrega el nombre del modelo a `apps/api/src/tenant-models.json`.
4. Restricciones de integridad útiles (`CHECK` de rangos, códigos DANE `^[0-9]{5}$`, valores ≥ 0).
5. `pnpm --filter @vendeya/api prisma:generate`, `lint` y los e2e; incluye un test de aislamiento multi-tenant.
6. Antes de desplegar, revisa la migración con la skill `vendeya-desplegar` (detecta `DROP`/`RENAME`/`DELETE`).
