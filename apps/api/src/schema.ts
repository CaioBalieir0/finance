import type {
  Category,
  ImportMetadata,
  IncomeSource,
  MonthBatchImport,
  Summary,
  Transaction,
} from '@finance/contracts';
import { sql } from 'drizzle-orm';
import {
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const months = pgTable('months', {
  id: text('id').primaryKey(),
  label: text('label').notNull(),
  currency: text('currency').notNull(),
  summary: jsonb('summary').$type<Summary>().notNull(),
  categories: jsonb('categories').$type<Category[]>().notNull(),
  incomeSources: jsonb('income_sources').$type<IncomeSource[]>().notNull(),
  transactions: jsonb('transactions').$type<Transaction[]>().notNull(),
  importMetadata: jsonb('import_metadata').$type<ImportMetadata>(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const monthImports = pgTable(
  'month_imports',
  {
    id: uuid('id').primaryKey(),
    monthId: text('month_id')
      .notNull()
      .references(() => months.id),
    fingerprint: text('fingerprint').notNull(),
    payload: jsonb('payload').$type<MonthBatchImport>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({ monthIndex: index('month_imports_month_id_idx').on(table.monthId) }),
);

export const people = pgTable(
  'people',
  {
    id: uuid('id').primaryKey(),
    name: text('name').notNull(),
  },
  (table) => ({
    nameNotBlank: check('people_name_not_blank', sql`length(btrim(${table.name})) > 0`),
    uniqueName: uniqueIndex('people_name_unique').on(
      sql`lower(btrim(regexp_replace(${table.name}, '[[:space:]]+', ' ', 'g')))`,
    ),
  }),
);

export const loans = pgTable(
  'loans',
  {
    id: uuid('id').primaryKey(),
    personId: uuid('person_id')
      .notNull()
      .references(() => people.id),
    principalCents: integer('principal_cents').notNull(),
    lentOn: date('lent_on').notNull(),
    dueOn: date('due_on'),
    description: text('description').notNull().default(''),
    sourceKey: text('source_key').unique(),
    confirmedOn: date('confirmed_on'),
  },
  (table) => ({
    personIndex: index('loans_person_id_idx').on(table.personId),
    positivePrincipal: check('loans_positive_principal', sql`${table.principalCents} > 0`),
    validDueDate: check(
      'loans_due_date',
      sql`${table.dueOn} IS NULL OR ${table.dueOn} >= ${table.lentOn}`,
    ),
    validConfirmation: check(
      'loans_confirmation_date',
      sql`${table.confirmedOn} IS NULL OR ${table.confirmedOn} >= ${table.lentOn}`,
    ),
    nonblankSource: check(
      'loans_source_not_blank',
      sql`${table.sourceKey} IS NULL OR length(btrim(${table.sourceKey})) > 0`,
    ),
  }),
);

export const loanRepayments = pgTable(
  'loan_repayments',
  {
    id: uuid('id').primaryKey(),
    loanId: uuid('loan_id')
      .notNull()
      .references(() => loans.id),
    amountCents: integer('amount_cents').notNull(),
    paidOn: date('paid_on').notNull(),
    method: text('method').notNull(),
    note: text('note').notNull().default(''),
    sourceKey: text('source_key').unique(),
  },
  (table) => ({
    loanIndex: index('loan_repayments_loan_id_idx').on(table.loanId),
    positiveAmount: check('loan_repayments_positive_amount', sql`${table.amountCents} > 0`),
    validMethod: check(
      'loan_repayments_method',
      sql`${table.method} IN ('pix', 'transfer', 'cash', 'other')`,
    ),
    nonblankSource: check(
      'loan_repayments_source_not_blank',
      sql`${table.sourceKey} IS NULL OR length(btrim(${table.sourceKey})) > 0`,
    ),
  }),
);
