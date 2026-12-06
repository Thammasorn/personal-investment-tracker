#!/bin/sh
# docker/backup.sh — runs in postgres:17 (service "backup").
#   once  → one backup now, then exit (docker compose … run --rm backup once)
#   (none)→ loop: a backup at start when today's is missing, then every day at BACKUP_AT (TZ from the env file)
# Output in /backups (= ${DATA_DIR}/backups): db-YYYYMMDD.dump (pg_dump -Fc) + uploads-YYYYMMDD.tgz; files older
# than BACKUP_KEEP_DAYS days are deleted. Written as .tmp then renamed, so a half-written file never looks complete.
# Restore: pg_restore --clean --no-owner -d "$DATABASE_URL" db-YYYYMMDD.dump
set -eu
: "${DATABASE_URL:?DATABASE_URL required}"
BACKUP_DIR="${BACKUP_DIR:-/backups}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
AT="${BACKUP_AT:-03:00}"
# Dumps contain financial data and password hashes: owner-only files.
umask 077

run_backup() {
  stamp=$(date +%Y%m%d)
  pg_dump -Fc --no-owner "$DATABASE_URL" -f "$BACKUP_DIR/db-$stamp.dump.tmp"
  mv "$BACKUP_DIR/db-$stamp.dump.tmp" "$BACKUP_DIR/db-$stamp.dump"
  if [ -d /data/uploads ]; then
    tar czf "$BACKUP_DIR/uploads-$stamp.tgz.tmp" -C /data uploads
    mv "$BACKUP_DIR/uploads-$stamp.tgz.tmp" "$BACKUP_DIR/uploads-$stamp.tgz"
  fi
  find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'db-*.dump' -o -name 'uploads-*.tgz' \) -mtime +"$((KEEP_DAYS - 1))" -delete
  find "$BACKUP_DIR" -maxdepth 1 -type f -name '*.tmp' -mmin +60 -delete
  size=$(wc -c < "$BACKUP_DIR/db-$stamp.dump" | tr -d ' ')
  echo "$(date -Iseconds) backup ok: db-$stamp.dump ($size bytes)"
}

if [ "${1:-loop}" = "once" ]; then
  run_backup
  exit 0
fi

[ -f "$BACKUP_DIR/db-$(date +%Y%m%d).dump" ] || run_backup || echo "$(date -Iseconds) initial backup failed; will retry at $AT"
while true; do
  now=$(date +%s)
  next=$(date -d "today $AT" +%s)
  [ "$next" -gt "$now" ] || next=$(date -d "tomorrow $AT" +%s)
  sleep $((next - now))
  run_backup || echo "$(date -Iseconds) backup failed; will retry tomorrow at $AT"
done
