import { prisma } from "../lib/prisma";

type Sample = {
  title: string; topic: string; published: boolean; edits: number;
  original: { title: string; topic: string } | null;
};

function terms(text: string) {
  return new Set((text.toLowerCase().replace(/ё/g, "е").match(/[а-яa-z]{4,}|\bai\b|(?<![а-я])ии(?![а-я])/gu) || [])
    .map(word => word.slice(0, 6)));
}

// Редкие совпадения важнее общих слов. Заголовок имеет больший вес.
function rank(samples: Sample[], transcript: string) {
  const query = terms(transcript);
  const counts = new Map<string, number>();
  const docs = samples.map(sample => {
    const words = terms(sample.title + " " + sample.topic);
    for (const word of words) counts.set(word, (counts.get(word) || 0) + 1);
    return { sample, words, title: terms(sample.title) };
  });
  return docs.map(({sample, words, title}) => {
    let score = 0;
    for (const word of words) {
      if (!query.has(word)) continue;
      const weight = Math.log((samples.length + 1) / counts.get(word)!);
      score += weight * weight * (title.has(word) ? 3 : 1);
    }
    return {sample, score: score / Math.sqrt(15 + words.size)};
  }).sort((a,b) => b.score - a.score).map(d => d.sample);
}

function excerpt(text: string) {
  return text.length <= 1500 ? text : text.slice(0, 1030) + " […] " + text.slice(-450);
}

export async function styleMemory(author: string, transcript = "") {
  // Один голос на пост независимо от числа промежуточных сохранений.
  const local = await prisma.$queryRaw<Sample[]>`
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
  const archive = await prisma.styleArchive.findMany({
    where: { author }, select: { title: true, topic: true }, orderBy: { messageId: "desc" },
  });
  const key = (r: {title:string; topic:string}) => (r.title + " " + r.topic).toLowerCase().replace(/\s+/g," ").trim();
  const known = new Set(local.map(key));
  const history: Sample[] = archive.filter(r => !known.has(key(r)))
    .map(r => ({ ...r, published: true, edits: 0, original: null }));
  const rows = [...local, ...history];
  const changed = local.filter(r => r.original &&
    (r.original.title !== r.title || r.original.topic !== r.topic));
  const stats = {
    revisions: rows.reduce((n, r) => n + r.edits, 0),
    rewritten: changed.length,
    shorter: changed.filter(r => r.topic.length < r.original!.topic.length).length,
    titles: changed.filter(r => r.title !== r.original!.title).length,
    samples: rows.length, archive: history.length, local: local.length,
  };
  const average = (fn: (r: Sample) => number) =>
    Math.round(rows.reduce((sum, r) => sum + fn(r), 0) / rows.length);
  const selected = new Set<Sample>();
  if (transcript) {
    const ranked = rank(rows, transcript);
    // Даже при большом архиве сохраняем место для недавней редакторской обратной связи.
    for (const r of changed.slice(0, 2)) selected.add(r);
    for (const r of ranked.filter(r => history.includes(r)).slice(0, 2)) selected.add(r);
    for (const r of ranked) {
      if (selected.size >= 5) break;
      selected.add(r);
    }
  }
  const examples = Array.from(selected, r => ({
    source: history.includes(r) ? "archive" : "editor",
    published: r.published,
    before: r.original && { title: r.original.title, text: excerpt(r.original.topic) },
    after: { title: r.title, text: excerpt(r.topic) },
  }));
  return { stats, memory: rows.length ? {
    ...stats, averageTitleLength: average(r => r.title.length),
    averageTextLength: average(r => r.topic.length),
    averageParagraphs: average(r => r.topic.split(/\n+/).filter(Boolean).length),
    withEmoji: rows.filter(r => /\p{Extended_Pictographic}/u.test(r.topic + r.title)).length,
    examples,
  } : null };
}
