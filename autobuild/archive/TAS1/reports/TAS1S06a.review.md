# TAS1S06a · Review

Two problems found and fixed, each with a test that is red on the builder's code.

## Problems

1. **Serious: a proposal stored as `running` was saved although the one it depends on was not.** `beginProposal` left at `isBegun` before it asked whether every `depends_on` is `confirmed`. A row that `storeInTurn` writes as `running` (`begun: 'now'`, TAS1S08) or its repeat was therefore carried out while the first proposal was still open. The store takes a link to a record that does not exist, so a deal of a company nobody has was saved. No code of today stores such a row outside the tests; TAS1S08 will.
   Changed in `packages/server/src/ai/proposals.ts`: the order is asked of every row that is not confirmed. `confirm_first` leaves a `running` row `running`, so it can be opened again or finished later.
   Test: "one stored as `running` waits for the first too: no link to a record that is not there".
2. **Moderate: a repeat with a feature gone marked nothing.** The brief asks for the evidence first, then `confirmed` or `failed`. With `ai.chat`, `ai.history` or `ai.actions` off, the call was refused before the row was read: a saved change stayed `running`. The report names this as a deviation.
   Changed in `packages/server/src/ai/actions.ts`: a call with `begun: 'before'` looks for the evidence first. A press is still refused with `feature_off` before anything is read and marks nothing, because the frozen test of the chat ("refuses before anything is read") fixes that.
   Test: "begun, and a feature gone: `confirmed` when it was saved, otherwise `failed`" (three kinds).

Two lines were added to `docs/DECISIONS.md`; the second corrects what the builder's line says of `feature_off`.

## Runs

- The new tests on the builder's code: 2 failed, 49 passed. With the fixes: `turn-confirm.test.ts` 51 passed.
- `npx vitest run packages/server/test/ai packages/server/test/assistant`: 68 files, 2853 tests passed. No file under `packages/server/test/ai/` is changed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, on the final code.
- The full `pnpm verify` was not run again, as the brief says. The builder's log (exit 0 in 2599 s) is of the code before these fixes.

## What was checked, by reading the code and the tests

- **Two ways to begin.** `showParts`, `settle`, `lockOpen`, `refuseUnlessProposed`, `markFailed`, `markConfirmed`, `markDismissed` and `owesEnd` know both forms. `isOpenCreate` (`assistant/turns/proposals.ts`) asks only for `proposed`; it reads only the caller's working turn, whose rows have no conversation, and the old code cannot begin those. Left as it is.
- **Pairs** of confirm, dismiss, cancel, expiry, a lost lease, a dead call and a late finisher. No path was found where a save ends as `failed` for good: `markFailed` reads the evidence in its own transaction, and a `failed` row whose command did write is found again by the next confirm.
- **Who may decide.** Without a conversation only a lease of the proposal's own turn, read by the caller's own user id; a colleague's lease finds no turn. The lease id is compared under the lock for a start only, as the report says.
- **Locks**: conversation, turn, proposals by id, also with `also`.
- **Restore.** The restore of today gives every row a version above all earlier ones (`server-admin/src/restore/versions.ts`), so the case of the brief is a second safeguard. For a record past the expected version the check reads the history as the caller may see it, so a version that changed only hidden fields is not seen there. The store refuses that save after a real restore, because its history has a gap.
- **Audit and events** hold ids and `decidedBy`, no values. No secrets, no copied files, no second implementation. No row in `THIRD_PARTY.md` is needed.

## For later steps

- **TAS1S08**: `confirm_first` now comes back for a row begun `now` or `before` and leaves it `running`; open it again with `reopenProposal`. If the first proposal was dismissed or failed, the later row stays `running` until that is done.
- **TAS1S06b**: the comment of `ai.actionConfirm` in the contract does not name `confirm_first` yet.

Frozen contract files changed by this step: none.
