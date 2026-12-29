# TIMPVAS05 · review

Six problems found, none in the product's code; all repaired. The live test changed and is in the gate's hash, so the full
verify was run again: exit code 0, 4,263 seconds, 97,469 tests, 97,405 passed, 0 failed, 64 skipped by their own rules.

## Found and changed

| # | Severity | Problem | Change |
| --- | --- | --- | --- |
| 1 | medium | Live test: it could print `escaped signs of a token in answers: 0` for an Airtable that does write them. Its own requests never asked for the tables of a base; an escape there makes the source drop the base (`base_not_readable`), so there were no tables and nothing further was asked. | It asks for the tables of the first base itself. Tried with one `\u0066` planted in that answer: the line now says 1. |
| 2 | low | Live test: "offset twice: same records" compared the order too, and a refused second use of an offset (422, which the code handles) was printed as a failure without its status. | It prints the status, both counts, same order and same records apart. |
| 3 | low | Live test: when removing the first connection failed, the second one stayed in the database with its sealed token. | Both are removed whatever the other does; a failure turns the test red. Not tried with a planted failure. |
| 4 | low | The test base described in 12.TIMPVA-3 and in the head of the test could not settle the formula: an old record that was never edited is rightly left out, which looks the same as a formula that breaks on an empty `LAST_MODIFIED_TIME()`. | Both now ask for a largest table of 10 to 100 records, the newest never edited, the oldest edited after the newest was made. Then `old 1, new 1` is right, and nothing for a day ahead. |
| 5 | medium (documents) | `docs/ARCHITECTURE.md` promised "the two ways a month ends" and gave one. It called every printable character good in an offset; it left out one call for each table in the cost of `files`, and four known limits that earlier reports handed on. | The Team way is there (slowed to 2 calls a second), with the page of Airtable that says otherwise; the braces and the space; the cost; the limits. `docs/THREAT_MODEL.md` says what of its limit 2 is closed for Airtable. |
| 6 | low (documents) | `docs/BUILD_REPORT.md` gave TIMPVAS02 as red (its second run ended with exit 0, 97,002 tests) and TIMPVAS04 with the figures from before its review. | Corrected from their reports; the TIMPVAS05 rows have the run above. |

No path the builder was not allowed to change was changed. No frozen contract file changed. Nothing was copied from
elsewhere, so `THIRD_PARTY.md` needs no row.

## To know

- **One token a run.** `connections.test` is a real test of a sign-in only with a token from the sign-in, and of a pasted
  one only with a pasted one. The brief names one variable, so two runs are needed; the test and 12.TIMPVA-3 say so.
- The figure "581 requests" of KIMP21 was 582 in the file I found at the start, and 581 in my run of the sources' tests
  alone. I did not look for the reason. None was other than reading in either.
- `autobuild/reports/TIMPVAS05.md` still names the builder's own run (4,291 s); it is not mine to change.

## What I ran

- The live command without its variable: exit 0, one line, 1 skipped.
- A temporary copy of the live test, deleted afterwards, with the gate replaced by the made-up Airtable and made-up
  tokens: with a pasted one, with one of a sign-in, with a planted escape, and with small tables and a formula I answered
  myself (`old 1, new 1`, 0 for a day ahead). Nothing went to Airtable. How Airtable answers the formula stays unknown.
- `pnpm test packages/server/test/intake/sources`: exit 0, 18 files, 1,323 tests.
- `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`: exit 0 (it wrote `suites.json`).
- Typecheck and lint side by side, the `tsc` line, `--only check` (again after the last edit of a document), and the full
  verify with the lines of the gate note. The gate's other checks as `autobuild/plan.json` holds them: exit 0 each.
- Not run again: K6. No file it measures changed; its row and `autobuild/kpi.json` agree (319.87 kB, limit 320.0).

## What I read

- The brief, the diff, the three Airtable files of `src`, `answer.ts`, `wait.ts` and `run.ts`; of the shared sign-in and
  connection code the lines the documents speak of; the reports and reviews of TIMPVAS01, 04 and 04a, and the lines on
  verify runs in the others; the lines of FINDINGS and DECISIONS on this track.
- The new sections against that code: operations, cursors, every notice code, pace, the known gaps, the text for TIMPVW and
  TIMPVH. What is not in the table above I found right.
- The quoted terms: the page of Airtable's developer terms was asked through a web reader, which confirmed the "Last
  Updated" line and the wording of all four clauses. I did not see the raw page.
- G1 and G7: neither is in `origin/main` (55ff2d86db for G1, 495fd18879 for G7) nor in this branch. G1 is on
  `claude/chain-f-repairs-7` (134cf0246a), G7 on `claude/final-build-timpvg` (5a1254be16). The documents say so.
- The live test for leaks: it prints counts, statuses, lengths, our own codes, header names and the member names of a cell
  in error; no token, name, address or id. Every request is a GET, and none is made without the variable.
- Nothing in the documents reads as tried at Airtable.
