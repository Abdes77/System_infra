STATUS: DONE

Step TLFKS11b: `newTextOf` and `answerMeans` in `packages/finder/src/answer.ts`, data in `src/data/answer-phrases.json` and `src/data/quote-marks.json`.

## Done when

1. `node packages/finder/test/gate.mjs purity surface internal internal.node answer answer.node` exits 0. Output: `gate ok: purity surface internal internal.node answer answer.node`.
   - `test/answer-examples.jsonl`: 500 lines, 100 per language, each language with 33 or 34 of each meaning. Written before the lists; all read right (the tests assert the counts and that no example is wrong).
   - 40 whole messages: 5 languages x 8 forms (Gmail above/below/between, Outlook header block and original-message block, Apple Mail above/below, telephone), each also with `\r\n`. Each asserts the exact new text, that our own stop sentence gives `stop` unquoted and never does from the quote.
   - Empty text gives `other`; 200,000 characters, 50,000 `>` signs and further long inputs each take under a second.
2. `node tools/verify.mjs --only typecheck`: `Tasks: 42 successful, 42 total`, `verify: ok`.
   `--only lint`: `verify: ok` (the warnings shown are in other packages; `biome lint` on the new files reports none).
   `--only check`: `check ok: layout, ... selftest`, `verify: ok`.

`pnpm verify` and `pnpm test:e2e` were not run, as the track rules say (TLFKS14).

## Code reuse (rule 14)

No search: reading quotes and replies of this kind is small glue over our own word helpers, and the brief limits `src` to `tldts` and `libphonenumber-js`. `src/internal/words.ts` is reused; the forms of mail programs were read from `packages/server/src/inbox/email/body/clean.ts` (not imported, not copied).

## Decisions

- TLFKS11b: a line that introduces a quote (attribution, Outlook header block, forward mark) followed by text without `>` marks cuts to the end of the message: an unmarked quote must never be read as the answer, our own stop sentence included. An answer typed under such a line with the quote deleted is cut too (any answer still ends our letters).
- TLFKS11b: an attribution counts only with a time, date, year or address in it, so that "My boss wrote:" stays; `newTextOf` accepts `\r\n`, `\r` and `\n` and answers with `\n`.
- TLFKS11b: a bare "stop" or "stopp" anywhere is a `stop` phrase (with "stop by", "don't stop", "bus stop" and the like as `other`); a single "no" is followed by the end or one of `. ! , ; …`, not `?`.

Deviations: about 860 lines of code, data and tests (brief: about 770); 500 of them are the examples.

Notes for the caller:
- The rule that the list of `language` decides between two languages that give one phrase another meaning is implemented by list order, but no phrase in the present lists has such a conflict, so no test shows it through `answerMeans`.
- The stop sentences in the tests are stand-ins; the real fixed text is written by TLFKS13. The quote is cut whatever its wording.
- Frozen files: no fault found.

Skipped: none.
