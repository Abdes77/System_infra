# How to

Short recipes for the common changes. Every change ends with `pnpm verify`.

## Add a block

Follow `docs/BLOCKS.md`: a folder under `packages/blocks/src/blocks/<type>/`, one line in
`packages/blocks/src/standard.ts`, a feature key written as a string literal. Staff-only blocks
go in `packages/blocks-staff`. Blocks get data only through the hooks of `@erp/blocks`.

## Add a record type to the CRM template

1. Add `templates/crm/objects/<type>.json` next to `company.json` and `deal.json`: fields, with
   labels as language maps, and the type's permissions.
2. Add it to `templates/crm/objects/roles.json`, `navigation.json` and `pages.json` where
   people should reach it.
3. Run `pnpm seed` and `pnpm test`. Publish the template as a new version in the admin app;
   customers move to it through Upgrades. CRM code lives only under `templates/crm`.

## Add a feature key

Add `{ key, description }` to `FEATURES` in `packages/config/src/features.ts`, then name the key
from a block or procedure. A new key starts off: no plan has it until you give it one in the
admin app (plans, or an override per customer). `pnpm check` runs `feature-keys`.

## Add a migration

Add the next numbered, additive `.sql` file under `packages/db/migrations/platform` or
`packages/db/migrations/tenant`, numbered in the block of your part (`NN00` to `NN99`,
`autobuild/CHAIN.md`, rule 1). A tenant table starts its primary key with `tenant_id` and is
protected with `tenant_fn.protect`; add its row factory to `packages/db/test/tenant-rows.ts`.
Run `pnpm db:migrate`. Never edit a migration that was applied.

## Add an online step

Work done tenant by tenant (filling a new column, say) goes in `packages/db/online/NNNN_name.ts`
(the shape to copy is the fixture `packages/db/test/fixtures/online/0001_example.ts`). It must be
resumable; use `forEachTenant(fn)` for each tenant's context. A number is never used twice; each
part of the build uses its own block `<NN>00` to `<NN>99` (`autobuild/CHAIN.md`, rule 1). `0001`
was the example and may be recorded in older databases; `pnpm db:online` leaves such a row alone.
Run `pnpm db:online`; progress is kept in `meta.online_steps`. Release the migration first.
CI never runs online steps: after the release that adds one, run `pnpm db:online` against the
hosted database (`docs/RUNBOOK.md`, "Release a new build...").

## Set `effect` on a new procedure

Every procedure of `packages/api-contract` names an `effect` in its `meta`, beside `feature` and
`scope`: `read` (answers without changing anything: lists, gets, search, export), `change`
(writes tenant or platform data) or `spend` (costs money or quota, such as `ai.ask`). In the
read-only stage of a workspace that has not paid (`restricted`, `docs/ARCHITECTURE.md` §12)
`stageRefusal` in `packages/server/src/middleware/rpc.ts` lets only `read` through and answers
`402 TENANT_READ_ONLY` to everything else; a procedure without `effect` counts as `change` and is
refused there, and `packages/server/test/billing-stage/matrix.test.ts` fails on it. Mark a
procedure `lockExempt` only when a shut workspace must still reach it (today `me` and `billing`).
Add the new procedure's valid call to `packages/server/test/isolation-inputs/` as usual; the
matrix then calls it in each of the four stages.

## Add an auth function and key

The client role holds nothing in schema `auth` (F-01); the sign-in library reaches it only through
keyed functions (design part 1, sections 2.1 and 10). When the library needs a lookup or write it
cannot do yet (a test fails with `AUTH_KEY_REQUIRED` or `AUTH_WRITE_NOT_ALLOWED`):

1. Add a migration in your part's block with `platform_api.auth_<table>_<verb>`: `security
   definer`, `set search_path = pg_catalog, auth, pg_temp`, owner `erp_migrator`, `revoke all ...
   from public`, `grant execute` to `erp_client` and `erp_admin`. Follow the key rule of
   migration `0100`: one key value (or an array of at most 200, else `AUTH_TOO_MANY_KEYS`), null
   or empty matches nothing, lists ordered by `(created_at, id)` and paged at most 200, writes
   limited to a writable column list (`AUTH_COLUMN_NOT_WRITABLE`), no dynamic SQL.
2. Name the function and its key column in `AUTH_KEYS` of `packages/server/src/auth/keys.ts`;
   `census.test.ts` requires `AUTH_KEYS` to list exactly the functions the migrations create.
3. Add the function to `docs/contracts/tenancy.md` §1.3 and its `EXECUTE` line to
   `packages/db/test/contract/client-role.allow.json`. Both are frozen: run `pnpm contract:record`,
   write the record lines at the end of `docs/DECISIONS.md` and have the change independently
   reviewed ("How to change a frozen contract"). Never grant a table of `auth` to `erp_client`.
4. Add its valid call to `packages/server/test/isolation-inputs/platform-api.ts` and its verdict
   to `SURFACE` in `packages/server/test/isolation/client-functions.test.ts` (with a row in
   `docs/THREAT_MODEL.md` when it opens a new path).
5. Run the server suites with `AUTH_CENSUS_FILE=$PWD/.tmp/census.jsonl` and merge the new lines
   into `packages/server/test/auth/census.json`.

## Build a workspace host

Workspaces live under `TENANT_DOMAIN`, not `APP_DOMAIN`. Build a workspace's host as
`` `${subdomain}.${tenantDomain()}` `` with `tenantDomain()` of `@erp/server`
(`packages/server/src/domain.ts`; it falls back to `appDomain()` when `TENANT_DOMAIN` is unset),
never from `APP_DOMAIN` and never by hand. `tenantDomain()` gives the name in lower case without a
port (a URL adds scheme and port); `app.` and `admin.` stay on `appDomain()`. Locally
`TENANT_DOMAIN` is `ws.localhost:<port>`; in browser tests use `tenantHost(name)` of
`e2e/helpers.ts`. Emails to a tenant's admins go to `tenantAdmins(tenantId)`.

## Add a check

Add `tools/checks/<name>.mjs` that takes an optional root folder as its first argument and ends
with `finish(name, errors, summary)` from `tools/checks/lib.mjs`. Add an entry to
`tools/checks/index.json`: its name, optionally followed by the arguments it runs with
(`"pending --none"`, `"findings --report"`); `pnpm check` and the self-test pass the same
arguments. Add at least one fixture folder under `tools/checks/fixtures/<name>/<case>/` (the
case folder is the root the check scans; an `expect.txt` there holds text the failure must
contain) so `pnpm check:selftest` proves it fails when it should. Run `pnpm check`.

## Close a security finding

An open finding (`"step": "open"` in `docs/security/findings.json`) is closed by the step that
fixes it, with this edit and nothing else:

1. In `docs/security/findings.json` set `step` to the id of the closing step (`T01S03`), remove
   `reason`, and set `closedBy` to a test file that contains the finding's id (`F-01`).
2. In `docs/security/findings.lock.json` set the same `step` for the finding.
3. Run `node tools/checks/findings.mjs --report --write`: it rewrites the line `- Security:` and
   the state cell of the finding in `docs/BUILD_REPORT.md`. Do not edit those by hand; two tracks
   that both ran it merge without a conflict (`autobuild/CHAIN.md`, rule 8).
4. Run `node tools/checks/findings.mjs --closed <step id>`, `--schema` and `--report`; all must
   pass. Then change by hand the sentences of the report that still say the finding is open.

## How to change a frozen contract

Frozen files are every file under `packages/*/test/contract/` and every `docs/contracts/*.md`.
`pnpm check` (so `pnpm verify`) fails when one changes, goes or appears without a record line.

1. Change the file, then run `pnpm contract:record`. It rebuilds `tools/contract-frozen.json` and
   prints one line per changed file. Fill in `clause`, `reason` and `review` in each line (the
   review is the report of the step's independent review, `autobuild/reports/<step id>.review.md`),
   append the lines at the end of `docs/DECISIONS.md`, and run `pnpm verify`. The report must
   contain the full path of each changed frozen file: the brief of any step that changes a frozen
   file tells its reviewer to list each one by full path in the review report.
2. The review report is written after the step's gate, so `pnpm verify` cannot ask for it:
   `node tools/checks/frozen.mjs --reviewed` does, at the track's acceptance and on every pull
   request into `main`. When the track closes, its reports move to
   `autobuild/archive/<track id>/reports/`; the check finds them in either place.
3. After merging `main`: run `pnpm contract:record` again (it rebuilds the manifest even from a
   conflicted one). Where your track and `main` both changed one file, it prints a merge line for
   the merged file; that line needs no clause and no review, because both sides have theirs. It
   is printed only for a real git merge whose two parents hold the file at two different
   recorded hashes, a hash can be a merge parent once, and `--reviewed` looks the merge up in
   git. Anything else is a change and needs its own record and review.
4. A track that was cut before the guard reached `main` runs `pnpm contract:record` after it
   merged `main` and writes the record lines for its own changes, each with its review report as
   in 1.

## Skip or exclude a browser test

`pnpm verify` starts no browser, so the check `e2e-gate` (`tools/checks/e2e-gate.mjs`, part of
`pnpm check`) reads the files instead. It refuses a skipped (`skip`), `fixme`, `fail` or `only`
test under `e2e/`, the word `retries` there, an axe scan that leaves something out (`.exclude(`,
`.include(`, `.disableRules(`, `.withRules(`, `.withTags(`, `.options(`), a Playwright
configuration whose `retries` is not `0` or that sets `grep` or `grepInvert`, a `testIgnore` other
than `['pwa/**', 'perf/**']`, and a script that runs `playwright test` with `--retries`, `--grep`,
`--grep-invert`, `-g` or `--last-failed`.

1. The default is to repair the test, never to skip it. `only`, `retries`, the configurations and
   the scripts can never be excepted.
2. A real exception (a test that cannot run in one environment, an axe rule that is wrong for one
   widget) is an entry in `tools/e2e-gate-allow.json`:
   `{ "file": "e2e/x.spec.ts", "test": "<title of the test or group>", "form": "skip", "reason": "<one sentence>", "review": "autobuild/reports/<step id>.review.md" }`.
   The form is `skip`, `fixme`, `fail` or `axe`. The review is the report of an independent
   review that names the spec file by its full path.
3. The check counts: a file needs at least as many entries of a form as it has occurrences. It
   also refuses an entry with an empty or `TODO` field, a file that does not exist, a `test` text
   that is not in the file, and a form the file does not hold (a stale entry).
4. The report is written after the step's gate, so `pnpm verify` cannot ask for it:
   `node tools/checks/e2e-gate.mjs --reviewed` does, at the track's acceptance (suite
   `e2e-gate:reviewed`) and on every pull request into `main` (job `verify` of the workflow). When the track closes, its reports move to
   `autobuild/archive/<track id>/reports/`; the check finds them in either place.

## Commands

| Command | Does |
| --- | --- |
| `pnpm verify` | installs if needed, database check, typecheck, lint, `pnpm check`, fast tests; about three minutes, no browser |
| `pnpm check` | every check of `tools/checks/index.json` (with `frozen`, `e2e-gate` and `findings --report`) and the self-test of each |
| `pnpm test`, `pnpm test:contract <paths>`, `pnpm test:collect <paths>` | fast tests; frozen contract tests including pending ones; collection only |
| `pnpm test:contract:indexed <paths>` | the same with every sample field marked `indexed` |
| `pnpm test:split` | the database tests with platform, tenant and one tenant in three databases |
| `pnpm test:e2e` | Playwright suite of `e2e/` except pwa and perf, accessibility scans included |
| `pnpm test:a11y` | only the accessibility scans |
| `pnpm test:pwa`, `pnpm test:perf` | installable-app tests and navigation timing on a production build |
| `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:online`, `pnpm seed` | local roles and databases; migrations; online steps; templates, plans and a demo tenant |
| `pnpm dev:stack [--target <t>] [--no-seed] [--client preview]` | both apps with their APIs on `*.localhost` and the Stripe stand-in |
| `pnpm preview:client` | builds the client app for production and serves it |
| `pnpm kpi:k1` to `pnpm kpi:k7`, `pnpm kpi` | one KPI reading each; all of them; exits 0 when it measured |
| `pnpm kpi:k<n> --gate` | the same reading; exits 1 when it does not pass its target |
| `pnpm kpi:k1:selftest` | plants three leaks and requires the isolation suite to fail on each |
| `pnpm accept:run [--extras]` | runs every suite and records `pass`, `fail`, `missed`, `not built` or `skipped` in `docs/acceptance/suites.json` |
| `pnpm accept:run --only <ids> --strict` | runs the named suites (comma-separated ids), merges their entries into `docs/acceptance/suites.json`, and exits 1 when one is fail, missed or not built |
| `node tools/accept/run.mjs --floor [--raise]` | runs nothing: checks that every browser suite has a passing entry with at least `minPassed` passed tests and none failed, skipped, flaky or not run; `--raise` lifts `minPassed` in `tools/accept/suites.json` to the count that passed. A track that adds browser tests raises `minPassed` this way; no number is ever lowered |
| `pnpm perf:seed`, `pnpm rehearse:upgrade`, `pnpm rehearse:restore` | volume data; rehearsals |
| `pnpm contract:record` | rebuilds the frozen-contract manifest and prints the record lines (after a real merge, the merge lines) to append to `docs/DECISIONS.md` |
| `node tools/checks/frozen.mjs --reviewed` | the frozen check, plus the review report of every record line and the merge commit of every merge line |
| `node tools/checks/e2e-gate.mjs --reviewed` | the review report of every entry of `tools/e2e-gate-allow.json` |
| `pnpm contract:export`, `pnpm bundle:report` | API export; gzipped client shell size |
| `pnpm i18n:test-language`, `pnpm test:live <name>` | regenerates `ar-XB` from `en`; one live check |
| `node tools/checks/findings.mjs --report [--write]` | checks `docs/BUILD_REPORT.md` against the findings file (summary line, rows, the checklist item of an open finding); `--write` rewrites the summary line, the wrong cells and the missing rows first |
| `node tools/checks/findings.mjs --closed <step id>` | every finding of that step has `closedBy` naming a test file that contains its id |

Browser suites share ports, the `erp_e2e` database and `apps/client/dist`: run them one at a
time, never while `pnpm dev:stack --target e2e` runs. Stop every server you start. They run in
the Chromium that `tools/e2e/browser.mjs` chooses: with `E2E_BROWSER` unset the pre-installed
one at `/opt/pw-browsers/chromium` (never run `playwright install` on the build machine); with
`E2E_BROWSER=bundled`, as in job `e2e` of `.github/workflows/ci.yml`, the one that
`pnpm exec playwright install --with-deps chromium` installed.

## After merging main

`autobuild/CHAIN.md`, rules 6 and 8, as steps. Do them after every merge of `main` into a
track's branch, then run `pnpm verify`.

1. Run `pnpm contract:record`. Write the record lines it prints at the end of
   `docs/DECISIONS.md`, or the merge lines where the track and `main` both changed one frozen
   file ("How to change a frozen contract", step 3).
2. In `docs/acceptance/suites.json` keep `main`'s entries, then run the track's own suites again
   with `pnpm accept:run --only <ids>` (comma-separated); their entries replace the old ones.
3. For a browser suite's `minPassed` in `tools/accept/suites.json` take the larger of the two
   numbers, run the suite (`pnpm accept:run --only test:e2e`, say), then
   `node tools/accept/run.mjs --floor --raise`.
4. Regenerate the line `- Security:` of `docs/BUILD_REPORT.md` with
   `node tools/checks/findings.mjs --report --write`.
5. Never keep both sides of these generated lines in a conflict: the commands above write them
   again.
