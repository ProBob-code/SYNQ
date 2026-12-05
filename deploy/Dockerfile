# SYNQ — container image (one image, two modes).
# Build from the repository root:   docker build -f deploy/Dockerfile -t synq:latest .
#
#   SYNQ_MODE=demo   fictional shared demo data; works on http://<server-ip>:8080 (fingerprint simulated)
#   SYNQ_MODE=pilot  the real system (default). Needs `npm run setup` once, and an https:// address
#                    with a host name — passkeys (fingerprint / PIN) do not work on bare IP addresses.
FROM node:24-slim

WORKDIR /app
ENV NODE_ENV=production \
    TZ=UTC \
    PORT=8080 \
    SYNQ_DATA_DIR=/data \
    SYNQ_MODE=pilot

# Dependencies first (cached between builds)
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY packages/engine/package.json packages/engine/
COPY apps/web/package.json apps/web/
COPY apps/server/package.json apps/server/
# --include=dev: the build needs Vite, and the server runs TypeScript through tsx
RUN npm ci --include=dev --no-audit --no-fund

# Source, then build the web app
COPY packages packages
COPY apps apps
# The terms, privacy policy and safety measures the app shows (single source: docs/legal/*.md)
COPY docs/legal docs/legal
RUN npm run build

# Data (SQLite file, secrets, backups, demo state) lives on a volume — back it up.
RUN mkdir -p /data && chown -R node:node /data /app
VOLUME ["/data"]
EXPOSE 8080
USER node
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["npm", "start"]
