# TLFCS16 · The monthly workflow, the notices, and the owner's lines

## Outcome

Once the file bucket exists, the import runs by itself every month and by hand when wanted; until then the workflow says so and does nothing. The licences of the open data are honoured in the repository.

## Read

- autobuild/SPEC.md Q39.210; docs/design/part-39.md sections 1.4 (first table) and 14 (39-3, 39-4)
- .github/workflows/ci.yml, job `migrate` (how a job checks its secret and which names are used); tools/checks/ci-workflow.mjs, its header comment
- the usage of the command, quoted below (built by TLFCS13; you change nothing in it); tools/finder/datasets.json; THIRD_PARTY.md, first 20 lines and the last 5; tools/checks/licences.mjs lines 242 to 268 (every table row of THIRD_PARTY.md needs source, commit, licence, changes)
- docs/HUMAN_TODO.md items 2.11 and 2.12 and the last section; the report autobuild/reports/TLFCS14.md, `Not confirmed:`

## What to build

1. `.github/workflows/finder-catalogue.yml`: triggers `workflow_dispatch` (inputs `release`, default `latest`; `countries`, default empty; `clean`, a yes or no) and `schedule`, once a month on a day after Overture's release (the 24th, 03:17 UTC). No `push`, no
   `pull_request`. `permissions: contents: read`; one run at a time, never cancelled; time limit 300 minutes. The first step checks `FINDER_S3_BUCKET`, `FINDER_S3_ACCESS_KEY_ID`, `FINDER_S3_SECRET_ACCESS_KEY` and `MIGRATOR_PLATFORM_DATABASE_URL`; if one
   is missing it prints which **name** is missing, and every later step is skipped with a green end. Then checkout, pnpm, Node 22, install, `pnpm finder:import --release <input> --if-new --report <file>` (with `--countries` or `--clean` when asked), and the report into the run's summary.
   The environment of that step: `APP_ENV: production`, `FINDER_S3_*`, `MIGRATOR_PLATFORM_DATABASE_URL`, and `MIGRATOR_TENANT_DATABASE_URL: ${{ secrets.MIGRATOR_PLATFORM_DATABASE_URL }}` as `ci.yml` does (the program reads its settings through `loadDbEnv`, which wants both). **No `FILES_S3_*`**: that key opens every tenant's files. An input reaches the shell only through `env:`, quoted, never inside
   `run:` text. The workflow never activates a release: staff do that. Scheduled runs use the newest release; `--if-new` lets one that is there already end green.
   Usage: `pnpm finder:import --release <r | latest> [--countries SE,FI,...] [--if-new] [--source <folder>] [--report <file>] [--dry-run] [--target <local set>]` and `pnpm finder:import --clean [--dry-run] [--target <local set>]`.
2. `tools/finder/test/workflow.test.ts` reads the file as text: the triggers, the guard before everything, no `${{ inputs` or `${{ github.event` inside a `run:` block, no `echo` of a secret, no step that activates, the tenant variable set from the platform secret, no `FILES_S3_` anywhere, the action versions equal those of `ci.yml`.
3. `THIRD_PARTY.md`: a section `## Open data` with the credits "Overture Maps Foundation, overturemaps.org" (CDLA-Permissive-2.0; rows from Foursquare under Apache-2.0, notice kept; other datasets as in `datasets.json`; AllThePlaces left out) and Norway's register "Brønnøysundregistrene
   (Brreg)", NLOD 2.0: what is taken, how it is changed, where it goes; and table rows for text copied into the repository (taxonomy values in `tools/finder/categories.json` and `measured/taxonomy.json`), with the release as `Commit`. The licence texts lie in `tools/finder/licences/`
   (`CDLA-Permissive-2.0.txt`, `Apache-2.0.txt`, `NLOD-2.0.txt`), taken unchanged from
   `https://raw.githubusercontent.com/spdx/license-list-data/v3.27.0/text/<name>.txt` (answered 200 for all three on 23 December 2026; `gh api` is refused for that repository), each with its row and `v3.27.0` as `Commit`.
4. `docs/HUMAN_TODO.md`, a new last section `## Part 39: the catalogue of businesses (track TLFC)`; ids carry the track, each with its command and a `- Confirm:` line:
   - `39.TLFC-1` (39-3; after item 2.11): a key for the import alone (`PutObject`, `GetObject`, `DeleteObject` on `p/finder/*`, `ListBucket` with that prefix) and the four secrets in GitHub, then the workflow `finder-catalogue` once by hand (`gh workflow run finder-catalogue.yml -f release=latest`), or `pnpm finder:import --release latest`; then staff activate it (`finder.catalogue.activate`; no page yet).
   - `39.TLFC-1b`: the app's own key (item 2.12) is narrowed: what it has on `t/*`, and only `GetObject` on `p/finder/*`. Confirm: a put with it under `p/finder/` is refused.
   - `39.TLFC-2`: from the second month on, `pnpm finder:import --clean`. The bucket keeps old versions of a file for 30 days (item 2.11), so a removed release costs that long.
   - `39.TLFC-3`: one live question to Norway's register, with a known public number, and what TLFCS14 could not confirm.
   - `39.TLFC-4` (39-4): the public page with the credits. Only named here; TLFZ writes the owner's list of the whole part.
   - if TLFCS01 measured a sample: `39.TLFC-5`, `node tools/finder/measure.mjs --release <r>` on a machine that reaches the bucket.

## Owns

- .github/workflows/finder-catalogue.yml, tools/finder/licences/**, tools/finder/test/workflow.test.ts; THIRD_PARTY.md and docs/HUMAN_TODO.md, added lines only

## Rules of this track

- What wins: design section 9 (quoted here), then `autobuild/SPEC.md`, then this brief. If the code differs from what this
  brief says about it, do the closest correct thing and write it under `Deviations:`.
- Tests use stand-ins only. Never run: the import against a real bucket or a hosted database, a hosted migration, a call to
  Norway's register. Such a command goes to docs/HUMAN_TODO.md. No key is printed or committed.
- `pnpm check` refuses the words company, companies, contact and deal in code and strings of `packages/*/src` (JSON files
  are not read): write `business`, `legal_person`, `approach`.
- The database `erp_test` is shared by every test file. A test that commits a row in `platform.finder_catalogues` or
  `platform.finder_changes` there holds the lock of `packages/db/test/finder-catalogue.ts` (made in TLFCS05) for that one case,
  at most 1 second; better is a transaction that is rolled back. Tests of the import use a database of their own.
- Test limits are vitest's own: 5 s a case, 10 s a hook. Everything runs two to three times slower in a full verify, so plan for
  at most 2 s; only the creation of a database may set its hook's timeout (180 s, as `tools/perf/test/resplit.test.ts` does).
- Decisions: lines `- <step id>: ...` at the end of the section `## Final build, track TLFC` of docs/DECISIONS.md. The section is
  there and holds what was settled while planning: read it, do not repeat it. No other line of that file changes.
- No screen, no browser test, no new package beyond what this brief names, no limit raised, no test loosened. Use code of
  the repository before writing your own (builder rules 14 and 15); the report says what was reused.

## Interfaces

- Writes the command of TLFCS13 as the usage above gives it, and names `finder.catalogue.activate` of TLFCS15. Nothing consumes this step.

## Commands

First `pg_ctlcluster 16 main start` (already running is fine), then
`pnpm test tools/finder`, `pnpm check:licences`,
`pnpm exec biome check --write <your files>`, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Last, when every file is final, one full verify to its end, in the background, with the container to itself and nothing
edited meanwhile (15 to 25 minutes here):

```sh
mkdir -p .tmp/tlfc; cat > .tmp/tlfc/verify.sh <<'SH'
L=.tmp/tlfc/verify-$1.log; s=$(date +%s); pnpm verify > $L 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tlfc/verify.sh TLFCS16 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tlfc/verify-TLFCS16.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tlfc/verify-TLFCS16.log
```

Repeat the last line until `VERIFY-END` shows (delete the log before a new run). Only after `VERIFY-END exit 0` the report
gets the line `Verify: exit 0`, alone on its line; the next line gives the seconds. The gate refuses a log that is older than a
changed file outside `autobuild/` and `docs/`: edit after the run means run again. A red test outside this step: write it
to the report (file, test, that it passes alone) and run the full verify again; never close on a red run, never touch that
test.

## Done when

- `workflow.test.ts` passes (it alone proves this workflow: the check `ci-workflow` reads only `ci.yml`), and breaking each of its rules by hand once made it fail (say so in the report)
- the guard step's shell text, run locally with no variable set, prints the missing names and ends 0; the report shows it. The workflow itself is not started
- `pnpm check:licences` passes, and each licence file equals its source (hash in the report)
- docs/HUMAN_TODO.md has the section with commands that exist, and no key or address of a real bucket
- the three phases exit 0, the full verify ran, the report has `Verify: exit 0`

## For the reviewer

You did not see the work. Look for a way that an input of the workflow runs as a command, a secret reaches the log, or the run does something without the bucket. Compare the credits with the two licences: what must be kept with the data?
If you changed a file, run the step's tests and the three `--only` phases again; the full verify is run again by TLFCS17
(this replaces "keep pnpm verify passing" of your prompt).

## Out of scope

- A public page, a staff page, activating, running the workflow.
