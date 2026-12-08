# Finance Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Entregar um painel local de finanças com dados mensais JSON validados, API Hono/PostgreSQL e interface React responsiva.

**Architecture:** Monorepo Turborepo com `apps/api`, `apps/web` e os pacotes compartilhados `contracts` e `data`. O backend persiste o documento mensal inteiro em JSONB após validação Zod; a web usa TanStack Query para buscar dados e MUI X Charts para visualização.

**Tech Stack:** pnpm, TypeScript, React, Vite, Tailwind, Material UI, MUI X Charts, TanStack Query/Router/Table, Hono, Drizzle ORM, PostgreSQL, Zod e Vitest.

---

### Task 1: Workspace e contrato de dados

- [ ] Criar configuração raiz do pnpm/Turborepo, TypeScript e lint.
- [ ] Criar schemas Zod compartilhados para mês, resumo, categorias, fontes e lançamentos.
- [ ] Adicionar JSON de setembro de 2026 com os valores oficiais e amostra indicada.

### Task 2: Persistência e API

- [ ] Criar schema Drizzle, migração inicial e conexão PostgreSQL.
- [ ] Criar rotas Hono de health, listagem, detalhe e importação com respostas de erro claras.
- [ ] Cobrir regras financeiras e importação com Vitest.

### Task 3: Aplicação web

- [ ] Criar shell Vite, tema Material UI e integração TanStack Query/Router.
- [ ] Criar resumo, abas dinâmicas, categorias, lançamentos e gráficos responsivos.
- [ ] Criar estados de loading, vazio e erro.

### Task 4: Empacotamento e verificação

- [ ] Adicionar Dockerfiles e Compose para web, API e PostgreSQL.
- [ ] Documentar instalação, dados, importação e decisões no README.
- [ ] Executar instalação, lint, typecheck, testes, build e smoke test HTTP.
