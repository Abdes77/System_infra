# Review of TIMPVGS07

No error found in the product code; it is unchanged. Two gaps in the tests were closed (three new tests, no test changed).
No frozen contract file was changed by the step or by this review. No path of the protected list was changed.

## Found and changed

1. **Medium, test gap: `packages/server/test/connectors/call.test.ts`.** Of the three callers of `cleanData`, the one in `errorDetail`
   could lose `numbers: true` with all 338 connector tests green, so a secret of digits would come back as a number in the detail of
   an error. New test: "a number of the detail that holds a secret of digits is null, any other stays" (red without the option).
2. **Medium, test gap: `packages/server/test/intake/sources/google-sheets.test.ts`.** Four rules of the brief could be taken out with all
   88 tests green: `rowCount` below `r` in the answer of `import_page`; another tab id there on a later page (`cursor_expired`) and on a
   first page (`bad_answer`); the format type in the hash of a row. New tests: "a tab shrunk, or its name taken, between the two calls of
   a page is said too" and "the last row handed on that only shows as another type is cursor_expired". Each of the four removals is now red.

## The change of `connectors/call.ts`

Run by me with throwaway files, all deleted. Both versions were cut out of the two files (`06cb95d67` and now).

**(a) Old against new**
- Generated: 40,000 answers, 16 secrets (1 to 3 at a time), nested, as keys and values, whole forms and cut ones; 16,407 were changed by the
  cleaning. New output equal to the old `cleanJson` each time, as JSON text (order of members too). With `numbers: true` equal to the old `cleanData` each time.
- By hand, for each of the 8 forms of `cleanFormsOf` of a secret with a quote, slash, backslash and `é`: as key, value, nested, whole text, twice in one text, at
  the start and end, in two neighbouring texts: equal, and no form is left. `{}`, `[]`, an empty text, only numbers: equal.
- Numbers, secret `1050`, answer `{t:'1050', n:1050, m:9910509}`: at the output place `n` and `m` stay. In the two other callers
  (`errorDetail`, `body.read`, both `numbers: true`) both become null, as the old function does. A test now holds each of the three places.

**(b) Attacks**
- Secret of private-use characters, 20,000 runs each: one character threw 28 times, eight alike 8 times, two different ones and a mix with a letter
  0 times. Never a wrong text. The figure in DECISIONS (about 1 in 800) is right.
- A text that holds such characters stays (test of the step). A secret cut in two by the join is not made one.
- Size: `redactSecrets` and `replacer` have no cap and no short cut that skips text. 1.4 million empty texts (what 4 MiB can hold) took 337 ms.
  The answer is bounded by the gate, so the longest string of the engine is out of reach.
- Speed on this machine, 1,000 rows of 20 cells, three secrets: old 1,007 ms, new 22 ms, same result.
- Depth: up to 5,000 levels both give an answer, at 100,000 both throw the same `RangeError`.

**A throw at this place**, run through `callConnector`: `Maximum call stack size exceeded` and `the cleaned texts do not fit`. Neither
message nor stack holds anything of the answer, neither has a `code`, nothing is logged there, and both calls were recorded (status 200, no error code).

Every caller of `callConnector` (searched in `packages` and `apps`; there are nine). Read by me, not run, but for the first. None returns anything of the answer.

| Caller (`packages/server/src/`) | What it does with the throw |
|---|---|
| `intake/sources/run.ts:329` | Caught, `bad_answer`; logs the class only (`run.test.ts`, green and untouched). |
| `workflows/steps/callConnector.ts:130` | Not caught: the job fails and is tried again. |
| `datasources/rows.ts:238` | Not caught. In `import-schedules/fire.ts` thrown until the last attempt, then `failed` with a fixed text; elsewhere a 500. |
| `schedule/calendly-sync.ts:65` | Not a `Refusal`: thrown on, the job fails. |
| `schedule/calendly.ts:177` | Connect cleans up, releases the route and throws on; the log of a failed clean-up is the scrubbed error. |
| `schedule/calendars/provider.ts:194` | Not a `CalendarCallError`: every catch above it throws it on. |
| `inbox/channels/store.ts:658` | Not caught: no channel is made; in `inbox/routes.ts` no route is claimed. |
| `inbox/channels/connector-transport.ts:45` | Sending: caught, `send_failed`, may be tried again. Profile name and templates: caught. Media: not caught, the job fails. |
| `procedures/connections.ts:121` | Not caught: a 500, the test is not recorded. |

**Finding, not repaired (other owners' files), agrees with the builder's:** a call that changed something at the vendor and then throws here looks as if
it had failed. `inbox/send/job.ts:738-752` answers `retryable: true`, so the message could go out twice; `schedule/calendly-sync.ts`
(`webhook_subscribe`) could leave a subscription without an owner. Today only a secret with private-use characters could do it for such flat answers.

**(c)** `cleanData` is called by `errorDetail`, the output place and `body.read`; `cleanJson` by `cleanData` and itself. No other file uses either.
The diff is the swap, the option and the comment; there is no catch.

## The source

- **Silent loss.** Throwaway fuzz: 60 random tabs (0 to 7 rows above the header, blank and short rows, 0, empty texts, spare columns, a title with
  quotes, blank grid rows below), sizes 1000, 500, 200, 50, 7 and 1. Every filled row came once with its own cells, and `rows_above_header` was right each time.
- **Cursors.** Read against the brief: members, ranges, `h <= l < n <= r`, strict objects, no request for a bad one. `h` of `objects` and `s` of a search are a hash
  and a count, no customer text; both are described and needed.
- **Hostile answers.** Another tab id, a smaller `rowCount`, more rows or blocks than asked, a tab beyond 10,000,000 rows: as the brief says.
- `objects`: which link a notice names, the last failure, 403, 404 and 400 of either call, and the limit of 6,000 characters agree with the brief.

Known limits of the brief's rules, not changed:
- A change that leaves the last row handed on, the header and `rowCount` (or a larger one) as they were is not seen: one row moved from below that
  row to above it while another above it is deleted. The moved row is then missing without a word.
- A search of `fields` in small pieces (only after `too_large`) compares nothing between two pages: a row deleted above the header meanwhile
  can make the first data row the header. A read notices it, since it compares the saved columns.
- A volatile formula in the last row handed on gives `cursor_expired` each time (in the builder's report too).

## The timing test

`took` with the shortest of five: `/x+y/` on 33,334 characters 950 ms (red against 50), one pause of 92 ms gives 0 ms.

## Checks, after my changes

- The step's three test files, `run.test.ts` and all of `packages/server/test/connectors`: 19 files, 747 passed, 0 failed, 0 skipped.
- KIMP20 missing 0, repeated 0 (3,321 rows); KIMP21 828 requests, badRequests 0, badBuilds 0; KIMP22 planted 2, found 0.
- Type check of the four changed test files and the fake: 0. `verify --only typecheck` 0, `--only lint` 0, `--only check` 0.
- No full `pnpm verify` (gate note). No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row. Nothing I started is still running.
