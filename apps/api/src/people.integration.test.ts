import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Pool } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { createLoanService } from './loans'

const databaseUrl = process.env.TEST_DATABASE_URL
const integration = databaseUrl ? describe : describe.skip

integration('person uniqueness in PostgreSQL', () => {
  let pool: Pool
  beforeAll(async () => {
    if (!databaseUrl || !new URL(databaseUrl).pathname.includes('_test')) throw new Error('Use a dedicated _test database, never the personal database.')
    pool = new Pool({ connectionString: databaseUrl })
    await migrate(drizzle(pool), { migrationsFolder: './drizzle' })
  })
  afterAll(async () => { await pool?.end() })

  it('enforces case-insensitive names and normalized whitespace even for direct SQL writes', async () => {
    const name = `Pessoa ${randomUUID()}`
    const service = createLoanService(pool)
    const person = { id: randomUUID(), name }
    await expect(service.createPerson(person)).resolves.toMatchObject({ created: true })
    await expect(service.createPerson(person)).resolves.toMatchObject({ created: false })
    await expect(service.createPerson({ id: randomUUID(), name: `  ${name.toUpperCase().replace(' ', '   ')}  ` })).rejects.toMatchObject({ status: 409 })
    await expect(pool.query('INSERT INTO people (id, name) VALUES ($1, $2)', [randomUUID(), `\t${name.toLowerCase().replace(' ', '\t')}\n`])).rejects.toMatchObject({ code: '23505' })
  })

  it('permits only one simultaneous registration of the same name', async () => {
    const name = `Concorrente ${randomUUID()}`
    const service = createLoanService(pool)
    const results = await Promise.allSettled([
      service.createPerson({ id: randomUUID(), name }),
      service.createPerson({ id: randomUUID(), name: name.toUpperCase() }),
    ])
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1)
    expect(results.find(result => result.status === 'rejected')).toMatchObject({ reason: { status: 409 } })
    expect((await pool.query('SELECT count(*)::int AS count FROM people WHERE lower(name) = lower($1)', [name])).rows[0].count).toBe(1)
  })
})
