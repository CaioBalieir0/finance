import { createLoanSchema, createRepaymentSchema } from '@finance/contracts';
import type { Pool } from 'pg';
import { describe, expect, it } from 'vitest';
import { createLoanService } from './loans';

const personId = '00000000-0000-4000-8000-000000000001';
const id = '00000000-0000-4000-8000-000000000002';
const paymentId = '00000000-0000-4000-8000-000000000003';
const loan = {
  id,
  personId,
  principalCents: 100,
  lentOn: '2026-01-01',
  dueOn: null,
  description: '',
  sourceKey: null,
  confirmedOn: '2026-01-01',
};
const payment = {
  id: paymentId,
  loanId: id,
  amountCents: 40,
  paidOn: '2026-01-02',
  method: 'cash' as const,
  note: '',
  sourceKey: null,
};
const input = {
  id: paymentId,
  amountCents: 40,
  paidOn: '2026-01-02',
  method: 'cash' as const,
  receivedConfirmed: true as const,
};

// Only query results are simulated; no PostgreSQL instance is needed.
function database(results: unknown[][]) {
  const statements: string[] = [];
  const query = async (sql: string) => {
    statements.push(sql);
    if (/^(BEGIN|COMMIT|ROLLBACK)/.test(sql)) return { rows: [] };
    const rows = results.shift();
    if (!rows) throw new Error(`Unexpected SQL: ${sql}`);
    return { rows };
  };
  const pool = { connect: async () => ({ query, release() {} }) } as unknown as Pool;
  return { service: createLoanService(pool), statements };
}

describe('emprestimos', () => {
  it('exige centavos inteiros positivos e datas validas', () => {
    const creation = {
      id,
      personId,
      principalCents: 100,
      lentOn: '2026-01-01',
      purposeConfirmed: true,
    };
    expect(createLoanSchema.safeParse(creation).success).toBe(true);
    expect(createRepaymentSchema.safeParse(input).success).toBe(true);
    for (const amount of [0, -1, 1.5]) {
      expect(createLoanSchema.safeParse({ ...creation, principalCents: amount }).success).toBe(
        false,
      );
      expect(createRepaymentSchema.safeParse({ ...input, amountCents: amount }).success).toBe(
        false,
      );
    }
    expect(createLoanSchema.safeParse({ ...creation, lentOn: '2026-02-30' }).success).toBe(false);
    expect(createRepaymentSchema.safeParse({ ...input, paidOn: '2026-02-30' }).success).toBe(false);
  });

  it('reduz o saldo e invalida a conferencia anterior ao receber pagamento', async () => {
    const { service } = database([[loan], [], [], [payment], [], [payment]]);
    const result = await service.addRepayment(id, input);
    expect(result.created).toBe(true);
    expect(result.loan).toMatchObject({ repaidCents: 40, remainingCents: 60, confirmedOn: null });
  });

  it('nao duplica um pagamento reenviado apos a quitacao', async () => {
    const paid = { ...payment, amountCents: 100 };
    const { service, statements } = database([[loan], [paid], [paid]]);
    const result = await service.addRepayment(id, { ...input, amountCents: 100 });
    expect(result.created).toBe(false);
    expect(result.loan.remainingCents).toBe(0);
    expect(result.loan.repayments).toEqual([paid]);
    expect(statements.some((sql) => sql.startsWith('INSERT'))).toBe(false);
  });

  it('rejeita pagamento acima do saldo e desfaz a transacao', async () => {
    const { service, statements } = database([[loan], [], [payment]]);
    await expect(
      service.addRepayment(id, { ...input, id: personId, amountCents: 61 }),
    ).rejects.toMatchObject({ status: 409 });
    expect(statements.at(-1)).toBe('ROLLBACK');
    expect(statements.some((sql) => sql.startsWith('INSERT'))).toBe(false);
  });
});
