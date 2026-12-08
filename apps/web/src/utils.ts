import type { Month, Transaction } from '@finance/contracts'

export const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

export function formatCurrency(value: number): string {
  return money.format(value)
}

export function formatDate(date: string): string {
  return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' }).format(
    new Date(`${date}T12:00:00`),
  )
}

export function transactionTypeLabel(type: Transaction['type']): string {
  return {
    income: 'Entrada',
    expense: 'Gasto',
    saving: 'Aplicação',
    redemption: 'Resgate',
  }[type]
}

export function categoryLabel(month: Month, categoryId: string): string {
  return month.categories.find((category) => category.id === categoryId)?.label ?? 'Nova categoria'
}
