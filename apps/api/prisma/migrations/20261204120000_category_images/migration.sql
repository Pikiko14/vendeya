-- Imagen opcional por categoría (pipeline seguro: magic bytes + sharp a WebP, bucket privado).
ALTER TABLE "Category" ADD COLUMN "imageKey" TEXT;
ALTER TABLE "Category" ADD COLUMN "imageThumbKey" TEXT;
ALTER TABLE "Category" ADD COLUMN "imageBlur" TEXT;
