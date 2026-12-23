# TS7BS11b · Neon's North American region, and databases only in known regions

**Needs TS6A, TS7A and TS6B merged into this branch, and TS7BS16b done.** First run
`ls packages/db/src/registry-write.ts packages/db/src/migrate-targets.ts packages/db/src/create.ts packages/db/src/hosts/regions.ts tools/db/create.mjs`: if one is missing,
write `STATUS: BLOCKED` with that reason and change nothing. TS6B's names were read on its branch and in its plan on 23 December 2026, compared again in autobuild/reports/TS7B-name-check-2.md; where the merged code differs, the code wins and the difference goes under "Deviations".

## Outcome

An operator can create a North American database at Neon (`pnpm db:create --region na`), and no database can be registered in a region that does not exist (Q31.42; design 2.15). Nothing is created in this step.

## Read

- packages/db/src/hosts/regions.ts and packages/db/test/hosts/regions.test.ts (TS6BS05); docs/design/part-31.md section 8, row "The North American hosting project"
- packages/db/src/registry-write.ts (`addDatabase`, `DatabasesError`), its caller in packages/db/src/create.ts (stage `registered`); tools/db/databases.test.ts lines 1 to 108, 325 to 360 and 390 to 425
- packages/db/migrations/platform/3110_regions.sql (`id ~ '^[a-z]{2,8}$'`); packages/db/test/regions/scratch.ts

## Owns

- packages/db/src/hosts/regions.ts (one entry) and its test (own cases); packages/db/src/registry-write.ts (`addDatabase`, and `setDatabase` for the warning below), the output of `set` in tools/db/databases.mjs; packages/db/test/regions/add-database.test.ts (new); docs/DECISIONS.md
- tools/db/databases.test.ts, two cases only: "never places a tenant on a preparing database" (about line 338) and "reports DATABASE_IN_USE as a plain sentence" (about line 399) add a database in a made-up region (`z…`, `y…` with hex digits) through the command. Each gets a region name of `z` or `y` and seven random letters, and inserts its row into `platform.regions` (serving itself, closed) as the migrator before the `add`. The file has a platform database of its own, so no other test sees the row. No assertion changes.
- any other test that registers a database in an unknown region through `addDatabase` or `pnpm db:create` (`git grep -n "addDatabase(\|createDatabase(\|'--region'" -- packages tools`; on 23 December 2026 there was none, rows inserted by SQL are not concerned): the same change, named in the report

## Interfaces

- `NEON_REGIONS` gets `na: 'aws-us-east-1'` (next to the hosting region `iad1`); `ca` stays refused (Canadian data lives at a Canadian host, `--host postgres`). The name is Neon's documented region id; it is confirmed at the first real run (docs/HUMAN_TODO.md).
- `addDatabase` (behind `pnpm db:databases add` and `pnpm db:create`) refuses a region without a row in `platform.regions`: a `DatabasesError` with a fixed sentence that names the known ids, not what was typed; nothing is written. A tenant in such a database would answer 404 everywhere and no loop would visit it. `ca` stays allowed (its databases are served by `na`). The rule is in the function, so that `createDatabase` leaves no trace either; no foreign key (rows of tests and of the hosted database keep theirs; the read-only query of docs/HUMAN_TODO.md looks at the hosted ones).
- **A warning, not a refusal** (review of TS7BS11): when `pnpm db:databases set` leaves a region that is open in `platform.regions` without an accepting shared database, the command still succeeds (closing a full or faulty database must stay possible) and prints one line on stderr that names the region and `pnpm regions:set <region> --close` in the form the command really has (tools/regions). Sign-up no longer offers such a region by itself (`regionsOffered`, TS7BS09). Cases in add-database.test.ts: the last one closed warns, one of two does not, a closed region does not.
- On a platform database without the table `platform.regions` (SQLSTATE `42P01`) nothing is refused for this reason.

## Rules

- New lines at the end of docs/DECISIONS.md start `- TS7BS11b: ` (choices the brief left open, and what it names); never open that file whole
  (2 MB: `tail -n 20`). Shared documents get added lines only.
- No screen, no feature key, no browser test, no hosted change, no paid resource. A missing or empty variable never stops an app
  from starting. No log line, error or answer holds a URL with a password, a key or a sealed value.
- The report ends with three lines, each filled or `none`: `For docs:` (what ARCHITECTURE, HOWTO or RUNBOOK must say, with exact names), `For HUMAN_TODO:`, `For THREAT_MODEL:`. TS7BS19 collects them.
- Send long output to `.tmp/` and show its last 15 lines. A test runs beside the whole suite: own tenants, own ids, no wall-clock sleep.
- Unset `NEON_API_KEY` in every command. Nothing is run against a hosted database.

## Done when

- `pnpm verify` exits 0: one full run to its end by the builder (15 to 30 minutes: start it in the background with its output in
  `.tmp/ts7b-verify.log` and nothing else beside it, wait for it), and the report has a line `Verify: exit 0 in <seconds> s`. A failing
  test your change cannot touch: run it alone, note it under `Flaky:`, run the full verify again
- `pnpm test packages/db/test/hosts/regions.test.ts` passes with `na` and with `ca` refused; `pnpm test packages/db/test/regions/add-database.test.ts`: `eu`, `na`, `ca` accepted, any other refused without a row, through `addDatabase` and through `createDatabase` (host `local`)
- `pnpm test tools/db/databases.test.ts` passes, with only the two edits named above; `ERP_SLOW_TESTS=1 pnpm test packages/db/test/hosts tools/db/create.slow.test.ts` passes
- `pnpm test tools/regions/test/set.test.ts` passes
- the report lists the regions in `platform.databases` and `platform.tenants` of the local databases `erp_dev`, `erp_test` and `erp_multi_platform` that `platform.regions` does not name, with the test that writes each

## Out of scope

Creating a database or a project; opening a region (TS7BS11 built the command); the RUNBOOK text (TS7BS19). Rule 14: no search.

## For the reviewer

- You did not see the work. Run the commands of "Done when" but neither the full `pnpm verify` nor a `kpi:*` command (the gate runs those right after you); instead `node tools/verify.mjs --only typecheck`,
  `--only lint` and `--only check`. A second implementation of something the repository has is a finding you must fix.
- Compare the two changed cases of tools/db/databases.test.ts with the version before: every assertion is still there. Is there another way for the owner's code to register a database in an unknown region?
