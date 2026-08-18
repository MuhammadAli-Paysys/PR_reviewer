# ─────────────────────────────────────────────────────────────────────
# AI Pull Request Reviewer — Frontend (Vite + React)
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

EXPOSE 5173

CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]

# ── Stage 3: Build ────────────────────────────────────────────────────
FROM node:22-slim AS build
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

RUN npm run build

# ── Stage 4: Production (nginx static serve) ──────────────────────────
FROM nginx:alpine-slim AS production

COPY --from=build /app/dist /usr/share/nginx/html

# nginx config that proxies /reviews to the API container.
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
