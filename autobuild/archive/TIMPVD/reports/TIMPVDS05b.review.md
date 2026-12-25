# TIMPVDS05b · Review

Eight sentences did not agree with the code or a report. All are corrected in `docs/ARCHITECTURE.md` and `docs/BUILD_REPORT.md`; both files were read against the connector and the four source files. No code, no test and no line of another track was changed. No request went to `api.monday.com`.

## Found and changed

| | Severity | Where | What was wrong | Now |
|---|---|---|---|---|
| 1 | Medium | ARCHITECTURE, Known limits, F8 | It said a query refused with HTTP 429 is made smaller "where the header shows the budget full". The runner turns `http_429` into `rate_limited` by the status alone (`run.ts`, `CODES_OF_CALLS`). The exception exists inside a 200 only. The wording came from the report of TIMPVDS04. | With 429 it is always waited for; the rule of the nearly full budget holds inside a 200 alone |
| 2 | Medium | ARCHITECTURE, the cursor | "Refused without a request 60 minutes after its first request" is wrong for a long board (it begins anew once) and for ids of subitems that wait (they need no cursor) | The cursor counts as dead after 60 minutes; what follows is said below it. The subitems of a board that became multi-level are named as `not_found`, not `cursor_expired` |
| 3 | Medium | ARCHITECTURE, opening | "Every statement rests on the vendor's public documentation": `CursorExpiredError` comes from reports of users (head of `connectors/types/monday.ts`) | The opening points to what is not confirmed; the limit names the origin of that code and what happens under another name |
| 4 | Low | ARCHITECTURE, rows that move | The rows compared with `items_count` are also those not changed since the read began; a read of one answer compares all its rows | Both said |
| 5 | Low | ARCHITECTURE, the refusal | "A long board's cursor dies twice" contradicted the count for each group; the 250,000 items do not apply to subitems, nor to a board that ends with its first page | Said as in `monday-long.ts` |
| 6 | Low | ARCHITECTURE, a cut list | Over 1,000 subitems of several parents does not stop the object: fewer parents are asked for | Said, with the 2,000 waiting ids of one parent |
| 7 | Low | ARCHITECTURE, documents | `{{` is refused in column ids too; the cursor also holds the group and the ids of the last page | Added |
| 8 | Low | BUILD_REPORT | "One review run counted 950": it was two of seven. The row of TIMPVDS05a did not say that the review's repairs came after its full run | Both said |

## Looked up

Names, numbers and codes compared with the code: the 13 texts of `DOCUMENTS`; the 8 operations with their limits (100, 500, 100, 100, 1,000); `MONDAY_VERSION` `2026-10`; 10 s and 4,194,304 bytes; the whole table of vendor codes and the order of nine; the waits (a tenth, 3 calls, the cost, 60 s); `maxCalls` 1 and 250 ms; the 21 notice codes; the column types left out and those with a second field; 500 fields, 1,000 rows a page, 250,000 rows; long at 100, 48 planned minutes, 1,500 calls; eight tenths, 5,000,000 and 1,000,000 points; the limits 500, 100, 50, 25, 5, 1 and 100, 50, 25, 5, 1; `quota_spent` after an hour (`wait.ts`); F9 (`procedures/connections.ts:132`).

With `autobuild/VENDOR_FACTS.md`: the calls a day by plan, 15 January 2027, "maintenance" without an end date, regenerating a token ends the old one.

With the reports and `docs/KPI_LOG.md`: 3853 s, 3523 s and 4518 s; the test counts; KIMP20 to KIMP22; 68.7 ms, 324.66 kB and +0.03 kB, which is given as a difference and not as "met".

Quotations: 12.TIMPVD-1 holds the ready-made entry byte for byte, with the one added line. The two quotations of Terms of Service 5.4, "competitive purpose", "Never share your API token", "all right, title, interest and control" and "accepts only OAuth 2.1 tokens" stand in `autobuild/VENDOR_TERMS.md`.

12.TIMPVD-4 has all twelve points of "Not confirmed" of TIMPVDS01a and the further ones of the brief.

12.TIMPVD-5, looked up in `origin/main` at `1a94b9df16`: no `sources` in `registry.ts`, so TIMPVH is not there. `call.ts` there cleans what an operation read only of the values a connector or caller names, not of the token the request carried; TIMPVG's branch changes that. Both statements hold.

`## Screens owed` has the same list in the step report and in BUILD_REPORT. `autobuild/UI_DEFERRED.md` has no new row.

## Run

After the last change, the six checks of this step in `autobuild/plan.json`: each exit 0, among them `node tools/verify.mjs --only check` (68 s). No full verify and no test, as the gate note says: documents only.

No frozen contract file changed. Nothing was copied, so `THIRD_PARTY.md` needs no row. `autobuild/state.json` is the orchestrator's change.
