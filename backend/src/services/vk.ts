import { prisma } from "../lib/prisma";

export const ARKADY_VK_ID = 750872006;
export type VkConfig = { owner: number; token: string; enabled: boolean };
const interval = 48 * 3600000;
export async function vkCall<T = { post_id?: number; count?: number }>(config: VkConfig, method: string, params: Record<string,string>) {
  const response = await fetch("https://api.vk.com/method/" + method, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(25000),
    body: new URLSearchParams({ ...params, access_token: config.token, v: "5.199" }),
  });
  const result = await response.json() as { response?: T; error?: { error_code: number } };
  if (!response.ok || !result.response) throw new Error("VK API " + (result.error?.error_code || response.status));
  return result.response;
}

export async function vkStatus() {
  const integration = await prisma.integration.findUnique({where:{type:"VK_ARKADY"}});
  const config = integration?.config as VkConfig | undefined;
  const last = await prisma.vkQueue.findFirst({where:{state:"sent"},orderBy:{sentAt:"desc"},select:{sentAt:true}});
  await prisma.vkQueue.updateMany({
    where:{state:"sending",claimedAt:{lt:new Date(Date.now()-300000)}},
    data:{state:"blocked",error:"Отправка прервана, проверьте стену"}
  });
  const head = await prisma.vkQueue.findFirst({where:{state:{not:"sent"}},orderBy:{id:"asc"},select:{id:true,state:true,error:true}});
  return { owner: config?.owner, enabled: !!config?.enabled, head,
    remaining: await prisma.vkQueue.count({where:{state:{not:"sent"}}}),
    next: last?.sentAt ? last.sentAt.getTime() + interval : 0 };
}

export async function publishNextVk() {
  const integration = await prisma.integration.findUnique({where:{type:"VK_ARKADY"}});
  const config = integration?.config as VkConfig | undefined;
  if (!config?.enabled || config.owner !== ARKADY_VK_ID) return;
  // Atomic claim across workers. An ambiguous response blocks subsequent posts.
  const [item] = await prisma.$queryRaw<{id:number; message:string}[]>`
    UPDATE "VkQueue" SET state='sending', "claimedAt"=now() AT TIME ZONE 'UTC'
    WHERE state='pending' AND id=(SELECT min(id) FROM "VkQueue" WHERE state<>'sent')
    AND NOT EXISTS (SELECT 1 FROM "VkQueue" WHERE "sentAt" > (now() AT TIME ZONE 'UTC') - interval '48 hours')
    AND EXISTS (SELECT 1 FROM "Integration" WHERE id=${integration!.id} AND "updatedAt"=${integration!.updatedAt})
    RETURNING id,message`;
  if (!item) return;
  try {
    const result = await vkCall(config, "wall.post", {
      owner_id: String(config.owner), ...(config.owner < 0 ? {from_group:"1"} : {}),
      message: item.message, guid: "vmeste-arkady-" + item.id,
    });
    if (!result.post_id) throw new Error("Missing post id");
    await prisma.vkQueue.update({where:{id:item.id},data:{state:"sent",postId:String(result.post_id),sentAt:new Date()}});
  } catch (e) {
    const error = e instanceof Error && /^VK API \d+$/.test(e.message) ? e.message : "Проверьте стену ВК перед повтором";
    await prisma.vkQueue.update({where:{id:item.id},data:{state:"blocked",error}});
  }
}
