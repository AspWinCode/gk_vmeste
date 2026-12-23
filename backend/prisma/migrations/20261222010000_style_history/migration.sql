BEGIN;
CREATE TABLE "PostRevision" (
  id SERIAL PRIMARY KEY,
  "ideaId" TEXT NOT NULL REFERENCES "ContentIdea"(id) ON DELETE CASCADE,
  "before" JSONB NOT NULL,
  "after" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "PostRevision_ideaId_id_idx" ON "PostRevision" ("ideaId", id);
CREATE FUNCTION record_post_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "PostRevision" ("ideaId","before","after") VALUES (
    NEW.id,
    jsonb_build_object('title',OLD.title,'topic',OLD.topic,'titleHtml',OLD."titleHtml",'richHtml',OLD."richHtml"),
    jsonb_build_object('title',NEW.title,'topic',NEW.topic,'titleHtml',NEW."titleHtml",'richHtml',NEW."richHtml")
  );
  RETURN NEW;
END $$;
CREATE TRIGGER post_revision AFTER UPDATE ON "ContentIdea"
FOR EACH ROW WHEN (
  (OLD.title, OLD.topic, COALESCE(OLD."titleHtml",OLD.title), COALESCE(OLD."richHtml",OLD.topic))
  IS DISTINCT FROM
  (NEW.title, NEW.topic, COALESCE(NEW."titleHtml",NEW.title), COALESCE(NEW."richHtml",NEW.topic))
) EXECUTE FUNCTION record_post_revision();
COMMIT;
