import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[], writes: [] as Record<string, unknown>[] }))
vi.mock('./db', () => ({
  pool: {},
  db: {
    select: () => ({ from: () => ({ orderBy: async () => store.rows, where: async () => store.rows }) }),
    insert: () => ({ values: (value: Record<string, unknown>) => ({
      onConflictDoUpdate: async ({ set }: { set: Record<string, unknown> }) => {
        store.writes.push(value)
        const row = store.rows.find((item) => item.id === value.id)
        if (row) Object.assign(row, set)
        else store.rows.push({ ...value, createdAt: new Date() })
      },
    }) }),
  },
}))
import app from './app'

const input = {
  id: '2026-01', label: 'Janeiro', currency: 'BRL',
  summary: { incomeTotal: 10, expenseTotal: 5, savedApplied: 0, savedRedeemed: 0, savedNet: 0, statementIncomeTotal: 10, statementExpenseTotal: 5 },
  categories: [{ id: 'compras', label: 'Compras', total: 5 }],
  incomeSources: [{ id: 'salario', label: 'Salario', total: 10 }],
  transactions: [
    { date: '2026-01-01', description: 'Salario', categoryId: 'salario', type: 'income', amount: 10 },
    { date: '2026-01-02', description: 'Compra', categoryId: 'compras', type: 'expense', amount: -5 },
  ],
}
const post = (body: unknown) => app.request('/api/months/import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

beforeEach(() => { store.rows = []; store.writes = [] })

describe('importacao e leitura com auditoria calculada', () => {
  it('preserva vinculos de emprestimos com bancos, metadados e auditoria em POST e GET', async () => {
    const transactions = input.transactions.map((transaction, index) => ({
      ...transaction,
      loanMovementId: `ABCDEF00-0000-4000-8000-00000000000${index}`,
      bankId: 'bank:one', bankLabel: 'Banco Um',
    }))
    const response = await post({ ...input, transactions, importMetadata: { detailCoverage: 'complete' } })
    expect(response.status).toBe(201)
    const { month } = await response.json()
    expect(month.transactions).toEqual(transactions.map((transaction) => ({ ...transaction, loanMovementId: transaction.loanMovementId.toLowerCase() })))
    expect(store.writes[0].transactions).toEqual(month.transactions)
    expect(month.audit.status).toBe('ok')
    expect(month.audit.transactionTotals).toMatchObject({ income: 10, expense: 5 })
    expect(await (await app.request('/api/months/2026-01')).json()).toEqual(month)
    expect(await (await app.request('/api/months')).json()).toEqual({ months: [month] })
    expect((await post({ ...input, transactions: [{ ...transactions[0], loanMovementId: 'invalid' }] })).status).toBe(400)
    expect(store.writes).toHaveLength(1)
  })

  it('importa, substitui e retorna metadados e bancos sem persistir auditoria', async () => {
    const importMetadata = { detailCoverage: 'complete', sources: [{ fileName: 'extrato.csv', bankId: 'bank:one', bankLabel: 'Banco Um' }], ignoredTransfers: [{ date: '2026-01-03', amount: 1, fromBankId: 'bank:one', toBankId: 'two' }] }
    const transactions = input.transactions.map((tx) => ({ ...tx, bankId: 'bank:one', bankLabel: 'Banco Um' }))
    const response = await post({ ...input, transactions, importMetadata, audit: { status: 'forged' } })
    expect(response.status).toBe(201)
    const result = await response.json()
    expect(result.month.audit.status).toBe('ok')
    expect(result.month.importMetadata).toEqual(importMetadata)
    expect(store.writes[0]).not.toHaveProperty('audit')
    expect(await (await app.request('/api/months/2026-01')).json()).toEqual(result.month)
    expect(await (await app.request('/api/months')).json()).toEqual({ months: [result.month] })
    const replacement = await post({ ...input, transactions: [], importMetadata: null, audit: result.month.audit })
    expect(replacement.status).toBe(201)
    expect((await replacement.json()).month.audit.status).toBe('divergences')
    const updated = await (await app.request('/api/months/2026-01')).json()
    expect(updated.importMetadata).toBeNull()
    expect(updated.transactions).toEqual([])
    expect(updated).not.toHaveProperty('createdAt')
    expect(store.rows).toHaveLength(1)
  })

  it('normaliza bancos legados em GET e POST, recalcula auditoria e remove createdAt', async () => {
    store.rows.push({ ...input, importMetadata: null, createdAt: new Date(), audit: { version: 99 } })
    const legacy = await (await app.request('/api/months/2026-01')).json()
    expect(legacy.audit).toMatchObject({ version: 1, status: 'warnings' })
    expect(legacy.transactions[0]).toMatchObject({ bankId: null, bankLabel: null })
    expect(legacy).not.toHaveProperty('createdAt')
    const response = await post({ ...input, audit: null })
    expect(response.status).toBe(201)
    const result = await response.json()
    expect(result.month.transactions[0]).toMatchObject({ bankId: null, bankLabel: null })
    expect(store.rows[0].importMetadata).toBeNull()
  })

  it('mantem rejeicoes financeiras e rejeita bancos inconsistentes antes de escrever', async () => {
    for (const body of [
      { ...input, categories: [] }, { ...input, incomeSources: [] },
      { ...input, summary: { ...input.summary, savedNet: 1 } },
      { ...input, summary: { ...input.summary, statementIncomeTotal: 1 } },
      { ...input, summary: { ...input.summary, statementExpenseTotal: 1 } },
      { ...input, transactions: [{ ...input.transactions[0], bankId: 'one' }] },
      { ...input, importMetadata: { sources: [{ bankId: 'one' }] } },
      { ...input, importMetadata: { sources: [{ bankLabel: 'Banco Um' }] } },
    ]) expect((await post(body)).status).toBe(400)
    expect(store.writes).toEqual([])
  })

  it('documenta input sem auditoria e output com auditoria e metadados', async () => {
    const document = await (await app.request('/api/openapi.json')).json()
    const operation = document.paths['/api/months/import'].post
    const request = operation.requestBody.content['application/json']
    expect(request.schema.properties).not.toHaveProperty('audit')
    expect(request.schema.properties).toHaveProperty('importMetadata')
    expect(request.schema.properties.transactions.items.properties).toHaveProperty('bankId')
    expect(request.schema.properties.transactions.items.properties.loanMovementId.format).toBe('uuid')
    const response = operation.responses['201'].content['application/json']
    expect(response.schema.properties.month.properties.audit.properties.version.const).toBe(1)
    expect(response.example.month.audit.version).toBe(1)
    expect(document.paths['/api/months/{id}'].get.responses['200'].content['application/json'].example.audit.version).toBe(1)
  })
})
