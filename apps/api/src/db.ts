import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL ?? 'postgres://finance:finance@localhost:5432/finance',
});

export const db = drizzle(pool, { schema });
