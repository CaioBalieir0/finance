import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { Hono } from 'hono';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const url = process.env.MONTH_IMPORT_TEST_DATABASE_URL;

describe.skipIf(!url)('importacao com PostgreSQL isolado', () => {
  const pool = new Pool({ connectionString: url });
  let app: Hono;
  const transaction = {
    date: '2026-12-01',
    description: 'Mercado',
    categoryId: 'compras',
    type: 'expense',
    amount: -10,
    bankId: 'itau',
    bankLabel: 'Itau',
    accountId: 'principal',
    sourceId: 'movimento-1',
  };
  const batch = (transactions = [transaction]) => {
    const total = transactions.reduce((sum, item) => sum + Math.abs(item.amount), 0);
    return {
      importId: randomUUID(),
      id: '2026-12',
      label: '12 de 2026',
      currency: 'BRL',
      summary: {
        incomeTotal: 0,
        expenseTotal: total,
        savedApplied: 0,
        savedRedeemed: 0,
        savedNet: 0,
        statementIncomeTotal: 0,
        statementExpenseTotal: total,
      },
      categories: [{ id: 'compras', label: 'Compras', total }],
      incomeSources: [],
      transactions,
      importMetadata: { detailCoverage: 'complete' },
    };
  };
  const post = (input: unknown) =>
    app.request('/api/months/import', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
  const cashInput = () => ({
    ...batch(),
    summary: {
      incomeTotal: 20.01,
      expenseTotal: 12.34,
      savedApplied: 0,
      savedRedeemed: 0,
      savedNet: 0,
      statementIncomeTotal: 0,
      statementExpenseTotal: 0,
    },
    categories: [{ id: 'compras', label: 'Compras', total: 12.34 }],
    incomeSources: [{ id: 'renda', label: 'Renda', total: 20.01 }],
    transactions: [
      {
        date: '2026-12-04',
        description: 'Compra cash teste',
        categoryId: 'compras',
        type: 'expense',
        amount: -12.34,
        origin: 'cash',
        cashMovementId: randomUUID(),
      },
      {
        date: '2026-12-04',
        description: 'Renda cash teste',
        categoryId: 'renda',
        type: 'income',
        amount: 20.01,
        origin: 'cash',
        cashMovementId: randomUUID(),
      },
    ],
  });
  const state = async () => ({
    months: (await pool.query('SELECT * FROM months ORDER BY id')).rows,
    imports: (await pool.query('SELECT * FROM month_imports ORDER BY id')).rows,
  });

  beforeAll(async () => {
    if (!url || !new URL(url).pathname.endsWith('_test'))
      throw new Error('Use somente banco descartavel com nome terminado em _test.');
    await migrate(drizzle(pool), { migrationsFolder: './drizzle' });
    // Exercise the actual production routes with only the database dependency replaced.
    vi.doMock('./db', () => ({ pool, db: drizzle(pool) }));
    app = (await import('./app')).default;
    app.onError((_error, context) =>
      context.json({ message: 'Falha de persistencia no teste.' }, 500),
    );
  });
  beforeEach(async () => {
    await pool.query('TRUNCATE month_imports, months, loan_repayments, loans, people');
  });
  afterAll(async () => {
    await pool.end();
  });

  it('preserva meses legados incompletos e seus metadados', async () => {
    const input = batch();
    await pool.query(
      `INSERT INTO months (id, label, currency, summary, categories, income_sources, transactions, import_metadata) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        input.id,
        input.label,
        input.currency,
        JSON.stringify(input.summary),
        JSON.stringify(input.categories),
        '[]',
        '[]',
        JSON.stringify(input.importMetadata),
      ],
    );
    const before = await state();
    expect((await post(input)).status).toBe(409);
    expect(await state()).toEqual(before);
  });

  it('persiste sobreposicao uma vez e retorna o mes atual no replay antigo', async () => {
    const purchase = { ...transaction, paymentMethod: 'pix', note: 'Pão, leite' };
    const first = batch([purchase]);
    expect((await post(first)).status).toBe(201);
    const saved = await app.request(`/api/months/${first.id}`);
    expect((await saved.json()).transactions[0]).toMatchObject(purchase);
    expect(
      (await post(batch([purchase, { ...transaction, sourceId: 'movimento-2', amount: -20 }])))
        .status,
    ).toBe(201);
    const before = await state();
    const replay = await post(first);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({
      imported: false,
      month: { summary: { expenseTotal: 30 } },
    });
    expect(await state()).toEqual(before);
    expect(before.months[0].transactions).toHaveLength(2);
    expect(before.imports).toHaveLength(2);
  });

  it('nao perde lotes diferentes enviados simultaneamente a um mes novo', async () => {
    const responses = await Promise.all([
      post(batch()),
      post(batch([{ ...transaction, sourceId: 'movimento-2', amount: -20 }])),
    ]);
    expect(responses.map((response) => response.status)).toEqual([201, 201]);
    const saved = await state();
    expect(saved.months[0].summary.expenseTotal).toBe(30);
    expect(saved.months[0].transactions).toHaveLength(2);
    expect(saved.imports).toHaveLength(2);
  });

  it('duas requisicoes simultaneas do mesmo lote produzem uma unica gravacao', async () => {
    const input = batch();
    const responses = await Promise.all([post(input), post(input)]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 201]);
    const saved = await state();
    expect(saved.months[0].summary.expenseTotal).toBe(10);
    expect(saved.imports).toHaveLength(1);
  });

  it('dois lotes sobrepostos simultaneos somam cada identidade uma unica vez', async () => {
    const first = batch([transaction, { ...transaction, sourceId: 'movimento-2', amount: -20 }]);
    const second = batch([transaction, { ...transaction, sourceId: 'movimento-3', amount: -30 }]);
    const responses = await Promise.all([post(first), post(second)]);
    expect(responses.map((response) => response.status)).toEqual([201, 201]);
    const saved = await state();
    expect(saved.months[0].transactions).toHaveLength(3);
    expect(saved.months[0].summary.expenseTotal).toBe(60);
    expect(saved.imports).toHaveLength(2);
  });

  it('conflito global de importId em meses diferentes reverte a gravacao do perdedor', async () => {
    const first = batch();
    const second = {
      ...first,
      id: '2026-11',
      label: '11 de 2026',
      transactions: [{ ...transaction, date: '2026-11-01' }],
    };
    const responses = await Promise.all([post(first), post(second)]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    const saved = await state();
    expect(saved.months).toHaveLength(1);
    expect(saved.imports).toHaveLength(1);
  });

  it('conflitos de identidade e lote nao alteram o estado persistido', async () => {
    const first = batch();
    expect((await post(first)).status).toBe(201);
    const before = await state();
    const changed = batch([{ ...transaction, amount: -20 }]);
    expect((await post(changed)).status).toBe(409);
    expect((await post({ ...changed, importId: first.importId })).status).toBe(409);
    expect(await state()).toEqual(before);
  });

  it('erro ao gravar o lote desfaz tambem a atualizacao do mes', async () => {
    expect((await post(batch())).status).toBe(201);
    const before = await state();
    await pool.query(
      "ALTER TABLE month_imports ADD CONSTRAINT force_test_failure CHECK (payload->>'label' <> 'falha-proposital')",
    );
    try {
      const input = { ...batch([{ ...transaction, sourceId: 'novo' }]), label: 'falha-proposital' };
      expect((await post(input)).status).toBe(500);
      expect(await state()).toEqual(before);
    } finally {
      await pool.query('ALTER TABLE month_imports DROP CONSTRAINT force_test_failure');
    }
  });

  it('persiste dinheiro, consulta por GET e reenvia lote e movimento sem duplicar banco', async () => {
    expect((await post(batch())).status).toBe(201);
    const input = cashInput();
    const response = await post(input);
    expect(response.status).toBe(201);
    const saved = await response.json();
    expect(saved.month.summary).toMatchObject({
      incomeTotal: 20.01,
      expenseTotal: 22.34,
      statementIncomeTotal: 0,
      statementExpenseTotal: 10,
    });
    expect(saved.month.audit.status).toBe('ok');
    const read = await app.request('/api/months/2026-12');
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual(saved.month);
    const list = await (await app.request('/api/months')).json();
    expect(list.months[0].transactions[1]).toMatchObject(input.transactions[0]);
    const before = await state();
    expect((await post(input)).status).toBe(200);
    expect(await state()).toEqual(before);
    const overlap = await post({ ...input, importId: randomUUID() });
    expect(overlap.status).toBe(201);
    expect(await overlap.json()).toMatchObject({
      addedTransactions: 0,
      duplicateTransactions: 2,
      month: { summary: saved.month.summary },
    });
    expect((await state()).months).toEqual(before.months);
    const beforeConflict = await state();
    expect(
      (
        await post({
          ...input,
          importId: randomUUID(),
          transactions: input.transactions.map((item) => ({
            ...item,
            description: 'Conteudo alterado',
          })),
        })
      ).status,
    ).toBe(409);
    expect(await state()).toEqual(beforeConflict);
  });

  it('impede reutilizar UUID de dinheiro em outro mês inclusive em requisições concorrentes', async () => {
    const first = cashInput();
    const other = {
      ...first,
      importId: randomUUID(),
      id: '2026-11',
      label: 'Novembro de 2026',
      transactions: first.transactions.map((item) => ({ ...item, date: '2026-11-04' })),
    };
    const responses = await Promise.all([post(first), post(other)]);
    expect(responses.map((item) => item.status).sort()).toEqual([201, 409]);
    const saved = await state();
    expect(saved.months).toHaveLength(1);
    expect(saved.imports).toHaveLength(1);
  });
});
