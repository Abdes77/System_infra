# TS10A notes for the merge of main and the closing

Written at the pause of 22 December 2026 (16:40 UTC). The owner resumed chain A the same day
(order 9 on the board, 18:55 UTC). Landing order: TINB2, TS6A, then TS10A; main is merged only
when the chain session says it is this track's turn. This file goes into the archive at closing.

## Where the track is

- 14 of 17 steps are done, each built, gated and reviewed: S00 to S08, S12 to S16.
- **TS10AS09 (isolation hardening), attempt 1, is built and its gate passed** (commit ae798167).
  **Its review is not finished**: review try 1, no review report. The step is not done.
- Left after it: TS10AS10 (acceptance), TS10AS11 (documents), then closing (CHAIN.md, step 6).

## The patch

`autobuild/failed/TS10AS09-paused.wip.patch`, applies on commit ae798167. It is the edits of the
interrupted reviewer, unfinished review work and not an accepted result:

- `packages/server/test/isolation/record-type-moves.test.ts`: the one loose refusal `DENIED` is
  split in two (`rowSecurity(table)` and `NO_PRIVILEGE`), because both refusals are SQLSTATE
  42501 and a missing grant could pass for row security. Stricter, nothing loosened.
- `docs/THREAT_MODEL.md`: two sentences made exact (what SQL run as `erp_client` can read of a
  tenant's moves; what of a plan's data becomes a name).

## Measured on ae798167 plus the patch (22 December, do not run again for this review)

- `pnpm verify`: exit 0, 35,406 tests passed, but **1,128.8 s, over the 1,000 s limit**. The same
  step took 801.5 s on 18 December. The step's own test file takes 2.8 s, so it is not the cause;
  the reviewer was still looking into it (machine restarted that day; slowest files:
  `index-plan` 70 s, `prune-test-tenants` 57 s, `matrix/scopes` 53 s).
- `pnpm test .../record-type-moves.test.ts packages/db/test/generated`: exit 0, 147 tests.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks in 1,697 cases, 75 of 75 tables, 149 of 149 procedures,
  35 of 35 jobs. `node tools/kpi/validate.mjs --pass K1`: exit 0.
- **Not measured with the patch:** `pnpm kpi:k1:selftest` was stopped part way (about 15 minutes
  in all). It passed in the step's gate, without the patch.
- Vitest prints "close timed out" at the end of runs; the exit code is not affected. The reviewer
  had begun to check whether this step causes it; no result. TS10AS14's builder saw it before.

## Merge of main: asked for by the chain session, not started

The chain session asked on 22 December: merge `origin/main` once, drop repairs main already has,
plan the gates of the remaining steps as `autobuild/CHAIN_C.md` difference 8, use ids that carry
the track id, and send it "ready" with a `Deploy:` line at closing (it merges, not this track).
Nothing was merged. A dry run (`git merge-tree`) of ae798167 with main 6befe96f has 22 conflicts,
none settled yet: `autobuild/kpi.json`, `docs/DECISIONS.md`, `docs/contracts/tenancy.md`,
`package.json`, `packages/config/src/{resolve.ts,server/loader.ts}`,
`packages/db/src/{contract,env,index,migrate,platform-api,testing}.ts`,
`packages/db/test/{client-role.extras.json,tenant-rows.ts,tenant-tables.test.ts,write-path/exports.test.ts}`,
`packages/server-admin/src/restore/outside.ts`,
`packages/server/test/{isolation-inputs/platform-api.ts,isolation/client-functions.test.ts,isolation/world.ts}`,
`tools/contract-frozen.json`, `tools/tenant-restore/test/cli.test.ts`.

Overlaps with main's repairs:

| This track | On main (6befe96f) | Proposal, not decided |
| --- | --- | --- |
| TS10AS13, `cli.test.ts`: the capture case uses its own scratch database | 2e0e3d81: the same case takes the capture again on `source_failed`, at most three times | Both answer the same race. The chain's rule is to drop ours; ours removes the race without a retry. Settle it at the merge |
| TS10AS00, `implies.test.ts`: `evaluator()` checks a rule once | 8f6ae7f1: the file runs alone; the repeated `checkExpr` is left as a finding | Not the same repair: ours closes that finding. Keep both |
| TS10AS15, `config.resolved` pages name no hidden field | not on main; 08cd4e27 (preview, configuration.md 8.3) rewrote the same `resolve.ts` and `loader.ts` | Keep ours. Permissions code on both sides: the merged result needs an independent review |
| TS10AS16, a tenant-scoped drain claims only its tenants' jobs | not on main; `queue.ts` changed there by T11D and T11E, `tenant-drain.test.ts` runs alone | Keep ours, take both sides |
| `resolver.test.ts` failing on "999" (seen in TS10AS16's gate) | repaired by 2e0e3d81 | Nothing to do |

Migration numbers 3300 and 3301 are free on main. Track TS6A also edits `migrate.ts`, `env.ts`
and `tools/db/lib.mjs`.

## To carry into the closing report (written nowhere else)

- For TS10B: an app role can still change `kind` or `text_class` of a column row that is already
  `added` or `live` (review of TS10AS03).
- For TS10B: the phase's update of the platform row does not check whether the row changed since
  it was read, so `ddl_pending` can be wrong until the next report or run (review of TS10AS06).
- For the owner: since TS10AS15, a role that may not read a field a block needs loses the whole
  block. In the CRM the viewer loses the deals board and its menu item, because the board's sum
  names the hidden amount. Keeping the board without the sum needs the block settings schemas on
  the server.
- `packages/server/test/connectors/call.test.ts` hit a database deadlock once (18 December,
  TS10AS12); already in main's FINDINGS (T07D close).
- `cli.test.ts`: the `beforeAll` capture still reads the shared database, with its older retry; it
  failed 2 of 3 times under an artificial, much heavier load (TS10AS13).
- `autobuild/TS10A_FABLE_OWED.md`: TS10AS11 fills in the commits; at closing it moves to
  `autobuild/archive/TS10A/FABLE_OWED.md`.

## Exact next steps, once the owner says resume

1. `pg_ctlcluster 16 main start`, `git pull --no-rebase`, and read the chain session's latest rules.
2. `git apply autobuild/failed/TS10AS09-paused.wip.patch`
3. `node autobuild/ab.mjs resume && node autobuild/ab.mjs next`: it prints the review of TS10AS09
   again. Start one fresh reviewer with it; it finds the edits in the tree, runs the selftest and
   writes `autobuild/reports/TS10AS09.review.md`.
4. `node autobuild/ab.mjs pause merge of main`, then the gate; then the merge of main (above), the
   new gates for TS10AS10 and TS10AS11 by `replan`, `resume`, `next`.
5. Enable the check-in `trig_01QEbNoF7AvBhJZKWtV5zFhA` again and delete this file.
