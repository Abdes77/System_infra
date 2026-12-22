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
- Nothing this track adds may stop a hosted app from starting, and no page of the app asks the test engine.
- Before writing a piece that is not specific to this product, look for an installed or maintained package (MIT, Apache-2.0, BSD, ISC, Unlicense,
  PostgreSQL). Copy nothing from the projects `CLAUDE.md` lists. Fix the code, never weaken a test.
- **Models** (`autobuild/COORDINATION.md` section 13): reading and searching: Sonnet. A step that follows this spec in one package with tests
  named: Sonnet, medium. A step on the database, on concurrency or across packages, or one that failed once: Opus, high. A review: an agent that did not
  see the work, Opus, high. **Review F**: Fable, high, before the merge, only while the account's Fable usage of the week is under 70 %; above that it
  runs on Opus and a line goes to `autobuild/FABLE_OWED.md`.
- Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; one full `pnpm verify` ends the track.
  Start the database with `pg_ctlcluster 16 main start`. The clock is an argument in every function that decides by time.
## Requirements

**Q43.701 Contract.** The exports, names and types are those of design 7.2. `MoveInput` is written here; it holds only: state, verdict, mode, whether the limits are complete, who
applied the winner (`ai` or `staff`), the return code, the refusals of `most` limits per version, and the times design 4 and 5.6 name.

**Q43.702 The lead.** `leadOf` is the formula of design 5.2 word for word, from totals: for a unit with value `y`, the sums of `g` and `g²` follow from `n`, `sum`, `squares`, the
baseline `m` and the shares of each stage. `q` is the challenger's share divided by its share and the share of `a` together. For `better: 'less'` the sign turns. `enough` is false
below 50 finished units in either version, below 15 of the rarer outcome expected in either (`n · min(m, 1 − m)`, measure `share`), or below 15 values that are not zero (`hits`, measure
`amount`). A stage in which either share is 0 is left out. Totals that contradict each other (a sum above `n` for a share, a negative number) throw `TypeError`.

**Q43.703 The verdict.** `verdictOf`, in this order: `splitIsBroken` for any stage: `broken`. Challengers shown worse by the winner goal (`e = 0.025 / c`) or worse by a guard goal
(`e = 0.0125 / c`) are in `drop`. All dropped: `no_better`. A challenger ahead, `enough`, and `days ≥ minDays`: `winner`, the largest lead when there are several. Every challenger inside
± `tolerance · m`: `no_difference`. `complete` and none of these: `undecided`. Else `too_early`. `c` is the number of challengers at the start, not of those left.

**Q43.704 Rates.** `verdictOfRates` maps `compareRates`: `b_better` is `winner` b, `a_better` is `no_better` with b in `drop`, `no_difference` stays; `insufficient_data` and
`inconclusive` are `too_early` before `maxDays` and `undecided` from then on.

**Q43.705 Broken split.** `splitIsBroken`: chi-square over the versions with a share above 0, true below p = 0.001, never below 100 units. The distribution function is computed here and
tested against printed values.

**Q43.706 Forecast.** `forecast` solves 5.2 for the number of units at which a lead of 20 % and of 50 % of the baseline would be found (bisection over `t`, with `spread` as the standard
deviation of one value), divides by the units per day and adds `afterHours`. `null` above 3,650 days or with no units. Within 25 % of the medians of design 5.2 for 5 → 7.5 % and 10 → 15 % paying.

**Q43.707 Limits.** `checkFacts` looks at every limit of the act. An unknown act refuses. A fact missing or of another type: `fact_missing`. A staff value missing: `limit_missing`. `per:
'currency'` reads the value `<code>:<fact currency>`. `never` is answered before `most`. Numbers are compared as whole numbers in minor units; `below` is `<`, `at_least` is `≥`, `at_most` is `≤`. Lists compare
as sets of exact strings. `limitsComplete` is design 5.5.

**Q43.708 The guard.** `chooseVersion` is the list of design 5.1, in that order. `check` is asked for the drawn version and, if that is refused, for `a`; in the lines that give `current`
without a draw it is asked for `current`, and if that is refused for `a`. When all are refused: `none`. **`check` is never skipped, also for the version in use.** A touch names version and code.

**Q43.709 The next move.** `nextMove` is design 4 and 5.6. `apply` only when the verdict is `winner`, the mode is `ai_applies` **and** the limits are complete; else `wait_for_staff`. `waits` ends after 30
days as `declined`, `watching` after 14 days as `applied`. A return code always wins over everything else. In `watching`, a worse figure returns when the AI applied and warns when staff did. Refusals of `most`
limits count as a touch when the new version has at least 3, three times the old one's rate, and a binomial chance of at most 0.001.

## KPIs

| KPI | Target | How |
| --- | --- | --- |
| KTB 5 equal versions: a wrong winner; half again as good: found | ≤ 5 % of 3,000 in each row (rates 2, 5, 20, 50, 80 %, and amounts of which 10 % and 30 % are not zero; shares 50/50, 80/20, growing 5-15-50, and four versions); ≥ 95 % of 1,000 at 5, 20 % and for amounts | `node tools/kpi/experiment-rules.mjs --only KTB5 --gate`, under 120 s |
| KTB 6 the seven rules of design 5.7 as far as they are pure (1, 2, 4, 5, 7) | 0 broken in 100,000 histories; each of 10 planted faults found | `… --only KTB6 --gate`, `… --plant all --gate`, under 60 s |

A history is a list of: start, draw, act with random facts, limits saved, limits read late, switch on and off, watcher silent, version dropped, winner, mode changed, applied, touch, worse figure, undo, time passes. Seeds are
fixed and printed; a history that breaks a rule is kept as a named case. For comparison: the design's simulation gave 0 to 2.2 % wrong winners.

## What changes for people using the app

Nothing.

## Frozen clauses changed

None.

## Out of scope

Tables, jobs, procedures (TAB1 to TAB3); drawing (TAB1); the codes of the kinds (TAB3, TAB5, TAB6); the arithmetic of part 44 (`@erp/automations`). If TSI0 is in `main` when S05 runs, a test compares its `harm`
with `leadOf` on 1,000 generated totals (same numbers, sign turned); if not, a line in the step report asks TSI3 for it.

## Decisions taken by default

The numbers of design 5.2 and 5.6 (50, 15, 14 days, 0.025, 0.0125, 0.001, 30 days) are constants of the package, not settings: a setting would be one more way to weaken a guard. `minDays`, `maxDays`
and `tolerance` belong to the kind and are fixed at the start of a test.

## Screens for later

None.

## Step outline

| Step | Title | Kind | Produces and proof | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TAB7S01 | Package and contract | build | `packages/experiment-rules` with `src/contract.ts`, the three lists; `pnpm check` | Sonnet medium | none (S02 uses it) | Q43.701 |
| TAB7S02 | Cases first | test | `test/cases/*.json`: 40 totals with their lead worked out by a second calculation, 40 acts with limits, 60 inputs of the guard, 50 of the next move, from design 5; protected from then on | Opus high | Opus high | Q43.702 to Q43.709 |
| TAB7S03 | Lead, verdict, rates, split, forecast | build | `lead.ts`, `verdict.ts`, `rates.ts`, `split.ts`, `forecast.ts`; `pnpm test packages/experiment-rules` | Opus high | Opus high | Q43.702 to Q43.706 |
| TAB7S04 | Limits | build | `limits.ts` | Sonnet medium | with S07 | Q43.707 |
| TAB7S05 | Guard and next move | build | `guard.ts`, `move.ts` | Opus high | with S07 | Q43.708, Q43.709 |
| TAB7S06 | The proof | test | `tools/kpi/experiment-rules.mjs`: histories, planted faults, KTB 5, KTB 6 | Opus high | with S07 | KPIs |
| TAB7S07 | Review of the guard | review | All of `src` and the proof; the reviewer writes own histories before reading the generator; findings repaired, KPIs again | Opus high (repairs) | **Review F** | all |
| TAB7S08 | Acceptance and documents | accept | full `pnpm verify`, `pnpm check:licences`, `autobuild/kpi.json`, `docs/KPI_LOG.md`, `docs/ARCHITECTURE.md` "Tests of everything: the arithmetic", `docs/DECISIONS.md` | Sonnet medium | none | all |
