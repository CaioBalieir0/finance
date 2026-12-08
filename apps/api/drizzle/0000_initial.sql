CREATE TABLE IF NOT EXISTS "months" (
  "id" text PRIMARY KEY NOT NULL,
  "label" text NOT NULL,
  "currency" text NOT NULL,
  "summary" jsonb NOT NULL,
  "categories" jsonb NOT NULL,
  "income_sources" jsonb NOT NULL,
  "transactions" jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
