-- CSS personalizado de la tienda: { source, enabled, css } donde css es la versión saneada y con alcance.
ALTER TABLE "StorePage" ADD COLUMN "customCss" JSONB;
-- Función de plan para Pro y Distribuidor.
UPDATE "Plan" SET features = array_append(features, 'customCss') WHERE code IN ('PRO', 'DISTRIBUTOR') AND NOT ('customCss' = ANY(features));
