ALTER TABLE "users" ADD COLUMN "is_admin" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "users" SET "is_admin" = true WHERE "id" = (SELECT "id" FROM "users" WHERE "group_id" = '00000000-0000-4000-8000-000000000001' ORDER BY "created_at", "id" LIMIT 1);--> statement-breakpoint
ALTER TABLE "sessions" DROP COLUMN "is_admin";
