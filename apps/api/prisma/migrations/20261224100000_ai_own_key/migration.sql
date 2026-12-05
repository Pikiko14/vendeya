-- Llave propia de Claude por comercio (aditiva).
-- El comercio puede usar su propia llave de Anthropic: la IA no descuenta créditos de VendeYa y el uso se
-- registra en AiUsageLog con "ownKey" = true. La llave se guarda cifrada (AES-256-GCM, CryptoService).

-- AlterTable
ALTER TABLE "AiUsageLog" ADD COLUMN "ownKey" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "MerchantAiSettings" (
    "merchantId" UUID NOT NULL,
    "anthropicKeyEnc" TEXT,
    "anthropicKeyLast4" TEXT,
    "anthropicKeySetAt" TIMESTAMP(3),
    "anthropicKeySetById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MerchantAiSettings_pkey" PRIMARY KEY ("merchantId")
);

-- La llave cifrada y sus últimos 4 caracteres van juntos (o ambos o ninguno).
ALTER TABLE "MerchantAiSettings" ADD CONSTRAINT "MerchantAiSettings_key_check" CHECK (
  ("anthropicKeyEnc" IS NULL AND "anthropicKeyLast4" IS NULL)
  OR ("anthropicKeyEnc" IS NOT NULL AND "anthropicKeyLast4" ~ '^[A-Za-z0-9_-]{4}$')
);

-- Aislamiento por comercio.
ALTER TABLE "MerchantAiSettings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MerchantAiSettings" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "MerchantAiSettings" USING ("merchantId" = current_merchant()) WITH CHECK ("merchantId" = current_merchant());
