import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Pool } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { createLoanService } from './loans'
import { createLoanRouter } from './loans-router'

// Explicitly opt in with a disposable database named *test*. Never falls back to DATABASE_URL.
const url = process.env.TEST_DATABASE_URL
describe.skipIf(!url)('PostgreSQL loan integration (isolated TEST_DATABASE_URL)', () => {
  let pool: Pool
  let service: ReturnType<typeof createLoanService>
  const personId = randomUUID()
  const ownedLoans: string[] = []
  let originalMonths: unknown[]

  beforeAll(async () => {
    const databaseName = new URL(url!).pathname.slice(1)
    if (!/test/i.test(databaseName) || url === process.env.DATABASE_URL) {
      throw new Error('TEST_DATABASE_URL must point to a separate disposable database with test in its name')
    }
    pool = new Pool({ connectionString: url, max: 6 })
    await migrate(drizzle(pool), { migrationsFolder: './drizzle' })
    service = createLoanService(pool, () => '2026-12-08')
    originalMonths = (await pool.query('SELECT * FROM months ORDER BY id')).rows
    await service.createPerson({ id: personId, name: 'Integration fixture' })
  })

  afterAll(async () => {
    if (!pool) return
    try {
      if (ownedLoans.length) {
        await pool.query('DELETE FROM loan_repayments WHERE loan_id = ANY($1::uuid[])', [ownedLoans])
        await pool.query('DELETE FROM loans WHERE id = ANY($1::uuid[])', [ownedLoans])
      }
      await pool.query('DELETE FROM people WHERE id = $1', [personId])
    } finally { await pool.end() }
  })

  async function newLoan(principalCents = 100) {
    const id = randomUUID()
    ownedLoans.push(id)
    const data = { id, personId, principalCents, lentOn: '2026-01-01', purposeConfirmed: true as const, sourceKey: `integration:${id}` }
    return { data, result: await service.createLoan(data) }
  }
  const payment = (amountCents: number) => ({ id: randomUUID(), amountCents, paidOn: '2026-01-02', method: 'cash' as const, receivedConfirmed: true as const })

  it('persists the coordinated shape, identical retries, source conflicts and optional defaults', async () => {
    const { data, result } = await newLoan(2147483647)
    expect(result.created).toBe(true)
    expect(result.loan).toEqual({
      id: data.id, personId, principalCents: 2147483647, lentOn: '2026-01-01', dueOn: null,
      description: '', sourceKey: data.sourceKey, confirmedOn: null, repayments: [], repaidCents: 0, remainingCents: 2147483647,
    })
    expect((await service.createLoan({ ...data, description: '' })).created).toBe(false)
    await expect(service.createLoan({ ...data, principalCents: 1 })).rejects.toMatchObject({ status: 409 })
    await expect(service.createLoan({ ...data, id: randomUUID() })).rejects.toMatchObject({ status: 409 })
    expect((await service.createPerson({ id: personId, name: 'Integration fixture' })).created).toBe(false)
    await expect(service.createPerson({ id: personId, name: 'Different' })).rejects.toMatchObject({ status: 409 })
    await expect(service.createLoan({ ...data, id: randomUUID(), personId: randomUUID(), sourceKey: randomUUID() })).rejects.toMatchObject({ status: 404 })
    const ledger = await service.listLedger()
    expect(ledger.loans).toContainEqual(result.loan)
    expect(ledger.people).toContainEqual({ id: personId, name: 'Integration fixture' })
  })

  it('serializes competing payments, replays a fully paid loan, and invalidates confirmation', async () => {
    const { data } = await newLoan()
    await service.confirmLoan(data.id, { confirmedOn: '2026-01-01', repaidCents: 0 })
    const inputs = [payment(70), payment(70)]
    const results = await Promise.allSettled(inputs.map((input) => service.addRepayment(data.id, input)))
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(results.find((result) => result.status === 'rejected')).toMatchObject({ reason: { status: 409 } })
    const winner = inputs[results[0].status === 'fulfilled' ? 0 : 1]
    const partial = await service.getLoan(data.id)
    expect(partial.repaidCents).toBe(70)
    expect(partial.confirmedOn).toBeNull()
    await service.addRepayment(data.id, payment(30))
    expect((await service.addRepayment(data.id, winner)).created).toBe(false)
    expect((await service.getLoan(data.id)).remainingCents).toBe(0)
    const confirmation = { confirmedOn: '2026-01-02', repaidCents: 100 }
    expect((await service.confirmLoan(data.id, confirmation)).created).toBe(true)
    expect((await service.confirmLoan(data.id, confirmation)).created).toBe(false)
    await expect(service.confirmLoan(data.id, { ...confirmation, repaidCents: 70 })).rejects.toMatchObject({ status: 409 })
    await expect(service.confirmLoan(data.id, { ...confirmation, confirmedOn: '2026-01-01' })).rejects.toMatchObject({ status: 400 })
    await expect(service.confirmLoan(data.id, { ...confirmation, confirmedOn: '2026-12-09' })).rejects.toMatchObject({ status: 400 })
    expect((await pool.query('SELECT * FROM months ORDER BY id')).rows).toEqual(originalMonths)
  })

  it.each(['id', 'sourceKey'] as const)('translates concurrent cross-loan %s conflicts to 409', async (key) => {
    const first = await newLoan()
    const second = await newLoan()
    const shared = randomUUID()
    const inputs = [payment(10), payment(10)].map((input) => ({ ...input, [key]: shared }))
    const results = await Promise.allSettled([
      service.addRepayment(first.data.id, inputs[0]), service.addRepayment(second.data.id, inputs[1]),
    ])
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(results.find((result) => result.status === 'rejected')).toMatchObject({ reason: { status: 409 } })
  })

  it('serializes identical concurrent retries and payment/confirmation snapshots', async () => {
    const { data } = await newLoan()
    const input = payment(10)
    const retries = await Promise.all([service.addRepayment(data.id, input), service.addRepayment(data.id, input)])
    expect(retries.map((result) => result.created).sort()).toEqual([false, true])
    const results = await Promise.allSettled([
      service.confirmLoan(data.id, { confirmedOn: '2026-01-02', repaidCents: 10 }),
      service.addRepayment(data.id, payment(10)),
    ])
    expect(results[1].status).toBe('fulfilled')
    if (results[0].status === 'rejected') expect(results[0].reason).toMatchObject({ status: 409 })
    const current = await service.getLoan(data.id)
    expect(current.repaidCents).toBe(20)
    expect(current.confirmedOn).toBeNull()
  })

  it('enforces database check/FK/unique constraints independently of request validation', async () => {
    const { data } = await newLoan()
    await expect(pool.query('INSERT INTO people (id, name) VALUES ($1, $2)', [randomUUID(), ' '])).rejects.toMatchObject({ code: '23514' })
    await expect(pool.query('INSERT INTO loans (id, person_id, principal_cents, lent_on) VALUES ($1, $2, 0, $3)', [randomUUID(), personId, '2026-01-01'])).rejects.toMatchObject({ code: '23514' })
    await expect(pool.query('INSERT INTO loans (id, person_id, principal_cents, lent_on) VALUES ($1, $2, 1, $3)', [randomUUID(), randomUUID(), '2026-01-01'])).rejects.toMatchObject({ code: '23503' })
    await expect(pool.query('UPDATE loans SET principal_cents = 2147483648 WHERE id = $1', [data.id])).rejects.toMatchObject({ code: '22003' })
    await expect(pool.query('UPDATE loans SET due_on = $2 WHERE id = $1', [data.id, '2025-12-31'])).rejects.toMatchObject({ code: '23514' })
    await expect(pool.query('UPDATE loans SET source_key = $2 WHERE id = $1', [data.id, ' '])).rejects.toMatchObject({ code: '23514' })
    await expect(pool.query('INSERT INTO loan_repayments (id, loan_id, amount_cents, paid_on, method) VALUES ($1, $2, -1, $3, $4)', [randomUUID(), data.id, '2026-01-01', 'cash'])).rejects.toMatchObject({ code: '23514' })
    await expect(pool.query('INSERT INTO loan_repayments (id, loan_id, amount_cents, paid_on, method) VALUES ($1, $2, 1, $3, $4)', [randomUUID(), data.id, '2026-01-01', 'card'])).rejects.toMatchObject({ code: '23514' })
  })

  it('serves real route wrappers and creation/replay/conflict statuses across persisted writes', async () => {
    const { data } = await newLoan()
    const router = createLoanRouter(service)
    const input = payment(100)
    const request = (body: unknown) => router.request(`/api/loans/${data.id}/repayments`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const first = await request(input)
    expect(first.status).toBe(201)
    expect(await first.json()).toMatchObject({ loan: { id: data.id, repaidCents: 100, remainingCents: 0 } })
    expect((await request(input)).status).toBe(200)
    expect((await request({ ...input, amountCents: 99 })).status).toBe(409)
    expect((await request({ ...input, amountCents: 0 })).status).toBe(400)
    expect((await router.request(`/api/loans/${randomUUID()}`)).status).toBe(404)
  })
})
