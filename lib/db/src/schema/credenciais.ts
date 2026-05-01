import { pgTable, text, serial, timestamp } from "drizzle-orm/pg-core";

export const credenciaisTable = pgTable("credenciais", {
  id: serial("id").primaryKey(),
  usuario: text("usuario").notNull(),
  senha: text("senha").notNull(),
  criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export type Credenciais = typeof credenciaisTable.$inferSelect;
