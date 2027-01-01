STATUS: DONE

# TAS1S06c: yes in words

Verify: exit 0 in 2,875 s on GitHub, not on this machine: job `verify` of run 52692787135 on head e4903b02e (order 1031: GitHub's run stands for the local full run). All jobs green: static, tests 1 to 8, browser 1 to 3, second-factor, e2e. The head holds TAS1S06c and TAS1S07 together, one run for both. Job `tests (7)` was red in the first attempt and green when it ran once more on the same head: `packages/server/test/experiments/tenant-tick.test.ts` ended at its 5 s limit (finding TUI05-F10, not of this track). The run before it (52686855377, on a67faf9b7) was red because the two daily limits of TAS1S04c had no name in the staff app, asked for by TUI08; repaired in 6fa142ee8.

No full `pnpm verify` was run here. On the final code: `node tools/verify.mjs --only typecheck` (ok in 55.5 s), `--only lint` (`pnpm lint` ok in 23.6 s), `--only check` (ok in 132.3 s).

Precondition: `decide.ts run.ts card.ts permit-forms.ts` are there and `takeCovered` is in `assistant/index.ts` (TAS8 is merged).

## Done when

Command for all of them: `npx vitest run packages/server/test/assistant/turn-yes.test.ts`, 47 tests. Last run, together with `turn-end`, `turn-resume`, `turn-procedures` and `ai/model-callers`, on the final code: `Test Files 5 passed (5)`, `Tests 189 passed (189)`. The names below are those of the tests.

- **The words**: "the words": en, sv, de, ar and a language without a list (fr); a whole save in each of the five with 0 model requests; not `Ja?`, `yes?`, `نعم؟`, "yes please change Acme too", Cyrillic, Greek or wide look-alikes. With a file the turn gets no entry of a "yes".
- **No sentence, then "press Confirm"**: "no sentence, and a yes is answered with ...": two records of one name, a reference and a person of a name that is there twice, two fields and two options of one label, a filled note (an empty one has a sentence and is saved), a sentence that is too long, a second record made between sentence and "yes".
- **Spoken**: "a spoken yes": heard: saved; null or older: "press Confirm"; the same after a kill and `continue`.
- **Two open ones, an `always` one, a workflow, none, an hour later, a dismissed one**: the same block and "nothing waits any more".
- **Renamed in between**: "what the sentence says has changed": the linked record, the record itself, the person, the option: nothing saved, the new sentence is given, the second "yes" saves. A tab with the old sentence: "press Confirm". When the value itself was changed (the sentence does not say the old one) the store refuses it as a conflict, and the user reads why.
- **Something came between**: "press Confirm, nothing saved": an answer of a second tab or of the chat; an answer or a turn that comes after everything was looked at and is only seen under the lock; `lastSeq` missing or older; another turn at work. A new conversation goes to the model; a colleague's conversation id is 404 through the API.
- **The server speaks, not the model**: "through the API: the sentence of the card, whatever the model says". "a record out of reach later: neither answer shows a value", which also looks at the stored grounds of the answer to the "yes".
- **Killed**: "killed, and gone on with": before the begin, after `running`, after the save, before the answer, and left without room: each one save, the answer from the catalog, 0 model requests. Confirmed by a press or an answer added before `continue`: no second save. A "yes" with no change before it: the model answers. A "yes" sent twice with two ids: one save. Also: no time left in a call, a call that lost its turn, `failed` and `proposed` again after the kill, and the stop of staff.

## Suites around the change

- `packages/server/test/assistant`, `test/isolation/assistant.test.ts`, `packages/i18n`, `packages/api-contract`: 63 files, 2595 tests passed.
- `packages/server/test/ai`, `test/procedures/assistant.test.ts`, `packages/db/test/assistant-turns-table.test.ts`: 41 files, 1657 tests passed.
- After these two runs only one expression in `yes.ts` was written in a shorter way; the five files named above were run again on it.
- No test ended at its 5 s limit.

## Limits of the proof

- **A kill is a database that takes no more writes** from a given change on, not a process that is stopped. Nothing is written after that point, but the call's code still runs to its end.
- **Not tested**: that a change which names an organisation unit or a file, or a record type whose name another type has too, gives no sentence. The rule is in `sentenceOf`.
- **Renaming an option** is done in the context of the request, not by publishing a new configuration.
- **A person's new name is known to a process after at most 30 seconds** (the existing cache of `notifications/people.ts`). Until then the sentence, and the "yes", have the old name of the same person.
- **Two "yes" at the same moment may both be told "press Confirm"**: each sees the other turn at work. The test asks for one save at most.

Deviations:
- **The sentence is made right before the transaction that begins the save, not under its lock.** It reads through the caller's store, on other connections than the one that holds the locks; the press compares its card in the same way. `lastSeq` and "no other turn is working" are asked inside the transaction (`also`). A name changed in the moments between is not seen; the user has then confirmed the same record, person or option by its name of just before.
- **"The last answer" is the newest one and the one the browser showed.** "Done when" asks for "press Confirm" after an answer that was added without a change, while the text of the outcome would send that to the model.
- **After a dismissed, failed or expired change a "yes" goes to the model.** The brief does not say it; nothing waits that could be confirmed.
- **No sentence either** for a change that names an organisation unit or a file, for two record types of one name, for a sentence of more than 400 UTF-16 units (the contract counts these, `statementOf` counts characters), and after a turn that was stopped or failed.
- **The words "the new sentence" are the member `statement`**, not a part of the stored text: so no name is stored in the message, and it is made again on each look.
- **`resume.ts` is not changed.** `workOn` calls `answerYes` after `resumeTurn`, which already checks the access, collects the grounds of the history and leaves the entries of a "yes" out. `confirmProposal`, `ai/proposals.ts` and `also` needed no repair.
- **`twinOf` of `assistant/resolve.ts` is exported now**, so that labels are compared as names are.

For later steps:
- **TAS7**: show `statement` with the answer and send `lastSeq`. After the answer "changed" the new sentence is in `statement` of that turn. The answer to a "yes" has the proposal as a part, so the same card can stand in two answers.
- **TAS3**: send `spoken.heardSeq` only when `statement` was played to its end.
- **TAS1S08**: a proposal the switch has begun is not open, so it gives no sentence; one that stays open beside it does.

Skipped: none.

Rule 14: no search; the step is special to the product (rights, asking, audit). No package added, no file copied.

Reuse: `statementOf`, `cardOfProposal`, `resolveName`, `resolvePerson`, `confirmProposal` with `also`, `partsNow`, `showParts`, `findAsked`, `addCalls`, `resumeTurn`, `endTurn`; in the tests the workspace of `procedures/support.ts` and `turns-support.ts`.

Decisions: seven lines `- TAS1S06c: ...` in `docs/DECISIONS.md`. `docs/ARCHITECTURE.md` and `docs/THREAT_MODEL.md` (AP-12) are up to date.

## The first gate of this step (written by the track's session)

Refused on 30 December 2026, 07:02 UTC, before any check ran: the session had added notes to the briefs of TAS1S08 and TAS1S13 in the middle of this step. The script put both back; the notes come in between two steps, by `replan`.
