import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { Pool } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { eq } from 'drizzle-orm'
import { monthImportSchema } from '@finance/contracts'
import * as schema from './schema'

const url = process.env.TEST_DATABASE_URL
describe.skipIf(!url)('PostgreSQL monthly import (isolated TEST_DATABASE_URL)', () => {
  let pool: Pool | undefined
  let app: typeof import('./app').default
  let ownsMonth = false
  const example = monthImportSchema.parse(JSON.parse(readFileSync(new URL('../../../docs/month-import.example.json', import.meta.url), 'utf8')))
  const legacy = {
    ...example, id: '1901-01', importMetadata: undefined,
    transactions: example.transactions.map(({ bankId: _id, bankLabel: _label, ...transaction }) => ({ ...transaction, date: transaction.date.replace('2026-09', '1901-01') })),
  }

  beforeAll(async () => {
    if (!/test/i.test(new URL(url!).pathname.slice(1)) || url === process.env.DATABASE_URL) {
      throw new Error('TEST_DATABASE_URL must be a separate disposable test database')
    }
    pool = new Pool({ connectionString: url })
    const db = drizzle(pool, { schema })
    await migrate(db, { migrationsFolder: './drizzle' })
    // No replacement of existing data, even if this fixture ID is already occupied.
    await db.insert(schema.months).values(legacy)
    ownsMonth = true
    vi.doMock('./db', () => ({ pool, db }))
    app = (await import('./app')).default
  })

  afterAll(async () => {
    if (!pool) return
    try {
      if (ownsMonth) await drizzle(pool).delete(schema.months).where(eq(schema.months.id, legacy.id))
    } finally { await pool.end(); vi.doUnmock('./db') }
  })

  it('roundtrips legacy documents, bank provenance, computed audit and replacement metadata in PostgreSQL', async () => {
    const read = async () => (await app.request(`/api/months/${legacy.id}`)).json()
    const before = await read()
    expect(before.importMetadata).toBeNull()
    expect(before.transactions[0]).toMatchObject({ bankId: null, bankLabel: null })
    expect(before.audit.status).toBe('warnings')
    const transactions = legacy.transactions.map((transaction) => ({ ...transaction, bankId: 'banco-exemplo', bankLabel: 'Banco Exemplo' }))
    const post = (body: unknown) => app.request('/api/months/import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const imported = await post({ ...legacy, transactions, importMetadata: example.importMetadata, audit: { status: 'forged' } })
    expect(imported.status).toBe(201)
    const result = await imported.json()
    expect(result.month.audit.status).toBe('ok')
    expect(await read()).toEqual(result.month)
    const stored = await pool!.query('SELECT transactions, import_metadata FROM months WHERE id = $1', [legacy.id])
    expect(stored.rows[0].transactions).toEqual(transactions)
    expect(stored.rows[0].import_metadata).toEqual(example.importMetadata)
    expect((await (await app.request('/api/months')).json()).months).toContainEqual(result.month)
    expect((await post(legacy)).status).toBe(201)
    expect((await read()).importMetadata).toBeNull()
    expect((await read()).transactions[0].bankId).toBeNull()
  })
})
