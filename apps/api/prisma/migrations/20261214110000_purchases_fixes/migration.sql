-- Compras y gastos: correcciones (aditiva). Ver docs/contabilidad.md, fase 2.

-- 1. Unidades de compra con cantidades decimales (kg, litros, metros). `quantity` sigue siendo las
--    unidades enteras del inventario; `unitQuantity` es lo que dice la factura en la unidad de compra.
ALTER TABLE "PurchaseInvoiceLine" ADD COLUMN "unitQuantity" DECIMAL(14,3);
ALTER TABLE "PurchaseInvoiceLine" ADD COLUMN "saleUnitId" UUID;
ALTER TABLE "PurchaseInvoiceLine" ADD COLUMN "unitName" TEXT;
ALTER TABLE "PurchaseInvoiceLine" ADD COLUMN "unitFactor" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "PurchaseInvoiceLine" ADD CONSTRAINT purchase_line_unit_ok CHECK ("unitFactor" >= 1 AND ("unitQuantity" IS NULL OR "unitQuantity" > 0));

ALTER TABLE "PurchaseCreditNoteLine" ADD COLUMN "unitQuantity" DECIMAL(14,3);
-- Valor al que la mercancía devuelta salió del kardex (para la diferencia contra el precio de compra).
ALTER TABLE "PurchaseCreditNoteLine" ADD COLUMN "costValue" INTEGER;

-- 2. Costo del kardex con 6 decimales (costos por gramo o mililitro). Ampliación sin pérdida.
ALTER TABLE "StockLevel" ALTER COLUMN "avgCost" TYPE DECIMAL(18,6);
ALTER TABLE "InventoryMovement" ALTER COLUMN "unitCost" TYPE DECIMAL(18,6);
ALTER TABLE "StockEntryItem" ALTER COLUMN "unitCost" TYPE DECIMAL(18,6);

-- 3. ReteIVA: por qué el comercio la practica; ReteICA: bases mínimas municipales.
ALTER TABLE "PurchaseSettings" ADD COLUMN "reteIvaAgentType" TEXT;
ALTER TABLE "PurchaseSettings" ADD CONSTRAINT purchase_settings_reteiva_type_ok CHECK ("reteIvaAgentType" IS NULL OR "reteIvaAgentType" IN ('GRAN_CONTRIBUYENTE', 'DESIGNATED', 'STATE'));
ALTER TABLE "PurchaseSettings" ADD COLUMN "reteIcaMinGoodsUvt" DECIMAL(8,2) NOT NULL DEFAULT 0;
ALTER TABLE "PurchaseSettings" ADD COLUMN "reteIcaMinServicesUvt" DECIMAL(8,2) NOT NULL DEFAULT 0;
ALTER TABLE "PurchaseSettings" ADD CONSTRAINT purchase_settings_reteica_bases_ok CHECK ("reteIcaMinGoodsUvt" >= 0 AND "reteIcaMinServicesUvt" >= 0);

-- 4. Proveedor declarante de renta (null = no sabemos).
ALTER TABLE "AccountingThirdParty" ADD COLUMN "declarant" BOOLEAN;

-- 5. Parámetros tributarios validados (solo si siguen con el texto de la semilla: no se pisan ediciones).
UPDATE "FiscalYearParams" SET
  "retefuenteBaseUvt" = 10, "reteivaBaseUvt" = 10, "verified" = true,
  "source" = 'UVT: Resolución DIAN 000193 de 2024. Bases: Decreto 0572 de 2025 desde el 1 jun 2025',
  "notes" = 'Bases de la mayor parte del año (1 jun–31 dic 2025: 10 UVT). Del 1 ene al 31 may 2025 rigieron 27 UVT (compras) y 4 UVT (servicios); Compras usa la línea de tiempo por fecha (WITHHOLDING_PERIODS).',
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "year" = 2025 AND "verified" = false AND "source" = 'UVT: Resolución DIAN 000193 de 2024. Retenciones: DUR 1625 de 2016';
UPDATE "FiscalYearParams" SET
  "retefuenteBaseUvt" = 10, "reteivaBaseUvt" = 10, "verified" = true,
  "source" = 'UVT: Resolución DIAN 000238 del 15 dic 2025. Bases: Decreto 0572 de 2025',
  "notes" = 'Bases de la mayor parte del año (10 UVT). Del 8 may al 30 jun 2026 el Decreto 0572 estuvo suspendido (Auto Consejo de Estado 7 may 2026; Comunicado DIAN 070): rigieron 27 UVT y 4 UVT. Reactivado desde el 1 jul 2026 según asesores (la DIAN no fija la fecha).',
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "year" = 2026 AND "verified" = false AND "source" = 'UVT 2026: resolución DIAN de fin de 2025 (por confirmar)';
