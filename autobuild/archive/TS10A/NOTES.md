# TS10A notes for the merge of main and the closing

Written at the pause of 22 December 2026 (16:40 UTC). The owner resumed chain A the same day
(order 9 on the board, 18:55 UTC). Landing order: TINB2, TS6A, then TS10A; main is merged only
when the chain session says it is this track's turn. This file goes into the archive at closing.

## Where the track is (22 December 2026, 21:00 UTC)

- 15 of 17 steps are done. TS10AS09 closed after two review tries: the first gate stopped on time
  only (1,000 s), the second passed with `pnpm verify` in 894.7 s. The patch of the pause is in the tree.
- The run is paused on purpose (`ab.mjs pause`): TS10AS10 (acceptance) and TS10AS11 (documents) come
  after the merge of main, and their gates are planned again at that point.
- The second review try changed product code: `packages/db/src/generated/apply.ts`, one tenant's
  malformed `last_error` stopped the phase for the tenants after it. The independent review of the
  merge also reads that change.
- Local machine only, nothing in the repository: `erp_test` had grown to 2 GB and is compacted
  before a gate (`vacuumdb --full --analyze -q erp_test`, 6 s); the throwaway Postgres runs with
  `fsync`, `synchronous_commit` and `full_page_writes` off and 512 MB of shared buffers, as T11A and
  T15V recorded for theirs.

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
- (Closed on 23 December 2026 by TS10AS20: the viewer keeps the deals board, without its sum.)
  For the owner: since TS10AS15, a role that may not read a field a block needs loses the whole
  block. In the CRM the viewer loses the deals board and its menu item, because the board's sum
  names the hidden amount. Keeping the board without the sum needs the block settings schemas on
  the server.
- `packages/server/test/connectors/call.test.ts` hit a database deadlock once (18 December,
  TS10AS12); already in main's FINDINGS (T07D close).
- `cli.test.ts`: the `beforeAll` capture still reads the shared database, with its older retry; it
  failed 2 of 3 times under an artificial, much heavier load (TS10AS13).
- `autobuild/TS10A_FABLE_OWED.md`: TS10AS11 fills in the commits; at closing it moves to
  `autobuild/archive/TS10A/FABLE_OWED.md`.

## Next steps

1. Wait for the chain session to say it is this track's turn (order 9: TINB2, TS6A, then TS10A).
2. Merge `origin/main` once (one opus agent resolves it, by the table above), then an independent
   review of the merged permissions and isolation code (`resolve.ts`, `loader.ts`, `queue.ts`,
   `apply.ts`, the isolation tests) by an agent that did not see the work.
3. Replan TS10AS10 and TS10AS11: gates as `autobuild/CHAIN_C.md` difference 8, K3 compared with
   main without the track (second parent of the merge). Then `resume` and `next`.
4. Closing: CHAIN.md step 6, and orders 12 and 13 of the board: move no document outside the
   track; delete `autobuild/specs/TS10A/` once the archive holds the final spec and point links to
   it at the archive; archive no patch of a failed attempt (delete `failed/TS10AS09-paused.wip.patch`
   and `failed/TS10AS12.patch`, both are in the code) unless `docs/HUMAN_TODO.md` names it; keep
   briefs, reports and state files. Tell the chain session "ready" with a `Deploy:` line.
