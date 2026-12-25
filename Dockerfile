FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-fund --no-audit
COPY tsconfig.json next.config.mjs ./
COPY src ./src
RUN npm run build
RUN npm prune --omit=dev --ignore-scripts --no-fund --no-audit

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOUSEMAINTENANCE_DEMO=0 HOUSEMAINTENANCE_PROFILE=hosted
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY package.json next.config.mjs ./
COPY src/server/intelligence-pdf-worker.mjs src/server/workspace-backup.mjs src/server/workspace-database.mjs ./src/server/
COPY scripts/workspace-db.mjs ./scripts/
COPY deploy/preflight.mjs deploy/config.mjs ./deploy/
RUN mkdir -p .data .next/cache && chown node:node .data .next/cache
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=6s --start-period=25s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/ready',{signal:AbortSignal.timeout(4500)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "--import", "./deploy/preflight.mjs", "node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0", "--port", "3000"]
