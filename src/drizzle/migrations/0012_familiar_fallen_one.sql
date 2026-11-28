ALTER TABLE "users" ALTER COLUMN "contactPhone" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "clerkId" varchar(255);--> statement-breakpoint
CREATE UNIQUE INDEX "user_clerk_id_idx" ON "users" USING btree ("clerkId");