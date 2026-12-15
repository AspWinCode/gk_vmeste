import { createHmac, timingSafeEqual } from "crypto";
import sharp from "sharp";
import { env } from "../lib/env";

type InstagramConfig = { accessToken: string; userId: string; username: string };
const graph = "https://graph.instagram.com/v27.0";

async function graphRequest<T>(path: string, token: string, params?: Record<string, string>): Promise<T> {
  const response = await fetch(graph + "/" + path, {
    method: params ? "POST" : "GET",
    headers: { Authorization: "Bearer " + token, ...(params ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
    body: params ? new URLSearchParams(params) : undefined,
    signal: AbortSignal.timeout(30000),
  });
  const data = await response.json() as T & { error?: { message?: string } };
  if (!response.ok || data.error) throw new Error(data.error?.message || "Ошибка Instagram API");
  return data;
}

export async function verifyInstagram(accessToken: string): Promise<InstagramConfig> {
  const me = await graphRequest<{ user_id?: string; id?: string; username: string }>("me?fields=user_id,username", accessToken);
  const userId = me.user_id || me.id;
  if (!userId || !me.username || !/^\d+$/.test(userId)) throw new Error("Instagram не вернул данные профессионального аккаунта");
  return { accessToken, userId, username: me.username };
}

function signature(id: string, index: number, expires: number): string {
  return createHmac("sha256", env.jwtSecret).update(`instagram-image:${id}:${index}:${expires}`).digest("hex");
}

export function signedImageUrl(id: string, index: number): string {
  if (!/^https:\/\//.test(env.publicBaseUrl)) throw new Error("Настройте PUBLIC_BASE_URL с публичным HTTPS-адресом системы");
  const expires = Math.floor(Date.now() / 1000) + 3600;
  return `${env.publicBaseUrl}/api/instagram-media/${encodeURIComponent(id)}/${index}?expires=${expires}&sig=${signature(id, index, expires)}`;
}

export function validImageSignature(id: string, index: number, expires: number, sig: string): boolean {
  if (!Number.isSafeInteger(expires) || expires < Date.now() / 1000 || !/^[a-f0-9]{64}$/.test(sig)) return false;
  return timingSafeEqual(Buffer.from(sig, "hex"), Buffer.from(signature(id, index, expires), "hex"));
}

export async function instagramJpeg(dataUrl: string): Promise<Buffer> {
  const bytes = Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
  return sharp(bytes, { limitInputPixels: 40000000 }).rotate().resize(1080, 1080, {
    fit: "contain", background: "#ffffff",
  }).jpeg({ quality: 88 }).toBuffer();
}

async function waitReady(id: string, token: string): Promise<void> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const status = await graphRequest<{ status_code: string; status?: string }>(`${id}?fields=status_code,status`, token);
    if (status.status_code === "FINISHED") return;
    if (["ERROR", "EXPIRED"].includes(status.status_code)) throw new Error(status.status || "Ошибка обработки фото Instagram");
    await new Promise(resolve => setTimeout(resolve, 3000));
  }
  throw new Error("Instagram ещё обрабатывает фото. Повторите попытку позже");
}

export async function publishInstagram(config: InstagramConfig, urls: string[], caption: string): Promise<string> {
  if (!urls.length) throw new Error("Для Instagram добавьте хотя бы одну фотографию");
  if (caption.length > 2200) throw new Error("Подпись Instagram превышает 2200 символов");
  const children: string[] = [];
  for (const url of urls) {
    const item = await graphRequest<{ id: string }>(`${config.userId}/media`, config.accessToken, {
      image_url: url, ...(urls.length > 1 ? { is_carousel_item: "true" } : { caption }),
    });
    await waitReady(item.id, config.accessToken);
    children.push(item.id);
  }
  let container = children[0];
  if (children.length > 1) {
    const carousel = await graphRequest<{ id: string }>(`${config.userId}/media`, config.accessToken, {
      media_type: "CAROUSEL", children: children.join(","), caption,
    });
    container = carousel.id;
    await waitReady(container, config.accessToken);
  }
  const result = await graphRequest<{ id: string }>(`${config.userId}/media_publish`, config.accessToken, { creation_id: container });
  return result.id;
}
