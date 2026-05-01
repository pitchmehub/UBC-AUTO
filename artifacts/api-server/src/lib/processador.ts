import { db, dossiesTable, execucoesTable, logsExecucaoTable, credenciaisTable } from "@workspace/db";
import { eq, and, sql } from "drizzle-orm";
import { logger } from "./logger";
import fs from "fs";
import path from "path";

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

    let roboUBC: import("./ubc-automation").RoboUBC | null = null;

    try {
      const { RoboUBC } = await import("./ubc-automation");
      roboUBC = new RoboUBC(headless);

      await adicionarLog(execucaoId, "Navegador iniciado");
      estadoProcessamento.statusTexto = "Fazendo login no portal UBC...";

      await roboUBC.iniciar();
      await roboUBC.login(credencial.usuario, credencial.senha);

      await adicionarLog(execucaoId, "Login realizado com sucesso");

      await roboUBC.irParaCadastroWeb();

      for (let i = 0; i < dossies.length; i++) {
        if (pararFlag) {
          await adicionarLog(execucaoId, "Processamento interrompido pelo usuário", "aviso");
          break;
        }

        const dossie = dossies[i];
        estadoProcessamento.atual = i + 1;
        estadoProcessamento.statusTexto = `Processando: ${dossie.nomeArquivo}`;

        await adicionarLog(execucaoId, `=== [${i + 1}/${dossies.length}] ${dossie.nomeArquivo} ===`, "info", dossie.id);

        await db.update(dossiesTable)
          .set({ status: "processando" })
          .where(eq(dossiesTable.id, dossie.id));

        try {
          const titulares = dossie.titulares as import("./dossie-parser").Titular[];

          const resultado = await roboUBC.cadastrarObra({
            titulo: dossie.titulo || "",
            dataCopyright: dossie.dataCopyright || "",
            idioma: dossie.idioma || "Portugues",
            titulares,
            zipPath: dossie.arquivoZip || "",
          });

          if (resultado.sucesso) {
            await db.update(dossiesTable)
              .set({ status: "ok", mensagem: resultado.mensagem, processadoEm: new Date() })
              .where(eq(dossiesTable.id, dossie.id));
            await adicionarLog(execucaoId, `Obra '${dossie.titulo}' cadastrada com sucesso`, "info", dossie.id);
            sucesso++;
          } else {
            await db.update(dossiesTable)
              .set({ status: "erro", mensagem: resultado.mensagem, processadoEm: new Date() })
              .where(eq(dossiesTable.id, dossie.id));
            await adicionarLog(execucaoId, `Erro: ${resultado.mensagem}`, "erro", dossie.id);
            erro++;
          }

          for (const aviso of resultado.avisos) {
            await adicionarLog(execucaoId, `Aviso: ${aviso}`, "aviso", dossie.id);
          }
        } catch (err: unknown) {
          const mensagem = err instanceof Error ? err.message : String(err);
          await db.update(dossiesTable)
            .set({ status: "erro", mensagem, processadoEm: new Date() })
            .where(eq(dossiesTable.id, dossie.id));
          await adicionarLog(execucaoId, `Exceção: ${mensagem}`, "erro", dossie.id);
          erro++;
        }

        if (i < dossies.length - 1 && !pararFlag) {
          await new Promise(r => setTimeout(r, 3000));
        }
      }
    } finally {
      if (roboUBC) {
        await roboUBC.encerrar();
      }
    }

    const statusFinal = pararFlag ? "interrompido" : "concluido";
    const mensagemFinal = `Fim: ${sucesso} sucesso(s), ${erro} erro(s) de ${dossies.length} dossiê(s).`;
    await adicionarLog(execucaoId, mensagemFinal);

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
  }
}
