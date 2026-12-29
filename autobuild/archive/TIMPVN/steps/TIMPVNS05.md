# TIMPVNS05 · The window rule: past 10,000 rows without a loss or a repeat

## Gate note

`pg_ctlcluster 16 main start`, then `node tools/db/ensure.mjs`. The gate wants a passing test in the describes `rule`, `generated` and `real size`, none skipped, a type check of your test file, no file outside the track, and the phases `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
**No full `pnpm verify` in this step**: the full run of TIMPVNS07 covers it, and its gate looks for your test file.

**Reviewer.** Write a model vendor of your own and try to lose a row, to hand one on twice, or to go round for ever: odd minutes, sizes down to 1, limits near the size, rows trashed and made between any two pages.

## Outcome

One pure file decides, for each page of a query, which rows are handed on and what is asked next. The source of TIMPVNS07 only carries it out.

## Read

- autobuild/SPEC.md Q40.278, Q40.280; autobuild/reports/TIMPVNS01.md, heading "Not stated"; packages/server/src/intake/sources/define.ts lines 11 to 56 and 186 to 210; cells.ts (`isoTime`)

## Owns

- packages/server/src/intake/sources/notion-window.ts and packages/server/test/intake/sources/notion-window.test.ts (new); `- TIMPVNS05:` lines in docs/DECISIONS.md

## Do not change

Anything else. No calls, no clock, no state, no knowledge of cells.

## Interfaces

```ts
interface Place<C> { w: string | null; t: string | null; c: C | null; held: number }
interface Answer<C> { created: readonly string[]; next: C | null; capped: boolean }
type Step<C> = { hand: number; next: Place<C> | null; gone: number } | { stop: 'refused' | 'bad_answer' }
export function step<C>(place: Place<C>, answer: Answer<C>): Step<C>
```

`w` is the minute a query starts at (`created_time` on or after it; null: from the first row), `t` the minute followed by the vendor's cursor, `c` that cursor (one, or one per group of columns: this file does not look into it), `held` the rows held back. `created` has one time per result **of any kind**, in the answer's order. `hand` is how many of the first
results are handed on; `next: null` is the end. All minutes are ISO texts with `:00.000Z`. With `L` the minute (cut down) of the last time and `more` = `next` is there or `capped`:

1. No result: with `next` go on with it, all else kept, `held` too, and `gone` is 0. `capped` without `next`: `refused` if `t` is set, else `bad_answer`. Neither: the end, and `gone` is `held` (what was held back never came).
2. Not `more`: hand on all; the end.
3. Results of a minute before `L` are there: hand on **only those**; the next question is a **new query**, `{ w: L, t: null, c: null, held: <number of results of L> }`. They come again there and are handed on then, once.
4. All results are of the minute `L`, and `t` is not set (first results of this query) or `t = L`: with `next` hand on all and follow it, `{ w, t: L, c: next, held: 0 }`. Without `next` (so `capped`): `refused`, since this minute holds more than one query can give.
5. All results are of `L`, but `t` is an earlier minute: hand on none, a new query `{ w: L, t: null, c: null, held: <number of results, all of them> }`.

- `bad_answer`: a time that is none, before `w`, before `t`, or before the one above it. `gone` is `held` when the first results of a new query (`t` is null) show none of the minute `w`, else 0, in rules 2 to 4 alike; the `held` of the answer is always the new one.
- Nothing is lost or repeated, whatever is trashed or made meanwhile; the number 10,000 stands nowhere; no ids are remembered. It rests on one assumption: one chain of cursors gives each row once.
- **Known and kept:** exactly 10,000 rows in one minute **with later rows behind them** are refused, since the answer cannot be told from more than 10,000. Exactly 10,000 in the last minute are whole. Write the rule and this into the head of the file.
- DECISIONS lines: this over-refusal; and that a new query starts at almost every page, where Q40.280 speaks of one when a query ends `incomplete` (same result, and no repeat that KIMP20 would refuse).

The planner and a critic each ran this rule on their own models (200,000 and 60,000 made tables): none lost, none twice, no endless read, no wrong refusal.

## Done when

- `rule`: each number above with the whole `next`, `held` included, each `bad_answer`, `gone` (also after a page without results)
- `generated`: at least 2,000 made tables with random minutes, limits, sizes that change, and rows trashed or made between pages, in **at least eight `it`s with a fixed seed each**: every row that was there all the time comes exactly once or the read ends `refused`; a refusal only if one minute holds the limit or more; the number of questions is bounded
- `real size`: the limit 10,000 in memory, **one `it` per size and place**: 9,999 rows of one minute at the start, middle and end and 10,000 at the end are whole; 10,000 at the start and in the middle, and 10,001 anywhere, are `refused`
- each `it` takes under one second alone, its time in the report: vitest stops a test at 5 s, a slow machine takes twice as long, and docs/HOWTO.md "Keep pnpm verify under its limit" forbids a raised limit or fewer rounds later
- type check, files outside the track and phases pass

## Out of scope

Cursors as text, groups of columns, codes of refused calls (TIMPVNS07).
