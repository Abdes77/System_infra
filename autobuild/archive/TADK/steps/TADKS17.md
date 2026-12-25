# TADKS17 · What must hold

## Outcome

Every history is checked against the simulator's truth for the seven properties of Q41.129, and eleven
planted faults show that the checks can see. If a property breaks, the function that is wrong is mended.

## Read

- autobuild/steps/TADK-common.md
- autobuild/SPEC.md lines 678 to 726 (Q41.129 to Q41.132), 940 to 942
- packages/ads/test/kad1/history.ts, pipeline.ts, pipeline.test.ts; autobuild/reports/TADKS16.md and
  its review
- packages/ads/src/** where a violation leads you

## Owns

- packages/ads/test/kad1/** (checks.ts, plant.ts, worker.ts, cases/*.json, kad1-1.test.ts to kad1-4.test.ts;
  history.ts and pipeline.ts to make them stronger, never weaker)
- packages/ads/src/** to mend (TADK-common.md, "Mending an earlier step"); docs/DECISIONS.md (new lines
  at the end)

## Do not change

- packages/ads/package.json, tsconfig.json, test/imports.test.ts, any other package or tool
- packages/ads/test/fixtures/**/*.json except as TADK-common.md allows

## Interfaces

- `checks.ts`: properties 1 to 7 of Q41.129, exactly as compared there (with the last allowed raise),
  amounts in `BigInt`; the number of months above the limit in force at their end is counted apart,
  with its cause. They convert with their own exact `BigInt` arithmetic and use none of the kernel's cost
  functions nor `src/convert.ts` (`tadk-checks.mjs proof-imports` looks).
- **Half of the histories have no watchdog** (Q41.130). `history.ts` gives `hasWatchdog: true` to every history today;
  the generator now draws it, dead in 40 to 60 % of them. All seven properties hold there as well; none is left out or
  softened because nobody looks. The review of TADKS16 found a limit passed in 4 of 32,000 histories only with the watchdog
  dead (docs/DECISIONS.md, "TADKS16 review"), and `forget_in_flight` was seen only there. A shrunk case keeps its `hasWatchdog`.
- `plant.ts`: the eleven faults of Q41.130 by name. `forget_left_month` is the fault found after TADKS13: while the accounts stand
  in two months, a change of an account in the older one is judged without the accounts that have left it.
- **Property 2 is summed on the platform's side**: for every calendar month the spending of every account in its own month,
  also of those that have left it, compared after every event until the last account's midnight has passed. A sum of the
  accounts' present months would hide the very fault.
- **The day of a raise** counts by the higher budget since TADKS15B, as the simulator spends it: `f` x (new - old) over the worst case is no
  longer an open question but a violation.
  So is a change that arrives up to 60 minutes after its verdict (TADKS15C).
- **A later month** (TADKS13C): the guard judges this month and the next, and counts a campaign without a near end day
  there as in the dearest month there is. So a raise allowed in January holds for March too. A history that breaks property
  1 or 2 in a third month is a violation like any other: never exclude it from the count.
- `worker.ts`, run as `node --import tsx packages/ads/test/kad1/worker.ts --seed <n> --first <chunk>
  --chunks <n> --size <histories per chunk> [--plant <name>]`: each chunk has its own seed made from
  the main seed and its number, so how the chunks are divided changes nothing. One JSON line per
  chunk (histories, months, moments, violations, counts for the shares); a violation is shrunk by
  `fast-check` for at most 2 minutes and printed as JSON. Exit 1 on a violation without `--plant`. With
  `--plant` it does not shrink, stops at the first violation found and exits 0, or exits 1 when there is
  none. The lines carry the counts TADKS17B adds up (its brief, "raw counts").
- Two more planted faults beside the eleven, not counted among them, in a test of their own: the guard's input
  without the new week at Meta, and without the moved end day at Google (`since` left as it was); each must give a violation, or
  simulator or generator do not reach the rules of 22 December 2026.
- `cases/`: each failing history found, by name, with a line on what was wrong. Four files
  `kad1-1.test.ts` to `kad1-4.test.ts` run all of them and 500 generated histories, 125 each, about 20 per
  test: a file runs on one processor. The 200 generated histories of `pipeline.test.ts` become part of
  the 500, with the same assertions.
- **Time.** The package's tests may take 30 s, and this step's 500 histories are the largest piece: at 60 ms each
  they are 30 s of one processor, 10 s on the three workers vitest has here. When you start, measure
  `tadk-checks.mjs time 30`; when less than 12 s are free, first make the slowest older test files cheaper with
  the same cases (TADK-common.md, "Time").
- **A target, a check or the generator is never loosened to get a pass.** A violation is a mistake in
  `src`, in the stand-in or in the simulator: decide from the spec which, and say it in the report. If
  the spec itself lets it through, take the stricter rule and write a decision line.

## Done when

- `node autobuild/steps/tadk-checks.mjs play 60 10` passes: 4,000 histories, one worker per processor, no
  violation, at most 60 ms each side by side (the share with the watchdog may fall no lower than a
  quarter; make the code faster first)
- `node autobuild/steps/tadk-checks.mjs once plants` passes: each of the eleven planted faults gives a
  violation within 20,000 histories (up to 50 minutes: in the background); the report line
  `Planted faults: ` gives for each the number of histories needed
- the shares of Q41.130, the held raises among them, hold on 4,000 histories; the report line `Shares: ` gives them,
  and the histories without the watchdog with their violations apart (`without the watchdog: <n>, violations 0`)
- `node autobuild/steps/tadk-checks.mjs time 30` and `... proof-imports` pass
- the report has the line `Plan changes needed: ` (what TADKS17B to TADKS19 must know, or `none`)
- the report has the line `Violations found: ` with each one, its cause and its case, or `none`
- `... kept spend item guard watch`, `exports all` pass; typecheck, lint and check
  pass; the report lines of TADK-common.md

## Out of scope

- The command and the 100,000 histories (TADKS17B).

**Fable owed**: independent review of the checks and of every mended function (money): do the checks
compare with the truth, and could a violation go unseen?
