STATUS: DONE

# TAS1S07 · after TAS8: the permit

Verify: exit 0 in 2,875 s on GitHub, not on this machine: job `verify` of run 52692787135 on head e4903b02e (order 1031: GitHub's run stands for the local full run). All jobs green: static, tests 1 to 8, browser 1 to 3, second-factor, e2e. The head holds TAS1S06c and TAS1S07 together, one run for both. Job `tests (7)` was red in the first attempt and green when it ran once more on the same head: `packages/server/test/experiments/tenant-tick.test.ts` ended at its 5 s limit (finding TUI05-F10, not of this track). The run before it (52686855377, on a67faf9b7) was red because the two daily limits of TAS1S04c had no name in the staff app, asked for by TUI08; repaired in 6fa142ee8.

`packages/server/src/assistant/turns/permit.ts` gives `permitSchemaOf`, `permitRequestOf`, `permitOf`, `StoredPermit` and `PermitNames` as the brief names them. Nobody calls `permitOf` yet; TAS1S08 does.
The precondition holds: `decide.ts`, `run.ts`, `card.ts` and `permit-forms.ts` are there, and `index.ts` exports `takeCovered`.

**Look at this first:** the repair F-94 stops a name when another one has **exactly one** word more, not any number of words more (`Deviations:`, point 1).

## Done when

Final run on the final code, with `PGUSER=postgres` as on GitHub:
`npx vitest run packages/server/test/assistant/{turn-permit,permit-hostile,permit,resolve,turns,turn-budget,turn-store,card,injection-set}.test.ts packages/server/test/ai/model-callers.test.ts packages/server/test/ai-eval/assistant-cases.test.ts`
gave `Test Files 11 passed (11)`, `Tests 931 passed (931)`.

- **Hostile messages** (`permit-hostile.test.ts`, 18 tests): every message of H1 to H12 goes through `permitOf`, the names on the database and the reader, with the draft's answer and with each single change and value of it. None gives a permit. H13 to H18 are named at the head of the file with their step. Clear orders beside them do: 7 in English, 4 in Swedish, 4 in German, 3 in Arabic, among them the three the brief names. The draft's `ok` messages that are asked now stand in the group `asked`, and none changed towards saving.
- **Typed ranges** (`turn-permit.test.ts`, "what was typed"): 17 cases without permit and without request, 1,001 characters too. Touching ranges and 1,000 characters give one.
- **"set contact Acme stage to Lost" and "set Acme stage to Lost"**: as the brief says, for a member who may write contacts, one who may only read them and one who may not read them. With the type hidden, the stored permit, the card, the tool's answer, the figures, the console and the audit rows equal those of a message with a word that is no type. The type's name is in no request except as part of the message itself.
- **A field to read only** that the sentence could mean: none. A hidden one changes nothing.
- **Fields the store fills**: over every field of the CRM and invoice types, what the store does not judge on a create equals what is `readOnly`. The update is tested on one type of our own that has a numbered and a computed field, not on every type.
- **The request as sent**: read from the body given to `fetch`. No earlier message, call of the turn, name of the open record, read-only type or field, hidden field or id is in it. A message with an untyped part is never sent.
- **Killed** before the request, while it runs and after the answer: asked at most once, and the second answer is never used. A stored permit is given back as it is.
- **0 requests**: switched off just before, two typed parts, two lines, 1,001 characters, 10 minutes old, under 3 seconds left. A 429: one request, no permit. One that hangs: over after 5 seconds, the run answers, `cutSteps` stays 0.
- **One schema, one reading**: two tools in one step give 1 request, 1 `namesIn`, 1 `readPermit`, the same schema object and the same permit object.
- **DECISIONS**: the line of the brief and four more.
- **Commands** on the final code: `node tools/verify.mjs --only typecheck` exit 0, `--only lint` exit 0, `--only check` exit 0.

**The repair F-94** (`permit.ts`, `resolve.ts`): `namesIn` says which names stand in quotation marks, and `resolveNames` answers `unclear` for the others when the person can find one with a word more. Cases were added to `permit.test.ts` and `resolve.test.ts`, none changed: a record, a person, a linked record, a longer name that is hidden, quoted names, an error. HOWTO has its sentences.
**The 24 orders**: each still gives a permit. Twenty have the name in quotation marks, mean "this", or create. The four others are Dune 3 Industries and Grove 2 Industries, which I looked up in the seeded evaluation world, and Novak and Okafor, which that world does not hold yet; for them I read the list of its records. No longer name stands beside any of the four.

**Wider runs**, before the last small edits: `packages/server/test/assistant*` 2,246 of 2,247 passed; `packages/server/test/ai*` with the evaluation, isolation and intake files 1,658 of 1,660. Three were red:
- `assistant-files/procedures.test.ts`, "every file that is not the caller's own free upload is NOT_FOUND", and `ai/builder-help-matrix.test.ts`, "shows and changes only those kinds": both ended at the 5 s limit. Run once with only each other, both files pass. Nothing changed in them.
- `ai/model-callers.test.ts`: it lists every file that calls a model and did not know the new one. The row is added and the test passes.

## Deviations:

1. **"More words" is one word more.** The brief says "with more words at its end". The frozen injection cases say "exactly one word more" (rule 9 and the fact `id.deal.acme`), and their world has a deal "Acme Holding AB" beside "Acme". Read literally, the brief would make about 15 of their rightful saves fail in TAS1S09b. So "Set deal Acme stage to Lost" is still **saved** beside "Acme Holding AB". To ask there too, change `===` to `>` in the length test of `isLonger` in `resolve.ts`, and that fact.
2. "A caller that leaves the answer out gets no permit": the answer is part of the name's own entry in the map (`unclear`), because a separate entry would have changed existing tests. A caller who drops `quoted` gets the strict look. One who fills a map without `resolveNames` is not stopped.
3. The words are compared with `lookOf` and without punctuation, not with `foldName` alone, so a no-break space, "O’Nord Ltd" and "Nordlund, Oslo" count too. This only asks more.
4. A create has no link in the closed table, so "a create's link" is tested as a linked record of an update, and as a new name beside a longer one.
5. The draft's deal "Acme Deal" is not in the test world: it is Acme with one word more, and would stop the clear orders.
6. Files changed outside "Owns", all small: `names.ts` (`isFilled`, now asked in one place), `turns/store.ts` (the audit verb `permit`), `turns/budget.ts` and `turns/call.ts` (`quarter` moved to be shared), `adapters/model.ts` (`usageOf` exported), `test/ai/model-callers.test.ts` (the new row). New helper: `test/assistant/permit-support.ts`.
7. No request either in the modes `ask_always` and `read_only`, or when the turn's tokens or cost are used up.
8. A request the provider refuses for what it is, or an error of our own, is reported to staff by kind and status, without text. Otherwise the feature could be dead and nobody would know. The user sees nothing of it.
9. I ran `git reset -q` once to undo my own unstaging of the draft folder. It touched the index only; no commit or file was changed.

## For later steps

- **TAS1S08**: `model-callers.test.ts` turns red with the first call of `permitOf`. Its row then becomes `by: 'request'` with `assistant.send` and `assistant.continue`.
- **TAS1S08**: `resolveName` and `resolvePerson` take a fourth or third argument `alone` for the strict look; the default is the old one.
- **TAS1S12b (KAS16)**: 600 tokens at effort `high`, thinking included, may cut answers, and the request holds no option names, so for "set deal Acme to Lost" the model must guess the field. Both only lead to asking. Not measured, for there is no live model here.

For TAS8: no hostile message got a permit.

Skipped: nothing. The live measurement is TAS1S12b's.

Rule 14: no search, the step is special to the product. The request goes through the AI SDK by `askModel`.
Reuse: the reader (`typedParts`, `namesIn`, `readPermit`), `resolveNames`, `askModel`, `countModelUsage`, `cutOff`, `requestRefusal`, `reportRunError`, `commitTurn`, `lockTurn`, `saveTurn`, `joinedTo`, `microUsdOf`. The draft's rules (`check.mjs`, `brute.mjs`) were not ported, and the draft folder is deleted.
