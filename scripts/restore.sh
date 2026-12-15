#!/usr/bin/env bash
# Restore a Grupora backup.
# Usage: ./scripts/restore.sh backups/grupora-db-YYYYmmdd-HHMMSS.sql [backups/grupora-media-YYYYmmdd-HHMMSS.tar.gz]
set -euo pipefail

DB_DUMP="${1:?usage: restore.sh <db dump> [media archive]}"
MEDIA_ARCHIVE="${2:-}"
MEDIA_VOLUME="${MEDIA_VOLUME:-grupora_grupora_media}"

echo "Restoring database from $DB_DUMP …"
docker compose exec -T db psql -U grupora -d grupora < "$DB_DUMP"

if [[ -n "$MEDIA_ARCHIVE" ]]; then
  echo "Restoring media from $MEDIA_ARCHIVE …"
  docker run --rm \
    -v "$MEDIA_VOLUME":/data \
    -v "$(pwd)/$(dirname "$MEDIA_ARCHIVE")":/backup \
    alpine tar xzf "/backup/$(basename "$MEDIA_ARCHIVE")" -C /data
fi

echo "Restore completed."
