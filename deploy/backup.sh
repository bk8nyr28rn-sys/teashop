#!/usr/bin/env bash
# Encrypted database backup, kept for 30 days (the privacy policy promises that
# copies of deleted data leave the backups within 30 days).
#
#   ./deploy/backup.sh              run by hand, or nightly from cron (docs/SELF-HOST.md)
#
# Restore (stop the app first; see docs/SELF-HOST.md, "Restore"):
#   openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_PASSPHRASE -in FILE \
#     | gunzip | docker compose exec -T db psql -U qijian -d qijian
set -euo pipefail
cd "$(dirname "$0")/.."

setting() { grep -E "^$1=" .env | tail -1 | cut -d= -f2- || true; }

BACKUP_PASSPHRASE="$(setting BACKUP_PASSPHRASE)"
if [ -z "$BACKUP_PASSPHRASE" ]; then
  echo "Set BACKUP_PASSPHRASE in .env first." >&2
  exit 1
fi
export BACKUP_PASSPHRASE

umask 077
mkdir -p backups
out="backups/qijian-$(date -u +%Y%m%d-%H%M%S).sql.gz.enc"
docker compose exec -T db pg_dump -U qijian -d qijian --no-owner --clean --if-exists \
  | gzip \
  | openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass env:BACKUP_PASSPHRASE -out "$out.part"
mv "$out.part" "$out"

# Older than 30 days: delete, here and (if configured) off-site.
find backups -name 'qijian-*.sql.gz.enc' -mtime +30 -delete
remote="$(setting BACKUP_REMOTE)"
if [ -n "$remote" ]; then
  rclone copy "$out" "$remote"
  rclone delete --min-age 30d "$remote"
fi

echo "backup ok: $out ($(du -h "$out" | cut -f1))"
