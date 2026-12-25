# Plan notes, track TADP (planning agent, 22 December 2026; corrected after the plan review)

## What the orchestrator does that ORCHESTRATOR.md does not say

Put into the check-in's prompt: "Before you start any agent, read the first section of autobuild/PLAN_NOTES.md." `C` is `node autobuild/steps/tadp-checks.mjs`.

1. **One stop for a missing need, before 01.** `ab.mjs next` issues a step whether its need is there or not, a failed step ends `blocked`, and all behind it
   `skipped` for good. 13a is of kind `integrate`: its gate prints no next action. There, **first `ab.mjs pause "<reason>"`**, because `replan` prints and issues the
   next step unless the run is paused; then its report's corrections and `replan`; then `git fetch origin && C needs main`. Red: stay paused, look again at each check-in.
   Green: merge `origin/main`, `pnpm install`, `resume`, `next` (01). Two later steps are `integrate` as well, only so that nothing is issued at once: after **01** its
   corrections go into the briefs and into `TADS_FILES` of `tadp-checks.mjs`, then `replan`; after **14** do point 5 (nothing owed: `next`).
2. **Reviews on Fable.** Ten titles carry `[REVIEW ON FABLE, see PLAN_NOTES]` (`fable_review` in the plan). When the tool prints the `review` action of one, start it with
   `model: "fable"`, effort `high`, all else as printed; never a `build`. A second review: after failed checks it only repairs, start it on Opus as printed; after a missing
   report, and a third one (the tool took the changes out, it starts from scratch): Fable again. At 70 % of the week or at the limit: Opus as printed; the
   reviewer writes the owed line with the reading. This is the one exception to "do not change the model": the owner's rule of 22 December 2026
   (COORDINATION section 13); CHAIN.md swaps the other way already. `models` leaves Fable out because `ladder()` would else **build** on it at attempts 3 and 4.
3. **A step that failed once**: a `build` action with attempt 2 that prints `sonnet` is started on `opus`, `high` (COORDINATION section 13).
4. "Strongest model" in ORCHESTRATOR.md (replan, milestone refresh, rescue) means **opus, high**.
5. **Owed Fable reviews** are repeated before 15 is issued, not by 15's builder: one Fable agent for each line `| TADP |` of `FABLE_OWED.md` without a second look (the brief, the
   step's commits, the review report; it repairs with a test and writes `reports/<step>.fable.md`); mark the line done. After the last one
   `ab.mjs replan` commits all and issues 15. The 70 % is read
   from the session's own rate-limit events. No room this week: go on, the lines stay and are named at closing.
6. **A wrong case.** A builder reports `BLOCKED` with all disputed cases at once. Choose `replan`: a new step before it (`<id>w`, kind `test`, opus high, review opus high) that owns
   the case files and `docs/DECISIONS.md` and changes only the named ids, one line each; its checks: `free` or `needs files`, `frozen`, `tests` of the case tests, `verified`, the three
   phases. The blocked step depends on it, and its brief gets `Earlier work: git apply autobuild/failed/<id>.patch`. If the case was right, the brief says why instead.

7. **No Fable agent before Thursday 31 December 2026, 21:00 UTC** (board orders 871 and 872, 25 December: the account's week stood at 79 %). Until then the reviews of
   point 2 run on opus, high, as printed, with the owed line in `FABLE_OWED.md` (step, kind, commit, "79 %, reset 31 December 21:00 UTC"); the lines of point 5 wait.
   After the reset only while the week is under 70 %, one Fable review for each change.

8. **The chain session of chain E is `session_01LiNex3EWvEKm6pVDSwp3dq`** since 25 December 2026, 11:16 UTC (board lines 878 and 888). Every report goes there with
   `send_message` and its id, never to `@parent` and never to `session_01LiNex1M42LrVkP4TRdz6q8`, which `CHAIN_E.md` of this branch still names.
   The board is over 1 MB now: this branch's `coord.mjs` cannot read it before main is merged; `git show origin/claude/coord:state.json` can.

## Free or waiting

33 steps, 13 free (02d added on 24 December 2026: campaigns for visits), no free one depends on a waiting one. `validate`: no errors, no warnings. No free step needs a platform name, so none is guessed.

| Step | State | Why |
| --- | --- | --- |
| 02a, 02c, 02b, 02d cases | free | our own types and JSON from the spec |
| 04a pace | free | `pace.ts` without `fullDaily`, the only function that calls `@erp/ads` |
| 05a what runs, sums, verdict | free | plain rows of our own; TADS's rows are mapped to them in 05b |
| 06a, 07b, 08a, 11a, 09, 08b, 13a | free | `@erp/records/expr`, `@erp/ads-signals`, `TenantDb`, `Actor` are in `main`; limits and smallest budgets are numbers of the input |
| 01 | after TADS | checks the merged names |
| 03a, 03b | after TADS | change its tables and lists (4131 alone would need nothing, but a migration is no pure code of our folder) |
| 05b, 05c, 05d; 06b; 07c; 10a, 10b; 11b; 12a, 12b; 13b, 13c; 14; 15; 16a, 16b | after TADS | kernel, record, structure, claim, launch, rows, `due`, `readWire`, staff routers, simulator |
| 11c | after TADS | the only step that reads the tenant's budget: min(budget, ceiling) less lead finding's claim, by TADS's `share-port.ts` and `shareMonths` (part 39's list, final) |

Disjoint, if two may be built at once: 04a and 02c; 05a and 06a; 08a, 09 and 11a.
Models: 24 opus high, 8 sonnet medium (04a, 06a, 07b, 08a, 11a, 08b, 16a, 16b). 05a and 09 stay on opus though one package holds them: a weak build would be repaired inside a Fable review.
01 is on opus, not sonnet as in the spec: 19 briefs hang on it.
Decided by default: section 5 of `TADP-types.md`; a recorded full `pnpm verify` as proof (`save`, `verified`); acceptance (16a) before documents (16b).

## Wrong or impossible in the spec, and the way out

1. Q41.1306 counts starts and pauses in flight, not an end day in flight, and would note what is in flight: both corrected (types, section 2).
2. Q41.1304 cancels only overtaken raises: a waiting start is cancelled too when its plan, its place in it or a later pause overtook it.
3. Q41.1326 "the time of the run": `now` is a stored input. Q41.1315 is silent on an unread day of the month: no finding then.
4. Q41.1307 fills rows in a migration: HOWTO forbids it; the first structure read writes the first sum, held to the half until 48 hours later. TADS has `first_active_at`, `terms`, the lists: 4132 falls away.
5. KAD2's histories come from `packages/ads`, never edited: the runner lowers the budgets. Whether 80 % and 50 % still hold is not known; if not, 05c stops.
6. Q41.1316, 5: "at most `mostDaily`" is always the own budget: one start, no second change. It carries `keep_course`, or nobody starts again on a Monday's pause.
7. Q41.1318: slices, yet "only the blocked are stored": sums by hash in `ads_term_sums` (new, 4130), a second reading for the texts.
8. Q41.1310: `DEFAULTS` has no `split`, it is `splitBudget`. Q41.1324: begin and done of TADS set `due_at`.
9. Q41.1320 divides the tenant's budget: corrected to what lead finding leaves of it (11c writes the DECISIONS line).
10. KAD6a: 10,000 histories through the product's pure functions, 1,000 and all planted faults through the real pipeline. `accept:run --only verify` stops at 1,000 s: the recorded full run stands in.

## Google's country surcharges (board order 484, 24 December 2026)

Google bills some countries' surcharges on top of what it reports as spent. No rule of this track adds a place to a campaign, and none compares "spent" with
the prepaid balance: pacing compares it with the account's limit. The margin for the bill is the money track's figure (TADY, TADS). TADPS14 checks that this stays so.
