ALTER TABLE "ContentIdea" ADD COLUMN "author" TEXT NOT NULL DEFAULT 'ARKADY';
CREATE INDEX "ContentIdea_author_createdAt_idx" ON "ContentIdea"("author", "createdAt");
