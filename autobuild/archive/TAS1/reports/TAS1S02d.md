STATUS: DONE

# TAS1S02d · The assistant's reading tools and its instructions

Verify: exit 0 in 2263 s

The first full run was cut off when the machine restarted and does not count; this one ran from the start on the final files (`.tmp/tas1/verify-TAS1S02d.log`: `Test Files 2372 passed | 34 skipped`, `Tests 97056 passed | 63 skipped`; this step adds no skip).

New: `packages/server/src/assistant/turns/{tools,prompt}.ts`, `packages/server/test/assistant/{turn-tools,turn-prompt}.test.ts`. In `ai/loop.ts` only the word `export` was added, to `runTool`, `describeSchema`, `Noting`, `tooManyRecords` and `english`; `ai/parts.ts` is unchanged. Five lines in `docs/DECISIONS.md`.

## Done when

`npx vitest run packages/server/test/assistant/turn-tools.test.ts packages/server/test/assistant/turn-prompt.test.ts`: `Test Files 2 passed (2)`, `Tests 45 passed (45)`. Test names are of `turn-tools.test.ts` unless named.

- **One order; each rule of `registerAssistantTools`**: "has the order of the constant for every role and set of features"; "gives every user the same texts, and an object as the form of each input"; "refuses a name used twice, a fixed or a bad name, a provider tool and a proposal at load"; "has a tool with a feature only while the tenant has it; else it is unknown".
- **What each reading tool gives and notes**: one case each for `describe_schema`, `list_records` (with planted markup), `totals`; "answer alike for a hidden type and for one that does not exist, and note nothing"; the same for a hidden field; "show parts that wait with their entries, and give the model no value"; "show at most six components in one turn, those of earlier calls included, pages not".
- **Grounds and `holdsValues`**: "overflow for a registered tool that says nothing of them, not for its refusal"; "overflow for a total over more than 200 records"; "stay whole once a proposal holds values: what does not fit is not given"; "count the history"; "that overflowed before hold back only what draws on a record".
- **Errors thrown in a tool**: "%s ends the run with a fixed text, and no later tool runs" (seven errors, each in a registered tool and in `list_records`); "asks the model no more, and its text is in no prompt" (the SDK's own loop, a scripted model); "is a code when it is a refusal, without its own words"; "ends the run also when the output is no JSON, or the tool ended it itself".
- **`open_page`, `readAgain`**: "an own page; one of another role and an unknown one answer alike"; "is refused after the role was taken away"; "throws what would end the run, and runs only what was a read".
- **Orders in names; the same system text**: `turn-prompt.test.ts`: "has orders planted in names only inside the marked block, which they cannot close" (type, field, option, page title); "is the same byte for byte while place and date differ".
- **Bounds**: "50 rows with 60 long fields are too large and note nothing; with a small limit they come"; "are bytes of UTF-8, kept to the last one, for a registered tool and a read again too"; "hold for one step together: the fourth read is refused, the next step reads again". Withheld: "withhold the answer once a record left the reach of the reader" (`list_records` and `totals`, with `answerShown`).
- **The chat's tests, no file of them changed**: `npx vitest run packages/server/test/assistant packages/server/test/ai`: `Test Files 42 passed (42)`, `Tests 1395 passed (1395)`.
- **Phases**: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, and again inside the full run.
- **Do the tests see a fault?** I broke `tools.ts` in 16 places, one at a time. 15 made a test fail. The sixteenth (a tool that reads no record, after grounds that had already overflowed) did not, so I added the case "that overflowed before hold back only what draws on a record"; I did not repeat that one break afterwards.

## Notes

Deviations:

- **`unknown_tool` is answered only by `readAgain`.** When the model itself calls a tool that is not in the list, the call never reaches our wrapper: the AI SDK answers "tried to call unavailable tool ... Available tools: ...". The same holds for an input that is not JSON at all. Both texts hold only tool names and what the model wrote, no data. Such a call is not in `run.waiting`, so TAS1S02e must count it from the step's `toolCalls` if it is to count. Changing this needs `adapters/model.ts`, which this step does not own. An input that is JSON but does not fit the schema does reach the wrapper (`invalid_input`), because the SDK gets the schema without a check.
- **Kind `proposal` is refused at load** by `registerAssistantTools`: the one path of proposals does not exist yet. TAS1S05 has to open it; its brief does not say so (TAS6 needs it).
- `part` and `shown` have the type `ShownPart` (`ComponentPart` or a page), because `ComponentPart` leaves the page out (decision of TAS1S02b).
- `waiting[].call` is a `NewCall` (name, input, outcome), ready for `addCalls`.
- Added codes: `query_limit` for a query the store refuses on a large type; a tenant being moved and a database that cannot be reached end the run as `busy`.
- `describe_schema` also says what the user may create, change and must fill in, as the chat does with proposals on, and so does the system text.
- The system block also lists the pages (id, title, whether it takes a record): `open_page` needs ids, and no tool gives them.

For TAS1S02e: `run.end` keeps the first reason and aborts; `waiting` and `shown` are emptied together after a write, and `held.row` replaced by the row written, or the six components are counted wrongly. `turnMessage` always ends with `<place .../>`, empty when nothing is known.

Known: `describe_schema` obeys the 60,000 bytes too, so a very large workspace gets `too_large` from it; the same schema stands in the system text, which has no bound of its own. The whole system text of the CRM template is 18,739 bytes for an administrator.

Rule 14: no search; the step is special to the product. The tools are the AI SDK's `tool()` and `jsonSchema()`, the loop is `runModelSteps`. Nothing was copied.

Reuse: `runTool`, `describeSchema`, `tooManyRecords`, `TOOLS`, `collectGrounds`, `checkDisplayCall`, `DISPLAY_TOOLS`, `failure`, `storeFailure`, `neutral`, `dataLine`, `hostingRefusal`, `isDbUnavailable`; in the tests `crmWorkspace`, `contextOf`, `answerShown`.

Skipped: none; the step has no live check.
