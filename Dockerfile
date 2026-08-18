# ─────────────────────────────────────────────────────────────────────
# AI Pull Request Reviewer — Backend (NestJS API + Worker)
# ─────────────────────────────────────────────────────────────────────
# Single image for both the API and Worker roles.
# The role is selected at runtime via APP_ROLE env var:
#   APP_ROLE=api    → HTTP server + queue producer
#   APP_ROLE=worker → BullMQ worker processor (no HTTP)
# ─────────────────────────────────────────────────────────────────────

# ── Stage 1: Dependencies ─────────────────────────────────────────────
FROM node:22-slim AS deps
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci

# ── Stage 2: Development ──────────────────────────────────────────────
FROM node:22-slim AS development
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Generate Prisma client at build time so the image has the typed client.
RUN npx prisma generate

# Prisma 7 generates ESM code (import.meta.url). Mark the directory as ESM
# so tsc (with module=nodenext) outputs ESM for these files, matching the
# generated source format.
RUN echo '{"type":"module"}' > generated/prisma/package.json

EXPOSE 3000

# Use the entrypoint script which runs migrations then starts the app.
CMD ["./docker-entrypoint.sh"]

# ── Stage 3: Build ────────────────────────────────────────────────────
FROM node:22-slim AS build
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

RUN npx prisma generate
RUN echo '{"type":"module"}' > generated/prisma/package.json
RUN npm run build

# ── Stage 4: Production deps ──────────────────────────────────────────
FROM node:22-slim AS prod-deps
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev

# ── Stage 5: Production ───────────────────────────────────────────────
FROM node:22-slim AS production
WORKDIR /app

ENV NODE_ENV=production

COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/generated ./generated
COPY --from=build /app/prisma ./prisma
COPY package.json ./

EXPOSE 3000

CMD ["./docker-entrypoint.sh"]
