import { Router, type IRouter } from "express";
import multer from "multer";
import { db, dossiesTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { parsearDossieZip } from "../lib/dossie-parser";
import { GetDossieParams, DeletarDossieParams, ReprocessarDossieParams } from "@workspace/api-zod";
import fs from "fs";
import path from "path";
import os from "os";

const router: IRouter = Router();

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    const dir = path.join(os.tmpdir(), "ubc-dossies");
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (_req, file, cb) => {
    const ts = Date.now();
    cb(null, `${ts}-${file.originalname}`);
  },
});

const upload = multer({
  storage,
  fileFilter: (_req, file, cb) => {
    if (file.originalname.endsWith(".zip")) {
      cb(null, true);
    } else {
      cb(new Error("Apenas arquivos .zip são aceitos"));
    }
  },
  limits: { fileSize: 200 * 1024 * 1024 },
});

router.post("/dossies/upload", upload.array("files"), async (req, res): Promise<void> => {
  const files = req.files as Express.Multer.File[];
  if (!files || files.length === 0) {
    res.status(400).json({ error: "Nenhum arquivo enviado" });
    return;
  }

  const resultados = [];

  for (const file of files) {
    try {
      const zipBuffer = fs.readFileSync(file.path);
      const parseResult = parsearDossieZip(zipBuffer);

      const status = parseResult.errosValidacao.length > 0 ? "invalido" : "pendente";

      const [dossie] = await db.insert(dossiesTable).values({
        nomeArquivo: file.originalname,
        titulo: parseResult.titulo || null,
        dataCopyright: parseResult.dataCopyright || null,
        idioma: parseResult.idioma || null,
        status,
        avisos: parseResult.avisos,
        titulares: parseResult.titulares,
        errosValidacao: parseResult.errosValidacao,
        dados: parseResult.metadata as Record<string, unknown>,
        arquivoZip: file.path,
      }).returning();

      resultados.push({
        ...dossie,
        avisos: dossie.avisos as string[],
        titulares: dossie.titulares as import("../lib/dossie-parser").Titular[],
        errosValidacao: dossie.errosValidacao as string[],
      });
    } catch (err: unknown) {
      const mensagem = err instanceof Error ? err.message : String(err);
      const [dossie] = await db.insert(dossiesTable).values({
        nomeArquivo: file.originalname,
        status: "invalido",
        mensagem,
        avisos: [],
        titulares: [],
        errosValidacao: [mensagem],
      }).returning();
      resultados.push(dossie);
    }
  }

  res.status(201).json(resultados);
});

router.get("/dossies", async (req, res): Promise<void> => {
  const status = typeof req.query.status === "string" ? req.query.status : undefined;

  const todos = await db.select().from(dossiesTable)
    .orderBy(dossiesTable.criadoEm);

  const filtrados = status ? todos.filter(d => d.status === status) : todos;

  res.json(filtrados.map(d => ({
    ...d,
    avisos: d.avisos as string[],
    titulares: d.titulares as object[],
    errosValidacao: d.errosValidacao as string[],
    criadoEm: d.criadoEm.toISOString(),
    processadoEm: d.processadoEm?.toISOString() ?? null,
  })));
});

router.get("/dossies/:id", async (req, res): Promise<void> => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "ID inválido" });
    return;
  }

  const [dossie] = await db.select().from(dossiesTable).where(eq(dossiesTable.id, id));
  if (!dossie) {
    res.status(404).json({ error: "Dossiê não encontrado" });
    return;
  }

  res.json({
    ...dossie,
    avisos: dossie.avisos as string[],
    titulares: dossie.titulares as object[],
    errosValidacao: dossie.errosValidacao as string[],
    criadoEm: dossie.criadoEm.toISOString(),
    processadoEm: dossie.processadoEm?.toISOString() ?? null,
  });
});

router.delete("/dossies/:id", async (req, res): Promise<void> => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "ID inválido" });
    return;
  }

  const [dossie] = await db.delete(dossiesTable).where(eq(dossiesTable.id, id)).returning();
  if (!dossie) {
    res.status(404).json({ error: "Dossiê não encontrado" });
    return;
  }

  if (dossie.arquivoZip) {
    try { fs.unlinkSync(dossie.arquivoZip); } catch { /* ignore */ }
  }

  res.sendStatus(204);
});

router.post("/dossies/:id/reprocessar", async (req, res): Promise<void> => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "ID inválido" });
    return;
  }

  const [dossie] = await db.update(dossiesTable)
    .set({ status: "pendente", mensagem: null, processadoEm: null })
    .where(eq(dossiesTable.id, id))
    .returning();

  if (!dossie) {
    res.status(404).json({ error: "Dossiê não encontrado" });
    return;
  }

  res.json({
    ...dossie,
    avisos: dossie.avisos as string[],
    titulares: dossie.titulares as object[],
    errosValidacao: dossie.errosValidacao as string[],
    criadoEm: dossie.criadoEm.toISOString(),
    processadoEm: dossie.processadoEm?.toISOString() ?? null,
  });
});

export default router;
