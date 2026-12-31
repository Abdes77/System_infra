STATUS: DONE

# TIMPKS09D · The proposal by rules with its limits settled, KIMP2b asserted, the fresh tables measured

The lowered limits of O1 are taken back: with 0.45 and 0.05 the fresh tables have 2 wrong fields, and the rule of step 8 allows none.
With 0.5 and 0.1 the fresh tables have 2 wrong fields as well, so the lowered limits did not add to the number; the rule leaves no room for that.
KIMP2b stays missed: on right types everywhere, and on the fresh tables on right fields too.

O1 outcome: FALLBACK
O1READINGS {"lowered":{"all":{"right":78.3,"wrong":0,"type":83.6,"wrongFields":0,"wrongTypes":0,"openTypes":10},"heldOut":{"right":75.1,"wrong":0,"type":80.9,"wrongFields":0,"wrongTypes":0,"openTypes":4},"fresh":{"right":49.2,"wrong":1.6,"type":66.6,"wrongFields":2,"wrongTypes":0,"openTypes":7}},"old":{"all":{"right":73.1,"wrong":0,"type":78.6,"wrongFields":0,"wrongTypes":0,"openTypes":13},"heldOut":{"right":61.3,"wrong":0,"type":66.6,"wrongFields":0,"wrongTypes":0,"openTypes":7},"fresh":{"right":33.3,"wrong":1.6,"type":47.6,"wrongFields":2,"wrongTypes":0,"openTypes":11}}}
O1READINGS {"lowered":{"all":{"right":78,"wrong":0,"type":83.6,"wrongFields":0,"wrongTypes":0,"openTypes":10},"heldOut":{"right":75.1,"wrong":0,"type":80.9,"wrongFields":0,"wrongTypes":0,"openTypes":4},"fresh":{"right":49.2,"wrong":1.6,"type":66.6,"wrongFields":2,"wrongTypes":0,"openTypes":7}},"old":{"all":{"right":71.2,"wrong":0,"type":77,"wrongFields":0,"wrongTypes":0,"openTypes":14},"heldOut":{"right":61.3,"wrong":0,"type":66.6,"wrongFields":0,"wrongTypes":0,"openTypes":7},"fresh":{"right":33.3,"wrong":1.6,"type":47.6,"wrongFields":2,"wrongTypes":0,"openTypes":11}}}
KIMP2b: (limits 0.5 and 0.1, as in the code; after the review took 109 headers out) all tables right 71.2 % (263 of 369), wrong 0 % (0), type 77 % (47 of 61, limit 80 %: MISSED); held-out tables right 61.3 % (84 of 137), wrong 0 % (0), type 66.6 % (14 of 21, limit 80 %: MISSED)
KIMP2b fresh: missed on the fresh set: right fields 33.3 % (42 of 126, limit 60 %) and right types 47.6 % (10 of 21, limit 80 %); wrong 1.6 % (2, limit 2 %). With 0.45 and 0.05 it would be 49.2 % (62 of 126) and 66.6 % (14 of 21), missed too, wrong 1.6 % (2)
Wrong types: none. Old limits (0.5, 0.1): all 0, held-out 0, fresh 0; new limits (0.45, 0.05): all 0, held-out 0, fresh 0. The same in both readings. Every type missed is open: old 14, 7 and 11 tables (13, 7 and 11 before the review), new 10, 4 and 7
Fixture findings: none (no held-out or fresh table was opened)
Time: `proposePlan` for 500 columns (381 with data) and 1,000 rows against 50 targets of 200 fields with 5 labels, this time on a simpler generated table: 0.4 s with a bare `Name` column, 0.2 s without (aim under 10 s). TIMPKS09 measured 3.8 s and 1.8 s on its own table; the rules are the same
Verify: exit 0
Verify time: 1390 s

## Done when

1. **`pnpm verify` exits 0.** Run once in the background after step 10: `Test Files 1376 passed | 26 skipped`, `Tests 52014 passed | 46 skipped`,
   `verify: ok in 1389.7 s`, `exit 0`. None of the skips is in this package.
2. **`propose.test.ts` passes** with 61 tests `O1:` to `O10:` (one added by the review). `kpi-mapping.test.ts` (3 tests) and `kpi-fresh.test.ts` (2 tests) pass with the titles of the brief.
   As FALLBACK orders, `kpi-mapping.test.ts` asserts `LIMITS.right`, `LIMITS.wrong` and no failure but `right type`, and prints the type figure as `MISSED`.
3. **Code, outcome, readings, design and decision agree**: `MIN_SCORE = 0.5`, `MIN_MARGIN = 0.1`; docs/design is unchanged; one line of chain D in docs/DECISIONS.md.
4. **No header beyond TIMPKS08's tree and the patch**: the dictionaries are as the patch leaves them, less the 109 headers the review removed.

The two O1 tests on the exact limits are tight in both directions. The versions for 0.45 (9 of 20 yes, 11 of 25 no) and 0.05 (1 of 20 yes, 1 of 25 no) both failed with 0.5 and
0.1. The versions that stay, for 0.5 (10 of 20 yes, 12 of 25 no) and 0.1 (2 of 20 yes, 2 of 25 no), both failed with 0.45 and 0.05.

Step checks: the 13 from `propose.test.ts` on ran after this report was written, all exit 0; typecheck, lint, check and the package's tests passed inside the full verify.

Deviations:

- **The first reading did not have a run of its own.** For step 6 I ran the package's tests with `--exclude '**/kpi-fresh.test.ts'`; vitest does not pass that option on to its projects, so
  `kpi-fresh.test.ts` ran along with them. That run is the one reading with 0.45 and 0.05, and it was not repeated. Typecheck, lint and check had passed before it and every test of the
  package passed in it (1,848, the two of `kpi-fresh.test.ts` included). Between it and the second reading only the two numbers changed; since then in src/ only a comment.
- After step 8 `kpi-fresh.test.ts` ran again with 0.5 and 0.1 inside the full verify and the step's checks. No figure of it was used for a choice.
- The patch also changes `autobuild/PLAN_REVIEW.md`, which a step may not write. That hunk was taken out again at once (`git apply -R --include='autobuild/*'`); the file is as it was.

Existing code (rule 14): nothing generic was written, so there was no search, no copy and no new dependency.

Skipped: none (no live checks in this step)

After the review: 109 of the 1,102 added headers are removed, listed with reasons in autobuild/reports/TIMPKS09D.review.md. The first `O1READINGS` line is from before the removal, the second from after it.
The full verify above ran before the removal; the review ran the step's checks after it.
