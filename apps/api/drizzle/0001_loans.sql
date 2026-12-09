CREATE TABLE IF NOT EXISTS "loan_repayments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"loan_id" uuid NOT NULL,
	"amount_cents" integer NOT NULL,
	"paid_on" date NOT NULL,
	"method" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"source_key" text,
	CONSTRAINT "loan_repayments_source_key_unique" UNIQUE("source_key"),
	CONSTRAINT "loan_repayments_positive_amount" CHECK ("loan_repayments"."amount_cents" > 0),
	CONSTRAINT "loan_repayments_method" CHECK ("loan_repayments"."method" IN ('pix', 'transfer', 'cash', 'other')),
	CONSTRAINT "loan_repayments_source_not_blank" CHECK ("loan_repayments"."source_key" IS NULL OR length(btrim("loan_repayments"."source_key")) > 0)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "loans" (
	"id" uuid PRIMARY KEY NOT NULL,
	"person_id" uuid NOT NULL,
	"principal_cents" integer NOT NULL,
	"lent_on" date NOT NULL,
	"due_on" date,
	"description" text DEFAULT '' NOT NULL,
	"source_key" text,
	"confirmed_on" date,
	CONSTRAINT "loans_source_key_unique" UNIQUE("source_key"),
	CONSTRAINT "loans_positive_principal" CHECK ("loans"."principal_cents" > 0),
	CONSTRAINT "loans_due_date" CHECK ("loans"."due_on" IS NULL OR "loans"."due_on" >= "loans"."lent_on"),
	CONSTRAINT "loans_confirmation_date" CHECK ("loans"."confirmed_on" IS NULL OR "loans"."confirmed_on" >= "loans"."lent_on"),
	CONSTRAINT "loans_source_not_blank" CHECK ("loans"."source_key" IS NULL OR length(btrim("loans"."source_key")) > 0)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "people" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "people_name_not_blank" CHECK (length(btrim("people"."name")) > 0)
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "loan_repayments" ADD CONSTRAINT "loan_repayments_loan_id_loans_id_fk" FOREIGN KEY ("loan_id") REFERENCES "public"."loans"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "loans" ADD CONSTRAINT "loans_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "loan_repayments_loan_id_idx" ON "loan_repayments" USING btree ("loan_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "loans_person_id_idx" ON "loans" USING btree ("person_id");