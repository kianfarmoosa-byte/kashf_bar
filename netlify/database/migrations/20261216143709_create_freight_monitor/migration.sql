CREATE TABLE "freight_events" (
	"id" serial PRIMARY KEY,
	"message" text NOT NULL,
	"at" bigint NOT NULL,
	"action" text NOT NULL,
	"detail" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" text PRIMARY KEY,
	"source" text NOT NULL,
	"text" text NOT NULL,
	"url" text NOT NULL,
	"published" bigint NOT NULL,
	"analysis" jsonb NOT NULL,
	"saved" boolean DEFAULT false NOT NULL,
	"verdict" text,
	"reviewed" bigint,
	"note" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sources" (
	"id" text PRIMARY KEY,
	"name" text NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"checked" bigint,
	"due" bigint DEFAULT 0 NOT NULL,
	"error" text DEFAULT '' NOT NULL,
	"count" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX "history_idx" ON "freight_events" ("message");--> statement-breakpoint
CREATE INDEX "publication_idx" ON "messages" ("published");