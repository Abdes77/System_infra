STATUS: DONE

# TIMPS1S08 · The model settles what the rules left open

Verify: exit 0 in 3065.8 s
Added to verify: 15.7 s

Both lines are of the reviewer's run, after the repair in `TIMPS1S08.review.md` (91,847 passed, 63 skipped). The builder's own run took 3178.8 s, the second of two whole runs on the code before it: `Test Files 2277 passed | 34 skipped (2311)`, `Tests 91846 passed | 63 skipped (91909)`. The first one was red on one test of another track: see "The first whole run". `timps1-gate.mjs verify TIMPS1S08` and `fences`: ok.

`intake.plan.propose` with `goOn: true` asks the model once about what the rules left open and saves the result in the project.

**New in attempt 3:** a turn reads the same first rows at every level but `off` (`turnRowsOf`). They stay on the server, where the answer is held against them; `samples` alone decides what is sent. At the default level `examples` a number column the model names is now taken, with its mark `signs`.

## Done when

1. `pnpm test packages/server/test/intake/propose.test.ts`: `Tests 42 passed (42)`.
   - **What is handed over:** the exact input at each level, by the pure function `turnInput`. `off`, `useAi: false` under `names`, `examples` and `rows`, and the feature off: the model's side is not called and no row is read.
   - **What leaves:** the whole request the stand-in receives (system text, message, tools and settings), through the procedure and the real `proposeWithModel`, with a mark in every cell of two tables of eight rows. At `names` no value of any cell; at `examples` no row and exactly the example values of the asked columns; at `rows` exactly the cells of the asked columns.
   - **Time:** with reading that takes 8 s by the clock, the turn gets under 12 s, at each level. When reading takes all 20 s nobody is asked, and a later call asks.
   - **No transaction** is open while the model is asked, at each level: counted in `pg_stat_activity` for this file's connections, with a control that sees an open one. The driver's own pool counters were not used.
   - A file for three calls asks each of its 36 columns once; `goOn` with nothing left changes nothing.
   - The model times out, refuses, answers rubbish, answers in words, or its side throws: the plan stays and its tables are not asked again. The time-out is the error the adapter raises; no test waits 20 s.
   - A save during the turn, a second turn, a new collect and an active run: `CONFLICT`, and the answer is dropped.
   - The first call after the real job of S08a asks. Nobody could be asked (no model, provider down, no credit): the list stays and a later call asks.
   - A `signs` and an `unread` mark is stored, shown, confirmed, and gone after a change of its column. An agreed `date_order` is settled by `checked`, and a later turn does not bring it back.
   - `proposePlan`: see the first deviation.
2. The saved plan passes `checkPlan` without an error, also for a role with a hidden and a read-only field (same file). The hidden field is not in the request either.
3. `node autobuild/steps/timps1-gate.mjs cases 1 3 16`: ok. `pnpm test packages/server/test/isolation/procedures.test.ts packages/api-contract`: `Test Files 10 passed`, `Tests 630 passed`.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
5. The labels are below.

## Broken on purpose

Each put back afterwards; the diff was the one from before.

| Change | What failed |
| --- | --- |
| `off` handed on as `names` | the test of `off` |
| `names` handed on as `examples` | what the model really receives, at `names` |
| `examples` handed on as `rows` | the same, at `examples` |
| `rows` handed on as `examples` (there is no higher level) | the same, at `rows` |
| no rows read below `rows` | a number at `examples` is taken |
| reading not taken off the time | the time, at all three levels |
| the turn inside `db.read` | no open transaction, at all three levels |

In attempt 1, 21 conditions were taken out one by one, with at least one test failing each time. They were not all tried again.

## The first whole run

- `pnpm verify` ended after 3255.5 s with 1 of 91,909 tests failed: `packages/records/test/rollup/store-answer.test.ts`, "memory-separate" (table storage), timed out at 5 s.
- Alone the file passed three times, that test in 0.11 to 0.15 s. This step changes nothing in `packages/records` or `packages/db`.
- The test waits until every older transaction in the whole database has ended (`horizonPast`). I take a long transaction of another test file under load for the cause; which one it was I did not find.
- One suspicion against myself is ruled out: before the run I had staged and deleted 200,000 rows to measure the reading. The run rebuilds its databases, and none of that was in them.
- No test, limit or retry was changed. The second whole run passed.

Measured: reading at its bound (20 tables of 10,000 rows, cut to 15,060 rows and 7.5 MB) takes 74 to 90 ms here. A hosted database will take longer; that time comes off the turn.

TIMPA:
- The question on the rows is settled: tables go over with their rows at every level, as contract 3 of `ai-map.ts` asks.
- The rows are the first 5,000 of a table and 8 MB in all, not all rows. So "none twice" and "has every value" of a reference, and the proof of signs and date orders, are said of those rows only.
- `settleTypes` runs `proposePlan` inside the request for the tables whose type the model gave.
- `docs/ARCHITECTURE.md`, "The AI's part in mapping a file", still says that nothing calls it. That is TIMPA's text, so I left it; the row in section 10 is up to date.

For the chain session:
- **Input of the turn**, `intake.plan.propose`: `{ projectId: string, expectedVersion: number, goOn: true, useAi: boolean }`. `useAi` is required. Without `goOn` (or with `false`) the call starts the rules' run as before.
- **Answer**: a union, told apart by `'runId' in answer`. Without `goOn`: `{ runId }`. With it, all of `plan.get` and:
  - `stillToAsk: unknown[]`: repeat with the answer's `planVersion` until it is empty.
  - `source: 'rules' | 'rules+ai'`: of what this call knows. Once it was `rules+ai`, keep it.
  - `taken: { table: string, column: string | null, check?: 'signs' | 'unread' }[]`: `column` null is the type of the table. Of this one call; add them up.
  - `dropped: { table: string | null, column: string | null, code: string }[]`: `not_finished` for a table whose turn failed, `not_asked` for one nobody could be asked about, else why one item was not taken. Of this one call; add them up.
- **`checks`**, in the answers of `plan.get`, `plan.save` and the turn: `{ table: string, column: string, code: 'signs' | 'unread' }[]`. They stop nothing.
- **`checked`**, optional input of `plan.save`: `{ table: string, column: string }[]`, at most 10,000. It removes the mark and settles `date_order` of that column; unknown names are passed over.
- Refusals in this order: `FORBIDDEN`, `NOT_FOUND`, then `CONFLICT` `project_closed`, `project_removing`, `run_active`, `version`, `nothing_staged`, `no_plan`. `version` also comes when a second turn or a collect was faster.
- An agreed date order may still be sent to the model in a later turn, because the list is opaque here. If the model then turns the order round, it is in `taken`.

Deviations:
- **`proposePlan` in a request.** Our code never calls it, and it was not called in the test where every turn fails. When the model gives a table its type, TIMPA's side calls it for that table alone; the test asserts exactly those calls.
- **`stillToAsk` is `[]` in the answer** for `useAi: false`, `off` and the feature off, where the brief asks for the answer of `plan.get`. A client that repeats would never stop otherwise. The stored list stays, and `plan.get` shows it.
- A turn that changed nothing of the plan saves only the list, so the version and a preview stay. The save therefore also compares the list the turn went by.
- A plan that already has an error (a removed file) is not worth a turn: nobody is asked, `dropped` says `not_asked`, and the list stays.
- Outside "Owns": `intake/propose.ts` gives the hints of a project as their own function. `test/intake/support.ts` got the staging helpers that were in `propose-job.test.ts`.
- Two existing tests changed: a mark in `propose-job.test.ts` had no `column` and `code`, which the answer now checks, and `plan.test.ts` expects `checks: []`.
- The isolation input of `plan.propose` keeps the form that starts a run, since a procedure has one entry. A project of another workspace and of a colleague is tested with `goOn` in `propose.test.ts`.
- In `docs/DECISIONS.md` I corrected my own line on the rows; it now holds only the bound.

Skipped: none. No model with a key was asked; the brief names the stand-in, and the measurement with a real model is TIMPA's.

Rule 14: nothing generic was built, so nothing was searched for. The dictionary and the rules are `@erp/intake`'s, the turn, usage and prices are the `ai` folder's. Rule 16: no screen, as the brief and the closed `apps/**` say.
