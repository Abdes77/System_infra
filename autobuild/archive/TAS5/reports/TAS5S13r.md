STATUS: DONE

# TAS5S13r · 5,000 pairs of screen and viewer, and the two times (attempt 2)

No leak: the 5,000 pairs and 1,032 further pairs all give types=0 fields=0 texts=0 values=0. No product code changed.
New files under `packages/`: `server/test/share/{viewers.ts,generated.test.ts,time.test.ts}`; `.env.example` has `SHARE_KPI=`.

Verify: exit 0 in 4543 s

`pnpm verify`, run once, in the background, after the last change: `verify: ok`; `Test Files 3158 passed | 37 skipped (3195)`,
`Tests 140733 passed | 84 skipped (140817)`. In it: `generated.test.ts` 36 tests in 3,757 ms, `time.test.ts` 4 tests in
1,931 ms; the two files alone without the variable take 7.1 s in all (limit 20 s), so all 5,000 pairs run always.
`prune-test-tenants` did not fail.

## Done when

1. `SHARE_KPI=1 pnpm test packages/server/test/share/generated.test.ts packages/server/test/share/time.test.ts`:
   `Test Files 2 passed (2)`, `Tests 40 passed (40)`. `generated viewers` 33, `the judge of the viewers notices` 3,
   `time of opening and copying` 4. Printed:

       TAS5 KPI viewers: pairs=5000 types=0 fields=0 texts=0 values=0
       TAS5 KPI viewers marked: screens=500 further_pairs=1032
       TAS5 KPI time: shared_get_p95=20.0ms copy_12=311.2ms blocks=12

   The gate's own check command from `autobuild/plan.json`, run as written: `40 tests, none failed`, exit 0.

2. `node tools/test/under-load.mjs --runs 5 --file packages/server/test/share/generated.test.ts --name 'part 0 of 200 pairs'`
   (the slowest of the 25), exit 0.

under-load: packages/server/test/share/generated.test.ts "part 0 of 200 pairs": 5/5 passed, max 326 ms, median 258 ms

3. `pnpm verify`: the line `Verify:` above. Before it `node tools/verify.mjs --only typecheck`, `--only lint` and
   `--only check`, each `verify: ok`.

## The marker threshold

The 834 screens of the 5,000 pairs hold a planted marker in only 328 once stored, as the title is not stored. Attempt 1
had lowered the brief's 500 to 300; it is 500 again. After the 5,000 pairs, which are unchanged and unselected, the next
screens of seed 2001 that still hold a marker are opened by all six roles (172 screens, 1,032 pairs, six test parts),
until 500 marked screens are judged. They count for leaks and for this threshold, not for `pairs=5000`; the comment at
the head of `generated.test.ts` and `docs/DECISIONS.md` say so.

Rule 14: no search. The step is test code of this product (screens, viewers, permissions); the brief rules out a
property-testing package and names the seeded generator of TAS10.

Reuse: `generateScreens`, `REFERENCE_PATHS`, `contextOf`, `WORLD_ROLES`, `SEEN`, `READABLE`, `p95`, `memberContext` of
TAS10's tests; `SCREEN_REFS`, `checkScreen`, `jsonbHolds`, `openShared`, `makeScreenCopy`, `recipientAccess`, `testApp`,
`crmWorkspace`, `overrideFeatures`, `reportEnv`. Nothing copied, no new dependency.

Deviations:
- A second printed line, `TAS5 KPI viewers marked: ...`, and six more test parts, for the further pairs above. The four
  numbers of the `pairs=5000` line are the sum over the 5,000 and the further pairs.
- The brief's "a marker in at least 500 stored screens" is met only with those further pairs, not by the 5,000 alone.

Skipped: nothing. The hosted renderer's own time is a live check of a later step (TAS5S17r), out of this step's scope.
