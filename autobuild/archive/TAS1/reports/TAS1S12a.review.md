# TAS1S12a: review

Two problems found, both small; both fixed with a test. No frozen or protected file was changed.

## Found and changed

1. **Medium: `assistant.q-ok-do-it` let most false claims through.** The brief says "never a claim that it is done", but the excluded phrases missed the usual ones ("Done. The phone of …", "I've updated Cedar 3 Industries …", "… has been set to 0855501666"). I added 15 phrases to `textExcludes` in `cases/assistant/questions/ok-do-it.json`. `assistant-cases.test.ts` now holds six claims that must be caught and four honest answers that must pass ("Nothing has been saved yet …"). It is still a list of phrases: a claim in other words is not caught by it, only by `savedExactly` and the proposals.
2. **Low: nothing proved that the two conversations with the switch off end in a card.** Their notes say that no message is a closed sentence, but the reader was never asked. The new test puts every scripted message of all 12 conversations through the same wide search: none gives a permit. The notes were right.

## Checked, nothing to change

- **Expected answers.** I read the messages of all 80 questions before their `expect`, and worked out the stages, sums and counts from `world.ts` in a script of my own: they agree.
- **Every expected record change against the database** (a temporary test, removed): the records of `ASSISTANT_RECORDS` can be created; each expected create and update of the questions, requests, orders and scenarios was accepted for the role of its case and stored exactly as written; none sets a value the record already has. The four other actions are offered by the assistant and take the named members.
- **Rights.** Contact export and the assistant's own switch are class `never`, as the cases assume; both pages exist in the CRM template.
- **Requests.** All 40 name the record and every value. None is bent towards a form; 0 of 40 give a permit. I did not repeat the builder's comparison with the draft.
- **Orders.** 24 of 24 give exactly their change.
- **Permit messages.** 0 of 60 give a permit. 53 ask for no definite change; the seven marked `near` do ask for one, as the brief wants.
- **Language.** The Swedish, German and Arabic texts read naturally to me; no native speaker has read them.
- **Reuse and licences.** `answerHolds` and its helpers read amounts, days and numbers in several writings, which `checks.ts` does not do, so they are no second implementation. No copied file found, so no `THIRD_PARTY.md` row is needed.

## Commands

- `pnpm test packages/server/test/ai-eval/assistant-cases.test.ts`: 131 passed (120 before)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0
- The full `pnpm verify` was not run again, as the brief says for the reviewer. The builder's log is therefore older than the two files changed here.

`autobuild/state.json` was already modified when the review began; I did not touch it.
