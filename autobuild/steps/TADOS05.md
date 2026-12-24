Mark: **after TADH**. Needs `platform.ads_pace` (4100) and the name of the bucket `app` in TADH's `pacing.ts`. Merged code wins over
the names here and in the spec (contract section 3).

# TADOS05 · Quota

- Requirements, in full: `node autobuild/steps/tado-checks.mjs req Q41.1930`
- After: TADOS03, and TADH in `main`. It comes before TADOS01 (spec, "Order"), so check TADH's names in the merged code yourself

## Outcome

What we sent to each platform is kept in slots of 10 minutes for 35 days, so that staff see how much of a day's quota is used, and a
gap is shown as a gap.

## Read

- `autobuild/steps/TADO-contract.md`
- `packages/db/migrations/platform/4100_ads_pace.sql` and TADH's `packages/server/src/advertising/transport/pacing.ts`
- `packages/server-admin/src/fleet/tick.ts` (`sweepPart`, `defaultFleetParts`) and `cursors.ts`
- `packages/server-admin/test/fleet/tick.test.ts` (how a part is tested, and the list of parts it expects)

## Owns

- `packages/server-admin/src/fleet/ads-quota.ts`
- `packages/server-admin/test/advertising/overview/quota.test.ts`
- added lines: `packages/server-admin/src/fleet/tick.ts` (the name `adsQuota` and its place), the lists of parts in
  `packages/server-admin/test/fleet/**`

## Do not change

- The other parts of the tick; `ads_pace` is only read.

## Interfaces and what is settled

- Provides `adsQuotaPart(deps?): FleetPart`, name `adsQuota`, after `sweep` (TADOS08 puts `adsOverview` behind it), and `quotaOf(db,
  now)`: per platform `used24h`, `peakPerSecond`, `gaps` as Q41.1932 needs them. The limit of the day is not read here; who reads
  it: contract section 2, "One number with TADR".
- The slot, its limits (began at most 50 minutes ago, ended at least 1 minute ago) and `on conflict` by the higher value: Q41.1930,
  with the database's clock. A gap is a slot of the last 24 hours without a row.

## Done when

- two runs at once and a repeat change nothing; a run killed between two platforms is completed by the next one
- a quiet platform has an explicit 0; an hour without a tick is a gap; the test prefix is not counted; a slot that has not ended is
  not written
- rows older than 35 days go; no transaction on a tenant schema (counted)
- the gate's other commands exit 0 (contract section 1), and last, builder only, `node autobuild/steps/tado-checks.mjs save
  TADOS05`: the full `pnpm verify` ended with exit 0 and its line `Verify: exit 0 in <s> s` is in the report

## Out of scope

- Refusals of the class `quota` and the alert (TADOS15); `platforms.list` (TADOS13).

## Review

By an agent that did not see the work, on Opus at high. Can a slot be written too low for good: a window that is still being
counted, clean-up of `ads_pace` in the middle, two clocks? No full `pnpm verify` unless you changed product code.
