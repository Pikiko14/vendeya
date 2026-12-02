-- Recepción de notas crédito y débito de proveedores (UBL 2.1 CreditNote / DebitNote).
-- Aditiva: columnas nuevas con valores por defecto en "ReceivedDocument"; las filas existentes quedan como
-- facturas (kind = 'INVOICE'). La tabla ya tiene RLS forzada con la política tenant_isolation
-- (merchantId = current_merchant()), que cubre las columnas nuevas: no se crean políticas adicionales.
-- En las notas, "cufe" guarda el CUDE (también SHA-384): la unicidad (merchantId, cufe) da la idempotencia.

-- AlterTable
ALTER TABLE "ReceivedDocument"
    ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'INVOICE',
    ADD COLUMN "billingReferences" JSONB NOT NULL DEFAULT '[]',
    ADD COLUMN "discrepancy" JSONB,
    ADD COLUMN "referencedCufe" TEXT,
    ADD COLUMN "referencedNumber" TEXT,
    ADD COLUMN "referencedDocumentId" UUID,
    ADD COLUMN "purchaseCreditNoteId" UUID;

-- CreateIndex
CREATE INDEX "ReceivedDocument_merchantId_kind_issueDate_idx" ON "ReceivedDocument"("merchantId", "kind", "issueDate");

-- CreateIndex
CREATE INDEX "ReceivedDocument_merchantId_referencedCufe_idx" ON "ReceivedDocument"("merchantId", "referencedCufe");

-- CreateIndex
CREATE INDEX "ReceivedDocument_merchantId_referencedDocumentId_idx" ON "ReceivedDocument"("merchantId", "referencedDocumentId");

-- ───────────── Reglas de base de datos ─────────────
ALTER TABLE "ReceivedDocument" ADD CONSTRAINT received_kind_ok CHECK (kind IN ('INVOICE', 'CREDIT_NOTE', 'DEBIT_NOTE'));
-- Solo las notas referencian otra factura recibida, y nunca a sí mismas.
ALTER TABLE "ReceivedDocument" ADD CONSTRAINT received_reference_only_notes CHECK (
    (kind = 'INVOICE' AND "referencedDocumentId" IS NULL AND "referencedCufe" IS NULL AND "purchaseCreditNoteId" IS NULL)
    OR (kind <> 'INVOICE' AND ("referencedDocumentId" IS NULL OR "referencedDocumentId" <> id))
);
-- La nota crédito se registra en Compras como nota crédito (no como compra nueva).
ALTER TABLE "ReceivedDocument" ADD CONSTRAINT received_credit_note_no_purchase CHECK (kind <> 'CREDIT_NOTE' OR "purchaseInvoiceId" IS NULL);
-- La factura referenciada se busca siempre con RLS (mismo comercio); no se declara FK para no
-- desalinear el esquema de Prisma (sin relación modelada).
