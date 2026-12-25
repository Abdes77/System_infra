# TAB7S06a · The proof, first part: the simulation (KTB5)

## Outcome

One command measures with real chance how often the package names a wrong winner, drops an equal version, finds a better one, calls a sound split broken, and how true the lead it shows is. The reading goes into
`autobuild/kpi.json` and `docs/KPI_LOG.md`. S06b adds the histories to the same command.

## Read

- autobuild/steps/TAB7-rules.md: sections 1 to 5 and 11 to 13
- packages/experiment-rules/src/contract.ts and src/index.ts; packages/ads-signals/test/random.ts (seeded generator)
- tools/kpi/lib.mjs (`record`, `kpiVerdict`, `isMain`); tools/kpi/k3.mjs lines 195 to 215 (`logRow`); tools/kpi/limits.mjs lines 30 to 130 and its `main` (`--only`, `--gate`, targets, log line); docs/KPI_LOG.md lines 1 to 10

## Owns

- tools/kpi/experiment-rules.mjs (the command), tools/kpi/experiment-rules/simulate.mjs and helpers beside it; tools/kpi/test/experiment-rules.test.ts
- packages/experiment-rules/src only to repair what the proof finds, with a test and a line in the report; packages/experiment-rules/test/disputed.json (rules section 13)
- docs/DECISIONS.md: `- TAB7S06a: …` lines (rules section 12); autobuild/kpi.json and docs/KPI_LOG.md through the command

## Do not change

- The frozen case files (rules section 13). tools/kpi/lib.mjs, validate.mjs and the other KPI commands.

## Interfaces

`node tools/kpi/experiment-rules.mjs [--only KTB5] [--gate] [--quick] [--fault half-bound]`, plain Node; imports `../../packages/experiment-rules/src/index.ts` by path; step in the log from `KTB_STEP`. Seed 4307, printed, fixed now:
**never change a seed, a number of runs or a row to get a pass.** Work is spread over `worker_threads`.

All through `verdictOf`, looked at every 20 units (after 20,000 units every 100), `days` past `minDays`, `tolerance` 0.1; wrong winner and wrongly worse (of any version) counted once per run. A run ends when a winner is named or nobody is left:

| Rows | Runs | Limit |
| --- | --- | --- |
| Equal, 20,000 units: shares of 2, 5, 20, 50, 80 % and amounts (lognormal sigma 1, 2; 10, 30 % not zero; cut at the 90th percentile of the payers, second total at the 99th), each at 50/50, 80/20, growing (1,000 units at 5 %, 3,000 at 15 %, then 50 %), four even versions, `watching` 10/90 | 3,000 | wrong winner ≤ 3.5 %, wrongly worse ≤ 3.5 % |
| The same with the baseline half the truth (all five shares, amounts) and double (shares of 2, 5, 20 %, amounts; double of 50 and 80 % is no share), at 50/50 and 80/20 | 3,000; 12,000 for shares of 2 and 5 % doubled at 80/20 | the same |
| Equal, winner goal a share of 5 and of 20 %, with three guard goals of their own (2 % and 5 %, less is better; 20 %, more is better), 50/50 and 80/20 | 3,000; 12,000 at 80/20 | dropped by any goal ≤ 3.75 % |
| The same with all three guard goals "more is better", 80/20 | 3,000 | **printed and written into `detail`, no limit** (see below) |
| Half again as good: shares 5, 20 %, the four amounts (more payers), at 50/50 and 80/20, at most 80,000 units | 1,000 | found ≥ 95 % |
| Sound split, doubling from 200 to 102,400 units: 50/50, 80/20, 95/5, four versions | 3,000 | broken ≤ 0.5 % |
| Lead shown, 40,000 units, true lead +50 %: shares 5, 20 %, amounts sigma 1, 2 (10 % not zero), at 50/50, 80/20, 95/5; mean over the runs | 4,000 | within 2 % of the true lead (of the cut amounts) |
| Largest tenth pays 40 % less (values above the 90th percentile × 0.6), 10 % more payers; 50/50, 10 % paying, 120,000 units, sigma 1, 1.5, 2 | 12,000 | winner ≤ 16.0, 8.3, 6.2 %; `apply` (winner, not `leadsDiffer`) ≤ 8.9, 2.8, 2.6 % |

What the plan found by simulating the formula (reading it here is no result; measure):

- The last limits are the design's values (14.0, 6.3, 4.2; 6.9, 0.8, 0.6) plus the 2 points for chance the spec gives. True values are about 15.0, 6.1, 4.7 and 7.5, 1.1, 0.8, so without the 2 points sigma 1 and 2 cannot pass, and with 3,000 runs sigma 1 would miss by
  chance about once in 20; hence 12,000. The output prints this row under the words "limit of the method, not a pass of it".
- Shares of 2 and 5 % at 80/20 with a doubled baseline: wrongly worse 2.8 and 2.9 %.
- Design 5.6 says at most 3.75 % for up to four goals together. That holds in the first guard row (up to 3.1 %), but not at 80/20 with three guard goals of which more is better (3.9 to 4.3 %). The figure is shown, not hidden and not tuned away; the report repeats it under `For the chain session:`.

`value` in kpi.json: the largest wrong share of the rows with a limit; `detail`: the worst row of each kind with its name, the row without a limit, the seconds.

**Time.** Some 330 million calls and 10 billion drawn units. The baseline rows judge the totals already drawn for the matching equal rows (a run then goes on until all its judgments are settled); that changes no number of runs. The target is under 300 s on an idle 4-CPU machine. Between 300 and 600 s with every figure inside its limit the reading
is **missed**: `pass: false`, `detail` begins `missed on time only: <n> s`, printed as missed; `--gate` then still exits 0, so that a slow container does not stop the track, and the report says it. A figure outside its limit, or more than 600 s: `--gate` exits 1.

`--quick`: a tenth of the runs, prints "not a reading", writes nothing, refused together with `--gate`. For use while repairing.
`--fault half-bound`: the tool wraps `verdictOf`: from the returned `leads` it halves the distance of `low` and `high` to `lead` and decides rules section 3, points 2 to 4, again. **No seam in `src`.** It runs one equal row, writes neither kpi.json nor the log, and must say `target missed: wrong winner` and exit 1 with `--gate`.

Rule 14: lognormal numbers from a seeded generator are a few lines (Box-Muller); search once for a seeded generator already in the repository, else no search.

## Done when

- `node tools/kpi/experiment-rules.mjs --only KTB5 --gate` exits 0; the report states seconds and the reading of every row
- `node tools/kpi/experiment-rules.mjs --only KTB5 --fault half-bound --gate` exits 1 and prints `target missed: wrong winner`
- `pnpm test packages/experiment-rules tools/kpi/test/experiment-rules.test.ts` passes; the tool's test checks arguments, verdicts on both sides of each limit (time included) and one small run, in under 5 s
- autobuild/kpi.json has `KTB5`, docs/KPI_LOG.md its row
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- the report has the lines `Wrong cases:` and `For the chain session:`

## Out of scope

- Histories and planted faults (S06b). If a figure misses its limit though the code follows the rules file: report the figures as they are and `STATUS: BLOCKED`; no limit is changed.
