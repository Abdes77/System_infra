# Review of TLFKS11a

`src/days.ts`, `holidays.json` and `zones.json` needed no change. Two problems in the tests, both fixed.

## Found and changed

1. **Medium, fixed.** The test of the 5,000 seeded calls had a time limit of its own (60 s), against the instruction for this step. It is now ten tests of 500 calls (still 5,000, each block with its own seed) without a limit. Each took 0.1 to 0.5 s on the busy machine; the default limit is 5 s.
2. **Low, fixed.** Nothing would have noticed a wrong date in `holidays.json`: the seeded test reads the same file. New test: the IE and CA dates of 2027 to 2029 against their rules. Tried by moving one CA and one IE date: it fails both times.

## Holidays

All eight countries, 24 December 2026 to 2029, were computed again by a separate script (GB: compared with https://www.gov.uk/bank-holidays.json, fetched again). No difference.

| Country | Official page opened in this review | What it proves |
| --- | --- | --- |
| CA | https://www.bankofcanada.ca/press/upcoming-events/bank-of-canada-holiday-schedule/ | every CA date from 25 December 2026 to 11 November 2027, Boxing Day on Monday 28 December 2026 included |
| CA | https://www.canada.ca/en/services/jobs/workplace/federal-labour-standards/vacations-holidays.html | the ten holidays; on a weekend: the working day before or after |
| CA | https://www.alberta.ca/alberta-general-holidays | Good Friday, Victoria Day, Labour Day and Thanksgiving of 2027 and 2028 |
| IE | https://www.workplacerelations.ie/en/what_you_should_know/public-holidays/ | the rule of all ten days, February's included; no legal right to the next working day; dates only for 2026 and 2027 |

Still by rule, no page with dates found: CA from 27 December 2027 on (except the four Alberta days of 2028), IE 2028 and 2029.
Refused (403): citizensinformation.ie, gov.ie, justice.gc.ca.

This replaces the "none opened" for CA in `TLFKS11a.md`. Easter Monday is not in the CA list: it is a holiday of the federal public service only.

## For the calling session

- British Columbia (since March 2026) and Alberta (since November 2026) no longer change their clocks. Node 22.24.0 here has time zone data 2026e, which knows both. A server with older data would be up to an hour wrong there in winter. The tests do not notice this: the Canadian openings they name are in June.

## Checked without a finding

Allowance; edges and double or impossible numbers in the brake; the search for the next opening (always later than `after`, both clock changes, several zones); bands and zones against the brief, number by number; unreadable `after`; purity and size (544 lines). Two faults put into `days.ts` on purpose (no gap after an opening, 17:00 allowed) were caught by the tests.

## Commands

- `node packages/finder/test/gate.mjs purity surface internal internal.node days days.node`: `gate ok`, exit 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, exit 0

`pnpm verify` and `pnpm test:e2e` were not run (rule of the track).

Frozen files changed: none. Copied files: none.

Decisions:

- TLFKS11a: (review) the CA dates no longer rest on the rule alone: the holiday schedule of the Bank of Canada gives the same days from 25 December 2026 to 11 November 2027, and canada.ca (general holidays of federally regulated employers) gives the same ten holidays. A holiday on a weekend: canada.ca allows the working day before or after it; after is kept, as the Bank of Canada does for Boxing Day 2026. Later CA dates are by that rule. Easter Monday stays out: it is a holiday of the federal public service, not one of the ten.
- TLFKS11a: (review) workplacerelations.ie states the rule of the Irish February holiday: its first Monday, or 1 February when that is a Friday (first in 2030). The IE dates of 2028 and 2029 follow it; `days-run.ts` holds the IE and CA dates of 2027 to 2029 against their rules.
