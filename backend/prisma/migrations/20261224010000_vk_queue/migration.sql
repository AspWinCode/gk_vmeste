BEGIN;
CREATE TABLE "VkQueue" (
 id SERIAL PRIMARY KEY, source TEXT UNIQUE NOT NULL, message TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'pending',
 "claimedAt" TIMESTAMP(3), "sentAt" TIMESTAMP(3), "postId" TEXT, error TEXT
);
INSERT INTO "VkQueue"(source,message)
SELECT 'archive:'||"messageId", concat_ws(E'\n\n',nullif(title,''),topic)
FROM "StyleArchive" WHERE author='ARKADY' ORDER BY "messageId";
CREATE FUNCTION queue_vk_post(k text, body text) RETURNS void LANGUAGE sql AS $$
 INSERT INTO "VkQueue"(source,message)
 SELECT 'telegram:'||k,body WHERE NOT EXISTS (
 SELECT 1 FROM "VkQueue" WHERE lower(regexp_replace(message,'[[:space:]]+',' ','g'))=lower(regexp_replace(body,'[[:space:]]+',' ','g')))
 ON CONFLICT DO NOTHING;
$$;
LOCK TABLE "ContentIdea" IN SHARE ROW EXCLUSIVE MODE;
SELECT queue_vk_post(id,title||E'\n\n'||topic) FROM "ContentIdea"
WHERE author='ARKADY' AND publication #>> '{telegram,sent}'='true' ORDER BY "createdAt",id;
CREATE FUNCTION vk_after_telegram() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM queue_vk_post(NEW.id,NEW.title||E'\n\n'||NEW.topic);
 RETURN NEW;
END $$;
CREATE TRIGGER vk_after_telegram AFTER UPDATE OF publication ON "ContentIdea"
FOR EACH ROW WHEN (NEW.author='ARKADY' AND NEW.publication #>> '{telegram,sent}'='true'
 AND OLD.publication #>> '{telegram,sent}' IS DISTINCT FROM 'true')
EXECUTE FUNCTION vk_after_telegram();
COMMIT;
