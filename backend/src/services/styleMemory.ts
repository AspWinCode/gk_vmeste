import { prisma } from "../lib/prisma";

type Sample = {
  title: string; topic: string; published: boolean; edits: number;
  original: { title: string; topic: string } | null;
};

export async function styleMemory(author: string) {
  // Один голос на пост независимо от числа промежуточных сохранений.
  const rows = await prisma.$queryRaw<Sample[]>`
    SELECT c.title, c.topic, c.published, r.edits, first_edit."before" AS original
    FROM "ContentIdea" c
    CROSS JOIN LATERAL (
      SELECT min(id) AS first_id, max(id) AS last_id, count(*)::int AS edits
      FROM "PostRevision" WHERE "ideaId" = c.id
    ) r
    LEFT JOIN "PostRevision" first_edit ON first_edit.id = r.first_id
    WHERE c.author = ${author}
      AND (r.edits > 0 OR c.published OR c."richHtml" IS NOT NULL)
    ORDER BY r.last_id DESC NULLS LAST, c."createdAt" DESC, c.id DESC`;
  const changed = rows.filter(r => r.original &&
    (r.original.title !== r.title || r.original.topic !== r.topic));
  const stats = {
    revisions: rows.reduce((n, r) => n + r.edits, 0),
    rewritten: changed.length,
    shorter: changed.filter(r => r.topic.length < r.original!.topic.length).length,
    titles: changed.filter(r => r.title !== r.original!.title).length,
    samples: rows.length,
  };
  const average = (fn: (r: Sample) => number) =>
    Math.round(rows.reduce((sum, r) => sum + fn(r), 0) / rows.length);
  const examples = [...changed, ...rows.filter(r => !r.original)]
    .slice(0, 5).map(r => ({
      published: r.published,
      before: r.original && { title: r.original.title, text: r.original.topic.slice(0, 850) },
      after: { title: r.title, text: r.topic.slice(0, 1000) },
    }));
  return { stats, memory: rows.length ? {
    ...stats, averageTitleLength: average(r => r.title.length),
    averageTextLength: average(r => r.topic.length),
    averageParagraphs: average(r => r.topic.split(/\n+/).filter(Boolean).length),
    withEmoji: rows.filter(r => /\p{Extended_Pictographic}/u.test(r.topic + r.title)).length,
    examples,
  } : null };
}
