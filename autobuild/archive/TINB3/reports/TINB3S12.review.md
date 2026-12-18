# Review of TINB3S12

The step's work is right in what it covers. I checked the documents against the code and the readings of TINB3S11 and found six statements that were wrong or incomplete. All are fixed in the documents only. The step's brief ("For the reviewer") limits the fixes to documents.

## Repair of an earlier review attempt

An earlier review rewrote the wrong lines in place. That broke the "Done when" check that `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/RUNBOOK.md` and `docs/BUILD_REPORT.md` gain lines and lose none. These are shared documents, so other tracks' lines are never rewritten.

The repair:
- I put the step's original lines back.
- I added each correction as a new paragraph, marked "review of TINB3S12", right after the line it corrects.

Now `git diff --numstat HEAD` shows 6, 4 and 2 added lines and 0 deleted lines. The facts of the earlier fixes are all kept. I checked each one again against the code.

## Problems found and fixed

1. **`docs/ARCHITECTURE.md`, "The guard" (medium, wrong behaviour described).** The step listed `replaced_with_fallback` as a repair code. It is a failing code: `GUARD_CODES` in `packages/server/src/inbox/ai/guard/guard.ts`, and `return { failed: 'replaced_with_fallback' }` when no message is left. The inbox hands over at that point; the source sent a stand-in reply instead. Fix: a correction paragraph.
2. **`docs/ARCHITECTURE.md`, "Pause encoding" (medium, F-29 understated).** The step said only that `handOver` holds until released. The F-29 fix does more: a live hold of a member or of the provider keeps its reason and member and only gets the end `'infinity'` (`reply/commit.ts`, lines 71 to 80). This matters because the send-time withhold ignores an `ai` hold. Fix: a "More precisely" paragraph.
3. **`docs/ARCHITECTURE.md`, "The prompt" (low, misleading).** The step said the lead's "other conversations and fields" reach the prompt. In fact only these reach it: the lead's messages through `leadTimeline` (at most 30), its name and its channels. Email and phone serve only the guard's `private_data` check (`reply/generate.ts`). Fix: a "More precisely" paragraph.
4. **`docs/RUNBOOK.md`, "Inbox AI: the daily limit" (medium, an operator would be misled).** The step said a turn past the limit hands the conversation over. In fact the `limit` decision sets no hold (`plainDecision('limit')`, `advance: true`): the message counts as handled and is left to members, and the AI answers the next message once the limit allows. Fix: a correction paragraph.
5. **`docs/BUILD_REPORT.md`, "Reused from main" (low, incomplete).** These items were added from the TINB3 lines of `docs/DECISIONS.md`: `leadTimeline` and the system store, `notify`/`recipientAccess`, the adapters' typing and read receipts, `opted_out_at`, and the time-zone helper of `@erp/money`.
6. **`docs/BUILD_REPORT.md`, "Reviews" (low, imprecise).** I added three things:
   - F-29's severity and what it was;
   - where it is recorded (`docs/security/findings.json`) and the test that closes it (`packages/server/test/inbox/ai/takeover.test.ts`);
   - which Fable second looks are actually owed (rows of TINB3 in `autobuild/FABLE_OWED.md`).

I kept one earlier change to `autobuild/UI_DEFERRED.md`. It is outside the no-deletion check and is still correct: the TINB3 intro now says TINB3S08's two `UI_DEFERRED:` lines are the two spec rows and TINB3S04 adds one.

## Also checked, no change needed

- Every ported file listed in the brief has its row in `THIRD_PARTY.md`, and the copied files keep their source notices. Nothing is copied from n8n, from the projects of SPEC section 4, or under a licence rule 14 does not allow.
- Each `UI_DEFERRED` row names procedures that exist.
- `docs/HOWTO.md` "Switch on AI replies for a channel" matches `inbox.channels.update` `aiMode` and `inbox.ai.settings.set`.
- No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) was changed by the step.

## Checks run

- All "Done when" commands pass, including the no-deletion check, which now exits 0: the `grep` checks, the `THIRD_PARTY.md` loop, `node tools/checks/report.mjs --extras`, `node tools/checks/owner-docs.mjs`, `node tools/checks/findings.mjs --report` and `pnpm check:licences`.
- `pnpm verify`: full run, exit 0 (`verify: ok in 933.1 s`).
