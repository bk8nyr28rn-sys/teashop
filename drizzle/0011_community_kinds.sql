-- Community kinds: the five LGBTQ letters are "identity" communities (one per
-- person); hobbies are "interest" communities (join freely, any number).
ALTER TYPE "public"."community_kind" RENAME VALUE 'orientation' TO 'identity';
--> statement-breakpoint
ALTER TYPE "public"."community_kind" RENAME VALUE 'open' TO 'interest';
--> statement-breakpoint
ALTER TABLE "community" ALTER COLUMN "kind" SET DEFAULT 'interest';
--> statement-breakpoint
-- Rebuilt below, once trans/queer memberships no longer conflict.
DROP INDEX "community_member_one_orientation";
--> statement-breakpoint
-- Trans and queer & questioning become identity communities too.
UPDATE "community" SET "kind" = 'identity' WHERE "slug" IN ('trans', 'queer');
--> statement-breakpoint
-- Anyone now in two identity communities keeps the one they joined first.
DELETE FROM "community_member" m
USING "community" c
WHERE c."id" = m."community_id" AND c."kind" = 'identity'
  AND EXISTS (
    SELECT 1 FROM "community_member" o JOIN "community" oc ON oc."id" = o."community_id"
    WHERE o."user_id" = m."user_id" AND oc."kind" = 'identity'
      AND (o."created_at", o."community_id") < (m."created_at", m."community_id")
  );
--> statement-breakpoint
-- ...and leaves the topics of the community they no longer belong to (bans stay).
DELETE FROM "circle_member" cm
USING "circle" ci
WHERE ci."id" = cm."circle_id" AND ci."community_id" IS NOT NULL AND cm."status" <> 'banned'
  AND NOT EXISTS (SELECT 1 FROM "community_member" m WHERE m."community_id" = ci."community_id" AND m."user_id" = cm."user_id");
--> statement-breakpoint
UPDATE "community_member" m SET "kind" = c."kind" FROM "community" c WHERE c."id" = m."community_id";
--> statement-breakpoint
CREATE UNIQUE INDEX "community_member_one_identity" ON "community_member" USING btree ("user_id") WHERE "community_member"."kind" = 'identity';
--> statement-breakpoint
-- LGBTQ order.
UPDATE "community" SET "sort_order" = CASE "slug" WHEN 'lesbian' THEN 10 WHEN 'gay' THEN 20 WHEN 'bi' THEN 30 WHEN 'trans' THEN 40 WHEN 'queer' THEN 50 ELSE "sort_order" END
WHERE "slug" IN ('lesbian', 'gay', 'bi', 'trans', 'queer');
--> statement-breakpoint
-- Starter interest communities, each with one topic to post in.
INSERT INTO "community" ("id", "slug", "name", "description", "kind", "sort_order") VALUES
  (gen_random_uuid()::text, 'books', '{"en":"Books","zh":"读书"}', '{"en":"What you''re reading, and what you can''t stop thinking about.","zh":"在读什么，读完放不下的书。"}', 'interest', 110),
  (gen_random_uuid()::text, 'sports', '{"en":"Sport & fitness","zh":"运动健身"}', '{"en":"Running buddies, gym talk, team sports.","zh":"跑步搭子、健身、球类运动。"}', 'interest', 120),
  (gen_random_uuid()::text, 'games', '{"en":"Gaming","zh":"游戏"}', '{"en":"Video games, board games, finding a squad.","zh":"电子游戏、桌游、找队友。"}', 'interest', 130),
  (gen_random_uuid()::text, 'travel', '{"en":"Travel","zh":"旅行"}', '{"en":"Queer-friendly places, trips and tips.","zh":"友善的目的地、旅途和攻略。"}', 'interest', 140),
  (gen_random_uuid()::text, 'music', '{"en":"Music","zh":"音乐"}', '{"en":"Playlists, concerts, making music.","zh":"歌单、演出、自己做音乐。"}', 'interest', 150),
  (gen_random_uuid()::text, 'film', '{"en":"Film & TV","zh":"影视"}', '{"en":"What to watch next — queer stories especially.","zh":"接下来看什么——尤其是酷儿故事。"}', 'interest', 160)
ON CONFLICT ("slug") DO NOTHING;
--> statement-breakpoint
INSERT INTO "circle" ("id", "slug", "name", "description", "visibility", "min_trust_level", "community_id")
SELECT gen_random_uuid()::text, c."slug" || '-chat', '{"en":"Chat","zh":"聊聊"}'::jsonb, c."description", 'open', 0, c."id"
FROM "community" c
WHERE c."slug" IN ('books', 'sports', 'games', 'travel', 'music', 'film')
ON CONFLICT ("slug") DO NOTHING;
