# Self-hosted image (docs/SELF-HOST.md). Vercel ignores this file.
#   docker compose build   — builds both targets below
#   target "tools": migrations and admin scripts (npm run db:migrate / admin:grant / mfa:reset)
#   target "app":   the website, a trimmed Node server running as a non-root user

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM deps AS tools
ENV NEXT_TELEMETRY_DISABLED=1
COPY . .
CMD ["npx", "drizzle-kit", "migrate"]

FROM deps AS build
# Shown on the privacy policy and terms; Next.js writes it into the pages at build time.
ARG NEXT_PUBLIC_PRIVACY_CONTACT
ENV NEXT_PUBLIC_PRIVACY_CONTACT=$NEXT_PUBLIC_PRIVACY_CONTACT \
    NEXT_OUTPUT=standalone \
    NEXT_TELEMETRY_DISABLED=1
COPY . .
# git doesn't keep empty folders; the app stage copies public/ either way.
RUN mkdir -p public && npm run build

FROM node:22-alpine AS app
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "server.js"]
