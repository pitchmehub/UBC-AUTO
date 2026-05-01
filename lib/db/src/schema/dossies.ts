import { pgTable, text, serial, timestamp, jsonb, integer, real } from "drizzle-orm/pg-core";

export const dossiesTable = pgTable("dossies", {
  id: serial("id").primaryKey(),
  nomeArquivo: text("nome_arquivo").notNull(),
  titulo: text("titulo"),
  dataCopyright: text("data_copyright"),
  idioma: text("idioma"),
  status: text("status").notNull().default("pendente"),
  mensagem: text("mensagem"),
  avisos: jsonb("avisos").notNull().default([]),
  titulares: jsonb("titulares").notNull().default([]),
  errosValidacao: jsonb("erros_validacao").notNull().default([]),
  dados: jsonb("dados"),
  arquivoZip: text("arquivo_zip"),
  criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  processadoEm: timestamp("processado_em", { withTimezone: true }),
});

export type Dossie = typeof dossiesTable.$inferSelect;
