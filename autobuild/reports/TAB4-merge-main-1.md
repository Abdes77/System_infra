# TAB4: merge of `main` at 6e466b920fdc1dc38af4974ce4b86b0b4cae14ca

Merge base 44bf6a0d1 (the merge of TAB2, autobuild/reports/TAB4-merge-TAB2.md); our side f360ae568. TAB2 is closed in this `main` (autobuild/archive/TAB2). Every count below is `main`'s plus what our side added since the base.

## Conflicts and what was kept

Both sides everywhere, main's lines first.

| File | Kept |
| --- | --- |
| docs/ARCHITECTURE.md | main's two rows `payments_read` and `payments_write`; the rows `tests_read` and `tests_write` with our `proposals.list` and `proposals.decide` |
| docs/DECISIONS.md | main's sections whole, our section last, with the line of this merge |
| docs/KPI_LOG.md | main's rows, then our six |
| packages/db/test/tenant-tables.test.ts | `keep` 73 in all (main 72, ours 1) and 68 without the feed and the payments (main 67, ours 1), in assertions and titles; TAB4 last in the list of tracks; `restore` 65, `transient` nine, `guard` seven are main's |
| packages/server-admin/test/fleet/alert-rules.test.ts | 16 units (main 14, ours 2) |
| packages/server-admin/test/lifecycle/alert-rules.test.ts | 26 units (main 24, ours 2); the comment names the rules of all tracks |
| packages/server/src/ai/tasks.ts, packages/server/test/ai/tasks.test.ts | `intake.extract`, then `experiments.propose`, in the list and in the settings |
| packages/server/test/ai-eval/cli.ts | the imports of both; main's new `intake.extract` branches and ours of `experiments.propose` stand side by side in `runEval` |

autobuild/{plan,state}.json, SPEC.md and PLAN_REVIEW.md are ours, autobuild/kpi.json is main's. `pnpm install` changed nothing in pnpm-lock.yaml. `pnpm contract:record` said `nothing to record`: this branch changed no frozen file, so there is no record line. Migrations: ours are 4330 to 4333; no number of 4330 to 4399 is in `main`, and no number is there twice.

## Silent collisions

Looked for in the 31 files outside autobuild that both sides changed. None was found that git had merged into something wrong:

- The totals of the alert rules differ on both sides (14 and 15; 24 and 22), so git reported them; the rules themselves merged without a conflict and all stand, `ads_wrong_account` last.
- packages/server-admin/src/lifecycle/export-columns.ts, packages/server/test/export/export-secrets.test.ts, packages/server/test/ai/model-callers.test.ts, packages/server-admin/test/{gate/gate,overrides/no-record-data,tenant-access/logged}.test.ts, packages/api-contract-admin/test/contract.test.ts: main's entries and ours are both there, with no count that both sides raised.
- New guards of main: `assistant-actions` (rules of the assistant for the procedures of the workspace API and for the jobs that react) asks nothing of us: this track has staff procedures and no tenant job. `RETAINED_ON_DELETION` and the replay hooks of a restore ask nothing either: `experiment_proposals` is `keep`, holds no evidence that outlives a deletion, and goes with the tenant.

Merged by hand:

- packages/db/test/tenant-tables.test.ts: the exact counts of the restore manifest.
- docs/ARCHITECTURE.md: the table logged.test.ts compares the places with that open a tenant.

Merged by git, of isolation, permission or guard code, and read afterwards: packages/server-admin/test/tenant-access/logged.test.ts, packages/server-admin/test/gate/gate.test.ts, packages/server-admin/test/overrides/no-record-data.test.ts, packages/server-admin/src/audit.ts, packages/server-admin/src/lifecycle/export-columns.ts, packages/api-contract-admin/src/contract.ts, packages/db/src/tenant-tables.ts, packages/db/test/client-role.extras.json, packages/server/test/export/export-secrets.test.ts, packages/server/test/ai/model-callers.test.ts.
