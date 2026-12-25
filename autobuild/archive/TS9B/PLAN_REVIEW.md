# Review of the plan of track TS9B

The plan of 16 steps was written by one planning agent (Opus, high) and attacked by three critics that did not write it. This file says, for each finding, what was
done with it. The findings were checked against the code before the plan was changed; all of them describe it rightly. The plan now has 19 steps; ids in a finding are the old ones, ids
in an answer the new ones. Fable was not used; its place in this review is listed in `autobuild/FABLE_OWED.md`.

| Critic | Model, effort | Findings | Must |
| --- | --- | --- | --- |
| Completeness, architecture, isolation, permissions | Opus, high | 10 | 6 |
| Step design, briefs and gate checks | Opus, high | 15 | 7 |
| Model, effort, cost and measuring | Opus, high | 15 | 9 |

## Completeness, architecture, isolation, permissions

1. **Formula values could be computed from stored totals and saved.** Done. `rollups` and `explainTotals` are arguments of the public `store.totals`, never members of `StoreContext`; `systemReader` and `readComputed` read live (common file 2.11, TS9BS06; tests `system-read-live:`, `computed-live:`; a gate check on the interface).
2. **With the change feed on, a stale total stays on screen.** Done in TS9BS10: a totals query whose answer has `computedAt` keeps its interval (tests `stale-total-followed:`, `live-total-unpolled:`). Nothing visible changes.
3. **The freshness test lacks two guards.** Done: cursor not above the horizon, last pass at most one hour ago, beside the epoch (TS9BS05, TS9BS06; tests `cursor-ahead-live:`, `expired-log-live:`; rebuild test `cursor-ahead:`).
4. **A field that becomes computed and plain again leaves wrong members.** Done, in another place than proposed: `writeComputed` switches off the rollups that name a field it changed, in its own transaction (TS9BS02, test `computed-toggle:`). A check at the publish or in a pass can miss two quick publishes; the write cannot. `rebuildReasonOf` also gives `config` when the definition is not allowed.
5. **The contract changes are incomplete.** Done: permissions.md §3.2, §5.2 (a named exception, 120 seconds, the guards) and §6, records.md §6.7 (TS9BS06, with a gate check). **Rejected in part:** `CLAUDE.md` is not edited by the track; the sentence is a proposal to the owner (`docs/HUMAN_TODO.md`, TS9B-3, TS9BS19).
6. **The daily check cannot finish on large types.** Done: slices of keys with a cursor of their own, two columns and an index in migration 3200 (TS9BS01, TS9BS04; tests `check-slices:`, `check-resumes:`); timed at 2,000,000 members in TS9BS15.
7. **A stored answer can be 180 seconds old.** Done: answers with `computedAt` are not kept in the totals memory (test `memory-separate:`).
8. **`fresh: true` changes its meaning.** Done: with `fresh`, stored totals answer only when nothing is pending, else live (test `fresh-pending-live:`); the default is corrected in SPEC.md and DECISIONS.md, the option's comment and records.md §6.7 by TS9BS06.
9. **A rollup that failed on bad data is rebuilt for ever.** Done in the planner (TS9BS02, test `plan-failed:`).
10. **`readPass` copies existing SQL.** Done by the second way offered: `change-feed.ts` exports its two expressions (TS9BS04), so horizon, epoch and time come from one statement.

## Step design, briefs and gate checks

1. **`validate.mjs --pass K1 K2 K4` can never pass.** Done: `--pass` before each id.
2. **K1, K2, legacy and selftest are near their limits at acceptance.** Done: TS9BS13 keeps its additions cheap and measures the four; the mode `suites-in-full` runs one that met its limit directly to its end in the gate; the excess is reported and goes to `autobuild/FINDINGS.md`. No limit is raised.
3. **`docs` stops the reviewer from correcting.** Done: it compares with the last commit of another step.
4. **`depends_on` is incomplete.** Done: TS9BS14 needs TS9BS07, TS9BS12 needs TS9BS06, and the plan job no longer names the answer step.
5. **`report.mjs` fails today for `kpi:ai`.** Done: said in the brief of TS9BS19, with the rule to insert a new row above the first one.
6. **`readings` passes on an old reading.** Done: "no reading" rows, entries of another step, entries older than the code, wrong samples and a row that disagrees with `kpi.json` are refused; the tool resets its entries before it measures.
7. **Gate checks need machine state that may be gone.** Done: K3 first (it seeds), then the totals; `perf-clean` applies only where `erp_perf` exists; with too little disk space the tool itself records "not measured"; each brief says what a retry repeats. The full verify's record cannot be replaced: when it is gone, that run is repeated.
8. **`frozen.mjs --reviewed` blocks a repair of a contract text.** Done: taken out of the review step's gate; TS9BS18 has `frozen:reviewed`.
9. **Nobody writes three bookkeeping columns.** Done: `saveCheck` and `markUnneeded` (TS9BS03).
10. **`fullrun` does not prove exit 0.** Done: it wants `success` and the last line `TS9B-EXIT 0`, both newer than the last commit; `cases` fails when vitest does.
11. **The room for `test:rollups` is too small.** Done: see cost 2.
12. **The measuring step is several steps in one.** Done: TS9BS14 (tool and room), TS9BS15 (measure and tune, reviewed on Opus at high).
13. **TS9B-KT2 is typed by hand.** Done: `pnpm kpi:totals --exactness` runs the slow oracle and writes the reading.
14. **The K3 suite limit fails on a new container.** Done: K3 is first run directly to seed, then as suite (TS9BS17).
15. **`report` refuses natural forms.** Done: headings, bold, lists and text under a label are accepted, and the common file (section 4) says how to write labels.

## Model, effort, cost and measuring

1. **Acceptance hits suite limits it may not change.** The problem is solved as steps 2. **Rejected:** raising the limits to 1.5 times the time. No existing limit is raised; an excess is measured in full, said openly and left to the keeper.
2. **The room is too small.** Done: TS9BS14 lowers `S093:check` to `S099:check`, `kpi:billing`, `kpi:jobs` and `rehearse:split` after a fresh run, each to at least 1.5 times its time, and the mode `room` checks sums, limits and `minPassed`. **Rejected in part:** `kpi:k1:selftest`, `kpi:fleet` and `kpi:rollout` are not used: the record of the first is old, and the other two write into `erp_perf`.
3. **The worker runs every job for every tenant.** Done: `tenantIds` and `scheduleNames` are both demanded and tested; `kpi:fleet` and `kpi:rollout` are not run by this track.
4. **Resuming contradicts cleaning up.** Done: a stop keeps rollups and stages; `--clean` and the end of a complete run remove them. **Rejected in part:** K3 does not refuse while rollups exist. That would change `k3.mjs`, a harness this track must not touch, and with the key off no stored total is read; `perf-clean` in the gate proves the data set is clean.
5. **Stages are tied to the commit.** Done: they carry a hash of the measured sources and the data set's marker.
6. **The gate can accept an old number.** Done, as steps 6; step, time and sample stand in each entry.
7. **TS9B-KT2 is recorded by hand.** Done, as steps 13.
8. **K3 through `accept:run` is killed without the data set.** Done, as steps 14.
9. **One counter serves work and pauses, so the lag fails after a burst.** Done in another way: there is no counter. The loop goes on while a rollup is active, and two queue keys merge duplicate loops (TS9BS08, with the arithmetic: 22 seconds at worst, 28 beside another bulk job; tests `sync-burst:`, `loop-merges:`). A higher count, as proposed, would only have moved the gap.
10. **The TS9B-KT3 sample covers one cycle.** Done: 300 saves at one a second, 100 during a build, and 100 after a burst of 10,000; the worst p95 counts.
11. **TS9B-KT4 does not say whether the rollups are built together.** Done: one after the other for the target, all three together recorded without one.
12. **K3 is not compared with main on the same machine.** Done: `k3-compare.mjs` against the commit before TS9BS01 in TS9BS15, again in TS9BS17 only if the review changed product code.
13. **The same suites run several times.** Done: TS9BS07 runs its two `cases` only; TS9BS16 runs `test:rollups` in place of `cases s03` to `s07`; TS9BS18 repeats K1 alone.
14. **The upkeep step is two steps.** Done: TS9BS02 (allowed definitions, Sonnet at high, reviewed on Opus at high).
15. **The acceptance step is long and has no split.** Done: TS9BS17 (readings) and TS9BS18 (suites, the full verify last); both keep what is newer than the last change of code on a retry.

## Left as it is

- `ab.mjs validate` warns that the last step is not of kind `accept`: this track's order wants acceptance first and the documents last, because the documents report its readings.
- Not known before the build: the real size of `erp_perf` with stored totals, the time of the daily comparison on one key with 2,000,000 members, and whether the four suites above stay inside their limits. TS9BS13 and TS9BS15 measure them.
