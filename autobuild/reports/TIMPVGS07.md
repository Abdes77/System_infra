STATUS: DONE

Third attempt. The second one was BLOCKED: it caught the cleaning error inside `callConnector`, which made
`packages/server/test/intake/sources/run.test.ts` ("nested without end") red. By the chain session's ruling of 24 December 2026 the
catch and its test are out and `run.test.ts` is untouched; it is green. Against main `call.ts` now differs only by the swap to
`cleanData` at the output place and the option `numbers` (and the comment above `cleanData`). The DECISIONS line is corrected.

## Done when

1. `sourceCases(googleSheets, googleSheetsFake)`: 40 of 40 (38 + 2). `.tmp/intake-sources/google_sheets.json`:
   - KIMP20: rows 3321, missing 0, repeated 0 (pages 12, stops 12).
   - KIMP21: requests 828, badRequests 0, badBuilds 0.
   - KIMP22: planted 2, found 0.
2. Own describes, passed: `objects` 8, `header search` 10, `changed meanwhile` 18, `too large` 2, `end of a tab` 3, `wide` 1,
   `hostile cursor` 2, `empty answers` 2; also `registered` 1 and `many notices` 1. The file has 88 tests.
3. The label of the parameter is asserted against `packages/i18n/locales/en.json` (`registered`).
4. Phases: `verify --only typecheck` 0, `--only lint` 0, `--only check` 0.
5. The gate's test command (these files and all of `packages/server/test/connectors`): 700 passed, 0 failed, 0 skipped (701 before,
   less the test of the caught error). `output cleaned at once`: 4 passed. The other gate commands: 0.
6. All of `test/connectors` and `test/intake/sources` together: 33 files, 1553 passed, 0 failed, `run.test.ts` among them.
7. Type check of the four changed test files: 0. `call.test.ts` had an older error (TS2322, `readError` of `calltest_bytes`);
   its return type is now written out.

No full `pnpm verify` was run (gate note).

## Review: the change of `connectors/call.ts`

Measured by the orchestrator on 24 December (quiet machine, 1,000 rows of 20 cells, 1.07 million characters, three secrets, same result):
old 3,918, 4,480 and 3,980 ms; new 64, 50 and 48 ms (two more processes: 3,911 and 3,994 against 51 and 58).

The runs under (a) and the first four of (b) are of the second attempt; `cleanData` has not changed since.

(a) Old against new. Both versions cut out of the two files and run side by side, throwaway, deleted.
- Generated: 16,500 answers over 11 secrets (3,966 changed by the cleaning): the output equal to the old one each time, also as JSON
  text, so in the order of members too. With `numbers: true`, equal to the old `cleanData` each time.
- By hand: all 8 forms of `cleanFormsOf` for a secret with quote, slash, backslash and `é`, each as a key, as a whole text, twice in
  one text, at its start and end, in two neighbouring texts: equal, and no form is left.
- `{}`, answers of only numbers, empty texts, names like `__proto__`: equal.
- Numbers, secret `1050`: `{ t: '1050', n: 1050 }` gives `[secret]` and 1050, as before at this place.
- The two other callers, `errorDetail` (`readError`) and `body.read`, pass `numbers: true`: a number holding a secret becomes
  null, as before (1050 and 9910509 both null, old and new).

(b) Attacks.
- A secret of private-use characters: 10,000 runs each. One such character: 11 runs threw `the cleaned texts do not fit`; two characters: 3; eight alike: 3;
  a text ending in one: 0. Never a wrong text. Written in DECISIONS as accepted.
- A text that holds such characters stays (test).
- Size: neither `redactSecrets` nor `replacer` has a cap or a short cut. 1.4 million empty texts took 1.7 s, 24 million characters 0.3 s.
  At 600 million characters the join throws `Invalid string length`, which leaves
  `callConnector` like the two errors below.
- A secret cut in two by the join: the mark stands between, so no secret is made, as before (test).

What a throw at this place does. Run through `callConnector` with a throwaway test, deleted: an answer of 100,000 levels rejects with
`RangeError: Maximum call stack size exceeded`, as `cleanJson` did on main; texts that do not fit (forced by naming every private-use
character in `clean`) reject with `Error: the cleaned texts do not fit`. Both texts are fixed: nothing of the answer was in message
or stack, the error has no `code`, `callConnector` logged nothing, and the call was recorded before (status 200, no error code).

Every caller of `callConnector`, read (only the source runner's row is held by a test, `run.test.ts`). In none is anything of the answer returned.
"The job fails" means: the job runner logs `job.failed` with job, queue, tenant, code `error` and attempt, keeps the scrubbed message
(one of the fixed texts), tries again, and after the last attempt reports name, frames and that message. "A 500" means: the procedure
answers a 500, and the reporter, if set, gets the same.

| Caller | What it does with the thrown error |
|---|---|
| `intake/sources/run.ts:329` | Caught: `bad_answer`. Logs `intake source <key>: a call threw <class>`. |
| `workflows/steps/callConnector.ts:130` | The job fails and is tried again; at the last attempt the step fails with `retries_exhausted`, without a detail. |
| `datasources/rows.ts:238` | Not caught there. `procedures/data-sources.ts` and `procedures/import-schedules.ts`: a 500, no rows kept, the call counted. `import-schedules/fire.ts`: thrown until the last attempt, then the outcome `failed`, reported by name with a fixed text. |
| `schedule/calendly-sync.ts:65` | Not a `Refusal`, so thrown on: the job fails, the link's row stays. |
| `schedule/calendly.ts:177` | Connect: route released, a known subscription deleted, then a 500. Disconnect: a 500 before anything is changed. |
| `schedule/calendars/provider.ts:194` | Not a `CalendarCallError`, so thrown on: the sync job fails; listing and choosing a calendar are a 500. |
| `inbox/channels/store.ts:658` | Creating a channel: a 500, no channel. The daily check of an account (`inbox/routes.ts:225`): thrown on, no route claimed. |
| `inbox/channels/connector-transport.ts:45` | By user. Send (`inbox/send/job.ts:738`): caught, `send_failed`, may be tried again. Profile name (`inbox/ingest.ts:478`) and signs of reading and typing (`inbox/ai/reply/presence.ts`): caught, the work goes on without. Templates (`inbox/whatsapp/templates.ts:582`): caught, `sync_failed`. Media (`inbox/media.ts:164`): not caught, the job fails. None logs the error itself. |
| `procedures/connections.ts:121` | A 500; the test is not recorded as passed or failed. |

Finding, not repaired (another owner's files): a call that changed something at the vendor and then throws here looks as
if it had failed, so a job makes it again. It matters most in `inbox/send/job.ts:738-741`, where a message that went out would be sent
twice. I see no way there today: what the send operations read is one or two flat texts, so nesting cannot do it, only a secret of
private-use characters. The callers are as on main; `the cleaned texts do not fit` is a new way to throw at this place.

(c) Callers of the changed functions. `cleanData`: `errorDetail`, the output path and `body.read` in `callConnector`; the first and the last have
their own catch, as before. `cleanJson`: only `cleanData` and itself. No other file uses either.

## Review: the source, found and repaired (each with a test, but for the last)

- **Silent loss in `objects`**: with more than 20 tabs, a tab moved, added or removed between two pages was left out or given twice. The
  cursor now holds a hash of the tabs' ids; a difference is `cursor_expired`.
- One tab whose name the connector refuses (line break, empty) ended the whole list as `refused`: now the notice `tab_name_not_read`.
- A search in small pieces that found no header was `cursor_expired`, which a caller would read anew without end: now `not_found`.
- A row kept as the header and empty when asked again gave made-up columns in `fields`: now `cursor_expired`.
- More than 1,000 different notices on a page made the runner refuse the page: now one for each code.
- A tab of more than 10,000,000 rows gave a cursor we refuse ourselves: now `bad_answer`.
- The limit of 6,000 characters did not count the `&` between two ranges.

Known limit of the brief's rule, not changed: a volatile formula (`NOW()`, `RAND()`) in the last row handed on has another value at each
request, so such a tab with more than one page is `cursor_expired` each time.

`Connector changes:` `isTab` of `connectors/types/google.ts` is exported (test: "a tab whose name cannot be asked for").
`Fake changes:` `edit` writes a `rowNumber` that is gone as `startRow: null` (test: kit case `[row-without-id]`).

## The timing test

`took` is the shortest of five runs, the limit of 50 ms unchanged. Throwaway try, deleted: `/x+y/` on 33,334 characters is red
(940 ms); one pause of 92 ms in the first run passes.

## From the first attempt

The first attempt's full run was red, exit 1 after 3743 s: 2 failed, 89429 passed, 63 skipped. Red: the timing test above (92.3 ms), and
`packages/server/test/inbox/ai/kpi.test.ts` KINB9 (p95 at most 8 s), outside the track. Alone, each passed three times.

## Deviations:

- The cursor of `objects` has `h` beside `i, t, good, last` (above). The cursor of a search has `s`, the filled rows passed, for a right
  `rows_above_header` at small sizes. Neither is customer text.
- The notice `tab_name_not_read` is new.
- `google-sheets.test.ts` sets a test timeout of 60 s for its own file.
- No catch around the cleaning, by the ruling; the second attempt had one.
- The first attempt's test for numbers in `call.test.ts` moved into `output cleaned at once`.
- Choices where the brief was silent are in `docs/DECISIONS.md` (`- TIMPVGS07:`).
- No package was searched for: the step is the platform's own source on its existing connector.

## Skipped:

- No live check against Google: no app or account exists. The brief asks for none.
