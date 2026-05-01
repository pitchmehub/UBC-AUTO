import { Router, type IRouter } from "express";
import { db, execucoesTable, logsExecucaoTable, dossiesTable } from "@workspace/db";
import { eq, desc, count } from "drizzle-orm";

const router: IRouter = Router();

router.get("/historico", async (_req, res): Promise<void> => {
  const execucoes = await db.select().from(execucoesTable)
    .orderBy(desc(execucoesTable.iniciadoEm));

  res.json(execucoes.map(e => ({
    ...e,
    iniciadoEm: e.iniciadoEm.toISOString(),
    finalizadoEm: e.finalizadoEm?.toISOString() ?? null,
  })));
});

router.get("/historico/:id", async (req, res): Promise<void> => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "ID inválido" });
    return;
  }

  const [execucao] = await db.select().from(execucoesTable).where(eq(execucoesTable.id, id));
  if (!execucao) {
    res.status(404).json({ error: "Execução não encontrada" });
    return;
  }

  const logs = await db.select().from(logsExecucaoTable)
    .where(eq(logsExecucaoTable.execucaoId, id))
    .orderBy(logsExecucaoTable.criadoEm);

  res.json({
    ...execucao,
    iniciadoEm: execucao.iniciadoEm.toISOString(),
    finalizadoEm: execucao.finalizadoEm?.toISOString() ?? null,
    logs: logs.map(l => ({
      ...l,
      criadoEm: l.criadoEm.toISOString(),
    })),
  });
});

router.get("/resumo", async (_req, res): Promise<void> => {
  const todos = await db.select().from(dossiesTable);
  const total = todos.length;
  const pendentes = todos.filter(d => d.status === "pendente" || d.status === "invalido").length;
  const processados = todos.filter(d => d.status === "ok").length;
  const erros = todos.filter(d => d.status === "erro").length;

  const [ultimaExecucao] = await db.select().from(execucoesTable)
    .orderBy(desc(execucoesTable.iniciadoEm))
    .limit(1);

  res.json({
    total,
    pendentes,
    processados,
    erros,
    ultimaExecucao: ultimaExecucao
      ? {
          ...ultimaExecucao,
          iniciadoEm: ultimaExecucao.iniciadoEm.toISOString(),
          finalizadoEm: ultimaExecucao.finalizadoEm?.toISOString() ?? null,
        }
      : null,
  });
});

export default router;
