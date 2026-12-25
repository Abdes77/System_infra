STATUS: DONE

# TAS1S06a · Confirming a proposal of a turn, once

Verify: exit 0 in 2599 s

One full run (`.tmp/tas1/verify-TAS1S06a.log`: `Test Files 2648 passed | 34 skipped`, `Tests 115467 passed | 63 skipped`; this step adds 49 tests and no skip). Nothing was edited after it started.

## Done when

All cases are in the new `packages/server/test/assistant/turn-confirm.test.ts` (49 tests) with a real database, record store, turns and workflow runs. Command: `npx vitest run packages/server/test/assistant/turn-confirm.test.ts`: `Tests 49 passed (49)`. "Killed" is an error thrown by a check that `commitChange` makes before the save or before the mark; no process is killed.

- **Two confirms at once, ten times over, each kind**: "create / update / workflow: one save, one audit row, one answer, ten times over".
- **Killed at begin, after the save, before the mark; begun by the old code**: "at begin, the next confirm saves it", "before the mark, it is shown and answered as saved" (3 kinds each), "begun by the old code, before and after the save" (3 kinds, past its hour), "an internal error of the store after its commit". After the save and before the mark are one interval: nothing is written between them.
- **Role taken away after the save**: "saved and killed: `confirmed`, and nothing is named" (3 kinds). `confirmProposal` answers `{}` there, as in the chat. **An error after the commit never says `failed`**: "an error after the save never says `failed`" (3 kinds, `TenantBusyError`) and the store's internal error above.
- **Cancel between the look and `running`, a lease another call took**: "a cancel / a lease another call took / an end between the look and `running`: nothing starts" (every kind). **Put back by the test and edited up to the same version**: "the same version number with other content: refused, nothing saved".
- **A new turn confirms a proposal of an ended one**: "with its entry, and the audit row says so"; "entry and `running` together or not at all"; "with another call's lease, a cancelled turn or a colleague's: nothing".
- **Through `ai.actionConfirm`**: "a working turn, and a cancelled one before its end: `not_open`"; "a create of a turn that ended `access_changed`: `answer_withheld`" (the test writes that end, with overflowed grounds, as TAS1S03c will); "a colleague's id: `NOT_FOUND`".
- **`confirm_first`, `expired`**: "waits while the first is open or `running`, then works, and the link is there"; "is shown `expired` when the first is dismissed, failed or over, and so is what follows".
- **The chat's suites**: no file under `packages/server/test/ai/` changed; `npx vitest run packages/server/test/ai` with the turn tests passes, and the full run holds them.
- **Phases**: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. One test case was corrected after them; the full run covers it.
- **Do the tests see a fault?** I broke the code in 23 places, one at a time. 22 turned a test red. The one that did not (the access digest of the turn for a row already begun) got a case, which now turns red.

Deviations:

- **"One statement"**: the `update` that sets `running` checks state and hour. State and lease of the turn are checked by `lockTurn` just before it, in the same transaction, which keeps the turn locked to its end.
- **The lease is asked for a start only.** A row that is `running` is finished by a call that was cancelled or lost its lease ("what was `running` before it is finished"). It still has to bring a lease of the proposal's own turn, and that turn's digest and grounds are checked.
- **A repeat refused because of access, grounds or quota is `failed` too**, when no evidence is found; otherwise the row would stay `running` for good. A refusal given before the row is read (`feature_off`, support session, preview, read-only workspace) marks nothing. So with `ai.actions` switched off a begun row stays `running`, though the brief lists "feature gone" under `failed`; `workflows.core` gone does give `failed`.
- **A restore is also noticed one or more saves past the expected version**, where the store would merge. The brief names only the equal number.
- **Audit**: `turnId` is in all audit rows and events of a turn's proposal, `decidedBy` in start and confirm. A proposal of the chat has neither: its frozen tests compare the whole detail.
- **Outside "Owns"**: `turns-support.ts` got `endedOf`, moved from `turn-proposals.test.ts`, which uses it now. `refusalError` needed no change: `confirm_first` is an issue at `proposalId` like the others.

For later steps:

- **All callers with a lease** (TAS1S03b, S06c, S08): `confirmProposal` throws `TurnLostError`, not a `ProposalRefusal`, when a start finds the turn lost.
- **TAS1S03b**: `decidedBy` of a row begun by the old code is null; pass `'user'`.
- **TAS1S08**: with `begun: 'now'` a refusal by quota, access or grounds leaves the row `running`, ready for `reopenProposal`; a refusal of the store marks it `failed`.
- **TAS1S06b**: the comment of `ai.actionConfirm` in the contract does not name `confirm_first` yet; that step owns it.

Skipped: none; the step has no live check.

Rule 14: no search; the step is special to the product. Nothing was copied.

Reuse: `confirmProposal` stays the only function that carries out a stored proposal. `performAction`, `carriedOut`, `settle`, `checkGrounds`, `closedFor`, `digestOf`, `lockTurn`, `readTurn`, `commitChange`, `quotaRefusal`, the store's `get` and `history`; in the tests `storeInTurn`, `addCalls`, `cancelTurn`, `registerPreCommitCheck`, `crmWorkspace`, `contextOf`, `turns-support.ts`.
