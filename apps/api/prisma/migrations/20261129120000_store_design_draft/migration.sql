-- Editor visual: textos globales, borrador (autoguardado) y fecha de publicación.
ALTER TABLE "StorePage" ADD COLUMN "copy" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "StorePage" ADD COLUMN "draft" JSONB;
ALTER TABLE "StorePage" ADD COLUMN "draftUpdatedAt" TIMESTAMP(3);
ALTER TABLE "StorePage" ADD COLUMN "publishedAt" TIMESTAMP(3);
