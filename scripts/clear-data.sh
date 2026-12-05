#!/bin/sh
# Empties documents, uploads and the queue for local testing. Schema and
# migrations stay. Works with `pnpm dev` (local .uploads) and with the full
# `docker compose up` stack (uploads volume inside the api container).
set -e

running() {
  docker compose ps --status running --services 2>/dev/null | grep -qx "$1"
}

if ! running postgres || ! running redis; then
  echo "Postgres and Redis must be running (pnpm infra, or docker compose up)." >&2
  exit 1
fi

restart_worker=false
if running worker; then
  docker compose stop worker
  restart_worker=true
fi

docker compose exec -T postgres psql -U postgres -d lomi -q -c 'TRUNCATE "Document" CASCADE;'

if running api; then
  docker compose exec -T api sh -c 'rm -rf /data/uploads/*'
fi
rm -rf .uploads/*

docker compose exec -T redis redis-cli FLUSHALL > /dev/null

if [ "$restart_worker" = true ]; then
  docker compose start worker
fi

echo "Cleared documents, uploads and queue."
echo "Note: \`docker compose up\` re-runs the seed; use \`docker compose restart\` to keep it empty."
