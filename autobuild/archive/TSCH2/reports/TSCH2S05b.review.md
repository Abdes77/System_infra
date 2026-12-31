# Review of TSCH2S05b

Verify: exit 0 in 1586 s

1,507 test files passed, 28 skipped; 57,764 tests passed, 50 skipped. The run was made after the last code change, with nothing beside it. After it only this report was written. The run took longer than 1,000 s.

**Independence: not fully kept.** My first command printed `autobuild/reports/TSCH2S05b.md` together with the brief, before I had read the brief's note not to open it. So I knew the builder's own list of open points before I read the code. The finding below is not in that list. TSCH2S08a should count this review as one that saw the builder's report.

## Problem found and fixed

1. **Serious, rare: a refused reply could leave a live booking.**
   - **Cause:** when `bookSlot` failed after it wrote the booking record and before it confirmed the hold (a lost connection), `bookOffered` threw. The turn then did not know that it had made a booking.
   - **Effect:** when the guard refused the reply, nothing was cancelled, the notice did not name the meeting and the error was lost. The sweep would later confirm the hold. I reproduced it: decision `handoff`, record `confirmed`, hold `held`.
   - **Fix:** in `packages/server/src/schedule/booking-callers.ts`, after an unexpected error for a lead or a visitor, `bookOffered` looks up the hold of its own command id. If that booking's record is live, the answer is `booked` with that booking. Otherwise the first error is thrown as before. Users are not affected: they repeat their own `commandId`.
   - **Test:** new case in `packages/server/test/schedule/ai-tools.test.ts`, "a booking whose hold could not be confirmed is known to the turn, and taken back". It fails without the fix and passes with it. The file's other 19 cases are unchanged.
   - One line added to `docs/DECISIONS.md`.

## Checked, no change needed

- **Origin of the ids:** tenant, connection, conversation, lead and mode come from the job, the claim and `readContext`. The features come from the one runtime row `runReply` read. The model route is passed on unchanged.
- **No second implementation:** the tools call only `offerTimes`, `bookOffered` and `cancelBookings`. There is no second model call or loop, and the brief's two greps find nothing.
- **Draft mode:** the turn has `offer_times` only.
- **Refused reply:** only the booking this turn made is cancelled, by its id. A repeated booking, another lead's booking and a cancel made in the turn stay as they are.
- **Provider merge:** with no provider tools, `turnTools` gets an empty `extra`, as before. A name given twice throws.
- **Aborted turn:** a temporary test, since removed, showed that a `book_meeting` still waiting when the turn is aborted books nothing.
- **Ported texts:** the descriptions and `resultText` were compared with the source at the named commit. The `THIRD_PARTY.md` row names the changes.

## Left open, for TSCH2S05c and TSCH2S08a

- **The cancel after a refused reply can itself fail.** The run is then tried again and sees the booking as an earlier one, so a second refused reply leaves it. If the schedule is unbound at that moment, the booking also stays and the notice does not mention it. I read this in the code and did not test it.
- **A turn that dies after `book_meeting`** (a model error or a timeout) keeps its booking. After the last attempt the conversation is handed over without telling the customer of the meeting.
- **The tools are not run through `runReply` here.** The cases call `decideTurn` directly; TSCH2S05c owns the reply-job run.

## Commands run

- `npx vitest run packages/server/test/schedule packages/server/test/inbox/ai`: 31 files, 611 tests passed. After that run only a comment was rewrapped; the full verify came later.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`. `check` ran before the comment was rewrapped, and again inside the full verify.
- `ai-tools.test.ts` alone (vitest JSON reporter): 20 cases passed in 5.0 s.

Frozen contract files changed: none.
