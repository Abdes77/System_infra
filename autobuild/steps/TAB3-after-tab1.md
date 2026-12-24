# TAB1 in TAB3: what the comparison found, and what each further part asks

## The first part: b8be7dfb and TAB1S09a (compared on 23 December 2026)

Every point that stood here was checked and is in the brief named:

| From | Point | Brief |
| --- | --- | --- |
| TAB1S07 | `EXPERIMENT_TABLE_RIGHTS`: a line for each of the four platform tables of TAB3S02a, `[]` each | the merge |
| TAB1S07 review, S08c | the visitor's note is awaited; two notes at the very same moment can both count | S06a (await, nothing else, no migration), S07, S11 (no broken rule) |
| TAB1S08c | `rev` for new shares and stop | TAB3-common.md, S05, S08a, S08b, S09a, S09b, S10a |
| TAB1S05, S06 | the start locks the row before the subject; a tenant's actor is never `ai` or `watch`; `waived_by` and `waived_rev` are not written | S04, S08b |
| TAB1S08 | steps meet the tests of other files; `resend-index` takes 8 of 20 seconds | S05, S09a, S09b |
| TAB3S02a, independent review | 1, 4, 5, 6 / 2, 3 / 7 | S02c / S08a, S08b / S03c |
| TAB3S03a review | staff and a kind can apply a dropped version; `touchEffect` without `state` or `watchedBy` | S08a, S08b / S05 |
| TAB3S01 review | cases that no story tells | S04, S09a, S09b, S10a |
| this comparison | a platform transaction that takes a second connection of the pool of 4 hangs for ever | TAB3-common.md, S03c (`platformApiIn`) |

Four cases of the frozen `sql-isolation.test.ts` pass their 5 s limit under `pnpm test:split` only with a longer one; not measured without the new table: `autobuild/FINDINGS.md`.

## The second part: 5e7165d3, TAB1S09a and TAB1S09 (compared on 23 December 2026)

| From | Point | Brief |
| --- | --- | --- |
| TAB1S09 | `experiments.start` does not ask the switch: the gate refuses `switched_off`, and every act asks it all the same | S04, S06a, S06b, S16 |
| TAB1S09 | its procedures.test.ts starts tests of stand-in kinds with content of its own | S04 (its `Owns`) |
| TAB1S09 | `CONFLICT` cuts off every detail but `reason`; nested inputs are not in the audit row; three more tests list all procedures | S10a |
| TAB1S09a | `noteStaffRead` before anything of a tenant's test is shown, in the new moves too | S10a, S13 |
| TAB1S09 | the staff audit holds reasons, subject and name of a test on purpose | S13, attack 25 |
| TAB3S03b | `modeKeyOf` is exported, not written again | S03c |

`setTenantShares` answers `{ stage, rev }` since TAB1S09. No migration of TAB1 beside 4302 (permissions) came with it, so 4323 stands as it is.

## The third part: 09d8a15a6 (TAB1S10) and 854f2429d (TAB1S11, S12) (compared on 24 December 2026)

| From | Point | Brief |
| --- | --- | --- |
| TAB1S10 | its harness opened the gates; its versions `a` are now what the stand-ins have in use | the merge; S11 (run KTB 1 and 2 first) |
| TAB1S11 | the tick step `mend-index`, last; `mendIndexRows` answers `{ units, left }`; `walkTenants` takes `withFeature` | S09a |
| TAB1S11 | name, subject and key of `experiments.create` are `[redacted]` in the staff audit | S10a, S13 (attack 25) |
| TAB1S11 | permissions.test.ts holds the whole list of `experiments.*` | S10a |
| TAB1S11 review | nothing limits how many index rows and units a tenant's process writes | S13, "To judge" |
| TAB1S12 | KTB 3 (628 s) and KTB 4 `--part ask` (158 s, 15 GB free): names, flags, times | S12, S13, S15 |
| TAB1S12 | KTB 4 with `fresh` misses (25.87 ms, limit 10) until TAB1S12b | S12 (not repaired there), S14, S15 (need it) |

## The fourth part: 936058acf (TAB1S12b), merged on 24 December 2026 as 1c4283cfb

What stands here was done (docs/DECISIONS.md, "Merge of TAB1 (S12b)"; KTB 4 then read 6.52 ms with a fresh list). It changed `packages/server/src/experiments/open.ts`: callers of `fresh` that ask while a read runs wait together for one next read, which begins after they asked. **On this branch that cache is kept.ts** (`begin` and `answerOf`, asked for policy, switches, currencies and features too), and open.ts only names what is read. So in the merge open.ts keeps this branch's side, and the rule goes into kept.ts, in one place, for all caches: a caller of `fresh` never gets a read that began before it asked; a failed read throws for all who waited, and the next begins anew; `withinMs` lets one caller give up while the read goes on for the others; reads stay numbered in the order they began, so an older answer never replaces a newer one; `forget` still leaves a running read without a slot. TAB1's cases in open.test.ts are taken over as they are and pass, with one case more for `policyOf`; then the tests of point 2 of TAB3-session.md and KTB 4 once (`KTB_STEP=TAB1S12b node tools/kpi/experiments.mjs --only KTB4 --part ask --gate`), because the reading that comes with the merge is of other code. TAB3S14b's reviewer reads the rule (its brief says so).

## The last part: TAB1S13 and its closing, with `main` dcf8366bc (merged on 24 December 2026)

It brought no migration (4306 to 4309 are not used), TAB1's documents, and the rule that staff open a tenant through `staffTenantDb` alone: S10a, S13, S14b (autobuild/reports/TAB3-merge-main.md). Nothing of TAB1 is still to come; the section below is kept for repairs of TAB1's code on `main`.

## Each further part of TAB1 (for the agent of TAB3-session.md, point 2)

1. Compare the briefs that waited for it with the code. Follow the code, never change what is required, then `node autobuild/ab.mjs validate`.
2. **`passGatesForTests` is gone here since TAB3S04.** Tests and harnesses that TAB1S10 to S12 bring may import it, or start tests with stand-in kinds whose version `a` is not what is in use. Repair them in the merge as TAB3S04 did for store.test.ts; the seam does not come back.
3. **A migration 4306 to 4309 runs before 4323 in a new database and after it in an old one.** 4323 drops `experiments_open` and makes it anew from 4303. When TAB1 repaired that function, the repair is lost in a new database, and in an old one it fails, because a column is missing. Then: 4329, this track's file for repairs (TAB3-common.md), holds the repaired text **with** `return_wanted`; the file of TAB1 stays as it is, and when it cannot run on an old local database, that database is made anew. The same look for `experiments_guard` and every `platform.experiments` row type.
4. TAB1's changes in store.ts, tenant-store.ts, close.ts, tick.ts and moves.ts meet those of S04 to S09b: the lock order, `rev`, `by` and "no second connection" of TAB3-common.md hold for what comes in too. `closing` stays `by: 'watch'`.
5. New callers of `setShares`, `stop` and `start` (procedures, harness) pass a `rev` where they decide on what was read.
6. Both sides of the pinned lists stay (exports, tick steps, permissions, procedures).
