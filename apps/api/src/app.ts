import { zValidator } from '@hono/zod-validator'
import { monthSchema } from '@finance/contracts'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { desc, eq } from 'drizzle-orm'
import { db } from './db'
import { months } from './schema'

const app = new Hono()
const corsOrigin = process.env.CORS_ORIGIN ?? 'http://localhost:5173'

app.use('*', cors({ origin: corsOrigin }))

app.get('/api/health', (context) => context.json({ status: 'ok' }))

app.get('/api/months', async (context) => {
  const rows = await db.select().from(months).orderBy(desc(months.id))
  const data = rows.map((month) => monthSchema.parse(month))
  return context.json({ months: data })
})

app.get('/api/months/:id', async (context) => {
  const [row] = await db.select().from(months).where(eq(months.id, context.req.param('id')))
  if (!row) {
    return context.json({ message: 'Mês não encontrado.' }, 404)
  }

  return context.json(monthSchema.parse(row))
})

app.post('/api/months/import', zValidator('json', monthSchema), async (context) => {
  const month = context.req.valid('json')
  await db
    .insert(months)
    .values(month)
    .onConflictDoUpdate({
      target: months.id,
      set: {
        label: month.label,
        currency: month.currency,
        summary: month.summary,
        categories: month.categories,
        incomeSources: month.incomeSources,
        transactions: month.transactions,
      },
    })

  return context.json({ month, imported: true }, 201)
})

app.onError((error, context) => {
  console.error(error)
  return context.json({ message: 'Não foi possível acessar os dados financeiros.' }, 500)
})

app.notFound((context) => context.json({ message: 'Rota não encontrada.' }, 404))

export default app
