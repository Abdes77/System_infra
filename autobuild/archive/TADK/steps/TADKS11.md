# TADKS11 · Up to the end day, funds, `worstCase`

## Outcome

`worstCase` gives per account what this month, next month and everything up to the end days can cost,
and the package can say what funds are needed and what the total is over several currencies, always
rounded up.

## Read

- autobuild/steps/TADK-common.md
- autobuild/SPEC.md lines 217 to 375 (above all Q41.111, 6 to 8, and Q41.114) and 379 to 386 (Q41.116)
- docs/DECISIONS.md, the lines of the steps whose cases judge this one: `grep -n "^- TADKS09" docs/DECISIONS.md`.
  Some answers go beyond the spec's words; those lines say how and why
- docs/design/part-41.md lines 158 to 220 and 1939 to 2006
- packages/ads/src/spend.ts, src/item.ts, src/convert.ts, src/calendar.ts, src/guard.ts,
  test/run/spend.ts

## Owns

- packages/ads/test/fixtures/spend/*.json: the new case below, added, none changed
- packages/ads/src/funds.ts, src/spend.ts, src/index.ts, test/worst-case.test.ts, test/funds.test.ts,
  test/reference/spend.ts (the end range, if TADKS09 left a gap), test/exports.test.ts;
  docs/DECISIONS.md (new lines at the end)

## Do not change

- packages/ads/package.json, tsconfig.json, test/imports.test.ts, any other package or tool
- packages/ads/test/fixtures/**/*.json except as TADK-common.md allows

## Interfaces

- `worstCase(input)`: signature of design 14.5, keys in order of id, never throws for the declared types.
- Internal, for TADKS12 to TADKS14, named in the report under `Provides:`: why an account has no figure
  (malformed, unknown budget, or only a missing end day: the guard gives them different reasons);
  funds needed; the converted total of a month, with the accounts whose rate is missing.
- The conversion is `src/convert.ts` (exact, rounded up per account, then added).
- Malformed input as Q41.116 lists it: decided in the one function of TADKS10, which guard and watchdog use
  too; complete it here (two accounts with one id, a bad `now`, sums outside the safe integers).
- With `funds` null beside a managed account the need is unknown (TADKS09B).
- **A costless item without an end day** does not leave the account without a figure (Q41.110, Q41.111, 8): it can
  spend nothing, and its campaign is an item of its own with an end day. But only while its budget is 0 in the
  state counted. The reference passes over it also when a budget over 0 is in flight on it; correct that
  (`Reference corrected: Q41.111, 8: ...`).
- The range `end` cuts weeks and months like the others; the rules 4a to 4e and 5a to 5e hold in it.
- `untilEndMinor` is the open part only. An active item without an end day has no worst case in a
  managed account, and counts up to the last day of next month in a connected one.

## Done when

- a new fixed case, tags `costless-budget-in-flight` and `no-end-managed`, worked out before the code runs on it:
  a managed account with a sound campaign and an active costless item without an end day, on which a
  `set_budget` to 1,000 is in flight: no figure; the same without the change in flight has one (that case
  exists). `node autobuild/steps/tadk-checks.mjs cases spend TADKS11` passes

- every spend case passes for all three figures, none left out: `node autobuild/steps/tadk-checks.mjs run
  spend item`
- `node autobuild/steps/tadk-checks.mjs spot spend item`, `... signatures worstCase` and
  `... exports TADKS11` pass
- at least 2,000 generated accounts agree with `test/reference/spend.ts` in all three figures
- cases for the funds: figures before `from`, settled figures, two managed accounts, a connected one
  beside them, another currency than the funds, a closed account with spending; for the conversion: 0,
  2 and 3 digits, a rate with 12 digits, a sum that would be lower if rounded at the end
- each kind of malformed data of Q41.116 gives null for its account and no throw
- `... kept spend item guard watch` pass; the report has the line `Provides: `
- `pnpm test packages/ads/`, typecheck, lint and check pass; the report lines of TADK-common.md

## Out of scope

- Judging a change (TADKS12).

**Fable owed**: independent review of `worstCase`, the funds needed and the conversion (money).
