ALTER TABLE "sources" ADD COLUMN "reliability" real;
--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "spam_count" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "discovered" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "telegram_posts" ADD COLUMN "spam" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "telegram_posts" ADD COLUMN "translation" text;
