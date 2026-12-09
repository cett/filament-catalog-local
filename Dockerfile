# Container image of Filament Catalog: the same standalone output the Windows package runs (next.config.ts: output "standalone"),
# on Debian (glibc), because the prebuilt native binary of better-sqlite3 for glibc is the one shipped in the package.
#
#   docker build -t filament-catalog .
#   docker run -d -p 127.0.0.1:3210:3000 -v filament-data:/data filament-catalog
#
# The app has no sign-in: publish the port on the loopback address only, or behind something that authenticates. More in
# docs/en/3-operations.md ("Running in Docker").

# ---- build: dependencies and the production build ------------------------------------------------------------------------
FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# The manifests first: the dependency layer is rebuilt only when they change.
# --ignore-scripts: no C++ toolchain in this image; better-sqlite3 ships its prebuilt binary in the package (docs/en/4-development.md).
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

# DATABASE_URL and UPLOAD_DIR are not set here on purpose: the build must not see (or create) a database.
COPY . .
RUN npm run build

# ---- runtime: the standalone output only ---------------------------------------------------------------------------------
FROM node:22-bookworm-slim AS runtime
WORKDIR /app

# HOSTNAME=0.0.0.0: listen on every interface of the container (the host decides what is published, see the compose example).
# DATABASE_URL and UPLOAD_DIR point into /data, the one volume. FILAMENT_CATALOG_ALLOW_QUIT is NOT set: POST /api/quit stays off.
ENV NODE_ENV=production \
    HOSTNAME=0.0.0.0 \
    PORT=3000 \
    NEXT_TELEMETRY_DISABLED=1 \
    DATABASE_URL=file:/data/filament-catalog.db \
    UPLOAD_DIR=/data/uploads

# The standalone server, the static files it does not serve itself into place, and the migrations: the app reads ./drizzle
# relative to the working directory (src/db/client.ts). There is no public/ folder in the repository, so there is no COPY for it.
# The symlinks of the standalone output are relative (../../node_modules/...), so COPY keeps them working. Both stages use /app:
# the output records the folder it was built in (outputFileTracingRoot), and in the image that is /app, not a developer's path.
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/drizzle ./drizzle

# /data belongs to the unprivileged user: a named volume starts with this ownership. A bind-mounted host folder keeps ITS
# owner and must be writable for uid 1000 (docs/en/3-operations.md).
RUN chown node:node /app \
    && mkdir -p /data/uploads \
    && chown -R node:node /data

USER node
VOLUME /data
EXPOSE 3000

# No curl in the image: Node asks the health route itself. 200 is healthy; anything else (503: the database cannot be opened) is not.
HEALTHCHECK --interval=10s --timeout=5s --start-period=20s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health',{signal:AbortSignal.timeout(4000)}).then(r=>process.exit(r.status===200?0:1),()=>process.exit(1))"]

CMD ["node", "server.js"]
