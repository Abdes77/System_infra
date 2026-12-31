# TAB4: merge of TAB3 at 3a8c164740f72bb15e0e3f89eca03b853967be36

Merge base 6e466b920 (`main` with TAB2 closed); our side 38dd304df. The head holds `main` 2efc83bb8f. TAB3 is not in `main` yet; all its building steps are reviewed (order 1292). Every count below was counted anew: theirs plus what our side added since the base. The numbers of autobuild/steps/TAB4-session.md, list 3 (74 and 69; 23; 33) were counted on an older head and are not used.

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

Merged by git, of isolation, permission or guard code, and read afterwards:

- packages/server-admin/src/lifecycle/export-columns.ts
- packages/db/src/tenant-tables.ts
- packages/db/test/client-role.extras.json
- packages/db/test/tenant-rows.ts
- packages/db/test/experiments-tables.test.ts
- packages/server/src/experiments/kinds.ts
- packages/server/src/experiments/tenant-store.ts (`mustBeAllowed`)
- packages/server/test/export/export-secrets.test.ts
