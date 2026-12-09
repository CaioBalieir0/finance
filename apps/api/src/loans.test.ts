import { describe, expect, it, vi } from 'vitest'
import type { Pool } from 'pg'
import { createLoanService } from './loans'
import { createLoanRouter } from './loans-router'
import { createPersonSchema } from '@finance/contracts'

const personId = '00000000-0000-4000-8000-000000000001'
const id = '00000000-0000-4000-8000-000000000002'
const paymentId = '00000000-0000-4000-8000-000000000003'
const loan = { id, personId, principalCents: 100, lentOn: '2026-01-01', dueOn: null, description: '', sourceKey: null, confirmedOn: null }
const payment = { id: paymentId, loanId: id, amountCents: 100, paidOn: '2026-01-02', method: 'cash' as const, note: '', sourceKey: null }
const input = { id: paymentId, amountCents: 100, paidOn: '2026-01-02', method: 'cash' as const, receivedConfirmed: true as const }

function database(results: unknown[][]) {
  const statements: string[] = []
  const query = vi.fn(async (sql: string) => {
    statements.push(sql)
    if (/^(BEGIN|COMMIT|ROLLBACK)/.test(sql)) return { rows: [] }
    const result = results.shift()
    if (!result) throw new Error(`Unexpected SQL: ${sql}`)
    return { rows: result }
  })
  const pool = { connect: async () => ({ query, release: vi.fn() }) } as unknown as Pool
  return { service: createLoanService(pool, () => '2026-12-08'), statements }
}

describe('basic loan flows', () => {
  it('normalizes whitespace in a person name', () => {
    expect(createPersonSchema.parse({ id: personId, name: '  Ana   Maria\t ' }).name).toBe('Ana Maria')
  })

  it('reports a duplicate name without exposing internal identifiers', async () => {
    const { service } = database([[], []])
    await expect(service.createPerson({ id: personId, name: 'Ana' })).rejects.toMatchObject({
      status: 409, message: 'Ja existe uma pessoa com esse nome.',
    })
  })

  it.each([
    ['/api/people', { id: personId, name: 'Ana' }, [[{ id: personId, name: 'Ana' }]], { person: { id: personId, name: 'Ana' } }],
    ['/api/loans', { id, personId, principalCents: 100, lentOn: '2026-01-01', purposeConfirmed: true }, [[loan], []], { loan: { ...loan, repayments: [], repaidCents: 0, remainingCents: 100 } }],
    [`/api/loans/${id}/repayments`, input, [[loan], [], [], [payment], [], [payment]], { loan: { ...loan, repayments: [payment], repaidCents: 100, remainingCents: 0 } }],
  ] as const)('creates records through %s', async (path, body, rows, expected) => {
    const { service } = database(rows.map((row) => [...row]))
    const response = await createLoanRouter(service).request(path, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    })
    expect(response.status).toBe(201)
    expect(await response.json()).toEqual(expected)
  })

  it('returns the ledger with people, repayments and remaining balances', async () => {
    const person = { id: personId, name: 'Ana' }
    const { service } = database([[person], [loan], [payment]])
    const response = await createLoanRouter(service).request('/api/loans')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      people: [person], loans: [{ ...loan, repayments: [payment], repaidCents: 100, remainingCents: 0 }],
    })
  })

  it('does not insert an identical repayment twice', async () => {
    const { service, statements } = database([[loan], [payment], [payment]])
    const result = await service.addRepayment(id, input)
    expect(result.created).toBe(false)
    expect(result.loan.remainingCents).toBe(0)
    expect(statements.some((sql) => sql.startsWith('INSERT'))).toBe(false)
  })

  it('rejects overpayment and rolls back', async () => {
    const { service, statements } = database([[loan], [], [payment]])
    await expect(service.addRepayment(id, { ...input, id: personId })).rejects.toMatchObject({ status: 409 })
    expect(statements.at(-1)).toBe('ROLLBACK')
  })

  it('clears a previous balance confirmation after a new repayment', async () => {
    const { service, statements } = database([[{ ...loan, confirmedOn: '2026-01-01' }], [], [], [payment], [], [payment]])
    const result = await service.addRepayment(id, input)
    expect(result.created).toBe(true)
    expect(result.loan.confirmedOn).toBeNull()
    expect(statements.some((sql) => sql.includes('confirmed_on = NULL'))).toBe(true)
  })

  it('confirms the reviewed repayment balance', async () => {
    const { service } = database([[loan], [payment], []])
    const response = await createLoanRouter(service).request(`/api/loans/${id}/confirmation`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ confirmedOn: '2026-01-02', repaidCents: 100 }),
    })
    expect(response.status).toBe(201)
    expect(await response.json()).toMatchObject({ loan: { confirmedOn: '2026-01-02', repaidCents: 100, remainingCents: 0 } })
  })
})
