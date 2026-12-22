# TS7BS11 · Neon's North American region and `pnpm regions:set` (needs main with TS6A, TS7A, TS6B)

**Needs TS6A, TS7A and TS6B in `main`, and `main` merged into this branch.** First run
`ls packages/db/src/registry.ts packages/db/src/registry-write.ts tools/db/create.mjs tools/deploy/regions.mjs`: if one is missing,
write `STATUS: BLOCKED` with that reason and change nothing. Names below were read on those tracks' branches (TS6B: partly in
its plan only) before the merge; where the merged code differs, the code wins and the difference goes under "Deviations".

## Outcome

An operator can create a North American database at Neon (`pnpm db:create --region na`) and open or close a region for new tenants with one command, which refuses to open a region that could not take one, and no database can be registered in a region that does not exist (Q31.42; design 2.15). Nothing is created or opened in this step.

## Read

- packages/db/src/hosts/regions.ts and packages/db/test/hosts/regions.test.ts (TS6B); docs/design/part-31.md section 8, row "The North American hosting project"
- tools/db/databases.mjs (the pattern of an operator command: `main(argv, io, env)`, `--target`, exit codes, refusals) and tools/db/databases.test.ts lines 1 to 80; `registryEnv` in packages/db/src/migrate-targets.ts
- packages/db/migrations/platform/3110_regions.sql; packages/db/test/regions/scratch.ts

## Owns

- packages/db/src/hosts/regions.ts (one entry) and its test (own cases); packages/db/src/registry-write.ts (`addDatabase` only), packages/db/test/regions/add-database.test.ts (new); tools/regions/set.mjs, tools/regions/test/set.test.ts (new); package.json (script `"regions:set": "tsx tools/regions/set.mjs"`); docs/DECISIONS.md

## Interfaces

- `NEON_REGIONS` gets `na: 'aws-us-east-1'` (next to the hosting region `iad1`); `ca` stays refused (Canadian data lives at a Canadian host, `--host postgres`). The name is Neon's documented region id; it is confirmed at the first real run (docs/HUMAN_TODO.md).
- `addDatabase` (behind `pnpm db:databases add` and `pnpm db:create`) refuses a region without a row in `platform.regions`, naming the known ones: a tenant there would answer 404 everywhere and no loop would visit it. `ca` stays allowed (its databases are served by `na`).
- `pnpm regions:set --id <id> --open true|false [--target <t>]` and `pnpm regions:set --list`: one update of `platform.regions.open` as the migrator, in one transaction.
  - Refused with one line and exit code 1: an unknown id; a region another one serves (`ca`: "is served by na; it has no signup of its own"); `--open false` for `eu` ("every deployment needs it"); `--open true` without a database of that region in state `active`, kind `shared`, `accepts_new` ("no shared database of region na takes new tenants; create one with pnpm db:create, then open it with pnpm db:databases set"); an unknown, repeated or missing option.
  - After opening it prints what must be true before people sign up: jobs, staff jobs and nightly copies reach the region's database (track TS6C with `BACKUP_DATABASES=registry`; docs/RUNBOOK.md); the region's client project is deployed with `APP_REGION=<id>`, and `HOSTING_PROJECT_ID_<ID>` is set on the EU client project and the admin project (docs/RUNBOOK.md, "Open the North American region"). Closing says that tenants there go on working and only new ones are refused.
  - `--list`: id, serving region, open, hosting region, accepting databases. The same state again: "already open", exit 0. Output and errors hold no URL.

## Rules

- New lines at the end of docs/DECISIONS.md start `- TS7BS11: ` (choices the brief left open, and what it names); never open that file whole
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
- `pnpm test tools/regions/test/set.test.ts`, in process on a scratch platform database: every refusal, open, close, again, the list, and that `platform_api.regions_open()` follows
- `pnpm test packages/db/test/hosts/regions.test.ts` passes with `na` and with `ca` refused; `pnpm test packages/db/test/regions/add-database.test.ts`: `eu`, `na`, `ca` accepted, any other refused without a row; `pnpm test tools/db/databases.test.ts` passes unchanged
- `pnpm regions:set` without options prints the usage and exits 1

## Out of scope

Creating a database or a project; the RUNBOOK text (TS7BS19). Rule 14: no search.

## For the reviewer

- You did not see the work. Run the commands of "Done when" but neither the full `pnpm verify` nor a `kpi:*` command (the gate runs those right after you); instead `node tools/verify.mjs --only typecheck`,
  `--only lint` and `--only check`. A second implementation of something the repository has is a finding you must fix.
- Is there a way to open a region in which the next paid signup would end in `NO_DATABASE`?
