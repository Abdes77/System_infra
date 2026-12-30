STATUS: DONE

# TIMPVGS10a · What an operation read is cleaned of every secret, with one search for a call

`cleanOf` builds one search and `cleanData` cleans text by text with it: no mark, no draw, no throw of its own. What an operation read is
now also cleaned of the secrets the request carried (MUST-1). H9 proves it for sheets and for contacts, each by itself (MUST-2).

**Second attempt.** The gate refused one line only, mine in `docs/ARCHITECTURE.md`, and put that file back; its list of the exports of
`@erp/egress` lacks `replacer` until TIMPVGS11. No other file differs from the first attempt, so only `check` was run again (exit 0, 108 s);
the other results below are those of the first attempt.

## Measured first, before anything was changed

A throwaway script, nothing beside it, five runs each, CPU time in ms.

| Answer | Secrets | Today, no mark cut | One search, text by text |
|---|---|---|---|
| 1.7 million empty texts | one of 1 character | 291 to 345 | 85 to 113 |
| 1.7 million empty texts | three, about 200 characters together | 273 to 362 | 51 to 89 |
| 1,000 rows of 20 cells of 50 characters | one of 1 character | 30 to 54 | 26 to 55 |
| the same | three | 18 to 22 | 11 to 15 |

Far under "a few seconds", so the step went on.

## Done when

1. **The tests pass.** `pnpm exec vitest run packages/server/test/connectors packages/server/test/intake/sources packages/egress/test`:
   44 files, 2,114 passed, 0 failed, 3 skipped (`egress.live.test.ts`, which needs `LIVE_EGRESS`, as before this step).
   - `output cleaned at once` 7 passed, `one search for a call` 10, `the time of a cleaning` 2, H9 4, A5 7, the content type (N6) 1.
   - Phases: `typecheck` and `lint` exit 0 (run together), then `check` exit 0. The type check of call.test.ts from the gate note: exit 0.
   - No full `pnpm verify`, as the gate note says.

2. **The figures.**
   - Time, the test itself through `callConnector`, 1.7 million empty texts: 0.09 s of CPU with one secret, 0.10 s with three. Limit 3 s.
     With a search for each text (planted), the best of three: 9.5 s and 81 s.
   - Memory: beside the answer only its cleaned copy is held, and that shares every text the cleaning leaves as it is. After a garbage
     collection it was 13.0 MiB for 1.7 million empty texts (one pointer for each), 0.3 MiB for the page, and under 0.1 MiB for 50 texts of
     100,000 characters. So no second copy of all texts is held. The marks needed a list of the texts, the joined text and its pieces.
     The peak during a cleaning was not measured.
   - Side by side with main (06cb95d67), throwaway script, 80,000 generated answers: `cleanJson` with `clean` for each text, and main's
     `cleanData` with numbers cleaned: 0 differences. The cleaning changed 18,440 of the answers and made numbers null in 2,292.

3. **The planted faults are red.** Each was in the real `call.ts`, which was put back after and compared byte by byte.

   | Fault | Red |
   |---|---|
   | the search of whichever call opened last | 1: the bytes and content type of answers that overlap |
   | the search kept in the module, by connector | 16 |
   | the search kept by connection after a secret changed | 2, "after a secret changed" among them |
   | one text of a list skipped | 3 |
   | names not cleaned | 7 |
   | a search built for each text | 3: the count (5,011 instead of 12) and both time tests |
   | `cleanResponse` leaves the headers alone (N6) | 2, the new test among them |
   | the output not cleaned at all | H9 sheets, H9 contacts, both A5 rows with escapes, and tests of call.test.ts |
   | the output cleaned with `clean` only, as before (MUST-1) | H9 sheets, H9 contacts, both A5 rows with escapes, the 3 tests of the `http` connector |

   H9 fails by the leak itself: `escaped: holding the token: expected ['objects', 'fields', 'page'] to deeply equal []` for sheets, and four
   answers for contacts. These two rows were run again for H9 and A5 after I made H9 sharper.

4. **`git diff 06cb95d67 -- packages/egress/src`** is one added line: `export { replacer } from './replace.ts';`

## The tests of `a cut mark` that went, and what holds their rule now

| Test | Now |
|---|---|
| three marks the value reaches into give the cleaning text by text (3 values) | `a named value that ... is cleaned, and no other text`, same values and results |
| after one or two cut marks the next that fits is one pass (6) | gone: there are no passes. `is built as often for thousands of texts as for one` holds the cost |
| none of 5,000 calls rejects (2 values) | gone: nothing is drawn, so nothing depends on chance; one call with each value shows it |
| a mark that is always cut: texts and `{}` stay, a secret beside them is cleaned | `with every private-use character named, ...` |
| the detail of an error and the data of a body | `the detail of an error and the data of a body are cleaned so too` |
| the mark is another one for each call, drawn after the texts | gone: no mark |

`output cleaned at once` keeps its four tests and has three new ones, for the token in escapes. replace.test.ts has a new one: one search used
for 5,461 texts, in turn with another, gives what a fresh one gives.

## Still open

- As the threat model now says: the token with U+0000 inside, split over two texts or over a name and its value, in base64, in lower-case percent hex, reversed.
- A number that holds a token of digits only stays a number in the output.
- The `RangeError` of an answer nested without end still leaves `callConnector` (TIMPVG-F1).
- TIMPV1-F2 in `autobuild/FINDINGS.md` still says that escapes come through. It is another track's entry and not mine to change; that part of it is now repaired.

Deviations:
- A call builds two searches, or three with a `body.read`, not one: `clean`, and `cleanWith` for what the request carried. Each is built once and used for all its texts.
- "The best of three" in the time test stops at the first run under the limit, which settles it.
- In H9 the fault writes a tab's title as the token and its own title, and the fake knows the tab by it. With one name for all tabs every page was refused. The page is asked for with the fields as the hostile answer names them, since other headers are `cursor_expired`.
- The A5 row about escapes escaped one letter. It is now two rows: the first letter, and every letter.

Existing code (rule 14): the search is `replacer` of `@erp/egress`, already there. Nothing was searched for on npm or copied.

Skipped: none in this step.
