-- Recorrido guiado del panel (aditiva).
-- Guarda por usuario si ya terminó ("COMPLETED") o saltó ("SKIPPED") el tour, para no ofrecerlo de nuevo en
-- ningún equipo. Columnas opcionales: los usuarios existentes quedan en NULL y se les ofrece una vez.
-- "User" no es una tabla por comercio (sin merchantId), así que no lleva RLS.

-- AlterTable
ALTER TABLE "User" ADD COLUMN "tourStatus" TEXT;
ALTER TABLE "User" ADD COLUMN "tourAt" TIMESTAMP(3);

ALTER TABLE "User" ADD CONSTRAINT "User_tourStatus_check" CHECK ("tourStatus" IS NULL OR "tourStatus" IN ('COMPLETED', 'SKIPPED'));
