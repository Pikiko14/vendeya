-- Contabilidad fase 3 — Impuestos parte B (aditiva).
-- ICA y ReteICA por municipio (establecimientos sede → ciudad con actividad CIIU), impuesto nacional al consumo
-- (formulario 310) con bolsas plásticas, y Régimen SIMPLE (anticipos 2593 y declaración anual 260).
-- Tablas globales (sin comercio, editables solo por la plataforma): MunicipalTaxParams (ciudad + año) y
-- TaxNationalParams (año). Sus valores iniciales los siembra la aplicación desde packages/shared/src/tax-defaults-b.ts.
-- Tabla del comercio con RLS tenant_isolation (FORCE): TaxEstablishment.
-- TaxDeclaration y TaxDeadlineAlert reciben "jurisdiction" (municipio de ICA/ReteICA; '' en las nacionales): la
-- llave única se amplía (se crea la nueva antes de quitar la anterior; las filas existentes quedan con '').
-- Pedidos y ventas POS: conteo opcional de bolsas plásticas (por defecto 0: compatible con lo existente).
-- Cuentas nuevas del PUC y reglas «ICA, impuesto al consumo y SIMPLE»: las crea la aplicación una sola vez
-- (ACCOUNTING_DEFAULTS_VERSION = 5).

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "plasticBagTax" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "plasticBags" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "PosSale" ADD COLUMN     "plasticBags" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "TaxProfile" ADD COLUMN     "incFranchise" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "incResponsible" BOOLEAN,
ADD COLUMN     "plasticBagsEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "prevYearIncome" JSONB,
ADD COLUMN     "simpleGroup" TEXT,
ADD COLUMN     "taxRegime" TEXT;

-- AlterTable
ALTER TABLE "TaxDeclaration" ADD COLUMN     "jurisdiction" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "TaxDeadlineAlert" ADD COLUMN     "jurisdiction" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "MunicipalTaxParams" (
    "cityCode" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "config" JSONB NOT NULL,
    "calendar" JSONB NOT NULL DEFAULT '[]',
    "source" TEXT NOT NULL,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MunicipalTaxParams_pkey" PRIMARY KEY ("cityCode","year")
);

-- CreateTable
CREATE TABLE "TaxNationalParams" (
    "year" INTEGER NOT NULL,
    "config" JSONB NOT NULL,
    "calendar" JSONB NOT NULL DEFAULT '[]',
    "source" TEXT NOT NULL,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaxNationalParams_pkey" PRIMARY KEY ("year")
);

-- CreateTable
CREATE TABLE "TaxEstablishment" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "locationId" UUID,
    "name" TEXT NOT NULL,
    "cityCode" TEXT NOT NULL,
    "ciiu" TEXT,
    "activityLabel" TEXT,
    "icaGroup" TEXT,
    "isMain" BOOLEAN NOT NULL DEFAULT false,
    "hasAvisos" BOOLEAN NOT NULL DEFAULT false,
    "icaRegime" TEXT,
    "icaPeriodicity" TEXT,
    "bomberil" BOOLEAN,
    "confirmedAt" TIMESTAMP(3),
    "confirmedById" UUID,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaxEstablishment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TaxEstablishment_merchantId_cityCode_idx" ON "TaxEstablishment"("merchantId", "cityCode");

-- CreateIndex
CREATE UNIQUE INDEX "TaxEstablishment_merchantId_locationId_key" ON "TaxEstablishment"("merchantId", "locationId");

-- CreateIndex
CREATE UNIQUE INDEX "TaxDeclaration_merchantId_obligation_period_jurisdiction_key" ON "TaxDeclaration"("merchantId", "obligation", "period", "jurisdiction");

-- CreateIndex
CREATE UNIQUE INDEX "TaxDeadlineAlert_merchantId_obligation_period_jurisdiction__key" ON "TaxDeadlineAlert"("merchantId", "obligation", "period", "jurisdiction", "threshold");


-- Las llaves anteriores quedan reemplazadas por las que incluyen el municipio.
DROP INDEX "TaxDeclaration_merchantId_obligation_period_key";
DROP INDEX "TaxDeadlineAlert_merchantId_obligation_period_threshold_key";

-- Aislamiento por comercio.
ALTER TABLE "TaxEstablishment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TaxEstablishment" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "TaxEstablishment" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());

-- Obligaciones válidas (parte B).
ALTER TABLE "TaxDeclaration" DROP CONSTRAINT "TaxDeclaration_obligation_check";
ALTER TABLE "TaxDeclaration" ADD CONSTRAINT "TaxDeclaration_obligation_check" CHECK (obligation IN ('IVA', 'RETENCION', 'ICA', 'RETEICA', 'INC', 'SIMPLE_ANTICIPO', 'SIMPLE_ANUAL'));
ALTER TABLE "TaxDeclaration" ADD CONSTRAINT "TaxDeclaration_jurisdiction_check" CHECK (jurisdiction = '' OR jurisdiction ~ '^[0-9]{5}$');
ALTER TABLE "TaxEstablishment" ADD CONSTRAINT "TaxEstablishment_cityCode_check" CHECK ("cityCode" ~ '^[0-9]{5}$');
ALTER TABLE "Order" ADD CONSTRAINT "Order_plasticBags_check" CHECK ("plasticBags" >= 0 AND "plasticBagTax" >= 0);
ALTER TABLE "PosSale" ADD CONSTRAINT "PosSale_plasticBags_check" CHECK ("plasticBags" >= 0);
