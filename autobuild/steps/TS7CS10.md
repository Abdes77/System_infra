# TS7CS10 · The rehearsal across the registry (KSB6)

**Needs TS6A, TS6B and TS7A merged here** (`node autobuild/steps/ts7c-checks.mjs ready all`; when it fails, write `STATUS: BLOCKED` with that one reason and change nothing).

## Outcome

`pnpm rehearse:standby --registry [--gate] [--log]` proves on the build machine that every database of the registry is protected, that migrations reach each standby first, and that a region's disaster switch and the switch back reach every tenant (Q31.35, KSB6; design section 9).

## Read

- autobuild/steps/TS7C-common.md; tools/rehearse/standby.mjs (whole: its phases, readings, clean-up), tools/rehearse/test/standby.test.ts lines 1 to 80, tools/rehearse/load.mjs (header)
- tools/standby/registry.mjs, switch.mjs (`runSwitch`), pg-local.mjs; tools/db/create.mjs (`main`), tools/db/migrate.mjs; packages/db/test/migrate/standby-order.slow.test.ts (how the order is read from the server logs)

## Owns

- tools/rehearse/standby.mjs, tools/rehearse/standby-registry.mjs (new, when the file would grow past easy reading), tools/rehearse/test/standby-registry.test.ts (new); docs/DECISIONS.md (new lines at the end); docs/KPI_LOG.md, autobuild/kpi.json (as `--log` and the readings write them)

## Interfaces

- Without `--registry` the command does exactly what it does today (KSB1 to KSB3).
- With it, on clusters A (`eu`) and B (standbys), in this order:
  0. Both clusters lose what `pg-local.mjs` gives beyond `pnpm db:setup`: `erp_replicator` is dropped, `pg_signal_backend` is taken from `erp_migrator`. From here on `--with-standby` alone makes them, so the way back in 6 proves `ensureStandbyRoles`.
  1. A holds the platform database, `main` (both by the environment) and `b`, made by the command itself: `pnpm db:create --id b --kind dedicated --region eu --host local --with-standby --standby-host local --standby-region local-b`, in process. `standby:init --registry` for the other two. Two tenants, one in `main`, one in `b`, each with a member and records; the client API in process, as today.
  2. Reading 1: `standby:status --registry` says `streaming` for all three and nothing is unprotected.
  3. Reading 2: `pnpm db:migrate --all` with an extra migration file; the order of its first statement on each database, from the servers' logs.
  4. A short load (10 seconds, both tenants), the watcher with `--registry`, then `A.kill()` and `standby:switch --disaster --region eu --driver local --confirm …`.
  5. Reading 3: sign-in, a known record read and one written in both tenants through the API on B; the registry's credentials of `b` reach B; `KSB2`'s rule on lost writes for both tenants; the after-commands really ran over the registry: an outbox row of `b`'s tenant left unprocessed before the switch has its pointer in `jobs.due` on B, and that tenant's feed epoch is higher there.
  6. A back: `standby:cleanup --registry` for each, `standby:init --registry --rebuild`, a planned switch of `eu` back under load; the same reading on A, no acknowledged write lost, the pause at most 120 s.
- KSB6 is met when readings 1 to 3 and 6 are complete: `{ databases: 3, streaming, ordered, reached, rebuilt, pauseSeconds }`; anything not reached is `not measured`, never a pass. `KSB_IDS`, `KSB_TARGETS`, `--log` (one row `KSB6`) and `--gate` (exit 1 on a miss) as for the others.
- What `runSwitch`, the cleanup and the watcher need is passed as today (driver `local`, `healthFetch`, shortened waits); the deployment's own variables never reach the run (`rehearsalBase`), `DATABASE_SECRET_KEYS` is made for the run.
- Three standbys on one server need `max_logical_replication_workers` above PostgreSQL's default of 4, else the first copy of the third crawls (found in TS7CS09b): cluster B gets it, and the report says so under `For TS7CS14:` (the runbook must tell the owner).
- Time: what is independent runs at the same time (both clusters, the readings of several databases). The whole run ends in about 2 minutes on this machine; the load is not made longer. Say the wall time and its largest parts in the report. It cleans up after itself also when it fails.

## Tests

`standby-registry.test.ts` (ordinary, no cluster): option parsing, the verdict of KSB6 for a full set and with each part missing or wrong (a primary before its standby, one database not streaming, a tenant not reached, a missing pointer or epoch, a lost write, a pause too long), the row and the entry of autobuild/kpi.json, the exit code.

## Done when

- `node autobuild/steps/ts7c-checks.mjs tests tools/rehearse/test/standby-registry.test.ts:10 tools/rehearse/test/standby.test.ts` prints ok
- `pnpm rehearse:standby --registry --gate --log` exits 0 (`stepTag` names the step by itself), `docs/KPI_LOG.md` has the row `KSB6`, and no cluster or folder under `.tmp/standby/` is left
- `pnpm rehearse:standby --gate` still exits 0 (KSB1 to KSB3 not worse; the gate runs it too)
- the report has the line `Verify: exit 0 in <n> s` from one full `pnpm verify`, and the readings with their wall times
- docs/DECISIONS.md has the line `- TS7CS10: ...` for how KSB6 is measured

## Out of scope

Repairs of the engine beyond what a failing phase shows (name each in the report); a staging rehearsal (docs/HUMAN_TODO.md). Rule 14: no search.
