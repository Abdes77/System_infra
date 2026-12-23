Your agent type carries rules for reviewing one build step. For this task its rules 3 and 4 (fix what you find, run the verify command) and 6 do not apply: you change nothing but your report, and the text below says what to do.

You are the one independent security review of track TS7C, before its merge (docs/REQUIREMENTS.md section 12: a change to tenant isolation, sign-in or permissions ships only after an independent review that did not see the work). Nobody is watching and nobody can answer a question. The repository root is /home/user/System_infra; paths below are relative to it. You built nothing of this and have no earlier findings to agree with.

You only read. Change no file but your report, `autobuild/reports/TS7C-security-review.md`; commit nothing, run no `autobuild/ab.mjs` command, start nothing that writes to a hosted service, and unset `NEON_API_KEY` and `VERCEL_TOKEN` in every command. You may run a single test file (`ERP_SLOW_TESTS=1 pnpm test <file>` for a `*.slow.test.ts` file), a statement on a scratch database of your own on the local PostgreSQL 16 (`pg_ctlcluster 16 main start`), or a private cluster of `tools/standby/pg-local.mjs`, and you remove what you made. Never create or alter an `erp_*` role on the shared cluster. Another step repairs what you find: do not repair it yourself. Do not run `pnpm verify`.

What the track adds: every tenant database of the registry can have a standby at another host. Its connection URLs are sealed in the platform database. A command makes the standby and its roles, migrations reach it first, and at a switch-over the registry's credentials change places with the standby's, so that every tenant is reached on the former standby. It decides which database a tenant's request reaches.

Read the code itself, not the reports about it, as one path from the operator's command to a tenant's request after the switch and back again:

- packages/db/migrations/platform/3105_database_standbys.sql (and any 3106 to 3109); packages/db/src/seal.ts, standby-registry.ts, registry-write.ts, registry.ts, tenant-db.ts (`renewedCredential`, `sealedPool`, `poolAfterFailure`, `inTenantTransaction`, `copyRouteOf`), connection-failure.ts, packages/db/src/reporting.ts (which copy may serve a read after a switch)
- packages/db/src/hosts/roles.ts, index.ts, local.ts, postgres.ts, neon.ts, regions.ts; packages/db/src/create-standby.ts, create.ts (`removeDatabase`); tools/db/create.mjs
- packages/db/src/generated/apply.ts, replay.ts and tools/standby/generated.mjs (tables made on a standby before its primary, and what is undone there)
- tools/standby/registry.mjs, switch.mjs, swap.mjs, after-switch.mjs, cleanup.mjs, watch.mjs, setup.mjs, roles.mjs, secrets.mjs, hosting.mjs (`prepareHosting`: which value reaches which program)
- the tests tools/standby/test/{registry,registry-commands,switch-registry,isolation-registry,switch-region-lost,no-leak}*.ts, packages/db/test/registry/standby-seal.test.ts, fenced.slow.test.ts, packages/db/test/hosts/standby*.ts: whether they prove what they say
- docs/contracts/tenancy.md §1.1 to §1.8; docs/design/part-31.md sections 2.3, 2.7, 2.13, 2.14, 5.3; the lines of docs/DECISIONS.md that start `- TS7CS`

Try to break it. Answer each question with the lines that show the answer:

1. Sealing. Can a standby value open as a registry credential, for another database or another role, or the reverse, through the additional data, the resealing after a key change, or a database id with a special character? Can an application role read or write either table, on the primary, on an opened standby, or through a function or a default privilege?
2. The swap. Is there any stop, second run, two runs at once, changed environment or `--resume` after which the registry points at the old side, at two sides, at a database that is not that tenant database, or at nothing? Is "which side is the primary" always read from the databases, and can a restored copy, an old state row or a clock that is wrong deceive it?
3. The platform database. When it is lost or switched itself, is the registry read from, and the swap written to, the right side? Can an operator with old variables write to the side that is gone, or read a stale copy without being told?
4. Two writable sides. Can an application role write to the old side after the swap, through a pool that was open, a cached credential, a worker that was not restarted, an old primary that comes back, or a retried transaction? Can a read on a reporting copy (`{ copy: 'reporting' }`) be served from a copy of the old side, or of another database, after a switch? Is a statement ever run twice by the refetch after a fence?
5. The refetch in `tenant-db.ts` after a fence (`42501`, FATAL) and after no answer. Can an error of an ordinary statement, or one a tenant can provoke, be taken for either? Can it be used to make the process ask the registry without end?
6. Roles. Both sides of a pair hold the rights of both sides. Can `erp_replicator` or `erp_migrator` end with more than that, exist where there is no standby, or be reached from a hosted app? Is anything left behind when a creation stops half way?
7. Wrong database. Can `--with-standby`, `--rebuild`, `--retire`, `--old-primary` or a swapped entry empty, fence, drop or fill a live database, or fill a standby with another database's tenants?
8. Secrets. Where can a URL that was opened from the registry, a password or a key reach a terminal, a log line, an error with its stack and properties, the state file, `platform.database_standbys.error`, `provider_ref`, docs/KPI_LOG.md, a process list or a hosting target? The environment's cleaner does not know those URLs.

Migration order and what can stop a disaster switch were reviewed on their own; you need not judge them.

Report format, `autobuild/reports/TS7C-security-review.md`, exactly these parts:

# Security review of track TS7C

Model: <the model and effort you run on>. Head reviewed: <git rev-parse HEAD>.

Read: a list with one line per file you read, by its path.

Findings: one line each, in this form, or the single line `none`:
F1 | critical, high, medium or low | <file>:<lines> | <how it is reached and what it gives an attacker or breaks> | <the repair you propose> | <the test that would fail today>

Critical: a tenant's data can reach another tenant, or a credential can leave. High: that needs one more mistake or an unusual state, or a served tenant's data or service can be lost. Medium: a guard is weaker than it says. Low: the rest worth repairing. Report what you can show in the code or by a run; say when something is only suspected, and give it as `medium` or lower.

Answers: the numbers 1 to 8, each with its lines.

Not checked: what you could not check (real Neon, RDS and Vercel behaviour, for example).

Your final message is at most three lines: the number of findings by severity, and the path of the report.
