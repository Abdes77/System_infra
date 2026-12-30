# TS7BS08 · Join the early steps to the merged registry and standby (TS6A, TS7A)

**Needs tracks TS6A and TS7A, both merged into this branch** (97c0c027 and 3e2d258f). First run
`ls packages/db/src/registry.ts packages/db/src/region-sweep.ts packages/db/test/regions/scratch.ts packages/db/test/registry/scratch.ts tools/standby/tables.mjs tools/deploy/regions.mjs`: if one is missing,
write `STATUS: BLOCKED` with that reason and change nothing. Names below were compared with the merged code on 23 December 2026 (autobuild/reports/TS7B-name-check.md); where the code differs all the same, the code wins and the difference goes under "Deviations".
The merges, their conflicts and a full `pnpm verify` on the merged tree are done and reported (autobuild/reports/TS7B-merge-TS6A.md, TS7B-merge-TS7A.md): do not repeat them. Track TS6B is not in this branch and is not waited for; TS7BS16b joins it.

## Outcome

A regional deployment, which TS7BS02 built before the registry existed, works through TS6A's registry with a platform URL and sealed credentials only: proven function by function, because every later step stands on it. No new behaviour.

## Read

- packages/db/src/registry.ts, packages/db/src/env.ts, packages/db/src/regions.ts; packages/db/src/queue.ts lines 600 to 630; packages/db/src/change-feed.ts lines 140 to 160 (`configuredDatabaseIds`)
- packages/db/test/regions/{env.test,scratch}.ts, packages/db/test/registry/sealed-path.test.ts lines 1 to 130 (how a test seals a credential with tools/db/databases.mjs); the lines after "Deviations:" of autobuild/reports/TS7BS02.md and TS7BS04.md

## Owns

- packages/db/test/regions/registry-env.test.ts (new); repairs in the files TS7BS01 to TS7BS07 own that a case of it shows; docs/DECISIONS.md
- only if a migration of this track cannot live beside the merged ones: a new additive platform file 3113

## Do not change

- anything TS6A or TS7A brought (a fault there goes into the report for the trunk); every existing migration; packages/*/test/contract/**, docs/contracts/**; autobuild/** but your report
- packages/db/test/regions/scratch.ts and packages/db/test/registry/scratch.ts. They are not one helper: `createScratch(prefix)` takes only prefixes `erp_ts6a_<word>_` and answers a name, `regionScratch()` answers the variables for `vi.stubEnv` (with a further tenant database emptied), a statement function and `drop()`. Both stay.

## What to do

1. **Seams.** In a deployment without `main` (`APP_REGION=na`, a platform URL, `DATABASE_SECRET_KEYS`, no tenant URL): `environmentUrl`, `tenantDatabaseIds`, `configuredDatabaseIds`, `databaseUrl` and `dispatchDatabaseIds` answer from the registry or not at all, and never throw for the missing `main`; `openTenantPool` reaches a database by its sealed credential. Under `eu` each answers as before.
2. **Repair by the cause** what a case shows, in the files named under "Owns". Expect none or little: say so if nothing had to change.
3. The report has a line `Plan changes needed:` (per brief of TS7BS09 to TS7BS16: old text, new text; or `none`). Do not edit a brief.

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
- `pnpm test packages/db/test/regions/registry-env.test.ts` proves item 1, one case per function, in `na` (no error that names `TENANT_DATABASE_URL`; `main` unknown; a sealed credential is found and its database read; without the key one error that names the reason and no URL, as packages/db/test/registry/sealed-path.test.ts expects it; the sealed database is registered with region `na`, so that the guard of TS7BS12 leaves the case as it is) and under `eu` as before
- `pnpm test packages/db/test/regions`, `pnpm test packages/server/test/regions packages/jobs/test/region-loops.test.ts` and `pnpm test packages/db/test/registry` pass
- `node tools/checks/frozen.mjs` exits 0
- the report has `Plan changes needed:`

## Out of scope

Everything TS7BS09 to TS7BS16 build; which regions a list may name (TS7BS13). Rule 14: no search.

## For the reviewer

- You did not see the work. Run the commands of "Done when" but neither the full `pnpm verify` nor a `kpi:*` command (the gate runs those right after you); instead `node tools/verify.mjs --only typecheck`,
  `--only lint` and `--only check`. A second implementation of something the repository has is a finding you must fix.
- Would each case fail if `loadDbEnv` asked for `main` again? Try it once in your working copy and put it back.
