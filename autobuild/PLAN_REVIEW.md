# Plan review of track TS6D (22 December 2026)

Three critics (opus, high) read the spec, the design, the plan and the briefs; one round. Architecture 15 findings,
step design 14, model and cost 12. The plan went from 23 to 27 steps. "Applied" names where.

## Architecture

| # | Kind | Finding | Result |
| --- | --- | --- | --- |
| A1 | MUST | An unknown commit result at the platform update could serve the tenant from two databases or none | Applied: TS6DS07b, "From `switching` on, only this leads back", with a cut-connection test |
| A2 | MUST | A crash in the window or between switch parts 4, 5 and 6 had no way back | Applied: state table and the marks `sourceMoved`, `queueRebuilt` in TS6DS07b; used by 07a (`not_hosted`), 07c, 08b (`--watch` order), 11c (alert) |
| A3 | MUST | A target no worker serves silently stops background work | Applied: `target_not_served` in 07a and before the window, in 08b where it can be read; runbook line in 16 |
| A4 | MUST | `run --watch` cannot carry out a drain | Applied: 08b, slices, never a wait inside one move, order of a turn, drain warning, two-move test |
| A5 | MUST | A cancel can be lost and an abort is not durable | Applied: 07a (own keys, guarded state changes), 07c (intent first, `runMove` finishes it), 11a, 08b |
| A6 | MUST | Migrator writers are not shut out of the window | Applied: 01b (`move-guard.ts`; `db:online` per step inside its lock; `db:logs`, `db:storage`, `feed:reset`), 07a and 07b hold `erp:online:meta`. Not applied for `jobs:rebuild`: it writes as `erp_client` or `erp_admin` (`packages/jobs/src/rebuild.ts`), which `hosting.enter` checks |
| A7 | MUST | A reschedule during the sweep loses the new notice | Applied: `tenant_move_notice_sent(id, window)` in 01b, 10b; `too_soon` on reschedule in 08b; `notice_missing` in 07b; tenancy §3 row and a DECISIONS line follow it |
| A8 | MUST | The notice would hardly ever state the minutes | Applied: 08b measures before it inserts, `--watch` measures staff's moves, 01b holds a notice back at most an hour |
| A9 | MUST | The throttle cannot see other roles' activity | Applied: `pg_read_all_stats` and `stats_refused` in 03a, a real busy connection in 04, HUMAN_TODO line in 16, named in the Fable review of 14 |
| A10 | MUST | Growing tables fall into `whole` | Applied: 02 names them, adds `parent`, and a case demands a reason for every `whole` table. `inbox_message_parts` also gets `sent_at`, because a part is written after its message |
| A11 | SHOULD | Daily clean-ups turn the window into a second copy | Applied: online pass in 07a, a deleted slice in the measurement (13a) |
| A12 | SHOULD | Audit archiving fails after a move | Applied: new step 11d |
| A13 | SHOULD | One event can run from two queues after the switch | Applied: 07c, `runJob` skips a job with a `ref` on a queue that is not the tenant's |
| A14 | SHOULD | KDB5 did not prove that no answered write is lost | Applied: ledger in 13a |
| A15 | SHOULD | Aborting a move back deletes the old `moved` row | Applied: `stats.targetHostingBefore` in 07a, put back in 07c, tested |

## Step design

| # | Kind | Finding | Result |
| --- | --- | --- | --- |
| S1 | MUST | Nothing stops group 2 from starting before the merge | Applied: pause before the last gate (plan notes), TS6DS10a of kind `integrate`, 01a's first check by four files |
| S2 | MUST | Tests on the shared target `multi` would break other files | Applied: `scratchMulti()` from 07a; 07b, 08b, 09 must use it |
| S3 | MUST | The mail step contradicts itself about extra fields | Applied: 10a, extra fields ignored; the window computed from now |
| S4 | MUST | No step exports the region functions for the staff API | Applied: 09 owns `move-rules.ts`, `index.ts` and the export list |
| S5 | MUST | `max_attempts: 4` builds on Fable | Applied: 2, and the rescue rule in the notes |
| S6 | SHOULD | `whole` for growing tables; `formula_links` has no index by record alone | Applied: 02 (lookup bound to the field ids of `computed_fields`). `inbox_message_parts` gets no `open` condition: its only states are `sent` and `failed`, and a written part does not change |
| S7 | SHOULD | The `db:online` refusal could turn other tests red | Applied with another remedy: the critic's case does not occur as described, because `online.test.ts` runs with its own bookkeeping schema; the refusal and the lock belong to schema `meta`, and the refusal is tested in a scratch platform (01b) |
| S8 | SHOULD | Planting `replica_refused` by a revoke breaks the cluster | Applied: 03a, planted with an `erp_admin` lane; no test changes a role |
| S9 | SHOULD | The gate does not prove the reviewer's verify | Applied: a check on every reviewed step and the two exact lines in every brief |
| S10 | SHOULD | `protect` binds neither the reviewer nor `docs/` | Applied: a comparison with the merge base in every group 1 gate, both phases; `packages/db/package.json` added |
| S11 | SHOULD | One straight line of dependencies | Applied; plan order still runs all of group 1 first |
| S12 | SHOULD | 13a, 10b and 11b are several steps each | Applied: 13a/13b/13c, 10b/10c, 11b/11c/11d |
| S13 | SHOULD | 08b's gate misses what it may change | Applied: it runs `packages/db/test/copy` |
| S14 | SHOULD | Two traps in 05 (record store import, horizon wait) | Applied |

## Model, effort and cost

| # | Kind | Finding | Result |
| --- | --- | --- | --- |
| C1 | MUST | The ladder builds on Fable | Applied: `max_attempts` 2; a failed sonnet step is replanned on opus high |
| C2 | MUST | Three more routes to Fable | Applied: three rules in the plan notes |
| C3 | MUST | Deletion, restore, jobs and grants missing from the one Fable review | Applied: 14's Read and reviewer lists |
| C4 | MUST | The 70 % fallback cannot be used once a review is due | Applied: note with the step before each Fable review in the new order |
| C5 | MUST | The pause for the merge comes too late | Applied, as S1 |
| C6 | MUST | Sonnet is too weak for 09 | Applied as the cheaper split: 07b builds and tests the call points, 09 owns the list, the rule and the exports |
| C7 | SHOULD | The full-size move runs about seven times | Applied: once in 13b, once in 15, in 14 only after a change of the engine; the gates read the logged reading and its time |
| C8 | SHOULD | 15's gate repeats its builder | Applied: it reads the recorded entries |
| C9 | SHOULD | Expensive checks run first | Applied: report lines, lint, typecheck, check, tests, KPI |
| C10 | SHOULD | 1,800 s is too short for a full verify | Applied: 3,600 s; no second typecheck, lint or check after it |
| C11 | SHOULD | 01a and 16 read too much | Applied: `autobuild/steps/after-merge-check.md` (sonnet) takes the name check; 16 reads three reports and greps the rest |
| C12 | SHOULD | 14's Fable review repeats three others | Applied: those subjects only as far as they changed, in full where the review ran on opus |

## Warning of `ab.mjs validate`

- "the last step should be kind accept": the documents follow the acceptance run, as `autobuild/CHAIN.md` orders the last steps.
