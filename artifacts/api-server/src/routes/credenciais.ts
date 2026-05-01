import { Router, type IRouter } from "express";
import { db, credenciaisTable } from "@workspace/db";
import { SalvarCredenciaisBody } from "@workspace/api-zod";

const router: IRouter = Router();

router.get("/credenciais", async (req, res): Promise<void> => {
  const creds = await db.select().from(credenciaisTable).limit(1);
  if (creds.length === 0) {
    res.json({ configurado: false, usuario: null });
    return;
  }
  res.json({ configurado: true, usuario: creds[0].usuario });
});

router.post("/credenciais", async (req, res): Promise<void> => {
  const parsed = SalvarCredenciaisBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  await db.delete(credenciaisTable);
  await db.insert(credenciaisTable).values({
    usuario: parsed.data.usuario,
    senha: parsed.data.senha,
  });

  res.json({ configurado: true, usuario: parsed.data.usuario });
});

router.delete("/credenciais", async (_req, res): Promise<void> => {
  await db.delete(credenciaisTable);
  res.sendStatus(204);
});

export default router;
