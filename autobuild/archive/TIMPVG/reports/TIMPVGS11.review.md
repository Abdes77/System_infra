# TIMPVGS11: review

Only documents changed: `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/HUMAN_TODO.md`. No code, test or frozen contract file.

## Found and changed

1. **Medium, ARCHITECTURE.** For `cursor_expired` the advice was only to read the object again. After a column is renamed that never ends:
   `firstRows` compares the header with the saved columns, so each new read stops the same way until `fields` is asked again. Now said.
2. **Medium, HUMAN_TODO 12.TIMPVG-6 and -8.** They were to be done after 12.TIMPVG-1 only, but no sign-in works before the app of
   12.TIMPVG-3 exists, and -6 needs the test workspace of -8. Now named. In -6 what Google does stood as fact; now "Expected, not tried".
3. **Medium, HUMAN_TODO 12.TIMPVG-3.** "Where the app runs" is two places: the client project and the worker host, as in 12.TSCH2-1.
4. **Medium, ARCHITECTURE and HUMAN_TODO 12.TIMPVG-6.** Removing a `google_calendar` connection does revoke at Google and may end the same
   person's Sheets and Contacts connections. Only the build report said so; now a known limit and a thing to try.
5. **Medium, HUMAN_TODO 12.TIMPVG-5 and BUILD_REPORT TIMPVG-F6.** An unexpected sign in a token was said to show only on more than one page.
   That holds for the page token. The last page carries the sync token, so there a read of a single page fails too.
6. **Medium, HUMAN_TODO 12.TIMPVG-5.** A sheet of 100,000 filled rows cannot show how Google answers a stretch of 64,000 rows: the reader asks
   one only after a page without a filled row. The sentence the brief gives is unchanged; a tab with a long blank part is added after it.
7. **Medium, BUILD_REPORT, table of steps.** TIMPVGS07 said "not run", but its first attempt had a full run, red in one test of the step and one
   outside the track. S08 now says that its run was of the first attempt, S09 that a red run came before the green one.
8. **Low, BUILD_REPORT, K6.** The reading of 24 December (106.8 ms, 319.2 kB), the slowest of the four, was left out.
9. **Low, BUILD_REPORT, TIMPVG-F7.** "Over 100 ms only for an answer made of the token" did not hold with `body.read`, which doubles the 70 to
   84 ms, and the slowest figure of TIMPVGS10c (token `e`, 3.96 s) was missing.
10. **Low, ARCHITECTURE.** The pace of Sheets is 1 s for each call, so 2 s between pages (`run.ts`), not 1 s. The codes `connection_off` and
    `too_many_bytes` were missing. A read tries again for up to a day and then stops. The header is a row with two **or more** filled cells.

## Found and left

- `autobuild/FINDINGS.md` still has the older words of TIMPVG-F6 (only reads of more than one page) and TIMPVG-F7 (over 100 ms only for the
  token itself). A reviewer may not write there; for the orchestrator.
- 12.TIMPVG-7 waits for "the first real sheet", and 12.TIMPVG-8 lets customers in only after it. So that sheet has to come from the owner or
  a test account. The brief orders it this way.

## Checked

- The new sections against `google.ts`, `google_sheets.ts`, `google-sheets-cells.ts` and `google_contacts.ts`; the codes, limits and waits
  also against `define.ts`, `run.ts` and `wait.ts`; the live check against its test file.
- The run times, test counts, KIMP20 to KIMP22 and K6 against the step reports and `docs/KPI_LOG.md`; K1 against `.tmp/m-k1.log`; typecheck,
  lint and check after the merge of f4948a84c against their logs. Not measured again.
- Taken over without finding a source beyond the hand-over or FINDINGS: the 4,234 s of the first run of TIMPVGS10, and the 17 to 29 ms,
  70 to 84 ms and 207 to 6,777 ms of TIMPVG-F7.
- No fact is given as checked against Google.
- Against 17e1a9a9e: ARCHITECTURE 135 lines added, BUILD_REPORT 112, DECISIONS 2, HOWTO 1, HUMAN_TODO 13; 0 removed in each.
- `node tools/verify.mjs --only check` after the last change to the documents: exit 0, 120 s, with the test run beside it. No full
  `pnpm verify`, as the gate note says. Nothing was copied, so `THIRD_PARTY.md` needs no row.
