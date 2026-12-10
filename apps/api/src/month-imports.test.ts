import { type Month, monthBatchImportSchema } from '@finance/contracts';
import type { Pool } from 'pg';
import { describe, expect, it } from 'vitest';
import { createMonthImportRouter } from './month-import-router';
import { createMonthImportService } from './month-import-service';
import { batchFingerprint, mergeMonthBatch } from './month-imports';

const importId = '00000000-0000-4000-8000-000000000001';
const movement = {
  date: '2026-12-01',
  description: 'Mercado',
  categoryId: 'compras',
  type: 'expense' as const,
  amount: -10,
  bankId: 'itau',
  bankLabel: 'Itau',
  accountId: 'conta-principal',
  sourceId: 'movimento-1',
};

function batch(
  transactions: Array<
    Omit<typeof movement, 'sourceId' | 'bankId'> & { sourceId?: string; bankId?: string }
  > = [movement],
) {
  const expenseTotal = transactions.reduce((sum, item) => sum + Math.abs(item.amount), 0);
  return {
    importId,
    id: '2026-12',
    label: '12 de 2026',
    currency: 'BRL' as const,
    summary: {
      incomeTotal: 0,
      expenseTotal,
      savedApplied: 0,
      savedRedeemed: 0,
      savedNet: 0,
      statementIncomeTotal: 0,
      statementExpenseTotal: expenseTotal,
    },
    categories: [{ id: 'compras', label: 'Compras', total: expenseTotal }],
    incomeSources: [],
    transactions,
    importMetadata: { detailCoverage: 'complete' as const },
  };
}

describe('contrato de lotes mensais', () => {
  it('exige importId e conta/banco, mas permite ausencia do ID original', () => {
    expect(monthBatchImportSchema.safeParse(batch()).success).toBe(true);
    expect(monthBatchImportSchema.safeParse({ ...batch(), importId: undefined }).success).toBe(
      false,
    );
    expect(monthBatchImportSchema.safeParse(batch([{ ...movement, accountId: '' }])).success).toBe(
      false,
    );
    expect(
      monthBatchImportSchema.safeParse(batch([{ ...movement, sourceId: undefined }])).success,
    ).toBe(true);
    expect(
      monthBatchImportSchema.safeParse(batch([{ ...movement, bankId: undefined }])).success,
    ).toBe(false);
  });

  it('rejeita cobertura parcial, totais sem detalhes e datas fora do mes', () => {
    expect(
      monthBatchImportSchema.safeParse({
        ...batch(),
        importMetadata: { detailCoverage: 'partial' },
      }).success,
    ).toBe(false);
    expect(monthBatchImportSchema.safeParse({ ...batch(), transactions: [] }).success).toBe(false);
    expect(
      monthBatchImportSchema.safeParse(batch([{ ...movement, date: '2026-11-30' }])).success,
    ).toBe(false);
    expect(monthBatchImportSchema.safeParse(batch([{ ...movement, amount: -1.005 }])).success).toBe(
      false,
    );
    expect(
      monthBatchImportSchema.safeParse(batch([{ ...movement, amount: -0.000000001 }])).success,
    ).toBe(false);
  });

  it('rejeita categoria usada como renda e principal legado sem detalhes', () => {
    const value = batch();
    expect(
      monthBatchImportSchema.safeParse({
        ...value,
        transactions: [{ ...movement, type: 'income', amount: 10 }],
      }).success,
    ).toBe(false);
    expect(
      monthBatchImportSchema.safeParse({
        ...value,
        summary: { ...value.summary, loansLentTotal: 10, statementExpenseTotal: 20 },
      }).success,
    ).toBe(false);
  });
});

describe('consolidacao de lotes mensais', () => {
  it('cria o primeiro mes sem alterar o payload', () => {
    const input = batch();
    const before = structuredClone(input);
    const result = mergeMonthBatch(undefined, input);
    expect(result.addedTransactions).toBe(1);
    expect(result.month.summary.expenseTotal).toBe(10);
    expect(result.month.audit?.status).toBe('ok');
    expect(input).toEqual(before);
  });

  it('acrescenta outro lote do mesmo banco e conta', () => {
    const first = mergeMonthBatch(undefined, batch()).month;
    const result = mergeMonthBatch(
      first,
      batch([{ ...movement, sourceId: 'movimento-2', amount: -20 }]),
    );
    expect(result.month.transactions).toHaveLength(2);
    expect(result.month.summary.expenseTotal).toBe(30);
    expect(result.month.categories[0].total).toBe(30);
    expect(first.transactions).toHaveLength(1);
  });

  it('desconta sobreposicoes confiaveis antes de somar resumo e categorias', () => {
    const first = mergeMonthBatch(undefined, batch()).month;
    const result = mergeMonthBatch(
      first,
      batch([movement, { ...movement, sourceId: 'movimento-2', amount: -20 }]),
    );
    expect(result).toMatchObject({ addedTransactions: 1, duplicateTransactions: 1 });
    expect(result.month.summary.expenseTotal).toBe(30);
    expect(result.month.summary.statementExpenseTotal).toBe(30);
    expect(result.month.audit?.status).toBe('ok');
  });

  it('preserva compras iguais com IDs originais diferentes', () => {
    const result = mergeMonthBatch(
      undefined,
      batch([movement, { ...movement, sourceId: 'movimento-2' }]),
    );
    expect(result.month.transactions).toHaveLength(2);
    expect(result.month.summary.expenseTotal).toBe(20);
  });

  it('escopa o ID original por banco e conta', () => {
    const result = mergeMonthBatch(
      undefined,
      batch([
        movement,
        { ...movement, accountId: 'conta-secundaria' },
        { ...movement, bankId: 'nubank', bankLabel: 'Nubank' },
      ]),
    );
    expect(result.month.transactions).toHaveLength(3);
  });

  it('rejeita identidade repetida com valor ou classificacao diferentes', () => {
    const first = mergeMonthBatch(undefined, batch()).month;
    expect(() => mergeMonthBatch(first, batch([{ ...movement, amount: -20 }]))).toThrow(
      /identidade/i,
    );
    expect(() =>
      mergeMonthBatch(first, batch([{ ...movement, description: 'Outra compra' }])),
    ).toThrow(/identidade/i);
    expect(() => mergeMonthBatch(undefined, batch([movement, movement]))).toThrow(/repetid/i);
  });

  it('bloqueia sobreposicao ambigua quando falta ID em qualquer lado', () => {
    const unknown = { ...movement, sourceId: undefined };
    const first = mergeMonthBatch(undefined, batch([unknown])).month;
    expect(() => mergeMonthBatch(first, batch())).toThrow(/sobreposicao/i);
    const identified = mergeMonthBatch(undefined, batch()).month;
    expect(() => mergeMonthBatch(identified, batch([unknown]))).toThrow(/sobreposicao/i);
    expect(() => mergeMonthBatch(undefined, batch([unknown, unknown]))).toThrow(/sobreposicao/i);
  });

  it('aceita movimentos sem ID sem coincidencia suspeita', () => {
    const first = mergeMonthBatch(undefined, batch([{ ...movement, sourceId: undefined }])).month;
    const result = mergeMonthBatch(
      first,
      batch([{ ...movement, sourceId: undefined, date: '2026-12-02' }]),
    );
    expect(result.month.summary.expenseTotal).toBe(20);
  });

  it('preserva legado completo e bloqueia coincidencia com origem desconhecida', () => {
    const legacy = batch() as Month;
    legacy.transactions = [
      {
        date: movement.date,
        description: movement.description,
        type: 'expense',
        amount: -10,
        categoryId: 'compras',
      },
    ];
    expect(() => mergeMonthBatch(legacy, batch())).toThrow(/sobreposicao/i);
    expect(
      mergeMonthBatch(legacy, batch([{ ...movement, date: '2026-12-02' }])).month.summary
        .expenseTotal,
    ).toBe(20);
  });

  it('nao acrescenta valores sobre agregados legados incompletos', () => {
    const legacy = { ...batch(), transactions: [] };
    expect(() => mergeMonthBatch(legacy, batch())).toThrow(/incompleto/i);
    expect(legacy.summary.expenseTotal).toBe(10);
  });

  it('nao arredonda valores legados com mais de duas casas ao acrescentar', () => {
    const legacy = batch([{ ...movement, amount: -1.005 }]);
    expect(() =>
      mergeMonthBatch(legacy, batch([{ ...movement, sourceId: 'novo', date: '2026-12-02' }])),
    ).toThrow(/incompleto|centavos/i);
  });

  it('rejeita nomes inconsistentes e vinculos de emprestimo repetidos', () => {
    const first = mergeMonthBatch(undefined, batch()).month;
    expect(() =>
      mergeMonthBatch(first, batch([{ ...movement, bankLabel: 'Banco Itau', sourceId: 'novo' }])),
    ).toThrow(/nome/i);
    const loanMovementId = '00000000-0000-4000-8000-000000000099';
    const linked = mergeMonthBatch(undefined, {
      ...batch(),
      transactions: [{ ...movement, loanMovementId }],
    }).month;
    expect(() =>
      mergeMonthBatch(linked, {
        ...batch(),
        transactions: [{ ...movement, sourceId: 'outro', loanMovementId }],
      }),
    ).toThrow(/emprestimo/i);
  });

  it('soma centavos sem residuos de ponto flutuante', () => {
    const first = mergeMonthBatch(undefined, batch([{ ...movement, amount: -0.1 }])).month;
    const result = mergeMonthBatch(first, batch([{ ...movement, sourceId: 'novo', amount: -0.2 }]));
    expect(result.month.summary.expenseTotal).toBe(0.3);
    expect(result.month.audit?.status).toBe('ok');
  });

  it('rejeita consolidacao cuja conversao para reais perderia um centavo', () => {
    const first = mergeMonthBatch(
      undefined,
      batch([{ ...movement, amount: -70368744177664 }]),
    ).month;
    expect(() =>
      mergeMonthBatch(first, batch([{ ...movement, sourceId: 'centavo', amount: -0.01 }])),
    ).toThrow(/centavos|limites/i);
    expect(first.summary.expenseTotal).toBe(70368744177664);
  });

  it('consolida rendas, aplicacoes e resgates sem misturar seus totais', () => {
    const input = {
      ...batch(),
      categories: [{ id: 'compras', label: 'Compras', total: 0 }],
      incomeSources: [{ id: 'salario', label: 'Salario', total: 100 }],
      summary: {
        incomeTotal: 100,
        expenseTotal: 0,
        savedApplied: 20,
        savedRedeemed: 5,
        savedNet: 15,
        statementIncomeTotal: 105,
        statementExpenseTotal: 20,
      },
      transactions: [
        { ...movement, sourceId: 'renda', type: 'income', amount: 100, categoryId: 'salario' },
        { ...movement, sourceId: 'aplicacao', type: 'saving', amount: -20 },
        { ...movement, sourceId: 'resgate', type: 'redemption', amount: 5 },
      ],
    };
    const first = mergeMonthBatch(undefined, input).month;
    const result = mergeMonthBatch(first, {
      ...input,
      transactions: [
        ...input.transactions,
        { ...movement, sourceId: 'renda-2', type: 'income', amount: 100, categoryId: 'salario' },
      ],
      incomeSources: [{ id: 'salario', label: 'Salario', total: 200 }],
      summary: { ...input.summary, incomeTotal: 200, statementIncomeTotal: 205 },
    });
    expect(result.month.summary).toEqual({
      ...input.summary,
      incomeTotal: 200,
      statementIncomeTotal: 205,
    });
    expect(result.month.incomeSources[0].total).toBe(200);
  });

  it('calcula fingerprint independente da ordem das propriedades e ignora audit', () => {
    expect(batchFingerprint(batch())).toBe(
      batchFingerprint({ ...batch(), audit: { status: 'ok' } }),
    );
    expect(batchFingerprint(batch())).toBe(
      batchFingerprint(Object.fromEntries(Object.entries(batch()).reverse())),
    );
    expect(batchFingerprint(batch())).not.toBe(
      batchFingerprint(batch([{ ...movement, amount: -20 }])),
    );
  });
});

describe('persistencia e rota de lotes', () => {
  function database(results: unknown[][]) {
    const statements: string[] = [];
    let released = false;
    const pool = {
      connect: async () => ({
        query: async (sql: string) => {
          statements.push(sql);
          if (/^(BEGIN|COMMIT|ROLLBACK)/.test(sql) || sql.includes('pg_advisory_xact_lock'))
            return { rows: [] };
          const rows = results.shift();
          if (!rows) throw new Error(`Unexpected SQL: ${sql}`);
          return { rows };
        },
        release() {
          released = true;
        },
      }),
    } as unknown as Pool;
    return { service: createMonthImportService(pool), statements, released: () => released };
  }

  it('serializa pelo mes antes de ler e grava lote e mes na mesma transacao', async () => {
    const { service, statements, released } = database([[], [], [], []]);
    const result = await service.importBatch(batch());
    expect(result.imported).toBe(true);
    expect(statements[0]).toBe('BEGIN');
    expect(statements[1]).toContain('pg_advisory_xact_lock');
    expect(statements.at(-1)).toBe('COMMIT');
    expect(statements.filter((sql) => sql.startsWith('INSERT'))).toHaveLength(2);
    expect(released()).toBe(true);
  });

  it('reenvio retorna o mes atual sem executar nenhuma escrita', async () => {
    const current = mergeMonthBatch(undefined, batch()).month;
    const { service, statements } = database([
      [{ fingerprint: batchFingerprint(batch()), monthId: '2026-12' }],
      [current],
    ]);
    const result = await service.importBatch(batch());
    expect(result).toMatchObject({ imported: false, addedTransactions: 0, importId });
    expect(statements.some((sql) => /^(INSERT|UPDATE)/.test(sql))).toBe(false);
  });

  it('reutilizar importId com outro conteudo faz rollback', async () => {
    const { service, statements, released } = database([
      [{ fingerprint: 'outro', monthId: '2026-12' }],
    ]);
    await expect(service.importBatch(batch())).rejects.toMatchObject({ status: 409 });
    expect(statements.at(-1)).toBe('ROLLBACK');
    expect(released()).toBe(true);
  });

  it('rejeita payload invalido antes de conectar ao banco', async () => {
    const { service, statements } = database([]);
    await expect(service.importBatch({ ...batch(), importId: undefined })).rejects.toThrow();
    expect(statements).toEqual([]);
  });

  it('rota retorna 200 no replay', async () => {
    const current = mergeMonthBatch(undefined, batch()).month;
    const { service } = database([
      [{ fingerprint: batchFingerprint(batch()), monthId: '2026-12' }],
      [current],
    ]);
    const app = createMonthImportRouter(service);
    const response = await app.request('/api/months/import', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(batch()),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ imported: false, importId });
  });

  it('rota retorna 400 sem importId e 409 para conflito de lote', async () => {
    const { service } = database([[{ fingerprint: 'outro', monthId: '2026-12' }]]);
    const app = createMonthImportRouter(service);
    const request = (body: unknown) =>
      app.request('/api/months/import', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    expect((await request({ ...batch(), importId: undefined })).status).toBe(400);
    expect((await request(batch())).status).toBe(409);
  });
});
