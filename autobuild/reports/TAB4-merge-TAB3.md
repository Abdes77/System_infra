# TAB4: merge of TAB3 at 3a8c164740f72bb15e0e3f89eca03b853967be36

Merge base 6e466b920 (`main` with TAB2 closed); our side 38dd304df. The head holds `main` 2efc83bb8f. TAB3 is not in `main` yet; all its building steps are reviewed (order 1298 names this head as finished; the evidence is in autobuild/archive/TAB3). Every count below was counted anew: theirs plus what our side added since the base. The numbers of autobuild/steps/TAB4-session.md, list 3 (74 and 69; 23; 33) were counted on an older head and are not used.

## Conflicts and what was kept

23 files. Both sides everywhere; of a sorted list the sorted order.

| File | Kept |
| --- | --- |
| docs/ARCHITECTURE.md | the rows `tests_read` (theirs `applies.list`; ours `results`, `proposals.list`) and `tests_write` (theirs `decide`, `undo`; ours `proposals.decide`) |
| docs/DECISIONS.md | their sections whole, our section whole and last, with the line of this merge |
| docs/KPI_LOG.md | their rows, then our six |
| packages/api-contract-admin/src/contract.ts | ours: results, proposals and the AI settings; theirs: kinds, limits, applies. Git had laid the ends of two procedures over each other; each is whole again |
| packages/api-contract-admin/src/index.ts | the types and schemas of both |
| packages/api-contract-admin/test/contract.test.ts | 23 procedures: 12 read, 10 manage, 1 limits, in the list and in the title |
| packages/db/test/experiments-functions.test.ts | the platform tables of both |
| packages/db/test/tenant-tables.test.ts | `keep` 83 in all (theirs 82, ours 1) and 78 without the feed and the payments (theirs 77, ours 1), in assertions and titles; TAB4 last in the list of tracks; `restore` 68, `transient` nine, `guard` seven are theirs |
| packages/server-admin/src/audit.ts | the reads of both |
| packages/server-admin/src/experiments/index.ts | `policy.ts` of theirs, then `propose/choose.ts` and `propose/runner.ts` of ours |
| packages/server-admin/src/fleet/alert-rules.ts | the seven rules of TAB3, our two, the two of the advertising money, `ads_wrong_account` last |
| packages/server-admin/src/procedures/experiments.ts | `lookInto` with its fourth argument (theirs) and `export` (ours) |
| packages/server-admin/src/procedures/index.ts | the handlers of both |
| packages/server-admin/test/experiments/permissions.test.ts | their lists `LOOKS`, `READS`, `MOVES`, `LIMITS`; our `results` is one of the looks, our `AI_READS` and `AI_MOVES` are refused with the others; 23 procedures in two titles |
| packages/server-admin/test/export-delete/export-delete.test.ts | the case of ours, then the three of theirs |
| packages/server-admin/test/fleet/alert-rules.test.ts | 26 units (theirs 24, ours 2); the open alerts of both tracks' rules are left out of the exact list |
| packages/server-admin/test/gate/gate.test.ts, test/overrides/no-record-data.test.ts | the procedures of both |
| packages/server-admin/test/lifecycle/alert-rules.test.ts | 37 units (theirs 35, ours 2); the comment names the rules of all tracks |
| packages/server-admin/test/tenant-access/logged.test.ts | the procedures of both in the two reasons and in the list of calls; 10 looks and moves tried without a log row (theirs 8, ours 7, 5 of them the same); the files that open no tenant are those of both |
| packages/server/src/experiments/index.ts, packages/server/test/experiments/kinds.test.ts | the exports of both |
| packages/server/test/isolation/experiments.test.ts | see below |

autobuild/{plan,state}.json, SPEC.md and PLAN_REVIEW.md are ours, autobuild/kpi.json is theirs. pnpm-lock.yaml was no conflict and `pnpm install` left it as it is. `pnpm contract:record` said `nothing to record`: this branch changed no frozen file, and the merge lines of `main` and TAB3 are in their sections. Migrations: ours are 4330 to 4333; TAB3 has 4320 to 4329 and 4380; no number is there twice.

## Silent collisions

Looked for in the 41 files outside autobuild that both sides changed. For each, every line was counted in the base, in both parents and in the merged file; what differs from "both changes" is only the lines the table above names. Found:

- packages/server/test/isolation/experiments.test.ts: both sides had raised the number of the tenant's test tables from four to five, each for a table of its own. Together there are **six** (`experiments`, its units, events, totals, applies, proposals). The title said "five tables" without a conflict and was wrong; the assertion stood inside a conflict with the same number on both sides. Both say six now.
- packages/server/src/experiments/propose/prompt.ts (ours alone) took `FactValue` and `LimitSpec` from kinds.ts, which TAB3 moved to `@erp/experiment-rules`: found by the typecheck, the import is changed.
- packages/server-admin/test/experiments/propose/first-test.test.ts (ours alone) used `passGatesForTests` and tick-context.ts, which TAB3 took away: there is no way round a gate any more. Its kinds pass the real gate (a limit for each act, version `a` is what is in use). It is changed as TAB3 changed whole-path.test.ts and baseline.test.ts: `jobContext`, the figures step alone, and `forecastAhead` before the start of a platform test. No assertion changed.
- `lookInto` has a fourth argument with `tests_read` as its default: our two calls are reads and stay as they are.

- packages/server/test/isolation/experiments-guard.test.ts (theirs alone), attack 30, names every `experiment*` table a restore keeps: `experiment_proposals` of ours was missing. Found by the tests, see the repairs.
- packages/server/src/automations/exceptions.json (theirs alone) lists every file that asks a model: ours, propose/ask.ts, was missing. Found by the check `automations-registered`, see the repairs.

No collision in packages/server-admin/src/lifecycle/export-columns.ts, packages/db/src/tenant-tables.ts, packages/db/test/{client-role.extras.json,tenant-rows.ts,experiments-tables.test.ts}, packages/server/test/export/export-secrets.test.ts, packages/server-admin/src/fleet/locales/en.json, the feature keys and the names of the fleet's parts. In kinds.ts `Proposer` is ours and the rest theirs.

Merged by hand:

- packages/server-admin/src/procedures/experiments.ts (`lookInto`, which opens a tenant for staff)
- packages/server-admin/src/procedures/index.ts
- packages/server-admin/src/audit.ts (the procedures that change nothing)
- packages/api-contract-admin/src/contract.ts (the permission of each procedure)
- packages/api-contract-admin/test/contract.test.ts
- packages/server-admin/test/experiments/permissions.test.ts
- packages/server-admin/test/gate/gate.test.ts
- packages/server-admin/test/overrides/no-record-data.test.ts
- packages/server-admin/test/tenant-access/logged.test.ts
- packages/server-admin/test/export-delete/export-delete.test.ts
- packages/server/test/isolation/experiments.test.ts
- packages/db/test/tenant-tables.test.ts
- packages/db/test/experiments-functions.test.ts
- docs/ARCHITECTURE.md (the table logged.test.ts compares the places with that open a tenant)
- packages/server/test/isolation/experiments-guard.test.ts (after the merge commit, in ae4cfa7d59)
- packages/server/src/automations/exceptions.json (the list of a guard; after the merge commit, in ae4cfa7d59)

Merged by git, of isolation, permission or guard code, and read afterwards:

- packages/server-admin/src/lifecycle/export-columns.ts
- packages/db/src/tenant-tables.ts
- packages/db/test/client-role.extras.json
- packages/db/test/tenant-rows.ts
- packages/db/test/experiments-tables.test.ts
- packages/server/src/experiments/kinds.ts
- packages/server/src/experiments/tenant-store.ts (`mustBeAllowed`)
- packages/server/test/export/export-secrets.test.ts

## After the merge commit

Repairs, all in lists both tracks share or made for new files to join; no assertion is weaker:

- packages/server/src/automations/exceptions.json: a line with its reason for packages/server/src/experiments/propose/ask.ts, which asks a model. It is an exception and not a registered automation: what it writes is a version for a test, and the test engine judges each one. A reviewer should read this reason.
- packages/server/test/isolation/experiments-guard.test.ts (isolation, changed by hand): `experiment_proposals` in the exact list of attack 30. The case shows that the table is none of those a restore replaces, by its kind alone (`keep`); it plants no row of a proposal, so that one outlives a restore is not seen there.

Results on the merge commit ace4942e0c with these two repairs, except where a line says before:

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm db:migrate`, `--target test`, `--target split` | 0, 0, 0 | 503 files applied on the first run, 0 on the second |
| `node tools/verify.mjs --only typecheck` | 0 | |
| `node tools/verify.mjs --only lint` | 0 | |
| `node tools/verify.mjs --only check` | 0 | before the repair 1: `automations-registered` alone |
| `node tools/checks/frozen.mjs --reviewed` | 0 | 54 files |
| `pnpm test packages/db packages/experiment-rules packages/api-contract-admin tools/checks` | 0 | 282 files, 6959 tests |
| `pnpm test packages/server/test/{experiments,isolation,export}` | 1 | before the repair: 119 of 120 files, 5973 of 5974 tests; attack 30 red |
| `pnpm test packages/server/test/isolation/experiments-guard.test.ts` | 0 | after the repair: 40 tests |
| `pnpm test packages/server/test/{ai,ai-eval,automations}` | 0 | 49 files, 1628 tests |
| `pnpm test packages/server-admin/test/{experiments,fleet}` | 0 | 73 files, 1977 tests |
| `pnpm test packages/server-admin/test` without those two folders | 1 | 275 files passed, 1 failed, 3 skipped; 4986 tests passed, 3 failed, 8 skipped. The 3 are lifecycle/archive.test.ts, red everywhere from 22:00 to 24:00 UTC (the clock in the test) |
| `pnpm test packages/server-admin/test/lifecycle/archive.test.ts` after 00:00 UTC | 0 | 1 file, 18 tests (00:01 UTC, 1 January 2027) |
| `pnpm test packages/blocks-staff packages/i18n packages/experiments apps/admin packages/server-admin/test/experiments/propose` | 0 | 86 files, 2521 tests |

Not run: the other packages' tests, the browser suites, the live tests.

Findings: none in TAB3 or `main`.
