# The nightly copy job (SPEC Q1.10, docs/design/part-01.md section 2.9): Node 22, the PostgreSQL 16
# client tools (pg_dump and pg_restore of the server's major version) and this repository.
# Described here; nothing in the build builds or runs it. tools/backup/aws/backup.yml runs it every
# night with the default command and once a month with `pnpm backup:verify`.
#
# Build from a fresh clone, at the repository root:
#   docker build -f tools/backup/Dockerfile -t erp-backup .
FROM node:22-bookworm-slim

# PostgreSQL 16 client tools from the PostgreSQL project's apt repository (Debian's own is 15).
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl gnupg \
  && install -d /usr/share/postgresql-common/pgdg \
  && curl -fsSL -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc \
    https://www.postgresql.org/media/keys/ACCC4CF8.asc \
  && echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main" \
    > /etc/apt/sources.list.d/pgdg.list \
  && apt-get update \
  && apt-get install -y --no-install-recommends postgresql-client-16 \
  && apt-get purge -y curl gnupg \
  && apt-get autoremove -y \
  && rm -rf /var/lib/apt/lists/* \
  && pg_dump --version | grep -q ' 16\.'

# pnpm in the version of the packageManager field of package.json.
RUN corepack enable

WORKDIR /app
COPY . .
RUN rm -rf node_modules && pnpm install --frozen-lockfile

# The job only reads /app; the dump is written under the temporary folder before it is uploaded.
USER node
CMD ["pnpm", "backup:run"]
