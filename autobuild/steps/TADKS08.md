# TADKS08 · Calendar

## Outcome

Local days, their first instants, weeks and months in any time zone, right over daylight saving and
fast enough for 100,000 histories. A day that is one hour wrong moves spending into another month.

## Read

- autobuild/steps/TADK-common.md
- autobuild/SPEC.md lines 206 to 215 (Q41.109)
- packages/print/src/report/range.ts lines 60 to 125 (`startOfDay`, own code to adapt)
- packages/money/src/fiscal.ts (`localDay`, the reference of the test)

## Owns

- packages/ads/src/calendar.ts, test/calendar.test.ts, test/calendar.slow.test.ts;
  docs/DECISIONS.md (new lines at the end)

## Do not change

- packages/print, packages/money, any other package; packages/ads/package.json, tsconfig.json,
  test/imports.test.ts

## Interfaces

Internal, not exported by `src/index.ts`; TADKS10 to TADKS15 use exactly these:

    localDayAt(instantMs: number, zone: string): string
    dayStart(day: string, zone: string): number      // first instant whose local day is `day` or later
    addDays(day: string, n: number): string
    daysBetween(from: string, to: string): number
    monthOf(day: string): string                     // YYYY-MM
    firstDay(month: string): string
    daysInMonth(month: string): number
    weekStart(day: string, startsOn: 0 | 1): string
    isDay(text: string): boolean                     // a day that exists

Days are numbers of days since 1970 inside. Memory: at most 64 zones and 1,000 day starts each, and it
changes no result. An unknown zone throws a `RangeError` (the guard asks `isTimeZone` first).

**Settled by the plan** (write it as a decision line): `localDay` costs 0.1 ms a call, so comparing
every hour of three years in 12 zones takes over 30 s, more than the whole package may take
(Q41.132). The full comparison therefore stands in `test/calendar.slow.test.ts` (one test per zone and
year, about 1.3 s each; `ERP_SLOW_TESTS=1` runs it, and the gates of this step and of TADKS18 and TADKS19 do).
`test/calendar.test.ts`, which always runs, compares the last hour before and the first hour after
every local midnight of the three years with `localDay`, and every hour of the two days around each
change of the zone's offset.

## Done when

- `ERP_SLOW_TESTS=1 pnpm test packages/ads/test/calendar.slow.test.ts` passes: every hour of 2026 to
  2028 in the 12 zones of Q41.109, no test over 5 s
- `test/calendar.test.ts` stays under 1.5 s per test
- cases for a skipped midnight (`America/Havana`, `Asia/Beirut`), a repeated one, a day of 23, 24 and 25
  hours, a half-hour change (`Australia/Lord_Howe`), a whole day skipped (`Pacific/Apia`, 30 December
  2011), leap days, both kinds of week
- `dayStart` agrees with a search minute by minute around every offset change of 2027 in the 12 zones
- the report has the line `Speed: ` with nanoseconds per call of `localDayAt` and `dayStart` when warm
- `node autobuild/steps/tadk-checks.mjs exports TADKS08`, `pnpm test packages/ads/`, typecheck, lint and
  check pass; the report lines of TADK-common.md

## Out of scope

- Anything about money.
