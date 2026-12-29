# Review of TADKS08

This is the second pass. The first one left no report, only two new cases in the tree; both are kept and were checked again.

## Found and changed

1. **Medium (gate): the package's tests took 10.4 to 11.3 s; the gate allows 10 s.** Repeated here before the repair: 10.4, 10.5 and 10.8 s, so no flaky
   result. The two calendar files took about 8.5 s of worker time, nearly all of it `localDay` of `@erp/money` making two formatters at every call.
   Repair, in `packages/ads/test/calendar-zones.ts`: `referenceDay` still calls the real `localDay`, but while it runs, and only then,
   `new Intl.DateTimeFormat` with the same arguments gives the formatter made for them before. No case, instant or zone was taken out.
   With that the comparison is short enough for one file: `calendar-2.test.ts` is gone and its six zones are in `calendar.test.ts`.
   `calendar.slow.test.ts` still calls `localDay` untouched.
   After it, `time 10` passed 9 times in a row: 6.4 to 9.1 s, 1,419 tests before and after. Most of what is left is the tests of earlier steps (`diff-*`, `plan-*`).
2. **Low (tests), from the first pass:** two cases in `calendar.test.ts`, "days the clock makes odd": Algiers 1911 (midnight put back before it is reached,
   by a change that is not on the hour) and Kamchatka 1984 (midnight skipped at 12 hours from UTC).

`src/calendar.ts` was not changed: no fault was found in it. docs/DECISIONS.md has one new line, "TADKS08 (review)"; it replaces what the
builder's second line and the first point under "Deviations" of the build report say about two files. No frozen contract file was changed by the step or by this review.

## Checked

- `referenceDay` against the plain `localDay` at 40,000 instants of 1850 to 2097 in all zones Node knows: no difference (temporary test, removed).
- `localDayAt` and `dayStart` at 15 instants around every change of offset of 1840 to 2039 in all those zones, the changes found without `src`:
  no difference (temporary test, removed).
- Nine faults put into `src/calendar.ts` one at a time (the search for a change left out, or stopped at 30 minutes; a window of 11 hours; the rule for a skipped
  midnight, for a repeated one, for a day that comes twice; three limits off by one): the tests of `calendar.test.ts` fail for each. The file is as it was.
- Results worked out by hand; all agree:
  1. New York, 14 March 2027 (second Sunday): starts 05:00Z, the 15th 04:00Z, so 23 hours
  2. St. John's, 8 November 2027 (the day after the change, -3:30): 03:30Z
  3. Kiritimati (+14), 1 January 2027: 31 December 2026, 10:00Z
  4. Lord Howe, 4 April 2027 (+11) and 5 April (+10:30): 3 April 13:00Z and 4 April 13:30Z, so 24.5 hours
  5. Kolkata (+5:30), 1 January 2028: 31 December 2027, 18:30Z
  6. London, 31 January 2027 23:30Z is still 31 January; 30 June 2027 23:30Z is 1 July, another month
  7. week of 29 February 2028 (a Tuesday): Sunday 27, Monday 28 February
  8. 31 December 2026 to 1 March 2028: 1 + 365 + 31 + 29 = 426 days
- The build has no `Mended:`, `Fixture corrected:` or `Reference corrected:` line. Nothing is copied from elsewhere but the own `startOfDay` of `packages/print`.
- The interfaces are those of the brief, none is exported by `src/index.ts`; memory stops at 64 zones and 1,000 days each and is tested.

Checks: exit 0
(`pnpm test packages/ads/`: 1,419 passed; `calendar.slow.test.ts` with `ERP_SLOW_TESTS=1`: 36 passed; typecheck, lint, check; `tadk-checks.mjs` `report`, `mended`, `exports TADKS08`, `time 10`.
No full verify, as TADK-common.md says for a review that changes only `packages/ads` and documents.)
