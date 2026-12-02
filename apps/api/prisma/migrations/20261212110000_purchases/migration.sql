-- Contabilidad fase 2 — Compras y gastos (aditiva).
-- Compras a proveedores, gastos, notas crédito de proveedor, pagos, equivalencias de códigos del proveedor
-- y caja menor. Todas las tablas con RLS tenant_isolation (FORCE), igual que la contabilidad de la fase 1.
-- Las cuentas y reglas nuevas de los comercios existentes las crea la aplicación una sola vez
-- (AccountingSetupService.upgradeDefaults, ACCOUNTING_DEFAULTS_VERSION = 3).

-- Conceptos de retención en la fuente por año ([] = semilla del código, ver packages/shared/src/purchases.ts).
ALTER TABLE "FiscalYearParams" ADD COLUMN "withholdingConcepts" JSONB NOT NULL DEFAULT '[]';

-- CreateTable
CREATE TABLE "PurchaseSettings" (
    "merchantId" UUID NOT NULL,
    "withholdingAgent" BOOLEAN NOT NULL DEFAULT false,
    "reteIvaAgent" BOOLEAN NOT NULL DEFAULT false,
    "reteIcaPerMil" DECIMAL(7,3) NOT NULL DEFAULT 0,
    "ivaDeductible" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PurchaseSettings_pkey" PRIMARY KEY ("merchantId")
);

-- CreateTable
CREATE TABLE "PurchaseInvoice" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'INVOICE',
    "status" TEXT NOT NULL DEFAULT 'REGISTERED',
    "thirdPartyId" UUID NOT NULL,
    "locationId" UUID,
    "supplierInvoiceNumber" TEXT,
    "issueDate" TIMESTAMP(3) NOT NULL,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "cufe" TEXT,
    "receivedDocumentId" UUID,
    "stockEntryId" UUID,
    "convertedFromEntry" BOOLEAN NOT NULL DEFAULT false,
    "expenseCategory" TEXT,
    "notes" TEXT,
    "subtotal" INTEGER NOT NULL DEFAULT 0,
    "discountTotal" INTEGER NOT NULL DEFAULT 0,
    "taxTotal" INTEGER NOT NULL DEFAULT 0,
    "deductibleIva" INTEGER NOT NULL DEFAULT 0,
    "nonDeductibleTax" INTEGER NOT NULL DEFAULT 0,
    "total" INTEGER NOT NULL DEFAULT 0,
    "withholdings" JSONB NOT NULL DEFAULT '[]',
    "withholdingTotal" INTEGER NOT NULL DEFAULT 0,
    "payable" INTEGER NOT NULL DEFAULT 0,
    "paidTotal" INTEGER NOT NULL DEFAULT 0,
    "creditedTotal" INTEGER NOT NULL DEFAULT 0,
    "paidAtRegistration" BOOLEAN NOT NULL DEFAULT false,
    "paidFromAccountId" UUID,
    "paidMethod" TEXT,
    "inTransitPosted" BOOLEAN NOT NULL DEFAULT false,
    "receivedAt" TIMESTAMP(3),
    "receivedById" UUID,
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PurchaseInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseInvoiceLine" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "variantId" UUID,
    "description" TEXT NOT NULL,
    "expenseCategory" TEXT,
    "accountId" UUID,
    "quantity" INTEGER NOT NULL,
    "unitCost" INTEGER NOT NULL,
    "discount" INTEGER NOT NULL DEFAULT 0,
    "taxCode" TEXT NOT NULL,
    "base" INTEGER NOT NULL,
    "tax" INTEGER NOT NULL,
    "deductibleIva" INTEGER NOT NULL DEFAULT 0,
    "nonDeductibleTax" INTEGER NOT NULL DEFAULT 0,
    "total" INTEGER NOT NULL,
    "withholdingConcept" TEXT,
    "supplierCode" TEXT,
    "barcode" TEXT,
    "returnedQty" INTEGER NOT NULL DEFAULT 0,
    "creditedBase" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PurchaseInvoiceLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseCreditNote" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "thirdPartyId" UUID NOT NULL,
    "supplierNoteNumber" TEXT NOT NULL,
    "issueDate" TIMESTAMP(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "cufe" TEXT,
    "returnStock" BOOLEAN NOT NULL DEFAULT true,
    "subtotal" INTEGER NOT NULL,
    "taxTotal" INTEGER NOT NULL,
    "deductibleIva" INTEGER NOT NULL DEFAULT 0,
    "total" INTEGER NOT NULL,
    "withholdings" JSONB NOT NULL DEFAULT '[]',
    "withholdingTotal" INTEGER NOT NULL DEFAULT 0,
    "payableReduction" INTEGER NOT NULL,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PurchaseCreditNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseCreditNoteLine" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "noteId" UUID NOT NULL,
    "invoiceLineId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "base" INTEGER NOT NULL,
    "tax" INTEGER NOT NULL,
    "deductibleIva" INTEGER NOT NULL DEFAULT 0,
    "nonDeductibleTax" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PurchaseCreditNoteLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierPayment" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "thirdPartyId" UUID NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "amount" INTEGER NOT NULL,
    "method" TEXT,
    "fromAccountId" UUID,
    "reference" TEXT,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'POSTED',
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierPaymentAllocation" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "amount" INTEGER NOT NULL,

    CONSTRAINT "SupplierPaymentAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierProductCode" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "thirdPartyId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'SUPPLIER_CODE',
    "variantId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierProductCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PettyCashFund" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "custodianUserId" UUID NOT NULL,
    "amount" INTEGER NOT NULL,
    "balance" INTEGER NOT NULL,
    "accountCode" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PettyCashFund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PettyCashMovement" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "fundId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "amount" INTEGER NOT NULL,
    "iva" INTEGER NOT NULL DEFAULT 0,
    "category" TEXT,
    "description" TEXT,
    "thirdPartyId" UUID,
    "reimbursementId" UUID,
    "fromAccountId" UUID,
    "method" TEXT,
    "counted" INTEGER,
    "expected" INTEGER,
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "userId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PettyCashMovement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PurchaseInvoice_merchantId_thirdPartyId_status_idx" ON "PurchaseInvoice"("merchantId", "thirdPartyId", "status");
CREATE INDEX "PurchaseInvoice_merchantId_dueDate_idx" ON "PurchaseInvoice"("merchantId", "dueDate");
CREATE INDEX "PurchaseInvoice_merchantId_issueDate_idx" ON "PurchaseInvoice"("merchantId", "issueDate");
CREATE INDEX "PurchaseInvoice_merchantId_stockEntryId_idx" ON "PurchaseInvoice"("merchantId", "stockEntryId");
CREATE INDEX "PurchaseInvoice_merchantId_receivedDocumentId_idx" ON "PurchaseInvoice"("merchantId", "receivedDocumentId");
CREATE INDEX "PurchaseInvoiceLine_merchantId_invoiceId_idx" ON "PurchaseInvoiceLine"("merchantId", "invoiceId");
CREATE INDEX "PurchaseInvoiceLine_merchantId_variantId_idx" ON "PurchaseInvoiceLine"("merchantId", "variantId");
CREATE INDEX "PurchaseCreditNote_merchantId_invoiceId_idx" ON "PurchaseCreditNote"("merchantId", "invoiceId");
CREATE INDEX "PurchaseCreditNoteLine_merchantId_noteId_idx" ON "PurchaseCreditNoteLine"("merchantId", "noteId");
CREATE INDEX "SupplierPayment_merchantId_thirdPartyId_date_idx" ON "SupplierPayment"("merchantId", "thirdPartyId", "date");
CREATE INDEX "SupplierPaymentAllocation_merchantId_paymentId_idx" ON "SupplierPaymentAllocation"("merchantId", "paymentId");
CREATE INDEX "SupplierPaymentAllocation_merchantId_invoiceId_idx" ON "SupplierPaymentAllocation"("merchantId", "invoiceId");
CREATE UNIQUE INDEX "SupplierProductCode_merchantId_thirdPartyId_kind_code_key" ON "SupplierProductCode"("merchantId", "thirdPartyId", "kind", "code");
CREATE INDEX "SupplierProductCode_merchantId_variantId_idx" ON "SupplierProductCode"("merchantId", "variantId");
CREATE INDEX "PettyCashFund_merchantId_locationId_idx" ON "PettyCashFund"("merchantId", "locationId");
CREATE INDEX "PettyCashMovement_merchantId_fundId_type_idx" ON "PettyCashMovement"("merchantId", "fundId", "type");
CREATE INDEX "PettyCashMovement_merchantId_reimbursementId_idx" ON "PettyCashMovement"("merchantId", "reimbursementId");

-- AddForeignKey
ALTER TABLE "PurchaseInvoiceLine" ADD CONSTRAINT "PurchaseInvoiceLine_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "PurchaseInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PurchaseCreditNoteLine" ADD CONSTRAINT "PurchaseCreditNoteLine_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "PurchaseCreditNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SupplierPaymentAllocation" ADD CONSTRAINT "SupplierPaymentAllocation_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "SupplierPayment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ───────────── Reglas de base de datos ─────────────

-- Una factura de proveedor no se registra dos veces (mismo proveedor + número), salvo que esté anulada.
CREATE UNIQUE INDEX "PurchaseInvoice_supplier_number_unique" ON "PurchaseInvoice"("merchantId", "thirdPartyId", "supplierInvoiceNumber")
  WHERE type = 'INVOICE' AND status <> 'VOIDED' AND "supplierInvoiceNumber" IS NOT NULL;
-- Una entrada de inventario pertenece a una sola compra.
CREATE UNIQUE INDEX "PurchaseInvoice_stock_entry_unique" ON "PurchaseInvoice"("merchantId", "stockEntryId")
  WHERE "stockEntryId" IS NOT NULL AND status <> 'VOIDED';

ALTER TABLE "PurchaseInvoice" ADD CONSTRAINT purchase_invoice_type_ok CHECK (type IN ('INVOICE', 'EXPENSE'));
ALTER TABLE "PurchaseInvoice" ADD CONSTRAINT purchase_invoice_status_ok CHECK (status IN ('REGISTERED', 'PENDING_RECEPTION', 'VOIDED'));
ALTER TABLE "PurchaseInvoice" ADD CONSTRAINT purchase_invoice_amounts_ok CHECK (
  subtotal >= 0 AND "taxTotal" >= 0 AND total >= 0 AND "withholdingTotal" >= 0 AND payable >= 0
  AND "paidTotal" >= 0 AND "creditedTotal" >= 0 AND "paidTotal" + "creditedTotal" <= payable);
ALTER TABLE "PurchaseInvoiceLine" ADD CONSTRAINT purchase_line_amounts_ok CHECK (
  quantity > 0 AND "unitCost" >= 0 AND discount >= 0 AND base >= 0 AND tax >= 0
  AND "returnedQty" >= 0 AND "returnedQty" <= quantity AND "creditedBase" >= 0 AND "creditedBase" <= base);
ALTER TABLE "PurchaseCreditNote" ADD CONSTRAINT purchase_credit_note_amounts_ok CHECK (subtotal >= 0 AND "taxTotal" >= 0 AND total >= 0 AND "payableReduction" >= 0);
ALTER TABLE "SupplierPayment" ADD CONSTRAINT supplier_payment_amount_ok CHECK (amount > 0);
ALTER TABLE "SupplierPayment" ADD CONSTRAINT supplier_payment_status_ok CHECK (status IN ('POSTED', 'VOIDED'));
ALTER TABLE "SupplierPaymentAllocation" ADD CONSTRAINT supplier_payment_allocation_amount_ok CHECK (amount > 0);
ALTER TABLE "PettyCashFund" ADD CONSTRAINT petty_cash_fund_amounts_ok CHECK (amount > 0 AND balance >= 0);
ALTER TABLE "PettyCashMovement" ADD CONSTRAINT petty_cash_movement_type_ok CHECK (type IN ('OPENING', 'EXPENSE', 'REIMBURSEMENT', 'COUNT'));
ALTER TABLE "PettyCashMovement" ADD CONSTRAINT petty_cash_movement_amount_ok CHECK (amount >= 0 AND iva >= 0);

-- RLS multi-tenant (mismo esquema que el resto de tablas de negocio).
ALTER TABLE "PurchaseSettings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PurchaseSettings" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "PurchaseSettings" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "PurchaseInvoice" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PurchaseInvoice" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "PurchaseInvoice" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "PurchaseInvoiceLine" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PurchaseInvoiceLine" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "PurchaseInvoiceLine" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "PurchaseCreditNote" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PurchaseCreditNote" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "PurchaseCreditNote" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "PurchaseCreditNoteLine" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PurchaseCreditNoteLine" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "PurchaseCreditNoteLine" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "SupplierPayment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SupplierPayment" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "SupplierPayment" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "SupplierPaymentAllocation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SupplierPaymentAllocation" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "SupplierPaymentAllocation" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "SupplierProductCode" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SupplierProductCode" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "SupplierProductCode" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "PettyCashFund" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PettyCashFund" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "PettyCashFund" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
ALTER TABLE "PettyCashMovement" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PettyCashMovement" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "PettyCashMovement" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
