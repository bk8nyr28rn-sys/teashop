-- Starter communities, and the group circles from 0004 moved inside them.
-- Like 0004 this runs once per database; anything admins rename later is left alone.
INSERT INTO "community" ("id", "slug", "name", "description", "kind", "sort_order") VALUES
  (gen_random_uuid()::text, 'gay', '{"en":"Gay men","zh":"男同社区"}', '{"en":"For gay, bi and queer men.","zh":"男同志、双性恋与酷儿男性的空间。"}', 'orientation', 10),
  (gen_random_uuid()::text, 'lesbian', '{"en":"Lesbians","zh":"女同社区"}', '{"en":"For lesbian, bi and queer women.","zh":"女同志、双性恋与酷儿女性的空间。"}', 'orientation', 20),
  (gen_random_uuid()::text, 'bi', '{"en":"Bi+ & Pan","zh":"双性恋社区"}', '{"en":"Bi, pan, and everyone attracted to more than one gender.","zh":"双性恋、泛性恋，以及被不止一种性别吸引的人。"}', 'orientation', 30),
  (gen_random_uuid()::text, 'trans', '{"en":"Trans & Non-binary","zh":"跨性别社区"}', '{"en":"For trans and non-binary members.","zh":"跨性别与非二元成员的空间。"}', 'open', 40),
  (gen_random_uuid()::text, 'queer', '{"en":"Queer & Questioning","zh":"酷儿 / 探索中"}', '{"en":"No label needed. Still figuring it out is welcome.","zh":"不需要标签，还在探索也欢迎。"}', 'open', 50)
ON CONFLICT ("slug") DO NOTHING;
--> statement-breakpoint
-- Existing group circles become topics inside their community (open to its members).
UPDATE "circle" SET "slug" = 'gay-dating', "name" = '{"en":"Dating & love","zh":"恋爱与约会"}', "description" = '{"en":"First dates, relationships, heartbreak.","zh":"第一次约会、恋爱、失恋。"}',
  "visibility" = 'open', "min_trust_level" = 0, "community_id" = (SELECT "id" FROM "community" WHERE "slug" = 'gay')
WHERE "slug" = 'gay-bi-men' AND NOT EXISTS (SELECT 1 FROM "circle" WHERE "slug" = 'gay-dating');
--> statement-breakpoint
UPDATE "circle" SET "slug" = 'les-chat', "name" = '{"en":"Everyday","zh":"日常"}', "description" = '{"en":"Anything goes.","zh":"什么都可以聊。"}',
  "visibility" = 'open', "min_trust_level" = 0, "community_id" = (SELECT "id" FROM "community" WHERE "slug" = 'lesbian')
WHERE "slug" = 'sapphic' AND NOT EXISTS (SELECT 1 FROM "circle" WHERE "slug" = 'les-chat');
--> statement-breakpoint
UPDATE "circle" SET "name" = '{"en":"Bi+ chat","zh":"双性恋闲聊"}', "description" = '{"en":"Chat with other bi+ people.","zh":"和其他双性恋者聊聊。"}',
  "visibility" = 'open', "min_trust_level" = 0, "community_id" = (SELECT "id" FROM "community" WHERE "slug" = 'bi')
WHERE "slug" = 'bi-plus' AND "community_id" IS NULL;
--> statement-breakpoint
UPDATE "circle" SET "name" = '{"en":"Transition & life","zh":"过渡与生活"}', "description" = '{"en":"HRT, coming out, everyday life.","zh":"激素、出柜、日常生活。"}',
  "visibility" = 'open', "min_trust_level" = 0, "community_id" = (SELECT "id" FROM "community" WHERE "slug" = 'trans')
WHERE "slug" = 'trans' AND "community_id" IS NULL;
--> statement-breakpoint
INSERT INTO "circle" ("id", "slug", "name", "description", "visibility", "min_trust_level", "community_id")
SELECT gen_random_uuid()::text, v.slug, v.name::jsonb, v.description::jsonb, 'open', 0, c."id"
FROM (VALUES
  ('gay-local', 'gay', '{"en":"Local meetups","zh":"同城"}', '{"en":"Find people nearby.","zh":"认识附近的朋友。"}'),
  ('les-love', 'lesbian', '{"en":"Love & dating","zh":"恋爱"}', '{"en":"Crushes, partners, breakups.","zh":"暗恋、恋爱、分手。"}'),
  ('queer-chat', 'queer', '{"en":"Chat","zh":"聊聊"}', '{"en":"No labels needed.","zh":"不需要标签。"}')
) AS v(slug, community, name, description)
JOIN "community" c ON c."slug" = v.community
ON CONFLICT ("slug") DO NOTHING;
--> statement-breakpoint
-- Anyone already active in a moved circle becomes a member of its community
-- (a second orientation community is skipped by the unique index).
INSERT INTO "community_member" ("community_id", "user_id", "role", "kind")
SELECT DISTINCT ON (cm."user_id", ci."community_id") ci."community_id", cm."user_id", 'member', co."kind"
FROM "circle_member" cm
JOIN "circle" ci ON ci."id" = cm."circle_id"
JOIN "community" co ON co."id" = ci."community_id"
WHERE cm."status" = 'active'
ON CONFLICT DO NOTHING;
