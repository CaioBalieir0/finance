import type { Category, Month, MonthAudit } from '@finance/contracts';
import { monthImportSchema } from '@finance/contracts';

export function formatCurrency(value: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
}

export function categoryTotal(categories: Category[]): number {
  return Number(categories.reduce((sum, category) => sum + category.total, 0).toFixed(2));
}

export function displayedExpenseTotal(month: Month, includeUncategorized: boolean): number {
  return categoryTotal(
    month.categories.filter((category) => includeUncategorized || category.id !== 'sem-categoria'),
  );
}

export function auditedMonth(input: unknown): Month {
  const parsed = monthImportSchema.parse(input);
  const month = {
    ...parsed,
    importMetadata: parsed.importMetadata ?? null,
    transactions: parsed.transactions.map((transaction) => ({
      ...transaction,
      bankId: transaction.bankId ?? null,
      bankLabel: transaction.bankLabel ?? null,
    })),
  };
  return { ...month, audit: computeMonthAudit(month) };
}

export function computeMonthAudit(month: Month): MonthAudit {
  // Round each monetary input once; all reconciliation arithmetic uses integer cents.
  const cents = (value: number) => {
    const [coefficient, exponent = '0'] = Math.abs(value).toString().split('e');
    return Math.sign(value) * Math.round(Number(`${coefficient}e${Number(exponent) + 2}`));
  };
  const sum = (values: number[]) => values.reduce((total, value) => total + cents(value), 0);
  const checks: MonthAudit['checks'] = [];
  const check = (id: string, label: string, expected: number, actual: number) => {
    checks.push({
      id,
      label,
      expected: expected / 100,
      actual: actual / 100,
      difference: (actual - expected) / 100,
    });
  };
  const summary = month.summary;
  const cash = { income: 0, expense: 0 };
  for (const transaction of month.transactions) {
    if (
      transaction.origin === 'cash' &&
      (transaction.type === 'income' || transaction.type === 'expense')
    )
      cash[transaction.type] += Math.abs(cents(transaction.amount));
  }
  check(
    'summary.categories',
    'Gastos oficiais versus categorias',
    cents(summary.expenseTotal),
    sum(month.categories.map((item) => item.total)),
  );
  check(
    'summary.sources',
    'Entradas oficiais versus fontes',
    cents(summary.incomeTotal),
    sum(month.incomeSources.map((item) => item.total)),
  );
  check(
    'summary.savedNet',
    'Guardado liquido: aplicacoes menos resgates',
    cents(summary.savedNet),
    cents(summary.savedApplied) - cents(summary.savedRedeemed),
  );
  check(
    'summary.statementIncome',
    'Entradas do extrato: ganhos sem dinheiro, resgates e devolucoes legadas',
    cents(summary.statementIncomeTotal),
    cents(summary.incomeTotal) -
      cash.income +
      cents(summary.savedRedeemed) +
      cents(summary.loanRepaymentsTotal ?? 0),
  );
  check(
    'summary.statementExpense',
    'Saidas do extrato: gastos sem dinheiro, aplicacoes e emprestimos legados',
    cents(summary.statementExpenseTotal),
    cents(summary.expenseTotal) -
      cash.expense +
      cents(summary.savedApplied) +
      cents(summary.loansLentTotal ?? 0),
  );

  const totals = { income: 0, expense: 0, saving: 0, redemption: 0 };
  const detailTotals = { income: new Map<string, number>(), expense: new Map<string, number>() };
  let uncategorizedCount = 0;
  let uncategorizedTotal = 0;
  let uncategorizedSigned = 0;
  let unknownBanks = 0;
  let outsideMonth = 0;
  const duplicateGroups = new Map<string, number[]>();
  for (const [index, transaction] of month.transactions.entries()) {
    const signed = cents(transaction.amount);
    totals[transaction.type] += Math.abs(signed);
    if (transaction.type === 'income' || transaction.type === 'expense') {
      const detail = detailTotals[transaction.type];
      detail.set(
        transaction.categoryId,
        (detail.get(transaction.categoryId) ?? 0) + Math.abs(signed),
      );
    }
    if (transaction.categoryId === 'sem-categoria') {
      uncategorizedCount++;
      uncategorizedTotal += Math.abs(signed);
      uncategorizedSigned += signed;
    }
    if (transaction.bankId == null && transaction.origin !== 'cash') unknownBanks++;
    if (!transaction.date.startsWith(`${month.id}-`)) outsideMonth++;
    const key =
      transaction.origin === 'cash'
        ? JSON.stringify(['cash', transaction.cashMovementId])
        : JSON.stringify([
            transaction.date,
            transaction.description
              .normalize('NFKC')
              .trim()
              .replace(/\s+/g, ' ')
              .toLocaleLowerCase('pt-BR'),
            signed,
            transaction.type,
            transaction.categoryId,
            transaction.bankId ?? null,
          ]);
    const indexes = duplicateGroups.get(key) ?? [];
    indexes.push(index);
    duplicateGroups.set(key, indexes);
  }
  check(
    'transactions.income',
    'Entradas detalhadas versus renda oficial',
    cents(summary.incomeTotal),
    totals.income,
  );
  check(
    'transactions.expense',
    'Gastos detalhados versus gastos oficiais',
    cents(summary.expenseTotal),
    totals.expense,
  );
  check(
    'transactions.saving',
    'Aplicacoes detalhadas versus aplicacoes oficiais',
    cents(summary.savedApplied),
    totals.saving,
  );
  check(
    'transactions.redemption',
    'Resgates detalhados versus resgates oficiais',
    cents(summary.savedRedeemed),
    totals.redemption,
  );
  for (const category of month.categories) {
    check(
      `category.${category.id}`,
      `Gastos da categoria ${category.label}`,
      cents(category.total),
      detailTotals.expense.get(category.id) ?? 0,
    );
  }
  for (const source of month.incomeSources) {
    check(
      `source.${source.id}`,
      `Entradas da fonte ${source.label}`,
      cents(source.total),
      detailTotals.income.get(source.id) ?? 0,
    );
  }
  const duplicates = [...duplicateGroups.values()]
    .filter((indexes) => indexes.length > 1)
    .map((indexes) => ({ indexes }));
  const warnings: string[] = [];
  if (month.importMetadata?.detailCoverage !== 'complete') {
    warnings.push(
      month.importMetadata?.detailCoverage === 'partial'
        ? 'Cobertura parcial: o detalhamento pode nao representar todos os movimentos do resumo.'
        : 'Cobertura do detalhamento nao informada; a conciliacao pode estar incompleta.',
    );
  }
  if (unknownBanks)
    warnings.push(
      `${unknownBanks} lancamento(s) sem banco conhecido; a analise por banco e limitada.`,
    );
  if (outsideMonth)
    warnings.push(`${outsideMonth} lancamento(s) com data fora do mes ${month.id}.`);
  if (uncategorizedCount)
    warnings.push(`${uncategorizedCount} lancamento(s) sem categoria exigem revisao.`);
  if (duplicates.length)
    warnings.push(
      `${duplicates.length} grupo(s) de possiveis lancamentos duplicados; nenhum foi removido.`,
    );
  return {
    version: 1,
    status: checks.some((item) => item.difference !== 0)
      ? 'divergences'
      : warnings.length
        ? 'warnings'
        : 'ok',
    checks,
    uncategorized: {
      count: uncategorizedCount,
      total: uncategorizedTotal / 100,
      signedTotal: uncategorizedSigned / 100,
    },
    duplicates,
    transactionTotals: {
      income: totals.income / 100,
      expense: totals.expense / 100,
      saving: totals.saving / 100,
      redemption: totals.redemption / 100,
      cashIncome: cash.income / 100,
      cashExpense: cash.expense / 100,
    },
    warnings,
  };
}
