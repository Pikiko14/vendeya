-- "Mis plantillas" de la tienda (aditivo): diseños guardados por el comercio, generados con IA o
-- copiados del editor. Borrado lógico con "deletedAt". Aislado por comercio con RLS.
CREATE TABLE "StoreSavedTemplate" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'EDITOR',
    "prompt" TEXT,
    "design" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "StoreSavedTemplate_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "StoreSavedTemplate_source_check" CHECK ("source" IN ('AI', 'EDITOR')),
    CONSTRAINT "StoreSavedTemplate_name_check" CHECK (char_length("name") BETWEEN 1 AND 60)
);

CREATE INDEX "StoreSavedTemplate_merchantId_deletedAt_createdAt_idx" ON "StoreSavedTemplate"("merchantId", "deletedAt", "createdAt");

ALTER TABLE "StoreSavedTemplate" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StoreSavedTemplate" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "StoreSavedTemplate" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
