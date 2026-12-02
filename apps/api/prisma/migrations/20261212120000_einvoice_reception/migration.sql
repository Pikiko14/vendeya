-- Recepción de facturas electrónicas de proveedores, eventos RADIAN y vínculo del documento soporte.
-- Aditiva. El documento soporte y su nota de ajuste reutilizan ElectronicDocument (tipos SUPPORT_DOCUMENT
-- y SUPPORT_ADJUSTMENT_NOTE) con su numeración en NumberingResolution: no requieren columnas nuevas.

-- CreateTable
CREATE TABLE "ReceivedDocument" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "cufe" TEXT NOT NULL,
    "invoiceTypeCode" TEXT,
    "environment" TEXT,
    "prefix" TEXT,
    "number" TEXT NOT NULL,
    "issueDate" DATE NOT NULL,
    "issueTime" TEXT,
    "dueDate" DATE,
    "currency" TEXT NOT NULL DEFAULT 'COP',
    "supplierDocType" TEXT NOT NULL,
    "supplierDocNumber" TEXT NOT NULL,
    "supplierDv" INTEGER,
    "supplierName" TEXT NOT NULL,
    "supplier" JSONB NOT NULL,
    "receiver" JSONB NOT NULL,
    "lines" JSONB NOT NULL,
    "taxSubtotals" JSONB NOT NULL DEFAULT '[]',
    "withholdings" JSONB NOT NULL DEFAULT '[]',
    "lineExtension" BIGINT NOT NULL,
    "taxExclusive" BIGINT NOT NULL DEFAULT 0,
    "ivaTotal" BIGINT NOT NULL DEFAULT 0,
    "incTotal" BIGINT NOT NULL DEFAULT 0,
    "taxTotal" BIGINT NOT NULL DEFAULT 0,
    "allowanceTotal" BIGINT NOT NULL DEFAULT 0,
    "chargeTotal" BIGINT NOT NULL DEFAULT 0,
    "payable" BIGINT NOT NULL,
    "withholdingTotal" BIGINT NOT NULL DEFAULT 0,
    "sourceFormat" TEXT NOT NULL,
    "fileKey" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "fileSha256" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RECEIVED',
    "thirdPartyId" UUID,
    "purchaseInvoiceId" UUID,
    "linkedAt" TIMESTAMP(3),
    "goodsReceivedAt" TIMESTAMP(3),
    "uploadedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReceivedDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReceivedDocumentEvent" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "receivedDocumentId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "reasonCode" TEXT,
    "note" TEXT,
    "number" INTEGER NOT NULL,
    "fullNumber" TEXT NOT NULL,
    "cude" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "providerName" TEXT,
    "providerTrackingId" TEXT,
    "dianResponse" JSONB,
    "xmlKey" TEXT,
    "userId" UUID,
    "issuedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReceivedDocumentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportDocumentLink" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "thirdPartyId" UUID,
    "purchaseInvoiceId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupportDocumentLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReceivedDocument_merchantId_status_issueDate_idx" ON "ReceivedDocument"("merchantId", "status", "issueDate");

-- CreateIndex
CREATE INDEX "ReceivedDocument_merchantId_supplierDocNumber_idx" ON "ReceivedDocument"("merchantId", "supplierDocNumber");

-- CreateIndex
CREATE INDEX "ReceivedDocument_merchantId_purchaseInvoiceId_idx" ON "ReceivedDocument"("merchantId", "purchaseInvoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "ReceivedDocument_merchantId_cufe_key" ON "ReceivedDocument"("merchantId", "cufe");

-- CreateIndex
CREATE INDEX "ReceivedDocumentEvent_merchantId_receivedDocumentId_created_idx" ON "ReceivedDocumentEvent"("merchantId", "receivedDocumentId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReceivedDocumentEvent_merchantId_receivedDocumentId_code_key" ON "ReceivedDocumentEvent"("merchantId", "receivedDocumentId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "ReceivedDocumentEvent_merchantId_fullNumber_key" ON "ReceivedDocumentEvent"("merchantId", "fullNumber");

-- CreateIndex
CREATE UNIQUE INDEX "SupportDocumentLink_documentId_key" ON "SupportDocumentLink"("documentId");

-- CreateIndex
CREATE INDEX "SupportDocumentLink_merchantId_purchaseInvoiceId_idx" ON "SupportDocumentLink"("merchantId", "purchaseInvoiceId");

-- CreateIndex
CREATE INDEX "SupportDocumentLink_merchantId_thirdPartyId_idx" ON "SupportDocumentLink"("merchantId", "thirdPartyId");

-- AddForeignKey
ALTER TABLE "ReceivedDocumentEvent" ADD CONSTRAINT "ReceivedDocumentEvent_receivedDocumentId_fkey" FOREIGN KEY ("receivedDocumentId") REFERENCES "ReceivedDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ───────────── Reglas de base de datos ─────────────
ALTER TABLE "ReceivedDocument" ADD CONSTRAINT received_status_ok CHECK (status IN ('RECEIVED', 'ACKNOWLEDGED', 'GOODS_RECEIVED', 'ACCEPTED', 'CLAIMED'));
ALTER TABLE "ReceivedDocument" ADD CONSTRAINT received_amounts_nonneg CHECK ("payable" >= 0 AND "lineExtension" >= 0);
ALTER TABLE "ReceivedDocumentEvent" ADD CONSTRAINT radian_event_code_ok CHECK (code IN ('030', '031', '032', '033'));
-- Historial de eventos RADIAN: solo inserción (los eventos ante la DIAN no se borran ni se editan).
CREATE TRIGGER radian_event_immutable BEFORE UPDATE OR DELETE ON "ReceivedDocumentEvent" FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- RLS multi-tenant (mismo esquema que el resto de tablas de negocio).
ALTER TABLE "ReceivedDocument" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ReceivedDocument" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "ReceivedDocument" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "ReceivedDocumentEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ReceivedDocumentEvent" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "ReceivedDocumentEvent" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "SupportDocumentLink" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SupportDocumentLink" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "SupportDocumentLink" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
