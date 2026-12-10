import {
  type ConfirmLoan,
  type CreateLoan,
  type CreatePerson,
  type CreateRepayment,
  confirmLoanSchema,
  createLoanSchema,
  createPersonSchema,
  createRepaymentSchema,
  type Loan,
  type LoanRepayment,
  loanLedgerSchema,
  loanSchema,
  loanToday,
  personSchema,
} from '@finance/contracts';
import type { Pool, PoolClient } from 'pg';

export class LoanError extends Error {
  constructor(
    public status: 400 | 404 | 409,
    message: string,
  ) {
    super(message);
  }
}

const loanColumns = `id, person_id AS "personId", principal_cents AS "principalCents",
  lent_on::text AS "lentOn", due_on::text AS "dueOn", description, source_key AS "sourceKey", confirmed_on::text AS "confirmedOn"`;
const paymentColumns = `id, loan_id AS "loanId", amount_cents AS "amountCents", paid_on::text AS "paidOn", method, note, source_key AS "sourceKey"`;
type LoanRow = Omit<Loan, 'repayments' | 'repaidCents' | 'remainingCents'>;

function sameRecord(existing: Record<string, unknown>, expected: Record<string, unknown>) {
  return Object.entries(expected).every(([key, value]) => existing[key] === value);
}

function assemble(row: LoanRow, repayments: LoanRepayment[]): Loan {
  const repaidCents = repayments.reduce((sum, payment) => sum + payment.amountCents, 0);
  return loanSchema.parse({
    ...row,
    repayments,
    repaidCents,
    remainingCents: row.principalCents - repaidCents,
  });
}

export function createLoanService(pool: Pool, today: () => string = loanToday) {
  async function transaction<T>(
    work: (client: PoolClient) => Promise<T>,
    snapshot = false,
  ): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query(snapshot ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      const code = (error as { code?: string }).code;
      if (code === '23505')
        throw new LoanError(409, 'ID ou fonte ja utilizados com dados diferentes.');
      if (code === '23503') throw new LoanError(404, 'Pessoa ou emprestimo nao encontrado.');
      throw error;
    } finally {
      client.release();
    }
  }

  async function readLoan(client: PoolClient, id: string, lock = false): Promise<LoanRow> {
    const { rows } = await client.query<LoanRow>(
      `SELECT ${loanColumns} FROM loans WHERE id = $1${lock ? ' FOR UPDATE' : ''}`,
      [id],
    );
    if (!rows[0]) throw new LoanError(404, 'Emprestimo nao encontrado.');
    return rows[0];
  }
  async function payments(client: PoolClient, id: string) {
    return (
      await client.query<LoanRepayment>(
        `SELECT ${paymentColumns} FROM loan_repayments WHERE loan_id = $1 ORDER BY paid_on, id`,
        [id],
      )
    ).rows;
  }

  return {
    async listLedger() {
      return transaction(async (client) => {
        const people = (await client.query('SELECT id, name FROM people ORDER BY name, id')).rows;
        const rows = (
          await client.query<LoanRow>(`SELECT ${loanColumns} FROM loans ORDER BY lent_on, id`)
        ).rows;
        const repayments = (
          await client.query<LoanRepayment>(
            `SELECT ${paymentColumns} FROM loan_repayments ORDER BY paid_on, id`,
          )
        ).rows;
        return loanLedgerSchema.parse({
          people,
          loans: rows.map((row) =>
            assemble(
              row,
              repayments.filter((payment) => payment.loanId === row.id),
            ),
          ),
        });
      }, true);
    },
    async getLoan(id: string) {
      return transaction(
        async (client) => assemble(await readLoan(client, id), await payments(client, id)),
        true,
      );
    },
    async createPerson(input: CreatePerson) {
      const data = createPersonSchema.parse(input);
      return transaction(async (client) => {
        const inserted = await client.query(
          'INSERT INTO people (id, name) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING id, name',
          [data.id, data.name],
        );
        const existing =
          inserted.rows[0] ??
          (await client.query('SELECT id, name FROM people WHERE id = $1', [data.id])).rows[0];
        if (!existing) throw new LoanError(409, 'Ja existe uma pessoa com esse nome.');
        if (!sameRecord(existing, data))
          throw new LoanError(409, 'Este cadastro ja existe com outros dados.');
        return { person: personSchema.parse(existing), created: inserted.rows.length > 0 };
      });
    },
    async createLoan(input: CreateLoan) {
      const data = createLoanSchema.parse(input);
      const expected = {
        id: data.id,
        personId: data.personId,
        principalCents: data.principalCents,
        lentOn: data.lentOn,
        dueOn: data.dueOn ?? null,
        description: data.description ?? '',
        sourceKey: data.sourceKey ?? null,
      };
      return transaction(async (client) => {
        const inserted = await client.query<LoanRow>(
          `INSERT INTO loans (id, person_id, principal_cents, lent_on, due_on, description, source_key)
          VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING RETURNING ${loanColumns}`,
          [
            data.id,
            data.personId,
            data.principalCents,
            data.lentOn,
            expected.dueOn,
            expected.description,
            expected.sourceKey,
          ],
        );
        const matches = inserted.rows.length
          ? inserted.rows
          : (
              await client.query<LoanRow>(
                `SELECT ${loanColumns} FROM loans WHERE id = $1 OR source_key = $2`,
                [data.id, expected.sourceKey],
              )
            ).rows;
        if (matches.length !== 1 || !sameRecord(matches[0], expected))
          throw new LoanError(409, 'ID ou fonte do emprestimo ja utilizados.');
        return {
          loan: assemble(matches[0], await payments(client, data.id)),
          created: inserted.rows.length > 0,
        };
      });
    },
    async addRepayment(id: string, input: CreateRepayment) {
      const data = createRepaymentSchema.parse(input);
      const expected = {
        id: data.id,
        loanId: id,
        amountCents: data.amountCents,
        paidOn: data.paidOn,
        method: data.method,
        note: data.note ?? '',
        sourceKey: data.sourceKey ?? null,
      };
      return transaction(async (client) => {
        // Serializes balance checks and confirmation snapshots on this loan.
        const row = await readLoan(client, id, true);
        const matches = (
          await client.query<LoanRepayment>(
            `SELECT ${paymentColumns} FROM loan_repayments WHERE id = $1 OR source_key = $2`,
            [data.id, expected.sourceKey],
          )
        ).rows;
        if (matches.length) {
          if (matches.length !== 1 || !sameRecord(matches[0], expected))
            throw new LoanError(409, 'ID ou fonte do pagamento ja utilizados.');
          return { loan: assemble(row, await payments(client, id)), created: false };
        }
        if (data.paidOn < row.lentOn) throw new LoanError(400, 'Pagamento anterior ao emprestimo.');
        const current = assemble(row, await payments(client, id));
        if (data.amountCents > current.remainingCents)
          throw new LoanError(409, 'Pagamento excede o saldo.');
        await client.query(
          `INSERT INTO loan_repayments (id, loan_id, amount_cents, paid_on, method, note, source_key) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
          [
            data.id,
            id,
            data.amountCents,
            data.paidOn,
            data.method,
            expected.note,
            expected.sourceKey,
          ],
        );
        await client.query('UPDATE loans SET confirmed_on = NULL WHERE id = $1', [id]);
        return {
          loan: assemble({ ...row, confirmedOn: null }, await payments(client, id)),
          created: true,
        };
      });
    },
    async confirmLoan(id: string, input: ConfirmLoan) {
      const data = confirmLoanSchema.parse(input);
      return transaction(async (client) => {
        const row = await readLoan(client, id, true);
        const current = assemble(row, await payments(client, id));
        if (data.repaidCents !== current.repaidCents)
          throw new LoanError(409, 'Total pago mudou; atualize o saldo antes de confirmar.');
        if (
          data.confirmedOn < row.lentOn ||
          data.confirmedOn > today() ||
          current.repayments.some((payment) => payment.paidOn > data.confirmedOn)
        ) {
          throw new LoanError(
            400,
            'Data de confirmacao deve abranger o emprestimo e os pagamentos, sem ser futura.',
          );
        }
        const created = row.confirmedOn !== data.confirmedOn;
        if (created)
          await client.query('UPDATE loans SET confirmed_on = $2 WHERE id = $1', [
            id,
            data.confirmedOn,
          ]);
        return { loan: { ...current, confirmedOn: data.confirmedOn }, created };
      });
    },
  };
}

export type LoanService = ReturnType<typeof createLoanService>;
