# UBC Cadastro de Obras

## Overview

Sistema web de cadastro automático de obras musicais para associações da UBC (União Brasileira de Compositores). O usuário faz upload de ZIPs de dossiês, o sistema valida os dados e usa automação Playwright para cadastrar as obras no Portal do Associado UBC automaticamente.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)
- **Browser automation**: Playwright (Chromium)
- **File upload**: multer
- **ZIP parsing**: adm-zip
- **Frontend**: React + Vite + Tailwind CSS + shadcn/ui + Framer Motion

## Artifacts

- **`ubc-cadastro`** — React frontend at `/` — Dashboard, Upload, Fila, Histórico, Configurações
- **`api-server`** — Express backend at `/api`

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)

## Database Schema

- `credenciais` — UBC portal login (usuario, senha)
- `dossies` — uploaded dossiês with parsed metadata and status (pendente/processando/ok/erro/invalido)
- `execucoes` — execution runs history
- `logs_execucao` — per-execution log entries

## Dossiê ZIP Format

Each ZIP must contain:
- `metadata.json` — title, date, authors (CPF/%), publisher (CNPJ/%)
- Audio file: `.mp3`, `.flac`, `.ogg`, `.wav`
- Optional: `letra.*`, `partitura.*`, `contrato.*` (PDF/DOC)

## Default Rules Applied

- Genre: "Sem genero musical"
- Work type: "Obra original"
- Language: from metadata (default Português)
- AI: No
- National: Yes
- CPF class: COMPOSITOR/AUTOR
- CNPJ class: EDITOR
- Undefined publisher → GRAVAN (CNPJ 64.342.514/0001-08) as default at 25%

## Backend Modules

- `src/lib/dossie-parser.ts` — parses ZIP and validates metadata.json
- `src/lib/ubc-automation.ts` — Playwright automation for UBC portal
- `src/lib/processador.ts` — queue processing engine with SSE-ready status
- `src/routes/credenciais.ts` — credential management
- `src/routes/dossies.ts` — dossiê upload and management
- `src/routes/processamento.ts` — start/stop processing
- `src/routes/historico.ts` — execution history and dashboard summary

## Playwright

Chromium is installed at `.cache/ms-playwright/`. The automation logs in at `https://portal.ubc.org.br/` (Keycloak auth) and navigates to Cadastro Web → Composição (Obra).
