import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { databaseConfig } from './env';
import * as schema from './schema';

export const pool = new Pool(databaseConfig);

export const db = drizzle(pool, { schema });
