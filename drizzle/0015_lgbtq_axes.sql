-- Trans & non-binary becomes its own axis (gender identity), so it no longer counts
-- towards the one-orientation-community rule. A new enum value can't be used in the
-- same transaction it was added in (drizzle runs all migrations in one), so the type
-- is rebuilt instead of `ADD VALUE`.
ALTER TYPE "public"."community_kind" RENAME TO "community_kind_old";--> statement-breakpoint
CREATE TYPE "public"."community_kind" AS ENUM('identity', 'gender', 'interest');--> statement-breakpoint
DROP INDEX IF EXISTS "community_member_one_identity";--> statement-breakpoint
ALTER TABLE "community" ALTER COLUMN "kind" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "community" ALTER COLUMN "kind" SET DATA TYPE "public"."community_kind" USING "kind"::text::"public"."community_kind";--> statement-breakpoint
ALTER TABLE "community" ALTER COLUMN "kind" SET DEFAULT 'interest';--> statement-breakpoint
ALTER TABLE "community_member" ALTER COLUMN "kind" SET DATA TYPE "public"."community_kind" USING "kind"::text::"public"."community_kind";--> statement-breakpoint
DROP TYPE "public"."community_kind_old";--> statement-breakpoint
UPDATE "community" SET "kind" = 'gender' WHERE "slug" = 'trans';--> statement-breakpoint
UPDATE "community_member" SET "kind" = 'gender' WHERE "community_id" IN (SELECT "id" FROM "community" WHERE "slug" = 'trans');--> statement-breakpoint
CREATE UNIQUE INDEX "community_member_one_identity" ON "community_member" USING btree ("user_id") WHERE "community_member"."kind" = 'identity';--> statement-breakpoint
-- Misgendering and deadnaming get their own report reason.
ALTER TYPE "public"."report_reason" ADD VALUE 'misgendering' BEFORE 'sexual';
