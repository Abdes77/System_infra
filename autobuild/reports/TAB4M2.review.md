# TAB4M2: independent review

No changes needed. No file of the step was changed. Two low points are recorded below; neither is in the code of this step.

## Found

1. **Low, report only. `Merged by hand:` leaves out one file of the first merge.** packages/db/test/tenant-rows.ts was a conflict of c4d5f577a and was joined by hand. It holds the row factories that the isolation tests use (packages/server/test/isolation/{tables,registry,world}.ts, packages/db/test/contract/sql-isolation.test.ts), so it belongs in the list; autobuild/reports/TAB4-merge-TAB2.md leaves it out there too. It does stand in `Merged files:` of both reports. Read against both parents: the merge is main's file plus our factory `experiment_proposals`, with no line of either side missing. The builder's report was not changed, because a reviewer writes only this file.
2. **Low, for the track session before TAB4S05c. A tenant whose trial offer switches off `experiments.core` is still asked for.** This is the builder's own finding ("read in the code, not tried"). I confirmed it by reading, not by running it: `platform_api.tenant_runtime` (migration 0121) knows no trial, and the offer's features are taken away only in `applyTrial` (packages/server/src/middleware/allowance.ts) and `jobFeatures` (packages/jobs/src/account.ts). `tenantNow` uses neither. Such an account is open, so it is outside the rule this brief gives. `jobFeatures` with `billing_state` in `tenantNow` would settle it. The brief of TAB4S05c does not mention it. It stands under `Findings:` of the step's report, not under `Plan changes needed:`.

## The questions of the brief

**Was a line of either side lost? No.**
- I worked out both merges again with `git merge-tree` and compared each result with the commit. The conflicts are the 23 and 9 files the report names.
- A script of my own counted, for the 32 and 31 files outside autobuild that both sides changed, every line a side had added since the merge base. What is missing from a merge is counts and titles that were added up, comments and lists that were joined or wrapped anew, and the loop in packages/server/test/isolation/experiments.test.ts that now plants the rows of both tables.
- Files that only one side changed are equal to that side, except docs/ARCHITECTURE.md and packages/server-admin/src/lifecycle/export-columns.ts in the first merge. The merge report names both, with the reason.
- Read as diffs to main's parent, first merge: logged.test.ts, permissions.test.ts, isolation/experiments.test.ts, walk.ts, tenant-store.ts, index.ts of packages/server/src/experiments, export-columns.ts, audit.ts, tenant-tables.ts, client-role.extras.json, tenant-rows.ts. Second merge: ARCHITECTURE.md, tenant-tables.test.ts, tasks.ts, cli.ts. No case, entry or guard was dropped or loosened.

**Is `Merged by hand:` complete for both?** For 631c1fa58 yes. For c4d5f577a all but the file of point 1.

**Is the evidence in `Condition:` true? Yes.**
- 44bf6a0d1 is an ancestor of `origin/main`; f16dd8a2f is an ancestor of 6e466b920.
- All 14 steps of TAB2 with a planned review are `applied` in its archived state, and each has its review file.
- I read autobuild/archive/TAB2/reports/TAB2-merge-repairs.review.md. It names f16dd8a2f, passes with three low findings, and says that the baseline is repaired, with 200 random cases that answer the same before and after the deletions. The first review (TAB2-merge-main.review.md, finding 1) is the one that asked for it.
- `Frozen: none` is right: our side changed no frozen file before either merge, and the frozen files at HEAD equal those of 6e466b920.

**Is there a way to a question for a tenant whose account is not open? None found.**
- packages/server-admin/src/experiments/propose/runner.ts, `askTenant`: the account is asked before entering and choosing, and again by `routeNow` right before the row is begun and the dollar reserved. `mayGoOn` asks it before an answer is kept and before a written one goes on.
- propose/tenants.ts reads the runtime and the stage anew each time and keeps nothing. A stage that cannot be read throws, so it never counts as open.
- What stays open is the moment between the last `routeNow` and `begin`, as for the feature and the switch.

**Does anything it owes or ends stop? No.** `tidy` runs before the account is asked, in every stage. An answer that comes back is saved as `off` with its true cost.

**Do the tests see the fault? Yes.** I took each condition out and put it back: without the one in `routeNow` 4 cases fail (`restricted` and `shut`, while the figures are read and while the model is held), without the one in `askTenant` 1 fails (`shut: its lost question is closed …`). This is what the builder reports for attempt 1. Each case first asserts what `billing_stage` says.

**The signatures** the brief quotes were compared by reading, and none differs. Between 15774e4fd and 6e466b920 only the comment of tenant-tick.ts changed in those folders.

**The full verify:** .tmp/tab4/verify-TAB4M2.log ends with exit 0 in 5148 s, and `verified` says it saw exactly this code. The builder's remark holds: that is 252 s below the limit, which the track session should settle before the next full run.

## Commands

| Command | Result |
| --- | --- |
| `node autobuild/steps/tab4-checks.mjs needs TAB2` | exit 0 |
| `pnpm db:migrate`, `--target test`, `--target split` | `ok, 0 file(s) applied` each |
| `node autobuild/steps/tab4-checks.mjs tests packages/server/test/experiments packages/server-admin/test/experiments packages/db/test packages/experiment-rules` | exit 0, 6447 tests passed |
| `pnpm kpi:k1 --gate` | exit 0, 0 leaks, 4563 cases, 0 failed |
| `node tools/checks/frozen.mjs --reviewed` | 54 frozen files match and are reviewed |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| `node autobuild/steps/tab4-checks.mjs verified TAB4M2`, `… report TAB4M2 …` | exit 0 each |

Not run: the full `pnpm verify` (TAB4-common.md, "For every reviewer").
