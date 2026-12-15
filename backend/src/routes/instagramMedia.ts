import { Router } from "express";
import { prisma } from "../lib/prisma";
import { instagramJpeg, validImageSignature } from "../services/instagram";

export const instagramMediaRouter = Router();
instagramMediaRouter.get("/:id/:index", async (req, res) => {
  const index = Number(req.params.index);
  const expires = Number(req.query.expires);
  const sig = String(req.query.sig || "");
  if (!Number.isInteger(index) || index < 0 || index > 4 || !validImageSignature(req.params.id, index, expires, sig))
    return res.status(403).end();
  const idea = await prisma.contentIdea.findUnique({ where: { id: req.params.id }, select: { images: true } });
  if (!idea?.images[index]) return res.status(404).end();
  const jpeg = await instagramJpeg(idea.images[index]);
  res.type("jpeg").set("Cache-Control", "private, max-age=300").send(jpeg);
});
