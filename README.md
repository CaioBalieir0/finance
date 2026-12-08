# Minhas finanças

Painel pessoal e local para acompanhar gastos mensais como uma planilha: cada mês tem resumo financeiro, categorias, lançamentos e gráficos. O projeto não envia dados para terceiros e não tem login, banco externo ou integração bancária.

## Stack

- Monorepo com pnpm + Turborepo.
- Frontend: React, Vite, TypeScript, Tailwind, Material UI, MUI X Charts, TanStack Query, TanStack Router e TanStack Table.
- Backend: Hono em Node.js, Drizzle ORM, PostgreSQL, Zod e Vitest.
- Contratos Zod e tipos compartilhados em `packages/contracts`.

## Rodar localmente

Requisitos: Node 22+, pnpm 9+ e Docker.

```bash
pnpm install
docker compose up -d postgres
pnpm db:migrate
pnpm dev
```

Abra `http://localhost:5173`. A API fica em `http://localhost:3333`.

Para rodar tudo em containers:

```bash
docker compose up --build
```

Nesse modo, o painel fica em `http://localhost:4173`.

## Documentação da API

Com a API em execução, acesse:

- Scalar (documentação interativa): `http://localhost:3333/api/docs`.
- Especificação OpenAPI em JSON: `http://localhost:3333/api/openapi.json`.

A especificação é gerada automaticamente a partir dos contratos Zod compartilhados e dos metadados das rotas. Ela documenta health check, listagem e consulta de meses e importação, incluindo parâmetros, exemplos e respostas de erro. O Scalar permite testar as requisições diretamente contra a API local, sem proxy externo. A importação cria ou substitui os dados do mês informado.

A interface Scalar carrega seus assets de uma CDN e precisa de acesso à internet para abrir. Isso não altera o funcionamento local do painel ou da API. A documentação e o JSON OpenAPI não exigem conexão com o PostgreSQL; consultas e importações exigem o banco. A API não tem autenticação e deve ser usada apenas no ambiente local e pessoal.

## Verificação e build

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Os testes ficam somente em `apps/api`, como definido para esta versão. Eles cobrem formatação em reais, fechamento das categorias, ocultação de `sem-categoria`, as rotas de documentação, os schemas OpenAPI e a preservação dos erros de validação da importação. Os testes não exigem PostgreSQL.

O GitHub Actions executa essas quatro verificações em pushes e pull requests, usando Node 22 e a versão do pnpm definida no `package.json`. O workflow também pode ser disparado manualmente pela aba Actions. O CI não precisa de PostgreSQL nem de secrets.

## Dados e novo mês

Um banco novo começa sem meses. Para adicionar um mês, prepare um JSON seguindo o schema de `packages/contracts/src/index.ts` e importe-o pela API.

O formato contém `id`, `label`, `currency`, `summary`, `categories`, `incomeSources` e `transactions`. `summary.expenseTotal` é o gasto real oficial e a soma das categorias precisa fechar com esse valor, com tolerância de um centavo. As fontes de entrada fecham com `summary.incomeTotal`.

A API cria ou atualiza o mês pelo `id`:

```bash
curl -X POST http://localhost:3333/api/months/import \
  -H 'content-type: application/json' \
  --data-binary @/caminho/para/seu-mes.json
```

JSON inválido ou inconsistente retorna `400` com a mensagem de validação, sem deixar a interface em branco.

## Regras financeiras

- Dinheiro guardado/aplicado não é gasto.
- Resgate de dinheiro guardado não é renda operacional nova.
- Entradas, gastos e movimentações de reserva aparecem separados.
- O controle “Incluir sem categoria” muda apenas o total exibido, não o total oficial armazenado.

## Decisões técnicas

- Escolhi Hono com `@hono/node-server` por ser um backend TypeScript pequeno e adequado para uma API local.
- Mantive o documento mensal completo em uma coluna JSONB do PostgreSQL. Para este painel pessoal isso simplifica importação e preserva exatamente os totais oficiais, sem criar tabelas relacionais que não são necessárias agora.
- Usei MUI para componentes e MUI X Charts para os três gráficos solicitados; Tailwind fica responsável pelo layout e pela linguagem visual.
- TanStack Query cuida do estado remoto, TanStack Router das duas visões do painel e TanStack Table da tabela de lançamentos.
- Não usei autenticação porque o escopo é somente local e pessoal.
- O Compose separa frontend, API e PostgreSQL. O frontend de produção é servido por Nginx.
