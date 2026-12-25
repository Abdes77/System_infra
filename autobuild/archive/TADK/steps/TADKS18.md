# TADKS18 · Independent proof and harden

## Outcome

Someone who did not see the proof being made tries to break the kernel: with an own model of the
platforms, own histories and own hostile inputs. Whatever is found is mended and stays as a named case.
Design 10.1 asks for exactly this before the track is merged.

## Read

- autobuild/steps/TADK-common.md
- docs/design/part-41.md lines 146 to 340 (section 4), 1939 to 2042
- autobuild/SPEC.md lines 217 to 625, 777 to 828 and 877 to 895; lines 678 to 697 (what must hold)
- packages/ads/src/index.ts and the comments of the exported functions
- the vendors' pages in `CAPABILITIES[...].sources`

**Do not open, before your own proof has run:** `packages/ads/test/months*.test.ts`, `test/month-inputs.ts`, `test/story-guard.ts`, `test/story-watch.ts`, `test/later.test.ts`, `packages/ads/test/kad1/**`, `packages/ads/src/simulate/**`,
`packages/ads/test/reference/**`, and the reports and reviews of TADKS09 and TADKS15 to TADKS17B (TADKS17-time too). Say in
the report that you kept to it (`Not opened: `). Afterwards you may read everything.

## Owns

- packages/ads/test/independent/** (new: own month model, own generator, `run.ts`, a short test)
- packages/ads/test/kad1/cases/** (a find that is a history), packages/ads/test/hostile.test.ts (new)
- packages/ads/src/** to mend; docs/DECISIONS.md (new lines at the end); autobuild/kpi.json and
  docs/KPI_LOG.md (written by the command)

## Do not change

- packages/ads/package.json, tsconfig.json, test/imports.test.ts, any other package, tools/**
- packages/ads/test/fixtures/**/*.json except as TADK-common.md allows; no existing test is changed

## Interfaces

- `test/independent/run.ts`, run as `node --import tsx packages/ads/test/independent/run.ts --histories
  20000 --seed <n>`: exits 1 on a violation, prints it, prints counts. Written day by day from the
  design, the spec's rules and the pages, with its own local days, its own conversion and its own constants: each platform
  constant is typed from the vendor's page with the address in a comment, not from `CAPABILITIES`. Of the
  package it imports `src/index.ts` alone (`tadk-checks.mjs proof-imports independent` looks). It calls
  `guardChanges`, `itemAfter`, `worstCase`, `watchSpend`, `largestDaily`, `largestBudget`, `largestMovableDaily`,
  `fundedUntil`
  as a server would. It checks at least: no month over the account limit or the total, managed
  spending never over the funds, the total summed for each calendar month over every account's own month, also of those that
  have left it, each compared with the last allowed raise (Q41.129). To show that it
  can see, it must find a violation when the guard's next-month check and when its changes in flight
  are left out. One child per processor, chunk seeds that do not depend on their number, at most 10
  minutes for 20,000 histories. It must hold for any seed; the gate also uses one of its own.
- Its own table of what starts anew at which change comes from the pages (Google 10487143 for the end day,
  Meta 190490051321426, TikTok's page on daily budgets), not from the spec's marks.
- Aim where the other generator may be thin: end days moved at Google and then budgets, budgets changed within a week at Meta
  and TikTok, weeks over a month end, budgets changed several times in a day, changes around
  midnight and month ends, two and three zones over a month end (Amsterdam with New York, Kiritimati with Pago Pago) with
  a total that the older month nearly fills and raises tried between the midnights, people's campaigns without an end day over
  a February into a March, an account that was never read, a refund between claim and answer, figures that stop, limits
  that are met exactly, items with lifetime budgets, a cut that costs more (E4).
- Also a raise that works late on the day it was confirmed, a budget and an end day sent again just before midnight, and a raise
  minutes after a pause (decision 30). Every change, pauses too, reaches the platform 0 to 60 minutes after its verdict, often 60, above all around week and month ends. A start on the day on which the budget was lowered while the campaign was paused is the
  caller's to avoid.
- **Rates**: your caller gives the guard, per currency, the highest rate of the months in which an account stands, plus 10 %, never a
  rate of a month to come (Q41.129, 2); your months' rates may lie up to 9 % above each other.
- **Known and open, mend it here**: `guardChanges`, `largestBudget` and `fundedUntil` can throw for dates at the end of the year 9999
  (docs/DECISIONS.md, "TADKS17 time review"); Q41.116 says they never throw. They fail closed: refused, 0 or null as Q41.116 has it.
  Look also at the year 0001.
- **Time**: the package's tests take 26 to 30 of the 30 s allowed. Your short test and `hostile.test.ts` together take at most 1.5 s;
  the long histories belong in `run.ts`. When more is needed, make older tests cheaper with the same cases first.
- Hostile input for every exported function (`checkPlan`, `parseLanding`, `planChanges`,
  `planVersionProblems` included): largest amounts, thousands of items and rows, empty lists, doubled
  ids, odd zones, strange text, frozen objects. None may throw where the spec says it does not, take
  over 1 s, or answer a wrong figure.

## Done when

- `node autobuild/steps/tadk-checks.mjs once independent 41` exits 0, and the two spoiled guards are found
  (report line `Can see: `)
- after your last change to the package: `... once kad1 TADKS18 18` exits 0 (another seed than TADKS17B's) and
  `... kad1 TADKS18 18` passes. The heavy runs and the full verify one after the other, in the background,
  never side by side
- the report has the lines `Not opened: ` and `Finds: ` (each with cause, change and case, or `none`)
- `ERP_SLOW_TESTS=1 pnpm test packages/ads/test/calendar.slow.test.ts` passes
- `node autobuild/steps/tadk-checks.mjs time 30`, `speed 5`, `types`, `exports all`, `hardlimit`, `proof-imports
  independent`, `run spend item guard watch`, `kept spend item guard watch` and
  `signatures checkPlan planHash changeKey objectMarker planChanges guardChanges worstCase largestDaily
  fundedUntil watchSpend parseLanding landingUrl createSimPlatform` pass
- typecheck, lint and check pass; the report lines of TADK-common.md

## Out of scope

- New features, changed shapes, looser targets. The documents (TADKS19).

**Fable owed**: the independent proof itself (design 10.1) and the review of every function mended in it
(money).
