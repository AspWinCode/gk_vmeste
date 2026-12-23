import { styleMemory } from "../services/styleMemory";
import { Router } from "express";
import { z } from "zod";
import multer from "multer";
import sanitizeHtml from "sanitize-html";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth";
import { sendTelegramMessage, sendTelegramPhotos } from "../services/telegram";
import { publishInstagram, signedImageUrl } from "../services/instagram";

export const contentIdeasRouter = Router();
contentIdeasRouter.use(requireAuth);

// GET /api/content-ideas — контент-план СММщика: темы постов/рилсов, которые Claude
// извлёк из расшифровок встреч (см. generateContentIdeas в services/claude.ts,
// заполняется воркером после обработки каждой записи).
contentIdeasRouter.get("/", async (req, res) => {
  const author = req.query.author;
  if (author !== undefined && author !== "ARKADY" && author !== "ALEXANDER") return res.status(400).json({ error: "Неизвестный автор" });
  const ideas = await prisma.contentIdea.findMany({
    where: author ? { author } : undefined,
    orderBy: { createdAt: "desc" },
    include: { job: { select: { id: true, audioFileName: true, subject: true, createdAt: true } } },
  });
  if (author) {
    const style = await styleMemory(author).catch(() => null);
    if (style) res.set("X-Style-Stats", JSON.stringify(style.stats));
  }
  res.json(ideas);
});

const updateSchema = z.object({
  published: z.boolean().optional(),
  title: z.string().trim().min(1).max(180).optional(),
  titleHtml: z.string().max(8000).optional(),
  topic: z.string().trim().min(1).max(3500).optional(),
  richHtml: z.string().max(20000).optional(),
  images: z.array(z.string().regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/).max(7000000)).max(5).optional(),
});

const imageUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
contentIdeasRouter.post("/image", imageUpload.single("image"), (req, res) => {
  const b = req.file?.buffer;
  if (!b) return res.status(400).json({ error: "Выберите изображение" });
  const mime = b.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ? "png"
    : b[0] === 255 && b[1] === 216 && b[2] === 255 ? "jpeg"
    : b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP" ? "webp" : null;
  if (!mime) return res.status(400).json({ error: "Поддерживаются PNG, JPEG и WebP" });
  res.json({ image: `data:image/${mime};base64,${b.toString("base64")}` });
});

const titleOptions: sanitizeHtml.IOptions = {
  allowedTags: ["b", "i", "u", "s", "a"],
  allowedAttributes: { a: ["href"] }, allowedSchemes: ["https", "http"], allowProtocolRelative: false,
  transformTags: { strong: "b", em: "i", strike: "s", del: "s" },
  exclusiveFilter: frame => frame.tag === "a" && !/^https?:\/\//i.test(frame.attribs.href || "") ? "excludeTag" : false,
};

function telegramText(idea: { title: string; titleHtml: string | null; topic: string; richHtml: string | null }) {
  const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const body = idea.richHtml ? sanitizeHtml(idea.richHtml.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div)>/gi, "\n"), {
    allowedTags: ["b", "i", "u", "s", "code", "pre", "a"], allowedAttributes: { a: ["href"] }, allowedSchemes: ["https", "http", "tg"],
  }).trim() : escape(idea.topic);
  return (idea.titleHtml || escape(idea.title)) + "\n\n" + body;
}

contentIdeasRouter.patch("/:id", async (req, res) => {
  const parsed = updateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  let titleHtml: string | null | undefined = parsed.data.title === undefined ? undefined : null;
  if (parsed.data.titleHtml !== undefined) {
    titleHtml = sanitizeHtml(parsed.data.titleHtml, titleOptions).trim();
    const plain = sanitizeHtml(titleHtml, { allowedTags: [], allowedAttributes: {} })
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").trim();
    if (!plain || plain.length > 180 || /[\r\n]/.test(plain)) {
      return res.status(400).json({ error: "Введите заголовок в одну строку до 180 символов" });
    }
    parsed.data.title = plain;
  }
  const existing = await prisma.contentIdea.findUnique({ where: { id: req.params.id } });
  if (!existing) return res.status(404).json({ error: "Тема не найдена" });

  const idea = await prisma.contentIdea.update({
    where: { id: req.params.id },
    data: { ...parsed.data, titleHtml, richHtml: parsed.data.richHtml === undefined ? undefined : sanitizeHtml(parsed.data.richHtml, {
      allowedTags: ["b", "strong", "i", "em", "u", "s", "strike", "del", "code", "pre", "a", "br", "p", "div"],
      allowedAttributes: { a: ["href"] }, allowedSchemes: ["https", "http", "tg"],
      transformTags: { strong: "b", em: "i", strike: "s", del: "s" },
    }) },
  });
  res.json(idea);
});

const publishing = new Set<string>();
contentIdeasRouter.post("/:id/publish-social", async (req, res) => {
  const parsed = z.object({ destinations: z.array(z.enum(["telegram", "instagram"])).min(1).max(2) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Выберите площадки" });
  const id = req.params.id;
  if (publishing.has(id)) return res.status(409).json({ error: "Публикация уже выполняется" });
  publishing.add(id);
  try {
    const idea = await prisma.contentIdea.findUnique({ where: { id } });
    if (!idea) return res.status(404).json({ error: "Пост не найден" });
    const publication = { ...(idea.publication as Record<string, { sent: boolean; mediaId?: string }>) };
    const errors: Record<string, string> = {};
    for (const destination of new Set(parsed.data.destinations)) {
      if (publication[destination]?.sent) continue;
      try {
        const type = (destination === "telegram" ? "TELEGRAM" : "INSTAGRAM") + (idea.author === "ALEXANDER" ? "_ALEXANDER" : "");
        const integration = await prisma.integration.findUnique({ where: { type } });
        if (!integration) throw new Error("Площадка не подключена в настройках");
        const plain = `${idea.title}\n\n${idea.topic}`;
        let mediaId: string | undefined;
        if (destination === "instagram") {
          const config = integration.config as { accessToken: string; userId: string; username: string };
          mediaId = await publishInstagram(config, idea.images.map((_, index) => signedImageUrl(id, index)), plain);
        } else {
          const config = integration.config as { botToken: string; channelId: string };
          const html = telegramText(idea);
          if (plain.length > 4096) throw new Error("Пост превышает лимит Telegram");
          if (idea.images.length) await sendTelegramPhotos(config.botToken, config.channelId, idea.images, html);
          else await sendTelegramMessage(config.botToken, config.channelId, html, true);
        }
        publication[destination] = { sent: true, ...(mediaId ? { mediaId } : {}) };
        await prisma.contentIdea.update({ where: { id }, data: { publication, published: true } });
      } catch (err) {
        errors[destination] = err instanceof Error ? err.message : "Ошибка публикации";
      }
    }
    return res.json({ publication, errors });
  } finally { publishing.delete(id); }
});

// POST /api/content-ideas/:id/publish — прежняя кнопка Telegram.
// Только Telegram пока (см. Integration.type) — Instagram Graph API требует картинку/видео
// на каждый пост, а тема контент-плана сейчас это просто заголовок+текст.
contentIdeasRouter.post("/:id/publish", async (req, res) => {
  const idea = await prisma.contentIdea.findUnique({ where: { id: req.params.id } });
  if (!idea) return res.status(404).json({ error: "Тема не найдена" });

  const integrationType = idea.author === "ALEXANDER" ? "TELEGRAM_ALEXANDER" : "TELEGRAM";
  const integration = await prisma.integration.findUnique({ where: { type: integrationType } });
  if (!integration) return res.status(409).json({ error: "Telegram не подключён — настройте канал в Настройках → Интеграции." });

  const config = integration.config as { botToken: string; channelId: string };
  const text = telegramText(idea);
  if ((idea.title + "\n\n" + idea.topic).length > 4096) return res.status(400).json({ error: "Пост превышает лимит Telegram" });
  try {
    if (idea.images.length) await sendTelegramPhotos(config.botToken, config.channelId, idea.images, text);
    else await sendTelegramMessage(config.botToken, config.channelId, text, true);
  } catch (err) {
    return res.status(502).json({ error: "Не удалось отправить в Telegram: " + (err instanceof Error ? err.message : String(err)) });
  }

  const updated = await prisma.contentIdea.update({ where: { id: idea.id }, data: {
    published: true, publication: { ...(idea.publication as Record<string, {sent:boolean}>), telegram: {sent:true} }
  } });
  res.json(updated);
});
