import type { Category, Month } from '@finance/contracts'

export function formatCurrency(value: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value)
}

export function categoryTotal(categories: Category[]): number {
  return Number(categories.reduce((sum, category) => sum + category.total, 0).toFixed(2))
}

export function displayedExpenseTotal(month: Month, includeUncategorized: boolean): number {
  return categoryTotal(
    month.categories.filter((category) => includeUncategorized || category.id !== 'sem-categoria'),
  )
}
