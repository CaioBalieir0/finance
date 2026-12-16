import { serve } from '@hono/node-server';
import app from './app';
import { env } from './env';
import { logger } from './logger';

const server = serve({ fetch: app.fetch, hostname: env.API_HOST, port: env.API_PORT }, (info) => {
  logger.info({ port: info.port, url: `http://${env.APP_IP}:${env.API_PORT}` }, 'API listening');
});

server.on('error', (err) => {
  logger.fatal({ err }, 'API server failed');
  process.exitCode = 1;
});
