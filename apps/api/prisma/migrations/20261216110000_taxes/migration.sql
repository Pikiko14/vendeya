-- Contabilidad fase 3 — Impuestos (aditiva).
-- IVA (formulario 300), retención en la fuente (formulario 350), certificados, retenciones sufridas, calendario
-- tributario por último dígito del NIT, avisos de vencimiento y registro de declaraciones (presentación y pago).
-- Tablas globales (sin comercio, editables solo por la plataforma): TaxYearParams y TaxFormDefinition. Sus valores
-- iniciales los siembra la aplicación desde packages/shared/src/tax-defaults.ts (nada fijo por año en el código).
-- Tablas del comercio con RLS tenant_isolation (FORCE): TaxProfile, TaxDeclaration, TaxDeadlineAlert, TaxCertificateLog.
-- Las cuentas nuevas del PUC (13552001, 24080501, 53052002, 42958101, 53958101) y las reglas «Declaraciones de
-- impuestos» las crea la aplicación una sola vez (ACCOUNTING_DEFAULTS_VERSION = 4).

-- CreateTable
CREATE TABLE "TaxYearParams" (
    "year" INTEGER NOT NULL,
    "ivaBimonthlyThresholdUvt" DECIMAL(12,2) NOT NULL,
    "alertDays" INTEGER[],
    "calendar" JSONB NOT NULL DEFAULT '[]',
    "source" TEXT NOT NULL,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaxYearParams_pkey" PRIMARY KEY ("year")
);

-- CreateTable
CREATE TABLE "TaxFormDefinition" (
    "id" UUID NOT NULL,
    "form" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "validFrom" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "rounding" INTEGER NOT NULL DEFAULT 1000,
    "casillas" JSONB NOT NULL,
    "source" TEXT NOT NULL,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaxFormDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaxProfile" (
    "merchantId" UUID NOT NULL,
    "personType" TEXT,
    "nit" TEXT,
    "granContribuyente" BOOLEAN,
    "responsableIva" BOOLEAN,
    "withholdingCity" TEXT,
    "ivaPeriodicity" TEXT,
    "periodicityYear" INTEGER,
    "periodicityConfirmedAt" TIMESTAMP(3),
    "periodicityConfirmedById" UUID,
    "periodicityBasis" JSONB,
    "notifyEmails" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "autoCertificates" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaxProfile_pkey" PRIMARY KEY ("merchantId")
);

-- CreateTable
CREATE TABLE "TaxDeclaration" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "obligation" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "dueDate" DATE,
    "formVersion" TEXT,
    "formNumber" TEXT,
    "filedAt" DATE,
    "filedById" UUID,
    "values" JSONB NOT NULL DEFAULT '{}',
    "amountDue" INTEGER NOT NULL DEFAULT 0,
    "saldoAFavor" INTEGER NOT NULL DEFAULT 0,
    "paidAt" DATE,
    "paidAmount" INTEGER,
    "interest" INTEGER NOT NULL DEFAULT 0,
    "paidFromAccountId" UUID,
    "paidMethod" TEXT,
    "paymentReference" TEXT,
    "paidById" UUID,
    "settlementVoucherId" UUID,
    "paymentVoucherId" UUID,
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaxDeclaration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaxDeadlineAlert" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "obligation" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "threshold" INTEGER NOT NULL,
    "dueDate" DATE NOT NULL,
    "daysLeft" INTEGER NOT NULL,
    "estimatedAmount" INTEGER,
    "message" TEXT NOT NULL,
    "emailedTo" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TaxDeadlineAlert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaxCertificateLog" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "thirdPartyId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "sentTo" TEXT,
    "total" INTEGER NOT NULL DEFAULT 0,
    "dedupeKey" TEXT,
    "userId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TaxCertificateLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TaxFormDefinition_form_version_key" ON "TaxFormDefinition"("form", "version");

-- CreateIndex
CREATE INDEX "TaxDeclaration_merchantId_status_idx" ON "TaxDeclaration"("merchantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "TaxDeclaration_merchantId_obligation_period_key" ON "TaxDeclaration"("merchantId", "obligation", "period");

-- CreateIndex
CREATE INDEX "TaxDeadlineAlert_merchantId_createdAt_idx" ON "TaxDeadlineAlert"("merchantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "TaxDeadlineAlert_merchantId_obligation_period_threshold_key" ON "TaxDeadlineAlert"("merchantId", "obligation", "period", "threshold");

-- CreateIndex
CREATE INDEX "TaxCertificateLog_merchantId_thirdPartyId_kind_idx" ON "TaxCertificateLog"("merchantId", "thirdPartyId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "TaxCertificateLog_merchantId_dedupeKey_key" ON "TaxCertificateLog"("merchantId", "dedupeKey");


-- Aislamiento por comercio (igual que la contabilidad de las fases 1 y 2).
ALTER TABLE "TaxProfile" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TaxProfile" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "TaxProfile" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "TaxDeclaration" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TaxDeclaration" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "TaxDeclaration" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "TaxDeadlineAlert" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TaxDeadlineAlert" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "TaxDeadlineAlert" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "TaxCertificateLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TaxCertificateLog" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "TaxCertificateLog" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());

-- Estados válidos.
ALTER TABLE "TaxDeclaration" ADD CONSTRAINT "TaxDeclaration_status_check" CHECK (status IN ('PENDING', 'FILED', 'PAID'));
ALTER TABLE "TaxDeclaration" ADD CONSTRAINT "TaxDeclaration_obligation_check" CHECK (obligation IN ('IVA', 'RETENCION'));
