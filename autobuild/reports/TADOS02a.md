STATUS: DONE

# TADOS02a · Cases first: health

102 worked states of `adsHealth` with their reader. Three files, all under `packages/server-admin/test/advertising/overview/`:
`cases/types.ts`, `cases/health.ts`, `cases.test.ts`. No product code.

## Done when

- **The reader passes.** `node autobuild/steps/tado-checks.mjs tests packages/server-admin/test/advertising/overview/cases.test.ts`:
  `Test Files 1 passed (1)`, `Tests 435 passed (435)`, exit 0.
  It asks for: at least 40 cases, unique names, no state twice; each of the 24 reasons alone and beside others; reasons of the table only,
  once each, in its order; the worst reason decides; `health` null only without reasons and only for a readable tenant with state `off` or
  null; `unreadable` exactly with `facts.unreadable`; facts that can stand together (real UTC times and days, none after `now`, whole
  amounts, `figuresDay` null exactly when no campaign runs, a change in doubt is in flight).
- **A line of reasoning beside each state.** Counted with awk: 102 states, none without a comment line directly above it.
- **Every choice is listed:** `Decisions:` below.
- **The gate's other commands:** `protected TADOS02a` exit 0; `scope cases` exit 0; `node tools/verify.mjs --only lint` exit 0;
  `--only typecheck` exit 0 (71 s); `--only check` exit 0 (81 s). `verified TADOS02a` cannot pass yet: it needs the session's `save`
  (contract sections 1 and 7). I ran no full `pnpm verify`, so there is no line `Verify:`.

Further check, not kept in the tree: I wrote a throwaway function from the table and ran all states against it; none disagreed. The same
person wrote both, so this finds slips, not a wrong reading of the spec. Then I changed one limit or condition at a time in 50 ways (strict or
not, a second more, 28/30/31 days, null as 0, what `unreadable` leaves out). 49 were caught by at least one state. The one left, an
unknown budget taken as 0 in `funds_low`, cannot give another answer: no funds of 0 or more are under 10 % of 0.

## Decisions:

Lines for `docs/DECISIONS.md` (step TADOS02a). The first seven fix what TADOS04 must answer.

- TADOS02a: `off` or null with nothing running gives `health: null` and no reasons even with an alarm of today, a seal, a proposal or an open
  staff task; contract section 4 puts this before every row of the table. The task itself stays in the staff list.
- TADOS02a: `off` with campaigns still running and no other fact is `ok`, not bad: the table's only reasons for it are the alarm
  `feature_off_running` and `runs_though_stopped`.
- TADOS02a: `spend_unlisted` with `spentMinor` 0 and `unlistedMinor` 1 is a reason (1 is over 1 % of 0); only `near_budget` asks for something
  spent.
- TADOS02a: `funds_low` measures by the whole budget, not by the budget less the share, as the table says "10 % of the budget".
- TADOS02a: when the share is the whole budget, any spending is `near_budget` (at least 90 % of 0).
- TADOS02a: alarms of codes outside the table (`breaker`, `ceiling`, `exposure`, `too_large`, `place_unclear`) give no reason; the reason
  `breaker` comes from an open breaker of a platform only.
- TADOS02a: the limits are exact, no rounding to whole minor units: 29,999 of 33,333 is under 90 %.
- TADOS02a: a month of 30 days is worked out too (24 of 30 days over), because only there exactly 80 % is reached; with 28 and 31 days no day
  shows whether "less than 80 %" is strict.
- TADOS02a: each of the twelve alarms stands alone at its limit (yesterday); just past it (the day before) all twelve stand in one state; "today"
  alone for one bad and one watch alarm, and for the others together with more.
- TADOS02a: `types.ts` also has `HealthCase` and the `Pausing` of Q41.1922, which contract section 4 uses without writing them out.

Left open on purpose, no state for it: an alarm whose day is after the day of `now` (raised in the seconds after midnight, while the tenant is
read). The table says only "today or yesterday"; the next pass counts it either way.

Deviations: none.

Skipped: none; the step has no live check.

Rule 14: no search; the step is this product's own data. The reader uses Vitest, which is installed.

Provides:
- `cases/types.ts`: `AdsHealth`, `AdsHealthFacts`, `HealthCase`, `Pausing`, `StopCase`, `StopPair`, `SwitchCase`, `PlatformRow`, `Caller`,
  `PermissionCase` (all but the first three for TADOS02b)
- `cases/health.ts`: `HEALTH_CASES: readonly HealthCase[]` (for TADOS04's `health.test.ts`)

For the chain session: nothing beyond contract section 7 (append the lines under `Decisions:` to `docs/DECISIONS.md`, then `save`).

Verify: exit 0 in 1713 s (1603 test files, 62768 tests)
