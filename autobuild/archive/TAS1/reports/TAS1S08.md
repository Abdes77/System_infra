STATUS: DONE

# TAS1S08: saving without asking

Verify: exit 0 in 4,086 s on GitHub, not on this machine: job `verify` of run 52726698918 on head c758a900f (order 1031: GitHub's run stands for the local full run). All jobs green: static, tests 1 to 8, browser 1 to 3, second-factor, e2e. The head holds TAS1S08, TAS1S09b and TAS1S10a together, one run for all. Job `tests (3)` was red in the first attempt and green when it ran once more on the same head: `packages/inbox-widget-client/test/attacks.test.ts`, "attack-storage", ended at its 5 s limit; not of this track, and green 3 of 3 alone. The run before it (52710828782, on 1800b874b, TAS1S08 and TAS1S09b) was red twice in one case of `apps/client/test/read-only-banner.test.tsx`, a chance red of main (finding TAS1-V4), repaired there by pull request 315.

No full `pnpm verify` was run here. On the final code: `node tools/verify.mjs --only typecheck` (ok in 115.6 s), `--only lint` (ok in 47.0 s), `--only check` (ok in 196.1 s), each exit 0.

Precondition: `decide.ts run.ts card.ts permit-forms.ts` are there and `takeCovered` is in `assistant/index.ts` (TAS8 is merged). The feature key `assistant.autosave` stays off.

## What was built

- `packages/server/src/assistant/turns/autosave.ts`: `saveOrPropose` (the one way of every proposal of a tool), `finishUnasked` (carry out, or open again), `mayStillSave` (the last look, asked by `confirmProposal`), `stillMeant` (names, exact version, changed since the message).
- `packages/server/src/assistant/state.ts`: the state of now (mode, features) and the read of the user's settings, moved out of `procedures/assistant.ts` so that a request, a turn and a save ask the same code.
- `ai/actions.ts`, `ai/proposals.ts`: the last look in `confirmProposal`, `ai.action_auto`, the new hour in `reopenProposal`, a press that takes over what the switch began. `tools.ts`, `resume.ts`, `yes.ts`: the calls.

## Done when

Command: `npx vitest run packages/server/test/assistant/turn-autosave.test.ts` (72 tests) and `.../one-path.test.ts` (15 tests). Last run, with `rules`, `reactions`, `turn-confirm`, `turn-resume` and `ai/model-callers`: `Test Files 7 passed (7)`, `Tests 244 passed (244)`.

- **Four languages, update and create**: "switched off, and one closed sentence": one version, the store's row and `ai.action_auto` (exact detail, `decidedBy: 'switch'`, the command id of the version the store wrote), `confirmed`. Cards: switch on, no permit, one value more, another value, a workflow, a webhook, an `always` action.
- **In one step**: "one step" (the same change twice and through both tools; 25 creates: 1 save, 19 cards, 5 refused; two orders: 0 saves, two cards; calls at the same moment, ten times over), "a turn that has saved 20 times, and the 201st save of a day", "while the store of the counter is down", "stopped in between" (cancel and lost lease before the transaction: nothing stored).
- **`confirmProposal` itself refuses**: full `records.count`, support session, preview, restricted workspace: 0 records, an open card, and the permit's entry is used, so the row had been `running`. A text given cut: `cut_value`, nothing stored.
- **H13**: record, reference, person and option renamed and the name given to another, between the permit and the save, and between the transaction and the write; a colleague's change of another field, by name and with "this": a card each time. The same four changes with nothing renamed are saved.
- **0 requests for a permit**: switch on, no row of settings, `ask_always`, feature gone, something reacts, workflow, webhook, `records.remove`, and `notifications.prefsSet` (class `write` without `covers`, instead of `print.render`, which needs a print page).
- **After second 22, proposed again**: still that card, `saves` 0, entry unused. An entry used between the look and the transaction: one open card, none `running`.
- **Killed** when stored, before the store's write and before the mark: one save, one `ai.action_auto`. With the setting, the mode, the feature, a new reaction or twenty hours in between: an open card with a new hour, dismissed in one turn and confirmed with `decided_by` `user` in another. The same five between the transaction and the save. `once` stays `running`, `safe` becomes `unknown`; neither is run nor a card again.
- **4 modes x 4 kinds**: saved only with `on`, and only create and update (the action is `print.render`).
- **`one-path.test.ts`** parses the source and finds each of ten sample second callers (also renamed, handed on, or of a whole module). `sort-file.ts` is looked at as soon as it exists.

I broke the last look and the limit of 20 on purpose: 7 tests turned red.

## Suites around the change

- `packages/server/test/assistant`, `test/ai`, `test/ai-eval`, `test/isolation/assistant.test.ts`: 92 files, 3902 of 3904 passed. The two red ones (`rules`, `reactions`) came from this step, are corrected below and pass. After that run only test files were changed.
- 30 source files loaded each alone in a new process: none fails through the new import circle.
- No test ended at its 5 s limit.

Verdict on the two open questions of the reviews: a press that finishes what the switch began is `user` when nothing had been saved, and stays `switch` when the killed call had saved it. A "yes" after a turn that saved by itself goes to the model; one whose save is still unsure is answered as before.

Deviations:

- **"One save, one card" for one entry**: two equal calls have the same `turn_key`, so the second gets the first one's row and no second card can appear. The test sends the same change twice and another change beside it: one save, one card. The case "entry used in between" is tested by itself.
- **The last look is all of "Deciding", not only `stillMeant`**, and stands inside `confirmProposal`. So going on after a kill needs no rules of its own.
- **A cancel between the transaction and the save** leaves an open card. A lost lease touches nothing.
- **The day is counted before the names are looked at**, as the brief orders it, so a card because of a name uses one of the 200.
- **Without the feature in the request's own context nothing more is asked**; one that comes during a request counts from the next.
- **Stand-ins in the tests**: the options "published since" and the "new workflow" that appears in between. A workflow and a webhook that were there before are real.
- **Tests of earlier steps changed**:
  - `turn-confirm`, `turn-end`, `turn-expire`, `turn-resume`: rows begun "by the switch" without a permit are now begun by `words`. They test what any call with a lease does; by the switch such a row may no longer be saved.
  - `turn-stop`: the state has the new member `autosave`.
  - `rules`: "one file writes the switch" searched for any mention of the table. It now searches for writes, and lists the one file that reads.
  - `reactions` (F-50): the list of all jobs now loads every reaction, so the process with some missing loads two jobs only.
  - `permit-support`: `permitWorld` takes further configuration. `model-callers`: the row of `permitOf` names `assistant.send` and `assistant.continue`.

For TAS8: a member of `Actor` that says "by the assistant, without asking", so that the store's own audit row can say it too.

For the next steps: a turn killed right after the transaction that nobody continues ends with a `running` proposal, as before this step. Its user can confirm it but not dismiss it.

Skipped: none.

Rule 14: no package search, the step is special to the product (limits, rights, asking, audit); the loop is the AI SDK's. `@swc/core`, installed already, parses the source in `one-path.test.ts`. Nothing was copied.

Reuse: `decide`, `takeCovered`, `reactsTo`, `resolveName`, `resolvePerson`, `lookOf`, `savesKey`, `countDailyKey`, `permitOf`, `storeInTurn`, `confirmProposal`, `reopenProposal`, `publishedConfig`; no second copy of any. `decide`, `takeCovered`, `permitCovers`, `reactsTo` and the reader are unchanged. NOT FROM BLOCKS: no screen in this step.

## The gate of this step (written by the track's session)

The gate at 11:12 UTC on 30 December 2026 was refused before any check ran: its guard still compared with 07:21 UTC, when this step was issued, and since then the branch had got TAS1S10a's scripts in `tools/kpi` and main's archiving of TUI08's run files, which bear the names of ours. The step was issued again with `ab.mjs takeover` and `next`, so that the guard compares with the tree of now. Checked by hand beforehand: the build commit of this step touches none of its protected paths, nor the plan, the state, the briefs or the build tooling.
