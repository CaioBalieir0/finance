import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';
import { z } from 'zod';

config({ path: fileURLToPath(new URL('../../../.env', import.meta.url)) });

const port = z.coerce.number().int().min(1).max(65535);

export const env = z
  .object({
    APP_IP: z.string().min(1),
    API_HOST: z.string().min(1),
    API_PORT: port,
    WEB_PORT: port,
    LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent']),
    POSTGRES_HOST: z.string().min(1),
    POSTGRES_PORT: port,
    POSTGRES_DB: z.string().min(1),
    POSTGRES_USER: z.string().min(1),
    POSTGRES_PASSWORD: z.string().min(1),
  })
  .parse(process.env);

export const databaseConfig = {
  host: env.POSTGRES_HOST,
  port: env.POSTGRES_PORT,
  database: env.POSTGRES_DB,
  user: env.POSTGRES_USER,
  password: env.POSTGRES_PASSWORD,
};
