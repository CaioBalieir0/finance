import { monthImportResponseSchema, monthSchema, type Month } from '@finance/contracts'
import { describeRoute, resolver } from 'hono-openapi'
import { z } from 'zod'

const messageSchema = z.object({ message: z.string() })
const validationErrorSchema = z.object({
  success: z.literal(false),
  error: z.object({
    name: z.literal('ZodError'),
    issues: z.array(z.object({
      code: z.string(),
      path: z.array(z.union([z.string(), z.number()])),
      message: z.string(),
    }).passthrough()),
  }),
})
const serverError = {
  description: 'Nao foi possivel acessar os dados financeiros.',
  content: { 'application/json': { schema: resolver(messageSchema) } },
}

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
    { date: '2026-01-05', description: 'Salario', categoryId: 'salario', type: 'income', amount: 1000 },
    { date: '2026-01-10', description: 'Mercado', categoryId: 'alimentacao', type: 'expense', amount: -200 },
  ],
}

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
})

export const listMonthsDocumentation = describeRoute({
  operationId: 'listMonths',
  tags: ['Meses'],
  summary: 'Listar meses',
  description: 'Retorna os documentos mensais completos em ordem decrescente de ID.',
  responses: {
    200: {
      description: 'Meses cadastrados; a lista pode estar vazia.',
      content: { 'application/json': { schema: resolver(z.object({ months: z.array(monthSchema) })) } },
    },
    500: serverError,
  },
})

export const getMonthDocumentation = describeRoute({
  operationId: 'getMonth',
  tags: ['Meses'],
  summary: 'Consultar um mes',
  parameters: [{
    name: 'id',
    in: 'path',
    required: true,
    description: 'Identificador do mes cadastrado, no formato YYYY-MM.',
    schema: { type: 'string' },
    example: '2026-01',
  }],
  responses: {
    200: {
      description: 'Documento mensal completo.',
      content: { 'application/json': { schema: resolver(monthSchema), example: monthExample } },
    },
    404: {
      description: 'Mes nao encontrado.',
      content: { 'application/json': { schema: resolver(messageSchema), example: { message: 'Mês não encontrado.' } } },
    },
    500: serverError,
  },
})

export const importMonthDocumentation = describeRoute({
  operationId: 'importMonth',
  tags: ['Meses'],
  summary: 'Importar ou substituir um mes',
  description: [
    'Cria ou substitui o documento completo pelo ID. Retorna 201 em ambos os casos.',
    'IDs de categorias e fontes devem ser unicos em suas respectivas listas.',
    'Categorias e fontes devem fechar com os totais de gastos e renda, com tolerancia de um centavo.',
    'Guardado liquido deve ser aplicacoes menos resgates; totais do extrato incluem essas movimentacoes.',
    'Lancamentos devem usar datas validas e referenciar uma categoria ou fonte existente.',
    'Entradas e resgates usam valores positivos; gastos e aplicacoes usam valores negativos.',
  ].join('\n\n'),
  requestBody: {
    required: true,
    content: { 'application/json': { schema: resolver(monthSchema), example: monthExample } },
  },
  responses: {
    201: {
      description: 'Mes importado com sucesso.',
      content: {
        'application/json': {
          schema: resolver(monthImportResponseSchema),
          example: { month: monthExample, imported: true },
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
    500: { ...serverError, description: 'Erro ao acessar os dados ou processar a requisicao, incluindo JSON malformado.' },
  },
})
