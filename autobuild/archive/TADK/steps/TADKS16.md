# TADKS16 · Histories and the stand-in of the server

## Outcome

A generated story of a tenant (budgets, payments, changes, crashes, late figures, a dead system) can be
played from beginning to end against the simulated platform, with a stand-in for the server that
follows design 4.4 to 4.7 and uses the real kernel. TADKS17 adds what must hold.

## Read

- autobuild/steps/TADK-common.md
- autobuild/SPEC.md lines 657 to 677 (Q41.127, Q41.128), 678 to 724 (what TADKS17 will check), 225 to 247
  and 302 to 352 (what the caller owes the guard), 875 to 893 (the day of a raise, decision 30)
- docs/DECISIONS.md, the lines of the steps whose cases judge this one: `grep -n "^- TADKS0[79]\|^- TADKS13[AC]\|^- TADKS14\|^- TADKS15[BC]" docs/DECISIONS.md`.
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
- **Month ends in several zones** (Q41.128). `monthTotal` was wrong here until TADKS13A and no test saw it, so the
  histories must be able to. At least half of those with two or more accounts have two or three zones; Amsterdam with New
  York, and Kiritimati with Pago Pago, each in at least 2 % of all; raises and starts are tried in every hour between
  the first and the last midnight of a month end, in months the total is nearly used up (one account's January full,
  the other's raise small enough for its own limit). The stand-in treats a raise held with `total_cap` and `worstCase`
  null as design 4.5 treats a refusal that ends by itself: it lowers and pauses nothing, and tries again when
  the accounts are in one month. The report line `Events: ` counts zones per history, both pairs, raises tried and
  held in those hours. `playHistory` hands TADKS17 the local month of every account at every event, and the platform
  is asked for each account's own month also after the account has left it.
- **What the caller owes** (Q41.110): an item stays in the input with its rows until its last day is settled, also a removed one; a
  person's campaign seen for the first time gets rows for the days it may have run; a connected account is read once before
  anything is raised (`no_figures` until then). Histories hold people's campaigns without an end day at Microsoft, Amazon and
  Meta over the turns to a 31-day month, and a connected account added in the middle.
- **What the caller owes** (reviews of TADKS13C and TADKS14, `docs/DECISIONS.md`):
  - where `from` is the wider one of Q41.128, it reaches back to the first day of the platform's week in which the month begins,
    at Meta as well as at LinkedIn. With the contract's day, a raise there can be refused and the watchdog say `near` on the 1st to
    the 7th although nothing is overspent: that is a refusal like any other, no violation;
  - the day of `fundedUntil` is for all campaigns together: moves to an earlier day are sent first and the later ones only when
    those are confirmed. When it is the end day a campaign already has, nothing is sent (at Google it would start the month anew);
  - `largestBudget` with `endDay` holds once the budget is confirmed, not in one list with it: the end day is sent after it.
- **What the caller owes** (TADKS15B):
  - while a change is in flight, the guard gets the item as it is, but with the `days` of `itemAfter(item, action, { sentAt, confirmedAt: now, ... })`
    (Q41.110): else a raise sent at 23:54 and not yet confirmed at 00:26 is counted too low for the day before. The planner's trial:
    0 above the worst case with it, some at every platform without;
  - a campaign whose budget was lowered while it was paused is started after `since.day` at the earliest, unless the report of
    TADKS15B says that `itemAfter` now covers it;
  - since TADKS15B a budget or end day sent again never lowers the worst case. The stand-in still sends none on purpose, but a
    lost answer can make one: some histories hold it.
- **What the caller owes** (TADKS15C): a change reaches the platform at most 60 minutes after its verdict (Q41.110, decision 30).
  - The claim and the verdict are one instant, `sentAt`; it is sent at once. What was not sent within 60 minutes (a crash, a dead system, a queue) is not sent
    any more: it goes back to `ready` and through the claim, and so the guard, again. Pauses too, but they are claimed again at once.
  - Histories hold changes and pauses that reach the platform 0 to 60 minutes after the verdict, 60 and 59 often, at least a third of them judged in the last
    150 minutes before the end of a day, week (Sunday; at LinkedIn Monday begins it) or month; the answer comes then or later still. Until it is confirmed the change
    stays in flight. The report line `Events: ` counts them, and how many crossed a midnight, a week end and a month end on their way.
  - A test shows that the stand-in never sends a change older than 60 minutes.
- `history.ts`: a `fast-check` arbitrary of a history as plain JSON (so that a failing one can be shrunk,
  printed and kept as a case), and the statistics TADKS17 needs for the shares of Q41.130.
- `pipeline.ts`: `playHistory(history, options)` plays it and gives TADKS17 a call after every event and
  at every local midnight, with what the checks need: the simulator, the last allowed raise per
  account, for the total and for managed accounts, with the limits and funds then in force; every
  guard call. `options.plant` names a planted fault (Q41.130) that spoils the guard's input or answer
  at one marked place each; TADKS17 fills in the eleven.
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
  refund, a dispute, a stop with a change in flight, a raise judged 90 minutes before a month end that arrives 60 minutes later, a claim found again after 61
  minutes, 40 days dead, a person's campaign,
  a safety pause and the resuming after it, the month end of the review of TADKS13 (Amsterdam 93,000 of 100,000, a raise in
  New York at 23:30 UTC on 31 January) and one with Kiritimati and Pago Pago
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
