import {
  type Month,
  monthImportResponseSchema,
  monthImportSchema,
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
    incomeTotal: 1000,
    expenseTotal: 200,
    savedApplied: 100,
    savedRedeemed: 0,
    savedNet: 100,
    statementIncomeTotal: 1000,
    statementExpenseTotal: 300,
  },
  categories: [{ id: 'alimentacao', label: 'Alimentacao', total: 200 }],
  incomeSources: [{ id: 'salario', label: 'Salario', total: 1000 }],
  transactions: [
    {
      date: '2026-01-05',
      description: 'Salario',
      categoryId: 'salario',
      type: 'income',
      amount: 1000,
      bankId: 'banco-exemplo',
      bankLabel: 'Banco exemplo',
    },
    {
      date: '2026-01-10',
      description: 'Mercado',
      categoryId: 'alimentacao',
      type: 'expense',
      amount: -200,
      bankId: 'banco-exemplo',
      bankLabel: 'Banco exemplo',
    },
    {
      date: '2026-01-11',
      description: 'Aplicacao',
      categoryId: 'alimentacao',
      type: 'saving',
      amount: -100,
      bankId: 'banco-exemplo',
      bankLabel: 'Banco exemplo',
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
  summary: 'Importar ou substituir um mes',
  description: [
    'Cria ou substitui o documento completo pelo ID. Retorna 201 em ambos os casos.',
    'IDs de categorias e fontes devem ser unicos em suas respectivas listas.',
    'Categorias e fontes devem fechar com os totais de gastos e renda, com tolerancia de um centavo.',
    'Valores mensais em reais (BRL), nao centavos. Guardado liquido deve ser aplicacoes menos resgates.',
    'statementExpenseTotal = expenseTotal + savedApplied + (loansLentTotal ?? 0).',
    'statementIncomeTotal = incomeTotal + savedRedeemed + (loanRepaymentsTotal ?? 0).',
    'Principal emprestado e devolvido inclui somente movimentos bancarios do recorte; dinheiro em especie nao altera meses. O ledger nao modifica estes totais automaticamente.',
    'Lancamentos devem usar datas validas e referenciar uma categoria ou fonte existente.',
    'Entradas e resgates usam valores positivos; gastos e aplicacoes usam valores negativos.',
    'bankId e bankLabel sao opcionais e nulos quando desconhecidos; quando conhecidos exigem strings nao vazias em par. O mesmo ID deve manter o mesmo nome no mes, inclusive nas fontes de importacao. IDs nao possuem prefixos ou palavras reservadas.',
    'importMetadata opcional e anulavel: detailCoverage complete/partial, sources e ignoredTransfers documentam a origem e transferencias excluidas. A substituicao troca todos os metadados; null ou omissao limpa os anteriores. Valores das transferencias sao magnitudes nao negativas em reais e nao alteram os totais.',
    'audit enviado pelo cliente e ignorado, nunca persistido. GET e POST recalculam audit version 1: checks em reais com diferenca actual - expected calculada em centavos, totais positivos por tipo, sem categoria absoluto e assinado, duplicatas por indices base zero sem excluir lancamentos e avisos em portugues. Divergencias prevalecem sobre avisos.',
    'loanMovementId e preservado junto com banco e metadados. A auditoria concilia apenas o documento importado: movimentos vinculados continuam incluidos nos totais de seu tipo e categoria; o ledger nao e somado ou consultado pela auditoria.',
    'Detalhamento parcial continua aceito mesmo divergindo do resumo; a auditoria sinaliza a diferenca e limitacoes de cobertura. Aplicacoes e resgates nao sao gastos operacionais. Bancos legados nunca sao inferidos.',
  ].join('\n\n'),
  requestBody: {
    required: true,
    content: { 'application/json': { schema: resolver(monthImportSchema), example: monthExample } },
  },
  responses: {
    201: {
      description: 'Mes importado com sucesso.',
      content: {
        'application/json': {
          schema: resolver(monthImportResponseSchema),
          example: { month: monthOutputExample, imported: true },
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
