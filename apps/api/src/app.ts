import { Scalar } from '@scalar/hono-api-reference';
import { desc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { openAPIRouteHandler } from 'hono-openapi';
import { db, pool } from './db';
import { env } from './env';
import { auditedMonth } from './finance';
import { createLoanService } from './loans';
import { createLoanRouter } from './loans-router';
import { requestLogger } from './logger';
import { createMonthImportRouter } from './month-import-router';
import { createMonthImportService } from './month-import-service';
import { getMonthDocumentation, healthDocumentation, listMonthsDocumentation } from './openapi';
import { months } from './schema';

const app = new Hono();
const corsOrigin = `http://${env.APP_IP}:${env.WEB_PORT}`;

app.use('*', requestLogger());
app.use('*', cors({ origin: corsOrigin, exposeHeaders: ['X-Request-Id'] }));
app.route('/', createLoanRouter(createLoanService(pool)));
app.route('/', createMonthImportRouter(createMonthImportService(pool)));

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

app.get(
  '/api/openapi.json',
  openAPIRouteHandler(app, {
    documentation: {
      info: {
        title: 'Minhas financas API',
        version: '1.1.0',
        description:
          'API pessoal, sem autenticacao. Documentos mensais em reais (BRL) aceitam banco e dinheiro (origin cash, cashMovementId), distinguindo ganhos/gastos dos totais bancarios statement*. Ledger de emprestimos em centavos. O painel compoe gastos e ganhos mensais com o ledger, inclusive dinheiro, sem modificar os documentos. loanMovementId vincula um lancamento ja contabilizado ao emprestimo ou devolucao para evitar soma duplicada.',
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

app.onError((_error, context) => {
  return context.json({ message: 'Não foi possível acessar os dados financeiros.' }, 500);
});

app.notFound((context) => context.json({ message: 'Rota não encontrada.' }, 404));

export default app;
