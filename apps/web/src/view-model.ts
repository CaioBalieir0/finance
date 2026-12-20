import type { Month, Summary, Transaction } from '@finance/contracts';
import { categoryLabel } from './utils';

export type TransactionRow = Transaction & { rowId: string; categoryLabel: string };
export type Filters = {
  search: string;
  category: string;
  bank: string;
  type: string;
  start: string;
  end: string;
};
export const emptyFilters: Filters = {
  search: '',
  category: 'all',
  bank: 'all',
  type: 'all',
  start: '',
  end: '',
};

export function bankValue(transaction: Transaction): string {
  if (transaction.origin === 'cash') return 'cash';
  return transaction.bankId == null ? 'missing' : `bank:${transaction.bankId}`;
}

export function bankLabel(transaction: Transaction): string {
  if (transaction.origin === 'cash') return 'Dinheiro';
  return transaction.bankId == null ? 'Não informado' : transaction.bankLabel || transaction.bankId;
}

const paymentMethodLabels = {
  card: 'Cartão',
  pix: 'Pix',
  cash: 'Dinheiro',
  unknown: 'Não informado',
} satisfies Record<NonNullable<Transaction['paymentMethod']> | 'unknown', string>;

function paymentMethod(transaction: Transaction) {
  return transaction.paymentMethod ?? (transaction.origin === 'cash' ? 'cash' : 'unknown');
}

export function paymentMethodLabel(transaction: Transaction): string {
  return paymentMethodLabels[paymentMethod(transaction)];
}

export function summarizePaymentMethods(transactions: Transaction[]) {
  const totals = {
    card: { count: 0, cents: 0 },
    pix: { count: 0, cents: 0 },
    cash: { count: 0, cents: 0 },
    unknown: { count: 0, cents: 0 },
  };
  for (const transaction of transactions) {
    if (transaction.type !== 'expense' || transaction.loanMovementId) continue;
    const method = totals[paymentMethod(transaction)];
    method.count += 1;
    method.cents += Math.round(Math.abs(transaction.amount) * 100);
  }
  const methods = (['card', 'pix', 'cash'] as const)
    .filter((method) => totals[method].count > 0)
    .map((method) => ({
      method,
      label: paymentMethodLabels[method],
      count: totals[method].count,
      total: totals[method].cents / 100,
    }));
  return { methods, unknown: { count: totals.unknown.count, total: totals.unknown.cents / 100 } };
}

export function bankOptions(rows: TransactionRow[]): { value: string; label: string }[] {
  const banks = new Map(
    rows
      .filter((row) => row.bankId != null || row.origin === 'cash')
      .map((row) => [bankValue(row), bankLabel(row)]),
  );
  return [
    { value: 'all', label: 'Todas as origens' },
    ...[...banks]
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR')),
    ...(rows.some((row) => row.bankId == null && row.origin !== 'cash')
      ? [{ value: 'missing', label: 'Não informado' }]
      : []),
  ];
}

export function transactionRows(months: Month[]): TransactionRow[] {
  return months.flatMap((month) =>
    month.transactions.map((transaction, index) => ({
      ...transaction,
      rowId: `${month.id}-${index}`,
      categoryLabel: categoryLabel(month, transaction.categoryId),
    })),
  );
}

export function filterTransactions(rows: TransactionRow[], filters: Filters): TransactionRow[] {
  const normalize = (value: string) =>
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase('pt-BR');
  const query = normalize(filters.search.trim());
  return rows.filter(
    (row) =>
      normalize(`${row.description} ${row.categoryLabel} ${row.note ?? ''}`).includes(query) &&
      (filters.category === 'all' || row.categoryId === filters.category) &&
      (filters.bank === 'all' || bankValue(row) === filters.bank) &&
      (filters.type === 'all' || row.type === filters.type) &&
      (!filters.start || row.date >= filters.start) &&
      (!filters.end || row.date <= filters.end),
  );
}

export function aggregateMonths(months: Month[]): Month {
  const summary: Summary = {
    incomeTotal: 0,
    expenseTotal: 0,
    savedApplied: 0,
    savedRedeemed: 0,
    savedNet: 0,
    statementIncomeTotal: 0,
    statementExpenseTotal: 0,
  };
  const categories = new Map<string, Month['categories'][number]>();
  const sources = new Map<string, Month['incomeSources'][number]>();
  for (const month of months) {
    for (const key of Object.keys(month.summary) as (keyof Summary)[]) {
      summary[key] =
        (Math.round((summary[key] ?? 0) * 100) + Math.round((month.summary[key] ?? 0) * 100)) / 100;
    }
    for (const [items, target] of [
      [month.categories, categories],
      [month.incomeSources, sources],
    ] as const) {
      for (const item of items)
        target.set(item.id, { ...item, total: (target.get(item.id)?.total ?? 0) + item.total });
    }
  }
  return {
    id: 'all',
    label: 'Todos os meses',
    currency: 'BRL',
    summary,
    categories: [...categories.values()],
    incomeSources: [...sources.values()],
    transactions: months.flatMap((month) => month.transactions),
  };
}
