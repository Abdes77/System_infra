STATUS: DONE

# TLFKS11a: days, hours, holidays, mailbox allowance and brake

Built: `packages/finder/src/days.ts` (`mailboxAllowance`, `brakeOf`, `sendAt`), `src/data/holidays.json`,
`src/data/zones.json`, `test/days-run.ts`, `test/days.test.ts`, `test/days.node.test.ts`.

## Done when

1. `node packages/finder/test/gate.mjs purity surface internal internal.node days days.node`
   -> `gate ok: purity surface internal internal.node days days.node` (exit 0).
   - Allowance: every step and the values that are no day count.
   - Brake: 99, 100, 200, 201 letters; 7/8 returned, 9/10 stopped, 2/3; letters 40 and 41; window edges.
   - `sendAt`: 07:59, 08:00, 16:59, 17:00, Friday evening, a holiday, Good Friday to Easter Monday,
     24 December 2026 and 2027 to the first working day; both clock changes in Stockholm and New York;
     New York with Los Angeles; each border band; no longitude; 5,000 seeded calls held against a second
     reading of the wall clock (inside the hours, later than `after`, the first opening); a chain of 100
     letters with gaps of 3 to 12 minutes inside a day; shortest and longest gap.
2. `node tools/verify.mjs --only typecheck` -> `verify: ok in 2.8 s`;
   `--only lint` -> `verify: pnpm lint ok`, exit 0;
   `--only check` -> `check ok: layout, ... selftest`, `verify: ok in 203.5 s`.

The 5,000-call test has a 60 s timeout: it takes about 2 s alone and passed 5 s once on the busy machine.
`pnpm verify` and `pnpm test:e2e` were not run (track rule).

## Holidays: pages per country and year

| Country | 2026 (from 24 Dec) | 2027 | 2028 | 2029 | Page |
| --- | --- | --- | --- | --- | --- |
| SE | rule read, date worked out | same | same | same | https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/lag-1989253-om-allmanna-helgdagar_sfs-1989-253/ (Midsummer Eve, Christmas Eve, New Year's Eve added by the brief) |
| FI | rule read, date worked out | same | same | same | https://almanakka.helsinki.fi/en/flag-days-and-holidays (eves added by the brief) |
| NO | rule read, date worked out | same | same | same | https://lovdata.no/dokument/NL/lov/1995-02-24-12 and https://lovdata.no/dokument/NL/lov/1947-04-26-1 |
| FR | read | read | read | read | https://calendrier.api.gouv.fr/jours-feries/metropole.json (2027 also seen on https://www.service-public.gouv.fr/particuliers/vosdroits/F2405) |
| IE | read | read | by rule, not read | by rule, not read | https://www.workplacerelations.ie/en/what_you_should_know/public-holidays/ |
| GB | read | read | read | read | https://www.gov.uk/bank-holidays.json (union of the three parts) |
| US | read (25 Dec) | read | read | read | https://www.opm.gov/policy-data-oversight/pay-leave/federal-holidays/ |
| CA | by rule, not read | by rule, not read | by rule, not read | by rule, not read | none opened: canada.ca, justice.gc.ca, bankofcanada.ca refused or answered nothing |

2030 and later have no holidays; the test names 2029 as the last year.

## Existing code (rule 14)

Nothing searched beyond the brief: `date-holidays` is ruled out there, `Intl` does the wall clock,
`hash53` and `dayNumber` of TLFKS01b are used.

## Decisions

Added to docs/DECISIONS.md, section "Final build, track TLFK":

- TLFKS11a: canada.ca, justice.gc.ca and bankofcanada.ca gave no page (403 or empty reply), so the CA dates of `holidays.json` are worked out by rule and were not read: the ten general holidays of the Canada Labour Code; one on a Saturday or Sunday moves to the next working day that is free. Somebody should hold them against the official list.
- TLFKS11a: Ireland has no substitute day in law for a public holiday on a weekend, so none is listed (the official page lists 25 and 26 December 2027, a weekend, as they are). Its 2028 and 2029 dates are by rule, not read.
- TLFKS11a: the "last week of 2026" in `holidays.json` starts on 24 December, so that Christmas Eve 2026 is a holiday in SE and FI.
- TLFKS11a: the ends of a longitude band belong to it; a longitude that is no number counts as none. `sendAt` reads `after` only with `Z` or an offset: a time without one would be read in the zone of the machine.

Deviations: none from the brief. Curl was used for the official pages as the brief allows; one WebFetch
try at a canada.ca page returned 404.

Skipped: no live checks. Open: the CA dates should be held against the official list.
