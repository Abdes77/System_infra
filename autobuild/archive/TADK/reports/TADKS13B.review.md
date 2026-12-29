# Review of TADKS13B

Two faults of the step mended in `src`; then the gate `time 15` failed on a slower machine, and the tests were made cheaper.

This is the second try. The file of the first try was gone from the tree when this one started: its two answers are taken
from the code, their tests and docs/DECISIONS.md, and everything under "Checked" was done anew in this try.

## Found and changed

1. **Medium, mended in the first try.** `guardChanges` threw a `TypeError` for a row of `spend` without the id of its item,
   where it answered before the step (Q41.116: it never throws). It counts again as an item that is gone. Test in
   `guard.test.ts`.
2. **Medium, mended in the first try.** `itemAfter` gave other `days` than before the step for a budget below 0, a row
   without an amount and a day that is no text. The rows are kept by day again. Test in `item.test.ts`.
3. **The gate, mended in this try.** `time 15` gave 17.9, 16.7, 17.2 and 16.2, 17.3, 16.0 s. Only test files and helpers
   changed; `src`, `test/reference/**`, fixtures and the check are as they were.
   - Every file costs a worker about a quarter of a second before its first test, whatever is in it. Files that ask the same
     code now stand together: 33 files are 23. The largest take 2.0 to 2.6 s alone (under the 3 s of TADK-common.md), and
     beside two others up to 3.6 s.
   - `expect` in the loops of generated tests: the new `test/same.ts` lets `isDeepStrictEqual` of node or `Object.is` compare
     first and asks the same `expect` when it finds a difference.
   - `guard-inputs.ts` makes the arbitraries of accounts once for each instant; `kept-hashes.ts` writes shorter texts.

   **Reached:** medians of the gate 13.2, 11.0 and 11.5 s (single runs 10.8 to 13.4). Old and new in turn, three rounds of two runs
   each: median 16.3 s before and 13.5 s after. The machine itself varies by about 15 % from minute to minute, so in its
   slowest minutes expect 13 to 14.5 s: under 15, but not always the 12 to 13 s aimed at. What is left is mostly `src` itself,
   the start of processes and code that is not yet compiled; more would need fewer files again.

Mended: packages/ads/src/guard.ts: `guardChanges` threw for a `spend` row without the id of its item
Mended: packages/ads/src/item.ts: `itemAfter` gave other `days` than before the step for broken budgets, amounts and days
Mended: packages/ads/test/guard.test.ts, guard-limits.test.ts, item.test.ts, landing.test.ts, diff-apply.test.ts, diff-create.test.ts, plan-shape.test.ts, plan-rules.test.ts, months.test.ts, watch.test.ts, worst-case.test.ts, spend.test.ts, pairs.ts, run/spend.ts: slower than needed: an `expect` for each of thousands of comparisons that held
Mended: packages/ads/test/guard-order.test.ts, guard-broken.test.ts, watch-broken.test.ts, months-same.test.ts, months-guard.test.ts, months-watch.test.ts, spend-same.test.ts, spend-cases.test.ts, spend-properties.test.ts, funds.test.ts, diff-apply-3.test.ts: slower than needed: a process of its own for each
Mended: packages/ads/test/guard-inputs.ts: slower than needed: the arbitraries of accounts were made for every input
Mended: packages/ads/test/kept-hashes.ts: slower than needed: a text for every marker, the whole ad in the text of every key

Where the tests went: guard-order to guard.test.ts; guard-broken to guard-limits.test.ts; watch-broken to watch.test.ts;
months-same to months.test.ts; months-guard and months-watch to months-stories.test.ts (new; the stories themselves in the
helpers story-guard.ts and story-watch.ts); spend-same, spend-cases and funds to worst-case.test.ts; spend-properties to
spend.test.ts; diff-apply-3 to diff-apply-2.test.ts. The build report still names the old files.

Plan changes needed: none. No later brief names a file that is gone.

Checks: exit 0
(All 13 checks of the step, `time 15` among them; `pnpm test packages/ads/`: 23 files, 3,395 tests; `node tools/verify.mjs --only
typecheck`, `--only lint`, `--only check`. `speed 4`: 1.25 and 1.37 ms right after `check`, 0.84 and 0.85 ms later. No full verify: only
files of `packages/ads` changed, documents apart, see TADK-common.md.)

## That the tests prove what they proved

- 3,395 tests before and after, with the same titles. The run counts and seeds in the text are the same; only the two lists of
  `diff-apply` (4 to 7 and 8 to 10) stand in one line now, each group still with its own count of what came up.
- **Same inputs:** the generators under the seeds of the tests, some 25,000 values (guard, watchdog, month ends, accounts, broken
  ones), hashed with prototypes, `-0` and shared objects: the same before and after.
- **Every comparison can still fail:** 16 faults planted in `src` one at a time (a sum one too high, stale figures, the
  watchdog's cap, rows of a day, keys, rounding, writing into the input, order, a clock left behind, `landingUrl`, resuming, the
  end day, the order of paths, a throw, the turn of a month). The old and the new tests were run on each: the same tests
  fail, 2 to 736 per fault, none missing and none more.
- `isDeepStrictEqual` is at least as strict: of 1,600 pairs of awkward values (holes, `undefined` members, `-0`, no prototype,
  classes, maps) it held none for equal that `toStrictEqual` or `toEqual` tells apart.

## The "Fable owed" question: did an answer change?

No, for every input of the declared types. The code before the step (cf6895b96) beside the code now, with a generator of my own (up to
four accounts and three items, eight changes and four in flight, nine zones, month ends, rows out of order). Largest run: 65,619 whole
inputs for each of `guardChanges`, `watchSpend` and `worstCase`, 555,824 calls of `itemAfter`: 0 different. 336,320 refused, 110,256
allowed, 8,327 suggested, 5,960 to be approved.

With one or two values replaced by anything at all or deleted (43,426 inputs) `itemAfter` never differs, and about 1 % of the answers
of the other three do: one side throws a `TypeError` and the other answers, in both directions. I sorted those where only the new
code throws: each has a value that is not of its declared type (an entry of a list missing, a number for a day). Q41.116 promises
nothing for those, and both versions throw for many of them. Left as it is.

## Worked out by hand from the spec, then compared (all equal)

16 April 2027 at noon UTC, 700 a day, end day 20 May, nothing spent: this month; next month; up to the end day.

- Microsoft: 30 x 700; 31 x 700; both added: 21,000; 21,700; 42,700. Amazon the same.
- Google: 15 x 1,400 is under 30.4 x 700; then 21,280: 21,000; 21,280; 42,280.
- Meta: 2,450 + 5,075 + 5,075; 1,225 + 4 x 5,075 + 2,450; 2,450 + 5 x 5,075: 12,600; 23,975; 27,825.
- TikTok: 1,750 + 4,900 + 4,900; 875 + 4 x 4,900 + 1,750; 1,750 + 4 x 4,900 + 4,375: 11,550; 22,225; 25,725.
- LinkedIn with an end day, 1,400 on each day: 21,000; 43,400; 49,000.
- Google raised to 1,000 at that moment: `since` the 16th with 700; 1,400 + 15 x 1,000 = 16,400; 30,400; 46,800. The guard shows
  the higher of before and after: 21,000 and 30,400, allowed.

## Checked

- No exported shape changed; no stub, secret, copied file, new dependency or frozen contract file.
- The line for this review is in autobuild/FABLE_OWED.md; the choices are in docs/DECISIONS.md as `- TADKS13B review:`.
