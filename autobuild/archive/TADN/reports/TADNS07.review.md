# TADNS07: review

No changes needed.

Nothing in the package, the documents or the shared files was changed, so the builder's proof of the full `pnpm verify`
still holds and it was not run again (contract section 6, "Reviewers").

## What was checked

- **The step's checks**, all exit 0: `tadn-checks golden` (90 digests, blocks 0 and 9 repeated), `exports` with the ten names,
  `tests` with the six files of the brief (3478 tests), `report` with the seven labels (report and proof match the tree),
  `files`; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
- **Types of the test files.** The package's `tsconfig.json` covers only `src`; with a temporary config over `src` and
  `test` (removed again) `tsc` finds no error.
- **Reference.** All ten blocks of the nine functions against `test/reference.ts`, not only block 0: 0 disagreements in
  90,000 calls, none left out. This confirms the builder's claim.
- **Another engine.** `golden-run.ts` under Node 24.24.0 prints exactly `golden.json`. Another processor was not tried; only x64 is here.
- **The child processes' settings take effect.** With the same variables and flags `node` reports the locales `sv-SE` and `tr-TR`
  and the two time zones' offsets, so runs (c) and (d) differ from the others as the spec wants.
- **Does the golden file notice a change?** In a copy outside the repository about 75 single changes were made to `src`: each
  default, and comparisons, bounds, rounding and tie rules. Most changed a digest or made the run throw. Those it did not
  notice are listed below.
- **Honest tests.** The five ways, the refusal of `undefined`, `NaN`, infinite numbers and `-0`, and the count of branches
  read as they claim; broken functions are shown to be found. No test was weakened: in `source.test.ts` the rules for `src`
  are the same as before, and the generators' list of `Math` members is that of contract section 5.
- **Frozen files.** The step changed none (`test/contract`, `docs/contracts`, `test/cases/**`, `cases-run.ts`, `src/**`,
  `package.json`, `autobuild/steps/**`, `autobuild/SPEC.md`). No file was copied from elsewhere, no package added.
- **Time.** Slowest test 0.95 s, measured while other checks ran beside it.

## Seen, not changed

1. Low: the golden file is not sensitive to very small changes at a threshold. It misses `minSpendMinor` 2000 to 2001, `sameWithin`
   0.1 to 0.11 or 0.12, and an inclusive comparison made exclusive (or the reverse) in four places: `minSpendMinor` and
   `alpha` in `waste`, `z` in `fatigue` and in `compareRates`. It notices larger changes of the two defaults (2100, 0.15).
   Each of the missed changes was run against the fixed cases of `test/cases/**`, except 0.12, and fails at least one
   there; so no such change passes the package's tests, but the golden file alone would not show it. S10 should not
   write in `docs/HOWTO.md` that every change of a default changes `golden.json`.
2. None: five more changes went unnoticed: the cut of the hits in `twoShareZ`, which `compareRates` has already done, and in
   `split.ts` the even part times 1, the floor equal to the even part, a share equal to the floor, and shares of 0 instead of
   even ones when all daily amounts are 0. By reading, these give the same answers. So does, as far as the generated inputs
   and the cases show, leaving out the `Math.max(0, …)` around the rest in `divided`; whether an input exists that needs it was not
   settled. That is a question for S08.
3. Low: the comment above `isFlat` in `determinism.test.ts` says "at least half of the points"; the code rightly asks for more than
   half. Only the words are wrong, and a change to that file asks for another full verify, so it was left.
4. Known: the package's tests add up to about 44 s, above the "about 30 s" of contract section 5. The builder reports it under
   `Deviations:`. The 20 child processes that the brief asks for are most of it.
