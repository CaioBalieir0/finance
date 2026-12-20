import type { Month } from '@finance/contracts';

function pick<T, K extends keyof T>(value: T, keys: readonly K[]): Pick<T, K> {
  return Object.fromEntries(keys.map((key) => [key, value[key]])) as Pick<T, K>;
}

export function createMonthExport(months: Month[], allMonths: boolean) {
  // Every nested object is allowlisted: UI rows and runtime API properties are not export data.
  const documents = months.map((month) => ({
    ...pick(month, ['id', 'label', 'currency']),
    summary: pick(month.summary, [
      'incomeTotal',
      'expenseTotal',
      'savedApplied',
      'savedRedeemed',
      'savedNet',
      'statementIncomeTotal',
      'statementExpenseTotal',
      'loansLentTotal',
      'loanRepaymentsTotal',
    ]),
    categories: month.categories.map((item) => pick(item, ['id', 'label', 'total'])),
    incomeSources: month.incomeSources.map((item) => pick(item, ['id', 'label', 'total'])),
    transactions: month.transactions.map((item) =>
      pick(item, [
        'date',
        'description',
        'note',
        'paymentMethod',
        'categoryId',
        'type',
        'amount',
        'origin',
        'cashMovementId',
        'bankId',
        'bankLabel',
        'accountId',
        'sourceId',
        'loanMovementId',
      ]),
    ),
    importMetadata:
      month.importMetadata == null
        ? month.importMetadata
        : {
            detailCoverage: month.importMetadata.detailCoverage,
            sources: month.importMetadata.sources?.map((item) =>
              pick(item, ['fileName', 'bankId', 'bankLabel']),
            ),
            ignoredTransfers: month.importMetadata.ignoredTransfers?.map((item) =>
              pick(item, ['date', 'description', 'amount', 'fromBankId', 'toBankId']),
            ),
          },
    audit:
      month.audit == null
        ? month.audit
        : {
            ...pick(month.audit, ['version', 'status']),
            checks: month.audit.checks.map((item) =>
              pick(item, ['id', 'label', 'expected', 'actual', 'difference']),
            ),
            uncategorized: pick(month.audit.uncategorized, ['count', 'total', 'signedTotal']),
            duplicates: month.audit.duplicates.map((item) => ({ indexes: [...item.indexes] })),
            transactionTotals: pick(month.audit.transactionTotals, [
              'income',
              'expense',
              'saving',
              'redemption',
              'cashIncome',
              'cashExpense',
            ]),
            warnings: [...month.audit.warnings],
          },
  }));
  return {
    name: `financas-${allMonths ? 'todos-os-meses' : months[0].id}.json`,
    blob: new Blob([JSON.stringify(allMonths ? { months: documents } : documents[0], null, 2)], {
      type: 'application/json;charset=utf-8',
    }),
  };
}
