#!/bin/sh
# ─────────────────────────────────────────────────────────────────────
# docker-entrypoint.sh — Backend container entrypoint
#
# Runs Prisma migrations (if DATABASE_URL is set) then starts the app
# in the appropriate mode based on APP_ROLE and NODE_ENV.
# ─────────────────────────────────────────────────────────────────────
set -e

echo "▶ Starting PR Reviewer backend [role=${APP_ROLE:-api}, env=${NODE_ENV:-development}]"

# ── Run database migrations ───────────────────────────────────────────
# Only the API role runs migrations to avoid race conditions when both
# api and worker start simultaneously.
if [ "${APP_ROLE:-api}" = "api" ] && [ -n "$DATABASE_URL" ]; then
  echo "▶ Running Prisma migrations…"
  npx prisma migrate deploy
  echo "✓ Migrations complete"
fi

# ── Ensure ESM marker for generated Prisma client ─────────────────────
# prisma generate overwrites generated/prisma/ and removes our package.json
# marker. Re-create it so tsc outputs ESM for the generated client.
if [ -d "generated/prisma" ]; then
  echo '{"type":"module"}' > generated/prisma/package.json
fi

# ── Start the application ─────────────────────────────────────────────
if [ "$NODE_ENV" = "production" ]; then
  echo "▶ Starting production server…"
  exec node dist/main.js
else
  echo "▶ Starting development server with hot reload…"
  exec npx nest start --watch
fi
