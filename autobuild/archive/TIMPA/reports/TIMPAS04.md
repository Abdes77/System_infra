STATUS: DONE

Verify: exit 0

(`pnpm verify`, one full run in the background after this step's own checks, 1,838 s: 64,669 tests passed, 48 skipped by their own conditions; log `.tmp/timpas04-verify.log`. No file changed after it but this report. No model was asked anything in this step: stand-in and stubbed `fetch` only.)

## Done when

1. `pnpm verify` exits 0: above.
2. `ai-map.test.ts` has 90 tests, `ai-map-open.test.ts` 50, all passed. The step's two count checks (`falls back:#18 asks:#9 settles:#6 goes on:#14 usage:#10 live:#6`, `open:#8 entries:#6`) print `90 tests passed` and `50 tests passed`. Titles found: falls back 30, asks 16, settles 6, goes on 19, usage 11, live 8. Many of these are one test run over several values; written out singly there are fewer.
3. `open:` `openOf` equals the rules' `open` on the 40 open tables alone and three a file, with and without new fields, and alone with each of the three types given; also a file of two with a reference found and not found, with and without new fields. By case: a mapped column, a date turned, `done.dates`, a named e-mail column, a two-digit birthday, unproven signs, a repeated name. `entries:` each way not to fit; none throws.
4. `falls back:` each row of the endings table with its `dropped`, with and without `goOn`, and each cause the brief lists. Also: a tenant that is not active, a reader that never ends, a merge that throws, a late answer and a late failure, the log line.
5. `settles:` the five points of the brief, and that a call with `goOn` and almost no time still makes its turn with 1 ms.
6. `goes on:` all through JSON: a file of three calls ends equal with and without `open` and `source`; the three forms of a first call send the same request and give the same result; `[]`, `null` and nonsense make no turn; what a person mapped, renamed or took out is neither asked nor changed; 100 columns in 9 calls, each asked once.
7. `asks:` one turn (by the listener), the `eu` route, no cell at `none` on the first and a later call (the same search finds cells at `rows`). Three real tenants in the database, with the real state reader, credit, allowance and usage writer: only the one with feature and credit is asked, and only its usage is written.
8. `usage:` and `live:` as listed: one HTTP request on 529, 429, 500 and 400, `output_config.format` of type `json_schema`, no `tools`, the time limit aborts the request, two requests only with a fallback model set.
9. The other checks of the plan exit 0: `pnpm test packages/server/test/intake/`, the `settleTypes(` grep, typecheck, lint, check, the DECISIONS line. The server's `tsconfig` leaves `test/` out, so the two test files were typechecked with a temporary config: no error in them.

Speed: `readToAsk`, `openOf` and `buildMapRequest` together take about 0.17 to 0.24 s for 200 tables of 500 unknown columns, 50 of them in the plan.

Retries: `maxRetries: 0`, so the SDK makes one HTTP request a call. One thing a caller cannot turn off: when `AI_FALLBACK_MODEL` (on `eu` `AI_BEDROCK_FALLBACK_MODEL`) is set and the model declines, the adapter asks that model once, inside the same `timeoutMs`. This is in the header of `ai-map.ts`.

Interface: as in the brief, in `packages/server/src/intake/ai-map.ts`:
- `proposeWithModel({ tenantId, userId, tables, targets, hints?, dictionary, samples, route?, signal?, timeLimitMs?, counters?, goOn?: { plan, stillToAsk?, open?, source? } })` gives `{ plan, open, source, usage, stillToAsk, taken, dropped }`.
- Rules run in a job, this call in a request. `stillToAsk` absent, or every table as `{ table, from: 0, type: true }`: nothing asked yet. Empty: done. The caller looks only at whether it is empty.
- Tables and profiles whole at every `samples`; at `off` do not call; the clock starts on entry.
- What was asked and failed is in `dropped` as `not_finished`; where nobody could be asked it is `not_asked`. Both are one entry a table with `column: null`.
- A changed plan is a new object. `applyPlan` reads a plan as fixed after its first call: who edits one edits a copy.
- What a plan cannot show may be asked again: a first date pattern a person confirmed, a new field kept as the rules made it, a column left out on purpose. What changes is in `taken`.
- Also exported: `buildMapRequest`, `mergeProposal`, `settleTypes`, `ToAsk`, `Unfinished`, `ProposeInput`, `ProposeResult`, the constants `TIME_LIMIT_MS`, `RULES_RESERVE_MS`, `MIN_TURN_MS`, `DATABASE_GRACE_MS`, and the seams `intakeAiHooks` (`ask`, `ready`, `runtime`, `quota`, `countDaily`, `writeUsage`, `now`).

For TIMPS1: how `plan.propose` maps to it
- The job stores the rules' plan, and in `plan_to_ask` every table as `{ table, from: 0, type: true }`. The column's initial `[]` means done, so it may not be passed as a first call.
- The request passes `goOn: { plan, stillToAsk: plan_to_ask }`, its `context.usage` as `counters`, its abort signal, and as `timeLimitMs` what is left of 20,000 after reading the file. It must run outside any transaction.
- It stores `plan` and `stillToAsk` unread and calls again while the list is not empty. `dropped` and `taken` are of this one call, so it adds them up itself.
- Rights and hidden fields are applied in `targets` before the call. `intake.ai`, billing stage, credit, allowance and the `eu` route are checked here, by `tenantId`.
- Once the list is empty the AI's part is no longer noted in it: keep `source` if it is to be shown later.
- After a profile, pass the profile's `open` (`[]` if none) as `goOn.open`.

Plan changes needed: none has to change for the code to fit. Two notes:
- TIMPAS08 lists "50 entries of `stillToAsk`" as a limit. There is none here: the list holds at most one entry a table of the file.
- TIMPAS07 asks whether a header or cell gets into the list. The table's name does, by design; columns are positions.

Deviations:
- An aborted signal gives `not_finished` also when it was aborted before the turn, and then nothing is counted.
- Each database read and the usage write get at least 1 s even when `timeLimitMs` is used up, so a call can run past its limit by that much when the database hangs. Otherwise the usage of a turn that ran to its limit would never be written.
- A tenant that is unknown or not `active` is `not_asked`; the brief names only the feature and the billing stage.
- `ai-map-open.ts` exports three helpers more than the brief lists: `datesDone`, `firstBy`, `MAX_DATES_DONE`.
- No file outside "Owns" was changed.

Known limits of the usage estimate:
- "The fallback model answered" is read by comparing the answer's model id with the setting. If the provider answers with another spelling of the id (a dated one, or Bedrock's without its prefix), the declined first ask is not added.
- When a fallback ask fails in another way that carries no usage (a 400, for one), the first ask is not counted either. The adapter does not report it, and it is frozen for this step.

Existing code (rule 14): the turn is the platform adapter's `askModel` on the AI SDK; checks and counting are the server's own functions. Nothing generic was built, so nothing was searched. `bounded` follows the private one of `knowledge/extract.ts`.

UI deferred: none; this step has no screen.

Skipped: no live call to a real model, for there is no key. `docs/HUMAN_TODO.md` item 12.TIMP-4 has the line for the live evaluation, which is built in TIMPAS06.
