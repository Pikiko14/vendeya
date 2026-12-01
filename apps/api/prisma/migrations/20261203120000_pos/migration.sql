-- AlterTable
ALTER TABLE "ElectronicDocument" ADD COLUMN     "contingency" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "CashRegister" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CashRegister_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CashSession" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "registerId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "deviceId" TEXT NOT NULL,
    "openingFloat" INTEGER NOT NULL,
    "openedAt" TIMESTAMP(3) NOT NULL,
    "serverOpenedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "closedAt" TIMESTAMP(3),
    "serverClosedAt" TIMESTAMP(3),
    "closedById" UUID,
    "countedDenominations" JSONB,
    "countedOther" JSONB,
    "expectedByMethod" JSONB,
    "countedByMethod" JSONB,
    "differenceByMethod" JSONB,
    "cashExpected" INTEGER,
    "cashCounted" INTEGER,
    "cashDifference" INTEGER,
    "syncPending" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "closedWithPending" BOOLEAN NOT NULL DEFAULT false,
    "zReportKey" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CashSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CashMovement" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "method" TEXT NOT NULL DEFAULT 'CASH',
    "amount" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "receiptKey" TEXT,
    "saleId" UUID,
    "userId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "serverCreatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CashMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PosSale" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "registerId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "documentId" UUID,
    "documentType" TEXT NOT NULL DEFAULT 'NONE',
    "provisionalNumber" TEXT NOT NULL,
    "offline" BOOLEAN NOT NULL DEFAULT false,
    "clientCreatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "customerId" UUID,
    "subtotal" INTEGER NOT NULL,
    "lineDiscounts" INTEGER NOT NULL DEFAULT 0,
    "globalDiscount" INTEGER NOT NULL DEFAULT 0,
    "total" INTEGER NOT NULL,
    "taxTotal" INTEGER NOT NULL DEFAULT 0,
    "payments" JSONB NOT NULL,
    "byMethod" JSONB NOT NULL,
    "cashIn" INTEGER NOT NULL DEFAULT 0,
    "change" INTEGER NOT NULL DEFAULT 0,
    "lines" JSONB NOT NULL,
    "warnings" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "shortage" BOOLEAN NOT NULL DEFAULT false,
    "supervisorId" UUID,
    "status" TEXT NOT NULL DEFAULT 'COMPLETED',
    "voidedAt" TIMESTAMP(3),
    "voidedById" UUID,
    "voidReason" TEXT,
    "voidSessionId" UUID,
    "creditNoteId" UUID,

    CONSTRAINT "PosSale_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PosSupervisorPin" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "pinHash" TEXT NOT NULL,
    "failedAttempts" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PosSupervisorPin_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PosApproval" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "supervisorId" UUID NOT NULL,
    "requestedById" UUID,
    "action" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "saleClientId" UUID,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "usedForId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PosApproval_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CashRegister_merchantId_locationId_idx" ON "CashRegister"("merchantId", "locationId");

-- CreateIndex
CREATE UNIQUE INDEX "CashRegister_merchantId_locationId_name_key" ON "CashRegister"("merchantId", "locationId", "name");

-- CreateIndex
CREATE INDEX "CashSession_merchantId_registerId_status_idx" ON "CashSession"("merchantId", "registerId", "status");

-- CreateIndex
CREATE INDEX "CashSession_merchantId_userId_status_idx" ON "CashSession"("merchantId", "userId", "status");

-- CreateIndex
CREATE INDEX "CashSession_merchantId_openedAt_idx" ON "CashSession"("merchantId", "openedAt");

-- CreateIndex
CREATE UNIQUE INDEX "CashSession_merchantId_clientId_key" ON "CashSession"("merchantId", "clientId");

-- CreateIndex
CREATE INDEX "CashMovement_merchantId_sessionId_idx" ON "CashMovement"("merchantId", "sessionId");

-- CreateIndex
CREATE UNIQUE INDEX "CashMovement_merchantId_clientId_key" ON "CashMovement"("merchantId", "clientId");

-- CreateIndex
CREATE INDEX "PosSale_merchantId_sessionId_idx" ON "PosSale"("merchantId", "sessionId");

-- CreateIndex
CREATE INDEX "PosSale_merchantId_clientCreatedAt_idx" ON "PosSale"("merchantId", "clientCreatedAt");

-- CreateIndex
CREATE INDEX "PosSale_merchantId_orderId_idx" ON "PosSale"("merchantId", "orderId");

-- CreateIndex
CREATE UNIQUE INDEX "PosSale_merchantId_clientId_key" ON "PosSale"("merchantId", "clientId");

-- CreateIndex
CREATE UNIQUE INDEX "PosSupervisorPin_merchantId_userId_key" ON "PosSupervisorPin"("merchantId", "userId");

-- CreateIndex
CREATE INDEX "PosApproval_merchantId_createdAt_idx" ON "PosApproval"("merchantId", "createdAt");



-- ───────────── Punto de venta (POS): reglas de base de datos ─────────────

-- Una sola sesión ABIERTA por caja y por usuario+dispositivo.
CREATE UNIQUE INDEX "CashSession_one_open_per_register" ON "CashSession"("registerId") WHERE status = 'OPEN';
CREATE UNIQUE INDEX "CashSession_one_open_per_user_device" ON "CashSession"("merchantId", "userId", "deviceId") WHERE status = 'OPEN';

ALTER TABLE "CashSession" ADD CONSTRAINT cash_session_status_ok CHECK (status IN ('OPEN', 'CLOSED'));
ALTER TABLE "CashSession" ADD CONSTRAINT cash_session_float_nonneg CHECK ("openingFloat" >= 0);
ALTER TABLE "CashMovement" ADD CONSTRAINT cash_movement_amount_pos CHECK (amount > 0);
ALTER TABLE "CashMovement" ADD CONSTRAINT cash_movement_type_ok CHECK (type IN ('IN', 'OUT', 'WITHDRAWAL', 'REFUND'));
ALTER TABLE "PosSale" ADD CONSTRAINT pos_sale_amounts_nonneg CHECK (total >= 0 AND subtotal >= 0 AND "change" >= 0 AND "cashIn" >= 0);
ALTER TABLE "PosSale" ADD CONSTRAINT pos_sale_status_ok CHECK (status IN ('COMPLETED', 'VOIDED'));

-- Sesión cerrada: inmutable (solo se puede adjuntar el informe Z). Nunca se borra.
CREATE OR REPLACE FUNCTION cash_session_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Las sesiones de caja no se eliminan' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.status = 'CLOSED' AND (
       NEW.status IS DISTINCT FROM OLD.status
    OR NEW."openingFloat" IS DISTINCT FROM OLD."openingFloat"
    OR NEW."closedAt" IS DISTINCT FROM OLD."closedAt"
    OR NEW."countedDenominations" IS DISTINCT FROM OLD."countedDenominations"
    OR NEW."countedOther" IS DISTINCT FROM OLD."countedOther"
    OR NEW."expectedByMethod" IS DISTINCT FROM OLD."expectedByMethod"
    OR NEW."countedByMethod" IS DISTINCT FROM OLD."countedByMethod"
    OR NEW."differenceByMethod" IS DISTINCT FROM OLD."differenceByMethod"
    OR NEW."cashExpected" IS DISTINCT FROM OLD."cashExpected"
    OR NEW."cashCounted" IS DISTINCT FROM OLD."cashCounted"
    OR NEW."cashDifference" IS DISTINCT FROM OLD."cashDifference"
    OR NEW."registerId" IS DISTINCT FROM OLD."registerId"
    OR NEW."userId" IS DISTINCT FROM OLD."userId"
    OR NEW."merchantId" IS DISTINCT FROM OLD."merchantId"
    OR NEW.notes IS DISTINCT FROM OLD.notes
  ) THEN
    RAISE EXCEPTION 'La sesión de caja está cerrada: no se puede modificar' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER cash_session_immutable BEFORE UPDATE OR DELETE ON "CashSession" FOR EACH ROW EXECUTE FUNCTION cash_session_guard();

-- Movimientos de caja: solo inserción.
CREATE TRIGGER cash_movement_immutable BEFORE UPDATE OR DELETE ON "CashMovement" FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- Ventas POS: nunca se borran; solo pueden pasar de COMPLETED a VOIDED (anulación con nota crédito).
CREATE OR REPLACE FUNCTION pos_sale_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Las ventas POS no se eliminan: se anulan con nota crédito' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.status <> 'COMPLETED'
     OR NEW."merchantId" IS DISTINCT FROM OLD."merchantId"
     OR NEW."clientId" IS DISTINCT FROM OLD."clientId"
     OR NEW."sessionId" IS DISTINCT FROM OLD."sessionId"
     OR NEW."orderId" IS DISTINCT FROM OLD."orderId"
     OR NEW."documentId" IS DISTINCT FROM OLD."documentId"
     OR NEW.total IS DISTINCT FROM OLD.total
     OR NEW.subtotal IS DISTINCT FROM OLD.subtotal
     OR NEW.payments IS DISTINCT FROM OLD.payments
     OR NEW."byMethod" IS DISTINCT FROM OLD."byMethod"
     OR NEW.lines IS DISTINCT FROM OLD.lines
     OR NEW."clientCreatedAt" IS DISTINCT FROM OLD."clientCreatedAt"
  THEN
    RAISE EXCEPTION 'La venta POS es inmutable (solo se puede anular)' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pos_sale_immutable BEFORE UPDATE OR DELETE ON "PosSale" FOR EACH ROW EXECUTE FUNCTION pos_sale_guard();

-- Documento electrónico: la marca de contingencia también es contenido fiscal inmutable.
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
     OR NEW.contingency IS DISTINCT FROM OLD.contingency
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

-- RLS multi-tenant (mismo esquema que el resto de tablas de negocio).
ALTER TABLE "CashRegister" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CashRegister" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "CashRegister" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "CashSession" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CashSession" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "CashSession" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "CashMovement" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CashMovement" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "CashMovement" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "PosSale" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PosSale" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "PosSale" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "PosSupervisorPin" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PosSupervisorPin" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "PosSupervisorPin" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "PosApproval" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PosApproval" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "PosApproval" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());

-- Plan: el punto de venta es parte de Pro y Distribuidor.
UPDATE "Plan" SET features = array_append(features, 'pos') WHERE code IN ('PRO', 'DISTRIBUTOR') AND NOT ('pos' = ANY(features));
