STATUS: DONE

Done when:
- every hour of 2026 to 2028 in the 12 zones, no test over 5 s: `ERP_SLOW_TESTS=1 pnpm test packages/ads/test/calendar.slow.test.ts`: 36 passed (one per zone and year), slowest 1.73 s
- `test/calendar.test.ts` under 1.5 s per test: slowest 0.73 s inside the full verify, 0.6 s without it
- odd days, in `calendar.test.ts`, "days the clock makes odd": skipped midnight (Havana 8 March 2026, Beirut 29 March 2026, and Abidjan 1912, not on the hour), repeated midnight (Havana 1 November 2026), 23, 24 and 25 hours (New York; Beirut 24 October 2026 has 25), half an hour (Lord Howe, 24.5 and 23.5 hours), the skipped day (Apia, 30 December 2011); "days, months and weeks": leap days and both kinds of week: `pnpm test packages/ads/`: 1417 passed
- `dayStart` against a search minute by minute, two days either side of every offset change of 2027 in the 12 zones (14 changes in 7 zones, none in the other 5; the numbers are asserted): same run: pass
- `node autobuild/steps/tadk-checks.mjs exports TADKS08`: "9 values and every type"; `types`: "35 types word for word"; `time 12`: "1417 tests in 8.9 s of 12"; `mended TADKS08`: "0 mended files named"
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each

Beside the gate, not kept as tests:
- 1,504,800 comparisons with `localDay`, at random instants of 1850 to 2100 and their day starts in every zone Node knows: no difference (1,000 generated cases of the same kind are a test)
- seven faults put into `src/calendar.ts` one at a time: six made tests fail. The seventh (the search for a change stops at 30 minutes) passed; the Abidjan case was added for it afterwards, and that fault was not run again

Verify: exit 0
Verify time: 1468 s
Speed: warm, `localDayAt` 260 to 510 ns per call, `dayStart` 200 to 430 ns per call (several runs of 2,000,000 calls on a machine whose speed varies); a day start not yet in memory 12 to 21 µs; `localDay` of `@erp/money` 120 to 200 µs
Rule 14: `startOfDay` of `packages/print/src/report/range.ts` (own code) was adapted, as the brief names it; `isTimeZone` of `@erp/money` and `Intl` are used. No package was searched for: the brief names the code to adapt, and `packages/ads/package.json` is frozen in this step.
Settled details: in docs/DECISIONS.md under TADKS08. Also: `findStart` asks for the offset only 16 hours before and after the day's midnight in UTC. This rests on two facts read from this machine's time zone files: no offset is wider than 15:56:08, and the two closest offset changes of any zone are 95 hours apart. When the memory is full, the entry put in first goes.
Deviations:
- two test files more than "Owns" names: `packages/ads/test/calendar-zones.ts` (the comparison itself) and `packages/ads/test/calendar-2.test.ts` (six of the 12 zones). Together the comparisons take about 5 s, and TADK-common.md asks to split a file over 3 s.
- the always-running midnight comparison uses whole UTC hours, as the slow test does; where a month starts it also compares the last millisecond before and the first one.
Skipped: none
