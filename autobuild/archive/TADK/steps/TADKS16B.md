# TADKS16B · The watchdog alone

## Outcome

The last net is shown to hold by itself: against a platform that keeps only its day rule and ignores
week and month, with the guard's month rules worthless, the watchdog pauses in time in 2,000 histories.

## Read

- autobuild/steps/TADK-common.md
- autobuild/SPEC.md lines 538 to 582 (Q41.123, the last property above all) and 802 to 804
- docs/design/part-41.md lines 265 to 286
- packages/ads/src/watch.ts, src/simulate/world.ts, src/capabilities.ts; the line `Provides: ` of
  autobuild/reports/TADKS15.md

## Owns

- packages/ads/test/kad1/watchdog.ts, test/kad1/watchdog-1.test.ts to watchdog-4.test.ts;
  docs/DECISIONS.md (new lines at the end)
- packages/ads/src/** and src/simulate/** only to mend (TADK-common.md, "Mending an earlier step")

## Do not change

- packages/ads/package.json, tsconfig.json, test/imports.test.ts, test/kad1/history.ts, pipeline.ts,
  worker.ts, any other package or tool
- packages/ads/test/fixtures/**/*.json except as TADK-common.md allows

## Interfaces

- `watchdog.ts`: its own small generator (`fast-check`) over all six platforms, one to three accounts,
  limits, a total and funds that are near, zones with midnights and month ends inside the story. **Kiritimati with Pago
  Pago (25 hours apart) over a month end with a total that is near in at least 10 % of the histories, Amsterdam with New York
  in at least 10 %**: only the first pair reaches the gap TADKS13A closed (the review of TADKS13: 35 of 13,962 without the pair
  being aimed at). The
  platform is `createWorld` with `dayRuleOnly` and greed `max` in at least half of the histories. Figures
  come on time (`figureDelayMinutes`); the watchdog is asked exactly when its last `nextCheckMinutes` is
  over; a pause reaches the platform 0 to 60 minutes after its look (60 in at least half) and works after the platform's `effectMinutes`; nothing else acts.
- What must hold, against the simulator's truth and in every one of the 2,000 histories: no account month
  over its limit, no total over the budget, never more managed spending than the funds. Histories start
  inside their limits.
- `itemAfter` is that of TADKS15B; since TADKS15C `watchSpend` counts 60 minutes for the pause on its way before `effectMinutes` (Q41.123).
- Stories may be short (a few days): what matters is the time between two looks and until a pause works.
- A violation is a mistake in `src/watch.ts` or in the simulator. Decide from the spec; the watchdog may
  only become stricter. Keep the history as a named case.

## Done when

- 2,000 histories (four files of 500, about 1 s per test) with 0 over a limit; at least 30 % of them hold a
  pause, each platform and each `cause` but `blind` occurs in at least 5 % (the report line `Watched: `
  gives the counts)
- the test can see: with a watchdog that looks half as often as it says, that takes 0 for
  `effectMinutes`, or 0 for the 60 minutes on the way, at least one history passes a limit; and when each account is watched with the figures of its own
  month only up to its touched days (the rule before TADKS13A) and with 0 for the way, at least one history with Kiritimati and Pago Pago
  passes the total (pauses arrive at once there; with the 60 minutes counted the old rule covers clocks 25 hours apart by itself). The sum of a month is taken from the platform's side, each account's own month
- `node autobuild/steps/tadk-checks.mjs run spend item guard watch`, `... kept spend item guard watch` and
  `... time 27` pass; typecheck, lint and check pass; the report lines of TADK-common.md

## Out of scope

- The seven properties of Q41.129 and the planted faults (TADKS17).

**Fable owed**: independent review of the watchdog's proof (money): can the stories reach the worst moment
between two looks at every platform, and does the test see a watchdog that is too slow?
