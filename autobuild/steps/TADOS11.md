Mark: **after TADS, TADM (with TADH)**. Needs `platform.ads_routes`, `ads_platforms` (TADS). Merged code wins over the names here
and in the spec (contract section 3).

# TADOS11 · How far a stop is

- Requirements, in full: `node autobuild/steps/tado-checks.mjs req Q41.1922 Q41.1921 Q41.1905 Q41.1912`
- After: TADOS08, TADOS10

## Outcome

Staff see how far a stop is in numbers that never say "done" while something of ours can still spend; what we do not know is said to
be not read.

## Read

- `autobuild/steps/TADO-contract.md`
- `packages/server-admin/test/advertising/overview/cases/stops.ts`
- `packages/server-admin/src/fleet/ads-overview.ts`, `packages/server-admin/src/advertising/{write-tenant,read-tenant,switch}.ts`
- the merged migration of `ads_routes` (what `released_at` and `kept_closed` mean)
- the row KAD34 of the spec: the fifteen paths

## Owns

- `packages/server-admin/src/advertising/stop-progress.ts`; the walk in `packages/server-admin/src/fleet/ads-overview.ts`;
  `packages/server-admin/src/advertising/write-tenant.ts` where a tenant that is not active is written
- `packages/server-admin/test/advertising/overview/stop-progress.test.ts`

## Do not change

- The cases: a number you think is wrong is `STATUS: BLOCKED` with the path and your own calculation.

## Interfaces and what is settled

- Provides `Pausing` and `stopProgress(db, now)`: for every standing stop its `Pausing`, in **one** platform query whatever the
  number of tenants. TADOS13 (`platforms.list`) and TADOS15 (`ads_stop_slow`) use it.
- Pairs, the four points of `confirmed`, the counting per tenant, the walk with its claim of all pairs of a tenant, its pauses of 2,
  5 and 30 minutes and its place before walk 1: Q41.1922 and Q41.1905 word for word. It runs while the pass is off.

## Done when

- all fifteen paths and every other case of `stops.ts`, each moment as real rows, give exactly the expected `Pausing`
- two ticks at once never read the same tenant; a killed page is free again after the pause in force; a tenant that can never be
  paused does not use up the ticks
- `all` and one platform's stop together: the later one counts for the walk, each entry has its own numbers
- a tenant that is not active gets only its rows of `ads_stop_checks`
- at 5,000 tenants and 25,000 pairs the query's plan and time are in the report
- the gate's other commands exit 0 (contract section 1), and last, builder only, `node autobuild/steps/tado-checks.mjs save
  TADOS11`: the full `pnpm verify` ended with exit 0 and its line `Verify: exit 0 in <s> s` is in the report

## Out of scope

- The procedures and the alert; the proof with a simulated platform (TADOS17).

## Review

**On Fable, over TADOS10 and TADOS11 together** (`git log --oneline --grep '^TADOS1[01]'`), on these questions and nothing else: can
a stop read as done while something of ours can still spend; can it commit without its wakes, or leave a tenant out; can a ceiling
be raised, or a newer stop, seal or breaker be ended, by an old page or a retry; does the wake keep the rule of `ads_due`. When no
Fable review may start (`autobuild/COORDINATION.md` section 13), it runs on opus at high and gets its line in
`autobuild/FABLE_OWED.md`. No full `pnpm verify` unless you changed product code.
