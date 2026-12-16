import { type Month, monthBatchImportSchema } from '@finance/contracts';
import type { Pool } from 'pg';
import { ZodError } from 'zod';
import { auditedMonth } from './finance';
import { batchFingerprint, MonthImportError, mergeMonthBatch } from './month-imports';

const monthColumns = `id, label, currency, summary, categories, income_sources AS "incomeSources",
  transactions, import_metadata AS "importMetadata"`;

export function createMonthImportService(pool: Pool) {
  return {
    async importBatch(input: unknown) {
      const batch = monthBatchImportSchema.parse(input);
      const fingerprint = batchFingerprint(batch);
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        // Locks even a month that does not exist yet; different months can import independently.
        await client.query('SELECT pg_advisory_xact_lock(713205, hashtext($1))', [batch.id]);
        const previous = (
          await client.query<{ monthId: string; fingerprint: string }>(
            'SELECT month_id AS "monthId", fingerprint FROM month_imports WHERE id = $1',
            [batch.importId],
          )
        ).rows[0];
        if (previous && (previous.monthId !== batch.id || previous.fingerprint !== fingerprint)) {
          throw new MonthImportError('importId ja utilizado com conteudo diferente.');
        }
        const current = (
          await client.query<Month>(`SELECT ${monthColumns} FROM months WHERE id = $1 FOR UPDATE`, [
            batch.id,
          ])
        ).rows[0];
        if (previous) {
          if (!current) throw new MonthImportError('Mes do lote nao encontrado.');
          const month = auditedMonth(current);
          await client.query('COMMIT');
          return {
            month,
            imported: false,
            importId: batch.importId,
            addedTransactions: 0,
            duplicateTransactions: batch.transactions.length,
          };
        }
        const cashIds = [
          ...new Set(
            batch.transactions.flatMap((item) =>
              item.origin === 'cash' && item.cashMovementId ? [item.cashMovementId] : [],
            ),
          ),
        ].sort();
        // A cash UUID identifies one event globally. Ordered locks also protect two new months.
        for (const id of cashIds)
          await client.query('SELECT pg_advisory_xact_lock(713206, hashtext($1))', [id]);
        if (cashIds.length) {
          const conflict = await client.query(
            `SELECT id FROM months WHERE id <> $1 AND EXISTS (
              SELECT 1 FROM jsonb_array_elements(transactions) AS movement
              WHERE movement->>'origin' = 'cash'
                AND movement->>'cashMovementId' = ANY($2::text[])
            ) LIMIT 1`,
            [batch.id, cashIds],
          );
          if (conflict.rows.length)
            throw new MonthImportError('UUID de dinheiro ja utilizado em outro mes.');
        }
        const result = mergeMonthBatch(current, batch);
        const { audit: _audit, ...month } = result.month;
        await client.query(
          `INSERT INTO months (id, label, currency, summary, categories, income_sources, transactions, import_metadata)
          VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb, $7::jsonb, $8::jsonb)
          ON CONFLICT (id) DO UPDATE SET label = EXCLUDED.label, currency = EXCLUDED.currency,
          summary = EXCLUDED.summary, categories = EXCLUDED.categories, income_sources = EXCLUDED.income_sources,
          transactions = EXCLUDED.transactions, import_metadata = EXCLUDED.import_metadata`,
          [
            month.id,
            month.label,
            month.currency,
            JSON.stringify(month.summary),
            JSON.stringify(month.categories),
            JSON.stringify(month.incomeSources),
            JSON.stringify(month.transactions),
            JSON.stringify(month.importMetadata),
          ],
        );
        await client.query(
          'INSERT INTO month_imports (id, month_id, fingerprint, payload) VALUES ($1, $2, $3, $4::jsonb)',
          [batch.importId, batch.id, fingerprint, JSON.stringify(batch)],
        );
        await client.query('COMMIT');
        return { ...result, imported: true, importId: batch.importId };
      } catch (error) {
        await client.query('ROLLBACK');
        if ((error as { code?: string }).code === '23505')
          throw new MonthImportError('importId ja utilizado em outra importacao.');
        if (error instanceof ZodError)
          throw new MonthImportError(
            'Documento consolidado invalido; concilie o mes existente e os limites de metadados.',
          );
        throw error;
      } finally {
        client.release();
      }
    },
  };
}

export type MonthImportService = ReturnType<typeof createMonthImportService>;
