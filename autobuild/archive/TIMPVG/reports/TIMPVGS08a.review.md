# Review of TIMPVGS08a

No error found in the code or the tests; both are unchanged. One text was corrected, and one low finding is left for the owner of `call.ts`.
No frozen contract file and no path of the protected list was changed, by the step or by this review.

## Found

1. **Low, text, corrected: `autobuild/FINDINGS.md`, TIMPVG-F2.** The entry was marked repaired, but still said that the call "then fails closed" and
   proposed a repair as if none had been made. It is now in the past tense and names what is left (point 2).
2. **Low, not repaired: the slow way has no bound of its own.** When the mark is cut, each text is searched alone, about 20 microseconds a text. Measured on
   the function alone: 1,000 rows of 20 cells 375 ms instead of 25; 1.7 million empty texts (about 5 MiB) 34.7 s instead of 0.6, with the one thread held.
   Main's cleaning of the output costs the same (33.8 s). For `body.read` it is new: there such a call was refused at once
   (`response_unreadable`). `datasources/rows.ts` allows cells up to 20 million characters, a list item counted as 8, so lists of that size
   can pass. It needs a tenant's own password with a private-use character, a very large answer and the rare hit (about 1 call in 1,000).
   The brief gives the lines "exactly", so I left them. Repair, if wanted: a few fresh marks before text by text.

## The three functions side by side

Cut out of `06cb95d67` (main), `bdcaf5422` (before) and now, with the real `redactSecrets`. Reference: main's `cleanJson`, text by text; for
`numbers: true` the same with a number that holds a value as null. Compared as JSON text and by deep equality, with and without `numbers`.

Each row is 40,000 runs, but for the last two. "Planted" puts characters of the secret into the mark.

| Secret | Random mark: before threw | Planted mark: before threw | New: wrong or thrown |
|---|---|---|---|
| none with such characters (4 sets: plain, digits, quotes and `é`, two values) | 0 | not run | 0 |
| one character alone | 38 | 33,394 | 0 |
| at the start | 2 | 12,804 | 0 |
| at the end | 0 (new: cut 2) | 10,098 | 0 |
| inside | 0 | 0 | 0 |
| several values and characters | 48 | 25,054 | 0 |
| password and `user:password` | 39 | 33,404 | 0 |
| U+E000 and U+F8FF | 83 | 33,393 | 0 |
| after a lone surrogate | 4 | 9,328 | 0 |
| each of the 6,400 characters, and a plain one (122 runs) | 97 | not run | 0 |
| the 6,400 as one value (600 runs) | 0 | not run | 0 |

- The new function took the slow way in exactly the planted runs in which the old one threw. Where the old one did not throw, it was right too.
- Main's `cleanData` (used by `body.read` and `readError`) against the new one with `numbers: true`, 60,000 runs: main threw 18 times, no other difference.
- Depth: 1,000 levels all three answer; 100,000 all three throw a `RangeError`.

## The count fits and a text still moved

It can happen, but only when a text of the answer already holds characters of the mark. With marks and texts forced to two private-use characters,
30,092 of 400,000 runs moved a text, for example the mark eight times U+E002 and a text that is U+E002. Of the half whose texts hold no such character: 0.
The reason: `[secret]` holds no private-use character, so cutting only shortens a run of marks, and a shorter run holds fewer of them.
With the real mark an answer would have to guess it: about 1 in 6,400^8 for each place in the text, since the mark is drawn after the answer
is read. This limit is on main too. The builder's reasoning in the report is right.

## `body.read` and `errorDetail`

Read: both catch what `cleanData` throws. In the rare case they now give cleaned data and a cleaned detail. Both are cleaned with the secrets the
request carried, so nothing uncleaned gets out. The size limit of a detail is still checked after the cleaning. DECISIONS says this correctly.

## Planted faults

Each in the real file, which was put back after and compared byte by byte. Run: `a cut mark` and `output cleaned at once` (12 tests).

| Fault | Red |
|---|---|
| `joined` always taken | 7 (the builder counted 6: whether the 5,000 calls of the second value meet a cut is chance) |
| the mark a fixed string | 6 |
| the old throw put back | 6 |
| the mark drawn before the texts are known | 1, the test for it |
| `Math.max(1, …)` left out | 0: it changes no result, since no texts give no texts either way |

The writes are off only in the 5,000-call tests and the three with a planted mark; a test checks that no call was recorded there. The other tests use the
real database and the local server.

## Checks

- `packages/server/test/connectors` and `run.test.ts`: 16 files, 481 passed, 0 failed. `output cleaned at once` 4 and `a cut mark` 8 passed.
- Type check of `call.test.ts`: 0. After my change: `--only typecheck` 0, `--only lint` 0, `--only check` 0. The tests ran before it; it changes only FINDINGS.
- No full `pnpm verify` (gate note). No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.
- My throwaway files are deleted and nothing I started is running. `autobuild/state.json` was modified before I began; I did not touch it.
