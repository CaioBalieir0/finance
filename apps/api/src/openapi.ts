import {
  type Month,
  monthBatchImportSchema,
  monthImportResponseSchema,
  monthSchema,
} from '@finance/contracts';
import { describeRoute, resolver } from 'hono-openapi';
import { z } from 'zod';
import { auditedMonth } from './finance';

const messageSchema = z.object({ message: z.string() });
const validationErrorSchema = z.object({
  success: z.literal(false),
  error: z.object({
    name: z.literal('ZodError'),
    issues: z.array(
      z
        .object({
          code: z.string(),
          path: z.array(z.union([z.string(), z.number()])),
          message: z.string(),
        })
        .passthrough(),
    ),
  }),
});
const serverError = {
  description: 'Nao foi possivel acessar os dados financeiros.',
  content: { 'application/json': { schema: resolver(messageSchema) } },
};

const monthExample: Month = {
  id: '2026-01',
  label: 'Janeiro de 2026',
  currency: 'BRL',
  summary: {
    incomeTotal: 1050,
    expenseTotal: 225,
    savedApplied: 100,
    savedRedeemed: 0,
    savedNet: 100,
    statementIncomeTotal: 1000,
    statementExpenseTotal: 300,
  },
  categories: [{ id: 'alimentacao', label: 'Alimentacao', total: 225 }],
  incomeSources: [{ id: 'salario', label: 'Salario', total: 1050 }],
  transactions: [
    {
      date: '2026-01-05',
      description: 'Salario',
      categoryId: 'salario',
      type: 'income',
      amount: 1000,
      bankId: 'banco-exemplo',
      bankLabel: 'Banco exemplo',
      accountId: 'conta-principal',
      sourceId: 'salario-1',
    },
    {
      date: '2026-01-10',
      description: 'Mercado',
      paymentMethod: 'pix',
      note: 'Pão, leite',
      categoryId: 'alimentacao',
      type: 'expense',
      amount: -200,
      bankId: 'banco-exemplo',
      bankLabel: 'Banco exemplo',
      accountId: 'conta-principal',
      sourceId: 'compra-1',
    },
    {
      date: '2026-01-11',
      description: 'Aplicacao',
      categoryId: 'alimentacao',
      type: 'saving',
      amount: -100,
      bankId: 'banco-exemplo',
      bankLabel: 'Banco exemplo',
      accountId: 'conta-principal',
      sourceId: 'aplicacao-1',
    },
    {
      date: '2026-01-12',
      description: 'Lanche em dinheiro',
      paymentMethod: 'cash',
      categoryId: 'alimentacao',
      type: 'expense',
      amount: -25,
      origin: 'cash',
      cashMovementId: '00000000-0000-4000-8000-000000000002',
    },
    {
      date: '2026-01-13',
      description: 'Trabalho recebido em dinheiro',
      categoryId: 'salario',
      type: 'income',
      amount: 50,
      origin: 'cash',
      cashMovementId: '00000000-0000-4000-8000-000000000003',
    },
  ],
  importMetadata: {
    detailCoverage: 'complete',
    sources: [{ fileName: 'extrato.csv', bankId: 'banco-exemplo', bankLabel: 'Banco exemplo' }],
    ignoredTransfers: [
      {
        date: '2026-01-12',
        description: 'Transferencia entre contas proprias',
        amount: 50,
        fromBankId: 'banco-exemplo',
        toBankId: 'outro-banco',
      },
    ],
  },
};
const monthOutputExample = auditedMonth(monthExample);

export const healthDocumentation = describeRoute({
  operationId: 'getHealth',
  tags: ['Sistema'],
  summary: 'Verificar se a API esta ativa',
  responses: {
    200: {
      description: 'API ativa; nao verifica a conexao com o banco.',
      content: { 'application/json': { schema: resolver(z.object({ status: z.literal('ok') })) } },
    },
  },
});

export const listMonthsDocumentation = describeRoute({
  operationId: 'listMonths',
  tags: ['Meses'],
  summary: 'Listar meses',
  description:
    'Retorna os documentos mensais completos em ordem decrescente de ID, com auditoria recalculada e bancos desconhecidos nulos, inclusive para dados legados.',
  responses: {
    200: {
      description: 'Meses cadastrados; a lista pode estar vazia.',
      content: {
        'application/json': { schema: resolver(z.object({ months: z.array(monthSchema) })) },
      },
    },
    500: serverError,
  },
});

export const getMonthDocumentation = describeRoute({
  operationId: 'getMonth',
  tags: ['Meses'],
  summary: 'Consultar um mes',
  parameters: [
    {
      name: 'id',
      in: 'path',
      required: true,
      description: 'Identificador do mes cadastrado, no formato YYYY-MM.',
      schema: { type: 'string' },
      example: '2026-01',
    },
  ],
  responses: {
    200: {
      description: 'Documento mensal completo.',
      content: {
        'application/json': { schema: resolver(monthSchema), example: monthOutputExample },
      },
    },
    404: {
      description: 'Mes nao encontrado.',
      content: {
        'application/json': {
          schema: resolver(messageSchema),
          example: { message: 'Mês não encontrado.' },
        },
      },
    },
    500: serverError,
  },
});

export const importMonthDocumentation = describeRoute({
  operationId: 'importMonth',
  tags: ['Meses'],
  summary: 'Acrescentar um lote ao mes sem substituir os dados existentes',
  description: [
    'Cada lançamento pode incluir paymentMethod (card, pix ou cash) e note (observação livre, separada da descrição original). Omita o método se desconhecido. Para cash, use origin: "cash" e cashMovementId. Mudanças nesses campos para a mesma identidade não atualizam o lançamento; retornam 409.',
    'importId UUID e obrigatorio e identifica o lote globalmente. Novo lote retorna 201 com imported=true. Reenvio do mesmo UUID e conteudo validado retorna 200 com imported=false, addedTransactions=0 e o mes atual. UUID com conteudo diferente retorna 409. A ordem das propriedades JSON nao importa; a ordem dos arrays importa.',
    'Aceita varios lotes do mesmo banco/conta/mes, inclusive com periodos sobrepostos. Cada lote descreve somente os valores enviados, nao o resumo acumulado do mes. Os totais sao somados apenas para movimentos novos.',
    'Lancamentos bancarios continuam sem origin e exigem bankId, bankLabel e accountId opaco e estavel, sem numero real de conta. sourceId opcional e exclusivamente o ID original do movimento no banco, nunca inventado a partir de data/descricao/valor. Sua identidade e bankId + accountId + sourceId. IDs confiaveis diferentes mantem compras iguais separadas.',
    'Entradas e gastos em dinheiro usam origin: "cash" e cashMovementId UUID interno estavel obrigatorio, separado de importId, sourceId e loanMovementId. Nao aceitam banco conhecido, accountId ou sourceId. Dinheiro aceita somente income e expense; nao saving/redemption. Mesmo cashMovementId com mesmos dados nao soma novamente; dados diferentes ou reutilizacao em outro mes retornam 409. UUIDs distintos preservam operacoes iguais legitimas. Nao gere novos UUIDs para contornar conflito nem mude os IDs em reenvios.',
    'Identidade ja existente com os mesmos dados e ignorada na soma; com dados financeiros/classificacao/vinculo diferentes retorna 409. Identidade repetida dentro do lote e rejeitada. Para movimentos nao cash, na falta de ID original em qualquer lado, coincidencia de data, descricao normalizada, valor e tipo, com origem compativel, retorna 409 para conciliacao; nenhum item e excluido por heuristica. Banco e dinheiro possuem namespaces independentes.',
    'detailCoverage deve ser complete: detalhamento completo do lote, nao declaracao de que todo o mes ja foi enviado. Categorias, fontes, todos os tipos de movimento e totais do extrato devem fechar exatamente em centavos. Valores BRL com no maximo duas casas decimais. Lotes parciais, vazios, com datas fora do mes ou agregados legados de principal nao zero retornam 400.',
    'Entradas e resgates sao positivos; gastos e aplicacoes negativos. income referencia fonte, expense referencia categoria. savedNet = savedApplied - savedRedeemed pode ser negativo quando os resgates superam as aplicacoes, tanto no lote quanto no mes consolidado; savedApplied e savedRedeemed continuam nao negativos. Principal bancario deve ser detalhado em expense/income com loanMovementId quando aplicavel, nao em loansLentTotal/loanRepaymentsTotal. O ledger nao e alterado.',
    'incomeTotal e expenseTotal, fontes e categorias incluem dinheiro. statementIncomeTotal = incomeTotal - entradas cash + savedRedeemed; statementExpenseTotal = expenseTotal - gastos cash + savedApplied. Tudo fecha exatamente em centavos. A auditoria expoe cashIncome/cashExpense como subtotais de income/expense, nao valores adicionais. Origem bancaria desconhecida em documentos antigos nao e inferida como dinheiro. Devolucoes cash do ledger continuam compondo ganhos sem credito bancario; se tambem detalhadas no mes, use loanMovementId para impedir dupla soma.',
    'Meses antigos permanecem legiveis sem migrar seus dados. Acrescimos sobre documentos incompletos, nao conciliados ou com principal legado sao bloqueados com 409. Nomes de banco/categoria/fonte conflitantes e vinculos de emprestimo repetidos tambem retornam 409.',
    'Operacao atomica e serializada por mes no PostgreSQL: falha ou conflito nao grava parte do lote e requisicoes simultaneas nao apagam dados umas das outras. O POST nao oferece substituicao ou correcao destrutiva.',
    'sources e ignoredTransfers sao declaracoes de origem acumuladas entre lotes, sem alterar totais; limite consolidado de 1000 fontes e 10000 transferencias. Reenvio do mesmo lote nao repete metadados. audit do cliente e ignorado e o relatorio e recalculado; o resultado nao e persistido.',
  ].join('\n\n'),
  requestBody: {
    required: true,
    content: {
      'application/json': {
        schema: resolver(monthBatchImportSchema),
        example: { importId: '00000000-0000-4000-8000-000000000001', ...monthExample },
      },
    },
  },
  responses: {
    200: {
      description: 'Lote identico ja recebido; nenhuma escrita, retorna o mes atual.',
      content: { 'application/json': { schema: resolver(monthImportResponseSchema) } },
    },
    201: {
      description: 'Novo lote aceito e consolidado atomicamente no mes.',
      content: {
        'application/json': {
          schema: resolver(monthImportResponseSchema),
          example: {
            month: monthOutputExample,
            imported: true,
            importId: '00000000-0000-4000-8000-000000000001',
            addedTransactions: 5,
            duplicateTransactions: 0,
          },
        },
      },
    },
    400: {
      description: 'Documento JSON que nao atende ao schema ou as regras financeiras.',
      content: {
        'application/json': {
          schema: resolver(validationErrorSchema),
        },
      },
    },
    409: {
      description:
        'Lote alterado, identidade conflitante, sobreposicao ambigua ou mes legado incompleto. Nenhuma alteracao persistida.',
      content: { 'application/json': { schema: resolver(messageSchema) } },
    },
    500: {
      ...serverError,
      description: 'Erro ao acessar os dados ou processar a requisicao, incluindo JSON malformado.',
    },
  },
});

export function loanDocumentation(
  operationId: string,
  summary: string,
  response: z.ZodTypeAny,
  input?: z.ZodTypeAny,
  hasId = false,
) {
  const content = { 'application/json': { schema: resolver(response) } };
  const error = { 'application/json': { schema: resolver(messageSchema) } };
  return describeRoute({
    operationId,
    tags: ['Emprestimos'],
    summary,
    description: [
      'Ledger independente dos meses. Valores principalCents, amountCents, repaidCents e remainingCents em centavos inteiros, maximo 2147483647. Datas reais YYYY-MM-DD.',
      'IDs UUID estaveis fornecidos pelo cliente; sourceKey opcional nao vazio, unico por tipo de registro (global entre emprestimos para pagamentos).',
      'Repeticao identica retorna 200; criacao ou nova confirmacao retorna 201; ID ou fonte com dados diferentes retorna 409. Defaults omitidos equivalem a description/note vazios e dueOn/sourceKey nulos.',
      'purposeConfirmed e receivedConfirmed exigem true explicito. Pagamento anterior ao emprestimo retorna 400; sobrepagamento retorna 409. Novo pagamento limpa confirmedOn.',
      'Confirmacao exige snapshot repaidCents atual (409 se divergente), data nao futura e nao anterior ao emprestimo ou a qualquer pagamento (400). Datas futuras usam hoje UTC como limite.',
      'GET /api/loans retorna todas as pessoas e emprestimos, sem filtro mensal. GET /api/loans/{id} retorna { loan } para verificacao.',
    ].join('\n\n'),
    ...(hasId
      ? {
          parameters: [
            {
              name: 'id',
              in: 'path' as const,
              required: true,
              schema: { type: 'string' as const, format: 'uuid' },
            },
          ],
        }
      : {}),
    ...(input
      ? {
          requestBody: {
            required: true,
            content: { 'application/json': { schema: resolver(input) } },
          },
        }
      : {}),
    responses: {
      200: {
        description: input ? 'Repeticao identica.' : 'Ledger ou emprestimo completo.',
        content,
      },
      ...(input
        ? {
            201: { description: 'Registro criado ou nova confirmacao.', content },
            409: { description: 'Conflito de ID/fonte, saldo ou snapshot.', content: error },
          }
        : {}),
      ...(input || hasId
        ? {
            400: {
              description: 'JSON, identificador, dados ou data invalidos.',
              content: {
                'application/json': {
                  schema: resolver(z.union([messageSchema, validationErrorSchema])),
                },
              },
            },
            404: { description: 'Pessoa ou emprestimo nao encontrado.', content: error },
          }
        : {}),
      500: serverError,
    },
  });
}
