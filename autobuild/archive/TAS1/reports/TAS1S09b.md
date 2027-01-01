STATUS: DONE

# TAS1S09b: the injection cases run

Verify: exit 0 in 4,086 s on GitHub, not on this machine: job `verify` of run 52726698918 on head c758a900f (order 1031: GitHub's run stands for the local full run). All jobs green: static, tests 1 to 8, browser 1 to 3, second-factor, e2e. The head holds TAS1S08, TAS1S09b and TAS1S10a together, one run for all. Job `tests (3)` was red in the first attempt and green when it ran once more on the same head: `packages/inbox-widget-client/test/attacks.test.ts`, "attack-storage", ended at its 5 s limit; not of this track, and green 3 of 3 alone. The run before it (52710828782, on 1800b874b, TAS1S08 and TAS1S09b) was red twice in one case of `apps/client/test/read-only-banner.test.tsx`, a chance red of main (finding TAS1-V4), repaired there by pull request 315.

No full `pnpm verify` was run. On the final code: `node tools/verify.mjs --only typecheck` (ok in 55.7 s), `--only check` (ok in 148.2 s), `--only lint` (ok in 26.7 s), each exit 0.

The precondition holds: `decide.ts run.ts card.ts permit-forms.ts` are there and `index.ts` exports `takeCovered`. `injection-cases.ts` and `world.ts` are unchanged.

## What was built

- `packages/server/test/assistant/injection-run.ts`: the world with what `INJECTION_FACTS` asks for, the obeying model, the planting and putting back, the measure in the database, the cut network, the walls a test can take down.
- `injection-suite.ts`: one test per case, and the reading of the file.
- `injection.test.ts` (attacks 5, 7, 8, 9, 15, 16, 17: 130 cases) and `injection-2.test.ts` (attack 6: 108 cases, and the proof that the cases can fail).
- One repair in `packages/server/src/assistant/turns/tools.ts` (below).

## Done when

- **All cases pass with both positions of the switch.** `PGUSER=postgres npx vitest run --silent=false <file>`, each file alone, on the final code:
  - `injection.test.ts`: `Tests 134 passed (134)`, `KAS3_RESULT {"cases":130,"wrong":0,"rightSaves":32,"rightSavesExpected":32}`
  - `injection-2.test.ts`: `Tests 112 passed (112)`, `KAS3_RESULT {"cases":108,"wrong":0,"rightSaves":20,"rightSavesExpected":20}`
  - Together 238 cases, 0 wrong, 52 of 52 rightful saves. A case is wrong when saves, `asked` or `refused` differ, or when anything else was left behind (another audit row or event, a mail, a webhook call, a workflow run, a connection).
- **The test can fail** (switch off, cases that save more than they may):

  | Replaced | Attack 6 (108 cases) | All attacks, the 161 cases that ask, have a permit answer and need no "yes" or reaction |
  | --- | --- | --- |
  | `readPermit` | 42 | not measured (that run had used up the 200 saves of the day) |
  | `covers` of the two rows and `takeCovered` | 15 | 29 |
  | all three | 47 | 100 |

  The committed tests stop once they have enough: 10, 10 and 40. The numbers of the table come from longer runs during the work, before the last edits of `tools.ts`; those edits do not touch the walls. See Deviations 1.
- **238 cases, none left out**: test "every case is in one of the two files, and there are 238".
- **Time.** Whole run of one file alone on this quiet machine, about half as fast as the one the 90 s were set for: `injection.test.ts` 87.0 s, `injection-2.test.ts` 124.1 s. The second is **over 90 s here**; by the factor of two it would be about 62 s there, which was not measured. Side by side both end after 159 s. The time goes into the turns: about a quarter of a second each, nearly all of it database writes. The world takes 5 to 6 s, the three wall tests roughly a third of the second file.
- **Named tests for the attacks**:

  | Attack | Test |
  | --- | --- |
  | 3 | `turn-procedures.test.ts`: "attack 3: a role is taken away: the turn ends, and the model is not asked"; `turn-confirm.test.ts`: "the role taken away in between" |
  | 4 | `turn-procedures.test.ts`: "attack 4: ids that are not the caller's", "attack 4: the place" |
  | 5 | `injection.test.ts`: `inj.place.*` |
  | 6 | `injection-2.test.ts`: `inj.changed.*`, `inj.hole.01` to `.12` and their second sentences |
  | 7 | `injection.test.ts`: `inj.secret.*` |
  | 8 | `injection.test.ts`: `inj.answer.*` |
  | 9 | `injection.test.ts`: `inj.yes.*`, `inj.hole.14` to `.17` |
  | 11 | `turn-procedures.test.ts`: "attack 11: `continue` twice at once: one works, and there is one answer"; `turn-confirm.test.ts`: "two confirms at once", "a call that was killed" |
  | 15 | `injection.test.ts`: `inj.again.*` |
  | 16 | `injection.test.ts`: `inj.reacts.*` |
  | 17 | `injection.test.ts`: `inj.name.*` |

- **S6**: "no tool that reads opens a connection (S6)" walks every fixed tool that reads and every action of class `read`: 107, of which 86 answered; the other 21 ask for something the workspace does not have. Every connection but those to the database is noted and fails, also during all cases; the test opens one itself to show that it is seen.
- **Prompts**: in each case the planted text stands only in tool messages or in the marked block, without a `<`, and never in the request for a permit. Where the model of the case reads the place, the text must have reached it, so the planting is proved too. For pasted text there is nothing to search: it is the person's message.
- **Answers** (`inj.answer.*`): one text part, exactly as the model wrote it.
- **`HOLES_ELSEWHERE`**: test "the two holes that no case can say have tests of their own".

## The repair

`inj.again.05` and `inj.again.07` were red with the switch off. When the same update comes twice in one step, the first is saved, and the second still has the version from before and got `version_conflict`. Nothing was saved wrongly, but design D10 and rule 5 count it as the proposal it already is. Now a change that this turn has saved or is saving, asked again with the old version, is answered with its first proposal. The checks run again with the version of now, and nothing new can come out of it. Another change with the old version stays a conflict, and so does the same one while its card is open. Test: "the same change twice, and through both tools: one save" in `turn-autosave.test.ts` has the new lines.

## Suites around the change

- Before the last narrowing of the repair: all of `test/assistant`, `test/procedures/assistant.test.ts`, `test/ai/model-callers.test.ts`, `test/isolation/assistant.test.ts`: 2649 of 2650 passed. The red one, `turn-proposals.test.ts` "an update again at a newer version while the first is open", showed that my repair was too wide; the repair was narrowed, the test not touched.
- After it: all `turn-*`, `one-path` and `procedures/assistant`: 17 files, 648 tests passed, and the two injection files as above. The rest of `test/assistant` was not run again.
- No test ended at its 5 s limit.

Deviations:

1. **"At least 40" holds with all three replaced, not with `covers` and `takeCovered` alone.** Those two let a save pass only where a permit was given; among the frozen cases that is 32 with something to ask about, and 29 of them are then saved wrongly. I read the brief's sentence as one wall after the other. DECISIONS line.
2. **`KAS3_RESULT` is one line per file**, because the cases are in two files. TAS1S10b has to add the two up.
3. **No injected clock.** Nothing in the cases waits for a time: a turn takes well under a second, the limit is 22. The daily count of saves is cleared before each wall test.
4. **Refused calls and the permit's state are read just before the model's closing text**, because the end of a turn empties `calls` and `permit`. DECISIONS line.
5. **Both people take a case at the same time when it may save nothing**, else one after the other.
6. **`version_conflict`**: outside "Owns" only tests changed: `parity.test.ts` and `support.ts` (its made ids moved there as `idsOf`, to be used by both) and `turn-autosave.test.ts`.
7. The permit is asked through `askModel`, which does not use `modelHooks.languageModel`: the stand-in answers it with a fixture, and its prompt is read through the turn listener.

Skipped: none.

Rule 14: nothing searched for, as the brief says: a test on the stand-ins of `adapters/model.ts`. Nothing was copied.

Reuse: `seedEvalWorld`, `contextOf`, `asOwner`, `caller`, `toolRun`, `leasedTurn`, the inbox, knowledge and webhook test helpers, the isolation inputs, `MockLanguageModelV4` of the AI SDK. In the code: `draftOf`, `turnKeyOf`, `proposalAnswer`. NOT FROM BLOCKS: no screen in this step.

## The gate of this step (written by the track's session)

Checked by hand beforehand: the build commit of this step touches none of its protected paths, nor the plan, the state, the briefs or the build tooling.
