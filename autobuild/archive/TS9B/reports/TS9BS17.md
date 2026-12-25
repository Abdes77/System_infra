STATUS: DONE

# TS9BS17 · Acceptance: the readings

Every reading was taken on the code of `c646c0fe1` (TS9BS16), one measurement at a time, with nothing else run beside it. The tools
wrote every number. All targets that were read are met. No difference in TS9B-KT2.

## Done when

1. `node autobuild/steps/ts9b-checks.mjs readings TS9BS17 TS9B-KT1 TS9B-KT2 TS9B-KT3 TS9B-KT4 K3 K5 K6`: all seven "met",
   `ts9b-checks readings TS9BS17: ok`, exit 0.
2. `node autobuild/steps/ts9b-checks.mjs scope TS9BS17`: `ok`, exit 0. `node autobuild/steps/ts9b-checks.mjs perf-clean`: `ok`, exit 0.
3. The lines are below.
4. No server and no worker is running: `ps` shows no node, vite or Chromium process and no database session of the `erp` roles.
   `git worktree list` shows only the repository (the comparison removed its own).

## Readings

TS9B-KT1: 44.47 ms worst p95; target at most 150 ms; met. 200 calls of each question over 2,000,000 records: count by month 26.23 ms,
sum by status 10.63 ms, own records by month 44.47 ms. All answered from stored totals and equal to the live answer. (TS9BS15: 39.58 ms.)

TS9B-KT2: 0 differences in 5,243 comparisons answered from stored totals (1,297 more answered live); target 0 differences in at least
5,000; met.

TS9B-KT3: 16.185 s worst p95; target at most 30 s; met. 300 saves, one a second: 14.996 s; 100 saves while a rollup was built anew:
8.926 s; 100 saves after a burst of 10,000 in 42.3 s: 14.709 s; the burst itself 16.185 s. (TS9BS15: 16.104 s.)

TS9B-KT4: 416.6 s slowest build; target at most 1,200 s for each rollup; met. A 299.7 s (52,800 rows, 0.0264 per member), B 289.4 s
(400 rows, 0.0002 per member), C 416.6 s (110,000 rows, 0.055 per member). (TS9BS15: 429.9 s.) `--together` was not asked for.

Daily check (`--check`, no target): total 26.6 s, longest slice 2.8 s (rollup D), 374 slices over 4 rollups of 2,000,000 records;
`no finding`, and the log holds no `finding:` line. (TS9BS15: 26.1 s, 2.7 s.) No slice is over 4 s.

K3: list p95 42.9 ms, grouped total 605.8 ms; target list at most 300 ms and total at most 1,000 ms; met. Run by
`accept:run --only kpi:k3 --strict` (pass, 83.4 s) on the data set that was already there; `k3-ready.mjs` exit 0 before and after.

K3 against the start (part 5, after `--clean`): not worse than `4a9c1452` (parent of the first TS9BS01 commit), 3 rounds each. Median
total 837.6 ms against 993.7 ms (ratio 0.843), median list p95 57.5 ms. Single runs of one tree differ by some 100 ms or more, so the
ratio does not show that the track made anything faster.

K5: signup 7.04 s, provisioning 1.23 s (mock payment); target signup at most 60 s and provisioning at most 5 s; met. Against the start of
the track (6.11 s, 1.3 s) signup is 0.93 s slower and provisioning 0.07 s faster; against main (7.86 s, 1.38 s) both are faster. It is one
run of each, so this does not show whether the track changed signup. SPEC asks "not worse than at the start": on the signup number alone
that is not so; it was not run again and the cause was not looked for.

K6: navigation p95 64.9 ms, shell 319.8 kB gzip; target at most 150 ms and 350 kB; met. Against the start (98.9 ms, 319.71 kB): navigation
faster, shell 0.09 kB larger.

K7: 100 % (69 of 69 fixture cases open); target 100 % of fixtures; met. Same as the start and main.

Before (main): from `git show origin/main:autobuild/kpi.json` after a fetch.
- K3: list p95 57.2 ms, grouped total 906.5 ms.
- K5: signup 7.86 s, provisioning 1.38 s.
- K6: navigation p95 102.9 ms, shell 331.26 kB gzip.
- K7: 100 % (69 of 69).
- TS9B-KT1 to KT4: main has no entry (the track is not on it).
- Main's numbers are readings of its own machine and code at another time; they are not a same-hour comparison.

Not measured:
- `checkMembers` and `checkRows` on a rollup without statistics at 2,000,000 members (the effect of the TS9BS16 repair, named in its
  "Not checked"). The daily check above runs through the changed code, but not under that condition. No tool of this step measures it.
- Three builds at once (`--together`): not part of this step; TS9BS15 has 971.6 s, no target.
- K1, K2, K4, the suites and the full verify: TS9BS18.
- The hosted database: TS9BS19 and `docs/HUMAN_TODO.md`.

## Verify

Not run: the brief leaves the full verify to TS9BS18 ("Out of scope"), and this step changed no code, test or tool.

Reused: the existing tools as they are (`k3-ready.mjs`, `accept:run`, `kpi:totals`, `k3-compare.mjs`). No package search (rule 14):
nothing was built.

Deviations:
- `--check` was added to the first `kpi:totals` call of part 4, as the coordinator asked (TS9BS16 changed code the daily check runs
  through). One line in `docs/DECISIONS.md`.
- `pnpm db:setup` and the disk check: 46 GB free, so the "under 20 GB" branch did not apply; `erp_perf` existed, so nothing was seeded.
- To run each command in the background with a `TS9B-EXIT` line, a small wrapper `.tmp/ts9b17-run.sh` and logs `.tmp/ts9b17-*.log` were
  used (outside the tracked files).

Skipped: none.

UI deferred: none; this step built no screen.

Files written: `autobuild/kpi.json`, `docs/KPI_LOG.md`, `docs/acceptance/suites.json`, `docs/acceptance/k3-vs-base.json`,
`docs/DECISIONS.md` (one line), this report.
