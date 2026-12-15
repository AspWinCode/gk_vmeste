ALTER TABLE "ContentIdea" ADD COLUMN "publication" JSONB NOT NULL DEFAULT '{}';
UPDATE "ContentIdea" SET "publication" = '{"telegram":{"sent":true}}'::jsonb WHERE "published" = true;
