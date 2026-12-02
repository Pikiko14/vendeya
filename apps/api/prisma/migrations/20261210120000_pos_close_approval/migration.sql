-- Cierre de caja con diferencia sobre el umbral: motivo y supervisor que aprobó (aditivo).
-- CashSession ya tiene RLS por merchantId; solo se agregan columnas.
ALTER TABLE "CashSession" ADD COLUMN "closeReason" TEXT;
ALTER TABLE "CashSession" ADD COLUMN "closeApprovedById" UUID;
ALTER TABLE "CashSession" ADD COLUMN "closeApprovalId" UUID;
ALTER TABLE "CashSession" ADD COLUMN "closeUnapproved" BOOLEAN NOT NULL DEFAULT false;
