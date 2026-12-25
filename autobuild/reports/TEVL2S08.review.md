# TEVL2S08 review: acceptance run of the track

Verify: exit 0 in 3133 s

The step holds; one line added (`docs/KPI_LOG.md`). No code, test, check or frozen file changed.

## Problems found

1. **Low, repaired: the missed verify time had no row in `docs/KPI_LOG.md`.** The brief says a missed
   target is reported, not hidden, and other tracks have such a row (TINB2S13, TINB2S13b). Added:
   `TEVL2S08 | verify`, 3541 s against 1,000 s, "missed, with every test passing". It holds the
   builder's reading; mine (3133 s) is only here.
2. **Low, not repaired (the builder's report is not mine to edit): wording.** `TEVL2S08.md` says "over"
   (item 10) and "against the 1,000 s mark" (FINDINGS), not "missed". The number is right and not hidden.
   Read it as: target 1,000 s, **missed** in both runs (3541 s, 3133 s).
3. **Low, not repaired (same reason): "K1 to K7 read as on `main`" leaves something out.**
   `docs/acceptance/suites.json` holds `kpi:k1` as `fail`, timed out at its 240 s limit. Runs to the end
   in `docs/KPI_LOG.md` (T15K-merge8 and others) give 0 leaks in 243 to 392 s, "not met on time". So:
   0 leaks, over its time, and not caused by this track (item 7 holds). `verify` there is also `fail`
   (21 December, stopped at 1,000 s). TEVL2S09 should say both in `docs/BUILD_REPORT.md`.

## For the orchestrator (plan and briefs, not edited)

- Since the replan the gate of TEVL2S08 runs no typecheck, lint or check: the verify entry was
  taken out and the three `node tools/verify.mjs --only ...` entries that every other step of the track
  has were not put in. Both full verify runs covered them for this step. After my run only this report was written.
- `autobuild/steps/TEVL2-common.md` section 1 still says "TEVL2S08 is the exception: its gate runs the
  full verify". That is no longer so.

## Is the replan honest?

Yes, with a limit to state plainly.
- No limit was raised and no test, check or suite entry changed: commit `3d7e8d6b5` touches only the
  plan, the brief and `docs/DECISIONS.md`. The DECISIONS line gives 3,541 s, the 2,400 s it did not fit
  in, and says the 1,000 s mark is missed. Its 2,927 s and 97,821 tests agree with `TEVL2S07b.review.md`,
  and the precedent it names (TIMPU1S13) exists.
- `autobuild/CHAIN_C.md` difference 8 says the full verify "stays in the acceptance step". It does, but
  as two runs by agents; the gate only looks for the line in the builder's report. The acceptance therefore
  rests on the two logs, `.tmp/tevl2-verify-TEVL2S08.log` and `.tmp/tevl2-verify-TEVL2S08-review.log`.
- The builder's run was on `8f7fd3408`. From there to `ecfdb4ef4` only `autobuild/` and
  `docs/DECISIONS.md` changed. My run was on `37d5db6df` plus the row of point 1.

## Readings compared

| What | Builder | Gate | Review |
| --- | --- | --- | --- |
| `pnpm verify` | exit 0, 3541 s | not run | exit 0, 3133 s, run once, nothing beside it |
| tests of that run | 115300 passed, 0 failed, 63 skipped | | the same; 2667 files passed, 34 skipped |
| `test:e2e` | pass, 2246.7 s, 212 passed | pass, 2243.1 s, 212 passed | not run (as told); logs and `suites.json` read |
| `check:selftest` | pass, 20.1 s | pass, 17.3 s | not run alone; `pnpm check` in the verify passed |
| KE3 | 26 s, 304 tests | 14 s, 304 tests | 15 s, 304 tests |
| KE4 | 35 of 35 and 10 of 10 | the same | the same; both files compared with `EvalReport` and `ReportRow`, every field there |
| KE4 live | skipped, no key | skipped | skipped line, exit 0: not verified without a key |
| KEB | nothing | nothing | nothing (merge base `25691b4a5`) |

- `docs/acceptance/suites.json` holds the gate's reading (2243.1 s, 17.3 s), not the builder's; the gate
  after this review writes it again.
- `test:e2e` is at about 94 % of its 2,400 s limit; the builder's finding on that is right.
- The 63 skipped tests: none in this track's folders; 47 are in the
  `test/live` folders (they need keys), 16 in eleven files of other tracks.
- Item 6: `frozen --reviewed`, `e2e-gate --reviewed`, `findings --schema` exit 0. Item 7: only the four
  allowed places. Item 8: the eleven review files are there and not empty. `kpi-log` finds KE3, KE4, KEB.
- No red test in my run, so none was run alone. No server or test run of mine is left.
