You are the one independent security review of track TS6B, before its merge (docs/REQUIREMENTS.md section 12: a change to tenant isolation, sign-in or permissions ships only after an independent review that did not see the work). Nobody is watching and nobody can answer a question. The repository root is /home/user/System_infra; paths below are relative to it. You built nothing of this and have no earlier findings to agree with.

You only read. Change no file but your report, `autobuild/reports/TS6B-security-review.md`; commit nothing, run no `autobuild/ab.mjs` command, start nothing that writes to a hosted service, and unset `NEON_API_KEY` in every command. You may run a single test file, or a statement on a scratch database or scratch role of your own on the local PostgreSQL 16 (`pg_ctlcluster 16 main start`; `ERP_SLOW_TESTS=1 pnpm test <file>` for a `*.slow.test.ts` file), and you drop what you made. Never alter an `erp_*` role. Another step repairs what you find: do not repair it yourself. Do not run `pnpm verify`.

What the track adds: a command that creates a tenant database at a host (a local server, Neon, or a database an operator made), makes its login roles by SQL, stores each role's connection URL sealed in the platform database, migrates it and opens it; migrations on every registered database; two staff procedures that read and change the registry; the staff's fleet rules reading only databases in use.

This branch also holds tracks TS6A (the registry, the sealing, the hosting check) and T11F (exports, deletions and archive runs), which had their own reviews. Their code counts here where this track's path runs through it. `git log --first-parent --no-merges --format='%h %s' | grep ' TS6BS'` lists this track's own commits.

Read the code itself, not the reports about it, as one path from the operator's command to a tenant's first row and to the day the database is dropped:

- packages/db/src/hosts/roles.ts, index.ts, local.ts, postgres.ts, neon.ts, neon-api.ts, regions.ts
- packages/db/src/create.ts, registry-write.ts, migrate-targets.ts, versions.ts, role-safety.ts; packages/db/src/migrate.ts from `migrate` to the end; packages/db/src/logs-switch.ts and records-split.ts where they choose their databases
- tools/db/create.mjs, versions.mjs, databases.mjs; tools/neon-mock/server.mjs (only that it can never be mistaken for, or reach, a hosted server); .github/workflows/ci.yml, job `migrate`, and tools/standby/migrate.mjs, if it exists, where it handles `--all`
- packages/server-admin/src/procedures/databases.ts, packages/server-admin/src/audit.ts, packages/server-admin/src/fleet/databases.ts, packages/server-admin/src/fleet/alert-rules.ts, packages/server-admin/src/fleet/isolation.ts, packages/server-admin/src/lifecycle/alert-rules.ts; packages/db/src/archive-drop.ts where it chooses its databases; packages/server-admin/src/lifecycle/branch.ts (which Neon project an export asks) and packages/db/src/snapshot.ts; packages/api-contract-admin/src/roles.ts and the `databases` part of its contract.ts; packages/db/migrations/platform/3010_database_versions.sql and any 3011 to 3019
- the tests packages/db/test/hosts/*.ts, packages/db/test/registry/no-leak-commands.slow.test.ts, packages/db/test/migrate/owner-lists.slow.test.ts, packages/server-admin/test/fleet/registry-rows.slow.test.ts, packages/server-admin/test/lifecycle/branch.test.ts, packages/server-admin/test/databases.test.ts: whether they prove what they say
- for what is relied on: packages/db/src/seal.ts, registry.ts, url-scrub.ts, tenant-db.ts (`inTenantTransaction`); packages/db/migrations/platform/3000_database_registry.sql, 3002_database_placement.sql; packages/db/migrations/tenant/3001_hosting.sql
- docs/contracts/tenancy.md sections 1.1 to 1.8; docs/design/part-30.md sections 2.2, 2.6, 2.9, 2.10, 5.2; the lines of docs/DECISIONS.md that start `- TS6BS`

Try to break it. Answer each question with the lines that show the answer:

1. Role SQL. Can a role end with more than its line in `DATABASE_ROLES` says, through an existing role, an inherited membership, a default privilege, the temporary `grant … with set true`, a failure between two statements, or a name or password that breaks out of its quotes? Is every way out of the transaction safe?
2. `DATABASE_ROLES`. Is it complete and right against tenancy 1.1 and 1.8 and tools/db/lib.mjs? Is `erp_backup`, which bypasses row-level security, kept away from every app path, and is its credential unreadable to the app roles and to `erp_admin`?
3. Credentials. From the owner URL on standard input to the sealed row: where can a URL, password or key reach a log, an error, a stack, an error's property or cause, a process list, `provider_ref`, an audit row or an answer? Can one be stored for the wrong id or role, sealed under a key that is not the first, or sent to a server whose certificate was not verified? Two known limits (autobuild/reports/TS6BS06.review.md): the gate does not compare the database the `client` and `admin` URLs reach with the migrator's, and `set-credential` on an open database stores without a login. Is what stands behind them (`hosting.enter`) enough?
4. Wrong database. Can a stopped, resumed or concurrent creation, an adopted Neon project, or two ids on one database serve a tenant from a database that is not its own? Is `active`, or `accepts_new`, reachable without the migrations, the database's own id and the role check of `client` and `admin`, through `pnpm db:create`, `pnpm db:databases set` or the staff procedure (finding TS6A-F1)?
5. One server, two databases. Roles belong to the server. Is there any way (a database on the server of the environment's URLs, another name or port for one server, a row whose credential does not open, a stopped run, two runs at once) in which creating one database changes a password or right that another database is being served with?
6. Local rule. Can the loopback rule be taken for a hosted database, or a hosted path set a password on a local server?
7. Opened too soon. Can a tenant be placed on, or moved to, a created database before an operator opens it by hand? What reaches a tenant who is placed on a database only the registry knows (jobs, the feed's expiry, the nightly copy), and do the command and docs/DECISIONS.md say so? Can an export of such a tenant read, or branch, a Neon project that is not its database's?
8. Removal. Is the database that was checked the one that is dropped? Can data a tenant owns be dropped: are the extra cases (an `active` hosting row of a deleted tenant without rows, a `restored` row in a database of kind `restore`, a creation that broke off without a credential or without the schemas `tenant` and `hosting`) exactly as narrow as that? Can the mark `removing` in `provider_ref` be reached or set without the looks having passed? Does the rolled-back `no force row level security` read see every row, and is the table forced again after every way out?
9. Lists of `platform.databases`. For every place that walks the registry (find them all: `git grep -n "platform.databases" -- packages tools`): can one row (`preparing`, `disabled`, `retired`, without a credential or a URL) silence an alert, stop a check or a release for the other databases, or be skipped without anyone knowing while it serves tenants?
10. The comparison. Does the test that a created database is like `main` compare every kind of privilege, for each role, in both directions?
11. Staff. Do `databases.read` and `databases.manage` reach only `owner`? Can an answer or an audit row carry a credential or `provider_ref`? Is every change of state or of `acceptsNew` that could route a tenant wrongly refused?

Report format, `autobuild/reports/TS6B-security-review.md`, exactly these parts:

# Security review of track TS6B

Model: <the model and effort you run on>. Head reviewed: <git rev-parse HEAD>.

Read: a list with one line per file you read, by its path.

Findings: one line each, in this form, or the single line `none`:
F1 | critical, high, medium or low | <file>:<lines> | <how it is reached and what it gives an attacker or breaks> | <the repair you propose> | <the test that would fail today>

Critical: a tenant's data can reach another tenant, or a credential can leave. High: that needs one more mistake or an unusual state, or a served tenant's data or service can be lost. Medium: a guard is weaker than it says. Low: the rest worth repairing. Report what you can show in the code or by a run; say when something is only suspected, and give it as `medium` or lower.

Answers: the numbers 1 to 11, each with its lines.

Not checked: what you could not check (real Neon and RDS behaviour, for example).

Your final message is at most three lines: the number of findings by severity, and the path of the report.
