# syntax=docker/dockerfile:1

# ---------- base ----------
# Node 22 (Next.js 16 requires >= 20.9). openssl is needed by the Prisma
# schema engine (migrations); libc6-compat helps native modules on musl.
FROM node:22-alpine AS base
RUN apk add --no-cache openssl libc6-compat
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# ---------- deps ----------
# Full install (incl. devDependencies + Prisma CLI) used for build & migrations.
FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

# ---------- builder ----------
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Generate Prisma Client (query compiler + pg adapter; no Rust query engine).
RUN npx prisma generate
# A syntactically valid DATABASE_URL is required at build time because the
# Prisma client is instantiated at import. It is never connected to during the
# build (routes are dynamic), so this placeholder is safe.
ENV DATABASE_URL="postgresql://build:build@localhost:5432/build?schema=public"
RUN npm run build

# ---------- migrator ----------
# Minimal image that only applies migrations (prisma migrate deploy). Reads
# DATABASE_URL from the environment via prisma7.config.ts.
FROM base AS migrator
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY prisma ./prisma
COPY prisma7.config.ts package.json ./
CMD ["npx", "prisma", "migrate", "deploy"]

# ---------- runner ----------
# Lean runtime from the Next.js standalone output.
FROM base AS runner
ENV NODE_ENV=production
RUN addgroup -g 1001 -S nodejs && adduser -S nextjs -u 1001

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs
EXPOSE 3000
ENV PORT=3000 HOSTNAME=0.0.0.0
CMD ["node", "server.js"]
