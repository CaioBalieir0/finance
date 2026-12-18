import { z } from 'zod';

const money = z.number().finite();
const nonNegativeMoney = money.nonnegative();

function isValidDate(value: string): boolean {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return (
    year > 0 &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function hasUniqueIds(items: Array<{ id: string }>): boolean {
  return new Set(items.map((item) => item.id)).size === items.length;
}

export const summarySchema = z.object({
  incomeTotal: nonNegativeMoney,
  expenseTotal: nonNegativeMoney,
  savedApplied: nonNegativeMoney,
  savedRedeemed: nonNegativeMoney,
  savedNet: money,
  statementIncomeTotal: nonNegativeMoney,
  statementExpenseTotal: nonNegativeMoney,
  loansLentTotal: nonNegativeMoney.optional(),
  loanRepaymentsTotal: nonNegativeMoney.optional(),
});

export const categorySchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  total: nonNegativeMoney,
});

export const incomeSourceSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  total: nonNegativeMoney,
});

const bankIdSchema = z
  .string()
  .min(1)
  .max(120)
  .refine((value) => value.trim().length > 0, 'Banco não pode ser vazio');
const bankLabelSchema = z
  .string()
  .min(1)
  .max(200)
  .refine((value) => value.trim().length > 0, 'Nome do banco não pode ser vazio');
const validDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data deve usar o formato YYYY-MM-DD')
  .refine(isValidDate, 'Data inválida');
const movementReferenceSchema = z
  .string()
  .min(1)
  .max(200)
  .refine((value) => value.trim().length > 0, 'Identificador vazio');

export const importMetadataSchema = z.object({
  detailCoverage: z.enum(['complete', 'partial']).optional(),
  sources: z
    .array(
      z
        .object({
          fileName: z.string().min(1).max(500).optional(),
          bankId: bankIdSchema.optional(),
          bankLabel: bankLabelSchema.optional(),
        })
        .refine((source) => (source.bankId == null) === (source.bankLabel == null), {
          path: ['bankLabel'],
          message: 'Banco exige ID e nome juntos, ou ambos desconhecidos',
        }),
    )
    .max(1000)
    .optional(),
  ignoredTransfers: z
    .array(
      z.object({
        date: validDateSchema.optional(),
        description: z.string().max(2000).optional(),
        amount: nonNegativeMoney,
        fromBankId: bankIdSchema.optional(),
        toBankId: bankIdSchema.optional(),
      }),
    )
    .max(10000)
    .optional(),
});

export const monthAuditSchema = z.object({
  version: z.literal(1),
  status: z.enum(['ok', 'warnings', 'divergences']),
  checks: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      expected: money,
      actual: money,
      difference: money,
    }),
  ),
  uncategorized: z.object({
    count: z.number().int().nonnegative(),
    total: nonNegativeMoney,
    signedTotal: money,
  }),
  duplicates: z.array(z.object({ indexes: z.array(z.number().int().nonnegative()) })),
  transactionTotals: z.object({
    income: nonNegativeMoney,
    expense: nonNegativeMoney,
    saving: nonNegativeMoney,
    redemption: nonNegativeMoney,
    cashIncome: nonNegativeMoney.optional(),
    cashExpense: nonNegativeMoney.optional(),
  }),
  warnings: z.array(z.string()),
});

export const transactionSchema = z
  .object({
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data deve usar o formato YYYY-MM-DD')
      .refine(isValidDate, 'Data inválida'),
    description: z.string().min(1),
    categoryId: z.string().min(1),
    note: z.string().optional().describe('Observação livre, separada da descrição original'),
    paymentMethod: z.enum(['card', 'pix', 'cash']).optional().describe('Omitir se desconhecido'),
    type: z.enum(['income', 'expense', 'saving', 'redemption']),
    amount: money,
    origin: z
      .literal('cash')
      .optional()
      .describe('Dinheiro explicito; omitir para banco ou legado desconhecido'),
    cashMovementId: z
      .string()
      .uuid()
      .toLowerCase()
      .optional()
      .describe('UUID interno estavel obrigatorio em cash; nunca um ID original bancario'),
    loanMovementId: z.string().uuid().toLowerCase().optional(),
    bankId: bankIdSchema.nullable().optional(),
    bankLabel: bankLabelSchema.nullable().optional(),
    accountId: movementReferenceSchema.optional(),
    sourceId: movementReferenceSchema.optional(),
  })
  .refine((transaction) => (transaction.bankId == null) === (transaction.bankLabel == null), {
    path: ['bankLabel'],
    message: 'Banco exige ID e nome juntos, ou ambos desconhecidos',
  })
  .refine((transaction) => !transaction.accountId || transaction.bankId != null, {
    path: ['accountId'],
    message: 'Conta exige banco conhecido',
  })
  .refine((transaction) => !transaction.sourceId || Boolean(transaction.accountId), {
    path: ['sourceId'],
    message: 'ID original exige conta e banco conhecidos',
  })
  .superRefine((transaction, context) => {
    const issue = (path: string, message: string) =>
      context.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    if (
      transaction.paymentMethod !== undefined &&
      (transaction.paymentMethod === 'cash') !== (transaction.origin === 'cash')
    )
      issue('paymentMethod', 'A forma de pagamento deve ser compatível com a origem em dinheiro');
    if (transaction.origin === 'cash') {
      if (!transaction.cashMovementId)
        issue('cashMovementId', 'Dinheiro exige UUID interno estavel, separado do ID bancario');
      for (const field of ['bankId', 'bankLabel', 'accountId', 'sourceId'] as const)
        if (transaction[field] != null)
          issue(field, 'Lancamento em dinheiro nao pode ter banco, conta ou ID original bancario');
      if (transaction.type !== 'income' && transaction.type !== 'expense')
        issue('type', 'Dinheiro aceita somente entradas e gastos');
    } else if (transaction.cashMovementId) {
      issue('origin', 'UUID de dinheiro exige origem cash explicita');
    }
  });

const monthFieldsSchema = z.object({
  id: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'ID deve usar o formato YYYY-MM'),
  label: z.string().min(1),
  currency: z.literal('BRL'),
  summary: summarySchema,
  categories: z.array(categorySchema),
  incomeSources: z.array(incomeSourceSchema),
  transactions: z.array(transactionSchema),
  importMetadata: importMetadataSchema.nullable().optional(),
});

function validateMonth(month: z.infer<typeof monthFieldsSchema>, context: z.RefinementCtx) {
  const cash = { income: 0, expense: 0 };
  for (const transaction of month.transactions) {
    if (
      transaction.origin === 'cash' &&
      (transaction.type === 'income' || transaction.type === 'expense')
    )
      cash[transaction.type] += Math.round(Math.abs(transaction.amount) * 100);
  }
  const bankLabels = new Map<string, string>();
  const banks = [
    ...month.transactions.map((transaction, index) => ({
      ...transaction,
      path: ['transactions', index, 'bankLabel'],
    })),
    ...(month.importMetadata?.sources ?? []).map((source, index) => ({
      ...source,
      path: ['importMetadata', 'sources', index, 'bankLabel'],
    })),
  ];
  for (const bank of banks) {
    if (bank.bankId == null || bank.bankLabel == null) continue;
    if (bankLabels.has(bank.bankId) && bankLabels.get(bank.bankId) !== bank.bankLabel) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: bank.path,
        message: 'O mesmo banco deve usar o mesmo nome em todo o mês',
      });
    }
    bankLabels.set(bank.bankId, bank.bankLabel);
  }
  if (!hasUniqueIds(month.categories)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['categories'],
      message: 'Categorias não podem ter IDs duplicados',
    });
  }
  if (!hasUniqueIds(month.incomeSources)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['incomeSources'],
      message: 'Fontes de entrada não podem ter IDs duplicados',
    });
  }

  const categoryTotal = month.categories.reduce((sum, category) => sum + category.total, 0);
  if (Math.abs(categoryTotal - month.summary.expenseTotal) > 0.01) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['categories'],
      message: `Categorias somam R$ ${categoryTotal.toFixed(2)}, mas o gasto oficial é R$ ${month.summary.expenseTotal.toFixed(2)}`,
    });
  }

  const incomeSourceTotal = month.incomeSources.reduce((sum, source) => sum + source.total, 0);
  if (Math.abs(incomeSourceTotal - month.summary.incomeTotal) > 0.01) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['incomeSources'],
      message: `Fontes somam R$ ${incomeSourceTotal.toFixed(2)}, mas as entradas operacionais são R$ ${month.summary.incomeTotal.toFixed(2)}`,
    });
  }

  if (
    Math.abs(month.summary.savedNet - (month.summary.savedApplied - month.summary.savedRedeemed)) >
    0.01
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['summary', 'savedNet'],
      message: 'Guardado líquido deve ser aplicações menos resgates',
    });
  }
  if (
    Math.abs(
      month.summary.statementIncomeTotal -
        (month.summary.incomeTotal -
          cash.income / 100 +
          month.summary.savedRedeemed +
          (month.summary.loanRepaymentsTotal ?? 0)),
    ) > 0.01
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['summary', 'statementIncomeTotal'],
      message:
        'Entradas do extrato excluem dinheiro e incluem resgates e principal devolvido (loanRepaymentsTotal)',
    });
  }
  if (
    Math.abs(
      month.summary.statementExpenseTotal -
        (month.summary.expenseTotal -
          cash.expense / 100 +
          month.summary.savedApplied +
          (month.summary.loansLentTotal ?? 0)),
    ) > 0.01
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['summary', 'statementExpenseTotal'],
      message:
        'Saidas do extrato excluem dinheiro e incluem aplicacoes e principal emprestado (loansLentTotal)',
    });
  }

  const knownIds = new Set([...month.categories, ...month.incomeSources].map((item) => item.id));
  for (const [index, transaction] of month.transactions.entries()) {
    if (!knownIds.has(transaction.categoryId)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['transactions', index, 'categoryId'],
        message: 'Lançamento referencia uma categoria ou fonte inexistente',
      });
    }
    const shouldBePositive = transaction.type === 'income' || transaction.type === 'redemption';
    if (
      (shouldBePositive && transaction.amount <= 0) ||
      (!shouldBePositive && transaction.amount >= 0)
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['transactions', index, 'amount'],
        message: `Valor de ${transaction.type} deve usar o sinal correto`,
      });
    }
  }
}

// Import input deliberately excludes audit: client-provided audit is stripped, not trusted.
export const monthImportSchema = monthFieldsSchema.superRefine(validateMonth);
export const monthBatchImportSchema = monthFieldsSchema
  .extend({ importId: z.string().uuid().toLowerCase() })
  .superRefine((month, context) => {
    validateMonth(month, context);
    const issue = (path: (string | number)[], message: string) =>
      context.addIssue({ code: z.ZodIssueCode.custom, path, message });
    const cents = (value: number) => Math.round(Math.abs(value) * 100);
    const precise = (value: number) =>
      Number.isSafeInteger(cents(value)) && Math.abs(value) === cents(value) / 100;
    const values = [
      ...Object.values(month.summary),
      ...month.categories.map((item) => item.total),
      ...month.incomeSources.map((item) => item.total),
      ...month.transactions.map((item) => item.amount),
      ...(month.importMetadata?.ignoredTransfers ?? []).map((item) => item.amount),
    ];
    if (!values.every(precise))
      issue(['summary'], 'Valores devem ter no maximo duas casas decimais e centavos seguros');
    if (month.importMetadata?.detailCoverage !== 'complete')
      issue(
        ['importMetadata', 'detailCoverage'],
        'O lote exige detalhamento completo dos valores enviados',
      );
    if (!month.transactions.length) issue(['transactions'], 'Lote deve conter lancamentos');
    if (month.summary.loansLentTotal || month.summary.loanRepaymentsTotal)
      issue(
        ['summary'],
        'Principal bancario deve ser detalhado como gasto ou renda com loanMovementId, nao em agregados legados',
      );
    const totals = { income: 0, expense: 0, saving: 0, redemption: 0 };
    const cash = { income: 0, expense: 0 };
    const details = { income: new Map<string, number>(), expense: new Map<string, number>() };
    for (const [index, item] of month.transactions.entries()) {
      if (item.origin !== 'cash' && (!item.bankId || !item.bankLabel || !item.accountId))
        issue(
          ['transactions', index, 'accountId'],
          'Lote exige banco e identificador opaco da conta em cada lancamento',
        );
      if (!item.date.startsWith(`${month.id}-`))
        issue(['transactions', index, 'date'], 'Lancamento fora do mes do lote');
      totals[item.type] += cents(item.amount);
      if (item.origin === 'cash' && (item.type === 'income' || item.type === 'expense'))
        cash[item.type] += cents(item.amount);
      if (item.type === 'income' || item.type === 'expense') {
        const list = item.type === 'income' ? month.incomeSources : month.categories;
        if (!list.some((entry) => entry.id === item.categoryId))
          issue(
            ['transactions', index, 'categoryId'],
            'Tipo exige categoria ou fonte correspondente',
          );
        const detail = details[item.type];
        detail.set(item.categoryId, (detail.get(item.categoryId) ?? 0) + cents(item.amount));
      }
    }
    for (const [type, expected] of [
      ['income', month.summary.incomeTotal],
      ['expense', month.summary.expenseTotal],
      ['saving', month.summary.savedApplied],
      ['redemption', month.summary.savedRedeemed],
    ] as const) {
      if (!Number.isSafeInteger(totals[type]) || totals[type] !== cents(expected))
        issue(['summary'], `Detalhamento de ${type} nao fecha com o resumo do lote`);
    }
    for (const [type, list] of [
      ['income', month.incomeSources],
      ['expense', month.categories],
    ] as const) {
      for (const item of list)
        if ((details[type].get(item.id) ?? 0) !== cents(item.total))
          issue(
            [type === 'income' ? 'incomeSources' : 'categories'],
            'Detalhamento deve fechar exatamente com cada categoria ou fonte',
          );
    }
    if (
      Math.round(month.summary.savedNet * 100) !== totals.saving - totals.redemption ||
      cents(month.summary.statementIncomeTotal) !==
        totals.income - cash.income + totals.redemption ||
      cents(month.summary.statementExpenseTotal) !== totals.expense - cash.expense + totals.saving
    )
      issue(['summary'], 'Totais do lote devem fechar exatamente em centavos');
  });
export type MonthBatchImport = z.infer<typeof monthBatchImportSchema>;
export const monthSchema = monthFieldsSchema
  .extend({ audit: monthAuditSchema.optional() })
  .superRefine(validateMonth);

export const monthImportResponseSchema = z.object({
  month: monthSchema,
  imported: z.boolean(),
  importId: z.string().uuid(),
  addedTransactions: z.number().int().nonnegative(),
  duplicateTransactions: z.number().int().nonnegative(),
});

export type Summary = z.infer<typeof summarySchema>;
export type Category = z.infer<typeof categorySchema>;
export type IncomeSource = z.infer<typeof incomeSourceSchema>;
export type Transaction = z.infer<typeof transactionSchema>;
export type Month = z.infer<typeof monthSchema>;
export type ImportMetadata = z.infer<typeof importMetadataSchema>;
export type MonthAudit = z.infer<typeof monthAuditSchema>;

export const LOAN_TIME_ZONE = 'America/Sao_Paulo';

export function loanToday(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: LOAN_TIME_ZONE,
    calendar: 'gregory',
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const date = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${date.year}-${date.month}-${date.day}`;
}

export const loanDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(isValidDate, 'Data invalida');
const uuid = z.string().uuid().toLowerCase();
const cents = z.number().int().min(0).max(2147483647);
const sourceKey = z
  .string()
  .min(1)
  .refine((value) => value.trim().length > 0, 'Fonte vazia');
const loanFields = {
  id: uuid,
  personId: uuid,
  principalCents: cents.positive(),
  lentOn: loanDateSchema,
  dueOn: loanDateSchema.nullable(),
  description: z.string(),
  sourceKey: sourceKey.nullable(),
};
export const personSchema = z.object({
  id: uuid,
  name: z
    .string()
    .min(1)
    .refine((value) => value.trim().length > 0, 'Nome vazio'),
});
export function normalizePersonName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

export const createPersonSchema = personSchema
  .extend({ name: personSchema.shape.name.transform(normalizePersonName) })
  .strict();
export const createLoanSchema = z
  .object({
    ...loanFields,
    dueOn: loanDateSchema.optional(),
    description: z.string().optional(),
    sourceKey: sourceKey.optional(),
    purposeConfirmed: z.literal(true),
  })
  .strict()
  .refine((value) => !value.dueOn || value.dueOn >= value.lentOn, {
    path: ['dueOn'],
    message: 'Vencimento anterior ao emprestimo',
  });
export const repaymentMethodSchema = z.enum(['pix', 'transfer', 'cash', 'other']);
export const loanRepaymentSchema = z.object({
  id: uuid,
  loanId: uuid,
  amountCents: cents.positive(),
  paidOn: loanDateSchema,
  method: repaymentMethodSchema,
  note: z.string(),
  sourceKey: sourceKey.nullable(),
});
export const createRepaymentSchema = loanRepaymentSchema
  .omit({ loanId: true })
  .extend({
    note: z.string().optional(),
    sourceKey: sourceKey.optional(),
    receivedConfirmed: z.literal(true),
  })
  .strict();
export const confirmLoanSchema = z
  .object({ confirmedOn: loanDateSchema, repaidCents: cents })
  .strict();
export const loanSchema = z.object({
  ...loanFields,
  confirmedOn: loanDateSchema.nullable(),
  repayments: z.array(loanRepaymentSchema),
  repaidCents: cents,
  remainingCents: cents,
});
export const loanLedgerSchema = z.object({
  people: z.array(personSchema),
  loans: z.array(loanSchema),
});
export type Person = z.infer<typeof personSchema>;
export type Loan = z.infer<typeof loanSchema>;
export type LoanRepayment = z.infer<typeof loanRepaymentSchema>;
export type CreatePerson = z.infer<typeof createPersonSchema>;
export type CreateLoan = z.infer<typeof createLoanSchema>;
export type CreateRepayment = z.infer<typeof createRepaymentSchema>;
export type ConfirmLoan = z.infer<typeof confirmLoanSchema>;

export function visibleCategories(month: Month, includeUncategorized: boolean): Category[] {
  return month.categories.filter(
    (category) => includeUncategorized || category.id !== 'sem-categoria',
  );
}

export function displayedExpenseTotal(month: Month, includeUncategorized: boolean): number {
  return visibleCategories(month, includeUncategorized).reduce(
    (sum, category) => sum + category.total,
    0,
  );
}
