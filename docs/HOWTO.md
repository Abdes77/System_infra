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
`packages/db/migrations/tenant`. A tenant table starts its primary key with `tenant_id` and is
protected with `tenant_fn.protect`; add its row factory to `packages/db/test/tenant-rows.ts`.
Run `pnpm db:migrate`. Never edit a migration that was applied.

## Add an online step

Work done tenant by tenant (filling a new column, say) goes in `packages/db/online/NNNN_name.ts`
(the shape to copy is the fixture `packages/db/test/fixtures/online/0001_example.ts`). It must be
resumable; use `forEachTenant(fn)` for each tenant's context. A number is never used twice; each
part of the build uses its own block `<NN>00` to `<NN>99` (`autobuild/CHAIN.md`, rule 1). `0001`
was the example and may be recorded in older databases; `pnpm db:online` leaves such a row alone.
Run `pnpm db:online`; progress is kept in `meta.online_steps`. Release the migration first.

## Add a check

Add `tools/checks/<name>.mjs` that takes an optional root folder as its first argument and ends
with `finish(name, errors, summary)` from `tools/checks/lib.mjs`. Add its name to
`tools/checks/index.json` and a fixture folder under `tools/checks/fixtures/<name>/` so
`pnpm check:selftest` proves it fails when it should. Run `pnpm check`.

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
   `node tools/checks/e2e-gate.mjs --reviewed` does, on every pull request into `main` (job
   `verify` of the workflow). When the track closes, its reports move to
   `autobuild/archive/<track id>/reports/`; the check finds them in either place.

## Commands

| Command | Does |
| --- | --- |
| `pnpm verify` | installs if needed, database check, typecheck, lint, `pnpm check`, fast tests |
| `pnpm check` | every check of `tools/checks/index.json` and the self-test of each |
| `pnpm test`, `pnpm test:contract <paths>`, `pnpm test:collect <paths>` | fast tests; frozen contract tests including pending ones; collection only |
| `pnpm test:contract:indexed <paths>` | the same with every sample field marked `indexed` |
| `pnpm test:split` | the database tests with platform, tenant and one tenant in three databases |
| `pnpm test:e2e` | Playwright suite of `e2e/` except pwa and perf, accessibility scans included |
| `pnpm test:a11y` | only the accessibility scans |
| `pnpm test:pwa`, `pnpm test:perf` | installable-app tests and navigation timing on a production build |
| `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:online`, `pnpm seed` | local roles and databases; migrations; online steps; templates, plans and a demo tenant |
| `pnpm dev:stack [--target <t>] [--no-seed] [--client preview]` | both apps with their APIs on `*.localhost` and the Stripe stand-in |
| `pnpm preview:client` | builds the client app for production and serves it |
| `pnpm kpi:k1` to `pnpm kpi:k7`, `pnpm kpi` | one KPI reading each; all of them (`--gate` makes a missed target exit 1) |
| `pnpm kpi:k1:selftest` | plants three leaks and requires the isolation suite to fail on each |
| `pnpm accept:run [--extras]` | runs every suite and records the result in `docs/acceptance/suites.json` |
| `pnpm accept:run --only <ids> --strict` | runs the named suites (comma-separated ids), merges their entries into `docs/acceptance/suites.json`, and exits 1 when one is fail, missed or not built |
| `node tools/accept/run.mjs --floor [--raise]` | runs nothing: checks that every browser suite has a passing entry with its full count of tests; `--raise` lifts `minPassed` in `tools/accept/suites.json` to the count that passed |
| `pnpm perf:seed`, `pnpm rehearse:upgrade`, `pnpm rehearse:restore` | volume data; rehearsals |
| `pnpm contract:record` | rebuilds the frozen-contract manifest and prints the record lines to append to `docs/DECISIONS.md` |
| `pnpm contract:export`, `pnpm bundle:report` | API export; gzipped client shell size |
| `pnpm i18n:test-language`, `pnpm test:live <name>` | regenerates `ar-XB` from `en`; one live check |
| `node tools/checks/findings.mjs --report [--write]` | checks `docs/BUILD_REPORT.md` against the findings file (summary line, rows, the checklist item of an open finding); `--write` rewrites the summary line, the wrong cells and the missing rows first |
| `node tools/checks/findings.mjs --closed <step id>` | every finding of that step has `closedBy` naming a test file that contains its id |

Browser suites share ports, the `erp_e2e` database and `apps/client/dist`: run them one at a
time, never while `pnpm dev:stack --target e2e` runs. Stop every server you start.
