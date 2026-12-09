import { describe, expect, it } from 'vitest'
import { monthSchema, type Loan, type Month } from '@finance/contracts'
import { composeLoanMonths } from './loan-months'

const personId = '00000000-0000-4000-8000-000000000001'
const loanId = '00000000-0000-4000-8000-000000000002'
const paymentId = '00000000-0000-4000-8000-000000000003'
const loan: Loan = {
  id: loanId, personId, principalCents: 50000, lentOn: '2026-01-10', dueOn: null,
  description: '', sourceKey: null, confirmedOn: null, repaidCents: 15000, remainingCents: 35000,
  repayments: [{ id: paymentId, loanId, amountCents: 15000, paidOn: '2026-02-05', method: 'cash', note: '', sourceKey: null }],
}
const ledger = { people: [{ id: personId, name: 'Ana' }], loans: [loan] }
const month: Month = {
  id: '2026-01', label: '01 de 2026', currency: 'BRL',
  summary: { incomeTotal: 1000, expenseTotal: 100, savedApplied: 0, savedRedeemed: 0, savedNet: 0, statementIncomeTotal: 1000, statementExpenseTotal: 100 },
  categories: [{ id: 'compras', label: 'Compras', total: 100 }],
  incomeSources: [{ id: 'salario', label: 'Salario', total: 1000 }], transactions: [],
}

describe('loan month composition', () => {
  it('adds lending to its month and cash repayments to the month actually received', () => {
    const original = structuredClone(month)
    const [february, january] = composeLoanMonths([month], ledger)
    expect(january.summary.expenseTotal).toBe(600)
    expect(january.categories.find(c => c.id === 'emprestimos-concedidos')?.total).toBe(500)
    expect(january.transactions[0]).toMatchObject({ date: loan.lentOn, amount: -500, type: 'expense', loanMovementId: loanId })
    expect(february.id).toBe('2026-02')
    expect(february.summary.incomeTotal).toBe(150)
    expect(february.transactions[0]).toMatchObject({ date: '2026-02-05', amount: 150, type: 'income', loanMovementId: paymentId })
    expect(february.transactions[0].description).toContain('Dinheiro')
    expect(february.summary.statementIncomeTotal).toBe(0)
    expect(month).toEqual(original)
    expect(composeLoanMonths([month], ledger)).toEqual([february, january])
  })

  it('does not count an explicitly linked imported expense twice', () => {
    const imported = monthSchema.parse({ ...month,
      summary: { ...month.summary, expenseTotal: 600, statementExpenseTotal: 600 },
      categories: [{ id: 'compras', label: 'Compras', total: 600 }],
      transactions: [{ date: loan.lentOn, description: 'Pix para Ana', categoryId: 'compras', type: 'expense', amount: -500, loanMovementId: loanId }],
    })
    expect(imported.transactions[0]).toHaveProperty('loanMovementId', loanId)
    const january = composeLoanMonths([imported], ledger).find(m => m.id === month.id)!
    expect(january.summary.expenseTotal).toBe(600)
    expect(january.transactions).toHaveLength(1)
  })

  it('does not infer a link merely from matching date and amount', () => {
    const imported: Month = { ...month, transactions: [{ date: loan.lentOn, description: 'Outra compra', categoryId: 'compras', type: 'expense', amount: -500 }] }
    const january = composeLoanMonths([imported], ledger).find(m => m.id === month.id)!
    expect(january.summary.expenseTotal).toBe(600)
    expect(january.transactions).toHaveLength(2)
  })

  it('does not count an explicitly linked repayment twice', () => {
    const imported = monthSchema.parse({ ...month, id: '2026-02', label: '02 de 2026',
      transactions: [{ date: '2026-02-05', description: 'Devolucao', categoryId: 'salario', type: 'income', amount: 150, loanMovementId: paymentId }],
    })
    const february = composeLoanMonths([imported], ledger).find(m => m.id === imported.id)!
    expect(february.summary.incomeTotal).toBe(1000)
    expect(february.transactions).toHaveLength(1)
  })

  it('does not change months with no loans or repayments', () => {
    expect(composeLoanMonths([month], { people: [], loans: [] })).toEqual([month])
  })

  it('keeps loan and repayment UUID namespaces distinct', () => {
    const sameIdLedger = { ...ledger, loans: [{ ...loan, repayments: [{ ...loan.repayments[0], id: loanId }] }] }
    const [february, january] = composeLoanMonths([], sameIdLedger)
    expect(january.summary.expenseTotal).toBe(500)
    expect(february.summary.incomeTotal).toBe(150)
    const imported = monthSchema.parse({ ...month, transactions: [
      { date: loan.lentOn, description: 'Emprestimo', categoryId: 'compras', type: 'expense', amount: -500, loanMovementId: loanId },
    ] })
    expect(composeLoanMonths([imported], sameIdLedger).find(m => m.id === '2026-02')?.summary.incomeTotal).toBe(150)
  })

  it('rejects stale or repeated explicit links instead of hiding a discrepancy', () => {
    const transaction = { date: loan.lentOn, description: 'Pix', categoryId: 'compras', type: 'expense' as const, amount: -499, loanMovementId: loanId }
    expect(() => composeLoanMonths([{ ...month, transactions: [transaction] }], ledger)).toThrow(/vínculo/i)
    expect(() => composeLoanMonths([{ ...month, transactions: [{ ...transaction, amount: -500 }, { ...transaction, amount: -500 }] }], ledger)).toThrow(/vínculo/i)
  })

  it('preserves exact cents and creates months without imported statements', () => {
    const loans = [1, 2, 3].map((n) => ({ ...loan, id: `00000000-0000-4000-8000-00000000000${n + 4}`, principalCents: 10, repayments: [], repaidCents: 0, remainingCents: 10 }))
    const [result] = composeLoanMonths([], { ...ledger, loans })
    expect(result.summary.expenseTotal).toBe(0.3)
    expect(result.categories[0].total).toBe(0.3)
  })

  it('includes legacy bank principal aggregates but blocks ambiguous overlap with the ledger', () => {
    const legacy = { ...month, summary: { ...month.summary, loansLentTotal: 500, statementExpenseTotal: 600 } }
    expect(composeLoanMonths([legacy], { ...ledger, loans: [] })[0].summary.expenseTotal).toBe(600)
    expect(() => composeLoanMonths([legacy], ledger)).toThrow(/conciliar/i)
  })

  it('does not conflate cash repayments with legacy bank repayments', () => {
    const legacy = { ...month, id: '2026-02', summary: { ...month.summary, loanRepaymentsTotal: 50, statementIncomeTotal: 1050 } }
    const february = composeLoanMonths([legacy], ledger).find(m => m.id === legacy.id)!
    expect(february.summary.incomeTotal).toBe(1200)
    expect(february.summary.statementIncomeTotal).toBe(1050)
  })
})
