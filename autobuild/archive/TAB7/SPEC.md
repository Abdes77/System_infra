# Spec of track TAB7: the arithmetic of tests and their guard

Part 43, tests of everything (`docs/REQUIREMENTS.md` section 17). Design: `docs/design/part-43.md`; **read sections 3, 4, 5, 7.2 and 13 of it,
nothing else.** Branch `claude/final-build-tab7`. **Needs nothing: it can start now.** Steps `TAB7S01` to `TAB7S08`. No migration, no feature key.

This track makes one package, `@erp/experiment-rules` in `packages/experiment-rules`: who is the winner, may this act happen, which version is given out, what
happens next with a test. It has no database, no network, no clock and no random numbers. It is what the owner's rules rest on: "maximize revenue based on real
data", and the staff's list of what the AI may never do.

## Where the track starts

- Nothing of it exists. `packages/ads-signals` is the model for a pure package: its `package.json` (`exports {".": "./src/index.ts"}`), its line in `folders` and `allowed` of
  `.dependency-cruiser.cjs`, its name in `expected.packages` of `tools/checks/layout.mjs`. The new line allows one import: `ads-signals`.
- `compareRates(a, b, days, p?)` of `@erp/ads-signals` (`src/compare.ts`) gives `insufficient_data`, `a_better`, `b_better`, `no_difference`, `inconclusive`; defaults `minTries` 200,
  `minHits` 20, `minDays` 7, `maxDays` 28, `z` 2.81, `sameWithin` 0.1. With too few tries it stays `insufficient_data` also after `maxDays`.
- Property tests use `fast-check` (MIT, development only). TADK and TSI0 add the same line to `pnpm-workspace.yaml`: whoever merges second keeps one.
- Track TAB1 makes the package `@erp/experiments` (the shape of a test, the draw) at the same time. Neither imports the other; the keys `a` to `d` are written in both.

## Rules every step of this track follows

Quoted from `CLAUDE.md`, `autobuild/COORDINATION.md` and `docs/HOWTO.md`, so that you need not search:

- Tenant data only through `getTenantDb(tenantId)`; writes only through `commitChange` (audit row and outbox entry in one
  transaction); ids from `newId()`; times in UTC; money in minor units with a currency code; conditions are JSON, never code; no
  `eval`. No SQL names a platform table and a tenant table together: they may be in different databases.
- A migration is additive, named `NNNN_words.sql`, in the numbers of this track, never edited after it was applied. A tenant table
  starts its key with `tenant_id`, calls `tenant_fn.protect`, gets a line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`), a row
  factory in `packages/db/test/tenant-rows.ts` and its rights in `packages/db/test/client-role.extras.json`. A platform table that names a tenant goes
  into `RESTORE_OUTSIDE` (`packages/server-admin/src/restore/outside.ts`) and into the deletion of a tenant (`procedures/delete.ts`).
- A definer function in `platform_api`: `security definer set search_path = pg_catalog, platform, pg_temp`, every type and table with its
  schema, arguments `p_…`, rights by name; the interface and wrapper in `packages/db/src/{contract,platform-api}.ts`; an entry in
  `packages/server/test/isolation-inputs/platform-api.ts`; the list of `packages/db/test/contract/platform-api.test.ts` (frozen: clause and reason
  to `docs/DECISIONS.md`, `pnpm contract:record`).
- Staff-only code only in `blocks-staff`, `api-contract-admin`, `server-admin`, `apps/admin`. New feature keys start off. Built-in text comes from a
  catalog. No screen is built. A job ends within 20 seconds; longer work is done in slices. Every job has its isolation case.
- Nothing this track adds may stop a hosted app from starting, and no page of the app asks the test engine (signup and the billing page excepted, TAB5).
- Before writing a piece that is not specific to this product, look for an installed or maintained package (MIT, Apache-2.0, BSD, ISC, Unlicense,
  PostgreSQL). Copy nothing from the projects `CLAUDE.md` lists. Fix the code, never weaken a test.
- **Models** (`autobuild/COORDINATION.md` section 13): reading and searching: Sonnet. A step that follows this spec in one package with tests
  named: Sonnet, medium. A step on the database, on concurrency or across packages, or one that failed once: Opus, high. A review: an agent that did not
  see the work, Opus, high. **Review F**: Fable, high, before the merge, only while the account's Fable usage of the week is under 70 %; above that it
  runs on Opus and a line goes to `autobuild/FABLE_OWED.md`.
  **For the track session:** the plan names opus for the review of TAB7S07. When `ab.mjs` prints that review, read the usage (`list_events`, kind `rate_limit_event`; `autobuild/COORDINATOR_RUNBOOK.md`, "Reading the usage"): with the Fable scope under 0.70 start that same printed agent with model `fable`, effort high; else, or when it cannot be read or Fable is refused, as printed. Never edit the plan for it.
- Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; one full `pnpm verify` ends the track.
  Start the database with `pg_ctlcluster 16 main start`. The clock is an argument in every function that decides by time.
## Requirements

**Q43.701 Contract.** The exports, names and types are those of design 7.2. `MoveInput` is written here; it holds only: state, verdict, mode, whether the limits are complete, who
applied the winner (`ai`, `kind` or `staff`), the return code, the refusals of `most` limits per version, and the times design 4 and 5.6 name.

**Q43.702 The lead.** `leadOf` is the formula of design 5.2 word for word, from totals: for a unit with value `y`, the sums of `g` and `g²` follow from `n`, `sum`, `squares`, the
baseline `m` and the shares of each stage. **`lead`, `low` and `high` are divided by the mean of `w` over the finished units**, so that they are true sizes at every share. `q` is the challenger's share divided by its share and the share of `a` together. For `better: 'less'` the sign turns. `enough` is false
below 50 finished units in either version, below 15 of the rarer outcome expected in either (`n · min(m, 1 − m)`, measure `share`), or below 100 values that are not zero in either (`hits`, measure
`amount`). A stage in which either share is 0 is left out. Totals that contradict each other (a sum above `n` for a share, a negative number) throw `TypeError`.

For measure `amount` `uncutLead` is the same mean, without a bound, from the second total (cut at the 99th percentile of the payers) with `uncutBaseline`; null when there is no second total.

**Q43.703 The verdict.** `verdictOf`, in this order: `splitIsBroken` for any stage: `broken`. Challengers shown worse by the winner goal (`e = 0.025 / c`) or by a guard goal
(`e = 0.0125 / (c · number of guard goals)`) are in `drop`; **`enough` is needed for this too, for that goal**; only `minDays` is not. In `watching` the winner goal uses `e = 0.0125 / c`. All dropped: `no_better`. A challenger ahead, `enough`, and `days ≥ minDays`: `winner`, the largest lead when there are several; **for measure `amount` only while its `uncutLead` is not below zero** (null counts as below), else `too_early`, and `undecided` when `complete`. `leadsDiffer` is true when `lead / baseline` and `uncutLead / uncutBaseline` of the winner lie more than `tolerance` apart. Every challenger inside
± `tolerance · m`: `no_difference`. `complete` and none of these: `undecided`. Else `too_early`. `c` is the number of challengers at the start, not of those left.

**Q43.704 Rates.** `verdictOfRates` maps `compareRates`: `b_better` is `winner` b, `a_better` is `no_better` with b in `drop`, `no_difference` stays; `insufficient_data` and
`inconclusive` are `too_early` before `maxDays` and `undecided` from then on.

**Q43.705 Broken split.** `splitIsBroken`: chi-square over the versions with a share above 0, true below p = 0.0001. `verdictOf` asks it once per stage each time its units have reached 200, 400, 800, … since the last answer (`VerdictInput` carries the counts at those moments, TAB2 stores them), never in between. The distribution function is computed here and
tested against printed values.

**Q43.706 Forecast.** `forecast` solves 5.2 for the number of units at which a lead of 20 % and of 50 % of the baseline would be found (bisection over `t`, with `spread` as the standard
deviation of one value), divides by the units per day and adds `afterHours`. `null` above 3,650 days or with no units. It keeps the minimum numbers of Q43.702. Within 25 % of the medians of design 5.2 for 5 → 7.5 % and 10 → 15 % paying, at 50/50 and 80/20.

**Q43.707 Limits.** `checkFacts` looks at every limit of the act. An unknown act refuses. A fact missing or of another type: `fact_missing`. A staff value missing: with `missing: 'skip'` that limit is left out; for a challenger `limit_missing`, unless the code is in `waived`. The limits of the code are always checked. `per:
'currency'` reads the value `<code>:<fact currency>`. `never` is answered before `most`. Numbers are compared as whole numbers in minor units; `below` is `<`, `at_least` is `≥`, `at_most` is `≤`. Lists compare
as sets of exact strings. `limitsComplete` is design 5.5.

**Q43.708 The guard.** `chooseVersion` is the list of design 5.1, in that order. In lines 1 to 5 `draw` is not called and `counts` is null; line 4 stands before line 5 so that in `watching` a silent watcher brings `a` for those without a unit too. In line 7 `give` is `a` and `counts` is the drawn version. `check` is asked for the version that would be given and, if that is refused and was another one,
for `a`. When all are refused: `none`. **`check` is never skipped, also for the version in use**; the caller passes `missing: 'skip'` for it, so an empty list does not stop it. A touch names version and code. `readAt` older than 10 seconds is line 4.

**Q43.709 The next move.** `nextMove` is design 4 and 5.6. `apply` only when the verdict is `winner`, the mode is `ai_applies` **and** the limits are complete **and** not `leadsDiffer`; else `wait_for_staff`. A test in `waits` is moved by nothing but a decision of staff or 30
days (`declined`), also when the mode changes; `watching` ends after 14 days as `applied`. While switched off time stands still: `stay`, except for a return. A return code always wins over everything else. In `watching`, a worse figure returns when the AI applied and warns when staff did. Refusals of `most`
limits count as a touch when the new version has at least 3, three times the old one's rate, and a binomial chance of at most 0.001.

## KPIs

| KPI | Target | How |
| --- | --- | --- |
| KTB 5 equal versions: a wrong winner; wrongly worse; half again as good: found; a sound split called broken; the lead shown | wrong winner and wrongly worse each ≤ 3.5 % of 3,000 in each row (rates 2, 5, 20, 50, 80 %; amounts lognormal with sigma 1 and 2, of which 10 % and 30 % are not zero, cut at the 90th percentile of the payers; shares 50/50, 80/20, growing 5-15-50, four versions; `watching` with 90/10; baseline half and double); ≥ 95 % of 1,000 at 5, 20 % and for amounts; ≤ 0.5 % of 3,000; within 2 % of the true lead at 50/50, 80/20 and 95/5. **Row "largest tenth pays 40 % less, 10 % more payers"** (50/50, 10 % paying, 120,000 units, 3,000 pairs; really 7 to 22 % less money): named winner ≤ 14.0, 6.3, 4.2 % at sigma 1, 1.5, 2, and `apply` ≤ 6.9, 0.8, 0.6 %: the values measured in the design, each with 2 points for chance. The row states the limit of the method; it is not a pass of it | `node tools/kpi/experiment-rules.mjs --only KTB5 --gate`, under 300 s |
| KTB 6 the rules of design 5.7 as far as they are pure (1, 2, 4, 5, 7, 8) | 0 broken in 100,000 histories; each of 15 planted faults found, among them: a winner is applied although the leads differ, a kind applies in *staff first*, a winner that waits is applied after a change of mode, a version is called worse without `enough`, an empty list stops the version in use | `… --only KTB6 --gate`, `… --plant all --gate`, under 60 s |

A history is a list of: start, draw, act with random facts, list empty, made incomplete, a new currency, limits saved, limits read late, reads that fail, switch on and off, watcher silent, version dropped, winner, mode changed, applied, touch, worse figure, undo, time passes. Seeds are
fixed and printed; a history that breaks a rule is kept as a named case. For comparison: the design's simulation gave 0 to 1.9 % wrong winners and 0.5 to 2.7 % wrongly worse.

## What changes for people using the app

Nothing.

## Frozen clauses changed

None.

## Out of scope

Tables, jobs, procedures (TAB1 to TAB3); drawing (TAB1); the codes of the kinds (TAB3, TAB5, TAB6); the arithmetic of part 44 (`@erp/automations`). If TSI0 is in `main` when S05 runs, a test compares its `harm`
with `leadOf` on 1,000 generated totals (same numbers, sign turned); if not, a line in the step report asks TSI3 for it.

## Decisions taken by default

The numbers of design 5.2 and 5.6 (50, 15, 100, 14 days, 0.025, 0.0125, 0.0001, 0.001, 30 days, 10 seconds) are constants of the package, not settings: a setting would be one more way to weaken a guard. `minDays`, `maxDays`
and `tolerance` belong to the kind and are fixed at the start of a test.

## Screens for later

None.

## Step outline

| Step | Title | Kind | Produces and proof | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TAB7S01 | Package and contract | build | `packages/experiment-rules` with `src/contract.ts`, the three lists; `pnpm check` | Sonnet medium | none (S02 uses it) | Q43.701 |
| TAB7S02 | Cases first | test | `test/cases/*.json`: 40 totals with their lead worked out by a second calculation (some at 80/20 and 95/5), 40 acts with limits, 60 inputs of the guard, 50 of the next move, from design 5; protected from then on | Opus high | Opus high | Q43.702 to Q43.709 |
| TAB7S03 | Lead, verdict, rates, split, forecast | build | `lead.ts`, `verdict.ts`, `rates.ts`, `split.ts`, `forecast.ts`; `pnpm test packages/experiment-rules` | Opus high | Opus high | Q43.702 to Q43.706 |
| TAB7S04 | Limits | build | `limits.ts` | Sonnet medium | with S07 | Q43.707 |
| TAB7S05 | Guard and next move | build | `guard.ts`, `move.ts` | Opus high | with S07 | Q43.708, Q43.709 |
| TAB7S06 | The proof | test | `tools/kpi/experiment-rules.mjs`: histories, planted faults, KTB 5, KTB 6 | Opus high | with S07 | KPIs |
| TAB7S07 | Review of the guard | review | All of `src` and the proof; the reviewer writes own histories before reading the generator; findings repaired, KPIs again | Opus high (repairs) | **Review F** | all |
| TAB7S08 | Acceptance and documents | accept | full `pnpm verify`, `pnpm check:licences`, `autobuild/kpi.json`, `docs/KPI_LOG.md`, `docs/ARCHITECTURE.md` "Tests of everything: the arithmetic", `docs/DECISIONS.md` | Sonnet medium | none | all |
