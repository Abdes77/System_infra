STATUS: DONE

# TADOS04 · Health

`adsHealth(facts)` is built as contract section 4 and Q41.1911 say. No full `pnpm verify` and no `save` (brief "Beside:");
the work is uncommitted.

## Done when

- `health.test.ts` runs every case of `cases/health.ts` through `describe.each` and passes `facts` to `adsHealth` with no cast;
  `expectTypeOf` also asserts that the case types and the exported `AdsHealthFacts` / `AdsHealth` are equal (checked by
  typecheck).
- Generated run: seeded loop (mulberry32) of 2,000 facts in `health.test.ts`: never throws, reasons single and in table
  order, null only without reasons, `bad` exactly with a bad reason; it also asserts that every reason and every health occurs.
- `node autobuild/steps/tado-checks.mjs tests .../overview/health.test.ts .../overview/cases.test.ts`: `Test Files 2 passed
  (2)`, `Tests 542 passed (542)`.
- `node tools/verify.mjs --only typecheck`: `verify: pnpm typecheck ok`. `--only lint`: `verify: pnpm lint ok`. `--only check`:
  `check ok: layout, ... selftest`. `node autobuild/steps/tado-checks.mjs scope`: `scope: 6 files read`, exit 0.

## Decisions

- `ADS_HEALTH_REASONS` is `readonly { reason, weight: 'watch' | 'bad' }[]` in table order; `unreadable` weighs `watch`.
  `adsHealth` returns `reasons` as `AdsHealthReason[]` (narrower than the contract's `string[]`, assignable to it).
- An alarm counts when its day is exactly today or yesterday (UTC); a day after today does not count.
- `figures_missing` rests on `figuresDay` alone, which by its definition is non-null only while campaigns run.
- Shares (90 %, 80 %, 10 %, 1 %) are compared by cross-multiplying integers, so no limit is rounded.
- A share above the budget gives a negative limit, so any spending is `near_budget`.

## Cases in doubt

None.

## Deviations

None.

## Skipped

None (no live check).

## Rule 14

No search: a platform-specific table of rules. Followed the form of `src/fleet/rules.ts`.

## Provides

`adsHealth`, `AdsHealth`, `AdsHealthFacts`, `AdsHealthReason`, `ADS_HEALTH_REASONS`:
`packages/server-admin/src/advertising/health.ts` (not exported from the package index).

## For the chain session

Nothing.

Verify: exit 0 in 1646 s (1604 test files, 62907 tests)
