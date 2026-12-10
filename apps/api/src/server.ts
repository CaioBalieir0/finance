import 'dotenv/config';
import { serve } from '@hono/node-server';
import app from './app';

const port = Number(process.env.API_PORT ?? 3333);

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`API de finanças em http://localhost:${info.port}`);
});
