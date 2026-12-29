STATUS: DONE

Verify: exit 0

All five lines TIMPAS07 left are settled: three repaired, one repaired but for a rest, one bounded. The limits hold at their edges, and calls at once do not disturb each other. No real model was asked.

A = `packages/server/src/intake/ai-map-answer.ts`, C = `ai-map.ts`. Tests named without a file are in `packages/server/test/intake/ai-map-limits.test.ts` (new, 74 tests).

## Settled:

From `Left for TIMPAS08:` in TIMPAS07:

1. **An address, link, user or phone that reads no cell: repaired.** It is still taken, now with `check: 'unread'` in `taken`; a choice of which no value has an option too (A, `fieldFor`). One cell that gives a value is enough for no mark. Test: `limit: a field whose cells give no value is marked...` (e-mail, link, phone, choice; the user goes the same way and has no test of its own).
2. **8,000 turns for one file: repaired.** After a turn only the tables with the first 1,200 open columns, in the order of the file, stay in `stillToAsk`: about 100 calls, half of the default 200 requests a day. The others are `not_asked` in `dropped` and stay open for a person. No count is stored in `done`, so no list an existing test compares has changed (C, `laterOf`). Tests: `limit: of 1199 / 1200 / 1201 open columns...`, `limit: a file of 200 tables of 500 columns ends within 100 calls` (84 calls).
3. **The declined turn before a failed fallback: repaired** where the error names the model, on both routes: the first ask is counted at its estimate (C, `isSecondAsk`). Test: `limit: a declined turn whose second model refuses the request is counted`. Two endings do not name it, see `Left open:`.
4. **Wrong items use up places: repaired in part.** An item about a table or column that was not asked takes no place any more (A, `jobsOf`). Test: `limit: an item about nothing that was asked...`. An item that repeats an asked column still takes one: `ai-map-answer.test.ts` (10,000 items) fixes that count.
5. **The merge has no time limit: bounded instead.** It is synchronous, so nothing can stop it half-way, and a deadline inside would make the plan depend on the machine. What grew with the rows was the proof of the signs: 2.6 s for 12 columns of 100,000 different numbers. It now reads at most 10,000 different cells a column, evenly spread. If the cell that decides is not among them, the item is marked `signs`, or dropped when the model named no sign. Tests: `limit: the signs of 9999 / 10000 / 10001 different cells...`, `limit: 12 columns of 100,000 different amounts are merged in under 2 s`.

From the review of TIMPAS07 and earlier reports:

- *The look for doubtful references grows with the file*: not repaired. It has to see every value to know that a table is meant. The test of TIMPAS07 (4 million cells) took 1.2 s of the 3 s kept free.
- *Test finding, more than 300 taken items*: the number stands, as the reviewer decided. The mark of line 1 needs no change of it.
- *TIMPAS04, "50 entries of `stillToAsk`" is no limit*: right. 49, 50 and 51 entries come back whole. The limit is now the 1,200 columns.
- *TIMPAS06B review, a phone that is valid in no country*: marked `unread` by line 1.
- *TIMPAS06B, effort `high` within 20 s and `MAX_COLUMNS_ASKED`*: not settled. It needs a real model, and another effort is out of scope.

**Limits at their edge**, each one below, at and above unless said: 12 columns, 60,000 characters (filled up to the last sign), names of 200 (table, column, stored list), 20 rows, 5 examples, 80 characters, 50 objects, 200 fields, 2,000 map entries, values of 200 signs, 524,288 bytes of the plan, 500 dates (written and read back), `timeLimitMs` of 0, -1, NaN, 1, 19,999, 20,000 and 20,001, and the turn around `MIN_TURN_MS` with and without `RULES_RESERVE_MS`. These needed no repair.

**Reliability**, 8 tests `reliable:`: two calls of one tenant end as they do alone and both are counted, once also in the database; one shared set of counters holds both; the reader fails for one tenant and not for the other; one call given up does not end the other; 100 calls with five endings leave no timer and no listener. No fault was found here.

**Small and plain**: `cut`, `entryOf`, `firstBy` and `columnsOf` stood two or three times and are now once in `ai-map-util.ts`; the check of the first date pattern is shared too. Removed: the exports nobody used and what `ai-map.ts` passed on from its parts. No file names an object of the CRM template.

To see that the new tests catch something I broke six places for one run each (the timer, the listener, the second ask, the places, the mark, the edge of 1,200): each time the test meant for it failed. The files were copied back and compared.

## Fresh:

With the stand-in's right answers: a ceiling, not a quality reading.

| 21 fresh tables | type | right | wrong | columns asked | TIMPAS06B |
|---|---|---|---|---|---|
| rules only, one or three tables a file | 61.9 % (13) | 45.2 % (57 of 126) | 0 % | | same |
| rules and stand-in, one or three tables a file | 100 % (21) | 100 % (126 of 126) | 0 % | 168 | same |

Calls are the same too: one table a file 19 files with 1 and 2 with 2; three tables a file 4 files with 2 and 3 with 3. There is no difference to explain.

## Time:

The largest file: 50 tables of 500 columns and 40 rows, 50 targets of 200 fields. Limit 2 s each; the figures are those of the full verify, with other tests running beside it.

| part | ms |
|---|---|
| `openOf` | 354 |
| `buildMapRequest`, types known / one type open | 41 / 320 |
| `mergeProposal`, 12 items | 333 |
| `settleTypes`, one table | 70 |

One such request asks one table only, so `settleTypes` maps one. The whole test file takes about half a minute, 15 s of it the file of 200 tables.

## Left open:

- Medium: a `timeLimitMs` of 0 or less gives the full 20 s. An existing test in `ai-map.test.ts` fixes it. A caller that passes what is left of its own time, and has none, would get 20 s more. The contract in C now says that such a caller does not call.
- Low: when the fallback model runs out of time or gives only thinking, the first model's tokens are not counted: neither error says which model it was.
- Low: a repeated column in the answer uses up a place (line 4), and the look for doubtful references grows with the file.
- Low: a table past the 1,200 columns is not asked in this project again, unless the caller starts anew without `stillToAsk`.

For TIMPS1: show `check: 'unread'` beside `check: 'signs'`; `not_asked` can now stand in `dropped` beside a turn that was made.

## Done when

- `pnpm verify` exits 0: run in the background in full; `.tmp/timpas08-verify.log` ends with `verify: ok in 1522.9 s` and `exit 0` (64,913 tests passed, 48 skipped). No file of the step is newer.
- `pnpm test packages/server/test/intake/ packages/server/test/ai-eval tools/kpi/test/intake-map.test.ts`: exit 0, 722 tests passed. `ai-map-limits.test.ts`: 74 passed, of them 65 `limit:`, 8 `reliable:`, 1 `time:`.
- `node tools/kpi/intake-map.mjs --print --gate`: exit 0; KIMP8 100 % (30 of 30), KIMP2 no value (not live).
- `Settled:`, `Fresh:`, `Time:` and `Left open:` are above.

Verify notes: none for the full run. Before it, `builder.test.ts` failed once (a time-out of 5 s and two that followed) while the typecheck ran beside it. It passed in every later run, the full verify included.

Deviations:
- `Taken.check` has the new value `unread`, and `not_asked` also means that the file asks for too much.
- One new file, `packages/server/src/intake/ai-map-util.ts`, for the shared helpers.
- `packages/server/test/ai-eval/intake-map-run.ts`, `cases/intake-map/` and `tools/kpi/intake-map.mjs` needed no change.
- Not merged with their like: `bounded`, `sdkUsage` and `fallbackModel` in C resemble private functions of `knowledge/extract.ts` and `adapters/model.ts`, which export none of them and are not this step's to change.
- Rule 14: nothing was searched; the step has no generic part. Rule 16: no screen was due.

Skipped: none by this step. The live run of the evaluation still needs a model key, as earlier steps of the track recorded.
