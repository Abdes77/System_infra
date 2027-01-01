STATUS: DONE

# TAS1S06b: confirming any action

Verify: exit 0 in 1,400 s on GitHub, not on this machine: job `verify` of run 52676827709 on head 9a6a6cd31 (order 1031: GitHub's run stands for the local full run). All jobs green: static, tests 1 to 8, browser 1 to 3, second-factor, e2e. The head holds TAS1S05 and TAS1S06b together, one run for both.

No full `pnpm verify` was run here. On the final code: `node tools/verify.mjs --only typecheck` (ok in 69.3 s), `--only lint` (ok in 25.7 s), `--only check` (ok in 140.2 s).

Precondition: `decide.ts run.ts card.ts permit-forms.ts` are there and `takeCovered` is in `assistant/index.ts` (TAS8 is merged).

## Done when

Command for all of them: `npx vitest run packages/server/test/assistant/action-confirm.test.ts`. Last run alone: `Test Files 1 passed (1)`, `Tests 88 passed (88)`; it passed again in the runs of several files below.

- **20 confirms at once; `once` killed after the handler**: "twenty confirms at once" (one test for each `repeat`): the handler ran once, every answer is `done` or `running`, a press after `confirmed` answers `confirmed`. "killed after the handler, pressed again after 3 minutes": shown `unknown`, ran once.
- **A `command` row 20 seconds old**: "an action that may run again": a press answers `running`, the turn's next call finishes it at once. A `once` row does not run again: "killed before the handler".
- **`command` killed after the save**: "a command that was saved by a call that was killed": role taken, feature gone, `ai.actions` gone, mode `off`, quota used up: `confirmed` each time. The four codes that say nothing, thrown after the commit: `confirmed`; before it: `running`.
- **Every row with `repeat: 'command'`**: "every action with a command id leaves evidence". The rows are read from the rules (12 now, 11 at cac16ad20). Not done: not found; done: found; not for a colleague's user id, nor for another command id. `schedule.cancel` has a test of its own with a real colleague.
- **4 modes x 4 kinds by a press**: "the mode staff set for everyone" (16 cases). Stopped between the look and the run, for each `repeat`: `proposed` again, can be dismissed, and runs once later. A `running` row pressed with `off` or `read_only` stays `running`, for all four kinds.
- **Each mode: the old chat, and dismissing**: in the same block.
- **`card_changed` (H18)**: "the card at the press (H18)": a renamed record, a changed option label, a missing hash for a `write` and an `always`, the right hash read again through the API, and an answer and a stored `result` without id or value. The chat's proposals need no hash.
- **Dismiss against confirm, a deleted record, a colleague's id**: "who and what", and "a card that cannot be shown any more" (`expired`). `packages/server/test/ai/**` is unchanged and passes.
- **Attack 19**: "the audit names who, the turn, the action and the type; no field and no value". See the first limit below.

## Suites around the change

- `packages/server/test/assistant`, `test/billing-stage`, `test/schedule/book*` and `test/isolation/{procedures*,whole,assistant}`: 60 files, 3627 tests passed.
- `packages/server/test/ai`, `packages/api-contract`, `test/procedures/assistant.test.ts`, `packages/runtime/test/data`: 77 files, 2436 tests passed.
- No test ended at its 5 s limit.

## Limits of the proof

- **Attack 19 is not shown with a real own field.** The procedures of part 47 are not on this branch. The test puts a field id and a name into the input of a comment and looks for them in the audit rows and events. TAS6 has to test its own procedures.
- **The colleague in the walk** is the same evidence asked with another user id; only `schedule.cancel` is also run by a real colleague.
- **"Quota used up"** is a handler that answers `QUOTA_EXCEEDED`: no action with a command id has a quota at its gate, but for `records.create`, which has a kind of its own.
- **The mode is a stand-in in these tests**, because the real switch is one row for the whole platform.
- The next call of the turn is tried with the arguments that `settledProposals` gives to `confirmProposal`, not through `resumeTurn` with the assistant off.

Deviations:
- **The evidence is in a new file, `ai/evidence.ts`**, moved out of `ai/proposals.ts`. `carriedOut` is `evidenceOf` now, for all kinds.
- **Nearly all evidence is the command log.** The record of a booking and of a message claims the same command id there, so `schedule_holds` and `inbox_messages` are looked at as well as the log, not instead of it: a hold or a message without its record was not saved.
- **A `command` action is not sent again 13 days after it was begun**, and is shown as `unknown` then. The brief does not say this. The log forgets an id after 14 days, and the action would be done twice.
- **A repeat asks no card**, also by a press. What was begun was confirmed with its card.
- **`confirm_first` is answered before the card is compared**, as an existing test expects.
- **An action begun by the switch runs with `permit`, not `confirmed`** (TAS1S08 asks for it).
- **An `unknown` row counts as begun** (`isBegun`), so evidence that turns up later is still found.
- **Two new audit actions and events**: `ai.action_unknown` (event of the same name) and `ai.action_reopen` (`ai.action_reopened`). Every audit row of an action names its `procedure`, as `docs/ARCHITECTURE.md` asks for `personal.*`.
- **Codes of an action the contract has no error for** (`RATE_LIMITED` and the like) are told as `invalid`; `SEAT_LIMIT` as `quota`.
- **Existing tests changed**: `turn-confirm`, `turn-resume`, `turn-proposals` and `turn-expire` send the hash of the card with a press, because it is required now. These four and `turn-end` have a stand-in for the mode, since `packages/server-admin/test/assistant-switch.test.ts` sets the real one while they run. No assertion was changed.

For later steps:
- **TAS1S08**: `reopenProposal(ctx, row, lease?)` answers the result when the action was carried out after all, else null. It does not renew the hour. With `begun: 'now'` a refusal before the run (mode, quota, scope) leaves the row `running` for you to open; a stop inside `runAction` has opened it already. `confirmProposal` lets the switch save records with the mode `ask_always`: that refusal is yours.
- **TAS1S06c**: no `cardHash` is asked with `decidedBy: 'words'`; the comparison under the lock is yours.
- **TAS7**: send `cardHash` with Confirm. After `card_changed` read the answer again. `running` and `assistant_off` are new codes that need a text.

Skipped: none.

Rule 14: no search; the step is special to the product (rights, asking, limits, audit). No package added, no file copied.

Reuse: `runAction`, `inputToRun`, `cardOfProposal`, `cardHashOf`, `assistantMode`, `versionOfCommand`, `triggerKeyOf`, `ruleOf`, `lockTurn`; in the tests the isolation world with its inputs, `contextOf`, `leasedTurn`, `endedOf`.

Decisions: seven lines `- TAS1S06b: ...` in `docs/DECISIONS.md`. `docs/ARCHITECTURE.md`, `docs/HOWTO.md` (a `command` row needs a line in `EVIDENCE`) and `docs/THREAT_MODEL.md` (AP-11) are up to date.
