import type { Loan, Month, Person, Transaction } from '@finance/contracts';

const lentCategory = { id: 'emprestimos-concedidos', label: 'Empréstimos concedidos' };
const repaymentSource = { id: 'devolucoes-emprestimos', label: 'Devoluções de empréstimos' };
const methods = { pix: 'Pix', transfer: 'Transferência', cash: 'Dinheiro', other: 'Outro' };
const addMoney = (value: number, cents: number) => (Math.round(value * 100) + cents) / 100;

// Read-only projection: statement totals remain bank data, even when cash is included in gains.
export function composeLoanMonths(
  months: Month[],
  ledger: { people: Person[]; loans: Loan[] },
): Month[] {
  const people = new Map(ledger.people.map((person) => [person.id, person.name]));
  const movements = new Map<string, Transaction & { bank: boolean }>();
  for (const loan of ledger.loans) {
    const person = people.get(loan.personId);
    if (!person) throw new Error('Pessoa do empréstimo não encontrada. Atualize o histórico.');
    const entries: Array<Transaction & { bank: boolean }> = [
      {
        loanMovementId: loan.id,
        date: loan.lentOn,
        description: `Empréstimo para ${person}${loan.description ? ` · ${loan.description}` : ''}`,
        categoryId: lentCategory.id,
        type: 'expense',
        amount: -loan.principalCents / 100,
        bank: true,
      },
      ...loan.repayments.map((payment) => ({
        loanMovementId: payment.id,
        date: payment.paidOn,
        description: `Devolução de ${person} · ${methods[payment.method]}${payment.note ? ` · ${payment.note}` : ''}`,
        categoryId: repaymentSource.id,
        type: 'income' as const,
        amount: payment.amountCents / 100,
        ...(payment.method === 'cash' ? { origin: 'cash' as const } : {}),
        bank: payment.method !== 'cash',
      })),
    ];
    for (const entry of entries) {
      const key = `${entry.type}:${entry.loanMovementId}`;
      if (movements.has(key))
        throw new Error(
          'Há identificadores repetidos no histórico de empréstimos. Confira os registros.',
        );
      movements.set(key, entry);
    }
  }

  const result = new Map(months.map((month) => [month.id, structuredClone(month)]));
  const linked = new Set<string>();
  for (const month of result.values()) {
    for (const transaction of month.transactions) {
      if (!transaction.loanMovementId) continue;
      const key = `${transaction.type}:${transaction.loanMovementId}`;
      const movement = movements.get(key);
      if (
        !movement ||
        linked.has(key) ||
        transaction.date !== movement.date ||
        transaction.date.slice(0, 7) !== month.id ||
        transaction.type !== movement.type ||
        Math.round(transaction.amount * 100) !== Math.round(movement.amount * 100)
      ) {
        throw new Error(
          `O vínculo de empréstimo em ${month.label} está divergente ou repetido. Confira a importação e o histórico antes de somar os valores.`,
        );
      }
      linked.add(key);
    }
    for (const [amount, items, category, totalKey] of [
      [month.summary.loansLentTotal ?? 0, month.categories, lentCategory, 'expenseTotal'],
      [month.summary.loanRepaymentsTotal ?? 0, month.incomeSources, repaymentSource, 'incomeTotal'],
    ] as const) {
      if (!amount) continue;
      const existing = items.find((item) => item.id === category.id);
      if (existing) existing.total = addMoney(existing.total, Math.round(amount * 100));
      else items.push({ ...category, total: amount });
      month.summary[totalKey] = addMoney(month.summary[totalKey], Math.round(amount * 100));
    }
  }

  for (const [id, { bank, ...movement }] of movements) {
    if (linked.has(id)) continue;
    const monthId = movement.date.slice(0, 7);
    let month = result.get(monthId);
    if (!month) {
      month = {
        id: monthId,
        label: `${monthId.slice(5)} de ${monthId.slice(0, 4)}`,
        currency: 'BRL',
        summary: {
          incomeTotal: 0,
          expenseTotal: 0,
          savedApplied: 0,
          savedRedeemed: 0,
          savedNet: 0,
          statementIncomeTotal: 0,
          statementExpenseTotal: 0,
        },
        categories: [],
        incomeSources: [],
        transactions: [],
      };
      result.set(monthId, month);
    }
    const expense = movement.type === 'expense';
    const legacyTotal = expense ? month.summary.loansLentTotal : month.summary.loanRepaymentsTotal;
    if (bank && legacyTotal) {
      throw new Error(
        `É necessário conciliar os empréstimos de ${month.label}: há principal no resumo bancário e no histórico sem vínculo explícito. Detalhe os movimentos importados com loanMovementId, incluindo-os nos gastos ou ganhos e retirando-os dos agregados antigos.`,
      );
    }
    const items = expense ? month.categories : month.incomeSources;
    const category = expense ? lentCategory : repaymentSource;
    const cents = Math.abs(Math.round(movement.amount * 100));
    const existing = items.find((item) => item.id === category.id);
    if (existing) existing.total = addMoney(existing.total, cents);
    else items.push({ ...category, total: cents / 100 });
    const totalKey = expense ? 'expenseTotal' : 'incomeTotal';
    month.summary[totalKey] = addMoney(month.summary[totalKey], cents);
    month.transactions.push(movement);
  }
  return [...result.values()].sort((a, b) => b.id.localeCompare(a.id));
}
