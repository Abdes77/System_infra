# TS7BS08 · STOP until TS6A, TS7A and TS6B are in main; join the early steps to the merged code

**Needs TS6A, TS7A and TS6B in `main`, and `main` merged into this branch.** First run
`ls packages/db/src/registry.ts packages/db/src/registry-write.ts tools/db/create.mjs tools/deploy/regions.mjs`: if one is missing,
write `STATUS: BLOCKED` with that reason and change nothing. Names below were read on those tracks' branches (TS6B: partly in
its plan only) before the merge; where the merged code differs, the code wins and the difference goes under "Deviations".
The orchestrator pauses the run before this step and merges `main` (autobuild/steps/ORCHESTRATOR_NOTES.md, stop 1), and has a read-only agent write the list of names that differ, autobuild/reports/TS7B-name-check.md.

## Outcome

What the early steps built without the three tracks works with their code (one that was blocked is left out here), and the briefs TS7BS09 to TS7BS19 name things as they are now. No new behaviour.

## Read

- autobuild/reports/TS7B-name-check.md, and only the files it points at; the lines after "Deviations:" of autobuild/reports/TS7BS0*.md
- packages/db/src/registry.ts, packages/db/src/env.ts, packages/db/src/regions.ts, packages/db/src/region-sweep.ts; packages/db/test/regions/scratch.ts, packages/db/test/registry/scratch.ts; tools/standby/tables.mjs (its header)

## Owns

- repairs in the files TS7BS01 to TS7BS07 own; packages/db/test/regions/scratch.ts (use the merged `createScratch` or its successor where it does the same); packages/db/test/regions/registry-env.test.ts (new); docs/DECISIONS.md
- only if a migration of this track cannot live beside the merged ones: a new additive platform file 3113

## Do not change

- anything the three tracks brought (a fault there goes into the report for the trunk); every existing migration; packages/*/test/contract/**, docs/contracts/** (the merge's record line was written with the merge); autobuild/** but your report

## What to do

1. **Seams.** In a deployment without `main` (TS7BS02): `environmentUrl`, `tenantDatabaseIds`, `configuredDatabaseIds`, `databaseUrl` and the role `dispatch` answer from the registry or not at all, and never throw for the missing `main`. `agree.test.ts` also compares `platform.regions` with the regions tests register.
   `sweepLocalTenants` and any newer loop: if track TS6C is in `main`, its `database_tenants` walks of packages/jobs stay (they are per database) and its fallback on `sweep_tenants` goes through `sweepLocalTenants`.
2. **Migrations.** `3110` and `3112` apply on a database that has `3000` to `3111` of the other tracks, and the other way round; the standby's table list (tools/standby/tables.mjs) knows `platform.regions` (it has a primary key, so it is copied).
3. **Regions in use.** List the rows of `platform.databases` and `platform.tenants` in the test databases, and the regions the merged tests and tools write, that `platform.regions` does not name (none is expected; TS7BS11 refuses new ones).
4. **Judge the list** of autobuild/reports/TS7B-name-check.md: it covers TS7BS09 to TS7BS19 and the prompt of the security review. Report: `Names compared:` (each difference: right, or what is true) and `Plan changes needed:` (per file: old text, new text; or `none`). Do not edit a brief.

## Rules

- New lines at the end of docs/DECISIONS.md start `- TS7BS08: ` (choices the brief left open, and what it names); never open that file whole
  (2 MB: `tail -n 20`). Shared documents get added lines only.
- No screen, no feature key, no browser test, no hosted change, no paid resource. A missing or empty variable never stops an app
  from starting. No log line, error or answer holds a URL with a password, a key or a sealed value.
- The report ends with three lines, each filled or `none`: `For docs:` (what ARCHITECTURE, HOWTO or RUNBOOK must say, with exact names), `For HUMAN_TODO:`, `For THREAT_MODEL:`. TS7BS19 collects them.
- Send long output to `.tmp/` and show its last 15 lines. A test runs beside the whole suite: own tenants, own ids, no wall-clock sleep.

## Done when

- `pnpm verify` exits 0: one full run to its end by the builder (15 to 30 minutes: start it in the background with its output in
  `.tmp/ts7b-verify.log` and nothing else beside it, wait for it), and the report has a line `Verify: exit 0 in <seconds> s`. A failing
  test your change cannot touch: run it alone, note it under `Flaky:`, run the full verify again
- `pnpm db:setup && pnpm db:migrate && pnpm db:migrate --target multi` exits 0
- `pnpm test packages/db/test/regions/registry-env.test.ts` proves item 1, one case per function: `environmentUrl`, `tenantDatabaseIds`, `configuredDatabaseIds`, `databaseUrl`, `dispatchDatabaseIds` under `APP_REGION=na` with a platform URL only (no error that names `TENANT_DATABASE_URL`; `main` unknown; a sealed credential is found), and each under `eu` as before
- `pnpm test packages/db/test/regions`, `pnpm test packages/server/test/regions packages/jobs/test/region-loops.test.ts` and `pnpm test packages/db/test/registry` pass
- `node tools/checks/frozen.mjs` exits 0
- the report has `Names compared:` and `Plan changes needed:`

## Out of scope

Everything TS7BS09 to TS7BS16 build; the router (TS7BS15 uses it). Rule 14: no search.

## For the reviewer

- You did not see the work. Run the commands of "Done when" but neither the full `pnpm verify` nor a `kpi:*` command (the gate runs those right after you); instead `node tools/verify.mjs --only typecheck`,
  `--only lint` and `--only check`. A second implementation of something the repository has is a finding you must fix.
- Take five names the list does not mention and look them up yourself: a wrong one costs a step.
