# remove-me: a single self-contained Node server (Next.js standalone output).
# Build:  docker compose build        Run:  docker compose up
#
# Not built on the development machine (no Docker there); CI builds it and
# checks that /healthz answers 200 (writable /data, SQLite, registry).

FROM node:24-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Leaves a complete server in .next/standalone (code, registry, browser assets).
RUN npm run build

FROM node:24-slim AS run
# Inside the container the server must listen on every interface; the compose
# file publishes the port on the host's 127.0.0.1 only. Docker sets HOSTNAME
# to the container ID unless it is given here.
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000 \
    REMOVE_ME_DATA_DIR=/data
WORKDIR /app
# The data directory belongs to the unprivileged user the server runs as.
RUN mkdir /data && chown node:node /data
COPY --from=build --chown=node:node /app/.next/standalone ./
USER node
VOLUME /data
EXPOSE 3000
CMD ["node", "server.js"]
