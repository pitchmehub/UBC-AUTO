import { db, dossiesTable, execucoesTable, logsExecucaoTable, credenciaisTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { logger } from "./logger";
import { sseManager } from "./sse-manager";

export interface StatusProcessamento {
  emAndamento: boolean;
  execucaoId: number | null;
  atual: number;
  total: number;
  statusTexto: string;
}

let estadoProcessamento: StatusProcessamento = {
  emAndamento: false,
  execucaoId: null,
  atual: 0,
  total: 0,
  statusTexto: "Aguardando",
};

let pararFlag = false;

export function getStatusProcessamento(): StatusProcessamento {
  return { ...estadoProcessamento };
}

export function solicitarParada(): void {
  pararFlag = true;
}

async function adicionarLog(
  execucaoId: number,
  mensagem: string,
  nivel: string = "info",
  dossieId?: number
): Promise<void> {
  await db.insert(logsExecucaoTable).values({
    execucaoId,
    mensagem,
    nivel,
    dossieId: dossieId ?? null,
  });

  sseManager.broadcast({
    nivel,
    mensagem,
    dossieId: dossieId ?? null,
    ts: new Date().toISOString(),
  });
}

export async function iniciarProcessamento(headless: boolean = true): Promise<StatusProcessamento> {
  if (estadoProcessamento.emAndamento) {
    return estadoProcessamento;
  }

  const creds = await db.select().from(credenciaisTable).limit(1);
  if (creds.length === 0) {
    throw new Error("Credenciais não configuradas");
  }

  const dossiesPendentes = await db
    .select()
    .from(dossiesTable)
    .where(eq(dossiesTable.status, "pendente"));

  if (dossiesPendentes.length === 0) {
    throw new Error("Nenhum dossiê pendente na fila");
  }

  const [execucao] = await db.insert(execucoesTable).values({
    total: dossiesPendentes.length,
    status: "em_andamento",
  }).returning();

  estadoProcessamento = {
    emAndamento: true,
    execucaoId: execucao.id,
    atual: 0,
    total: dossiesPendentes.length,
    statusTexto: "Iniciando...",
  };

  pararFlag = false;

  setImmediate(() => {
    processarFila(execucao.id, creds[0], dossiesPendentes, headless).catch(err => {
      logger.error({ err }, "Erro no processamento da fila");
    });
  });

  return getStatusProcessamento();
}

async function processarFila(
  execucaoId: number,
  credencial: { usuario: string; senha: string },
  dossies: typeof dossiesTable.$inferSelect[],
  headless: boolean
): Promise<void> {
  let sucesso = 0;
  let erro = 0;

  try {
    await adicionarLog(execucaoId, `Iniciando processamento de ${dossies.length} dossiê(s)`);
    estadoProcessamento.statusTexto = "Iniciando navegador...";

    const { RoboUBC } = await import("./ubc-automation");

    const logFn = async (msg: string, nivel: string = "info", dossieId?: number) => {
      await adicionarLog(execucaoId, msg, nivel, dossieId);
    };

    const roboUBC = new RoboUBC(headless, (msg) => {
      adicionarLog(execucaoId, msg).catch(() => {});
    });

    try {
      await roboUBC.iniciar();
      await adicionarLog(execucaoId, "Navegador iniciado com sucesso");

      estadoProcessamento.statusTexto = "Fazendo login no portal UBC...";
      await adicionarLog(execucaoId, "Fazendo login no portal UBC...");
      await roboUBC.login(credencial.usuario, credencial.senha);
      await adicionarLog(execucaoId, "Login realizado com sucesso");

      await roboUBC.irParaCadastroWeb();
      await adicionarLog(execucaoId, "Pronto para cadastrar obras");

      for (let i = 0; i < dossies.length; i++) {
        if (pararFlag) {
          await adicionarLog(execucaoId, "Processamento interrompido pelo usuário", "aviso");
          break;
        }

        const dossie = dossies[i];
        estadoProcessamento.atual = i + 1;
        estadoProcessamento.statusTexto = `[${i + 1}/${dossies.length}] ${dossie.titulo || dossie.nomeArquivo}`;

        await adicionarLog(execucaoId, `━━━ [${i + 1}/${dossies.length}] ${dossie.titulo || dossie.nomeArquivo} ━━━`, "info", dossie.id);

        await db.update(dossiesTable).set({ status: "processando" }).where(eq(dossiesTable.id, dossie.id));

        try {
          const titulares = dossie.titulares as import("./dossie-parser").Titular[];

          const resultado = await roboUBC.cadastrarObra(
            {
              titulo: dossie.titulo || "",
              dataCopyright: dossie.dataCopyright || "",
              idioma: dossie.idioma || "Portugues",
              titulares,
              zipPath: dossie.arquivoZip || "",
            },
            credencial
          );

          if (resultado.sucesso) {
            await db.update(dossiesTable)
              .set({ status: "ok", mensagem: resultado.mensagem, processadoEm: new Date() })
              .where(eq(dossiesTable.id, dossie.id));
            await adicionarLog(execucaoId, `✓ Cadastrada com sucesso: ${dossie.titulo}`, "info", dossie.id);
            sucesso++;
          } else {
            const isTargetClosed = resultado.mensagem.includes("TargetClosedError") ||
              resultado.mensagem.includes("navegador fechou");

            await db.update(dossiesTable)
              .set({ status: "erro", mensagem: resultado.mensagem, processadoEm: new Date() })
              .where(eq(dossiesTable.id, dossie.id));
            await adicionarLog(execucaoId, `✗ Erro: ${resultado.mensagem}`, "erro", dossie.id);
            erro++;

            // If browser crashed, try to restart session for next obra
            if (isTargetClosed && i < dossies.length - 1) {
              await adicionarLog(execucaoId, "Navegador fechou — reiniciando sessão...", "aviso");
              try {
                await roboUBC.encerrar();
                await roboUBC.iniciar();
                await roboUBC.login(credencial.usuario, credencial.senha);
                await roboUBC.irParaCadastroWeb();
                await adicionarLog(execucaoId, "Sessão reiniciada com sucesso");
              } catch (restartErr) {
                const msg = restartErr instanceof Error ? restartErr.message : String(restartErr);
                await adicionarLog(execucaoId, `✗ Falha ao reiniciar sessão: ${msg}`, "erro");
                break;
              }
            }
          }

          for (const aviso of resultado.avisos) {
            await adicionarLog(execucaoId, `⚠ ${aviso}`, "aviso", dossie.id);
          }
        } catch (err: unknown) {
          const mensagem = err instanceof Error ? err.message.split("\n")[0] : String(err);
          await db.update(dossiesTable)
            .set({ status: "erro", mensagem, processadoEm: new Date() })
            .where(eq(dossiesTable.id, dossie.id));
          await adicionarLog(execucaoId, `✗ Exceção: ${mensagem}`, "erro", dossie.id);
          erro++;
        }

        if (i < dossies.length - 1 && !pararFlag) {
          await adicionarLog(execucaoId, "Aguardando 3s...");
          await new Promise(r => setTimeout(r, 3000));
        }
      }
    } finally {
      await roboUBC.encerrar();
      await adicionarLog(execucaoId, "Navegador encerrado");
    }

    const statusFinal = pararFlag ? "interrompido" : "concluido";
    await adicionarLog(
      execucaoId,
      `Concluído: ${sucesso} sucesso(s), ${erro} erro(s) de ${dossies.length} dossiê(s).`,
      erro > 0 ? "aviso" : "info"
    );

    await db.update(execucoesTable)
      .set({ sucesso, erro, status: statusFinal, finalizadoEm: new Date() })
      .where(eq(execucoesTable.id, execucaoId));
  } catch (err: unknown) {
    const mensagem = err instanceof Error ? err.message : String(err);
    logger.error({ err }, "Erro fatal no processamento");
    await adicionarLog(execucaoId, `Erro fatal: ${mensagem}`, "erro").catch(() => {});
    await db.update(execucoesTable)
      .set({ sucesso, erro, status: "erro", finalizadoEm: new Date() })
      .where(eq(execucoesTable.id, execucaoId))
      .catch(() => {});
  } finally {
    estadoProcessamento = {
      emAndamento: false,
      execucaoId: null,
      atual: 0,
      total: 0,
      statusTexto: "Concluído",
    };
    sseManager.broadcast({ nivel: "sistema", mensagem: "__FIM__", ts: new Date().toISOString() });
  }
}
