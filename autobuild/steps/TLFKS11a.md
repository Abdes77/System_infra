# TLFKS11a · Days, hours, holidays, mailbox allowance and brake

## Outcome

How many letters a mailbox may send, when it must pause, and the next moment a letter may go to a country.

## Read

- docs/design/part-39.md section 4.5 ("How many", "When", "Brakes on the mailbox"); autobuild/SPEC.md Q39.111 (without `answerMeans`, `newTextOf`); packages/finder/src/types.ts (`BrakeFacts`); src/internal/{hash,dates}.ts

## Owns

- packages/finder/src/days.ts, src/data/holidays.json, src/data/zones.json, test/days-run.ts, test/days.test.ts, test/days.node.test.ts

## Interfaces (types decided in the plan)

- `mailboxAllowance(sendingDays: number): number`: 5 for 0 to 4, 10 for 5 to 9, … 30 from 25 on. Not a whole number of 0 or more: 5. (Half after four weeks of rest is the caller's.)
- `brakeOf(facts: BrakeFacts): 'returned' | 'stopped' | null`. Numbers of letters count once; those below 1 or above `letters` not at all. `letters` 100 or more: 8 or more returned among the last 100 → `returned`; else 10 or more stopped among the last 200 → `stopped`. Below 100: 3 or more returned among the letters 1 to 40 → `returned`.
- `sendAt(country: string, longitude: number | null, after: string, seed: string): string | null`: instants as ISO text in UTC. Gap = 180 + (`hash53(seed)` mod 541) seconds. The moment is `after` + gap when every zone of the place is then within Monday to Friday, 08:00 to before 17:00, no holiday of the country; else the next such opening + gap. An unknown country or unreadable `after`: null. The result is always later than `after`.
- Zones: SE Europe/Stockholm, FI Europe/Helsinki, NO Europe/Oslo, FR Europe/Paris (overseas numbers and places are not separate here), IE Europe/Dublin, GB Europe/London. US and CA by longitude, in bands that overlap where a zone's border wanders: a place in two bands must be inside the hours of both. Start for US: from 67 to 90 W New York; 84.8 to 105 W Chicago; 100 to 118.3 W Denver, and 109 to 115 W Phoenix; 114 to 125 W Los Angeles; west of 129 W Anchorage and Honolulu. Canada: St. John's, Halifax, Toronto, Winnipeg, Regina, Edmonton, Vancouver, Whitehorse in the same way. No longitude, or one outside the bands: the hours that New York and Los Angeles (St. John's and Vancouver) have in common.
- Wall clock through `Intl.DateTimeFormat` with `hourCycle: 'h23'` and `formatToParts`, the only place of the package that uses `Intl`. `packages/formula/dates` has this for the platform but may not be imported. `date-holidays` is not taken (two packages only, and its data has a Creative Commons licence): `holidays.json` is written from official calendars, national public holidays only, for 2027, 2028 and 2029 and the last week of 2026, each source named in the report. For US and CA the federal ones. A year not on the list has no holidays: say so in the file's test, which names the last year.

## Rules of this track

- The gate of this step is the list under "Done when", not the full `pnpm verify` (that is TLFKS14's). Nobody can be asked: take the default and add a line `- <step id>: …` at the end of the section `## Final build, track TLFK` of docs/DECISIONS.md.
- `src` is pure: it imports only relative files, `tldts` and `libphonenumber-js`; no clock (`Date.now`, `new Date()` without an argument), no randomness, no network, no `process`; `Intl` only in `src/days.ts`. `test/purity.test.ts` checks it. Plain Node runs the files: imports end in `.ts`, JSON with `with { type: 'json' }`, no `enum`, namespace or parameter property.
- `pnpm check` refuses the words `company`, `companies`, `contact`, `deal` as names and in strings of `src/**/*.ts`. Say `legal_person`, `business`, `approach`. `.json` is not read: every word list and every text for people stands in `src/data/*.json`. A list of phrases may be one text separated by `|`, which keeps the file short.
- Everything a module file exports is public, and `test/surface.test.ts` refuses a name that is not on its list. What modules share stands in `src/internal/`.
- Tests that run in both environments: `test/<name>-run.ts` exports `register…Tests(windowType)`, called by `test/<name>.test.ts` (happy-dom) and `test/<name>.node.test.ts` (node), as `packages/ads-signals/test/fatigue-run.ts` and its two callers do.
- At most about 770 lines of code, data and tests together. No real mailbox, website, model or account.
- Other steps may be built at the same time: a red check in a file you do not own is not yours to repair; name it in the report. Nothing under `packages/server`, no migration, no feature key, no screen.
- Do not change `packages/finder/src/types.ts`, `src/index.ts`, `test/gate.mjs` (frozen), nor `src/internal/**` that TLFKS01 wrote, except to repair a fault, which the report then names.

## Done when

- `node packages/finder/test/gate.mjs days days.node` exits 0: every step of the allowance; the brake at 99, 100, 200 letters and at 7 and 8, 9 and 10, 2 and 3, the 40th and 41st letter, the edge of each window; `sendAt`: 07:59, 08:00, 16:59, 17:00, Friday evening, a holiday, Good Friday to Easter Monday, 24 December to the first working day; both changes of the clock in Stockholm and New York, which are on different days; New York and Los Angeles in the same instant; each border band; no longitude; 5,000 seeded calls that all fall inside the hours, each later than `after`, and a chain of 100 letters with every gap from 3 to 12 minutes inside a day
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0

## Out of scope

`answerMeans`, `newTextOf` (TLFKS11b). The inbox's own caps.
