# Spec of track TSI0: the guards as arithmetic

Part 44, automations that improve themselves (`docs/REQUIREMENTS.md` section 18). Design:
`docs/design/part-44.md`; **read sections 3, 5, 7.1 and 10 of it, nothing else.** Branch
`claude/final-build-tsi0`. Needs nothing. Steps `TSI0S01` to `TSI0S09`. No migration, no feature key.

This track makes one package, `@erp/automations` in `packages/automations`: which version runs, whether an
act is allowed, whether a version goes back, whether it moves on. It has no input or output of its own: no
database, no network, no clock, no random numbers. All other tracks of the part call it. It is what
the owner's sentence rests on: "there should be built in mechanisms that avoid failures and can restore a
previous version as soon as a problem is detected".

## Where the track starts

Nothing of it exists. The model for the package is `packages/ads-signals`: its `package.json`
(`exports {".": "./src/index.ts"}`), its line in `folders` and `allowed` of `.dependency-cruiser.cjs`
(`'packages/ads-signals': []`) and in `expected.packages` of `tools/checks/layout.mjs`. Step 1 adds the
same lines for `packages/automations`. Property tests use `fast-check` (MIT, development only); TADK adds
the same line to `pnpm-workspace.yaml`: whoever merges second keeps one.

## Rules every step of this track follows

Quoted from `CLAUDE.md`, `autobuild/COORDINATION.md` and `docs/HOWTO.md`, so that you need not search:

- Tenant data only through `getTenantDb(tenantId)`; writes only through `commitChange`, or inside the
  write of the automation's own `commitChange`; ids from `newId()`; times in UTC; money in minor units with
  a currency code; filters are JSON. No SQL names a platform table and a tenant table together: the
  two may be in different databases.
- A migration is additive, named `NNNN_words.sql`, in the numbers of this track, and never edited after it
  was applied. A tenant table starts its key with `tenant_id`, calls `tenant_fn.protect`, gets a line
  in `TENANT_TABLES` and a row factory in `packages/db/test/tenant-rows.ts`. A platform table that names a
  tenant goes into `RESTORE_OUTSIDE` (`packages/server-admin/src/restore/outside.ts`) and into the tenant's
  deletion (`packages/server-admin/src/procedures/delete.ts`).
- A definer function in `platform_api` needs the interface and wrapper of `@erp/db`, an entry in
  `packages/server/test/isolation-inputs/platform-api.ts`, and the lists of
  `packages/db/test/contract/platform-api.test.ts` (a frozen list that grows: clause and reason to
  `docs/DECISIONS.md`, `pnpm contract:record`).
- Staff-only code stays in the four staff packages. New feature keys start off. Built-in text comes
  from a catalog. No screen is built.
- A job lasts at most 20 seconds in every queue (`RUN_LIMIT_MS`, `packages/jobs/src/run.ts`).
- Nothing this track adds may stop a hosted app from starting.
- Copy nothing from the projects `CLAUDE.md` lists. Fix the code, never weaken a test.
- **Models** (`autobuild/COORDINATION.md` section 13): reading and searching: Sonnet. A step that follows this
  spec in one package with tests named: Sonnet, medium. A step on the database, on concurrency or across
  packages, or one that failed once: Opus, high. A review: an agent that did not see the work, Opus, high.
  **Review F** below: Fable, high, before the merge, only while the account's Fable usage of the week is
  under 70 %; above that the review runs on Opus and a line goes to `autobuild/FABLE_OWED.md`.
- Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`;
  one full `pnpm verify` ends the track. Start the database with `pg_ctlcluster 16 main start`.

## Requirements

**Q44.101 Contract.** The exports, names and types are those of design 7.1. `ReturnFacts`, `StageFacts` and
`StageRule` are written here and hold only numbers, times and codes that sections 5.4 and 5.5 name.

**Q44.102 Definitions.** `defineAutomation` throws on: a key of another form; no parts or more than 24; two
parts with one key; a base that `checkContent` refuses; more than four figures; not exactly one figure that
names the winner; no early figure, or one with `after` over 72 (unit tenant: 720); a limit whose `act` is not in `acts`; a number part without a finite range; a text part
over 8,000 characters. The returned object is frozen.

**Q44.103 Contents.** `checkContent` takes anything and never throws. It refuses an unknown part, a missing
part, a value of another kind, a number outside its range or with more decimals, a choice not in the list,
and a content over 64 KB. In texts it refuses, each with its own code: a link or `www.`, an e-mail
address, a telephone number (seven digits or more, with the usual signs between), an amount of money (a
number beside a currency sign or code), `{name}` that is not declared, a word with an underscore that is not in
`toolNames` (that is how tools are named), `<`, `>`, three backticks, characters that cannot be seen, and direction marks. It answers
all problems, not the first.

**Q44.104 Limits.** `mayAct`: an act not in `acts` is `unknown_act`. Every limit of that act is looked at. A
fact that is missing or of another type is `fact_missing`. A staff limit with no value yet does not refuse.
When several refuse, the order is `never`, `output`, `most`. A limit of kind `never` rests on a fact that code computes from the version and from what the run read at its start: not from what the
model wrote, and not from state that can change during the run (a stop word, a take-over, a lead won meanwhile). The package cannot see that, so `defineAutomation` demands `why` beside each
`never`, which says both, and the reviewer reads it. A `never` whose value is the staff's (`{ staff: true }`) is refused: that value can change under a sound version. `below` is `<`, `at_most` is `<=`; numbers are
compared as numbers, money in minor units.

**Q44.105 The draw, and choosing.** `drawOpen(state, input)` is the one question of design 5.4: in stage 1 to 3 true when the tenant takes
part, not `freeze`, not `base`, not `full`, the version in use is not from code with another hash than `baseSha256` (unless `baseSha256` is in `returnedBases`), `state.now < watchedUntil`, the candidate in state `trial` and its `limitsRev` equal to the
current one; in stage 4 true when the tenant takes part, not `base`, and `state.now < watchedUntil + 45 minutes` (60 in all). It is asked before a unit is drawn;
only then has the unit an `arm`, on both sides alike. The figures of a unit go by its arm, whatever it runs later. `Choice.counted` says that the unit has an arm **and** runs that arm's version; only then does a failure or touch count for
the split.

`choose` in this order; the first that fits decides. All times are compared with `state.now`, the clock of the database.

1. `base` true, in `state` or, when that is null, in `remembered`: the process's own base, not counted. `state` null otherwise: `remembered.inUse` when the caller hands in a state at most 5 minutes old (never its candidate), else the own base; not counted.
2. A trial in stage 1 to 3, the unit has the arm `new`, and the trial still gives the candidate out (as `drawOpen`, without `full`): the candidate. In every
   other case of a trial in stage 1 to 3: `against`; `watch_silent` when that was the reason.
3. A trial in stage 4, watcher heard from within 60 minutes: arm `old` gives `against`, everything else the version in use. Later:
   `against` for all, `watch_silent`.
4. The version in use.
5. The version chosen is the version in use (in stage 1 to 3 that is `against`), has origin `code` and another hash than `baseSha256`: the process's own base, unless that hash is in
   `returnedBases`.
6. Whatever was chosen has the wrong `format` or does not pass `checkContent`: `previous`; that too: the
   base, `unreadable`.

A version in state `refused` or `returned` is never answered, wherever it appears in `state`; the process's own base is the last resort, also when it was returned and the process cannot know.

**Q44.106 The harm.** `harm` is the formula of design 5.4 word for word, computed from totals: for a unit
`y`, the sums over units of `h` and `h²` follow from `n`, `sum`, `squares`, `mean` and `share` of each stage.
For `better: 'less'` the sign turns. For grades `share` is 0.5, because they come in pairs (design 5.4). `enough` is false below 50 finished units in either version, below 30 of the
rarer outcome expected in either (type `share`: `n · min(m, 1 − m)`), or below 30 ratios that are not zero (`nonZero`); for grades only the 50 count. `worse` needs
`enough`. A stage with a share of 0 or 1 is refused with `TypeError`.

**Q44.107 Tenants as units.** `harmOfTenants`: one-sided Welch test at 0.01, `enough` from 15 on each side. The changes are
`(after − before) / before`; a tenant whose `before` is zero is not handed in, nor is tenant number one, which was placed and not drawn. A tenant that left is handed in with the worst change for `better` (−1 or +1) at the end of the stage in which it left, and has no arm in later stages. `tenantOrder` is a shuffle from the trial's id (the same on every machine); `tenantsOnNew` gives 5; 15 % rounded up; 50 %; all but the larger of 20 and 10 %. The arm of a tenant is `place < tenantsOnNew(stage, tenants)`.
The distribution function is computed in the package and tested against printed values.

**Q44.108 Failures.** `splitByChance(newCount, oldCount, share)` is the probability that at least `newCount`
of all fall on the new version if both were equal (binomial, summed in logarithms; right to 1e-9 up to
10,000). `splitLeast(share)` is the table of whole numbers made from it: for 0 to 200 failing units of the old version the least number of
the new one, at least 3, with a probability of at most 0.001. Fixed points for the test: 5 % gives 3, 3, 4, 7 for 0, 1, 5, 20;
15 % gives 4, 5, 7, 13; 50 % gives 10, 13, 22, 46; 90 % gives 66, 88, 154, 352.

**Q44.109 Going back.** `shouldReturn` is the table of design 5.4: on trial and in stage 4, one touch of a
`never`; failing units of the present stage at or above `splitLeast`; the same for `most` and for each reason in `quietEnds`; `harm.worse` for any figure, and `harmOfTenants.worse` where tenants are the units. Later: touches of 3
units in 24 hours from at least 2 tenants. In stage 4 **and** later: at least `burstLeast` different units of the version in use failing in 10 minutes; `burstLeast` null: no burst; the version that a burst put in use bursts within 96 hours of the last burst: `{ stay: 'elsewhere' }`; any other version is judged as usual. The caller hands in the number of units without those of the tenant with the most, unless only one tenant uses the automation. `burstLeast(highest, days)` is a function
of the package: `max(10, 3 · highest)`, at most `ceil(1.5 · yesterday)`, null when the automation has run for less than 7 calendar days. All
counts are different units, and for the split only counted ones. The base never goes back; whether a burst has its cause `elsewhere` is asked before that, so a base that a burst put in use answers `elsewhere` too. Order when several hold: limit, failures, burst, figure.

**Q44.110 Going on.** `nextStep` is the table of design 5.5. **Stages 1 to 3** end only when all hold: the least time and the early figure's `after` have passed; the tick read the totals within the last 30
minutes (its own clock mark, not the age of a row); `harm.enough` is true for an early figure **with the units of this stage alone**; no figure is `worse` over all stages. To stage 3 also: the
staff limits are `complete`; else `stay`, `limits_incomplete`. `replace` only from stage 3, only when the test names the new
version the winner and the mode is *the AI applies it*; else `waits_for_staff`. `no_better` when the test says no difference; `undecided` after 90 days (tenants: 150). Frozen: `stay`.
**Stage 4** asks for no figure: `finish` after 14 days; it never ends as `undecided`.
**Tenants as units**: stage 1 at least 7 days with no comparison; stages 2 and 3 end only after `harmOfTenants` with `enough` and not `worse`; stage 4 after such a comparison, or after 60 days without one; when nothing is compared (`compares: false`), after 14 days.
`stageMost(early, { mean, notZero })` gives the most units of stage 1: share `ceil(1.2 · 30 / min(m, 1 − m))`, ratio `ceil(1.2 · 30 / notZero)` (the part of the units that is not zero), at least 60, null above 360 (then no trial begins); 360 for a grade, where `full` comes earlier, at 60 pairs. A stage whose draw is closed, whose units are all finished, where no unit or pair waits to be graded (`gradesWaiting` 0), where the month's amount is not the reason (`paidOut` false), and whose early figure is still not `enough` ends the trial: `undecided`, `too_few_figures`.

## KPIs

| KPI | Target | How |
| --- | --- | --- |
| KSI 1 the eight rules of design 5.7 (3 to 5 and 7 as far as they are pure) | 0 broken in 100,000 histories; each of 8 planted faults found | `node tools/kpi/automations-kernel.mjs --only KSI1 --gate`, `… --plant all --gate`, under 60 s |
| KSI 2 equal versions sent back by any cause; halved result found | by the four independent figures together ≤ 5 % of 10,000, by each count (failures, `most`, each quiet reason) ≤ 3.5 %, by all causes together ≤ 15 % (each is reported by itself), for base rates 2, 5, 10, 20, 50, 80, 95 %; ≥ 95 % of 1,000 at 5, 20, 80 %. **Always with** the caps of 5.5 reached in busy traffic (20 times as many units as the cap needs), a mean 0, +2 and −2 points off `m`, 2 % of units failing and 5 % ending quietly for each of two reasons in both versions, one of the four a grade taken in pairs on days up to 0.3 lower or higher, and **traffic with hours**: all of it in 10 working hours, or one hour of four times the mean, weekends at a fifth, days that differ by a third, for means of 0.1 to 50 failing units per 10 minutes. The same for a version in use for 14 days after its trial: ≤ 1 % sent back by a burst, with 1, 2, 5, 20 and 200 tenants of very different size; with failures that become 3, 5 and 10 times as many for good while weekends stay quiet: from the third week on ≤ 1 % a week; and with one tenant that adds 60 failing units in 10 minutes: ≤ 2 % from 5 tenants on; a breakdown (2 % to 50 % failing) sent back within 15 minutes (median) from a mean of 1 on | `… --only KSI2 --gate`, under 60 s (run the rates side by side) |

A history is a list of: write, check, limits changed, trial begins, unit drawn, act, failure, result, tick, watcher silent
for a while, freeze, switch to base, return, replace, new code, a format that changes. Seeds are fixed and
printed; a history that breaks a rule is kept as a named case. For comparison, the simulation of the design
(design 5.4) gave at most 3.7 % for four figures and 98 to 100 %. One of the 8 planted faults is the one the review of the design found: the old
side counted while the draw is closed (95 % of equal versions sent back at two points); another is a burst measured against the mean (up to 100 % in 14 days).

**For the Fable review of TSI0S07:** the targets of KSI 2 by cause (5 %, 3.5 %, 15 %; `docs/DECISIONS.md`, part 44, D64) were set after the last look of the design's reviewer, who has not seen them. Judge them here: before, the target was 5 % for all causes together.

## Out of scope

Tables, jobs, procedures (TSI1); the staff list (part 43); real cases (TSI2); the test's own verdict (TAB2).

## Decided by default

A text with an amount of money is refused, although a harmless one exists ("within 2 days for 0 €"): amounts come
from the tenant's settings. Numbers of section 5.4 and 5.5 are constants of the package, not settings: a
setting would be one more way to weaken a guard. The constant that holds four figures under 5 % is the 30; if KSI 2 misses its target,
that number is raised, and `a` stays.

## Step outline

| Step | Title | Kind | Produces and proof | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSI0S01 | Package and contract | build | `packages/automations` with `src/contract.ts`, the three lists; `pnpm check`, `pnpm typecheck` | Sonnet medium | none (the next step uses it) | Q44.101 |
| TSI0S02 | Cases first | test | `test/cases/*.json`: contents, acts, 80 states for `drawOpen` and `choose`, 40 for `shouldReturn`, 40 for `nextStep`, worked out by hand from sections 5.4, 5.5; protected from then on | Opus high | Opus high | Q44.102 to Q44.110 |
| TSI0S03 | Definitions, contents, limits | build | `define.ts`, `content.ts`, `limits.ts`; `pnpm test packages/automations` | Sonnet medium | Opus high | Q44.102 to Q44.104 |
| TSI0S04 | The draw and choosing | build | `choose.ts` | Opus high | **Review F** (one review for S04 to S06: all of `src`) | Q44.105 |
| TSI0S05 | Harm, tenants, failures | build | `harm.ts`, `tenants.ts`, `split.ts`; reference values from an independent calculation written in the test, the formula checked against the paper (arXiv 2103.06476) | Opus high | **Review F** (as S04) | Q44.106 to Q44.108 |
| TSI0S06 | Going back, going on | build | `return.ts`, `stages.ts`, `order.ts` | Opus high | **Review F** (as S04) | Q44.109, Q44.110 |
| TSI0S07 | The proof | test | `tools/kpi/automations-kernel.mjs`, histories, planted faults, KSI 1 and KSI 2 | Opus high | **Review F** (the reviewer writes own histories before reading the generator) | KSI 1, KSI 2 |
| TSI0S08 | Licences and acceptance | accept | `pnpm check:licences`, full `pnpm verify`, `autobuild/kpi.json`, `docs/KPI_LOG.md` | Sonnet medium | none | all |
| TSI0S09 | Documents | docs | `docs/ARCHITECTURE.md` "Automations with versions", `docs/DECISIONS.md` | Sonnet medium | none | all |
