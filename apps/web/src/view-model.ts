import type { Month, Summary, Transaction } from '@finance/contracts'
import { categoryLabel } from './utils'

export type TransactionRow = Transaction & { rowId: string; categoryLabel: string }
export type Filters = { search: string; category: string; type: string; start: string; end: string }
export const emptyFilters: Filters = { search: '', category: 'all', type: 'all', start: '', end: '' }

export function transactionRows(months: Month[]): TransactionRow[] {
  return months.flatMap((month) => month.transactions.map((transaction, index) => ({
    ...transaction, rowId: `${month.id}-${index}`, categoryLabel: categoryLabel(month, transaction.categoryId),
  })))
}

export function filterTransactions(rows: TransactionRow[], filters: Filters): TransactionRow[] {
  const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR')
  const query = normalize(filters.search.trim())
  return rows.filter((row) =>
    normalize(`${row.description} ${row.categoryLabel}`).includes(query)
    && (filters.category === 'all' || row.categoryId === filters.category)
    && (filters.type === 'all' || row.type === filters.type)
    && (!filters.start || row.date >= filters.start)
    && (!filters.end || row.date <= filters.end),
  )
}

export function aggregateMonths(months: Month[]): Month {
  const summary: Summary = { incomeTotal: 0, expenseTotal: 0, savedApplied: 0, savedRedeemed: 0, savedNet: 0, statementIncomeTotal: 0, statementExpenseTotal: 0 }
  const categories = new Map<string, Month['categories'][number]>()
  const sources = new Map<string, Month['incomeSources'][number]>()
  for (const month of months) {
    for (const key of Object.keys(month.summary) as (keyof Summary)[]) {
      summary[key] = (Math.round((summary[key] ?? 0) * 100) + Math.round((month.summary[key] ?? 0) * 100)) / 100
    }
    for (const [items, target] of [[month.categories, categories], [month.incomeSources, sources]] as const) {
      for (const item of items) target.set(item.id, { ...item, total: (target.get(item.id)?.total ?? 0) + item.total })
    }
  }
  return { id: 'all', label: 'Todos os meses', currency: 'BRL', summary, categories: [...categories.values()], incomeSources: [...sources.values()], transactions: months.flatMap((month) => month.transactions) }
}
