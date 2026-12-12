# syntax=docker/dockerfile:1

# ---- 1. Build: install all deps and compile TypeScript ----------------------
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
# Cache npm's download folder between builds.
RUN --mount=type=cache,target=/root/.npm npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# ---- 2. Production dependencies only (no TypeScript, Jest, ...) -------------
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev

# ---- 3. Runtime: small image, non-root user ---------------------------------
FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
# The upload folder must belong to the non-root user. A named volume mounted
# here copies this ownership on first use.
RUN mkdir -p /app/uploads && chown node:node /app/uploads
USER node
EXPOSE 4000
# /health is liveness only (process is up); orchestrators use /ready for traffic.
HEALTHCHECK --interval=15s --timeout=3s --start-period=30s --retries=3 \
  CMD wget -qO- http://localhost:4000/health || exit 1
# Run node directly (not via npm) so SIGTERM reaches the app and the
# graceful shutdown in server.ts runs.
CMD ["node", "dist/server.js"]
