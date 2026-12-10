CREATE TABLE IF NOT EXISTS "month_imports" (
	"id" uuid PRIMARY KEY NOT NULL,
	"month_id" text NOT NULL,
	"fingerprint" text NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "month_imports" ADD CONSTRAINT "month_imports_month_id_months_id_fk" FOREIGN KEY ("month_id") REFERENCES "public"."months"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "month_imports_month_id_idx" ON "month_imports" USING btree ("month_id");