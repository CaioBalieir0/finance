import { describe, expect, it } from 'vitest'
import { monthSchema } from '@finance/contracts'
import { categoryTotal, displayedExpenseTotal, formatCurrency } from './finance'

const sample = {
  id: '2020-01',
  label: 'Mês de teste',
  currency: 'BRL',
  summary: {
    incomeTotal: 100,
    expenseTotal: 50,
    savedApplied: 20,
    savedRedeemed: 5,
    savedNet: 15,
    statementIncomeTotal: 105,
    statementExpenseTotal: 70,
  },
  categories: [
    { id: 'compras', label: 'Compras', total: 35 },
    { id: 'sem-categoria', label: 'Sem categoria', total: 15 },
  ],
  incomeSources: [{ id: 'salario', label: 'Salário', total: 100 }],
  transactions: [
    { date: '2020-01-10', description: 'Compra de teste', categoryId: 'compras', type: 'expense', amount: -35 },
  ],
}

const month = monthSchema.parse(sample)

describe('regras financeiras', () => {
  it('formata valores em reais', () => {
    expect(formatCurrency(123.45)).toBe('R$ 123,45')
  })

  it('fecha o total oficial das categorias', () => {
    expect(categoryTotal(month.categories)).toBe(50)
    expect(categoryTotal(month.categories)).toBe(month.summary.expenseTotal)
  })

  it('remove sem categoria apenas da visualização', () => {
    expect(displayedExpenseTotal(month, true)).toBe(50)
    expect(displayedExpenseTotal(month, false)).toBe(35)
    expect(month.summary.expenseTotal).toBe(50)
  })

  it('rejeita datas impossíveis e totais inconsistentes', () => {
    expect(() => monthSchema.parse({ ...sample, transactions: [{ ...sample.transactions[0], date: '2020-01-32' }] })).toThrow()
    expect(() => monthSchema.parse({ ...sample, summary: { ...sample.summary, savedNet: 0 } })).toThrow()
  })
})
