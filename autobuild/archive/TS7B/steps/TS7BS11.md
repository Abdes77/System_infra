# TS7BS11 · `pnpm regions:set`: open and close a region for new tenants

**Needs tracks TS6A and TS7A, both merged into this branch** (97c0c027 and 3e2d258f), and TS7BS08 done. First run
`ls packages/db/migrations/platform/3110_regions.sql packages/db/migrations/platform/3000_database_registry.sql tools/db/databases.mjs packages/db/test/regions/scratch.ts`: if one is missing,
write `STATUS: BLOCKED` with that reason and change nothing. Names below were compared with the merged code on 23 December 2026 (autobuild/reports/TS7B-name-check.md); where the code differs all the same, the code wins and the difference goes under "Deviations".
**Track TS6B is not in this branch and this step does not wait for it.** Neon's region and the refusal of an unknown region in `addDatabase` need its files: they are TS7BS11b. Touch neither tools/db/databases.mjs nor packages/db/src/hosts/**.

## Outcome

An operator opens or closes a region for new tenants with one command, which refuses to open a region that could not take one (Q31.42; design 2.15). Nothing is opened in this step.

## Read

- docs/design/part-31.md section 8, row "The North American hosting project"
- tools/db/databases.mjs (the pattern of an operator command: `main(argv, io, env)`, `--target`, exit codes, refusals, `commandEnv`, scrubbed errors) and tools/db/databases.test.ts lines 1 to 80
- packages/db/migrations/platform/3110_regions.sql; packages/db/src/regions.ts; packages/db/test/regions/scratch.ts

## Owns

- tools/regions/set.mjs, tools/regions/test/set.test.ts (new); package.json (script `"regions:set": "tsx tools/regions/set.mjs"`); docs/DECISIONS.md

## Interfaces

- `pnpm regions:set --id <id> --open true|false [--target <t>]` and `pnpm regions:set --list [--target <t>]`: one update of `platform.regions.open` as the migrator, in one transaction. The variables come from `commandEnv(target, env)`: the command needs the platform URL only, no key.
  - Refused with one line and exit code 1: an unknown id; a region another one serves (`ca`: "is served by na; it has no signup of its own"); `--open false` for `eu` ("every deployment needs it"); `--open true` without a database of that region in state `active`, kind `shared`, `accepts_new` ("no shared database of region na takes new tenants; create one with pnpm db:create, then open it with pnpm db:databases set"; `pnpm db:create` comes with TS6B, which is in the tree before this track is merged); an unknown, repeated or missing option.
    The database row is read `for share` in the same transaction, so that one closed at the same moment does not slip through.
  - After opening it prints what must be true before people sign up: jobs, staff jobs and nightly copies reach the region's database (track TS6C with `BACKUP_DATABASES=registry`; docs/RUNBOOK.md); the region's client project is deployed with `APP_REGION=<id>`, and `HOSTING_PROJECT_ID_<ID>` and `HOSTING_API_TOKEN` are set on the EU client project and the admin project (docs/RUNBOOK.md, "Open the North American region"). Closing says that tenants there go on working and only new ones are refused.
  - `--list`: id, serving region, open, hosting region, accepting databases. The same state again: "already open", exit 0. Output and errors hold no URL.

## Rules

- New lines at the end of docs/DECISIONS.md start `- TS7BS11: ` (choices the brief left open, and what it names); never open that file whole
  (2 MB: `tail -n 20`). Shared documents get added lines only.
- No screen, no feature key, no browser test, no hosted change, no paid resource. A missing or empty variable never stops an app
  from starting. No log line, error or answer holds a URL with a password, a key or a sealed value.
- The report ends with three lines, each filled or `none`: `For docs:` (what ARCHITECTURE, HOWTO or RUNBOOK must say, with exact names), `For HUMAN_TODO:`, `For THREAT_MODEL:`. TS7BS19 collects them.
- Send long output to `.tmp/` and show its last 15 lines. A test runs beside the whole suite: own tenants, own ids, no wall-clock sleep.
- Nothing is run against a hosted database.

## Done when

- `pnpm verify` exits 0: one full run to its end by the builder (15 to 30 minutes: start it in the background with its output in
  `.tmp/ts7b-verify.log` and nothing else beside it, wait for it), and the report has a line `Verify: exit 0 in <seconds> s`. A failing
  test your change cannot touch: run it alone, note it under `Flaky:`, run the full verify again
- `pnpm test tools/regions/test/set.test.ts`, in process on a scratch platform database (`regionScratch()`): every refusal (no database, a closed one, a draining one, a `dedicated` one), open, close, again, the list, that `platform_api.regions_open()` follows, and that no output holds a URL or password
- `pnpm regions:set` without options prints the usage and exits 1; `pnpm test tools/db/databases.test.ts` passes unchanged

## Out of scope

`NEON_REGIONS` and `addDatabase` (TS7BS11b); creating a database or a project; the RUNBOOK text (TS7BS19). Rule 14: no search.

## For the reviewer

- You did not see the work. Run the commands of "Done when" but neither the full `pnpm verify` nor a `kpi:*` command (the gate runs those right after you); instead `node tools/verify.mjs --only typecheck`,
  `--only lint` and `--only check`. A second implementation of something the repository has is a finding you must fix.
- Is there a way to open a region in which the next paid signup would end in `NO_DATABASE`?
