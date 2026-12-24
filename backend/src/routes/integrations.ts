import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth";
import { verifyTelegramBot, verifyTelegramChannel } from "../services/telegram";
import { verifyInstagram } from "../services/instagram";

export const integrationsRouter = Router();
integrationsRouter.use(requireAuth);

// Токен боту не нужно светить в интерфейсе целиком — ни на фронте, ни в логах. Маска
// оставляет только края, достаточно, чтобы узнать "тот ли это бот", не больше.
function maskToken(token: string): string {
  return token.length <= 8 ? "••••" : token.slice(0, 4) + "…" + token.slice(-4);
}

// GET /api/integrations — какие каналы уже подключены (для экрана "Настройки").
// Аккаунт один на всех (см. комментарий в schema.prisma у модели Integration),
// поэтому список, а не "мои интеграции".
integrationsRouter.get("/", async (_req, res) => {
  const rows = await prisma.integration.findMany();
  res.json(
    rows.map((r) => {
      const config = r.config as Record<string, string>;
      return {
        type: r.type,
        channelId: config.channelId,
        botUsername: config.botUsername,
        botTokenMasked: config.botToken ? maskToken(config.botToken) : undefined,
        username: config.username,
      };
    })
  );
});

integrationsRouter.post("/instagram", async (req, res) => {
  const parsed = z.object({
    author: z.enum(["ARKADY", "ALEXANDER"]),
    accessToken: z.string().min(20),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Укажите автора и токен Instagram" });
  try {
    const config = await verifyInstagram(parsed.data.accessToken);
    const type = parsed.data.author === "ALEXANDER" ? "INSTAGRAM_ALEXANDER" : "INSTAGRAM";
    await prisma.integration.upsert({ where: { type }, create: { type, config }, update: { config } });
    res.status(201).json({ type, username: config.username });
  } catch (err) {
    res.status(400).json({ error: "Не удалось подключить Instagram: " + (err instanceof Error ? err.message : "ошибка API") });
  }
});

const telegramSchema = z.object({
  author: z.enum(["ARKADY", "ALEXANDER"]).default("ARKADY"),
  botToken: z.string().min(10, "Похоже, это не токен бота"),
  channelId: z.string().min(1, "Укажите ID или @username канала"),
});

// POST /api/integrations/telegram — подключение/обновление канала. Токен проверяется
// реальным запросом к Telegram (getMe) до сохранения — иначе кривой токен молча лежал
// бы в базе до первой попытки публикации.
integrationsRouter.post("/telegram", async (req, res) => {
  const parsed = telegramSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  let botUsername: string;
  try {
    const bot = await verifyTelegramBot(parsed.data.botToken);
    await verifyTelegramChannel(parsed.data.botToken, parsed.data.channelId, bot.id);
    botUsername = bot.username;
  } catch (err) {
    return res.status(400).json({ error: "Не удалось проверить Telegram-канал: " + (err instanceof Error ? err.message : String(err)) });
  }

  const config = { botToken: parsed.data.botToken, channelId: parsed.data.channelId, botUsername };
  const type = parsed.data.author === "ALEXANDER" ? "TELEGRAM_ALEXANDER" : "TELEGRAM";
  await prisma.integration.upsert({
    where: { type },
    create: { type, config },
    update: { config },
  });

  res.status(201).json({ type, channelId: config.channelId, botUsername, botTokenMasked: maskToken(config.botToken) });
});

// DELETE /api/integrations/:type — отключить канал (например, чтобы переподключить
// с другим ботом/токеном).
integrationsRouter.delete("/:type", async (req, res) => {
  if (!["TELEGRAM", "TELEGRAM_ALEXANDER", "INSTAGRAM", "INSTAGRAM_ALEXANDER"].includes(req.params.type.toUpperCase())) return res.status(400).json({ error: "Неизвестная интеграция" });
  await prisma.integration.deleteMany({ where: { type: req.params.type.toUpperCase() } });
  res.status(204).end();
});

import { ARKADY_VK_ID, vkCall, vkStatus, VkConfig } from "../services/vk";

// Only the original workspace owner or an administrator can enable archive export.
integrationsRouter.use("/vk", async (req,res,next) => {
  const owner = await prisma.user.findFirst({orderBy:[{createdAt:"asc"},{id:"asc"}],select:{id:true}});
  if (req.auth?.role !== "ADMIN" && owner?.id !== req.auth?.userId)
    return res.status(403).json({error:"Доступно владельцу системы"});
  next();
});
integrationsRouter.get("/vk/status", async (_req,res) => res.json(await vkStatus()));
integrationsRouter.post("/vk/config", async (req,res) => {
  const input = z.object({owner:z.literal(ARKADY_VK_ID),token:z.string().trim().min(15)}).safeParse(req.body);
  if (!input.success) return res.status(400).json({error:"Проверьте ID стены и токен"});
  const config = {...input.data,enabled:false};
  try {
    const me = await vkCall<{id:number}[]>(config,"users.get",{});
    if (!Array.isArray(me) || me.length !== 1 || me[0].id !== ARKADY_VK_ID)
      return res.status(400).json({error:"Нужен пользовательский ключ личной страницы Аркадия (id750872006)"});
    await vkCall(config,"wall.get",{owner_id:String(config.owner),count:"1"});
  } catch {
    return res.status(400).json({error:"Не удалось проверить профиль и стену Аркадия. Проверьте пользовательский ключ ВК."});
  }
  const status = await vkStatus();
  if (status.enabled || status.head?.state==="sending" || (status.owner && status.owner!==config.owner))
    return res.status(409).json({error:"Сначала остановите очередь. Перенос очереди на другую стену запрещён."});
  const type="VK_ARKADY";
  await prisma.integration.upsert({where:{type},create:{type,config},update:{config}});
  res.json(await vkStatus());
});
integrationsRouter.post("/vk/control", async (req,res) => {
  const row=await prisma.integration.findUnique({where:{type:"VK_ARKADY"}});
  if (!row) return res.status(400).json({error:"Подключите ВК"});
  const config=row.config as VkConfig;
  if (config.owner!==ARKADY_VK_ID || req.body.owner!==config.owner || typeof req.body.enabled!=="boolean") return res.sendStatus(409);
  await prisma.integration.update({where:{id:row.id},data:{config:{...config,enabled:req.body.enabled}}});
  res.json(await vkStatus());
});
integrationsRouter.post("/vk/resolve", async (req,res) => {
  const status=await vkStatus();
  if (status.enabled || status.head?.state!=="blocked" || status.head.id!==req.body.id ||
      typeof req.body.sent!=="boolean") return res.sendStatus(409);
  await prisma.vkQueue.updateMany({where:{id:status.head.id,state:"blocked"},data:{
    state:req.body.sent?"sent":"pending",sentAt:req.body.sent?new Date():null,error:null
  }});
  res.json(await vkStatus());
});
