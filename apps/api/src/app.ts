import { monthImportSchema } from '@finance/contracts';
import { zValidator } from '@hono/zod-validator';
import { Scalar } from '@scalar/hono-api-reference';
import { desc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { openAPIRouteHandler } from 'hono-openapi';
import { db, pool } from './db';
import { auditedMonth } from './finance';
import { createLoanService } from './loans';
import { createLoanRouter } from './loans-router';
import {
  getMonthDocumentation,
  healthDocumentation,
  importMonthDocumentation,
  listMonthsDocumentation,
} from './openapi';
import { months } from './schema';

const app = new Hono();
const corsOrigin = process.env.CORS_ORIGIN ?? 'http://localhost:5173';

app.use('*', cors({ origin: corsOrigin }));
app.route('/', createLoanRouter(createLoanService(pool)));

app.get('/api/health', healthDocumentation, (context) => context.json({ status: 'ok' }));

app.get('/api/months', listMonthsDocumentation, async (context) => {
  const rows = await db.select().from(months).orderBy(desc(months.id));
  const data = rows.map(auditedMonth);
  return context.json({ months: data });
});

app.get('/api/months/:id', getMonthDocumentation, async (context) => {
  const [row] = await db
    .select()
    .from(months)
    .where(eq(months.id, context.req.param('id')));
  if (!row) {
    return context.json({ message: 'Mês não encontrado.' }, 404);
  }

  return context.json(auditedMonth(row));
});

app.post(
  '/api/months/import',
  importMonthDocumentation,
  zValidator('json', monthImportSchema),
  async (context) => {
    const { audit, ...month } = auditedMonth(context.req.valid('json'));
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
          importMetadata: month.importMetadata,
        },
      });

    return context.json({ month: { ...month, audit }, imported: true }, 201);
  },
);

app.get(
  '/api/openapi.json',
  openAPIRouteHandler(app, {
    documentation: {
      info: {
        title: 'Minhas financas API',
        version: '1.0.0',
        description:
          'API local e pessoal, sem autenticacao. Documentos mensais importados em reais (BRL); ledger de emprestimos em centavos. O painel compoe gastos e ganhos mensais com o ledger, inclusive dinheiro, sem modificar os documentos. loanMovementId vincula um lancamento ja contabilizado ao emprestimo ou devolucao para evitar soma duplicada.',
      },
    },
    exclude: ['/api/docs', '/api/openapi.json'],
  }),
);

app.get(
  '/api/docs',
  Scalar({
    url: '/api/openapi.json',
    pageTitle: 'Minhas financas | API',
    persistAuth: false,
    telemetry: false,
  }),
);

app.onError((error, context) => {
  console.error(error);
  return context.json({ message: 'Não foi possível acessar os dados financeiros.' }, 500);
});

app.notFound((context) => context.json({ message: 'Rota não encontrada.' }, 404));

export default app;
