# TS7CS11 · Isolation cases, no secret in the new commands, the track run together

**Needs TS6A, TS6B and TS7A merged here** (`node autobuild/steps/ts7c-checks.mjs ready all`; when it fails, write `STATUS: BLOCKED` with that one reason and change nothing).

## Outcome

The cases of design 5.3 are proven on real clusters, KSB5 covers every command and option this track added, and the seams between TS7CS03 to TS7CS10 are closed before the independent security review reads the finished code (Q31.36).

## Read

- autobuild/steps/TS7C-common.md; docs/design/part-31.md section 5.3; `Deviations:` in autobuild/reports/TS7CS03.md to TS7CS10.md
- tools/standby/test/no-leak.test.ts (header, `env`, `forms`, the table of commands at its end), no-leak.slow.test.ts, support.ts; packages/db/test/registry/no-leak-commands.slow.test.ts lines 1 to 80
- tools/standby/registry.mjs, switch.mjs and swap.mjs (exports), packages/db/src/create-standby.ts (exports)

## Owns

- tools/standby/test/isolation-registry.slow.test.ts (new), tools/standby/test/no-leak.test.ts, tools/standby/test/no-leak.slow.test.ts (added cases); docs/DECISIONS.md (new lines at the end)
- repairs a new case shows, in the files of TS7CS03 to TS7CS10, each named in the report with its test

## What to prove

`isolation-registry.slow.test.ts` (two private clusters, `main` of the environment and two registry databases `b` and `c` with a tenant each):
- `erp_client` and `erp_admin` get `42501` on `platform.standby_credentials`, on the primary **and** on the platform's standby after it was opened; `erp_admin` cannot write `platform.database_standbys`;
- a sealed standby value moved into `database_credentials`, and one of `b` moved to `c` in either table, does not open; a swap over such a row stops with nothing written;
- after a switch the client credential of each registry database reaches the former standby **of that database**: the tenant of `b` never sees a row of `c`, and `hosting.enter` with the other id fails with `DATABASE_MISMATCH` as client and admin;
- a pool opened before the switch is refused by the fence and never answers from the old side, also when the old side comes back later and a query is repeated;
- an old primary that returns after a disaster switch: no application role can connect after `standby:cleanup --registry`; before it, the registry no longer names it;
- a standby is closed to `erp_client`, `erp_admin` and `erp_dispatch` until its switch; `erp_replicator` and `erp_backup`, which read every row of the platform database, find sealed values only, and may not call `platform_api.database_endpoint`;
- a retired standby's credentials are gone from every table;
- **a reporting copy after a switch** (TS7CS09c): in a process that was running, `REPORTING_TENANT_DATABASE_URL_B` still names `b` on the old side: `getTenantDb(…, { copy: 'reporting' })` of `b`'s tenant reads the former standby and says `source: 'main'`, `pnpm db:reporting status` says `usable=no`; the variable of `b` never serves a tenant of `c`; the switch's report names each cleared variable;
- **a generated table on a pair** (TS7CS05c): one made by `pnpm db:migrate --all` and one by `pnpm db:migrate --generated` for tenants of `b` are on both sides, the standby's first; after the switch the former standby's table is owned by `erp_migrator` with forced row security, and `erp_client` sees in it the rows of the tenant that is set and of no other.

KSB5, in the two existing files and their manner (marker passwords in **registry credentials** and the key, which the environment's cleaner does not know): `check`, `init`, `status`, `watch --once`, `resume`, `cleanup`, `cleanup --retire`, `switch` (plan, refusal, stop, resume, report, state file) with `--registry` and `--region`; `db:migrate --all`, `db:migrate --generated` and `db:versions` with a standby that refuses its password; `switch` with a `SWITCH_CLIENT_REPORTING_TENANT_DATABASE_URL_B` and with a refused deletion at the stand-in of Vercel; `db:create --with-standby` for each host with a failing host, a wrong owner URL and a stop after the credentials; `rehearse:standby --registry` options.
Both streams, thrown errors with stack, properties and causes, the state file, `platform.database_standbys.error`, `docs/KPI_LOG.md`.

Then the whole track once: every test file this track added and TS7A's, together. Look at the seams: one parser of the options, one cleaner, one place that decides which side is the primary, one mapping of the states, one runner of a generated migration (`replay.ts`), one place that says which variables a switch sets or clears. A second copy is merged into the first.

## Done when

- `node autobuild/steps/ts7c-checks.mjs tests tools/standby/test/isolation-registry.slow.test.ts:11 tools/standby packages/db/test/hosts packages/db/test/migrate packages/db/test/registry packages/db/test/generated packages/db/test/platform/database-standbys.test.ts packages/db/test/reporting-identity.test.ts tools/checks/test/ci-workflow/ci-workflow.test.ts` prints ok (whole folders, one run: every file passes, nothing is skipped)
- the report has the line `Verify: exit 0 in <n> s` from one full `pnpm verify`, and the line `KSB5: 0 ...` with the commands and outputs searched
- the report has the parts `Not checked:` (for the security review) and `Plan changes needed:` (briefs TS7CS12 to TS7CS14, or `none`)

The gate also runs `pnpm kpi:k1 --gate` and `ts7c-checks.mjs frozen`; you need not.

## Out of scope

The security review itself (the orchestrator starts it after this step), documents (TS7CS14). Rule 14: no search.

## For the reviewer

The security review after you reads isolation, credentials and the swap. These two questions are yours, answered in your report with the lines that show it; read for them packages/db/src/{migrate-targets,migrate,versions}.ts, tools/db/migrate.mjs, tools/standby/{migrate,status,hosting,switch}.mjs, targets.json, packages/db/src/generated/apply.ts, tools/standby/generated.mjs, the job `migrate` and .github/workflows/generated-migrations.yml:
1. Migrations: can a primary be migrated before its standby, by a file or by the hourly generated phase, or a standby be visited by an online step, a parts or logs command, a job, or the staff's fleet rules as if it were a database of its own? Does a lost region hold back a release after its switch?
2. The disaster: which missing value, unreachable host, unprotected or broken database, absent worker or bucket can stop a disaster switch that should go on, or let it go on without saying what is lost, or which variable still names the old side (reporting copy, queue, nightly copy)?
