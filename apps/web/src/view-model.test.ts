import { describe, expect, it } from 'vitest'
import type { Month } from '@finance/contracts'
import { aggregateMonths, emptyFilters, filterTransactions, transactionRows } from './view-model'

const month: Month = {
  id: '2026-09', label: 'Setembro de 2026', currency: 'BRL',
  summary: { incomeTotal: 100, expenseTotal: 30, savedApplied: 10, savedRedeemed: 0, savedNet: 10, statementIncomeTotal: 100, statementExpenseTotal: 40 },
  categories: [{ id: 'food', label: 'Alimentação', total: 20 }, { id: 'sem-categoria', label: 'Sem categoria', total: 10 }],
  incomeSources: [{ id: 'salary', label: 'Salário', total: 100 }],
  transactions: [
    { date: '2026-09-01', description: 'CAFÉ da manhã', categoryId: 'food', type: 'expense', amount: -20 },
    { date: '2026-09-30', description: 'Compra', categoryId: 'sem-categoria', type: 'expense', amount: -10 },
    { date: '2026-09-10', description: 'Pagamento', categoryId: 'salary', type: 'income', amount: 100 },
  ],
}

describe('read-only transaction view', () => {
  it('combines accent-insensitive search, category, type and inclusive dates', () => {
    const rows = transactionRows([month])
    expect(filterTransactions(rows, { ...emptyFilters, search: 'cafe', category: 'food', type: 'expense', start: '2026-09-01', end: '2026-09-01' })).toEqual([rows[0]])
    expect(filterTransactions(rows, { ...emptyFilters, category: 'food', type: 'income' })).toEqual([])
  })
  it('preserves every row and resolves income sources and uncategorized labels', () => {
    const rows = transactionRows([month, { ...month, id: '2026-10' }])
    expect(rows).toHaveLength(6)
    expect(new Set(rows.map((row) => row.rowId)).size).toBe(6)
    expect(rows[2].categoryLabel).toBe('Salário')
    expect(filterTransactions(rows, { ...emptyFilters, category: 'sem-categoria' })).toHaveLength(2)
    expect(month.transactions[0]).not.toHaveProperty('rowId')
  })
  it('sums supplied summaries/categories rather than recalculating from transaction samples', () => {
    const result = aggregateMonths([month, { ...month, id: '2026-10' }])
    expect(result.summary.expenseTotal).toBe(60)
    expect(result.categories.find((category) => category.id === 'food')?.total).toBe(40)
    expect(result.transactions).toHaveLength(6)
    expect(aggregateMonths([]).summary.incomeTotal).toBe(0)
  })
})
