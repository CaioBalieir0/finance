import { randomUUID } from 'node:crypto';
import type { MiddlewareHandler } from 'hono';
import pino, { type DestinationStream, type Logger } from 'pino';
import { env } from './env';

export function createLogger(level = env.LOG_LEVEL, destination?: DestinationStream) {
  const options: pino.LoggerOptions = {
    level,
    base: { service: 'finance-api' },
    serializers: {
      // Database errors can contain SQL parameters, financial data and credentials.
      err: (error: unknown) => {
        if (!(error instanceof Error)) return { type: 'Error' };
        const header = error.message ? `${error.name}: ${error.message}` : error.name;
        const stack = error.stack;
        return {
          type: 'Error',
          stack: stack?.startsWith(`${header}\n`)
            ? stack
                .slice(header.length + 1)
                .split('\n')
                .filter((line) => /^\s+at /.test(line))
                .join('\n')
            : undefined,
        };
      },
    },
  };
  return destination ? pino(options, destination) : pino(options);
}

export const logger = createLogger();

export function requestLogger(log: Logger = logger): MiddlewareHandler {
  return async (context, next) => {
    const requestId = randomUUID();
    const requestLog = log.child({ requestId });
    const started = performance.now();
    context.header('X-Request-Id', requestId);
    await next();
    const status = context.res.status;
    const level = status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info';
    requestLog[level](
      {
        method: context.req.method,
        route: context.req.routePath === '*' ? 'unmatched' : context.req.routePath,
        status,
        durationMs: Math.round((performance.now() - started) * 100) / 100,
        ...(status >= 500 && context.error ? { err: context.error } : {}),
      },
      'HTTP request completed',
    );
  };
}
