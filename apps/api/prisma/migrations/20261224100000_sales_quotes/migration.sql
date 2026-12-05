-- Cotizaciones (aditivo): consecutivo propio por comercio, encabezado e ítems con RLS por comercio.

ALTER TABLE "MerchantCounter" ADD COLUMN "quoteSeq" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "SalesQuote" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "customerId" UUID NOT NULL,
    "priceListId" UUID,
    "locationId" UUID,
    "sellerId" UUID,
    "conversationId" UUID,
    "deliveryType" TEXT NOT NULL DEFAULT 'PICKUP',
    "zoneId" UUID,
    "address" TEXT,
    "neighborhood" TEXT,
    "subtotal" INTEGER NOT NULL DEFAULT 0,
    "taxTotal" INTEGER NOT NULL DEFAULT 0,
    "deliveryCost" INTEGER NOT NULL DEFAULT 0,
    "total" INTEGER NOT NULL DEFAULT 0,
    "validUntil" TIMESTAMP(3) NOT NULL,
    "notes" TEXT,
    "terms" TEXT,
    "orderId" UUID,
    "duplicatedFromId" UUID,
    "sentAt" TIMESTAMP(3),
    "sentVia" TEXT,
    "acceptedAt" TIMESTAMP(3),
    "rejectedAt" TIMESTAMP(3),
    "convertedAt" TIMESTAMP(3),
    "voidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SalesQuote_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SalesQuote_status_check" CHECK ("status" IN ('DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'CONVERTED', 'VOIDED')),
    CONSTRAINT "SalesQuote_amounts_check" CHECK ("subtotal" >= 0 AND "taxTotal" >= 0 AND "deliveryCost" >= 0 AND "total" >= 0),
    CONSTRAINT "SalesQuote_number_check" CHECK ("number" > 0)
);

CREATE TABLE "SalesQuoteItem" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "quoteId" UUID NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "variantId" UUID NOT NULL,
    "productName" TEXT NOT NULL,
    "variantTitle" TEXT NOT NULL,
    "saleUnitId" UUID,
    "saleUnitName" TEXT NOT NULL DEFAULT 'Unidad',
    "factor" INTEGER NOT NULL DEFAULT 1,
    "quantity" INTEGER NOT NULL,
    "unitPrice" INTEGER NOT NULL,
    "taxRate" INTEGER NOT NULL DEFAULT 0,
    "total" INTEGER NOT NULL,
    CONSTRAINT "SalesQuoteItem_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SalesQuoteItem_values_check" CHECK ("quantity" > 0 AND "factor" > 0 AND "unitPrice" >= 0 AND "total" >= 0)
);

CREATE UNIQUE INDEX "SalesQuote_merchantId_number_key" ON "SalesQuote"("merchantId", "number");
CREATE UNIQUE INDEX "SalesQuote_merchantId_orderId_key" ON "SalesQuote"("merchantId", "orderId");
CREATE INDEX "SalesQuote_merchantId_status_createdAt_idx" ON "SalesQuote"("merchantId", "status", "createdAt");
CREATE INDEX "SalesQuote_merchantId_customerId_idx" ON "SalesQuote"("merchantId", "customerId");
CREATE INDEX "SalesQuote_merchantId_validUntil_idx" ON "SalesQuote"("merchantId", "validUntil");
CREATE INDEX "SalesQuoteItem_merchantId_quoteId_idx" ON "SalesQuoteItem"("merchantId", "quoteId");

ALTER TABLE "SalesQuoteItem" ADD CONSTRAINT "SalesQuoteItem_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "SalesQuote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SalesQuote" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SalesQuote" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "SalesQuote" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());

ALTER TABLE "SalesQuoteItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SalesQuoteItem" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "SalesQuoteItem" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
