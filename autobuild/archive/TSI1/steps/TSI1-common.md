# TSI1: what holds in every step

Read this once at the start of your step. It repeats the rules so that you need not search for them.

## The track in five lines

An **automation** is something the platform does by itself; its **version** is a set of named parts (texts, numbers) that code puts
into a fixed frame. The pure rules are in `packages/automations` (`@erp/automations`, built by TSI0: do not change it). This track adds where
versions are kept (platform tables), how a run picks one (`withVersion`), what each version did (a row per case unit in the tenant, totals on the
platform), how staff see and put back versions, and it connects the first automation, `knowledge.extract`. **Nothing runs
differently afterwards**: the version in use is the one in the code. Trials, figures of trials and going back by itself come later (TSI3).

## Data

- Tenant data only through `getTenantDb(tenantId)`. Writes only through `commitChange` (or `ctx.commit` in a job), or inside the `apply` of
  the automation's own change. A `Change` needs at least one event. Ids from `newId()` (`@erp/db/id`), times in UTC, filters as JSON.
- No SQL statement and no transaction touches `platform.*` and `tenant.*` together: they may be in two databases. `platformApi()` uses its own
  connections, so never call it inside a tenant transaction.
- Migrations: additive, named `NNNN_words.sql`, numbers 4400 to 4409, never edited once a later step was built on them.
- Definer functions: `security definer`, `set search_path = pg_catalog, platform, pg_temp`, every type and table schema-qualified, no
  backslash in the body, `revoke all ... from public`, `grant execute ... to erp_client, erp_admin`
  (`docs/HOWTO.md`, "How to add a definer function").
- No tenant value, page text or fact in a log line, an audit entry, an error text or an event: ids, codes and counts only.
- A job run lasts at most 20 seconds (`RUN_LIMIT_MS`).

## Code

- Look for existing code first and use it; your brief names what each need is met with. Nothing is copied from another project. No new
  dependency. No `eval`, no dynamic import from data.
- Staff-only code stays in `packages/api-contract-admin`, `packages/server-admin`, `packages/blocks-staff`, `apps/admin`.
- Built-in text comes from the catalog (`packages/i18n/locales/en.json`; then `pnpm i18n:test-language` writes `ar-XB.json`). Logical
  directions (`start`, `end`). Colours only from tokens. No language tag as a literal fallback.
- **Nothing you add may stop a hosted app from starting**: no new variable, no start-up check, no throw while a module loads except from
  `defineAutomation` on a definition that a test already loads.
- Fix the code, never weaken a test, a check or a limit; no skip, retry or raised timeout. A test that asserts a list or a count
  that rightly grows (tick parts, number of `keep` tables, contract groups) gets the new entry; say so in the report.
- **Rows that every test shares.** `platform.automations`, its versions, and the switches `all` and `automation` belong to no tenant, and all vitest workers use one database. So a test uses **a made-up key of its own** (`t<random letters>.unit`) and removes nothing of others. A test that must write the switch `all`, or that puts a version of the real key `knowledge.extract` in use, uses a platform database of its own
  (`createScratchPlatform` of packages/server-admin/test/staff-roles/scratch.ts, or `createFromScratchTemplate` of `@erp/db/testing`) or a stand-in in `automationHooks.platform`. The fleet tick of other tests may register `knowledge.extract` in the shared database at any time: no test asserts whether its label ends in `@0` or `@1`.
- `fast-check` 5.0.1: always `await fc.assert(...)`; it returns a promise, and one that is not awaited proves nothing.
- Tests that need the state a module keeps use the seams named in the contract; `docs/HOWTO.md`, "Write a test that runs beside the whole suite".
- Frozen files (`packages/*/test/contract/**`, `docs/contracts/**`): none is expected to change. If one must: change it, run `pnpm contract:record`, fill
  in clause, reason and `review: autobuild/reports/<step>.review.md`, append the line to `docs/DECISIONS.md`, and name the file by its full
  path under `Frozen files changed:` in your report.
- Documents (`docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/DECISIONS.md`, `docs/KPI_LOG.md`) are written by TSI1S14, not by you, unless your brief
  names one. Write what it must know under `For the documents:` in your report (choices you made, one line each).

## Machine and commands

- `pg_ctlcluster 16 main start` before any database command; `pnpm db:setup` and `pnpm db:migrate` are safe to repeat.
- One vitest file: `pnpm exec vitest run <path>`. As the gate runs it (a skipped, todo or missing test fails): `node autobuild/steps/tsi1-checks.mjs tests <path...>`, and `split <path...>` for platform and tenant in different databases.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (about 90 s). `node autobuild/steps/tsi1-checks.mjs static` runs the three
  as the gate does. `pnpm exec biome check --write <paths>` formats.
- **(gate)** behind an item of "Done when": the gate runs it after you; do not run it yourself, neither as builder nor as reviewer. It is slow, and it is run there anyway.
- **The full `pnpm verify`**, when your brief asks for it: once, as the last thing before your report, when every check of your own is green and nothing else runs: `node autobuild/steps/tsi1-checks.mjs full <step id> > /tmp/tsi1-full.log 2>&1` in the background. It takes **20 to 30 minutes** and has no time limit; it is not hung while the log grows; never start a second one beside it. At its end it prints
  the line `Verify: exit 0 in <seconds> s`: copy it into your report as a line of its own. It also stamps the run into `autobuild/reports/<step id>.runs.json` with a hash of the code; **a change of code after it makes the stamp worthless**, and the gate says so. Never write that file by hand. A red test outside your step: run it alone, name it with its log in the report, run `full` once more. Red again on tests
  you did not cause: write `STATUS: DONE`, say it plainly; the orchestrator decides.
- **Before a full run**, with no test running: `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` (one to two minutes; it deletes only closed test tenants of the local test databases, by its own guard), then `su postgres -c 'vacuumdb --full --analyze -q -d erp_test'` (seconds; without `-j`). Otherwise `tools/db/prune-test-tenants.test.ts` passes its 120 s limit and the whole run is red: it cost three runs in S07 and S10.
- **An applied migration that has to change** (only a reviewer, only where the brief allows it): `db:setup` alone does not do it, the migrator refuses a changed file. Edit the file, then `node autobuild/steps/tsi1-checks.mjs remake-dbs` (drops the local `erp_*` databases, makes and migrates them anew, 6 seconds; the tests' databases are migrated by the next test run). Do it before your last checks and your report.
- Stop every server you start. Commit nothing; never run `autobuild/ab.mjs`.

## Reviewers

You did not see the work. Do not run the full `pnpm verify`, whatever your prompt says, and nothing marked (gate): run the step's own tests of "Done when" and `tsi1-checks.mjs static`. Never change
`autobuild/steps/**` or the recorded requests of TSI1S02 (packages/server/test/automations/`knowledge-extract-requests.*`, `request-text.ts`): the gate compares both. Look first for what the checks cannot see: a tenant's data or an act that passes a border, a race between two
processes, a run that can stop because this part is broken, a test that proves nothing, and a second copy of something that exists.
