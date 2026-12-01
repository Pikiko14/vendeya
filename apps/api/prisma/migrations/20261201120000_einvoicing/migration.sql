-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "taxCode" TEXT NOT NULL DEFAULT 'EXCLUIDO';

-- CreateTable
CREATE TABLE "FiscalProfile" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "party" JSONB,
    "regime" TEXT NOT NULL DEFAULT 'RESPONSABLE_IVA',
    "responsibilities" TEXT[],
    "cityCode" TEXT,
    "billingEmail" TEXT,
    "providerMode" TEXT NOT NULL DEFAULT 'simulated',
    "providerName" TEXT NOT NULL DEFAULT 'Proveedor simulado VendeYa',
    "environment" TEXT NOT NULL DEFAULT 'HABILITACION',
    "providerConfigEnc" TEXT,
    "retentionYears" INTEGER NOT NULL DEFAULT 10,
    "retentionDefaults" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FiscalProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EInvoiceEnablementStep" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "step" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "notes" TEXT,
    "completedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EInvoiceEnablementStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NumberingResolution" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "documentType" TEXT NOT NULL,
    "resolutionNumber" TEXT NOT NULL,
    "prefix" TEXT NOT NULL DEFAULT '',
    "rangeFrom" INTEGER NOT NULL,
    "rangeTo" INTEGER NOT NULL,
    "nextNumber" INTEGER NOT NULL,
    "validFrom" DATE NOT NULL,
    "validTo" DATE NOT NULL,
    "technicalKeyEnc" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "internal" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NumberingResolution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FiscalYearParams" (
    "year" INTEGER NOT NULL,
    "uvt" INTEGER NOT NULL,
    "retefuenteRateBp" INTEGER NOT NULL,
    "retefuenteBaseUvt" DECIMAL(8,2) NOT NULL,
    "reteivaRateBp" INTEGER NOT NULL,
    "reteivaBaseUvt" DECIMAL(8,2) NOT NULL,
    "source" TEXT NOT NULL,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FiscalYearParams_pkey" PRIMARY KEY ("year")
);

-- CreateTable
CREATE TABLE "CustomerFiscal" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "partyEnc" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerFiscal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ElectronicDocument" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "environment" TEXT NOT NULL DEFAULT 'HABILITACION',
    "prefix" TEXT,
    "number" INTEGER,
    "fullNumber" TEXT,
    "resolutionId" UUID,
    "resolution" JSONB,
    "issueDate" TIMESTAMP(3),
    "dueDate" TIMESTAMP(3),
    "customerId" UUID,
    "customer" JSONB NOT NULL,
    "seller" JSONB NOT NULL,
    "lines" JSONB NOT NULL,
    "taxSubtotals" JSONB NOT NULL,
    "withholdings" JSONB NOT NULL DEFAULT '[]',
    "lineExtension" BIGINT NOT NULL,
    "taxExclusive" BIGINT NOT NULL,
    "taxTotal" BIGINT NOT NULL,
    "ivaTotal" BIGINT NOT NULL,
    "incTotal" BIGINT NOT NULL,
    "payable" BIGINT NOT NULL,
    "withholdingTotal" BIGINT NOT NULL DEFAULT 0,
    "paymentMeans" TEXT NOT NULL,
    "notes" TEXT,
    "orderIds" TEXT[],
    "relatedDocumentId" UUID,
    "reasonCode" TEXT,
    "reasonDescription" TEXT,
    "fullCredit" BOOLEAN NOT NULL DEFAULT false,
    "cufe" TEXT,
    "qrData" TEXT,
    "providerName" TEXT,
    "providerTrackingId" TEXT,
    "xmlKey" TEXT,
    "pdfKey" TEXT,
    "retainUntil" TIMESTAMP(3),
    "idempotencyKey" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastErrorCode" TEXT,
    "lastErrorMessage" TEXT,
    "errors" JSONB,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "sentAt" TIMESTAMP(3),
    "acceptedAt" TIMESTAMP(3),
    "rejectedAt" TIMESTAMP(3),
    "voidedAt" TIMESTAMP(3),

    CONSTRAINT "ElectronicDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ElectronicDocumentEvent" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "fromStatus" TEXT,
    "toStatus" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "code" TEXT,
    "message" TEXT,
    "userId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ElectronicDocumentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FiscalProfile_merchantId_key" ON "FiscalProfile"("merchantId");

-- CreateIndex
CREATE UNIQUE INDEX "EInvoiceEnablementStep_merchantId_step_key" ON "EInvoiceEnablementStep"("merchantId", "step");

-- CreateIndex
CREATE INDEX "NumberingResolution_merchantId_documentType_active_idx" ON "NumberingResolution"("merchantId", "documentType", "active");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerFiscal_customerId_key" ON "CustomerFiscal"("customerId");

-- CreateIndex
CREATE INDEX "CustomerFiscal_merchantId_idx" ON "CustomerFiscal"("merchantId");

-- CreateIndex
CREATE UNIQUE INDEX "ElectronicDocument_providerTrackingId_key" ON "ElectronicDocument"("providerTrackingId");

-- CreateIndex
CREATE INDEX "ElectronicDocument_merchantId_type_status_issueDate_idx" ON "ElectronicDocument"("merchantId", "type", "status", "issueDate");

-- CreateIndex
CREATE INDEX "ElectronicDocument_merchantId_customerId_idx" ON "ElectronicDocument"("merchantId", "customerId");

-- CreateIndex
CREATE INDEX "ElectronicDocument_merchantId_relatedDocumentId_idx" ON "ElectronicDocument"("merchantId", "relatedDocumentId");

-- CreateIndex
CREATE UNIQUE INDEX "ElectronicDocument_merchantId_idempotencyKey_key" ON "ElectronicDocument"("merchantId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "ElectronicDocument_merchantId_type_fullNumber_key" ON "ElectronicDocument"("merchantId", "type", "fullNumber");

-- CreateIndex
CREATE INDEX "ElectronicDocumentEvent_merchantId_documentId_createdAt_idx" ON "ElectronicDocumentEvent"("merchantId", "documentId", "createdAt");

-- AddForeignKey
ALTER TABLE "ElectronicDocumentEvent" ADD CONSTRAINT "ElectronicDocumentEvent_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "ElectronicDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ───────────── Facturación electrónica: reglas de base de datos ─────────────

-- Tratamiento tributario de productos existentes, derivado de la tarifa histórica (taxRate).
-- Product tiene FORCE RLS: se suspende solo durante el backfill (el dueño puede no ser superusuario).
ALTER TABLE "Product" NO FORCE ROW LEVEL SECURITY;
UPDATE "Product" SET "taxCode" = CASE WHEN "taxRate" >= 19 THEN 'IVA_19' WHEN "taxRate" = 5 THEN 'IVA_5' WHEN "taxRate" = 8 THEN 'INC_8' ELSE 'EXCLUIDO' END;
ALTER TABLE "Product" FORCE ROW LEVEL SECURITY;

-- Una sola numeración ACTIVA por tipo de documento y comercio.
CREATE UNIQUE INDEX "NumberingResolution_one_active" ON "NumberingResolution"("merchantId", "documentType") WHERE active;
ALTER TABLE "NumberingResolution" ADD CONSTRAINT numbering_range_ok CHECK ("rangeTo" >= "rangeFrom" AND "nextNumber" >= "rangeFrom" AND "nextNumber" <= "rangeTo" + 1);
ALTER TABLE "ElectronicDocument" ADD CONSTRAINT edoc_amounts_nonneg CHECK ("payable" >= 0 AND "lineExtension" >= 0 AND "taxTotal" >= 0);

-- Inmutabilidad: una vez emitido (status <> DRAFT) el contenido fiscal no cambia; solo el estado,
-- los datos del proveedor (CUFE, QR, seguimiento), los archivos y los errores. Las correcciones se
-- hacen con notas crédito/débito. El adquiriente solo puede corregirse al reenviar un documento
-- RECHAZADO (la DIAN no lo validó, conserva su número).
CREATE OR REPLACE FUNCTION edoc_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'Documento electrónico emitido (%): no se puede eliminar', coalesce(OLD."fullNumber", OLD.id::text) USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status = 'DRAFT' THEN RETURN NEW; END IF;
  IF NEW.status = 'DRAFT'
     OR NEW."merchantId" IS DISTINCT FROM OLD."merchantId"
     OR NEW.type IS DISTINCT FROM OLD.type
     OR NEW.environment IS DISTINCT FROM OLD.environment
     OR NEW.prefix IS DISTINCT FROM OLD.prefix
     OR NEW.number IS DISTINCT FROM OLD.number
     OR NEW."fullNumber" IS DISTINCT FROM OLD."fullNumber"
     OR NEW."resolutionId" IS DISTINCT FROM OLD."resolutionId"
     OR NEW.resolution IS DISTINCT FROM OLD.resolution
     OR NEW."issueDate" IS DISTINCT FROM OLD."issueDate"
     OR NEW."dueDate" IS DISTINCT FROM OLD."dueDate"
     OR NEW."customerId" IS DISTINCT FROM OLD."customerId"
     OR NEW.seller IS DISTINCT FROM OLD.seller
     OR NEW.lines IS DISTINCT FROM OLD.lines
     OR NEW."taxSubtotals" IS DISTINCT FROM OLD."taxSubtotals"
     OR NEW.withholdings IS DISTINCT FROM OLD.withholdings
     OR NEW."lineExtension" IS DISTINCT FROM OLD."lineExtension"
     OR NEW."taxExclusive" IS DISTINCT FROM OLD."taxExclusive"
     OR NEW."taxTotal" IS DISTINCT FROM OLD."taxTotal"
     OR NEW."ivaTotal" IS DISTINCT FROM OLD."ivaTotal"
     OR NEW."incTotal" IS DISTINCT FROM OLD."incTotal"
     OR NEW.payable IS DISTINCT FROM OLD.payable
     OR NEW."withholdingTotal" IS DISTINCT FROM OLD."withholdingTotal"
     OR NEW."paymentMeans" IS DISTINCT FROM OLD."paymentMeans"
     OR NEW.notes IS DISTINCT FROM OLD.notes
     OR NEW."orderIds" IS DISTINCT FROM OLD."orderIds"
     OR NEW."relatedDocumentId" IS DISTINCT FROM OLD."relatedDocumentId"
     OR NEW."reasonCode" IS DISTINCT FROM OLD."reasonCode"
     OR NEW."reasonDescription" IS DISTINCT FROM OLD."reasonDescription"
     OR NEW."fullCredit" IS DISTINCT FROM OLD."fullCredit"
     OR NEW."idempotencyKey" IS DISTINCT FROM OLD."idempotencyKey"
     OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt"
     OR NEW."retainUntil" IS DISTINCT FROM OLD."retainUntil"
     OR (NEW.customer IS DISTINCT FROM OLD.customer AND NOT (OLD.status = 'REJECTED' AND NEW.status = 'QUEUED'))
  THEN
    RAISE EXCEPTION 'Documento electrónico emitido (%): el contenido fiscal es inmutable; usa una nota crédito o débito', coalesce(OLD."fullNumber", OLD.id::text) USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER edoc_immutable BEFORE UPDATE OR DELETE ON "ElectronicDocument" FOR EACH ROW EXECUTE FUNCTION edoc_guard();
-- Historial de estados: solo inserción.
CREATE TRIGGER edoc_event_immutable BEFORE UPDATE OR DELETE ON "ElectronicDocumentEvent" FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- RLS multi-tenant (mismo esquema que el resto de tablas de negocio).
ALTER TABLE "FiscalProfile" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "FiscalProfile" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "FiscalProfile" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "EInvoiceEnablementStep" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EInvoiceEnablementStep" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "EInvoiceEnablementStep" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "NumberingResolution" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "NumberingResolution" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "NumberingResolution" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "CustomerFiscal" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CustomerFiscal" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "CustomerFiscal" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "ElectronicDocument" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ElectronicDocument" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "ElectronicDocument" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "ElectronicDocumentEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ElectronicDocumentEvent" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "ElectronicDocumentEvent" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());

-- Parámetros tributarios por año: globales, solo lectura para la aplicación (se editan en plataforma).
REVOKE INSERT, UPDATE, DELETE ON "FiscalYearParams" FROM vendeya_app;


-- Valores iniciales. verified=false mientras no se confirmen contra la fuente oficial (ver docs/facturacion.md).
INSERT INTO "FiscalYearParams" ("year", "uvt", "retefuenteRateBp", "retefuenteBaseUvt", "reteivaRateBp", "reteivaBaseUvt", "source", "verified", "notes", "updatedAt") VALUES
  (2025, 49799, 250, 27, 1500, 27, 'UVT: Resolución DIAN 000193 de 2024. Retenciones: DUR 1625 de 2016', false,
   'UVT 2025 según la resolución DIAN. Tarifas y bases de retención (2,5 % compras con base 27 UVT; ReteIVA 15 %) son las generales históricas; el Decreto 0572 de 2025 modificó bases mínimas. Validar con el contador antes de producción.', CURRENT_TIMESTAMP),
  (2026, 52374, 250, 27, 1500, 27, 'UVT 2026: resolución DIAN de fin de 2025 (por confirmar)', false,
   'UVT 2026, tarifas y bases de retención por confirmar contra la fuente oficial.', CURRENT_TIMESTAMP)
ON CONFLICT ("year") DO NOTHING;

-- Plan: la facturación electrónica es parte de Pro y Distribuidor.
UPDATE "Plan" SET features = array_append(features, 'eInvoicing') WHERE code IN ('PRO', 'DISTRIBUTOR') AND NOT ('eInvoicing' = ANY(features));
