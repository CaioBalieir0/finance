import { z } from 'zod'

const money = z.number().finite()
const nonNegativeMoney = money.nonnegative()

function isValidDate(value: string): boolean {
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

function hasUniqueIds(items: Array<{ id: string }>): boolean {
  return new Set(items.map((item) => item.id)).size === items.length
}

export const summarySchema = z.object({
  incomeTotal: nonNegativeMoney,
  expenseTotal: nonNegativeMoney,
  savedApplied: nonNegativeMoney,
  savedRedeemed: nonNegativeMoney,
  savedNet: nonNegativeMoney,
  statementIncomeTotal: nonNegativeMoney,
  statementExpenseTotal: nonNegativeMoney,
})

export const categorySchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  total: nonNegativeMoney,
})

export const incomeSourceSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  total: nonNegativeMoney,
})

export const transactionSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data deve usar o formato YYYY-MM-DD').refine(isValidDate, 'Data inválida'),
  description: z.string().min(1),
  categoryId: z.string().min(1),
  type: z.enum(['income', 'expense', 'saving', 'redemption']),
  amount: money,
})

export const monthSchema = z
  .object({
    id: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'ID deve usar o formato YYYY-MM'),
    label: z.string().min(1),
    currency: z.literal('BRL'),
    summary: summarySchema,
    categories: z.array(categorySchema),
    incomeSources: z.array(incomeSourceSchema),
    transactions: z.array(transactionSchema),
  })
  .superRefine((month, context) => {
    if (!hasUniqueIds(month.categories)) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['categories'], message: 'Categorias não podem ter IDs duplicados' })
    }
    if (!hasUniqueIds(month.incomeSources)) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['incomeSources'], message: 'Fontes de entrada não podem ter IDs duplicados' })
    }

    const categoryTotal = month.categories.reduce((sum, category) => sum + category.total, 0)
    if (Math.abs(categoryTotal - month.summary.expenseTotal) > 0.01) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['categories'],
        message: `Categorias somam R$ ${categoryTotal.toFixed(2)}, mas o gasto oficial é R$ ${month.summary.expenseTotal.toFixed(2)}`,
      })
    }

    const incomeSourceTotal = month.incomeSources.reduce((sum, source) => sum + source.total, 0)
    if (Math.abs(incomeSourceTotal - month.summary.incomeTotal) > 0.01) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['incomeSources'],
        message: `Fontes somam R$ ${incomeSourceTotal.toFixed(2)}, mas as entradas operacionais são R$ ${month.summary.incomeTotal.toFixed(2)}`,
      })
    }

    if (Math.abs(month.summary.savedNet - (month.summary.savedApplied - month.summary.savedRedeemed)) > 0.01) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['summary', 'savedNet'], message: 'Guardado líquido deve ser aplicações menos resgates' })
    }
    if (Math.abs(month.summary.statementIncomeTotal - (month.summary.incomeTotal + month.summary.savedRedeemed)) > 0.01) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['summary', 'statementIncomeTotal'], message: 'Entradas do extrato devem incluir o resgate' })
    }
    if (Math.abs(month.summary.statementExpenseTotal - (month.summary.expenseTotal + month.summary.savedApplied)) > 0.01) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['summary', 'statementExpenseTotal'], message: 'Saídas do extrato devem incluir aplicações' })
    }

    const knownIds = new Set([...month.categories, ...month.incomeSources].map((item) => item.id))
    for (const [index, transaction] of month.transactions.entries()) {
      if (!knownIds.has(transaction.categoryId)) {
        context.addIssue({ code: z.ZodIssueCode.custom, path: ['transactions', index, 'categoryId'], message: 'Lançamento referencia uma categoria ou fonte inexistente' })
      }
      const shouldBePositive = transaction.type === 'income' || transaction.type === 'redemption'
      if ((shouldBePositive && transaction.amount <= 0) || (!shouldBePositive && transaction.amount >= 0)) {
        context.addIssue({ code: z.ZodIssueCode.custom, path: ['transactions', index, 'amount'], message: `Valor de ${transaction.type} deve usar o sinal correto` })
      }
    }
  })

export const monthImportResponseSchema = z.object({
  month: monthSchema,
  imported: z.boolean(),
})

export type Summary = z.infer<typeof summarySchema>
export type Category = z.infer<typeof categorySchema>
export type IncomeSource = z.infer<typeof incomeSourceSchema>
export type Transaction = z.infer<typeof transactionSchema>
export type Month = z.infer<typeof monthSchema>

export function visibleCategories(month: Month, includeUncategorized: boolean): Category[] {
  return month.categories.filter(
    (category) => includeUncategorized || category.id !== 'sem-categoria',
  )
}

export function displayedExpenseTotal(month: Month, includeUncategorized: boolean): number {
  return visibleCategories(month, includeUncategorized).reduce(
    (sum, category) => sum + category.total,
    0,
  )
}
