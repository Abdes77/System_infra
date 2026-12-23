# TS7CS05b · Standbys in `pnpm db:versions`, the release and the hourly workflow

**Needs TS6A, TS6B and TS7A merged here, main with TS10A, and TS7CS05c** (`node autobuild/steps/ts7c-checks.mjs ready all`; when it fails, write `STATUS: BLOCKED` with that one reason and change nothing).

The names of TS6B below come from its brief `TS6BS08` (autobuild/archive/TS6B/steps/), corrected by TS7CS02b; the merged code wins.

## Outcome

`pnpm db:versions` lists each standby with its own status, and the release in CI migrates every standby and every database with one command and then waits for the gate (Q31.32; design 2.4, 2.13). The hourly workflow does the same for the generated migrations.

**The hole in the hourly workflow.** `.github/workflows/generated-migrations.yml` (TS10A) runs `pnpm db:migrate --generated` every hour with the migrator's secret only. It never sees `STANDBY_URLS`, so the refusal of `db:migrate` cannot stop it: once a standby is configured it would make tables on the primary alone. Since TS7CS05c the command itself makes them on the standby first; what is missing is that it can see the standbys.

**The interim this step replaces.** TS7A's check wanted `pnpm standby:migrate`, TS6B's `pnpm db:migrate --all`; the chains agreed that TS6B lands with: job `migrate` runs `pnpm standby:migrate --all` (it passes `--all` through while no standby is set, and refuses when `STANDBY_URLS` is set and registry rows exist), then `pnpm db:versions --gate`, and one rule in `ci-workflow.mjs` requires exactly that. TS7CS02b wrote here what was really merged.
Whatever it is, the end state below is the same; when the merge brought something else, get there from that and say so under `Deviations:`.

## Read

- autobuild/steps/TS7C-common.md; packages/db/src/versions.ts, tools/db/versions.mjs, packages/db/src/migrate-targets.ts (TS7CS05a); packages/db/test/migrate/versions.slow.test.ts lines 1 to 80
- .github/workflows/ci.yml job `migrate`; tools/checks/ci-workflow.mjs (its part on `migrate`), tools/checks/test/ci-workflow/ci-workflow.test.ts, the folders `tools/checks/fixtures/ci-workflow/migrate-*`; tools/checks/claude-md.mjs line 32
- .github/workflows/generated-migrations.yml, the second half of tools/checks/ci-workflow.mjs (from `generatedFile`), the 16 folders `tools/checks/fixtures/ci-workflow/generated-*` and their part of the test (from line 257)

## Owns

- packages/db/src/versions.ts, tools/db/versions.mjs, packages/db/test/migrate/standby-versions.slow.test.ts (new)
- .github/workflows/ci.yml (job `migrate` and its comment), .github/workflows/generated-migrations.yml (the `env` of the step that runs the phase, and the comments), tools/checks/ci-workflow.mjs, tools/checks/fixtures/ci-workflow/**, tools/checks/test/ci-workflow/ci-workflow.test.ts; docs/DECISIONS.md (new lines at the end)

## Interfaces

- `databaseVersions`: a standby is an entry of its own, `id` of its primary and `standbyOf`; the command prints `<id> standby kind=… status=…` before its primary's line, `--json` has the field. `status` as for a primary.
- `--gate`: a standby that `is` one (state `copying`, `streaming`, `disabled`) counts like a primary; for an unreachable one the line names the two ways out (`pnpm standby:cleanup --registry --retire`, or the switch-over). A `switched` side is listed as `switched` and never holds the gate; the same for environment pairs (TS7CS05a). A database without a standby changes nothing here.
- The platform database with its region gone: the side rule of TS7CS03, at most 5 seconds for a side that does not answer; no command hangs on it.
- CI, job `migrate`: `pnpm db:migrate --all`, then `pnpm db:versions --gate`, with `STANDBY_URLS`, `STANDBY_REPLICATOR_URLS`, `STANDBY_SOURCE_URLS` and `DATABASE_SECRET_KEYS` from the secrets, all empty today. `ci-workflow.mjs` requires exactly these two commands in this order and the four lines, and still refuses `pnpm db:migrate` without `--all` and a job that runs only `pnpm standby:migrate`. No rule is dropped: each rule of TS7A and TS6B on this job, the interim's included, keeps a fixture that fails for exactly its reason; each other fixture gets the new job, its `expect.txt` stays.
- **The hourly workflow:** the step "Run the generated migrations" keeps its command `pnpm db:migrate --generated` and its two migrator lines and gets the same four lines as job `migrate`, in its own `env`: not at the top, not on the job, not in the gate step (which decides by the migrator's secret alone) and not in the installation. Everything else of the file stays, its group and its 15 minutes included.
- **Its check** (`ci-workflow.mjs`, the part TS10A wrote). New rules, each with a fixture that fails for exactly its reason:
  1. the step that runs the phase has each of the four lines `<NAME>: ${{ secrets.<NAME> }}` in its own `env` (`generated-without-standby-secret`, and `generated-without-secret-keys` for `DATABASE_SECRET_KEYS`);
  2. the four stand nowhere else: `generated-standby-secret-in-gate` (the gate step) and `generated-standby-secret-outside` (the job's `env`).
  The rule on the names of secrets widens by exactly these four and refuses every other as before; its message goes on containing "only MIGRATOR_PLATFORM_DATABASE_URL is allowed", so no `expect.txt` of the 16 folders changes. No other rule of that part changes. The other `generated-*` fixtures get the new `env` lines, so that each still fails for its own reason alone; the list of names in the test grows by the new folders.
- Without any secret the job behaves as today; the report says, from the workflow text, what it does with no secret, with the migrator's URL only, and with all; and the same for the hourly workflow.

## Tests

`standby-versions.slow.test.ts` (two private clusters, environment pair `main` with the platform in it, registry pair `b`): a standby `ok`, `behind`, `changed`, `unreachable`, each with the gate's exit code and the ids it names; `switched` with its cluster stopped passes the gate, for the environment pair and for `b`, with the old variables and with the new; `--json`; no URL or password in any output. The check's own tests: both real workflows pass, each fixture fails with its one line, and the hourly workflow of main as it was (without the four lines) fails.

## Done when

- `node autobuild/steps/ts7c-checks.mjs tests packages/db/test/migrate/standby-versions.slow.test.ts:8 packages/db/test/migrate/versions.slow.test.ts packages/db/test/migrate/all.slow.test.ts tools/checks/test/ci-workflow/ci-workflow.test.ts` prints ok
- `node autobuild/steps/ts7c-checks.mjs ci` prints ok
- `pnpm db:migrate --all && pnpm db:versions --gate` exits 0
- the report has the line `Verify: exit 0 in <n> s` from one full `pnpm verify`
- docs/DECISIONS.md has lines `- TS7CS05b: ...` for: the CI command that replaces the interim, the gate and a lost, a `switched` standby, the four secrets of the hourly workflow and where they may stand

## Out of scope

The order of the migrations (TS7CS05a), of the generated ones (TS7CS05c), setting a secret (docs/HUMAN_TODO.md). Rule 14: no search.
