# Review of TAS1S02d · The assistant's reading tools and its instructions

Two problems found and repaired, neither a MUST. No frozen contract file and no path of "Do not change" is in the diff of the step or of this review.

## Found and changed

1. **SHOULD, repaired: the limit of six components did not hold for every way in** (`packages/server/src/assistant/turns/tools.ts`, `settled`). The count was taken before the check of the call was waited for. Calls that run beside each other all began with the same count: with the old code eight `show_record` calls at once showed eight. A registered tool that hands back a record, table or chart was not counted at all. TAS1S02e runs the tools one after the other, so the first case could not happen there; nothing in this file said that it depends on it. Now the wrapper counts again at the point where the part is kept, with nothing waited for in between, and answers `too_many_parts`. New test: "keep to six when calls run beside each other, and for a registered tool too"; it fails on the old code.
2. **SHOULD, repaired: the instructions said something untrue** (`packages/server/src/assistant/turns/prompt.ts`). They said that each message of the user begins with `<now>` and ends with `<place>`. By the brief and TAS1S03b only the last one is made by `turnMessage`; the messages of the history are plain text. It now speaks of the last message only. The test of the rules checks the sentence.

## Checked, nothing to change

- **Data outside a tool result or a marked block**: types, fields, options and page titles stand only in `<workspace>`, through `dataLine`, which no text can close. Date, time zone and place go through `dataLine` too. The user's own words are given as written. Every output, errors too, passes `neutralOutput`, keys included; the fixed refusals hold no data.
- **What varies in the system text**: only what the user's configuration and rights hold; no date, place or id of a call.
- **Errors**: everything thrown by the check of the input, the tool, or the making of the output ends in `answerCall`. The messages of the store's refusals that `runTool` passes on for a bad filter were followed to where they are made (`list.ts`, `totals.ts`, `expr/`): they name operators and shapes, no value of a record, and a hidden field reads like an unknown one.
- **Grounds**: measuring, the test with `holdsValues` and the noting run without a wait between them, so two calls cannot both take the last place. A refusal, `too_large` included, notes nothing. `readAgain` leaves the caller's run as it was.
- **One read runner**: `loop.ts` differs only by the word `export`; no file of `assistant/turns/` calls `store.list`, `store.totals` or `recordsBehind`. No second implementation found.
- **The bound of one step** goes by the array of messages of the SDK; the test runs through the SDK's own loop, so a change there would be seen.
- **The builder's deviations**: accepted. `proposal` refused at load is the safe reading until TAS1S05 opens the path. A tool the model names that is not in the list is answered by the SDK, with names of tools only; TAS1S02e must count such a call itself.

## Left as it is

- `registerAssistantTools` does not try the input schema when it loads. One that cannot be written as JSON Schema (a date, a transform) would throw in `assistantTools`, at the first turn of a tenant that has the tool. Any test of such a tool shows it; worth a line in the HOWTO of TAS1S15.

## Run after the changes

- `npx vitest run packages/server/test/assistant/turn-tools.test.ts packages/server/test/assistant/turn-prompt.test.ts`: 46 passed.
- `npx vitest run packages/server/test/assistant packages/server/test/ai`: 42 files, 1,396 tests passed (before a last change of line breaks in `turn-tools.test.ts`).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, on the final files. Lint failed once on the line breaks of the new test; repaired.
- The full `pnpm verify` was not run again, as the brief says; the builder's log ends with `VERIFY-END exit 0 in 2263 s` and is older than these changes.
