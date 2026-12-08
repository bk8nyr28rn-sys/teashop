# Deploying the closed beta

Target setup: **Vercel** (hosting) + **Neon** (Postgres, via the Vercel Marketplace) + **Resend** (sign-in emails) + your own **domain**. Expect about an hour, most of it waiting for DNS.

> Members in mainland China? Vercel is often slow or unreachable there. Use **[SELF-HOST.md](SELF-HOST.md)** instead: one server in Tokyo, about $6–13 a month.

## 0. Decide first

| Decision              | Recommendation                                                 | Why                                                                                                                                                                                                                |
| --------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Repository visibility | **Private**                                                    | It's currently public. The code holds no secrets, but a private repo keeps CI logs, issues and the project's existence out of public view. GitHub → repo → Settings → General → Danger Zone → _Change visibility_. |
| Domain                | **Required**                                                   | Resend only delivers to arbitrary addresses from a domain you've verified. Without one, nobody but you can receive sign-in codes.                                                                                  |
| Joining during beta   | **Invite-only** (`APPLICATIONS_OPEN=false`)                    | You hand out codes; no review queue to staff yet.                                                                                                                                                                  |
| Data region           | **EU (Frankfurt)** for Neon, and pick Vercel functions near it | Simplest story for GDPR; keep DB and functions close for speed.                                                                                                                                                    |

**Costs for a small beta:** Vercel Hobby $0, Neon Free $0, Resend Free $0 (3,000 emails/month, 100/day), domain ≈ $10–15/year.
⚠️ Vercel Hobby is for **non-commercial** use. Move to Vercel Pro before you start charging for Q&A.

## 1. Put the code on `main`

Vercel deploys `main` to production. Merge the feature branch (open a pull request and merge it). CI (`.github/workflows/ci.yml`) runs lint, types, tests against a throwaway Postgres, and a build on every push.

## 2. Create the Vercel project

1. vercel.com → _Add New… → Project_ → import the GitHub repo. Framework: Next.js (auto-detected). Leave build settings as they are — Vercel runs the `vercel-build` script automatically.
2. The first deploy will fail (no database yet). That's expected.

## 3. Add the database (Neon)

1. Vercel project → _Storage_ → _Create Database_ → **Neon**.
2. Region: **Frankfurt (eu-central-1)**. Plan: Free.
3. Connect it to the project for the **Production** environment. This adds `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED` (direct, used for migrations).
4. Optional: also connect **Preview** with Neon _branching_ so every preview deploy gets its own copy of the database. Only then set `MIGRATE_ON_PREVIEW=true` for Preview. Never point previews at the production database.

## 4. Add your domain

Vercel project → _Settings → Domains_ → add e.g. `example.org` (buy it there or at any registrar and follow the DNS instructions).

## 5. Set up email (Resend)

1. resend.com → _Domains → Add Domain_ → use a subdomain such as `mail.example.org`.
2. Add the DNS records Resend shows (SPF/DKIM; DMARC recommended). If the domain is on Vercel DNS, add them under Vercel → _Domains → example.org → DNS Records_. Wait for **Verified**.
3. _API Keys → Create_ → permission **Sending access**, restricted to that domain. Copy the key once.

## 6. Environment variables

Vercel project → _Settings → Environment Variables_, scope **Production**:

| Name                          | Value                                                                                                          |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `BETTER_AUTH_SECRET`          | 32+ random characters. Generate locally with `openssl rand -base64 32` or a password manager. Never reuse it.  |
| `BETTER_AUTH_URL`             | `https://example.org` (your real domain, https)                                                                |
| `RESEND_API_KEY`              | the key from step 5                                                                                            |
| `EMAIL_FROM`                  | `Account <no-reply@mail.example.org>` — keep the name neutral; inbox previews are visible to others            |
| `APPLICATIONS_OPEN`           | `false`                                                                                                        |
| `NEXT_PUBLIC_PRIVACY_CONTACT` | an address people can write to about their data, e.g. `privacy@your-domain` (privacy policy, terms). Required. |
| `CRON_SECRET`                 | 16+ random characters. The daily job (`vercel.json`) deletes expired data with it, so it's required.           |
| `ALERT_WEBHOOK_URL`           | optional — gets a short text POST when the server errors (e.g. an ntfy topic URL)                              |

`DATABASE_URL` / `DATABASE_URL_UNPOOLED` come from the Neon integration. The server **refuses to start** if any required value is missing or weak, and lists what's wrong in the Vercel logs.

## 7. Deploy

_Deployments → ⋯ → Redeploy_. The build log should show:

```
[vercel-build] production: applying database migrations
```

Migrations create all tables and the starter circles (once — later edits by admins are never overwritten).

## 8. Become the first admin

1. Open `https://example.org`, sign in with your email. You'll land on "Join the community" — stop there.
2. Neon console → your project → **SQL Editor**, run (with your email and a nickname):

   ```sql
   UPDATE profile
   SET role = 'admin', status = 'approved', trust_level = 3,
       handle = coalesce(handle, 'your_nickname'),
       approved_at = coalesce(approved_at, now()),
       age_confirmed_at = coalesce(age_confirmed_at, now())
   WHERE user_id = (SELECT id FROM "user" WHERE email = 'you@example.org');
   ```

3. Visit `/en/admin`. You'll be sent to set up two-factor authentication: scan the QR code, enter the code, **store the backup codes in your password manager**.

## 9. Invite testers

Home → _Invite someone_ → pick the community → _Create invite code_ (single-use, valid 7 days). Each code opens exactly one LGBTQ community, and the tester lands straight in it. Orientation communities (lesbian, gay, bi+, queer) are one per person; the trans & non-binary community can be joined in addition. Interest communities (books, sport…) need no code. Send each code privately (not in a group chat). Testers sign in with their email and paste the code.

Once a community has a few trusted members, make one of them its moderator in _Admin → Communities_ so they can review applications to it. Tell them they'll need an authenticator app (1Password, Google Authenticator, Authy…): moderators must set up two-step verification before they can see applications or reports. The same page is where members' proposals for new interest communities arrive, and where you create, rename or close interest communities.

Post a welcome note in _Admin → Announcements_: it appears at the top of every member's Home. (An announcement can also go to one community only — pick it under _Who can see it_.)

## 10. Smoke test (5 minutes)

- [ ] A tester receives the sign-in email; sender and subject look neutral.
- [ ] Without a code, onboarding says joining is invitation-only.
- [ ] Tester joins with a code and lands in that code's community; _Communities_ shows it under "My communities" and the others locked.
- [ ] Tester joins _Lounge_, comments (posting unlocks after 3 days).
- [ ] Report a comment → it appears under _Admin → Open reports_.
- [ ] Approve a test application → the applicant's bell shows a notification that opens the right page.
- [ ] Settings → Appearance → _Neutral_ → community pages show no flags or colours on that device.
- [ ] Settings → _Sign out other devices_ works; deleting a test account shows the goodbye page.
- [ ] Requesting 4+ sign-in codes within a minute gets "too many requests".

## 11. Paid Q&A with Stripe (optional — after the beta works)

Without Stripe keys the _Ask_ tab says paid questions aren't available yet; everything else works.

**Before charging real money**

- Move Vercel to **Pro** (Hobby is non-commercial only).
- Publish a privacy notice and terms that describe responders as _peers_, not therapists.
- Check Stripe's restricted-business list for your country; avoid anything that reads as fortune-telling or medical advice.
- Stripe dashboard → _Settings → Public details_: use a **neutral statement descriptor** (it shows on bank statements other people may see). Checkout and receipts already use the neutral product name "Q&A session".

**How money moves:** the asker's card is _authorised_ (not charged) at checkout. Answering captures the payment: Stripe pays the responder's Connect account and keeps the platform fee (default 20%, set in _Admin → Settings_). Unanswered after 48 h → the hold is released, nothing is charged. Admin-approved disputes refund the asker and reverse the responder's transfer.

**Setup (test mode first)**

1. Stripe → _Connect_ → get started as a **platform**, Express accounts.
2. _Settings → Payment methods_: cards (+ Apple Pay / Google Pay). Methods that can't be captured later are hidden automatically.
3. _Developers → Webhooks → Add endpoint_ `https://example.org/api/stripe/webhook` with events:
   `payment_intent.amount_capturable_updated`, `checkout.session.expired`, `charge.dispute.created`.
   Add a second endpoint (same URL) for **events on connected accounts** with `account.updated`.
   Each endpoint has its own signing secret — put both in `STRIPE_WEBHOOK_SECRET`, comma-separated.
4. Vercel env vars (Production): `STRIPE_SECRET_KEY` (`sk_test_…` first), `STRIPE_WEBHOOK_SECRET` (`whsec_platform,whsec_connect`). (`CRON_SECRET` is already set from step 6.) The server refuses to start if Stripe is half-configured.
5. Redeploy. `vercel.json` schedules `/api/cron/expire-questions` once a day (the Hobby limit); on Pro change it to hourly (`17 * * * *`). Holds are also released whenever askers or responders open their pages, and card authorisations last ~7 days, so nothing is ever captured late.
6. Members can apply from _Me → Become a responder_; review them in _Admin → Responders_ (or appoint someone directly in _Admin → Members & reports → Make responder_). The responder sets up 2FA, then _Me → Responder profile → Set up payouts_ (Stripe onboarding), fills in their profile and turns on _Accept new questions_.
7. Test with card `4242 4242 4242 4242`, any future date, any CVC: ask → answer → check the payment is captured and the transfer appears on the connected account. Then switch to live keys.

**Tune before launch:** _Admin → Settings_ holds the platform fee, answer window, price range, open questions per member and the missed-deadline thresholds (warn, then pause).

**Safety:** questions containing crisis language show crisis lines _before_ payment and are flagged for the responder. Review the keyword list (`src/lib/crisis.ts`) and every hotline number for your regions before launch.

## Operations (Neon SQL Editor)

```sql
-- Make someone a responder (they'll be asked to set up 2FA)
UPDATE profile SET role = 'responder' WHERE handle = 'their_nickname';

-- Lost authenticator + backup codes (verify the person out of band first!)
DELETE FROM mfa_session WHERE user_id = (SELECT id FROM "user" WHERE email = 'them@example.org');
DELETE FROM staff_mfa   WHERE user_id = (SELECT id FROM "user" WHERE email = 'them@example.org');

-- Open applications later: set APPLICATIONS_OPEN=true in Vercel and redeploy.
```

Developers with a local checkout can use `npm run admin:grant -- <email>` and `npm run mfa:reset -- <email>` with `DATABASE_URL` pointing at the target database.

## Privacy notes for your privacy notice

The app ships a privacy policy at `/privacy` (Chinese and English) that matches what the code does. **Before a public launch, have a lawyer review it** — sexual orientation and gender identity are sensitive data under the GDPR (Art. 9) and China's PIPL (Art. 28–29), and serving users in one country from servers in another may need extra notices. Check in particular:

- Set `NEXT_PUBLIC_PRIVACY_CONTACT` and update `privacyUpdated` in `src/config/site.ts` whenever the text changes.
- The policy says database backups expire within 30 days: check Neon's history retention for your plan and adjust one or the other.
- Keep Stripe dashboard access to as few people as possible: it shows payers' names and emails, which could link a real identity to an anonymous question.

- The app database never stores IP addresses or user agents (rate-limit keys are HMAC hashes).
- Vercel, Neon and Resend process data on your behalf (hosting logs, the database, email delivery). Vercel's platform request logs do include IP addresses — mention this, and keep log retention short.
- Account deletion is self-service and erases the user's post and comment text.
