# Qijian (working title)

A privacy-first community for LGBTQ+ people, with paid emotional-support Q&A answered by real people.
**Status: early build** — accounts, membership gating, circles, posts, comments, moderation, account safety and paid Q&A (Stripe Connect) work end-to-end.

## Stack

| Layer     | Choice                                                                                                  |
| --------- | ------------------------------------------------------------------------------------------------------- |
| Framework | Next.js 16 (App Router, Cache Components) + TypeScript                                                  |
| Database  | PostgreSQL + Drizzle ORM (Neon recommended in production)                                               |
| Auth      | Better Auth, passwordless email one-time codes; TOTP step-up for staff                                  |
| i18n      | Built-in dictionaries + `next/root-params` (`/en`, `/zh`); choice remembered per device and per account |
| Styling   | Tailwind CSS 4, system fonts only                                                                       |
| Payments  | Stripe Connect (Express), manual-capture destination charges; fake provider in dev                      |
| Tests     | Vitest (unit + real-Postgres integration + Stripe SDK against a mock server)                            |

> Next.js 16 differs from older versions: `middleware.ts` is now `src/proxy.ts`, and anything reading the session must render inside `<Suspense>`. Read `node_modules/next/dist/docs/` before changing routing or caching.

## Deploying

Two ways, both step by step (first admin, invite-only beta, backups):

- **[docs/SELF-HOST.md](docs/SELF-HOST.md)**: one small server in Tokyo running Docker (Postgres + app + Caddy). About $6–13 a month, and the better choice if members are in mainland China.
- **[docs/DEPLOY.md](docs/DEPLOY.md)**: Vercel + Neon + Resend. No server to look after, but hard to reach from the mainland.

## Getting started

Requires Node.js ≥ 22.12 and a PostgreSQL database.

```sh
npm install
cp .env.example .env.local     # fill in DATABASE_URL and BETTER_AUTH_SECRET
npm run db:migrate             # create tables + starter circles
npm run dev                    # http://localhost:3000
```

Without `RESEND_API_KEY`, sign-in codes are printed to the dev server log (`[dev-email] …`).

**First admin:** sign in once, then run `npm run admin:grant -- you@example.com`. There is deliberately no "first user becomes admin" shortcut. On first visit to the admin area you'll be asked to set up an authenticator app.

**Lost authenticator:** after verifying the person out of band, `npm run mfa:reset -- them@example.com`.

## Scripts

| Command                                                           | What it does                                                                                                                |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `npm test`                                                        | Unit tests. Set `TEST_DATABASE_URL` to a **throwaway** database to also run the Postgres integration tests (it gets wiped). |
| `npm run typecheck`                                               | Generate route types and run `tsc`                                                                                          |
| `npm run lint`                                                    | ESLint                                                                                                                      |
| `npm run build`                                                   | Production build                                                                                                            |
| `npm run format`                                                  | Prettier                                                                                                                    |
| `npm run admin:grant -- <email>` / `npm run mfa:reset -- <email>` | Bootstrap an admin / remove someone's 2FA enrolment                                                                         |
| `npm run db:generate`                                             | Create a migration after editing `src/db/schema.ts`                                                                         |
| `npm run vercel-build`                                            | What Vercel runs: migrations (production only) + build                                                                      |

## How membership works

```
sign in (email code) → onboarding ─┬─ invite code ───────────────────────────────────→ approved + in that code's LGBTQ community
                                   └─ application (3 questions + one LGBTQ community) → pending → admin review → approved + in it
```

## Public square and communities

- **Public square:** circles every approved member can read (Lounge, Questioning, Coming Out Support).
- **Communities** (`lib/communities.ts`) are members-only spaces with their own topics (circles), moderators and feed. Two kinds:
  - **LGBTQ, orientation (`identity`):** lesbian, gay, bi+, queer & questioning — **one per person**, enforced by a unique index (`community_member_one_identity`). Asking for another one is a switch request that leaves the old community on approval (the form says which one and needs a confirmation).
  - **LGBTQ, gender identity (`gender`):** trans & non-binary — its own axis, joined **in addition** to an orientation community (a bi trans woman belongs in both) or on its own (a straight trans person). Same protection as the others.
  - All LGBTQ communities are joined only by invite code or a reviewed application, and membership stays private.
  - **Interest:** books, sport, gaming, travel, music, film — join and leave with one click, as many as you like. No codes, no review.
- **Managing communities** (`lib/community-admin.ts`, _Admin → Communities_):
  - Members (trust 1+) can **propose a new interest community** (name, one-line description, reason; one open proposal at a time). Admins can adjust the name and description — adding the other language — before approving. Approval creates the community with a _Chat_ topic and makes the proposer its moderator. The reason is deleted after the decision.
  - Admins can also create interest communities directly, rename or re-describe any community, and **close** an interest community: it disappears and its posts can't be opened, but nothing is deleted and it can be reopened. The five LGBTQ communities can be renamed but not created or closed.
- Non-members see only a community's name and description; topic links lead to its gate and posts 404.
- **Invite codes belong to an LGBTQ community.** Redeeming one at sign-up approves the member and puts them straight in; existing members can redeem codes from _Communities_. Members (trust 2+) can only create codes for their own community; codes stop working if the inviter leaves. Community-less codes are admin-only.
- **Without a code:** the sign-up application picks one orientation community and/or the trans community — at least one (reviewed by admins); later applications and switches are reviewed by that community's moderators or admins. Answers and the picked community are deleted after the decision.
- **Who is in an LGBTQ community is sensitive:** only fellow members, that community's moderators and admins can see it. Moderators' names are shown to members only; admins see counts, not member lists. Community moderators also moderate its topics, so reports there reach them.

## Announcements

Admins write announcements in _Admin → Announcements_ (`lib/announcements.ts`): one or both languages, optional pin and end time, take down / put back. Each announcement goes to **every member or to one community only** (members of a closed community stop seeing it). Every change is in the audit log. Members see live announcements (pinned first, "new" for three days) at the top of Home and on `/announcements`, in their language or the other one if that's all there is.

## Notifications

`lib/notifications.ts` records a row when something the member is waiting for happens: their sign-up, community or responder application is decided, their proposed community is approved or declined, their question is answered (or expires — the hold is released, nothing charged), or a review ends in a refund. A bell in the header shows the unread count; `/notifications` lists them and one tap marks one read and opens the page. **The wording is deliberately vague** — no community names, question text or amounts are stored or shown — and nothing is emailed or pushed to a lock screen. The daily cron deletes read notifications after 60 days (unread after 120).

## Appearance: community flags or neutral

Each LGBTQ community page (and its topics and posts) is tinted with its flag's colours, and community cards show a small flag. Because a flag on screen can out someone in public, **Neutral appearance** turns all of it off. It's a per-device choice (a cookie, not an account setting), switchable before sign-in (landing and sign-in pages) and in Settings. The server doesn't render flags for neutral devices, so nothing flashes on load (`lib/appearance*.ts`, `components/flag*.tsx`).

## Quick exit and pronouns

- **Quick exit** (`components/quick-exit.tsx`): an "Exit" button in the header, or Esc pressed twice, hides the page and replaces it with an ordinary weather site (`siteConfig.quickExitUrl`). `location.replace` means Back doesn't return to the page that was open; earlier history can't be erased by a website (random community URLs keep it unrevealing).
- **Pronouns** (`lib/pronouns.ts`): optional and off by default, set in Settings — she / he / they presets (shown in the reader's language) or the member's own text (≤ 20 characters, letters and `/ - ' .` only). Shown next to nicknames on posts and comments, which only members can see.

## Blocking, editing, data export, consent

- **Block** (`lib/blocking.ts`, `blockMember` in `lib/community.ts`): from under any post or comment. The two people stop seeing each other's posts and comments everywhere (lists, feed, post pages, comments) and can't reply to each other; the blocked person isn't told. Unblock in Settings.
- **Edit your own post** (`editPost`): title and text, marked "edited" — but not while a report about it is open, so nobody can rewrite what moderators are reviewing.
- **Download my data** (`/api/account/export`, `lib/data-export.ts`): a JSON file of everything held about the member (account, communities, posts, comments, questions, applications, notifications, blocks, reports they made — never who reported or blocked them, nor other people's texts). Only from a session signed in within 15 minutes; neutral file name; logged.
- **Consent for existing members:** anyone in an LGBTQ community without recorded consent is sent to `/consent` once (agree, or leave those communities). Settings shows when consent was given and lets members withdraw it, which leaves every LGBTQ community and withdraws pending applications to them.

## Moderators need two-step verification

Community and circle moderators read application answers and reports, so — like admins and responders — they must enrol an authenticator and pass it in each session. Until then the review queue and moderation pages show a "verify first" panel, and moderation actions send them to the security page (`moderationLock()` in `lib/dal.ts`). Moderators only ever see their own community's queues.

## Privacy decisions (do not regress)

- No orientation / gender-identity column anywhere. Belonging = circle membership.
- Application answers are **deleted** when a decision is made; only the outcome is kept.
- Sessions never store IP address or user agent. Auth rate limiting is shared across serverless instances via Postgres, keyed by an HMAC of `ip|path` — never the raw IP.
- Sign-in codes are stored hashed; emails use a neutral subject and sender.
- No third-party fonts, trackers or analytics. `robots: noindex`, `Referrer-Policy: no-referrer`.
- 18+ only (self-confirmed at onboarding).
- **Explicit consent for sensitive data:** joining or applying to an LGBTQ community (sign-up, invite codes, later applications) needs a separate, unticked consent box; the server refuses without it and records `profile.sensitive_consent_at`. Leaving the community or deleting the account withdraws it.
- **URLs don't name LGBTQ communities:** their URL path (`community.path`) and their topics' slugs are random, so browser history, address-bar suggestions and synced devices show nothing like `/communities/trans`. Interest communities keep readable URLs. Look communities up by `path`, never build links from `slug`.
- **Retention** (`lib/retention.ts`, run daily by the cron): undecided applications/proposals are withdrawn and their texts deleted after 30 days; notifications after 60/120 days; expired sessions and sign-in codes daily; the admin audit log after 2 years.
- **Content-Security-Policy** (`next.config.ts`): pages may only connect, load images/fonts and submit forms to this site (plus Stripe for paying), and can't be framed. Inline scripts stay allowed because nonces would force every page to render per request (no partial prerendering).
- **Moderator powers need a verified second factor in the domain layer** (`actor.staffMfa === "ok"`), not just in pages.
- **Logs:** server errors are logged as one redacted line (route pattern, error name, message with emails and database values masked; never the URL, IP, headers or body) by `lib/error-report.ts`, with an optional throttled alert. Self-hosted, Caddy keeps no access log.
- **The server won't serve without** a real privacy contact (`NEXT_PUBLIC_PRIVACY_CONTACT`, built into the pages) and `CRON_SECRET` (the retention job needs it), besides the auth and email settings (`lib/env.ts`).
- The privacy policy (`/privacy`), terms (`/terms`) and community guidelines (`/guidelines`) state these facts and rules. Change them together with the code, and have them legally reviewed before launch. Joining requires agreeing to the terms and guidelines.

## Project layout

```
src/
  app/[locale]/        pages: landing, sign-in, start, onboarding, pending, home, responder, admin
  app/[locale]/c/      circle, post thread and moderation pages + server actions
  app/api/auth/        Better Auth handler
  db/schema.ts         all tables
  lib/permissions.ts   pure permission rules (unit-tested)
  lib/membership.ts    invite / application state transitions (integration-tested)
  lib/community.ts     circles, posts, comments, reports, trust refresh (integration-tested)
  lib/communities.ts   communities: membership, invite codes, applications and switches, moderators
  lib/community-admin.ts  interest community proposals; admins create, edit, close
  lib/announcements.ts announcement board (admin writes, members read)
  lib/notifications.ts in-app notifications (neutral wording, no push)
  lib/mfa.ts           staff TOTP enrolment / step-up
  lib/accounts.ts      suspension, sign-out-others, account deletion
  lib/qa.ts            paid Q&A lifecycle (ask, authorise, answer+capture, expire, dispute, missed deadlines)
  lib/qa-admin.ts      admin console: stats, logged content unlock, responders, applications, finance, settings
  lib/content-lang.ts  local language detection for user-written text (lang / dir attributes)
  lib/payments/        PaymentProvider interface, Stripe and fake implementations
  lib/crisis.ts        crisis-language detection and support lines
  lib/dal.ts           session → viewer; the only place that reads auth (applies the 2FA downgrade)
  i18n/                locale config, negotiation (cookie → browser), en/zh dictionaries
  proxy.ts             locale redirect + optimistic auth gate
scripts/               grant-admin, reset-mfa, vercel-build
tests/                 Vitest suites
drizzle/               SQL migrations (0004 starter circles, 0010–0011 communities, 0012 announcements, 0013 proposals + announcement audiences, 0014 notifications, 0015 gender axis, 0016 privacy, 0017 blocking + post edits)
docs/DEPLOY.md         production deployment guide (Vercel + Neon)
docs/SELF-HOST.md      self-hosted deployment guide (Docker on one server)
deploy/                Caddyfile, env template and backup script for self-hosting
```

## Not built yet

In-app "See translation" for posts (planned: translate once and cache per language, mock mode until an API key is set, per-user and monthly caps), editing posts, a data export, follow-up messages on paid questions, payout dashboards for responders, optional evidence upload (schema fields exist; must auto-delete after review), and passkeys.
