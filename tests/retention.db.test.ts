import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createDb, type Db } from "@/db";
import {
  application,
  auditLog,
  community,
  communityApplication,
  communityProposal,
  profile,
  session,
  user,
  verification,
} from "@/db/schema";
import { ensureProfile } from "@/lib/membership";
import { RETENTION, runRetention } from "@/lib/retention";

const url = process.env.TEST_DATABASE_URL;
const DAY = 24 * 60 * 60_000;

describe.skipIf(!url)("data retention (postgres)", () => {
  let db: Db;
  let close: () => Promise<void>;

  beforeAll(async () => {
    const conn = createDb(url!);
    db = conn.db;
    close = () => conn.client.end();
    await migrate(db, { migrationsFolder: "drizzle" });
  });
  afterAll(async () => close?.());
  beforeEach(async () => {
    await db.execute(sql`truncate table "user", verification, audit_log restart identity cascade`);
  });

  async function person(status: "pending" | "approved" = "pending") {
    const id = randomUUID();
    await db.insert(user).values({ id, name: "", email: `${id}@test.local` });
    await ensureProfile(db, id);
    await db.update(profile).set({ status }).where(eq(profile.userId, id));
    return id;
  }
  const ago = (days: number) => new Date(Date.now() - days * DAY);

  it("withdraws undecided applications after 30 days and deletes what people wrote", async () => {
    const [{ id: les }] = await db.select({ id: community.id }).from(community).where(eq(community.slug, "lesbian"));
    const old = await person();
    const fresh = await person();
    const answers = [{ questionId: "why", answer: "Something personal." }];
    await db.insert(application).values([
      { id: randomUUID(), userId: old, answers, communityIds: [les], createdAt: ago(31) },
      { id: randomUUID(), userId: fresh, answers, communityIds: [les], createdAt: ago(5) },
    ]);
    const member = await person("approved");
    await db.insert(communityApplication).values({
      id: randomUUID(),
      userId: member,
      communityId: les,
      answer: "About me, in my own words.",
      createdAt: ago(40),
    });
    await db.insert(communityProposal).values({
      id: randomUUID(),
      userId: member,
      name: "Knitting",
      description: "Yarn talk.",
      reason: "Why I want it.",
      createdAt: ago(40),
    });

    const report = await runRetention(db);
    expect(report).toMatchObject({ applications: 1, communityApplications: 1, proposals: 1 });
    const apps = Object.fromEntries((await db.select().from(application)).map((a) => [a.userId, a]));
    expect(apps[old]).toMatchObject({ status: "withdrawn", answers: null, communityIds: null });
    expect(apps[fresh]).toMatchObject({ status: "pending", answers });
    // They can apply again.
    expect((await db.select().from(profile).where(eq(profile.userId, old)))[0].status).toBe("new");
    expect((await db.select().from(profile).where(eq(profile.userId, fresh)))[0].status).toBe("pending");
    expect((await db.select().from(communityApplication))[0]).toMatchObject({ status: "withdrawn", answer: null });
    expect((await db.select().from(communityProposal))[0]).toMatchObject({ status: "withdrawn", reason: null });
  });

  it("deletes expired sign-ins and codes, and audit entries older than two years", async () => {
    const u = await person("approved");
    await db.insert(session).values([
      { id: "old", token: "t-old", userId: u, expiresAt: ago(1) },
      { id: "live", token: "t-live", userId: u, expiresAt: new Date(Date.now() + DAY) },
    ]);
    await db.insert(verification).values([
      { id: "v-old", identifier: "x", value: "1", expiresAt: ago(1) },
      { id: "v-live", identifier: "y", value: "2", expiresAt: new Date(Date.now() + DAY) },
    ]);
    await db.insert(auditLog).values([
      { id: "a-old", action: "x", targetType: "t", targetId: "1", createdAt: ago(RETENTION.auditLogDays + 1) },
      { id: "a-new", action: "x", targetType: "t", targetId: "2", createdAt: ago(10) },
    ]);
    expect(await runRetention(db)).toMatchObject({ sessions: 1, codes: 1, auditEntries: 1 });
    expect((await db.select().from(session)).map((s) => s.id)).toEqual(["live"]);
    expect((await db.select().from(verification)).map((v) => v.id)).toEqual(["v-live"]);
    expect((await db.select().from(auditLog)).map((a) => a.id)).toEqual(["a-new"]);
  });
});
