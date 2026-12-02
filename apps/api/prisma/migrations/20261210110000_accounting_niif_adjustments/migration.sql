-- Contabilidad: faltantes de caja (gasto o cuenta por cobrar al cajero) y versión de cuentas/reglas por defecto.
-- Aditiva. La actualización de reglas de los comercios existentes la hace la aplicación una sola vez
-- (AccountingSetupService.upgradeDefaults), respetando las reglas que el contador haya cambiado.
ALTER TABLE "AccountingSettings" ADD COLUMN "cashShortageTreatment" TEXT NOT NULL DEFAULT 'EXPENSE';
ALTER TABLE "AccountingSettings" ADD COLUMN "defaultsVersion" INTEGER NOT NULL DEFAULT 1;

-- Inventario inicial (y sobrantes) con costo por unidad explícito.
ALTER TABLE "StockAdjustment" ADD COLUMN "unitCost" DECIMAL(14,2);
