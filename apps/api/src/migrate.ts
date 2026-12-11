import 'dotenv/config';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { db, pool } from './db';
import { logger } from './logger';

try {
  await migrate(db, { migrationsFolder: './drizzle' });
  logger.info('Database migrations applied');
} catch (err) {
  logger.fatal({ err }, 'Database migrations failed');
  process.exitCode = 1;
} finally {
  await pool.end();
}
