# Review of TIMPU2S04 · Reading and going on

One minor problem fixed, five missing tests added. No frozen contract file was changed and no file was copied from elsewhere.

## Fixed

1. **Minor, error handling: settings that cannot be read made `readPieces` reject.**
   `textModelReady` throws when `AI_TASK_OVERRIDES` is malformed, and that call stood outside every `try`. The brief has a closed list of endings, and the caller would have had an exception instead of one of them. Now the run ends `unavailable`, with one scrubbed log line, nothing sent and the state unchanged (`modelReady` in `packages/server/src/intake/documents/extract.ts`). The server already refuses such a value at start, so this is rare. Test: `ends: unavailable when the settings of the model cannot be read, with no request`; a line in `docs/DECISIONS.md`.

2. **Tests only.** I changed `extract.ts` in 14 places, one at a time, to see whether a test noticed. For four changes none did, and for a fifth (the join of `unread`) only the test of the state's size. The code was right in all five; each now has a test:
   - `ends: more when the daily counter took the time a turn needs; the page is not counted again`
   - `fails: pieces that stay unread are not joined over one that was read`
   - `fails: after an outage the pieces are asked in the order of the document, halves too`
   - `fails: a turn that is given up is ended at the provider too, by our time limit and by the signal`
   - `money: the time limit of the adapter, when it comes before ours, counts the same`

   With these tests each of the five changes is noticed. Four other changes also went unnoticed and got no test. Two change no result: the repeated `number` in `foundForOpening` (`buildOpeningRequest` drops it again) and the check on `refusal` (the adapter gives no object with one). The other two I judged harmless: planning a partly covered piece whole (halves always cover their piece) and applying the later answers of a wave after the 20,000 rows are passed.

## Seen and left as it is

- **A 400 of the provider can finish a document unread.** The brief makes 400 a failure of the piece. From what I know of the provider, not tried here, an account without credit is also answered with 400. Every piece would then be halved down to `unread` and the reading would end `done` or `limit`, both final, at no cost. The step that calls `readPieces`, or the live run in TIMPU2S06B, should look at this.
- The report of the builder contradicts itself: line 1 says DONE and its text says the full verify was not run yet. The note at its end explains it, and `.tmp/timpu2s04-verify.log` ends with `exit 0`. That run was before my changes.
- Nothing cuts the state at 256,000 bytes. As the report says, it stays under by the limits of its parts and the 500 pages of `@erp/intake-docs`.
- `intake.ai` is not checked here, as the brief wants; the caller must do it until the tracks are merged.
- A fallback model can pass the budget by its second asks, as the brief and the header say.

## Checked

- `extract.ts`, `windowFinder` and the two exports of `pieces.ts` against the brief: order of the checks before the first turn, time, opening, waves, halving, `unread`, budget, daily requests, every ending.
- What the adapter and the installed AI SDK throw on a time limit, a network failure and each status, against `outcomeOf`.
- Isolation: the tenant's state is read by id in every run; usage and daily counter are keyed by tenant; two readings share no state. `platform.tenants` knows only `active` and `closed`, so the check on `closed` is complete.
- Leaks: no error is rethrown or logged from a turn; the log lines come from reads that know no word of the document.
- The three points of the review of TIMPU2S02a are settled, each with a test.
- The tests assert real results; none is weakened. `Tests corrected:` is none in the builder's report, and I corrected none.

## Commands

All 12 checks of this step from `autobuild/plan.json` exit 0 after my last change to code, tests and `docs/DECISIONS.md`: 306 tests passed; typecheck, lint and check ok. The full `pnpm verify` was not run again, as the brief tells the reviewer.
