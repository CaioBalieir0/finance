import { describe, expect, it } from 'vitest'
import * as contracts from '@finance/contracts'

const personId = '00000000-0000-4000-8000-000000000001'
const id = '00000000-0000-4000-8000-000000000002'
const loan = { id, personId, principalCents: 10000, lentOn: '2026-01-01', purposeConfirmed: true }

describe('loan contracts', () => {
  it('uses Sao Paulo dates rather than the UTC calendar day around midnight', () => {
    expect(contracts.LOAN_TIME_ZONE).toBe('America/Sao_Paulo')
    expect(contracts.loanToday(new Date('2026-01-02T02:59:59Z'))).toBe('2026-01-01')
    expect(contracts.loanToday(new Date('2026-01-02T03:00:00Z'))).toBe('2026-01-02')
  })

  it('exports coordinated input and ledger schemas', () => {
    expect(contracts).toHaveProperty('createPersonSchema')
    expect(contracts).toHaveProperty('createLoanSchema')
    expect(contracts).toHaveProperty('createRepaymentSchema')
    expect(contracts).toHaveProperty('confirmLoanSchema')
    expect(contracts).toHaveProperty('loanLedgerSchema')
  })

  it('validates integer cents, real dates, UUIDs, source keys and explicit purpose', () => {
    expect(contracts.createLoanSchema.safeParse(loan).success).toBe(true)
    for (const patch of [
      { principalCents: 0 }, { principalCents: -1 }, { principalCents: 1.5 },
      { principalCents: 2147483648 }, { principalCents: Infinity },
      { lentOn: '2026-02-29' }, { lentOn: '2026-13-01' }, { lentOn: '2026-1-01' }, { lentOn: '2026-01-01\n' },
      { dueOn: '2025-12-31' }, { id: 'bad' }, { sourceKey: '' }, { sourceKey: '  ' },
      { purposeConfirmed: false }, { purposeConfirmed: undefined },
    ]) expect(contracts.createLoanSchema.safeParse({ ...loan, ...patch }).success).toBe(false)
    expect(contracts.createLoanSchema.safeParse({ ...loan, principalCents: 2147483647, lentOn: '2024-02-29' }).success).toBe(true)
    expect(contracts.createLoanSchema.safeParse({ ...loan, lentOn: '0001-01-01' }).success).toBe(true)
  })

  it('validates repayments, names and confirmation snapshots', () => {
    const payment = { id, amountCents: 100, paidOn: '2026-01-02', method: 'cash', receivedConfirmed: true }
    expect(contracts.createRepaymentSchema.safeParse(payment).success).toBe(true)
    for (const patch of [{ amountCents: 0 }, { amountCents: 1.1 }, { method: 'card' }, { paidOn: '2026-04-31' }, { receivedConfirmed: undefined }, { sourceKey: ' ' }]) {
      expect(contracts.createRepaymentSchema.safeParse({ ...payment, ...patch }).success).toBe(false)
    }
    expect(contracts.createPersonSchema.safeParse({ id, name: ' ' }).success).toBe(false)
    expect(contracts.confirmLoanSchema.safeParse({ confirmedOn: '2026-01-01', repaidCents: 0 }).success).toBe(true)
    expect(contracts.confirmLoanSchema.safeParse({ confirmedOn: '2026-02-30', repaidCents: -1 }).success).toBe(false)
  })

  it('adds optional BRL principal flows to statement equations without changing old months', () => {
    const month = {
      id: '2026-01', label: 'January', currency: 'BRL',
      summary: { incomeTotal: 0, expenseTotal: 0, savedApplied: 0, savedRedeemed: 0, savedNet: 0, statementIncomeTotal: 0, statementExpenseTotal: 0 },
      categories: [], incomeSources: [], transactions: [],
    }
    expect(contracts.monthSchema.safeParse(month).success).toBe(true)
    const summary = { ...month.summary, loansLentTotal: 12.34, loanRepaymentsTotal: 5.67, statementExpenseTotal: 12.34, statementIncomeTotal: 5.67 }
    expect(contracts.monthSchema.safeParse({ ...month, summary }).success).toBe(true)
    expect(contracts.monthSchema.safeParse({ ...month, summary: { ...summary, statementExpenseTotal: 0 } }).success).toBe(false)
    expect(contracts.summarySchema.safeParse({ ...summary, loansLentTotal: -1 }).success).toBe(false)
  })
})
