# Minhas finanças

Painel pessoal e local para acompanhar gastos mensais como uma planilha e controlar principal emprestado a pessoas: cada mês tem resumo financeiro, categorias, lançamentos e gráficos; os empréstimos têm histórico independente. O projeto não envia dados para terceiros e não tem login, banco externo ou integração bancária.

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

Nesse modo, use o endereço publicado em `docker-compose.yml`: na configuração atual, painel em `http://100.71.86.6:4173` e API em `http://100.71.86.6:3333`. O container da API executa as migrações antes de iniciar, incluindo `0001_loans.sql`; no desenvolvimento local, rode `pnpm db:migrate` antes de usar empréstimos. As migrações adicionam o ledger sem reimportar meses existentes. Preserve a configuração pessoal de rede do Compose; os endereços `localhost` deste README são do desenvolvimento fora dos containers.

## Documentação da API

Com a API em execução, acesse:

- Scalar (documentação interativa): `http://localhost:3333/api/docs`.
- Especificação OpenAPI em JSON: `http://localhost:3333/api/openapi.json`.

A especificação é gerada automaticamente a partir dos contratos Zod compartilhados e dos metadados das rotas. Ela documenta health check, listagem e consulta de meses, importação, pessoas, empréstimos, devoluções e conferências, incluindo parâmetros, schemas e respostas de erro. O Scalar permite testar as requisições diretamente contra a API configurada, sem proxy externo. A importação cria ou substitui os dados do mês informado. Em containers, use a base publicada no Compose também para `/api/docs` e `/api/openapi.json`.

A interface Scalar carrega seus assets de uma CDN e precisa de acesso à internet para abrir. Isso não altera o funcionamento local do painel ou da API. A documentação e o JSON OpenAPI não exigem conexão com o PostgreSQL; consultas de dados, importações e escritas no ledger exigem o banco. A API não tem autenticação e deve ser usada apenas em ambiente pessoal de confiança, sem exposição pública.

## Verificação e build

O Biome cuida do lint, da organização de imports e da formatação de todo o monorepo,
com configuração compartilhada em `biome.json`: indentação de 2 espaços, largura
preferencial de 100 colunas, aspas simples em JavaScript/TypeScript e ponto e vírgula.
Dependências, builds, migrações geradas e arquivos internos do OpenCode ficam fora
da verificação. A configuração também respeita o `.gitignore`.

```bash
pnpm format        # Aplica somente a formatação
pnpm format:check  # Verifica a formatação sem alterar arquivos
pnpm lint:fix      # Aplica formatação, organiza imports e faz correções seguras de lint
```

`pnpm lint` verifica lint, formatação e organização de imports sem alterar arquivos,
inclusive no CI. A checagem de tipos continua sendo responsabilidade do TypeScript.
Em editores com integração Biome, use a versão instalada no projeto e habilite a
formatação ao salvar; os comandos acima também funcionam independentemente da IDE.

As regras recomendadas estão habilitadas. O uso de `any` continua permitido, como
na configuração anterior. Alertas de elementos semânticos, foco por teclado nos
componentes e chaves por índice no painel de auditoria ficam como avisos nesta
migração, preservando os comportamentos existentes sem desativar os diagnósticos.

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

`pnpm test` executa somente 9 testes essenciais da API, em 3 arquivos: totais e validação financeira, conciliação e arredondamento em centavos, saldo de empréstimos, prevenção de pagamentos duplicados e rejeição de pagamentos acima do saldo. A suíte não exige PostgreSQL, Docker ou navegador e não acessa o banco pessoal.

O frontend não possui testes automatizados nem dependências de teste. Lint, checagem de tipos e build continuam sendo executados; os fluxos de interface devem ser conferidos manualmente. Não há testes de integração com banco: migrações, constraints e concorrência ficam fora da cobertura automatizada.

O GitHub Actions executa lint, TypeScript do frontend, testes da API e build de todos os pacotes em pushes e pull requests, usando Node 22 e a versão do pnpm definida no `package.json`. Os builds da API e dos contratos já verificam os tipos, evitando repetir essa etapa no CI. O workflow também pode ser disparado manualmente pela aba Actions. O CI não precisa de PostgreSQL nem de secrets.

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

### Banco e metadados opcionais

O exemplo completo e importável está em [`docs/month-import.example.json`](docs/month-import.example.json). Seus valores são ilustrativos, não regras de negócio:

```bash
curl -X POST http://localhost:3333/api/months/import \
  -H 'content-type: application/json' \
  --data-binary @docs/month-import.example.json
```

- Cada transação pode trazer `bankId` (identificador estável, até 120 caracteres) e `bankLabel` (nome de exibição, até 200 caracteres), sempre juntos. Payloads antigos podem omitir ambos ou enviar ambos como `null`; GET e POST retornam `null` nesses casos e a interface exibe “Não informado”. Não se deduz banco pela descrição.
- O mesmo `bankId` precisa usar o mesmo nome nas transações e fontes do mês. Reutilize IDs e nomes entre os meses para manter os filtros consistentes.
- `importMetadata` é opcional e aceita `null`. `detailCoverage` pode ser `complete` ou `partial`; quando ausente, a cobertura é desconhecida. Esse campo descreve a cobertura declarada, não garante a completude.
- `sources` lista até 1.000 arquivos/bancos considerados: `fileName` opcional (até 500 caracteres), `bankId` e `bankLabel` opcionais, mas juntos quando presentes. Arquivos sem banco também são aceitos. Informe apenas o nome do arquivo, sem caminhos locais, credenciais ou números de conta.
- `ignoredTransfers` lista até 10.000 transferências internas previamente excluídas do resumo e das transações: `amount` não negativo, `date` opcional (`YYYY-MM-DD`), `description` opcional (até 2.000 caracteres), `fromBankId` e `toBankId` opcionais. Cada item representa uma transferência, não suas duas pontas. Essas informações são declaradas pelo importador, não deduzidas pelo servidor.
- A importação continua substituindo o documento inteiro pelo ID do mês, não mesclando dados de bancos. Envie todos os bancos do mês no mesmo JSON. Omitir metadados em uma reimportação limpa os metadados anteriores. Omitir banco não reaproveita a origem da versão anterior.

### Auditoria somente leitura

O servidor calcula `audit` em cada GET e na resposta do POST, inclusive para meses antigos. Não é necessário enviar esse objeto; se enviado, é ignorado e recalculado. Não se persistem resultados declarados pelo cliente, nem um histórico de cada reimportação. Os metadados de origem ficam armazenados com o mês. A auditoria confere o documento importado original, não a projeção que acrescenta movimentos do ledger na interface; lançamentos vinculados por `loanMovementId` continuam incluídos normalmente nos totais importados.

- Compara gastos com a soma das categorias, renda com a soma das fontes, guardado líquido com aplicações menos resgates e totais do extrato com operações mais aplicações/resgates e os campos opcionais de empréstimos.
- Soma separadamente transações `income`, `expense`, `saving` e `redemption`, usando magnitudes positivas, e compara com os totais oficiais correspondentes. Confere também os gastos detalhados de cada categoria e as entradas de cada fonte. Aplicações nunca entram no gasto operacional e resgates nunca entram na renda operacional.
- Arredonda cada valor para centavos, com meio centavo afastado de zero, antes de somar. Cada conferência traz `expected`, `actual` e `difference` em reais: **diferença = apurado menos esperado**. Não altera os valores originais importados.
- Conta todos os lançamentos com `categoryId: "sem-categoria"`, com total absoluto e total com sinal. Essa categoria precisa estar cadastrada no documento quando referenciada, como já exigido pelos payloads antigos.
- Sinaliza possíveis duplicados pela combinação de data, descrição normalizada (caixa/espaços/Unicode), valor com sinal em centavos, tipo, categoria e ID do banco. Os índices são os da lista original, iniciando em zero. É uma heurística: compras legítimas iguais podem ser sinalizadas e duplicados com descrições/categorias diferentes podem não ser encontrados. Nenhum item é excluído ou mesclado.
- Emite avisos para cobertura parcial/desconhecida, banco desconhecido, datas fora do mês, sem categoria e possíveis duplicados. `status` é `divergences` se qualquer diferença for diferente de zero, senão `warnings` se houver avisos, senão `ok`.
- As validações anteriores continuam retornando `400` para resumos/categorias/fontes inconsistentes (tolerância histórica de um centavo), datas impossíveis, referências inválidas e sinais errados. Diferenças entre resumo e detalhamento continuam aceitas, agora com auditoria explícita, pois documentos antigos podem conter apenas amostras. A auditoria pode mostrar uma diferença de um centavo aceita pela tolerância histórica.
- Transferências ignoradas e arquivos/bancos declarados são mostrados sem modificar os totais. O servidor não lê os extratos originais, não confirma que todos os arquivos foram enviados e não identifica automaticamente transferências entre contas. O ledger de empréstimos continua independente do mês.

### Migração dos metadados

A migração aditiva `apps/api/drizzle/0003_month_import_metadata.sql` acrescenta apenas `months.import_metadata JSONB` anulável, depois da migração `0002` de unicidade de pessoas. Os bancos das transações ficam no JSONB já existente, sem tabela nova, backfill destrutivo ou banco inventado para dados antigos. Aplique as migrações com `pnpm db:migrate` antes de executar esta versão da API; o comando também aplica migrações pendentes anteriores.

O projeto não tem executor de migrações `down`. Para reversão, faça backup/exportação dos metadados e reverta primeiro a aplicação; gere uma nova migração corretiva com Drizzle removendo a coluna (`ALTER TABLE "months" DROP COLUMN "import_metadata";`), mantendo journal e snapshots coerentes. Isso remove os metadados, mas não os resumos nem o JSON de transações. Não altere manualmente migrações já aplicadas ou o journal do banco. Nenhuma migração é aplicada automaticamente pela importação.

## Regras financeiras

- Dinheiro guardado/aplicado não é gasto.
- Resgate de dinheiro guardado não é renda operacional nova.
- Entradas, gastos e movimentações de reserva aparecem separados.
- A seleção de categoria filtra apenas os lançamentos, sem alterar os totais oficiais armazenados.

## Empréstimos

Acesse `/emprestimos`, mesmo sem meses importados. A tela cadastra pessoas e empréstimos, registra devoluções parciais por Pix, transferência, dinheiro ou outro meio, e mostra histórico e saldo por pessoa entre meses. Os formulários exigem confirmação explícita da finalidade e do recebimento. Antes de conferir saldo em aberto, verifique pagamentos fora do extrato, inclusive dinheiro; ausência de crédito não prova falta de pagamento. Datas desconhecidas exigem esclarecimento, não uma data inventada para salvar.

O ledger persiste em `people`, `loans` e `loan_repayments`, separado do JSONB mensal. Ele trata somente de principal concedido a terceiros, não de crédito tomado pelo usuário, juros automáticos ou perdão/ajuste de dívida. Nomes de pessoas são únicos, ignorando maiúsculas/minúsculas e espaços extras. Essa regra é garantida por índice único no PostgreSQL, inclusive em cadastros simultâneos. UUIDs continuam internos e não aparecem nos textos ou rótulos acessíveis da interface. A migração de unicidade não mescla nem exclui pessoas: se houver duplicatas preexistentes, resolva a identidade antes de aplicá-la.

O painel compõe os meses em memória a partir dos documentos importados e do ledger: principal emprestado é **gasto no mês de `lentOn`**, na categoria **Empréstimos concedidos**; cada devolução é **ganho no mês de `paidOn`**, na fonte **Devoluções de empréstimos**, inclusive dinheiro. Meses que tenham somente empréstimos ou devoluções também aparecem. Resumos, tabelas, gráficos e exportações usam a mesma composição. Não são gravadas cópias nos meses, e reimportar um extrato não apaga o ledger. Os totais bancários `statement*` permanecem os do extrato, sem inventar crédito bancário para dinheiro recebido em espécie. O mês composto é uma projeção para consulta, não um payload para reimportação.

| Método e rota                      | Payload ou resposta                                                                                                                   |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/loans`                   | `{ people, loans }`, histórico completo                                                                                               |
| `GET /api/loans/:id`               | `{ loan }`, incluindo devoluções, `repaidCents`, `remainingCents` e `confirmedOn`                                                     |
| `POST /api/people`                 | `{ id, name }`; retorna `{ person }`                                                                                                  |
| `POST /api/loans`                  | `{ id, personId, principalCents, lentOn, purposeConfirmed: true }`; opcionais `dueOn`, `description`, `sourceKey`; retorna `{ loan }` |
| `POST /api/loans/:id/repayments`   | `{ id, amountCents, paidOn, method, receivedConfirmed: true }`; opcionais `note`, `sourceKey`; retorna `{ loan }`                     |
| `POST /api/loans/:id/confirmation` | `{ confirmedOn, repaidCents }`; retorna `{ loan }`                                                                                    |

IDs são UUIDs estáveis do cliente; escritas usam JSON estrito. Campos `*Cents` são centavos inteiros até `2147483647`, com principal/devolução positivos e saldos/snapshot não negativos. Datas reais usam `YYYY-MM-DD`; vencimento e pagamento não podem anteceder o empréstimo. `method` aceita `pix`, `transfer`, `cash`, `other`; as duas confirmações booleanas exigem o literal `true`.

Criação ou nova conferência retorna `201`; replay idêntico retorna `200`. Mesmo UUID com dados diferentes, ou `sourceKey` já usado com outro UUID, retorna `409`, sem merge. `sourceKey` é opcional, não vazio e único por tipo de registro (devoluções têm unicidade entre todos os empréstimos). Quando conhecida, compartilhe a proveniência banco/conta/ID original com a memória de reconciliação mensal, sem adivinhar identificadores. Omissão de `description`/`note` equivale a texto vazio; `dueOn`/`sourceKey` omitidos retornam `null`. Após resposta incerta, consulte o remoto antes de retry intencional e preserve UUID/payload; não gere outro ID para contornar conflito.

A conferência exige exatamente o snapshot `repaidCents` revisado pelo usuário (`409` se mudou) e data que cubra empréstimo e todos os pagamentos, sem ser futura. Tela e API usam `America/Sao_Paulo` (horário de Brasília) como calendário de referência. Um novo pagamento limpa `confirmedOn`; conferência não presume ausência de pagamentos após essa data. Sobrepagamento retorna `409`, dados/datas inválidos `400`, pessoa ou empréstimo inexistente `404`.

No resumo mensal, `loansLentTotal` e `loanRepaymentsTotal` são opcionais e usam **reais BRL**, como os demais totais do mês, não centavos. Incluem somente principal bancário do recorte:

```text
statementIncomeTotal = incomeTotal + savedRedeemed + (loanRepaymentsTotal ?? 0)
statementExpenseTotal = expenseTotal + savedApplied + (loansLentTotal ?? 0)
```

Ausência dos opcionais vale zero e preserva JSONs antigos. Esses agregados são o formato legado para principal bancário separado dos gastos/ganhos do documento importado; a composição também os apresenta como gastos/ganhos. Dinheiro em espécie reduz a dívida e entra nos ganhos do painel, mas nunca cria fluxo bancário no documento importado.

Quando um empréstimo ou devolução já estiver contabilizado em `expenseTotal`/`incomeTotal` do extrato importado, o lançamento `expense`/`income` correspondente pode conter `loanMovementId`: UUID do **empréstimo** na saída ou UUID da **devolução** na entrada. Esse vínculo explícito impede uma segunda soma pelo ledger. Não use o UUID da pessoa nem `sourceKey` como substituto. Data, tipo e valor devem corresponder exatamente, e o vínculo não pode se repetir. Sem vínculo, coincidências de data/valor/nome não autorizam deduplicação automática. Para novas importações bancárias, prefira esse detalhamento vinculado, já incluído nas categorias/fontes e nos totais oficiais, sem somar o mesmo valor novamente nos agregados legados. Se houver principal bancário nos agregados legados e também movimentos não vinculados no ledger para o mesmo mês, a tela pede conciliação em vez de adivinhar a sobreposição. A API de meses continua retornando os documentos importados, não a projeção do painel.

## Consulta na interface

- As visões mensais fazem apenas GET. Busca, período inclusivo, tipo, categoria e ordenação são estados locais, sem escrita. A tela `/emprestimos` também faz POST nas rotas do ledger descritas acima.
- “Todos os meses” soma os resumos e categorias compostos a partir dos extratos e empréstimos. As médias usam a quantidade de meses disponíveis, inclusive meses sem extrato ou sem lançamentos detalhados.
- Todos os lançamentos recebidos aparecem sem paginação, com contagem e total filtrado com sinal. Esse total pode diferir dos resumos oficiais quando o detalhamento é uma amostra.
- Clique na tabela de categorias ou nas barras para filtrar os detalhes. “Sem categoria” mostra quantidade e total dos lançamentos recebidos nessa categoria.
- Trocar o mês limpa os filtros; limpar a categoria preserva os demais filtros. A evolução compara todos os meses disponíveis, independentemente do filtro dos detalhes.
- Tabelas, abas e gráficos usam rolagem controlada em telas pequenas. Os eixos monetários são abreviados; tooltips e a tabela de evolução preservam valores completos. Não há gráfico de pizza/rosca.
- As tabelas de lançamentos, categorias e comparativo mensal têm ícones para baixar Excel (.xlsx), PDF e CSV. A exportação ocorre no navegador, sem envio a terceiros, e usa as mesmas linhas e a mesma ordem da tabela, respeitando os filtros aplicáveis. Excel preserva valores numéricos; CSV usa UTF-8, ponto e vírgula e vírgula decimal. Tabelas vazias ficam com os downloads desabilitados.
- O banco aparece na tabela e nas exportações de lançamentos. O filtro lista somente bancos presentes nas transações do período, com “Todos os bancos” e “Não informado” quando necessário. Combina com categoria, busca, tipo, datas e ordenação; o subtotal é explicitamente filtrado e os cartões mensais não mudam.
- “Baixar JSON”, junto à seleção do período, exporta o documento importado completo como `financas-YYYY-MM.json`, diretamente compatível com o POST. Em “Todos os meses”, exporta `financas-todos-os-meses.json` com `{ "months": [...] }`; para reimportar esse arquivo, envie cada documento separadamente ao POST. O JSON usa indentação de dois espaços e preserva resumo, categorias, fontes, transações, banco, `loanMovementId`, metadados e auditoria. Não exporta a projeção do ledger nem movimentos virtuais: em meses existentes apenas no ledger, o download fica desabilitado. Filtros da tabela não afetam o JSON. Apenas campos financeiros/proveniência conhecidos são exportados, sem propriedades internas do banco/interface ou credenciais.

## Decisões técnicas

- Escolhi Hono com `@hono/node-server` por ser um backend TypeScript pequeno e adequado para uma API local.
- Mantive o documento mensal completo em uma coluna JSONB do PostgreSQL. Para este painel pessoal isso simplifica importação e preserva exatamente os totais oficiais. O ledger de empréstimos usa três tabelas relacionais independentes para pessoas, principal e devoluções.
- Usei MUI para componentes e MUI X Charts para barras e evolução; Tailwind fica responsável pelo layout e pela linguagem visual.
- TanStack Query cuida do estado remoto, TanStack Router das visões de resumo, gráficos e empréstimos e TanStack Table da tabela de lançamentos.
- Não usei autenticação porque o escopo é somente local e pessoal.
- O Compose separa frontend, API e PostgreSQL. O frontend de produção é servido por Nginx.
