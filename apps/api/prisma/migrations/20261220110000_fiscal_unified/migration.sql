-- Datos fiscales unificados (aditiva).
-- Una sola fuente de verdad para los datos fiscales del negocio (BusinessFiscalProfile, una fila por comercio) y de
-- cada sede (LocationFiscalProfile, una fila por sede). Facturación electrónica, Contabilidad, Impuestos, Compras y el
-- POS leen de aquí. Las tablas y columnas anteriores (FiscalProfile.party/regime/responsibilities/cityCode/billingEmail,
-- TaxProfile, TaxEstablishment, AccountingSettings.framework/businessType, PurchaseSettings.withholdingAgent/
-- reteIvaAgent/reteIvaAgentType/ivaDeductible) NO se borran: quedan sin uso.
-- La unificación de los datos existentes la hace la aplicación una sola vez por comercio (FiscalProfileService.ensure,
-- idempotente): gana el valor más reciente (updatedAt) y cada diferencia queda en la auditoría (fiscal.merge_conflict)
-- y en "mergeConflicts" para que el contador la revise.

-- CreateTable
CREATE TABLE "BusinessFiscalProfile" (
    "merchantId" UUID NOT NULL,
    "personType" TEXT,
    "idType" TEXT,
    "nit" TEXT,
    "dv" INTEGER,
    "legalName" TEXT,
    "tradeName" TEXT,
    "taxRegime" TEXT,
    "simpleGroup" TEXT,
    "responsibilities" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "responsableIva" BOOLEAN,
    "ivaPeriodicity" TEXT,
    "periodicityYear" INTEGER,
    "periodicityConfirmedAt" TIMESTAMP(3),
    "periodicityConfirmedById" UUID,
    "periodicityBasis" JSONB,
    "billingEmail" TEXT,
    "address" TEXT,
    "cityCode" TEXT,
    "cityName" TEXT,
    "phone" TEXT,
    "accountingFramework" TEXT,
    "businessType" TEXT,
    "withholdingAgent" BOOLEAN NOT NULL DEFAULT false,
    "reteIvaAgent" BOOLEAN NOT NULL DEFAULT false,
    "reteIvaAgentType" TEXT,
    "incResponsible" BOOLEAN,
    "incFranchise" BOOLEAN NOT NULL DEFAULT false,
    "plasticBagsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "wizardCompletedAt" TIMESTAMP(3),
    "wizardCompletedById" UUID,
    "sources" JSONB NOT NULL DEFAULT '{}',
    "mergeConflicts" JSONB NOT NULL DEFAULT '[]',
    "mergedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BusinessFiscalProfile_pkey" PRIMARY KEY ("merchantId")
);

-- CreateTable
CREATE TABLE "LocationFiscalProfile" (
    "locationId" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "cityCode" TEXT,
    "ciiu" TEXT,
    "activityLabel" TEXT,
    "secondaryCiius" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "icaGroup" TEXT,
    "declaresIca" BOOLEAN NOT NULL DEFAULT true,
    "icaRateOverridePerMil" DECIMAL(7,3),
    "icaRateSource" TEXT,
    "hasAvisos" BOOLEAN NOT NULL DEFAULT false,
    "sellsWithInc" BOOLEAN NOT NULL DEFAULT false,
    "isMain" BOOLEAN NOT NULL DEFAULT false,
    "icaRegime" TEXT,
    "icaPeriodicity" TEXT,
    "bomberil" BOOLEAN,
    "confirmedAt" TIMESTAMP(3),
    "confirmedById" UUID,
    "legacyEstablishmentId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LocationFiscalProfile_pkey" PRIMARY KEY ("locationId")
);

-- CreateIndex
CREATE INDEX "LocationFiscalProfile_merchantId_cityCode_idx" ON "LocationFiscalProfile"("merchantId", "cityCode");

-- La sede se valida en la aplicación (cliente con RLS): una sede de otro comercio no es visible.

-- Aislamiento por comercio.
ALTER TABLE "BusinessFiscalProfile" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BusinessFiscalProfile" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "BusinessFiscalProfile" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "LocationFiscalProfile" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LocationFiscalProfile" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "LocationFiscalProfile" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());

-- Valores válidos.
ALTER TABLE "BusinessFiscalProfile" ADD CONSTRAINT "BusinessFiscalProfile_values_check" CHECK (
  ("personType" IS NULL OR "personType" IN ('NATURAL', 'JURIDICA'))
  AND ("taxRegime" IS NULL OR "taxRegime" IN ('ORDINARIO', 'SIMPLE'))
  AND ("ivaPeriodicity" IS NULL OR "ivaPeriodicity" IN ('BIMESTRAL', 'CUATRIMESTRAL'))
  AND ("cityCode" IS NULL OR "cityCode" ~ '^[0-9]{5}$')
  AND ("dv" IS NULL OR ("dv" >= 0 AND "dv" <= 9))
  AND ("accountingFramework" IS NULL OR "accountingFramework" IN ('NIIF_PYMES', 'MICRO'))
);
ALTER TABLE "LocationFiscalProfile" ADD CONSTRAINT "LocationFiscalProfile_values_check" CHECK (
  ("cityCode" IS NULL OR "cityCode" ~ '^[0-9]{5}$')
  AND ("icaRateOverridePerMil" IS NULL OR "icaRateOverridePerMil" >= 0)
  AND ("icaRegime" IS NULL OR "icaRegime" IN ('COMUN', 'SIMPLIFICADO', 'PREFERENCIAL', 'NO_DECLARANTE'))
  AND ("icaPeriodicity" IS NULL OR "icaPeriodicity" IN ('BIMESTRAL', 'ANUAL'))
);
