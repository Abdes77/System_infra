STATUS: DONE

`FakeObject.fixedFields` is in the kit. All the plan's checks for this step exit 0.

No full verify: only test files under packages/server/test/intake/sources changed.

## Done when

- Five tests pass, and the older tests pass unchanged. The plan's vitest check over `kit.test.ts`, `run.test.ts` and `pipedrive.test.ts` (JSON reporter and node check) exits 0: 377 passed, 0 failed, 0 skipped (124, 131, 122). The five, all in `kit harness`:
  - passes an object that declares fixedFields, and notes the reason
  - fails an object that declares fixedFields while its list grows
  - fails a fixedFields list whose field changes its label or its place only
  - fails a blank fixedFields reason
  - still fails an object without fixedFields whose list does not grow
- No test removed or loosened, `cases.ts` untouched. `git diff --numstat` shows `kit.test.ts` +72 -0 and `kit.ts` +27 -4. The removed lines are two doc comment lines and the old growth check, which is now nested under `why === undefined` with the same condition and words. The plan's `cases.ts` check exits 0.
- The kit type-checks: the plan's `tsc --noEmit -p .tmp/kit-ts.json` exits 0.
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each exit 0.

## The check "only the kit may change"

In attempt 1 it exited 1 because its base (the last TIMPV1S06 commit) was older than the merge of main. The orchestrator moved the base to the commit "TIMPV1: plan holds S06b" (e01126afc), and it now exits 0. `kit.ts` and `kit.test.ts` are as attempt 1 left them.

## Notes

- A case's note is stored in the figures' `notes`, so a source with a fixed object lists `same-columns` there with `fixed fields: <key>: <reason>`. I updated the comments on `notes` and `runCase` to say so.
- The made-up sources are changed copies of the sample's fake, built in `kit.test.ts`. `breakers.ts` and `sample.ts` are unchanged.
- Code search (rule 14): none, this is our own test kit.

Deviations: none.

Skipped: none.
