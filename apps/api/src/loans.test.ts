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

function database(results: Array<unknown[] | Error>) {
  const statements: string[] = []
  const query = vi.fn(async (sql: string) => {
    statements.push(sql)
    if (/^(BEGIN|COMMIT|ROLLBACK|SET TRANSACTION)/.test(sql)) return { rows: [] }
    const result = results.shift()
    if (result instanceof Error) throw result
    if (!result) throw new Error(`Unexpected SQL: ${sql}`)
    return { rows: result }
  })
  const release = vi.fn()
  const pool = { connect: async () => ({ query, release }) } as unknown as Pool
  return { service: createLoanService(pool, () => '2026-12-08'), statements, release }
}

describe('loan persistence', () => {
  it('normalizes whitespace in a person name', () => {
    expect(createPersonSchema.parse({ id: personId, name: '  Ana   Maria\t ' }).name).toBe('Ana Maria')
  })

  it('reports a duplicate name without exposing internal identifiers', async () => {
    const { service } = database([[], []])
    await expect(service.createPerson({ id: personId, name: 'Ana' })).rejects.toMatchObject({
      status: 409, message: 'Ja existe uma pessoa com esse nome.',
    })
  })

  it('creates loans with normalized optional defaults and returns the exact coordinated fields', async () => {
    const { service } = database([[loan], []])
    expect(await service.createLoan({ id, personId, principalCents: 100, lentOn: '2026-01-01', purposeConfirmed: true })).toEqual({
      created: true, loan: { ...loan, repayments: [], repaidCents: 0, remainingCents: 100 },
    })
  })

  it('replays existing loans including their persisted repayments and confirmation', async () => {
    const { service } = database([[], [{ ...loan, confirmedOn: '2026-01-02' }], [payment]])
    const result = await service.createLoan({ id, personId, principalCents: 100, lentOn: '2026-01-01', purposeConfirmed: true, description: '' })
    expect(result.created).toBe(false)
    expect(result.loan.repaidCents).toBe(100)
    expect(result.loan.confirmedOn).toBe('2026-01-02')
  })

  it.each([
    [{ ...loan, principalCents: 99 }], [{ ...loan, id: personId, sourceKey: 'bank:1' }],
    [loan, { ...loan, id: personId, sourceKey: 'bank:1' }],
  ])('rejects differing loan ID/source matches', async (...matches) => {
    const { service } = database([[], matches])
    await expect(service.createLoan({ id, personId, principalCents: 100, lentOn: '2026-01-01', purposeConfirmed: true, sourceKey: 'bank:1' })).rejects.toMatchObject({ status: 409 })
  })

  it('maps missing people FK errors to 404 and releases rolled-back connections', async () => {
    const { service, statements, release } = database([Object.assign(new Error('FK'), { code: '23503' })])
    await expect(service.createLoan({ id, personId, principalCents: 100, lentOn: '2026-01-01', purposeConfirmed: true })).rejects.toMatchObject({ status: 404 })
    expect(statements.at(-1)).toBe('ROLLBACK')
    expect(release).toHaveBeenCalledOnce()
  })

  it('replays people by stable ID but rejects differing names', async () => {
    const person = { id: personId, name: 'Ana' }
    expect(await database([[], [person]]).service.createPerson(person)).toEqual({ person, created: false })
    await expect(database([[], [person]]).service.createPerson({ ...person, name: 'Bia' })).rejects.toMatchObject({ status: 409 })
  })

  it('locks the loan and checks identical replay before checking a fully paid balance', async () => {
    const { service, statements, release } = database([[loan], [payment], [payment]])
    const result = await service.addRepayment(id, input)
    expect(result.created).toBe(false)
    expect(result.loan.remainingCents).toBe(0)
    expect(statements[1]).toContain('FOR UPDATE')
    expect(statements.some((sql) => sql.startsWith('INSERT'))).toBe(false)
    expect(statements.at(-1)).toBe('COMMIT')
    expect(release).toHaveBeenCalledOnce()
  })

  it('rejects overpayment and rolls back', async () => {
    const { service, statements } = database([[loan], [], [payment]])
    await expect(service.addRepayment(id, { ...input, id: personId })).rejects.toMatchObject({ status: 409 })
    expect(statements.at(-1)).toBe('ROLLBACK')
  })

  it('translates cross-loan unique races to 409', async () => {
    const unique = Object.assign(new Error('duplicate'), { code: '23505' })
    const { service, statements } = database([[loan], [], [], unique])
    await expect(service.addRepayment(id, input)).rejects.toMatchObject({ status: 409 })
    expect(statements.at(-1)).toBe('ROLLBACK')
  })

  it('inserts payment and clears confirmation in the same locked transaction', async () => {
    const { service, statements } = database([[{ ...loan, confirmedOn: '2026-01-01' }], [], [], [payment], [], [payment]])
    const result = await service.addRepayment(id, input)
    expect(result.created).toBe(true)
    expect(result.loan.confirmedOn).toBeNull()
    expect(statements.some((sql) => sql.includes('confirmed_on = NULL'))).toBe(true)
  })

  it.each([
    [{ confirmedOn: '2026-01-02', repaidCents: 0 }, 409],
    [{ confirmedOn: '2025-12-31', repaidCents: 100 }, 400],
    [{ confirmedOn: '2026-01-01', repaidCents: 100 }, 400],
    [{ confirmedOn: '2026-12-09', repaidCents: 100 }, 400],
  ])('validates confirmation snapshot and temporal bounds %j', async (input, status) => {
    const { service, statements } = database([[loan], [payment]])
    await expect(service.confirmLoan(id, input)).rejects.toMatchObject({ status })
    expect(statements[1]).toContain('FOR UPDATE')
    expect(statements.at(-1)).toBe('ROLLBACK')
  })

  it('persists confirmation and treats identical confirmation as replay', async () => {
    const first = database([[loan], [payment], []])
    expect((await first.service.confirmLoan(id, { confirmedOn: '2026-01-02', repaidCents: 100 })).loan.confirmedOn).toBe('2026-01-02')
    const repeat = database([[{ ...loan, confirmedOn: '2026-01-02' }], [payment]])
    expect((await repeat.service.confirmLoan(id, { confirmedOn: '2026-01-02', repaidCents: 100 })).created).toBe(false)
  })

  it('returns missing loan as 404', async () => {
    const { service } = database([[]])
    await expect(service.addRepayment(id, input)).rejects.toMatchObject({ status: 404 })
  })

  it('rejects differing global repayment ID/source replay', async () => {
    const { service } = database([[loan], [{ ...payment, loanId: personId }]])
    await expect(service.addRepayment(id, input)).rejects.toMatchObject({ status: 409 })
  })

  it('rejects payments before the loan without inserting or clearing confirmation', async () => {
    const { service, statements } = database([[loan], []])
    await expect(service.addRepayment(id, { ...input, paidOn: '2025-12-31' })).rejects.toMatchObject({ status: 400 })
    expect(statements.some((sql) => /^(INSERT|UPDATE)/.test(sql))).toBe(false)
  })

  it('does not clear confirmation on identical payment replay', async () => {
    const { service, statements } = database([[{ ...loan, confirmedOn: '2026-01-02' }], [payment], [payment]])
    expect((await service.addRepayment(id, input)).loan.confirmedOn).toBe('2026-01-02')
    expect(statements.some((sql) => sql.startsWith('UPDATE'))).toBe(false)
  })

  it('uses a consistent read-only snapshot for the whole ledger', async () => {
    const { service, statements } = database([[{ id: personId, name: 'Ana' }], [loan], [payment]])
    expect(await service.listLedger()).toEqual({ people: [{ id: personId, name: 'Ana' }], loans: [{ ...loan, repayments: [payment], repaidCents: 100, remainingCents: 0 }] })
    expect(statements[0]).toBe('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
  })
})

describe('loan routes', () => {
  it.each([
    ['/api/people', { id: personId, name: 'Ana' }, [[{ id: personId, name: 'Ana' }]], 201, 'person'],
    ['/api/people', { id: personId, name: 'Ana' }, [[], [{ id: personId, name: 'Ana' }]], 200, 'person'],
    ['/api/people', { id: personId, name: 'Bia' }, [[], [{ id: personId, name: 'Ana' }]], 409, 'message'],
    ['/api/loans', { id, personId, principalCents: 100, lentOn: '2026-01-01', purposeConfirmed: true }, [[loan], []], 201, 'loan'],
    ['/api/loans', { id, personId, principalCents: 100, lentOn: '2026-01-01', purposeConfirmed: true }, [[], [loan], []], 200, 'loan'],
    [`/api/loans/${id}/repayments`, input, [[loan], [], [], [payment], [], [payment]], 201, 'loan'],
    [`/api/loans/${id}/repayments`, input, [[loan], [payment], [payment]], 200, 'loan'],
    [`/api/loans/${id}/repayments`, input, [[], []], 404, 'message'],
    [`/api/loans/${id}/confirmation`, { confirmedOn: '2026-01-02', repaidCents: 100 }, [[loan], [payment], []], 201, 'loan'],
    [`/api/loans/${id}/confirmation`, { confirmedOn: '2026-01-02', repaidCents: 100 }, [[{ ...loan, confirmedOn: '2026-01-02' }], [payment]], 200, 'loan'],
    [`/api/loans/${id}/confirmation`, { confirmedOn: '2026-01-02', repaidCents: 0 }, [[loan], [payment]], 409, 'message'],
  ] as const)('returns %s status and wrapper for %j', async (path, body, rows, status, wrapper) => {
    const { service } = database(rows.map((row) => [...row]))
    const response = await createLoanRouter(service).request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    expect(response.status).toBe(status)
    const result = await response.json()
    expect(Object.keys(result)).toEqual([wrapper])
    if (wrapper === 'person') expect(result.person).toEqual({ id: personId, name: 'Ana' })
    if (wrapper === 'loan') {
      const hasPayment = path !== '/api/loans'
      expect(result.loan).toEqual({
        ...loan, confirmedOn: path.endsWith('/confirmation') ? '2026-01-02' : null,
        repayments: hasPayment ? [payment] : [], repaidCents: hasPayment ? 100 : 0, remainingCents: hasPayment ? 0 : 100,
      })
    }
  })

  it('rejects malformed JSON, invalid UUIDs and missing explicit confirmations before persistence', async () => {
    const { service } = database([])
    const router = createLoanRouter(service)
    for (const [path, body] of [
      ['/api/people', '{'], ['/api/loans', JSON.stringify({ id })],
      ['/api/loans/bad/repayments', JSON.stringify(input)],
      [`/api/loans/${id}/repayments`, JSON.stringify({ ...input, receivedConfirmed: false })],
    ]) {
      const response = await router.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body })
      expect(response.status).toBe(400)
    }
  })

  it('returns the whole ledger, wrappers, creation/replay statuses and domain errors', async () => {
    const { service } = database([[{ id: personId, name: 'Ana' }], [], [], []])
    const router = createLoanRouter(service)
    expect(await (await router.request('/api/loans')).json()).toEqual({ people: [{ id: personId, name: 'Ana' }], loans: [] })
    const missing = await router.request(`/api/loans/${id}`)
    expect(missing.status).toBe(404)
    const create = database([[{ id: personId, name: 'Ana' }]])
    const response = await createLoanRouter(create.service).request('/api/people', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: personId, name: 'Ana' }) })
    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({ person: { id: personId, name: 'Ana' } })
  })

  it('returns people, repayments and remaining balances in the ledger route', async () => {
    const person = { id: personId, name: 'Ana' }
    const { service } = database([[person], [loan], [payment]])
    const response = await createLoanRouter(service).request('/api/loans')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      people: [person], loans: [{ ...loan, repayments: [payment], repaidCents: 100, remainingCents: 0 }],
    })
  })
})
