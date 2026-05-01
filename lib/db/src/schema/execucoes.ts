import { pgTable, text, serial, timestamp, integer } from "drizzle-orm/pg-core";

export const execucoesTable = pgTable("execucoes", {
  id: serial("id").primaryKey(),
  iniciadoEm: timestamp("iniciado_em", { withTimezone: true }).notNull().defaultNow(),
  finalizadoEm: timestamp("finalizado_em", { withTimezone: true }),
  total: integer("total").notNull().default(0),
  sucesso: integer("sucesso").notNull().default(0),
  erro: integer("erro").notNull().default(0),
  status: text("status").notNull().default("em_andamento"),
});

export const logsExecucaoTable = pgTable("logs_execucao", {
  id: serial("id").primaryKey(),
  execucaoId: integer("execucao_id").references(() => execucoesTable.id),
  dossieId: integer("dossie_id"),
  nivel: text("nivel").notNull().default("info"),
  mensagem: text("mensagem").notNull(),
  criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
});

export type Execucao = typeof execucoesTable.$inferSelect;
export type LogExecucao = typeof logsExecucaoTable.$inferSelect;
