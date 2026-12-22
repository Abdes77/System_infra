# TS6A is paused (22 December 2026, 16:45 UTC, by the owner's order)

The order came through session_016VpDmnaWtSiqbzQitK2wtr: "pause all the sessions for now until I
coordinate the work between the 3 accounts". Nothing starts until the owner says to resume. The
check-in (`trig_01GEmooSeNtKv1ofAj7M6RpH`) was switched off by that session and stays off.

## Where the track is

13 of 15 steps are done, reviewed and pushed: TS6AS01 to TS6AS11 (04 as 04a and 04b, 05a added, 07
replaced by 07a). Left: **TS6AS12** (acceptance, attempt 2 of 4, no agent running, not finished),
**TS6AS13** (documents), then the closing of `autobuild/CHAIN.md` step 6. No pull request is open.

- TS6AS12 attempt 1 failed its gate only on `test:split` (below). Attempt 2 was cut off by the
  weekly limit on 18 December and wrote no report. The files both attempts wrote are in commit
  0d4922f0 (`autobuild: taken over`): suites `hosting` and `registry` in `tools/accept/suites.json`,
  the lowered `S09x:check` timeouts, KPI_LOG rows, readings. This is not a finished step.
- `origin/main` (6befe96f) was being merged, once, as the chain session asked on 22 December. The
  merge was aborted for the pause and is **not** on the branch.

## The half-done merge

Patch: `autobuild/failed/TS6A-merge-main-6befe96f-paused.wip.patch`. It applies on a merge of
**exactly** main 6befe96fab74804e31a4403c2c526f53e54653ec into this branch (tested on 0d4922f0;
the commit of this pause adds only files under `autobuild/`):

```
git merge --no-commit --no-ff 6befe96fab74804e31a4403c2c526f53e54653ec
git checkout MERGE_HEAD -- $(git diff --name-only --diff-filter=U)
git apply --index autobuild/failed/TS6A-merge-main-6befe96f-paused.wip.patch
pnpm install
```

This was tried in a fresh worktree and gives back the saved tree exactly. If main has moved, do this
merge first, then merge the newer main on top.

The merge agent was stopped before it wrote a report, and nobody has reviewed its work. How the 30
conflicts were settled:

- `autobuild/kpi.json`, `docs/acceptance/suites.json`: main's version (measure again).
- `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `docs/THREAT_MODEL.md`, `autobuild/FABLE_OWED.md`,
  `.env.example`, `package.json`: both sides kept.
- `tools/accept/suites.json`: main's file plus `hosting` (step TS6AS10, 60 s) and `registry` (step
  TS6AS09, 60 s). This track's other timeout changes (`test:split` 1,100 s, `S09x:check` 100 s) are
  not in it: measure again after the merge, and check the total against the two caps.
- `docs/contracts/tenancy.md`: both sides' clauses; manifest rebuilt with `pnpm contract:record`; the
  merge record line names `autobuild/reports/TS6AmergeMain.review.md`, **which does not exist yet**.
- `ar-XB.json` and `packages/api-contract/openapi/v1.json`: generated again by their scripts.
- `tenant-db.ts`, `migrate.ts`, `env.ts`, `platform-api.ts`, `contract.ts`, `index.ts`, `rpc.ts`,
  `app.ts` and the lists in tests: both sides combined.
- Main brought new callers of a tenant pool. Moved to the registry path (`openTenantPool`,
  `tenantStatement`, `tenantDatabaseIds`): `change-feed.ts`, `dated-parts.ts`, `logs-switch.ts` (its
  list of databases stays environment-only until TS6B), `parts-tick.ts`, `feed/expire-job.ts`. Main's
  own `tenantDatabaseIds` clashed with this track's name and is now `configuredDatabaseIds`.
  `registry.ts` reads single variables by name (main's KL1 rule) instead of scanning the environment.

Results on the merged tree:

| Check | Result |
| --- | --- |
| `node tools/verify.mjs --only typecheck` | ok, before the later edits |
| `node tools/verify.mjs --only lint` | ok, before the last edit of `hosting.test.ts` |
| `pnpm db:setup`; `pnpm db:migrate` for dev, split and multi | ok |
| `node tools/verify.mjs --only check` | failed on `public-api` and `frozen`; both repaired, `frozen` seen ok alone, the whole phase **not run again** |
| `pnpm test` over packages/db, api-contract, the affected server, blocks, runtime and tools/db tests | 6,877 passed, **5 failed**, all in `packages/server/test/isolation/hosting.test.ts` |
| the five failures after the last edit | **not run** |
| `pnpm verify`, `test:split`, K1 to K7, `test:e2e` | **not run** |

The five failures: cases 1 and 3 (twice) because main's `changes.since` refuses `{}` before it reaches
the tenant's database; case 4 timed out at 5 s because main has more procedures; case 5 found an
`active` hosting row after the read procedures. The last edit gives `changes.since` a valid input, calls
the procedures eight at a time and counts main's dated audit and outbox tables.
**Case 5 needs a real answer:** either case 4's calls were still running after its timeout, or a
procedure marked as a read now writes. Case 4 and 5 passed when run together alone, which points to
the first; it is not proven. No assertion may be loosened for it.

Still to do in the merge: the `TS6A merge of main (6befe96f): ...` lines in `docs/DECISIONS.md`, the
report `autobuild/reports/TS6AmergeMain.md`, and an independent review (Opus, high) by an agent that
did not see the work, because the merge touches tenant isolation and a frozen contract.

## Already measured, before the merge (18 December; do not run again for the old code)

- K1 0 of 1,513 failed; K2 12,134 of 12,134; K3 list p95 32.7 ms, total 455.6 ms; K4 0 of 5,109
  failed; K5 4.27 s (was 3.37 s); K6 shell 298.83 kB, navigation p95 37.3 ms; K7 68 of 68.
- KDB1 2 statements per read and 3 per write, 0 more than before; KDB2 24 of 24; KDB10 0 found.
- `pnpm verify` 674 s; `test:e2e` passed (1,952 s); `hosting` 22.7 s; `registry` 16.9 s.
- All of these must be measured once more on the merged code: main moved by about 40 pull requests.

## Open finding: `pnpm test:split` fails now and then

Since TS6AS06 the split run sometimes fails with 5 s or 10 s timeouts in files this track does not
touch, all at the same moment, right after `tools/kpi/test/kpi.test.ts` starts its nested Vitest run.
Before that step none of about 17 full runs did; after it 3 of 5 did, later runs did too, and it
failed twice in a row in the acceptance gate. The files pass alone. **It may be caused by this track**
and has not been explained. Not yet looked at: the nested run's global setup, which now also migrates
target `multi`; the scratch template being rebuilt while the outer run copies it; locks of
`prune-test-tenants` (its new delete on `hosting.tenants`); connections of the new pools. No timeout
may be raised for it.

## For the closing, not written anywhere else yet

- `Deploy:` line: no new variable is needed to start. `DATABASE_SECRET_KEYS` and `TENANT_POOL_MAX`
  are optional; a missing or bad key list fails only the opening of a sealed credential, and none
  exists. Migrations: platform 3000 and 3002, tenant 3001. They must be applied before the new code
  serves, because every tenant transaction calls `hosting.enter`.
- `autobuild/FABLE_OWED.md`: fill in the commits of this track's lines. `autobuild/UI_DEFERRED.md`:
  take the line from `autobuild/reports/TS6AS07a.md`.
- Gaps left on purpose: how the worker (`erp_dispatch`) gets a sealed credential, `queue.ts` and an
  index on `platform.tenants(database_id)` go to TS6C; `records-split.ts` to TS6B; `snapshot.ts` to
  TS6E. TS6D must write `region` together with `database_id`.
- Rules since 22 December (`autobuild/COORDINATION.md`): report "ready" with the `Deploy:` line to the
  chain session, which puts the pull request in the lane; main is merged again only at the head of it.
  `pnpm verify` takes over 1,000 s on main's code on a 4-CPU machine, so the gates of TS6AS12 and
  TS6AS13 need a replan the way `autobuild/CHAIN_C.md` difference 8 says.

## Overlap with other tracks

TS6B, TS6C, TS6D, TS7B and TS7C wait for this one. The merge edits files of the change feed (T06A) and
of the dated log tables (T11A). The board has TS6A claimed by chain A for this session.

## To resume (only on the owner's word)

1. Switch the check-in on again; `pg_ctlcluster 16 main start`; `node autobuild/ab.mjs resume`. Do
   not start the agent it prints before the merge is in.
2. Redo the merge with the four commands above. Then run `pnpm test
   packages/server/test/isolation/hosting.test.ts` first and settle case 5, then the rest of the table,
   the split finding, the DECISIONS lines, the report and the independent review; commit the merge.
3. `node autobuild/ab.mjs next` starts TS6AS12 on the merged code; then TS6AS13 and the closing.
