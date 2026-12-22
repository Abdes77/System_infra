# TADFS04b · Money and time

## Outcome

Amounts and days are converted exactly: between minor units and Meta's unit, and between a day in the account's zone
and an instant. Every budget, bid, cap and end date passes here.

## Read

- autobuild/steps/TADF-common.md (all of it)
- `node autobuild/steps/tadf-checks.mjs show 710 711 Tables`
- packages/ads-wire-meta/src/tables.ts and the exported signatures of src/errors.ts
- Meta's page of currencies (saved text)

## Owns

- src/{money,time}.ts and their tests
- test/conformance.test.ts, test/conformance/{run,context}.ts: only to repair a mistake in the runner; the report says which

## Do not change

- `src/wire.ts`, `autobuild/steps/tadf-checks.mjs`, every other package

## Interfaces

- `money.ts`: `toMeta(minor, currency, digits): number` (rounds down), `fromMeta(amount, currency, digits): number |
  null`, `toDecimalText(minor, currency, digits): string` (Meta's whole units, for the cap; rounds down),
  `toPlainDecimal(minor, digits): string` (exact, for results), `fromDecimalText(text, digits, 'up' | 'exact'): number |
  null`. Whole-number arithmetic only, never floating point.
- `time.ts`: `dayStart(day, zone)` and `dayEnd(day, zone)` with offset, `localDay(instant, zone)`,
  `checkDay(day)` (throws on a day that does not exist), `futureEnd(day, zone, now)` (throws when it is past).

## Rules

Builder rule 14: this step holds generic code. One short search (installed packages, then npm) before you
write it; the only dependency allowed stays `@noble/hashes`; `Rule 14:` says what was searched and used.
A budget or bid that becomes 0 throws here; what the cap does with 0 is TADFS08's.

## Tags

- `money-write:` USD, JPY, HUF, TWD, JOD rounding down; 0, negative, fractional, unsafe and unknown currency throw; no result above the input, over 10,000 seeded amounts
- `money-read:` the same five back; unreadable gives null; a remainder of spending rounds up
- `time-dst:` both change days of New York, London and Santiago (a day without 00:00); Meta's `+0000` form is read
- `time-start:` today and past days are told apart by `now` in the account's zone, on both sides of midnight
- `time-bad-day:` empty text, 30 February, month 13 and a past end throw

## Done when

- `node autobuild/steps/tadf-checks.mjs cases s04b` passes
- the report has an accepted `Verify:` line and the lines `Rule 14:`, `Copied files:`, `Fixture corrections:`, `Shared ground changed:`

## Out of scope

- Any operation.

## For the reviewer

- Work out twenty amounts in the five currencies by hand from Meta's page and compare, among them the largest and the smallest.
- Look for floating point, for a rounding up of anything that is sent, and for days that move when the clock changes.
