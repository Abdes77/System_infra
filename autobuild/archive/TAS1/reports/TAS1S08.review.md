# TAS1S08: review

Two problems found and fixed, one test added. No frozen contract file was changed by the step or by this review.

## Found and fixed

1. **Medium: a save with rights the user no longer had.** The last look (`mayStillSave`) read the switch, the mode, the features and the reactions again, but not the user's rights: those of the context are as old as the request, and a call works up to 25 s. A test that took every role away between the transaction and the save, or after a kill, got `confirmed: saved`. A press is a request of its own and always had the rights of now. Now the access is read again (`ctx.freshAccess`) and its digest must be the turn's; without a way to ask, it is a card. Roles still come through the role cache (30 s), as for every request.
2. **Low: a save after second 22.** The clock was asked before the transaction that stores the proposal, not after it; that write can wait for a lock. A test got a save past second 22. Now the row is opened again at once.

Tests, each red before the fix: "the rights of the user" (two cases, in the list of changes after a kill and between the transaction and the save) and "after second 22, which came while the proposal was stored".

Added: a whole message through `assistant.send`, sent twice: one save, told as `confirmed`. The step had no test of the real way in with the feature on.

Changed files: `packages/server/src/assistant/turns/autosave.ts`, `packages/server/test/assistant/turn-autosave.test.ts`, one sentence in `docs/ARCHITECTURE.md`, two lines in `docs/DECISIONS.md`.

## Looked at, nothing to change

- **What orders a save**: only the used entry of the turn's permit, compared with the stored action. The values of the action are the model's, but must equal the entry, which code reads from the typed sentence. A record, a file or a pasted passage gives no entry.
- **Second save for one order**: the entry is taken under the turn's lock; the same change has the same key; a failed save keeps its entry used; a repeat has the same command id.
- **Second path**: `performAction` and `runAction` with an approval are called from `confirmProposal` only; by the switch it never starts an open card, and a row without a permit is opened again.
- **Cancelled, lost, killed**: read `finishUnasked`, `resume.ts`, `end.ts` and `yes.ts` with a press beside them. No way to a second save or a save after a cancel was seen beyond the short time between the last look and the store.
- **Tests of earlier steps that changed**: `turn-confirm`, `turn-end`, `turn-expire`, `turn-resume` begin their rows by `words` in place of `switch`. They still prove what any call with a lease does; what the switch does is proved in `turn-autosave`. `rules` still finds a second writer of the settings and now lists the reader too. `reactions` (F-50) still proves that a process without all reactions says yes. `turn-stop`, `model-callers`, `permit-support`: no proof lost.

## Left as it is

- A turn killed right after the transaction that nobody continues ends with a `running` row. Its user can confirm it, not dismiss it. The builder reports it too; the job that ends turns has no access of the user to open it with.
- Between the last look and the store's lock a change can still slip through; a DECISIONS line of the builder says so. The last look is several reads long, so a cancel or the switch turned on during it is not seen.
- If a press takes a row over while the switch's own call is just saving it, the audit action can be `ai.action_auto` with `decidedBy: 'user'`. The record is saved once. Found by reading, not reproduced.

## Run on the final code

- `npx vitest run` on `test/assistant/turn-*`, `one-path`, `test/assistant/r*`, `test/procedures/assistant.test.ts`, `test/ai/model-callers.test.ts`: 22 files, 786 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- Not run: the full `pnpm verify` (GitHub's run, order 1031), the rest of `test/assistant` and `test/ai`, and the browser suites.
