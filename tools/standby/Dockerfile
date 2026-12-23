# The standby watcher (docs/design/part-31.md 2.6): Node 22 and this repository, running
# `pnpm standby:watch` next to the standby. Described here; nothing in the build builds or runs it.
# Where it runs is the owner's choice (design section 8): a small always-on container in the
# standby's region, with the STANDBY_* variables (STANDBY_URLS, STANDBY_REPLICATOR_URLS,
# STANDBY_SOURCE_URLS, STANDBY_HEARTBEAT_URL, STANDBY_LAG_LIMIT_SECONDS) and the migrator's
# database variables of the primaries. To watch the databases of the registry as well, its command is
# `pnpm standby:watch --registry` (or `--region <serving region>`) and it also needs
# DATABASE_SECRET_KEYS, which opens their sealed URLs. It needs no PostgreSQL client tools: every statement goes
# through the Node driver.
#
# Build from a fresh clone, at the repository root:
#   docker build -f tools/standby/Dockerfile -t erp-standby-watch .
# tools/standby/Dockerfile.dockerignore keeps settings files out of the image; every secret comes from
# the environment of the running container.
FROM node:22-bookworm-slim

# pnpm in the version of the packageManager field of package.json.
RUN corepack enable

WORKDIR /app
COPY . .
RUN rm -rf node_modules && pnpm install --frozen-lockfile

# The watcher only reads /app; it stops cleanly on SIGTERM.
USER node
CMD ["pnpm", "standby:watch"]
