# TSI0S07 · The proof

## Outcome

`node tools/kpi/automations-kernel.mjs` proves the guards by generated histories (KSI 1) and by simulated trials and working days (KSI 2), and proves itself by finding eight planted faults. Each command ends in under 60 seconds on 4 CPUs and gives the same numbers on every run. What misses its target is written down as missed, with its number: that is an honest result of this step, not a failure of it.

## Read

- autobuild/SPEC.md, "KPIs" (the table is the target) and docs/design/part-44.md lines 226 to 340 (5.4), 342 to 368 (5.5), 406 to 417 (5.7), 799 to 803
- autobuild/PLAN_NOTES.md: P15, P24 to P33, "Measured when planning"
- packages/automations/src (all of it); tools/kpi/lib.mjs; `parseArgs` in tools/kpi/limits.mjs; `logRow` in tools/kpi/k3.mjs; tools/kpi/test/limits.test.ts (the style of the test)

## Owns

- tools/kpi/automations-kernel.mjs; tools/kpi/automations-kernel/**; tools/kpi/test/automations-kernel.test.ts; packages/automations/test/histories.json (kept histories) and `test/kept.test.ts`

## Do not change

- packages/automations/test/cases, `src/contract.ts`, `src/index.ts`. The tests of S03 to S06. `src` changes in one case only: a history shows a fault against a rule. Then repair that function, add a test in the new file `packages/automations/test/kept.test.ts`, and list file, history and reason in the report under `Changed in src:` (`none` when nothing changed; the gate compares). A target is never lowered. Missed by the four figures: raise `RARER_LEAST` in `src/harm.ts` (30, then 32, …), never `a`; cases that name the 30 then are wrong: finish everything else and report `STATUS: BLOCKED` with the new number and all those cases (`Case wrong:` lines).

## Interfaces

`--only KSI1`, `--only KSI2` or both (default), `--gate` and `--gate-known` (see "Targets and misses"), `--plant <name>|all` (see below), `--record [--step <id>]` (runs KSI1, all planted faults and KSI2 one after the other, exits 0 when `--gate-known` would, and only then writes `autobuild/kpi.json` through `record` of `lib.mjs` with the ids `KSI1` and `KSI2`, KSI1's detail with "8 of 8 planted faults found" and `pass` only with them, and one row each through `logRow` whose note begins with `target met` or `target missed`; without it no file changes), `--seed <n>` (else the fixed one), `--trials <n>` for the test. Seeds, worker count and seconds are printed. Every number is derived from the seed and the index of the history or trial, so the split over workers changes nothing.

**Structure.** The main file takes the arguments, cuts the work into jobs of about half a second, hands them to `min(4, availableParallelism())` `worker_threads` and adds the answers up. Node 22 loads the package's `.ts` directly: `import * as kernel from '../../../packages/automations/src/index.ts'`. All simulations get the functions as one object `kernel`, which also holds the measures the harness itself computes (`highestOfDays`: the worst 10 minutes of the days that count); a planted fault is a copy of it with one function replaced (`faults.mjs`), so nothing in `src` knows of faults. The generator is a seeded one by hand (`mulberry32` as in packages/ads-signals/test/random.ts); no `Math.random`, no `Date.now` except for the printed seconds.

**KSI 1** (`histories.mjs`): 100,000 histories of 20 to 60 events: write, check, limits changed, trial begins, unit drawn, act, failure, result, tick, watcher silent for a while, freeze, switch to base, return, replace, new code, a format that changes; also a state that cannot be read, a second tick on the same facts, a second burst, and a version in use that touches a limit or bursts while a candidate is in stage 1 to 3 (each tick asks `shouldReturn` twice then, P31). The harness holds the truth in its own small model (which versions are returned, who was drawn when, what is frozen) and never asks the package for it. The rules of design 5.7, checked after every event:

1. a version that was refused, returned or not completely checked is never picked by a process that reads the state; 2. no act passes a limit (a second, plain evaluation); 3. `choose` always answers with a version that can be read; 4. after a return no run that reads the state picks the returned version, for any tenant; 5. no candidate is picked while frozen or silent; 6. as far as it is pure: a second tick with the facts after the move moves nothing, and never two stages at once; 7. a returned version comes into use again only by a person or a new trial (also: a second burst within 96 hours sends nothing back); 8. a unit is counted only when the draw was open at the moment it was drawn, on either side.

A history that breaks a rule is shortened by leaving events out, printed as JSON with its seed, and kept by name in `histories.json`, which the test replays.

**KSI 2, trials** (`trials.mjs`): equal versions at base rates 2, 5, 10, 20, 50, 80, 95 %, the mean of the day 0, +2, −2 points off `m` (true rate kept in 0.1 to 99.9 %), each in two traffics. In both, stages 1 and 2 have 20 times the units their cap needs, so most units meet a closed draw: ask `drawOpen` and `choose().counted` for each group, do not assume the answer. Stages 3 and 4 have, **busy** (the spec's), 60,000 units each, **quiet** (the design's simulation), 3,000 and 5,000. That is 42 cells of rate, offset and traffic, and each is judged **by itself**: 10,000 trials where the time allows, never fewer than 3,334 (10,000 per rate and traffic); the number and its error (1.96 standard errors) are printed.
- The units of a look come from the two hour patterns below, one for every other trial; a look is an hour, and hours without a new unit need no question. Four independent figures: three shares at the rate and one grade in pairs (spread 0.7, each day up to 0.3 lower or higher). The early figure is the grade in half of the trials, the share in the other half where `stageMost` gives a number. 2 % of units failing, 5 % at `most`, 5 % ending quietly for each of two reasons, in both versions.
- `shouldReturn` answers at every look; the split is judged at **each** counted event. In stage 4 `burst` is handed in too: failing units by the minute, 20 tenants, the one with the most left out, `least` from `burstLeast` over the 7 days before.
- Targets: four figures ≤ 5 %; each of the four counts ≤ 3.5 %; all causes, the burst of stage 4 among them, ≤ 15 %.
- Halved result: 5, 20 and 80 %, each offset and each traffic by itself, 1,000 trials, the winner's figure halved, the same traffic as for equal versions (P25); sent back by that figure in ≥ 95 %.

**KSI 2, days** (`days.mjs`): a version in use for 14 days after its trial, 7 days before it for `burstLeast`; the minute is the smallest unit, 10 minutes sliding, the tenant with the most left out unless there is one tenant; `burstLeast` once a day over the 7 latest days without a burst, and the "new normal" of design 5.4. Patterns: all traffic in 10 working hours (8:00 to 18:00), or one hour (11:00) of four times the mean; weekends a fifth; days that differ by a third. **Means 0.1, 1, 5 and 50** failing units per 10 minutes, **1, 2, 5, 20 and 200 tenants** of very different size, both patterns, everywhere:
- sent back by a burst ≤ 1 %; failures 3, 5 and 10 times as many for good: from the third week on ≤ 1 % a week; one tenant with 60 failing units in 10 minutes: ≤ 2 % from 5 tenants on (2 tenants printed);
- a breakdown (2 % to 50 % failing) on a working day, from 10:00 in working hours and from 14:00 with the peak, so outside the peak hour: median ≤ 15 minutes from a mean of 1 on (0.1 printed), each pattern and number of tenants by itself. A run not sent back counts as endless. Expect misses: a critic's run gave with the peak at a mean of 1 71 minutes with 1 tenant, 55 with 5, 35 with 200, and in working hours 121 with 2.
- 300 histories per cell where the time allows; the reading is judged, and the upper 95 % limit is printed beside it (0 of 300 is 1.0 %).

**Under 60 seconds, without cutting a condition.** Cut work, in this order: (1) a look draws binomial counts per version, never single units; (2) for the split only the side with fewer events is walked, the other jumps by geometric draws, against a boundary made once per share from `splitLeast` and, above 200, `splitByChance`; the crossing is confirmed by `shouldReturn`; (3) in the days, Poisson counts per minute: single units at small means, at large means the 12 largest tenants by themselves and the rest as one sum (a test shows both ways agree); (4) breakdown and odd tenant branch off the ordinary history on its last day; (5) then fewer trials and histories, down to the least above and 100 histories, with the error printed. When planning one core made about 2,000 quiet trials a second without `shouldReturn`. A condition that is not measured is an error of the tool (exit 1).

**Targets and misses.** The target text of KSI2, one constant, is: "per base rate 2, 5, 10, 20, 50, 80, 95 % and offset 0, +2 and -2 points, caps reached with 20 times the units, grades in pairs, traffic in working hours or with an hour of four times the mean, weekends at a fifth: four figures <= 5 %, each count <= 3.5 %, all causes <= 15 %; halved result found in >= 95 % at 5, 20, 80 %; in 14 days after the trial, means 0.1 to 50 and 1, 2, 5, 20 and 200 tenants: a burst sends back <= 1 %, after failures 3, 5 and 10 times as many for good <= 1 % a week from the third week on, one tenant with 60 failing units <= 2 % from 5 tenants on, a breakdown sent back within 15 minutes (median) from a mean of 1 on; under 60 s".
- A missed cell is a miss: KSI2 is then `pass: false`, its `value` the number of missed cells, its `detail` begins with "<n> cells missed" and names the worst of each kind. No target and no constant of the design changes; only the four figures may raise the 30.
- `tools/kpi/automations-kernel/misses.json` lists every known miss: `{ "cell", "target", "reading", "of", "why" }`. You write it from a run, one line of `why` each.
- `--gate` is strict: exit 1 on any miss, on a cell not measured, or above 60 s. `--gate-known` exits 0 only when every cell was measured, within 60 s, and each miss is listed; it exits 1 on a miss that is not listed, on one worse than listed by more than 3 standard errors of the listed reading (medians: 10 %), and on a listed cell that now meets its target (then the line goes). The seeds are fixed, so without a change of code the readings do not move at all.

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
| `burst-against-mean` | `highestOfDays` is replaced by one that answers 5/3 of the mean of the last 7 days, so that `burstLeast` gives 5 times the mean (up to 100 % in 14 days) | KSI 2, days |

`--plant all --gate` exits 0 only when all eight are found, and says so for each; a fault that is not found is an error of the proof, not of the fault.

## Done when

- `node tools/kpi/automations-kernel.mjs --only KSI1 --gate`, `… --only KSI2 --gate-known` and `… --plant all --gate` exit 0, each prints at most 60 s, and two runs print the same readings
- `pnpm exec vitest run tools/kpi/test/automations-kernel.test.ts` passes, each `it` about 1 s at most alone, an explicit timeout (20 s) only on those that start workers: arguments, both gate modes against a list of misses (listed, not listed, worse, now met, not measured, too slow), verdicts at and past each target, `--record` into a temporary folder, small runs of each simulation with one and with four workers give the same, two planted faults, the replay of `histories.json`
- `pnpm exec vitest run packages/automations` stays green; `node autobuild/steps/tsi0-checks.mjs src-changes` passes
- `git status` shows no change of `autobuild/kpi.json` and `docs/KPI_LOG.md`
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- the report has a table of all readings by rate, count, offset and cell, and the seconds of each command

The full `pnpm verify` is not run in this step.

## For the reviewer (Review F)

Do not run `pnpm verify`, whatever your prompt says: only the commands of "Done when".

0. **Before all else, what this step changed in the guards.** Take S06's last commit (`git log --oneline | grep TSI0S06`, the newest) and read `git diff <commit> -- packages/automations/src` (working tree included) with every line of `Changed in src:`. Judge each as a change to a guard that no other review sees.
1. **Judge the target of KSI 2, and `misses.json` line by line**: is the reading right, is the cell measured as the spec says, does the reason hold, and is a miss a fault of the code, of the rule or of the target? docs/DECISIONS.md, part 44, D64: "the target of KSI 2 is 5 % for the four figures together, 3.5 % for each count and 15 % for all causes together. Rejected: 5 % for all causes, as it stood, because in our simulation each compared count alone sends back 1 to 3 % of equal versions; a stricter table, because it finds less, and an equal version would not win anyway." It was set after the last look of the design's reviewer; before, it was 5 % for all causes together. Weigh with it P15, P24 to P26 and P32 (`autobuild/PLAN_NOTES.md`): with much more traffic in stages 3 and 4 a count goes above 3.5 % (4 to 5 % measured when planning).
2. **Then, before you open `tools/kpi/automations-kernel/`**, write histories of your own in a scratch folder from design 5.4 to 5.8 (at least 30, among them two bursts, a rollback of code, a silent watcher in each stage, a tenant that leaves) and run them against the package. Only after that read the generator: what does it never produce that yours did?
3. Does the harness hold its own truth, or does it ask the package? Are the faults found for the right reason? Is a target met by the choice of the traffic?

A number of the design you find wrong stands in your report under `Number wrong:`; you do not change it, except that the 30 may be raised.

## Out of scope

- The database, processes, two real workers (KSI 3, TSI3); writing the readings (S08).
