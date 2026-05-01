import { Router, type IRouter } from "express";
import { getStatusProcessamento, iniciarProcessamento, solicitarParada } from "../lib/processador";
import { sseManager } from "../lib/sse-manager";
import { IniciarProcessamentoBody } from "@workspace/api-zod";

const router: IRouter = Router();

router.get("/processamento/status", async (_req, res): Promise<void> => {
  res.json(getStatusProcessamento());
});

router.post("/processamento/iniciar", async (req, res): Promise<void> => {
  const parsed = IniciarProcessamentoBody.safeParse(req.body ?? {});
  const headless = parsed.success ? (parsed.data.headless ?? true) : true;

  try {
    const status = await iniciarProcessamento(headless);
    res.json(status);
  } catch (err: unknown) {
    const mensagem = err instanceof Error ? err.message : String(err);
    res.status(400).json({ error: mensagem });
  }
});

router.post("/processamento/parar", async (_req, res): Promise<void> => {
  solicitarParada();
  res.json(getStatusProcessamento());
});

router.get("/processamento/eventos", (req, res): void => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();

  res.write("data: {\"nivel\":\"sistema\",\"mensagem\":\"Conectado ao log em tempo real\",\"ts\":\"" + new Date().toISOString() + "\"}\n\n");

  sseManager.addClient(res);

  req.on("close", () => {
    sseManager.removeClient(res);
  });
});

export default router;
