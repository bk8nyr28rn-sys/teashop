# Self-hosting on one small server

The cheapest setup that works for members both **in mainland China and abroad**: one rented server in East Asia running everything with Docker. It costs about **$6–13 a month**. It replaces Vercel + Neon ([DEPLOY.md](DEPLOY.md)), which are hard to reach from the mainland.

What runs on the server (`docker-compose.yml`):

| Container | Job                                                                                             |
| --------- | ----------------------------------------------------------------------------------------------- |
| `db`      | Postgres 17. Not reachable from the internet, only from the other containers.                   |
| `migrate` | Applies database migrations, then exits. The app waits for it. Also runs the admin scripts.     |
| `app`     | The website (Next.js), running as a non-root user.                                              |
| `caddy`   | HTTPS: gets and renews the certificate itself, redirects http → https. **Keeps no access log.** |
| `cron`    | Calls the housekeeping job every hour: deletes expired data and releases card holds.            |

Everything here was tested end to end in Docker: build, migrations, HTTPS, the housekeeping job, the refusal on bad configuration, and an encrypted backup restored after wiping the database.

## 1. Choose where the server lives

| Option                                      | Mainland speed                   | Privacy / legal                                                                                                                    | Verdict                     |
| ------------------------------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| **Tokyo**, non-Chinese provider             | Good (≈ 50–120 ms)               | Japan has an EU adequacy decision (GDPR-friendly), and the provider isn't subject to mainland law.                                 | **Recommended**             |
| Singapore, non-Chinese provider             | OK (≈ 80–150 ms)                 | Similar to Tokyo.                                                                                                                  | Fine                        |
| Hong Kong                                   | Best (≈ 30–60 ms)                | Data falls under Hong Kong law, including the 2020 National Security Law, which gives police broad powers to demand it.            | Not for this community      |
| Any **mainland Chinese** provider, anywhere | Best (HK/mainland regions)       | The company must hand over data to mainland authorities on request, wherever the server is. Mainland regions also need ICP filing. | **No**                      |
| US / EU                                     | Poor (≈ 150–250 ms, often lossy) | Good.                                                                                                                              | Only if most members abroad |

Pick a well-known non-Chinese provider with a Tokyo region (for example Vultr, Linode/Akamai or AWS Lightsail). Size: **1 vCPU, 2 GB RAM, 25 GB+ disk, Ubuntu 24.04 LTS**. The running site uses about 150 MB of memory, but building the image needs about 2 GB: in testing, a 1 GB limit got the build killed, 2 GB finished in under a minute. With a 1 GB server, add swap (step 3).

Some providers sell "CN2 GIA" or other China-optimised routes. These usually make evenings faster for mainland members, but they cost more. Start with a normal plan and measure (step 10) before paying for one.

> **Mainland reachability can't be guaranteed.** The site isn't filed (ICP), and that's on purpose: filing means real-name registration in the mainland. Filtering can make any foreign site slow or unreachable at any time. Keep a second domain ready (step 2), and give members another way to hear from you.

## 2. Domain

- Register it with a registrar **outside mainland China** (e.g. Porkbun, Cloudflare Registrar, Namecheap) and turn on **WHOIS privacy**. Avoid `.cn` and mainland registrars: they require real-name verification.
- A **neutral name** helps: people who share devices or screens see the address bar and their browser history.
- DNS: add an `A` record (and `AAAA` if the server has IPv6) pointing to the server. If your DNS is on Cloudflare, keep the record **DNS only (grey cloud)**. Proxying would let Cloudflare read every page, and its free plan is slow from the mainland.

## 3. Prepare the server (once)

```bash
# As root on a fresh Ubuntu 24.04 server, after adding your SSH key in the provider's panel:
adduser --disabled-password --gecos "" qijian && usermod -aG sudo qijian
mkdir -p /home/qijian/.ssh && cp ~/.ssh/authorized_keys /home/qijian/.ssh/ && chown -R qijian: /home/qijian/.ssh
passwd qijian                                  # for sudo only; SSH stays key-only

# SSH: keys only, no root login (a drop-in that sorts first wins over cloud-init's)
printf 'PasswordAuthentication no\nPermitRootLogin no\n' > /etc/ssh/sshd_config.d/00-hardening.conf
sshd -t && systemctl restart ssh               # test logging in as qijian in a second window before closing this one

# Firewall: SSH and web only
ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw allow 443/udp && ufw --force enable

# Security updates install themselves
apt-get update && apt-get install -y unattended-upgrades git && dpkg-reconfigure -f noninteractive unattended-upgrades

# Docker (official repository)
curl -fsSL https://get.docker.com | sh && usermod -aG docker qijian

# Only with 1 GB RAM: 2 GB swap so the build doesn't run out of memory
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile && echo '/swapfile none swap sw 0 0' >> /etc/fstab
```

Docker publishes only Caddy's ports 80 and 443. The database has no published port, so the firewall rule order doesn't matter for it.

## 4. Email (Resend)

Sign-in codes go out by email, so delivery matters most.

1. On [resend.com](https://resend.com), add a sending subdomain such as `mail.your-domain`. If it offers a region choice, pick **Tokyo**.
2. Add the SPF/DKIM records it shows, plus a DMARC record (`_dmarc.mail` TXT `v=DMARC1; p=none`). Wait for **Verified**.
3. Create an API key with **sending access** for that domain only.
4. Test delivery to **QQ Mail, 163, Outlook and Gmail** before inviting anyone. Mainland mailboxes sometimes delay or junk foreign mail, so ask the first members to check their spam folder and mark the code as "not spam".

The free plan (3,000 emails a month, 100 a day) covers a closed beta.

## 5. Configure

```bash
# As qijian:
sudo mkdir -p /opt/qijian && sudo chown qijian: /opt/qijian
git clone https://github.com/<you>/<repo>.git /opt/qijian && cd /opt/qijian
cp deploy/env.example .env && chmod 600 .env
nano .env        # fill in every empty value; generate each secret with: openssl rand -hex 32
```

Use `openssl rand -hex 32` (letters and digits only) for `POSTGRES_PASSWORD`, because it goes inside a database URL. Store `BACKUP_PASSPHRASE` in your password manager too: without it, the backups can't be opened.

If the repository is private, clone with a GitHub deploy key or a fine-grained token that can only read this repository.

## 6. Start

```bash
docker compose up -d --build     # first build takes a few minutes
docker compose ps                # app should be "healthy", migrate "Exited (0)"
curl https://your-domain/api/health    # {"ok":true}
```

If the configuration is missing or weak, the app doesn't serve anything. Every page answers 500, the container shows "unhealthy", and the log lists exactly what's wrong:

```bash
docker compose logs app --tail 30
```

Fix `.env`, then run `docker compose up -d`. `NEXT_PUBLIC_PRIVACY_CONTACT` is built into the pages, so after changing it use `--build`.

## 7. First admin

1. Open the site and sign in with your email once. You'll land on the join page; that's fine.
2. Then make yourself admin:

```bash
docker compose run --rm migrate npm run admin:grant -- you@your-domain
```

3. Sign in again, set up two-step verification when asked, and create invite codes in **Admin**.

Locked out of two-step verification: `docker compose run --rm migrate npm run mfa:reset -- you@your-domain`.

Make a **second admin** soon, so one lost phone can't lock everyone out.

## 8. Monitoring (free)

- **Uptime:** any uptime checker, e.g. [UptimeRobot](https://uptimerobot.com) (check its plan terms if you charge money) → HTTP(s) monitor on `https://your-domain/api/health` every 5 minutes, alerting your email. It answers 200 only when the app and the database both work.
- **Errors:** set `ALERT_WEBHOOK_URL` in `.env` to an [ntfy](https://ntfy.sh) topic with a long random name, e.g. `https://ntfy.sh/qj-<openssl rand -hex 12>`, and subscribe to it in the ntfy app. The server sends at most one short message every 10 minutes ("Server error on /[locale]/… — details are in the server log"). It never includes personal data. Check that the app delivers to your phone where you live, and then run `docker compose up -d`.

## 9. Backups

```bash
./deploy/backup.sh               # writes backups/qijian-<time>.sql.gz.enc (encrypted)
crontab -e                       # add the nightly run:
17 3 * * * cd /opt/qijian && ./deploy/backup.sh >> backups/backup.log 2>&1
```

Backups older than 30 days are deleted, as the privacy policy promises. A backup on the same server doesn't survive losing the server, so also copy them off-site. They're encrypted, so the storage provider can't read them:

1. Install [rclone](https://rclone.org) and run `rclone config` for cheap object storage (e.g. Backblaze B2 or Cloudflare R2; a beta fits in their free tiers).
2. Set `BACKUP_REMOTE=yourremote:qijian-backups` in `.env`. The script uploads each backup and deletes remote copies older than 30 days.

**Restore** (practise once before launch, and after big changes):

```bash
docker compose stop app cron
export BACKUP_PASSPHRASE='…'     # from your password manager
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_PASSPHRASE -in backups/qijian-XXXX.sql.gz.enc \
  | gunzip | docker compose exec -T db psql -q -v ON_ERROR_STOP=1 -U qijian -d qijian
docker compose up -d
```

On a brand-new server, do steps 3 and 5. Then run `docker compose up -d db`, restore as above, and run `docker compose up -d --build`.

## 10. Check it from the mainland

- Test with [ITDOG](https://www.itdog.cn/http/) or [17CE](https://www.17ce.com) (HTTP test from many mainland cities and carriers): look for HTTP 200 and the total time. Run it in the evening (Beijing time) too, when international links are busiest.
- Ask two or three members in different provinces and on different carriers (Telecom, Unicom, Mobile) to sign in on their phones.
- Slow at night? Try a China-optimised route from your provider before changing anything else. A CDN is a last resort: most CDNs that are fast in the mainland need ICP filing, and any CDN can read the pages.

## 11. Updating

```bash
cd /opt/qijian && ./deploy/backup.sh && git pull && docker compose up -d --build && docker image prune -f
```

Migrations run automatically before the new version starts.

## Privacy notes

- **Logs:** Caddy keeps no access log. The app logs only redacted error lines (route pattern, never the URL, IP, email or content). Docker keeps at most 30 MB of logs per container and rotates them.
- **No third parties in the page:** no CDN, analytics, fonts or trackers. The Content-Security-Policy blocks them even if someone adds one by mistake.
- **The provider can read the disk.** That's true of any rented server, so choose a reputable provider outside mainland China, and never mention member data in support tickets.
- **Secrets** live only in `.env` (mode 600) on the server and in your password manager. They're never in git, and the Docker image is built without them (`.dockerignore`).

## Monthly cost

| Item                                 | Cost                           |
| ------------------------------------ | ------------------------------ |
| Server, Tokyo, 2 GB                  | ≈ $10–12 (1 GB + swap: ≈ $5–6) |
| Domain                               | ≈ $1 ($10–15 a year)           |
| Resend (≤ 3,000 emails/month)        | $0                             |
| Off-site backups (B2 / R2 free tier) | $0                             |
| Monitoring (UptimeRobot, ntfy)       | $0                             |
| **Total**                            | **≈ $6–13**                    |

Prices change; check them when you sign up. For comparison: Vercel's free plan is for non-commercial use only, so paid Q&A would need Vercel Pro (from $20/month) plus a database, and it's still hard to reach from the mainland.
