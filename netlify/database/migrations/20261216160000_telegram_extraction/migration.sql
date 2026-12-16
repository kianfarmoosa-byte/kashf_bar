ALTER TABLE "sources" ADD COLUMN "section" text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "category" text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "language" text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "declared_type" text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "note" text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "subscribers" integer;
--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "hi_mark" bigint;
--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "lo_mark" bigint;
--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "backfill_done" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "posts" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "demand" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "last_post" bigint;
--> statement-breakpoint
CREATE TABLE "telegram_posts" (
	"id" text PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"msg_id" integer NOT NULL,
	"published" bigint NOT NULL,
	"date" text NOT NULL,
	"text" text NOT NULL,
	"media_type" text DEFAULT 'text' NOT NULL,
	"media" jsonb NOT NULL,
	"links" jsonb NOT NULL,
	"hashtags" jsonb NOT NULL,
	"views" integer,
	"forwards" integer,
	"replies" integer,
	"author" text,
	"forwarded_from" text,
	"reply_to" integer,
	"edited" boolean DEFAULT false NOT NULL,
	"url" text NOT NULL,
	"klass" text,
	"confidence" real,
	"fields" jsonb,
	"ingested" boolean DEFAULT false NOT NULL,
	"fetched" bigint NOT NULL
);
--> statement-breakpoint
CREATE INDEX "telegram_posts_source_idx" ON "telegram_posts" ("source", "published");
--> statement-breakpoint
CREATE INDEX "telegram_posts_published_idx" ON "telegram_posts" ("published");
