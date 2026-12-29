# TWS18S13a · KWS9 (e): a reading that does not pass or miss by chance

## Outcome

The ratio "sign-in under the door's load over sign-in without it" is measured so finely that its verdict says something about the door. **The target does not change: at most 1.05 for each of the two requests, under 200 sendings a second for ten minutes.** Only how surely it is read changes.

Why: at full size the same code read, for "code entered", 1.031, 1.0498, 1.116 (missed) 0.985 and 0.951, and a load that never touches the door read 0.955; two quiet stretches of one run differed by up to 12 % (autobuild/reports/TWS18S13.review.md, problem 2). A verdict that moves by 0.03 or more by itself is no verdict, and a run repeated until it passes is none either.

## Read

- autobuild/reports/TWS18S13.review.md, problem 2; autobuild/steps/TWS18S13.md, points 2 to 5 (what (e) is) and "Running it"; autobuild/SPEC.md, KWS9 (e)
- tools/kpi/sites/kws9-load.ts, kws9-flood.ts, kws9-signins.mjs, kws9.mjs; the cases of (e) in tools/kpi/test/kws9.test.ts; the mode `load` of autobuild/steps/tws18-checks.mjs (which fields it reads; protected); autobuild/steps/TWS18-verify.md

## Owns

- tools/kpi/sites/kws9*, tools/kpi/test/kws9.test.ts; autobuild/kpi.json and docs/KPI_LOG.md through the command; docs/DECISIONS.md (end). Nothing in packages/** or apps/**.

## Interfaces

1. **Stays**: 200 sendings a second or more, without a pause, for 600 s; every sending let through, with its mark; the 0 rows in `auth.verification`; the clean; both ratios gated at 1.05; the fields of `value` that the helper reads, with their meaning (a ratio is under load over without load); trials record nothing.
2. **First find where the spread comes from**, from times kept per sign-in, with runs that touch no door too: which part of a sign-in wanders (password or code hashing, the fake inbox, the first use of a connection, the clean-up of the database, checkpoints, the clock speed of a core that idles without load), whether the stretches drift, whether few slow requests make the p95. Remove a cause that is the measurement's own (a warm-up,
   pinned cores, equal idle work in both states, a checkpoint before each stretch). What belongs to the product stays in.
3. **Then make the estimate finer.** Your choice, for example: more sign-ins in each state; the two states in many alternating blocks beside the unbroken ten minutes, so that drift hits both; an estimate over blocks. It must still be a p95 of real sign-ins under the real load over a p95 without it: no trimming of slow requests, no mean in its place, no lowest of several.
4. **The uncertainty is part of the reading**: a 95 % interval of each ratio from the run itself (a bootstrap over blocks, seeded). The verdict, written in the code before the first counted run:
   - *met*: both ratios at most 1.05 and each interval reaches at most 0.03 to either side;
   - *missed*: a ratio over 1.05 with an interval that narrow;
   - *not measured* (`value: null` semantics of the runner, exit 1, never a pass): an interval that is wider. The detail prints ratios, intervals and the number of sign-ins.
5. **Proof that it can tell**, all with outputs in the report, as trials that record nothing: three runs without any load in both states, each ratio within 0.03 of 1; one run in which every tenth or so sign-in's database work is slowed under load (by the module loader, as TWS18-F4 of autobuild/reports/TWS18S05.md did it, not by a change in the tree) so that p95 rises by about 10 %, which must read *missed*; the control of the review (statements that touch nothing of the door).
6. **The counted run**: one, after the rule of point 4 and the method stand in docs/DECISIONS.md. Its verdict is the verdict; there is no second one to replace it. (The gate repeats the command after you; that row stands beside yours, and a verdict that differs from yours is itself a finding.) A `missed` is examined in the order of TWS18S13 ("When (e) misses"), beginning at the door: a repair in the door is **not** in this step, report `STATUS: BLOCKED` with the cause. When the spread cannot be brought under point 4 on this machine: `STATUS: BLOCKED` with what was tried and every reading.
7. The whole measurement ends within 50 minutes; its own limit is raised to 55 if it needs more than the 40 of today. Longer than a shell call: "Running it" of TWS18S13. Nothing runs beside it.

## Done when

- `KWS_STEP=TWS18S13a node tools/kpi/sites.mjs --only KWS9 --gate` exits 0, once, whole; the modes `load` and `kpi KWS9` of autobuild/steps/tws18-checks.mjs exit 0.
- `node autobuild/steps/tws18-checks.mjs tests tools/kpi/test/kws9.test.ts kws9.test.ts` passes, with cases for the three verdicts, for an interval too wide, and for a trial of one minute that still exits 0 on what its size can tell.
- The report has the table of all runs made, passed or not, in order of time, with ratio and interval.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; the full verify as autobuild/steps/TWS18-verify.md says, its line in the report.
- docs/DECISIONS.md has lines `- TWS18S13a: ...`: the method, the three verdicts, that the target is unchanged, and all readings of the first method with the reason they do not count.

## For the reviewer

Is a real slowing of 5 to 10 % still seen? Was the rule fixed before the counted run (order of the readings)? Is anything left out that a person signing in would feel? Repeat the whole measurement only when you changed what it measures.

## Out of scope

The door, the sign-in, (a) to (d), tools/accept/suites.json.
