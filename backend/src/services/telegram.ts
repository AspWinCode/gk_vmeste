// Публикация в Telegram-канал через обычный Bot API (без сторонних SDK — всего два
// метода нужны). Бот должен быть добавлен в канал админом с правом публикации постов,
// см. инструкцию в frontend/settings.html — иначе sendMessage вернёт понятную ошибку
// Telegram вида "Forbidden: bot is not a member of the channel chat".

interface TelegramApiResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
}

async function callTelegramApi<T>(botToken: string, method: string, payload?: Record<string, unknown>): Promise<T> {
  const res = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload ?? {}),
  });
  const data = (await res.json()) as TelegramApiResponse<T>;
  if (!data.ok) {
    throw new Error(data.description || `Telegram API (${method}) вернул ошибку без описания`);
  }
  return data.result as T;
}

// Проверка токена при подключении канала в Настройках — getMe не требует прав в
// конкретном чате, просто подтверждает, что токен валиден и возвращает имя бота для
// отображения (чтобы администратор видел, какого именно бота он подключил).
export async function verifyTelegramBot(botToken: string): Promise<{ id: number; username: string }> {
  const me = await callTelegramApi<{ id: number; username?: string }>(botToken, "getMe");
  return { id: me.id, username: me.username || "" };
}

// Одного getMe недостаточно: токен может быть валидным, но бот не добавлен
// в нужный канал. Проверяем сам чат и права именно этого бота до сохранения
// интеграции, чтобы кнопка публикации не ломалась позже.
export async function verifyTelegramChannel(botToken: string, channelId: string, botId: number): Promise<void> {
  await callTelegramApi(botToken, "getChat", { chat_id: channelId });
  const member = await callTelegramApi<{ status: string; can_post_messages?: boolean }>(
    botToken,
    "getChatMember",
    { chat_id: channelId, user_id: botId }
  );

  const isAdmin = member.status === "administrator" || member.status === "creator";
  if (!isAdmin || (member.status === "administrator" && member.can_post_messages === false)) {
    throw new Error("бот не является администратором канала с правом публикации сообщений");
  }
}

export async function sendTelegramMessage(botToken: string, channelId: string, text: string, html = false): Promise<void> {
  await callTelegramApi(botToken, "sendMessage", { chat_id: channelId, text, ...(html ? { parse_mode: "HTML" } : {}) });
}

export async function sendTelegramPhotos(botToken: string, channelId: string, images: string[], html: string): Promise<void> {
  const form = new FormData();
  form.append("chat_id", channelId);
  images.forEach((image, index) => {
    const match = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(image);
    if (!match) throw new Error("Некорректное изображение");
    const bytes = Buffer.from(match[2], "base64");
    form.append(`photo${index}`, new Blob([new Uint8Array(bytes)], { type: match[1] }), `photo${index}.${match[1].split("/")[1]}`);
  });
  // Подпись Telegram ограничена 1024 символами. Длинный текст отправляем отдельно.
  const caption = html.length <= 1024 ? html : undefined;
  let method: string;
  if (images.length === 1) {
    method = "sendPhoto";
    form.append("photo", "attach://photo0");
    if (caption) { form.append("caption", caption); form.append("parse_mode", "HTML"); }
  } else {
    method = "sendMediaGroup";
    form.append("media", JSON.stringify(images.map((_, index) => ({ type: "photo", media: `attach://photo${index}`, ...(index === 0 && caption ? { caption, parse_mode: "HTML" } : {}) }))));
  }
  const response = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, { method: "POST", body: form });
  const data = await response.json() as TelegramApiResponse<unknown>;
  if (!data.ok) throw new Error(data.description || "Telegram не принял изображения");
  if (!caption) await sendTelegramMessage(botToken, channelId, html, true);
}
