import 'dotenv/config';
import { serve } from '@hono/node-server';
import app from './app';
import { logger } from './logger';

const port = Number(process.env.API_PORT ?? 3333);

const server = serve({ fetch: app.fetch, port }, (info) => {
  logger.info({ port: info.port }, 'API listening');
});

server.on('error', (err) => {
  logger.fatal({ err }, 'API server failed');
  process.exitCode = 1;
});
