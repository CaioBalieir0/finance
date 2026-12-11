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

## Logs da API

A API usa Pino com middleware proprio do Hono e emite logs JSON na saida padrao,
sem arquivos locais ou envio a terceiros. Para acompanhar no Docker:

```bash
docker compose logs -f api
```

Em desenvolvimento, `pnpm dev` (ou `pnpm --filter @finance/api dev`) formata a
saida com `pino-pretty`: cores por nivel, data/hora local legivel e campos da
requisicao organizados. O formatador e uma dependencia somente de desenvolvimento
e e ativado pelo script `dev`, sem configuracao adicional. `start`, migracoes e
Docker continuam emitindo JSON, sem cores; as protecoes de dados sao as mesmas.

Cada requisicao gera uma entrada com `requestId`, `method`, `route`, `status` e
`durationMs`. O ID e gerado pelo servidor e devolvido no header `X-Request-Id`.
Respostas 2xx/3xx usam `info`, 4xx usam `warn` e 5xx usam `error`. Erros inesperados
incluem os frames da stack na mesma entrada, sem duplicar o log. Inicializacao,
falhas do servidor e resultado das migracoes tambem sao registrados.

Bodies, query strings, headers e valores dos parametros de rota nao sao registrados.
Rotas desconhecidas aparecem como `unmatched`. Mensagens brutas, causas e detalhes
de erros sao omitidos porque podem conter SQL, credenciais e dados financeiros;
os frames da stack permanecem disponiveis para diagnostico.

O nivel padrao e `info`. Configure `LOG_LEVEL` no ambiente local ou no `.env` lido
pelo Docker Compose (`trace`, `debug`, `info`, `warn`, `error`, `fatal` ou `silent`).
Depois de alterar o nivel, recrie o container da API com `docker compose up -d api`.
Nao ha alteracoes no logging do frontend.

## Documentação da API

Com a API em execução, acesse:

- Scalar (documentação interativa): `http://localhost:3333/api/docs`.
- Especificação OpenAPI em JSON: `http://localhost:3333/api/openapi.json`.

A especificação é gerada automaticamente a partir dos contratos Zod compartilhados e dos metadados das rotas. Ela documenta health check, listagem e consulta de meses, importação, pessoas, empréstimos, devoluções e conferências, incluindo parâmetros, schemas e respostas de erro. O Scalar permite testar as requisições diretamente contra a API configurada, sem proxy externo. A importação acrescenta lotes ao mês sem substituir seu conteúdo. Em containers, use a base publicada no Compose também para `/api/docs` e `/api/openapi.json`.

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

`pnpm test` executa os testes essenciais da API e os testes de importação incremental: contratos, conciliação, centavos, empréstimos, sobreposição de extratos, reenvio idempotente e conflitos. Por padrão, não exige PostgreSQL, Docker ou navegador e não acessa o banco pessoal.

Os testes `month-imports.integration.test.ts` usam PostgreSQL real quando `MONTH_IMPORT_TEST_DATABASE_URL` está definida. Use exclusivamente um banco descartável cujo nome termine em `_test`: a suíte aplica as migrações e limpa `months` e `month_imports` entre testes. Cobre concorrência, constraints, rollback e reenvio pela rota HTTP. Nunca aponte essa variável para o banco pessoal.

```bash
MONTH_IMPORT_TEST_DATABASE_URL=postgres://usuario:senha@localhost:5432/finance_import_test pnpm test
```

O frontend não possui suíte própria de testes nem dependências de teste. Lint, checagem de tipos e build continuam sendo executados; os fluxos de interface devem ser conferidos manualmente.

O GitHub Actions executa lint, TypeScript do frontend, testes da API e build de todos os pacotes em pushes e pull requests, usando Node 22 e a versão do pnpm definida no `package.json`. Os builds da API e dos contratos já verificam os tipos, evitando repetir essa etapa no CI. O workflow também pode ser disparado manualmente pela aba Actions. O CI cria um serviço PostgreSQL descartável para os testes de integração, sem secrets ou acesso ao banco pessoal.

## Dados e novo mês

Um banco novo começa sem meses. Para adicionar dados, prepare um lote seguindo `monthBatchImportSchema` em `packages/contracts/src/index.ts` e importe-o pela API. É possível enviar vários lotes do mesmo banco e mês, inclusive com períodos sobrepostos.

O formato contém `importId` (UUID estável do lote), `id` (mês `YYYY-MM`), `label`, `currency`, `summary`, `categories`, `incomeSources`, `transactions` e `importMetadata.detailCoverage: "complete"`. Resumo e categorias descrevem **somente os movimentos enviados nesse lote**, não o mês acumulado. Todos os tipos precisam estar detalhados e fechar exatamente em centavos com o resumo, categorias e fontes. Valores em BRL têm no máximo duas casas decimais. Um lote pode ser apenas uma parte do mês, mas não pode conter apenas uma amostra dos valores do seu próprio resumo.

A API acrescenta os movimentos novos ao mês pelo `id`, sem apagar os anteriores:

```bash
curl -X POST http://localhost:3333/api/months/import \
  -H 'content-type: application/json' \
  --data-binary @/caminho/para/seu-mes.json
```

JSON inválido ou inconsistente retorna `400` com a mensagem de validação, sem deixar a interface em branco.

### Lotes e idempotência

Para importações assistidas por agente, a skill
[`financas-importacao-mensal`](.opencode/skills/financas-importacao-mensal/SKILL.md)
orienta leitura de CSV, PDF, planilhas, imagens e outros formatos legíveis,
esclarecimento de dúvidas, montagem do JSON, prevenção de duplicações e confirmação
da prévia antes de qualquer POST. Empréstimos são tratados como complemento.

- Gere um UUID `importId` por lote e preserve-o em reenvios. Mesmo UUID e conteúdo validado retornam `200`, `imported: false`, `addedTransactions: 0` e o mês atual, mesmo que outros lotes já tenham sido importados. A ordem das propriedades JSON não importa; a ordem dos arrays importa.
- Novo lote aceito retorna `201`, `imported: true`, `importId`, `addedTransactions`, `duplicateTransactions` e `month` consolidado. Um lote pode ser novo e conter apenas movimentos já conhecidos: é registrado, mas não soma valores novamente.
- O mesmo `importId` com conteúdo diferente retorna `409`. Não gere outro UUID para contornar conflito nem tente corrigir uma importação reenviando dados alterados. Esta rota não oferece substituição ou edição de movimentos existentes.
- Cada lançamento exige `bankId`, `bankLabel` e `accountId`: use um apelido opaco e estável para a conta, nunca o número real. `sourceId` é opcional e deve ser o identificador original do movimento bancário, não um hash inventado de data/valor/descrição nem o número da linha no arquivo.
- A identidade confiável é `bankId + accountId + sourceId`. Movimentos já recebidos com essa identidade e os mesmos dados não entram novamente nos totais. Dados financeiros, classificação ou vínculo de empréstimo diferentes para a mesma identidade retornam `409`. Duas compras iguais com IDs originais diferentes são preservadas.
- Sem ID original em qualquer lado, uma coincidência de data, descrição normalizada, valor e tipo com origem compatível retorna `409` para conciliação. Identidade repetida dentro do próprio lote também é rejeitada. Nada é removido por heurística; se o banco não fornece ID, prepare lotes sem sobreposição ambígua.
- A gravação do mês e do lote ocorre na mesma transação, com trava por mês inclusive antes de sua criação. Importações simultâneas não perdem dados; conflitos e falhas não persistem parte do lote. Após timeout, reenvie somente o mesmo UUID e payload aprovado; a proteção idempotente também vale sob concorrência.
- Meses antigos continuam disponíveis no GET. Um mês incompleto, divergente ou com principal nos agregados legados retorna `409` ao tentar acrescentar dados; primeiro será necessária conciliação explícita. A migração não inventa identidades nem reconstrói lançamentos ausentes. Não existe nesta rota um mecanismo para substituir esse documento antigo.
- `income` deve referenciar uma fonte, e `expense` uma categoria. Datas devem pertencer ao mês. `loansLentTotal` e `loanRepaymentsTotal` não podem ser diferentes de zero em lotes novos: detalhe o principal como `expense`/`income` vinculado ao ledger, sem duplicá-lo nos agregados. `savedNet` é aplicações menos resgates e pode ser negativo quando os resgates superam as aplicações, tanto no lote quanto no mês consolidado. `savedApplied` e `savedRedeemed` continuam não negativos; resgate não vira renda operacional.

### Banco e metadados

O exemplo completo e importável está em [`docs/month-import.example.json`](docs/month-import.example.json). Seus valores são ilustrativos, não regras de negócio:

```bash
curl -X POST http://localhost:3333/api/months/import \
  -H 'content-type: application/json' \
  --data-binary @docs/month-import.example.json
```

- Novos lotes exigem banco e conta por transação. `bankId` tem até 120 caracteres; `bankLabel`, `accountId` e `sourceId`, até 200. Dados antigos ainda podem omitir banco e conta; o GET devolve bancos desconhecidos como `null`, e a interface exibe “Não informado”. Não se deduz banco pela descrição.
- O mesmo `bankId` precisa usar o mesmo nome nas transações e fontes do mês. Reutilize IDs e nomes entre os meses para manter os filtros consistentes.
- Novos lotes exigem `importMetadata.detailCoverage: "complete"`, indicando cobertura completa dos valores do lote, não que todos os extratos do mês já foram enviados. Nos documentos antigos, cobertura parcial ou desconhecida continua disponível para consulta.
- `sources` lista até 1.000 arquivos/bancos considerados: `fileName` opcional (até 500 caracteres), `bankId` e `bankLabel` opcionais, mas juntos quando presentes. Arquivos sem banco também são aceitos. Informe apenas o nome do arquivo, sem caminhos locais, credenciais ou números de conta.
- `ignoredTransfers` lista até 10.000 transferências internas previamente excluídas do resumo e das transações: `amount` não negativo, `date` opcional (`YYYY-MM-DD`), `description` opcional (até 2.000 caracteres), `fromBankId` e `toBankId` opcionais. Cada item representa uma transferência, não suas duas pontas. Essas informações são declaradas pelo importador, não deduzidas pelo servidor.
- Metadados de lotes novos são acumulados sem apagar os anteriores. `sources` e `ignoredTransfers` são declarações do importador: entradas iguais vindas de lotes distintos podem aparecer mais de uma vez, mas nunca alteram os totais financeiros. Os limites também valem para o documento consolidado; excedê-los retorna `409`. Reenvio do mesmo lote não repete metadados.

### Auditoria somente leitura

O servidor calcula `audit` em cada GET e na resposta do POST, inclusive para meses antigos. Não é necessário enviar esse objeto; se enviado, é ignorado e recalculado. O resultado da auditoria não é persistido; os lotes aceitos ficam registrados separadamente em `month_imports`, com UUID, fingerprint e payload validado. Os metadados de origem ficam armazenados com o mês. A auditoria confere o documento importado consolidado, não a projeção que acrescenta movimentos do ledger na interface; lançamentos vinculados por `loanMovementId` continuam incluídos normalmente nos totais importados.

- Compara gastos com a soma das categorias, renda com a soma das fontes, guardado líquido com aplicações menos resgates e totais do extrato com operações mais aplicações/resgates e os campos opcionais de empréstimos.
- Soma separadamente transações `income`, `expense`, `saving` e `redemption`, usando magnitudes positivas, e compara com os totais oficiais correspondentes. Confere também os gastos detalhados de cada categoria e as entradas de cada fonte. Aplicações nunca entram no gasto operacional e resgates nunca entram na renda operacional.
- Arredonda cada valor para centavos, com meio centavo afastado de zero, antes de somar. Cada conferência traz `expected`, `actual` e `difference` em reais: **diferença = apurado menos esperado**. Não altera os valores originais importados.
- Conta todos os lançamentos com `categoryId: "sem-categoria"`, com total absoluto e total com sinal. Essa categoria precisa estar cadastrada no documento quando referenciada, como já exigido pelos payloads antigos.
- Sinaliza possíveis duplicados pela combinação de data, descrição normalizada (caixa/espaços/Unicode), valor com sinal em centavos, tipo, categoria e ID do banco. Os índices são os da lista original, iniciando em zero. É uma heurística: compras legítimas iguais podem ser sinalizadas e duplicados com descrições/categorias diferentes podem não ser encontrados. Nenhum item é excluído ou mesclado.
- Emite avisos para cobertura parcial/desconhecida, banco desconhecido, datas fora do mês, sem categoria e possíveis duplicados. `status` é `divergences` se qualquer diferença for diferente de zero, senão `warnings` se houver avisos, senão `ok`.
- O GET mantém a compatibilidade com documentos históricos e sua tolerância de um centavo no resumo. A auditoria pode mostrar divergências desses documentos. O POST incremental é mais estrito: aceita somente lotes completamente detalhados e conciliados exatamente em centavos; não aceita diferenças entre resumo e detalhamento.
- Transferências ignoradas e arquivos/bancos declarados são mostrados sem modificar os totais. O servidor não lê os extratos originais, não confirma que todos os arquivos foram enviados e não identifica automaticamente transferências entre contas. O ledger de empréstimos continua independente do mês.

### Migrações

A migração aditiva `apps/api/drizzle/0003_month_import_metadata.sql` acrescenta apenas `months.import_metadata JSONB` anulável, depois da migração `0002` de unicidade de pessoas. Os bancos das transações ficam no JSONB já existente, sem tabela nova, backfill destrutivo ou banco inventado para dados antigos. Aplique as migrações com `pnpm db:migrate` antes de executar esta versão da API; o comando também aplica migrações pendentes anteriores.

A migração `0004_month_import_batches.sql` cria `month_imports` com chave UUID, referência ao mês, fingerprint, payload JSONB e data de aceitação. Não altera os meses existentes nem o ledger. A nova versão do POST exige `importId` e os campos de proveniência descritos acima; clientes antigos precisam se adaptar. Os GETs permanecem compatíveis. Nenhuma migração é aplicada automaticamente pela importação.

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
- “Baixar JSON”, junto à seleção do período, exporta o documento consolidado como `financas-YYYY-MM.json`. Em “Todos os meses”, exporta `financas-todos-os-meses.json` com `{ "months": [...] }`. É uma exportação para consulta/backup, não um lote de importação: não contém `importId` nem substitui o histórico de lotes. Não a envie diretamente ao POST, especialmente com dados legados incompletos. O JSON usa indentação de dois espaços e preserva resumo, categorias, fontes, transações, banco, `accountId`, `sourceId`, `loanMovementId`, metadados e auditoria. Não exporta a projeção do ledger nem movimentos virtuais: em meses existentes apenas no ledger, o download fica desabilitado. Filtros da tabela não afetam o JSON. Apenas campos financeiros/proveniência conhecidos são exportados, sem propriedades internas do banco/interface ou credenciais.

## Decisões técnicas

- Escolhi Hono com `@hono/node-server` por ser um backend TypeScript pequeno e adequado para uma API local.
- Mantive o documento mensal completo em uma coluna JSONB do PostgreSQL. Para este painel pessoal isso simplifica importação e preserva exatamente os totais oficiais. O ledger de empréstimos usa três tabelas relacionais independentes para pessoas, principal e devoluções.
- Usei MUI para componentes e MUI X Charts para barras e evolução; Tailwind fica responsável pelo layout e pela linguagem visual.
- TanStack Query cuida do estado remoto, TanStack Router das visões de resumo, gráficos e empréstimos e TanStack Table da tabela de lançamentos.
- Não usei autenticação porque o escopo é somente local e pessoal.
- O Compose separa frontend, API e PostgreSQL. O frontend de produção é servido por Nginx.
