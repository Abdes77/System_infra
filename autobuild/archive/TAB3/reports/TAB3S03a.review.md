# Review of TAB3S03a

## Found and fixed

1. **Small, correctness (`src/policy.ts`, `takes`)**: `valueFaults` told a fixed limit by the absence of `staff`, `limits.ts` tells it by the presence of `fixed`. A limit with both members (the type allows such a literal) got no fault for a staff value that `checkFacts` never reads. Now both use `'fixed' in spec.value`, and the value is `unknown_code`. Test: "takes no value for a limit that is fixed, also when it names a type for staff".
2. **Small, a rule written twice (`src/policy.ts`, `takes`)**: the key form `<code>:<CUR>` was built a second time beside `staffLimit` in `limits.ts`. `takes` now asks `staffLimit` for the key and adds only what is its own, the three capital letters. The type of a staff limit was also written twice and is now shared. In `limits.ts` only `export` was added before `StaffSpec` and `staffLimit`, and the comment names the third caller; no function body changed. Test: "accepts only the key the checks read".

## Checked, no change needed

- `modeInForce`, `touchEffect`, `applyRefusal`, `withEngineValues` and `ENGINE_LIMITS` against the brief, with missing members, `NaN`, prototype names and lists with holes: nothing is let through because a member was forgotten.
- The tables are written by hand and complete; the three properties have a fixed seed. No existing test, case or function body was changed. `DECISIONS.md` has the line on `waits`.
- No second copy of these rules in server files. Nothing copied from elsewhere; no row in `THIRD_PARTY.md` needed. No frozen contract file changed.

## For later steps and TAB3S07 (as the brief says, not changed)

- `applyRefusal` does not know which versions a touch dropped: `staff` always gets null, and a `kind` with a `share` or `rate` goal needs no verdict. Whoever applies (TAB3S04 on) must refuse a version in the test's `dropped` list itself, for staff too, or that member must be added here.
- A `kind` with such a goal also passes with a verdict that is `broken`, `undecided` or names another winner, as long as the version is not in `drop` and `leadsDiffer` is false.
- `touchEffect` answers `count` when `state` or `watchedBy` is missing: the act is refused, but the version stays in the test. The caller must pass both.

## Commands after the fixes

- `pnpm test packages/experiment-rules`: 17 files, 402 tests passed.
- `KTB_STEP=TAB3S03a node tools/kpi/experiment-rules.mjs --only KTB6 --gate`: exit 0, 0 of 100,000 broken (one more row in `docs/KPI_LOG.md`). `--only KTB6 --plant all --gate`: exit 0, 24 of 24 found. After these two only a comment in `limits.ts` was wrapped anew.
- `pnpm check:imports` and the phases typecheck, lint and check: exit 0.
- The full `pnpm verify` was not run again, as `TAB3-common.md` says for reviewers: the run in the step's report (exit 0 in 1686 s) saw the files before these fixes; the next step's full run covers them.
