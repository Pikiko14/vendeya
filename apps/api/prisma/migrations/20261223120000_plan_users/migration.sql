-- Usuarios por plan (decisión comercial): Emprendedor 15, Pro 30, Distribuidor 100.
-- Solo sube el límite (nunca lo baja si el superadmin ya lo había subido más).
UPDATE "Plan" SET "maxUsers" = 15  WHERE code = 'ENTREPRENEUR' AND "maxUsers" < 15;
UPDATE "Plan" SET "maxUsers" = 30  WHERE code = 'PRO'          AND "maxUsers" < 30;
UPDATE "Plan" SET "maxUsers" = 100 WHERE code = 'DISTRIBUTOR'  AND "maxUsers" < 100;
