# TIMPV1S06b: review

One small gap in the tests, closed. `kit.ts` needed no change.

## Found

1. **Low, fixed.** Nothing proved that `same-columns` compares the type of a fixed field, which the brief names
   (key, column, label and type). With `type` taken out of the comparison all five tests still passed. The test of a
   changed label or place in `kit.test.ts` now also changes a type, and its title says so. The other two edits in it
   are as they were.
2. **Note, not changed.** The builder's report gives e01126afc as the base of the check "only the kit may change".
   The check resolves to 7695e3788, as `docs/DECISIONS.md` says. The check itself is right.

## Checked

- `kit.ts`: an object without `fixedFields` takes the same path as before, with the same condition and words. One with
  it still gets `addField` after page 1, the column check of every page and the whole-read check. A blank reason fails.
- The new tests catch a broken kit. Each of these temporary changes to `kit.ts`, since undone, made at least one
  test fail: no `type`, no `label`, no `addField` for a fixed object, no trim of the reason, no growth check.
  Dropping `key` or `column` was not tried.
- The new note in the figures' `notes` breaks no check in the plan; those read the numbers only.
- No older test was removed or loosened. `cases.ts`, `sample.ts`, `pipedrive.ts` and `packages/server/src` are
  untouched. No file was copied from elsewhere, and no frozen contract file changed.

## Run after the fix

All eight checks the plan has for this step exit 0: the database check, the three test files (377 passed, 0 failed,
0 skipped), the two "untouched" checks, the kit's type check, and `node tools/verify.mjs --only` for typecheck, lint
and check.

No full verify: only test files under packages/server/test/intake/sources changed. `pnpm verify` was not run in this
review; the brief leaves the next full run to S08.
