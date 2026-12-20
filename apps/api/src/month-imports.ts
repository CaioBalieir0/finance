import { createHash } from 'node:crypto';
import { type Month, monthBatchImportSchema, type Transaction } from '@finance/contracts';
import { auditedMonth } from './finance';

export class MonthImportError extends Error {
  readonly status = 409;
}

export function batchFingerprint(input: unknown): string {
  const canonical = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value)
          .filter(([, item]) => item !== undefined)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, item]) => [key, canonical(item)]),
      );
    return value;
  };
  return createHash('sha256')
    .update(JSON.stringify(canonical(monthBatchImportSchema.parse(input))))
    .digest('hex');
}

export function mergeMonthBatch(existing: Month | undefined, input: unknown) {
  const batch = monthBatchImportSchema.parse(input);
  const cents = (value: number) => Math.round(Math.abs(value) * 100);
  const reais = (value: number) => {
    const amount = value / 100;
    if (!Number.isSafeInteger(value) || Math.round(amount * 100) !== value)
      throw new MonthImportError('Total fora dos limites de representacao exata em centavos.');
    return amount;
  };
  const normalizedDescription = (value: string) =>
    value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
  const identity = (item: Transaction) =>
    item.origin === 'cash'
      ? JSON.stringify(['cash', item.cashMovementId])
      : item.sourceId && item.accountId && item.bankId
        ? JSON.stringify(['bank', item.bankId, item.accountId, item.sourceId])
        : null;
  const signature = (item: Transaction) =>
    JSON.stringify([
      item.date,
      normalizedDescription(item.description),
      cents(item.amount),
      item.type,
    ]);
  const equivalent = (left: Transaction, right: Transaction) =>
    signature(left) === signature(right) &&
    left.categoryId === right.categoryId &&
    left.note === right.note &&
    (left.paymentMethod ?? left.origin) === (right.paymentMethod ?? right.origin) &&
    (left.loanMovementId ?? null) === (right.loanMovementId ?? null) &&
    (left.bankLabel ?? null) === (right.bankLabel ?? null);
  const compatibleOrigin = (left: Transaction, right: Transaction) =>
    (left.origin === 'cash') === (right.origin === 'cash') &&
    (left.bankId == null || right.bankId == null || left.bankId === right.bankId) &&
    (!left.accountId || !right.accountId || left.accountId === right.accountId);
  const current = existing ? auditedMonth(existing) : undefined;
  if (current) {
    const values = [
      ...Object.values(current.summary),
      ...current.categories.map((item) => item.total),
      ...current.incomeSources.map((item) => item.total),
      ...current.transactions.map((item) => item.amount),
    ];
    if (
      !values.every(
        (value) => Number.isSafeInteger(cents(value)) && Math.abs(value) === cents(value) / 100,
      )
    )
      throw new MonthImportError(
        'Mes existente exige conciliacao de centavos antes de acrescentar lotes.',
      );
  }
  if (current && current.id !== batch.id)
    throw new MonthImportError('Mes do lote difere do documento existente.');
  if (
    current &&
    (current.importMetadata?.detailCoverage !== 'complete' ||
      current.audit?.checks.some((check) => check.difference !== 0) ||
      current.summary.loansLentTotal ||
      current.summary.loanRepaymentsTotal ||
      current.transactions.some((item) => !item.date.startsWith(`${current.id}-`)))
  ) {
    throw new MonthImportError(
      'Mes existente incompleto ou nao conciliado; reconcilie os dados antigos antes de acrescentar lotes.',
    );
  }
  const categories = (current?.categories ?? []).map((item) => ({ ...item }));
  const incomeSources = (current?.incomeSources ?? []).map((item) => ({ ...item }));
  for (const [target, incoming] of [
    [categories, batch.categories],
    [incomeSources, batch.incomeSources],
  ] as const) {
    for (const item of incoming) {
      const match = target.find((entry) => entry.id === item.id);
      if (match && match.label !== item.label)
        throw new MonthImportError('Categoria ou fonte usa nome diferente do ja importado.');
      if (!match) target.push({ ...item, total: 0 });
    }
  }
  const bankLabels = new Map<string, string>();
  for (const item of [
    ...(current?.transactions ?? []),
    ...(current?.importMetadata?.sources ?? []),
    ...batch.transactions,
    ...(batch.importMetadata?.sources ?? []),
  ]) {
    if (item.bankId == null || item.bankLabel == null) continue;
    if (bankLabels.has(item.bankId) && bankLabels.get(item.bankId) !== item.bankLabel)
      throw new MonthImportError('Banco usa nome diferente do ja importado.');
    bankLabels.set(item.bankId, item.bankLabel);
  }
  const transactions = [...(current?.transactions ?? [])];
  const byIdentity = new Map<string, Transaction>();
  const candidates = new Map<string, Transaction[]>();
  const loanLinks = new Set<string>();
  const remember = (item: Transaction) => {
    const id = identity(item);
    if (id) {
      if (byIdentity.has(id))
        throw new MonthImportError('Identidade repetida nos dados existentes.');
      byIdentity.set(id, item);
    }
    const key = signature(item);
    candidates.set(key, [...(candidates.get(key) ?? []), item]);
    if (item.loanMovementId) {
      if (loanLinks.has(item.loanMovementId))
        throw new MonthImportError('Vinculo de emprestimo repetido.');
      loanLinks.add(item.loanMovementId);
    }
  };
  transactions.forEach(remember);
  const seenInBatch = new Set<string>();
  let duplicateTransactions = 0;
  const added: Transaction[] = [];
  for (const item of batch.transactions) {
    const id = identity(item);
    if (id && seenInBatch.has(id))
      throw new MonthImportError('Identidade repetida dentro do lote.');
    if (id) seenInBatch.add(id);
    const match = id ? byIdentity.get(id) : undefined;
    if (match) {
      if (!equivalent(match, item))
        throw new MonthImportError('Mesma identidade de movimento com dados diferentes.');
      duplicateTransactions++;
      continue;
    }
    if (
      (candidates.get(signature(item)) ?? []).some(
        (entry) => compatibleOrigin(entry, item) && (!identity(entry) || !id),
      )
    )
      throw new MonthImportError(
        'Possivel sobreposicao sem ID original confiavel; concilie antes de reenviar.',
      );
    if (item.loanMovementId && loanLinks.has(item.loanMovementId))
      throw new MonthImportError('Vinculo de emprestimo ja contabilizado.');
    remember(item);
    transactions.push(item);
    added.push(item);
  }
  const totals = {
    income: cents(current?.summary.incomeTotal ?? 0),
    expense: cents(current?.summary.expenseTotal ?? 0),
    saving: cents(current?.summary.savedApplied ?? 0),
    redemption: cents(current?.summary.savedRedeemed ?? 0),
  };
  for (const item of added) {
    totals[item.type] += cents(item.amount);
    if (item.type === 'income' || item.type === 'expense') {
      const target = (item.type === 'income' ? incomeSources : categories).find(
        (entry) => entry.id === item.categoryId,
      );
      if (!target) throw new MonthImportError('Categoria ou fonte inexistente.');
      target.total = reais(cents(target.total) + cents(item.amount));
    }
  }
  const cash = { income: 0, expense: 0 };
  for (const item of transactions) {
    if (item.origin === 'cash' && (item.type === 'income' || item.type === 'expense'))
      cash[item.type] += cents(item.amount);
  }
  if (
    !Object.values(totals).every(Number.isSafeInteger) ||
    !Number.isSafeInteger(totals.income + totals.redemption) ||
    !Number.isSafeInteger(totals.expense + totals.saving)
  )
    throw new MonthImportError('Totais consolidados fora dos limites do contrato.');
  const metadata = {
    detailCoverage: 'complete',
    sources: [
      ...(current?.importMetadata?.sources ?? []),
      ...(batch.importMetadata?.sources ?? []),
    ],
    ignoredTransfers: [
      ...(current?.importMetadata?.ignoredTransfers ?? []),
      ...(batch.importMetadata?.ignoredTransfers ?? []),
    ],
  };
  const month = auditedMonth({
    id: batch.id,
    label: current?.label ?? batch.label,
    currency: batch.currency,
    categories,
    incomeSources,
    transactions,
    importMetadata: metadata,
    summary: {
      incomeTotal: reais(totals.income),
      expenseTotal: reais(totals.expense),
      savedApplied: reais(totals.saving),
      savedRedeemed: reais(totals.redemption),
      savedNet: reais(totals.saving - totals.redemption),
      statementIncomeTotal: reais(totals.income - cash.income + totals.redemption),
      statementExpenseTotal: reais(totals.expense - cash.expense + totals.saving),
    },
  });
  if (month.audit?.checks.some((check) => check.difference !== 0))
    throw new MonthImportError(
      'Consolidacao perdeu precisao em centavos; nenhum valor foi gravado.',
    );
  return { month, addedTransactions: added.length, duplicateTransactions };
}
