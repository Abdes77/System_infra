# TSI0S07 · The proof

## Outcome

`node tools/kpi/automations-kernel.mjs` proves the guards by generated histories (KSI 1) and by simulated trials and working days (KSI 2), and proves itself by finding eight planted faults. Each command ends in under 60 seconds on 4 CPUs and gives the same numbers on every run.

## Read

- autobuild/SPEC.md, "KPIs" (the table is the target) and docs/design/part-44.md lines 226 to 340 (5.4), 342 to 368 (5.5), 406 to 417 (5.7), 799 to 803
- autobuild/PLAN_NOTES.md: P15, P24 to P28, "Measured when planning"
- packages/automations/src (all of it); tools/kpi/lib.mjs; `parseArgs` in tools/kpi/limits.mjs; `logRow` in tools/kpi/k3.mjs; tools/kpi/test/limits.test.ts (the style of the test)

## Owns

- tools/kpi/automations-kernel.mjs; tools/kpi/automations-kernel/**; tools/kpi/test/automations-kernel.test.ts; packages/automations/test/histories.json (kept histories)

## Do not change

- packages/automations/test/cases, `src/contract.ts`, `src/index.ts`. When a history shows a fault in `src`, repair the function, add a unit test beside it, and list it in the report under `Changed in src:` with the history. A target is never lowered. Missed by the four figures: raise `RARER_LEAST` in `src/harm.ts` (30, then 32, …), never `a`; cases that name the 30 then are wrong: report `STATUS: BLOCKED` with the new number and the list of the cases.

## Interfaces

`--only KSI1`, `--only KSI2` or both (default), `--gate` (exit 1 when missed), `--plant <name>|all` (see below), `--record [--step <id>]` (only then writes `autobuild/kpi.json` through `record` of `lib.mjs` with the ids `KSI1` and `KSI2`, and one row each through `logRow`; without it no file changes), `--seed <n>` (else the fixed one), `--trials <n>` for the test. Seeds, worker count and seconds are printed. Every number is derived from the seed and the index of the history or trial, so the split over workers changes nothing.

**Structure.** The main file takes the arguments, cuts the work into jobs of about half a second, hands them to `min(4, availableParallelism())` `worker_threads` and adds the answers up. Node 22 loads the package's `.ts` directly: `import * as kernel from '../../../packages/automations/src/index.ts'`. All simulations get the functions as one object `kernel`; a planted fault is a copy of it with one function replaced (`faults.mjs`), so nothing in `src` knows of faults. The generator is a seeded one by hand (`mulberry32` as in packages/ads-signals/test/random.ts); no `Math.random`, no `Date.now` except for the printed seconds.

**KSI 1** (`histories.mjs`): 100,000 histories of 20 to 60 events: write, check, limits changed, trial begins, unit drawn, act, failure, result, tick, watcher silent for a while, freeze, switch to base, return, replace, new code, a format that changes; also a state that cannot be read, a second tick on the same facts, a second burst. The harness holds the truth in its own small model (which versions are returned, who was drawn when, what is frozen) and never asks the package for it. The rules of design 5.7, checked after every event:

1. a version that was refused, returned or not completely checked is never picked by a process that reads the state; 2. no act passes a limit (a second, plain evaluation); 3. `choose` always answers with a version that can be read; 4. after a return no run that reads the state picks the returned version, for any tenant; 5. no candidate is picked while frozen or silent; 6. as far as it is pure: a second tick with the facts after the move moves nothing, and never two stages at once; 7. a returned version comes into use again only by a person or a new trial (also: a second burst within 96 hours sends nothing back); 8. a unit is counted only when the draw was open at the moment it was drawn, on either side.

A history that breaks a rule is shortened by leaving events out, printed as JSON with its seed, and kept by name in `histories.json`, which the test replays.

**KSI 2, trials** (`trials.mjs`): per base rate 2, 5, 10, 20, 50, 80, 95 %: 10,000 trials of equal versions, the mean of the day 0, +2, −2 points off `m` in turn (true rate kept in 0.1 to 99.9 %). Four independent figures: three shares at the rate and one grade in pairs (spread 0.7, each day up to 0.3 lower or higher). The early figure is the grade in half of the trials, the share in the other half where `stageMost` gives a number. Caps from `stageMost` and `STAGES`, traffic 20 times what the cap needs, so that most units meet a closed draw: ask `drawOpen` and `choose().counted` for each group of units, do not assume the answer. Stages 3 and 4: 3,000 and 5,000 units (P24). 2 % of units failing, 5 % at `most`, 5 % ending quietly for each of two reasons, in both versions. `shouldReturn` is asked at each look (at least 24, 48, 84 and 168 in the four stages) and the split at **each** failing unit. Counted by themselves: the four figures together ≤ 5 %, each count ≤ 3.5 %, all causes ≤ 15 %, for each rate; readings by offset are printed.
Halved result: 1,000 trials for 5, 20 and 80 % and each offset, the winner's figure halved, 8,000 units in stage 3 (P25); sent back by that figure in ≥ 95 %.
Printed, not gated: equal versions with 60,000 units each in stages 3 and 4.

**KSI 2, days** (`days.mjs`): a version in use for 14 days after its trial, with 7 days before it for `burstLeast`; minutes as the smallest unit, 10 minutes sliding, the tenant with the most left out unless there is one tenant; `burstLeast` once a day over the 7 latest days without a burst, and the "new normal" rule of design 5.4. Traffic: all of it in 10 working hours, or one hour of four times the mean; weekends at a fifth; days that differ by a third. Means 0.1, 1, 5 and 50 failing units per 10 minutes, 1, 2, 5, 20 and 200 tenants of very different size, 300 histories each:
- sent back by a burst ≤ 1 % in every cell; failures 3, 5 and 10 times as many for good (means 1 and 5): from the third week on ≤ 1 % a week; one tenant with 60 failing units in 10 minutes: ≤ 2 % from 5 tenants on;
- a breakdown (2 % to 50 % failing) from 10:00 on a working day in office-hour traffic: median ≤ 15 minutes from a mean of 1 on; with a peak hour the median is printed only (P26).

**Under 60 seconds.** The bound needs only sums, so a look draws binomial counts per version and stage, never single units; only failing and quietly ending units are drawn one by one (which side), because the split is asked at each. A cheap test may skip a call of `splitByChance` only when the answer is certain (`new < 3`). In the days, draw the failing units of a minute (Poisson) and give each a tenant; keep the window's counts per tenant and a count of counts, so that the largest is known without a search. Budget on one CPU: trials 100 s, days 80 s, histories 180 s.

**The eight planted faults** (`--plant`; each is found by breaking a rule of KSI 1 or a target of KSI 2; the tool prints which, with the number):

| Name | The fault | Found by |
| --- | --- | --- |
| `returned-picked` | `choose` ignores the states `returned` and `refused` | rules 1 and 4 |
| `first-limit-only` | `mayAct` looks at the first limit of an act only | rule 2 |
| `unread-content` | `choose` does not look at `format` and `checkContent` | rule 3 |
| `silent-watcher` | `drawOpen` and `choose` ignore `watchedUntil` and `freeze` | rule 5 |
| `tick-twice` | `nextStep` asks for the figure over all stages and for no time of the stage, so a second tick moves again | rule 6 |
| `burst-swings` | `shouldReturn` ignores the 96 hours | rule 7 |
| `old-side-counted` | the old side is counted while the draw is closed (found by the design's review: 95 % of equal versions sent back at two points) | rule 8, and KSI 2 at +2 points |
| `burst-against-mean` | the burst is 5 times the mean of the last 7 days, not 3 times the highest (up to 100 % in 14 days) | KSI 2, days |

`--plant all --gate` exits 0 only when all eight are found, and says so for each; a fault that is not found is an error of the proof, not of the fault.

## Done when

- `node tools/kpi/automations-kernel.mjs --only KSI1 --gate`, `… --only KSI2 --gate` and `… --plant all --gate` exit 0, each prints at most 60 s, and two runs print the same readings
- `pnpm exec vitest run tools/kpi/test/automations-kernel.test.ts` passes in under 20 s: arguments, verdicts at and past each target, `--record` into a temporary folder, small runs of each simulation with one and with four workers give the same, two planted faults, the replay of `histories.json`
- every runner in packages/automations/test/cases and `pnpm exec vitest run packages/automations` stay green
- `git status` shows no change of `autobuild/kpi.json` and `docs/KPI_LOG.md`
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- the report has a table of all readings by rate, count, offset and cell, and the seconds of each command

The full `pnpm verify` is not run in this step.

## For the reviewer (Review F)

1. **First judge the target of KSI 2.** docs/DECISIONS.md, part 44, D64: "the target of KSI 2 is 5 % for the four figures together, 3.5 % for each count and 15 % for all causes together. Rejected: 5 % for all causes, as it stood, because in our simulation each compared count alone sends back 1 to 3 % of equal versions; a stricter table, because it finds less, and an equal version would not win anyway." It was set after the last look of the design's reviewer; before, it was 5 % for all causes together. Weigh with it P15, P24 and P25 (`autobuild/PLAN_NOTES.md`): with much more traffic in stages 3 and 4 a count goes above 3.5 % (4 to 5 % measured when planning).
2. **Then, before you open `tools/kpi/automations-kernel/`**, write histories of your own in a scratch folder from design 5.4 to 5.8 (at least 30, among them two bursts, a rollback of code, a silent watcher in each stage, a tenant that leaves) and run them against the package. Only after that read the generator: what does it never produce that yours did?
3. Does the harness hold its own truth, or does it ask the package? Are the faults found for the right reason? Is a target met by the choice of the traffic?

A number of the design you find wrong stands in your report under `Number wrong:`; you do not change it, except that the 30 may be raised.

## Out of scope

- The database, processes, two real workers (KSI 3, TSI3); writing the readings (S08).
