-- CreateTable
CREATE TABLE "AccountingSettings" (
    "merchantId" UUID NOT NULL,
    "configured" BOOLEAN NOT NULL DEFAULT false,
    "framework" TEXT NOT NULL DEFAULT 'MICRO',
    "businessType" TEXT NOT NULL DEFAULT 'RETAIL',
    "startDate" TIMESTAMP(3),
    "fees" JSONB NOT NULL DEFAULT '[]',
    "userPrefs" JSONB NOT NULL DEFAULT '{}',
    "configuredAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountingSettings_pkey" PRIMARY KEY ("merchantId")
);

-- CreateTable
CREATE TABLE "AccountingAccount" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "friendlyName" TEXT,
    "level" INTEGER NOT NULL,
    "nature" TEXT NOT NULL,
    "parentCode" TEXT,
    "postable" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "requiresThirdParty" BOOLEAN NOT NULL DEFAULT false,
    "requiresCostCenter" BOOLEAN NOT NULL DEFAULT false,
    "custom" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountingAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountingThirdParty" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "docType" TEXT NOT NULL,
    "docNumber" TEXT NOT NULL,
    "dv" INTEGER,
    "personType" TEXT NOT NULL DEFAULT 'NATURAL',
    "name" TEXT NOT NULL,
    "tradeName" TEXT,
    "roles" TEXT[],
    "regime" TEXT,
    "responsibilities" TEXT[],
    "cityCode" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "address" TEXT,
    "customerId" UUID,
    "supplierId" UUID,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountingThirdParty_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountingCostCenter" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "locationId" UUID,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountingCostCenter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountingVoucher" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "number" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "date" TIMESTAMP(3) NOT NULL,
    "period" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "sourceType" TEXT,
    "sourceId" TEXT,
    "sourceKind" TEXT,
    "totalDebit" INTEGER NOT NULL DEFAULT 0,
    "totalCredit" INTEGER NOT NULL DEFAULT 0,
    "reversalOfId" UUID,
    "reversedById" UUID,
    "reverseReason" TEXT,
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "createdById" UUID,
    "postedById" UUID,
    "postedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountingVoucher_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountingEntry" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "voucherId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "accountId" UUID NOT NULL,
    "thirdPartyId" UUID,
    "costCenterId" UUID,
    "debit" INTEGER NOT NULL DEFAULT 0,
    "credit" INTEGER NOT NULL DEFAULT 0,
    "description" TEXT,
    "date" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountingEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountingCounter" (
    "merchantId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "last" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "AccountingCounter_pkey" PRIMARY KEY ("merchantId","type")
);

-- CreateTable
CREATE TABLE "AccountingPeriod" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "closedAt" TIMESTAMP(3),
    "closedById" UUID,
    "reopenedAt" TIMESTAMP(3),
    "reopenedById" UUID,
    "reopenReason" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountingPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountingRule" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "event" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "categoryId" UUID,
    "method" TEXT,
    "scope" TEXT NOT NULL,
    "accountId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountingRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountingSourceLog" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "voucherId" UUID,
    "reason" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "sourceDate" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountingSourceLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AccountingAccount_merchantId_parentCode_idx" ON "AccountingAccount"("merchantId", "parentCode");

-- CreateIndex
CREATE UNIQUE INDEX "AccountingAccount_merchantId_code_key" ON "AccountingAccount"("merchantId", "code");

-- CreateIndex
CREATE INDEX "AccountingThirdParty_merchantId_customerId_idx" ON "AccountingThirdParty"("merchantId", "customerId");

-- CreateIndex
CREATE INDEX "AccountingThirdParty_merchantId_supplierId_idx" ON "AccountingThirdParty"("merchantId", "supplierId");

-- CreateIndex
CREATE UNIQUE INDEX "AccountingThirdParty_merchantId_docType_docNumber_key" ON "AccountingThirdParty"("merchantId", "docType", "docNumber");

-- CreateIndex
CREATE INDEX "AccountingCostCenter_merchantId_locationId_idx" ON "AccountingCostCenter"("merchantId", "locationId");

-- CreateIndex
CREATE UNIQUE INDEX "AccountingCostCenter_merchantId_code_key" ON "AccountingCostCenter"("merchantId", "code");

-- CreateIndex
CREATE INDEX "AccountingVoucher_merchantId_period_idx" ON "AccountingVoucher"("merchantId", "period");

-- CreateIndex
CREATE INDEX "AccountingVoucher_merchantId_status_date_idx" ON "AccountingVoucher"("merchantId", "status", "date");

-- CreateIndex
CREATE INDEX "AccountingVoucher_merchantId_sourceType_sourceId_idx" ON "AccountingVoucher"("merchantId", "sourceType", "sourceId");

-- CreateIndex
CREATE UNIQUE INDEX "AccountingVoucher_merchantId_type_number_key" ON "AccountingVoucher"("merchantId", "type", "number");

-- CreateIndex
CREATE INDEX "AccountingEntry_merchantId_voucherId_idx" ON "AccountingEntry"("merchantId", "voucherId");

-- CreateIndex
CREATE INDEX "AccountingEntry_merchantId_accountId_date_idx" ON "AccountingEntry"("merchantId", "accountId", "date");

-- CreateIndex
CREATE INDEX "AccountingEntry_merchantId_thirdPartyId_date_idx" ON "AccountingEntry"("merchantId", "thirdPartyId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "AccountingPeriod_merchantId_period_key" ON "AccountingPeriod"("merchantId", "period");

-- CreateIndex
CREATE UNIQUE INDEX "AccountingRule_merchantId_event_role_scope_key" ON "AccountingRule"("merchantId", "event", "role", "scope");

-- CreateIndex
CREATE INDEX "AccountingSourceLog_merchantId_status_updatedAt_idx" ON "AccountingSourceLog"("merchantId", "status", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "AccountingSourceLog_merchantId_sourceType_sourceId_kind_key" ON "AccountingSourceLog"("merchantId", "sourceType", "sourceId", "kind");

-- AddForeignKey
ALTER TABLE "AccountingEntry" ADD CONSTRAINT "AccountingEntry_voucherId_fkey" FOREIGN KEY ("voucherId") REFERENCES "AccountingVoucher"("id") ON DELETE CASCADE ON UPDATE CASCADE;




-- ───────────── Contabilidad: reglas de base de datos ─────────────

ALTER TABLE "AccountingAccount" ADD CONSTRAINT accounting_account_nature_ok CHECK (nature IN ('DEBIT', 'CREDIT'));
ALTER TABLE "AccountingAccount" ADD CONSTRAINT accounting_account_level_ok CHECK (level BETWEEN 1 AND 5);
ALTER TABLE "AccountingVoucher" ADD CONSTRAINT accounting_voucher_status_ok CHECK (status IN ('DRAFT', 'POSTED'));
ALTER TABLE "AccountingVoucher" ADD CONSTRAINT accounting_voucher_type_ok CHECK (type IN ('SALE', 'RECEIPT', 'DISBURSEMENT', 'ADJUSTMENT', 'OPENING', 'NOTE'));
ALTER TABLE "AccountingVoucher" ADD CONSTRAINT accounting_voucher_posted_number CHECK (status = 'DRAFT' OR (number IS NOT NULL AND number > 0));
ALTER TABLE "AccountingVoucher" ADD CONSTRAINT accounting_voucher_totals CHECK ("totalDebit" >= 0 AND "totalCredit" >= 0);
-- Partida: cada línea lleva un solo valor positivo (débito o crédito), en pesos enteros.
ALTER TABLE "AccountingEntry" ADD CONSTRAINT accounting_entry_one_side CHECK (debit >= 0 AND credit >= 0 AND ((debit > 0) <> (credit > 0)));
ALTER TABLE "AccountingPeriod" ADD CONSTRAINT accounting_period_status_ok CHECK (status IN ('OPEN', 'CLOSED'));
ALTER TABLE "AccountingPeriod" ADD CONSTRAINT accounting_period_format CHECK (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
ALTER TABLE "AccountingSourceLog" ADD CONSTRAINT accounting_source_status_ok CHECK (status IN ('POSTED', 'PENDING', 'SKIPPED'));
ALTER TABLE "AccountingCounter" ADD CONSTRAINT accounting_counter_nonneg CHECK (last >= 0);

-- Comprobante contabilizado: inmutable. Solo se puede marcar como reversado (una vez) y agregar adjuntos.
-- Al pasar a contabilizado se verifica la partida doble contra sus líneas (suma débitos = suma créditos > 0).
CREATE OR REPLACE FUNCTION accounting_voucher_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d bigint; c bigint;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'Comprobante contabilizado: no se puede eliminar (reversalo)' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status = 'POSTED' THEN
    IF NEW.status IS DISTINCT FROM OLD.status
       OR NEW."merchantId" IS DISTINCT FROM OLD."merchantId"
       OR NEW.type IS DISTINCT FROM OLD.type
       OR NEW.number IS DISTINCT FROM OLD.number
       OR NEW.date IS DISTINCT FROM OLD.date
       OR NEW.period IS DISTINCT FROM OLD.period
       OR NEW.description IS DISTINCT FROM OLD.description
       OR NEW."sourceType" IS DISTINCT FROM OLD."sourceType"
       OR NEW."sourceId" IS DISTINCT FROM OLD."sourceId"
       OR NEW."sourceKind" IS DISTINCT FROM OLD."sourceKind"
       OR NEW."totalDebit" IS DISTINCT FROM OLD."totalDebit"
       OR NEW."totalCredit" IS DISTINCT FROM OLD."totalCredit"
       OR NEW."reversalOfId" IS DISTINCT FROM OLD."reversalOfId"
       OR NEW."postedAt" IS DISTINCT FROM OLD."postedAt"
       OR NEW."postedById" IS DISTINCT FROM OLD."postedById"
       OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
       OR (OLD."reversedById" IS NOT NULL AND NEW."reversedById" IS DISTINCT FROM OLD."reversedById")
       OR (OLD."reverseReason" IS NOT NULL AND NEW."reverseReason" IS DISTINCT FROM OLD."reverseReason")
    THEN
      RAISE EXCEPTION 'Comprobante contabilizado: es inmutable (solo se reversa con otro comprobante)' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.status = 'POSTED' THEN
    SELECT coalesce(sum(debit), 0), coalesce(sum(credit), 0) INTO d, c FROM "AccountingEntry" WHERE "voucherId" = NEW.id;
    IF d <> c OR d <= 0 OR d <> NEW."totalDebit" OR c <> NEW."totalCredit" THEN
      RAISE EXCEPTION 'Partida doble descuadrada (debitos %, creditos %)', d, c USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER accounting_voucher_immutable BEFORE UPDATE OR DELETE ON "AccountingVoucher" FOR EACH ROW EXECUTE FUNCTION accounting_voucher_guard();

-- Comprobante nuevo: nace en borrador (se contabiliza con UPDATE para validar sus líneas).
CREATE OR REPLACE FUNCTION accounting_voucher_insert_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status <> 'DRAFT' THEN
    RAISE EXCEPTION 'El comprobante se crea en borrador y se contabiliza despues' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER accounting_voucher_draft_on_insert BEFORE INSERT ON "AccountingVoucher" FOR EACH ROW EXECUTE FUNCTION accounting_voucher_insert_guard();

-- Líneas: no se agregan, cambian ni borran en un comprobante contabilizado.
CREATE OR REPLACE FUNCTION accounting_entry_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st text;
BEGIN
  SELECT status INTO st FROM "AccountingVoucher" WHERE id = (CASE WHEN TG_OP = 'DELETE' THEN OLD."voucherId" ELSE NEW."voucherId" END);
  IF st = 'POSTED' THEN
    RAISE EXCEPTION 'Comprobante contabilizado: sus lineas son inmutables' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW."voucherId" IS DISTINCT FROM OLD."voucherId" THEN
    RAISE EXCEPTION 'Una linea no cambia de comprobante' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER accounting_entry_immutable BEFORE INSERT OR UPDATE OR DELETE ON "AccountingEntry" FOR EACH ROW EXECUTE FUNCTION accounting_entry_guard();

-- RLS multi-tenant (mismo esquema que el resto de tablas de negocio).
ALTER TABLE "AccountingSettings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AccountingSettings" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "AccountingSettings" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "AccountingAccount" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AccountingAccount" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "AccountingAccount" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "AccountingThirdParty" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AccountingThirdParty" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "AccountingThirdParty" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "AccountingCostCenter" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AccountingCostCenter" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "AccountingCostCenter" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "AccountingVoucher" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AccountingVoucher" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "AccountingVoucher" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "AccountingEntry" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AccountingEntry" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "AccountingEntry" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "AccountingCounter" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AccountingCounter" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "AccountingCounter" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "AccountingPeriod" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AccountingPeriod" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "AccountingPeriod" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "AccountingRule" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AccountingRule" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "AccountingRule" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "AccountingSourceLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AccountingSourceLog" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "AccountingSourceLog" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());

-- Plan: la contabilidad es parte de Pro y Distribuidor.
UPDATE "Plan" SET features = array_append(features, 'accounting') WHERE code IN ('PRO', 'DISTRIBUTOR') AND NOT ('accounting' = ANY(features));
