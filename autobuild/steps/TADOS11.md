Mark: **after TADS, TADM (with TADH)**. Needs `platform.ads_routes`, `ads_platforms` (TADS). Merged code wins over the names here
and in the spec (contract section 3).

# TADOS11 · How far a stop is

- Requirements, in full: `node autobuild/steps/tado-checks.mjs req Q41.1922 Q41.1921 Q41.1905 Q41.1912`
- After: TADOS02b, TADOS08, TADOS10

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

- Settled on 23 December 2026 (`grep 'TADOS02b\|TADO (session)' docs/DECISIONS.md`): `structure_at` more than 60 seconds after the stop for
  every pair, one without an open account too; a route released at exactly the time of the stop is in the set; a live route counts as an
  open account of today, so the 150 minutes hold for an account connected anew. A campaign that a person switches on at the
  platform after its tenant was closed is not seen by a stop. By kind of account (chain session, 23 December 2026): in a **connected**
  account it is the customer's own money, and naming it is enough; in a **managed** account it is our money, and naming it is not
  enough: TADM's closing must end the account at the platform (closed, or its cap at what was spent), and staff see one that still
  spends (`autobuild/PLAN_REVIEW.md`, "Open until TADOS01"). The Fable review asks whether both hold in the merged code.
- Provides `Pausing` and `stopProgress(db, now)`: for every standing stop its `Pausing`, in **one** platform query whatever the
  number of tenants. TADOS13 (`platforms.list`) and TADOS15 (`ads_stop_slow`) use it.
- Pairs, what leaves the set, the four points of `confirmed`, pairs without an open account, the counting per tenant, the walk with
  its claim of all pairs of a tenant, its new reading after 45 minutes, its pauses of 2, 5 and 30 minutes and its place before walk
  1: Q41.1922 and Q41.1905 word for word. It runs while the pass is off.

## Done when

- every case of `stops.ts`, each moment as real rows, gives exactly the expected `Pausing` for each stop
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

Read exactly: `src/advertising/{switch,stop-progress,write-tenant,read-tenant}.ts`, `src/fleet/ads-overview.ts`,
`tools/ads/platform-switch.mjs`; `T/{switches,stop-progress}.test.ts` and `T/cases/{stops,switches}.ts`; the SQL of `ads_due_put`,
`ads_due_tenants`, `ads_exposure_put`, `ads_platform_state` and `ads_breaker_open`; the claim that calls them; Q41.1920 to Q41.1923.
(`src/` and `T/` as in the contract.)

**The session starts this review on fable, high** (contract section 7), over TADOS10 and TADOS11 together (`git log --oneline --grep
'^TADOS1[01]'`), on these questions and nothing else: can a stop read as done while something of ours can still spend; can it commit
without its wakes, or leave a tenant out; can a ceiling be raised, or a newer stop, seal or breaker be ended, by an old page or a
retry; does the wake keep the rule of `ads_due`. No full `pnpm verify` unless you changed product code.
