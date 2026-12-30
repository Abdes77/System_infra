# TAS1S05: review

Five problems found, all fixed in the working tree. 1 to 4 were first shown by a failing test; 5 was found by reading. For 1 and 5 there is a line each in `docs/DECISIONS.md`.

1. **Serious: the card of a saved create showed its values after the record was out of reach.** `showParts` hides a saved create's values and record id unless the user's own store returns the record. The new `card` went round that: the card of a create reads no record, so a deleted record, or one taken out of the user's reach, was still shown in full. `ai/shown.ts` now gives such a part without a card, as for every other kind. Test: `actions.test.ts`, "of a saved create is given only while its record is in reach".
2. **Serious: a busy workspace failed the turn when a `use_action` read ran again.** `runAction` never throws, so `readAgain` threw a plain error, `reasonOf` called it `error`, and the turn ended `failed` instead of staying `working`. An `INTERNAL` was also reported twice. `readAgain` now throws `ReadEndedError` with its reason, and `workOn` does not report that one again. Tests: `actions.test.ts`, "keeps its reason"; `turn-end.test.ts`, "for an action that could not be read again" (without the change in `work.ts` it counts two reports).
3. **Medium: a refusal with many long issue paths failed the turn.** The issues were cut as one text of 8,000 characters and then parsed as JSON, which threw. Each path is now cut for itself. Test: "many issues at long paths are a refusal like any other".
4. **Medium: a read beside a proposal in one step could make the proposal impossible to confirm.** The SDK runs the calls of a step beside each other. An overflowing read that ended while the comment was being stored was still given to the model. `ToolRun.storing` now counts such a proposal from the moment its grounds are checked, and lets go when it is not stored. The older form of this gap is from TAS1S03a. Tests: "beside each other in one step" (2). The same count in the check of a second proposal (`run.storing ||` in `proposeInTurn`) has no test of its own.
5. **Medium: the output of a registered tool stood at the top level.** The brief wants it below `output`, as that of `use_action`; only a comment asked tools to do so. The wrapper does it now; refusals stay as they are. Tests: `turn-tools.test.ts`, "the output of a registered tool" (2). Seven existing tests in `turn-tools`, `turn-resume`, `turn-proposals` and `turns` expected the old shape or its exact byte count. They now expect the new shape at the same bounds; none is looser.

## Checked, no change

- **Rows of class `read`**: I listed them all with their inputs and searched the server for everything that opens a connection. I read the handlers or the functions behind them for `knowledge.search`, `payments.account.get`, `emailSuppressions.check`, `emailDomains.list`, `connections.oauth.status`, `inbox.whatsapp.templates.list`, `schedule.slots` and `print.preview` (the last one in part). None sends its input out. The others I judged by name, input and the builder's network test. `billing.preview` as `never` is right.
- **A gap in the network test**: it catches `fetch` and socket connections, not a DNS query through `node:dns`. The code that makes such queries for e-mail domains is in `email/dmarc.ts`; `emailDomains.list` only reads the stored list. I did not extend the test.
- **Saving, or words on a card, from the model**: a tool cannot claim `stored`; a `read` tool cannot propose; a read that runs again cannot store, because its mode is `read_only`; an unknown member hides the card. No way found.
- **`commandId`**: every action that names one has it at the top level of its input, so `inputToRun` and `givenSchema` reach them all.
- **Second implementations**: none found.
- **Frozen contract files**: none changed by the step or by this review.

## Left as it is

- `emailSenders.create` needs an `id` that the model makes up. The brief names only `records.create`, and the card shows the id.
- The input of an action is compared as given, so the same comment with the record id in capitals is a second proposal. The user sees both cards.
- `ai.actionConfirm` on the kind `action` still marks it `failed`: TAS1S06b, as the builder's report says.

## Commands, on the final code

- `npx vitest run packages/server/test/assistant` with the `actions`, `proposals` and `conver*` files of `test/ai`: 49 files, 2145 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- No full `pnpm verify` (order 1031); the open line in the builder's report is untouched.
