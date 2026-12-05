#!/bin/sh
# Empties documents, uploads and the queue for local testing. Schema and
# migrations stay. Works with `pnpm dev` (local .uploads) and with the full
# `docker compose up` stack (uploads volume inside the api container).
# The worker is left running on purpose: `docker compose start worker` would
# also start its `migrate` dependency, which re-seeds the fixtures. An
# extraction in flight is harmless, since its final conditional update finds
# no row and writes nothing.
set -e

running() {
  docker compose ps --status running --services 2>/dev/null | grep -qx "$1"
}

if ! running postgres || ! running redis; then
  echo "Postgres and Redis must be running (pnpm infra, or docker compose up)." >&2
  exit 1
fi

docker compose exec -T postgres psql -U postgres -d lomi -q -c 'TRUNCATE "Document" CASCADE;'

if running api; then
  docker compose exec -T api sh -c 'rm -rf /data/uploads/*'
fi
rm -rf .uploads/*

docker compose exec -T redis redis-cli FLUSHALL > /dev/null

echo "Cleared documents, uploads and queue."
echo "Note: \`docker compose up\` re-runs the seed; to restart without seeding, name the services: \`docker compose restart api worker web\`."
