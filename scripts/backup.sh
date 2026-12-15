#!/usr/bin/env bash
# Back up the Grupora database and media volume.
# Usage: ./scripts/backup.sh [backup-dir]
set -euo pipefail

BACKUP_DIR="${1:-backups}"
STAMP="$(date +%Y%m%d-%H%M%S)"
MEDIA_VOLUME="${MEDIA_VOLUME:-grupora_grupora_media}"

mkdir -p "$BACKUP_DIR"

docker compose exec -T db pg_dump -U grupora -d grupora \
  > "$BACKUP_DIR/grupora-db-$STAMP.sql"

docker run --rm \
  -v "$MEDIA_VOLUME":/data:ro \
  -v "$(pwd)/$BACKUP_DIR":/backup \
  alpine tar czf "/backup/grupora-media-$STAMP.tar.gz" -C /data .

echo "Backup written to $BACKUP_DIR (db: grupora-db-$STAMP.sql, media: grupora-media-$STAMP.tar.gz)"
