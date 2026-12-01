CREATE TYPE "public"."event_status" AS ENUM('draft', 'published', 'upcoming', 'ongoing', 'completed', 'cancelled', 'postponed');--> statement-breakpoint
ALTER TABLE "events" DROP CONSTRAINT "events_venueId_venues_venueId_fk";
--> statement-breakpoint
DROP INDEX "event_date_idx";--> statement-breakpoint
ALTER TABLE "events" ALTER COLUMN "orgId" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ALTER COLUMN "ticketPrice" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ALTER COLUMN "ticketsSold" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ALTER COLUMN "createdAt" SET DATA TYPE timestamp with time zone;--> statement-breakpoint
ALTER TABLE "events" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "events" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp with time zone;--> statement-breakpoint
ALTER TABLE "events" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "createdBy" integer;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "coverImageUrl" text;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "startTime" timestamp with time zone NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "endTime" timestamp with time zone NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "timezone" varchar(64) DEFAULT 'UTC' NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "currency" varchar(3) DEFAULT 'USD' NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "maxTicketsPerOrder" integer DEFAULT 10;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "salesStartAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "salesEndAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "status" "event_status" DEFAULT 'draft' NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "publishedAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "cancelledAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "cancellationReason" text;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "refundPolicy" text;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "transferPolicy" text;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "ageRestriction" integer;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "requiresId" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "contactEmail" varchar(255);--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "contactPhone" varchar(32);--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "externalUrl" text;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "deletedAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_createdBy_users_digitalId_fk" FOREIGN KEY ("createdBy") REFERENCES "public"."users"("digitalId") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_venueId_venues_venueId_fk" FOREIGN KEY ("venueId") REFERENCES "public"."venues"("venueId") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "event_start_time_idx" ON "events" USING btree ("startTime");--> statement-breakpoint
CREATE INDEX "event_status_idx" ON "events" USING btree ("status");--> statement-breakpoint
CREATE INDEX "event_org_status_idx" ON "events" USING btree ("orgId","status");--> statement-breakpoint
CREATE INDEX "event_status_start_idx" ON "events" USING btree ("status","startTime");--> statement-breakpoint
CREATE INDEX "event_upcoming_idx" ON "events" USING btree ("startTime") WHERE "events"."status" = 'upcoming';--> statement-breakpoint
CREATE INDEX "event_deleted_idx" ON "events" USING btree ("deletedAt");--> statement-breakpoint
ALTER TABLE "events" DROP COLUMN "date";--> statement-breakpoint
ALTER TABLE "events" DROP COLUMN "time";--> statement-breakpoint
ALTER TABLE "events" DROP COLUMN "eventStatus";--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_time_range_check" CHECK ("events"."endTime" > "events"."startTime");--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_ticket_price_check" CHECK ("events"."ticketPrice" IS NULL OR "events"."ticketPrice" >= 0);--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_tickets_total_check" CHECK ("events"."ticketsTotal" > 0);--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_tickets_sold_check" CHECK ("events"."ticketsSold" >= 0 AND "events"."ticketsSold" <= "events"."ticketsTotal");--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_age_restriction_check" CHECK ("events"."ageRestriction" IS NULL OR "events"."ageRestriction" >= 0);--> statement-breakpoint
DROP TYPE "public"."eventStatus";