# Painel pessoal de finanças

## Objetivo

Construir um painel local para consultar meses financeiros, seus resumos oficiais, categorias, lançamentos e gráficos. O site não calcula o resumo oficial a partir da amostra de lançamentos: ele preserva os totais fornecidos no JSON do mês.

## Arquitetura

- Monorepo Turborepo gerenciado por pnpm.
- `apps/web`: React + Vite, Tailwind, Material UI, MUI X Charts e TanStack Query/Router/Table.
- `apps/api`: Hono em Node, Drizzle ORM com PostgreSQL, Zod e Vitest.
- `packages/contracts`: schemas Zod e tipos compartilhados entre web e API.
- PostgreSQL: uma tabela `months` com o documento mensal validado em JSONB; esta escolha mantém a importação e a evolução do formato simples para uso pessoal.

## Fluxo de dados

O banco começa sem meses. A web consulta `GET /api/months` e `GET /api/months/:id` usando TanStack Query. A API de importação `POST /api/months/import` valida um mês com o contrato compartilhado, verifica a soma das categorias e faz upsert.

## Interface

A página principal tem abas dinâmicas para todos os meses retornados pela API, resumo financeiro, tabela de categorias, lançamentos pesquisáveis e gráficos. A rota `/graficos` apresenta a mesma série comparativa com foco visual. O controle de categoria sem categoria altera somente a visualização, nunca o valor oficial armazenado.

## Validação e falhas

JSON inválido ou inconsistente retorna HTTP 400 com mensagens de validação legíveis. Falhas de banco aparecem como estado de erro da API e a web mostra uma mensagem de recuperação em vez de uma tela vazia.

## Verificação

Os testes do backend cobrem moeda, fechamento das categorias e ocultação de `sem-categoria`. O build, typecheck, lint e execução local fazem parte da entrega.
