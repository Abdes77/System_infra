# TADKS16 · Histories and the stand-in of the server

## Outcome

A generated story of a tenant (budgets, payments, changes, crashes, late figures, a dead system) can be
played from beginning to end against the simulated platform, with a stand-in for the server that
follows design 4.4 to 4.7 and uses the real kernel. TADKS17 adds what must hold.

## Read

- autobuild/steps/TADK-common.md
- autobuild/SPEC.md lines 574 to 590 (Q41.127, Q41.128), 591 to 634 (what TADKS17 will check), 225 to 244
  and 298 to 335 (what the caller owes the guard)
- docs/DECISIONS.md, the lines of the steps whose cases judge this one: `grep -n "^- TADKS0[79]" docs/DECISIONS.md`.
  Some answers go beyond the spec's words; those lines say how and why
- docs/design/part-41.md lines 228 to 294 (4.4 to 4.7)
- packages/ads/src/index.ts and the comments of src/item.ts, src/guard.ts, src/watch.ts, src/budget.ts;
  src/simulate/index.ts, src/simulate/world.ts; test/apply.ts

## Owns

- packages/ads/test/kad1/history.ts, test/kad1/pipeline.ts, test/kad1/worker.ts,
  test/kad1/pipeline.test.ts, helpers under
  test/kad1/; docs/DECISIONS.md (new lines at the end)
- packages/ads/src/** only to mend a mistake (TADK-common.md, "Mending an earlier step")

## Do not change

- packages/ads/package.json, tsconfig.json, test/imports.test.ts, any other package
- packages/ads/test/fixtures/**/*.json except as TADK-common.md allows

## Interfaces

- **Google's end day.** Moving it starts the month's allowance anew, so the guard refuses the daily move of
  design 4.5 on most days at a full budget. The stand-in moves it rarely there: when fewer than 21 days
  are left, first tried on the first days of a month; refused, it lowers the budget to `largestBudget` and
  tries again on the same day (`largestBudget` with that `endDay`), or lets the campaign end. Half of the plans
  at Google use `largestMovableDaily` with `moveBy` 3, the others `largestDaily`. Histories hold allowed and refused moves, nearer and later, at
  Google; the report line `Events: ` counts them.
- **A plan's new version.** The stand-in does what TADKS07 found the caller owes: `planVersionProblems` against
  every version saved before; it passes over `dates` at the `startDay` of a campaign that runs already; a
  last day that is over is not sent, the campaign is paused instead; and when the guard refuses a nearer end
  day at Google (it starts the month anew), the campaign is paused on the plan's last day. Changes of one
  item that would meet in one list (budget and end day at Google) are sent one after the other. Some
  versions drop an account's last campaign: `planChanges` pauses it. Each occurs in the histories.
- `history.ts`: a `fast-check` arbitrary of a history as plain JSON (so that a failing one can be shrunk,
  printed and kept as a case), and the statistics TADKS17 needs for the shares of Q41.130.
- `pipeline.ts`: `playHistory(history, options)` plays it and gives TADKS17 a call after every event and
  at every local midnight, with what the checks need: the simulator, the last allowed raise per
  account, for the total and for managed accounts, with the limits and funds then in force; every
  guard call. `options.plant` names a planted fault (Q41.130) that spoils the guard's input or answer
  at one marked place each; TADKS17 fills in the ten.
- **The stand-in never asks the simulator for the truth (`spent`)**; only `act`, `live`, `figures`. A
  test proves it with a simulator whose `spent` throws.
- State is what a database would hold: budgets, days, journal, `since`, kept with `itemAfter` only. A
  crash drops everything in memory at the named point; the journal stays.
- `worker.ts`, run as `node --import tsx packages/ads/test/kad1/worker.ts --seed <n> --first <chunk>
  --chunks <n> --size <histories per chunk>`: plays chunks and prints one line of JSON per chunk, with at
  least `histories` and `watchdogHistories` (whole numbers); exit 0 when all were played. Each chunk has its
  own seed made from the main seed and its number. TADKS17 adds the checks and `--plant` to it.
- **Time decides whether the proof can be run at all.** 100,000 histories in 30 minutes on 4 processors
  allow 72 ms of one processor each, checks and start included. This step's gate plays 2,000 histories,
  one worker per processor, and allows **45 ms**; TADKS17's, with the checks, 60. So events are played in
  order of time, not minute by minute; nothing is asked twice; formatters and day starts are kept.

**Settled by the plan** (write it as a decision line with your measurement): **the watchdog runs in every
history.** Only if the 45 ms cannot be met after the code was made faster (profile it: `node --cpu-prof`;
the watchdog's looks at an unchanged account are the first place), lower the share of histories in which
it runs, by seed, no further than the time demands and **never under a quarter**; in the rest it is dead
from beginning to end. The gates count the share from the worker's own lines. A dead watchdog is the
harder test for limits and funds (design section 4), but pauses in flight, resuming and `blind` need it.

## Done when

- at least 25 histories written by hand in `pipeline.test.ts`: each crash point of Q41.128, a lost answer
  read back, a create missing in two reads and sent again once, an end day moved, a late payment, a
  refund, a dispute, a stop with a change in flight, 40 days dead, a person's campaign,
  a safety pause and the resuming after it
- `node autobuild/steps/tadk-checks.mjs play 45 5` passes
- 200 generated histories play to the end without a throw, about 20 per test; the same history
  gives the same bytes
- the report has the lines `Per history: ` (milliseconds, and the watchdog's share with the reason) and `Events: ` (how often each event, crash
  point, platform and guard reason occurs in 2,000 histories)
- `node autobuild/steps/tadk-checks.mjs kept spend item guard watch` and
  `exports all` pass; `pnpm test packages/ads/`, typecheck, lint and check pass; the report lines of
  TADK-common.md

## Out of scope

- The watchdog alone (TADKS16B); the checks of Q41.129, the planted faults (TADKS17); the command.

**Fable owed**: independent review of the generator and the stand-in: does the stand-in help the guard
anywhere (reads the truth, repairs, waits), and which dangerous story can the generator not make?
