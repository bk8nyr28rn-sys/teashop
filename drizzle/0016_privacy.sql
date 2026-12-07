ALTER TABLE "community" ADD COLUMN "path" text DEFAULT substr(md5(random()::text || clock_timestamp()::text), 1, 10) NOT NULL;--> statement-breakpoint
ALTER TABLE "profile" ADD COLUMN "sensitive_consent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "community" ADD CONSTRAINT "community_path_unique" UNIQUE("path");--> statement-breakpoint
-- Interest communities keep readable URLs; LGBTQ ones keep the random path set above.
UPDATE "community" SET "path" = "slug" WHERE "kind" = 'interest';--> statement-breakpoint
-- Topics inside LGBTQ communities get neutral URLs too (/c/<slug> was e.g. "gay-dating").
UPDATE "circle" SET "slug" = 't' || substr(md5(random()::text || "id"), 1, 9)
WHERE "community_id" IN (SELECT "id" FROM "community" WHERE "kind" IN ('identity', 'gender'));--> statement-breakpoint
-- Notifications already sent point at the old readable community URLs.
UPDATE "notification" AS n SET "href" = '/communities/' || c."path"
FROM "community" AS c WHERE n."href" = '/communities/' || c."slug";
