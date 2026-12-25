# TADKS13 · `watchSpend`

## Outcome

The watchdog says for each account whether its campaigns must be paused now and when to look again, so
that even a platform that keeps only its day rule cannot pass a limit between two looks.

## Read

- autobuild/steps/TADK-common.md
- autobuild/SPEC.md lines 410 to 432 (`tooOld`) and 469 to 502 (Q41.123); 710 to 712 and 726 to 728
- docs/DECISIONS.md, the lines of the steps whose cases judge this one: `grep -n "^- TADKS09B" docs/DECISIONS.md`.
  Some answers go beyond the spec's words; those lines say how and why
- docs/design/part-41.md lines 265 to 286 (the spec is stricter: a pause needs `effectMinutes`, not 30
  minutes; the share of the funds is this month's) and 2028 to 2042
- packages/ads/src/spend.ts, src/funds.ts, src/guard.ts, src/watch.ts, test/run/guard.ts

## Owns

- packages/ads/test/fixtures/watch/*.json: new cases, none changed
- packages/ads/src/watch.ts, src/index.ts, test/watch.test.ts, test/hard-limit.test.ts,
  test/exports.test.ts; docs/DECISIONS.md (new lines at the end)

## Do not change

- packages/ads/package.json, tsconfig.json, test/imports.test.ts, any other package
- packages/ads/test/fixtures/**/*.json except as TADK-common.md allows

## Interfaces

- `watchSpend(input): WatchVerdict[]`, signature of design 14.5, accounts in order of id; never throws.
- From TADKS09B, each with its cases: a malformed account makes the total, and when it is managed the funds,
  count as over for the others; `blind` goes first; the funds are for managed accounts only; funds in another
  currency count as over; a paused item with only a lifetime budget still counts what is left.
- Known and what could come are converted and rounded up **each by itself**, then added: never lower than the
  sum converted once. The review of TADKS09B left it open; add a fixed case for it, worked out by hand.
- Broken money limits (reports of TADKS11 and its review; nothing earlier checks them): a `total.limitMinor` or
  `funds.receivedMinor` that is no safe integer from 0 up counts as over, and so does a sum that is too large
  (`isTooLarge`). Each gets a fixed case, worked out by hand first.
- `B(d)`, the reading of malformed data, the totals and `tooOld` come from the earlier steps, not from a
  second formula. The three tests are always computed for every account before a verdict is given,
  because `total` and `funds` give it to others.

## Done when

- every watch case passes: `node autobuild/steps/tadk-checks.mjs run watch`;
  `node autobuild/steps/tadk-checks.mjs spot watch`,
  `... signatures watchSpend` and `... exports TADKS13` pass
- on at least 2,000 generated inputs: the order of accounts, items and rows does not matter, frozen
  input is unchanged, nothing throws; an account with nothing of ours running never gets `pause`; a
  malformed one always does; more known spending never makes a verdict milder
- `test/hard-limit.test.ts`: with `managed.hardLimit` replaced by every other value for every platform,
  `guardChanges`, `watchSpend` and `worstCase` give the same bytes for all fixed cases (mock the module
  `capabilities.ts`; `src` gets no switch for it)
- `... kept spend item guard watch` pass
- `pnpm test packages/ads/`, typecheck, lint and check pass; the report lines of TADK-common.md

## Out of scope

- The property over 2,000 histories (TADKS16B, which has the simulated platform).

**Fable owed**: independent review of the watchdog (money): what can be spent between two looks and until
a pause works, at each platform, over midnight and over the end of a month.
