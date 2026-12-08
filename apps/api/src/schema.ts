import { jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core'
import type { Category, IncomeSource, Summary, Transaction } from '@finance/contracts'

export const months = pgTable('months', {
  id: text('id').primaryKey(),
  label: text('label').notNull(),
  currency: text('currency').notNull(),
  summary: jsonb('summary').$type<Summary>().notNull(),
  categories: jsonb('categories').$type<Category[]>().notNull(),
  incomeSources: jsonb('income_sources').$type<IncomeSource[]>().notNull(),
  transactions: jsonb('transactions').$type<Transaction[]>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})
