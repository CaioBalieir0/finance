import { monthSchema } from '@finance/contracts';
import { describe, expect, it } from 'vitest';
import { computeMonthAudit } from './finance';

const sample = {
  id: '2026-01',
  label: 'Janeiro',
  currency: 'BRL',
  summary: {
    incomeTotal: 100,
    expenseTotal: 50,
    savedApplied: 20,
    savedRedeemed: 5,
    savedNet: 15,
    loansLentTotal: 3,
    loanRepaymentsTotal: 2,
    statementIncomeTotal: 107,
    statementExpenseTotal: 73,
  },
  categories: [{ id: 'compras', label: 'Compras', total: 50 }],
  incomeSources: [{ id: 'salario', label: 'Salario', total: 100 }],
  transactions: [
    {
      date: '2026-01-01',
      description: 'Salario',
      categoryId: 'salario',
      type: 'income',
      amount: 100,
    },
    {
      date: '2026-01-02',
      description: 'Compra',
      categoryId: 'compras',
      type: 'expense',
      amount: -50,
    },
    {
      date: '2026-01-03',
      description: 'Aplicacao',
      categoryId: 'compras',
      type: 'saving',
      amount: -20,
    },
    {
      date: '2026-01-04',
      description: 'Resgate',
      categoryId: 'compras',
      type: 'redemption',
      amount: 5,
    },
  ],
};

describe('auditoria mensal', () => {
  it('concilia os totais sem misturar gastos, investimentos e emprestimos', () => {
    const audit = computeMonthAudit(monthSchema.parse(sample));
    expect(audit.transactionTotals).toEqual({
      income: 100,
      expense: 50,
      saving: 20,
      redemption: 5,
      cashIncome: 0,
      cashExpense: 0,
    });
    expect(audit.checks.every((check) => check.difference === 0)).toBe(true);
  });

  it('arredonda cada movimento para centavos antes de somar', () => {
    const month = monthSchema.parse(sample);
    month.transactions = [0.1, 0.2].map((amount) => ({
      ...month.transactions[1],
      amount: -amount,
    }));
    expect(computeMonthAudit(month).transactionTotals.expense).toBe(0.3);
    month.transactions[0].amount = -0.105;
    expect(computeMonthAudit(month).transactionTotals.expense).toBe(0.31);
    month.transactions = [{ ...month.transactions[0], amount: -10.075 }];
    expect(computeMonthAudit(month).transactionTotals.expense).toBe(10.08);
  });

  it('aponta detalhes parciais sem alterar os dados importados', () => {
    const month = monthSchema.parse({
      ...sample,
      transactions: [],
      importMetadata: { detailCoverage: 'partial' },
    });
    const original = structuredClone(month);
    const audit = computeMonthAudit(month);
    expect(audit.status).toBe('divergences');
    expect(audit.checks).toContainEqual(
      expect.objectContaining({
        id: 'transactions.expense',
        expected: 50,
        actual: 0,
        difference: -50,
      }),
    );
    expect(audit.warnings.join(' ')).toMatch(/parcial/i);
    expect(month).toEqual(original);
  });
});
