# Review of TIP8S01: The contract first

Three small problems found and fixed, all in the frozen case suites. No fault in the clauses, the types or the issue codes. No product code changed.

## Found and changed

1. **Medium: two clauses this step wrote had no case that tells right from wrong** (`plan-cases.ts`).
   - 10.3: an adopted object names the layer it came from. The only case had one target, so `target.templateId`, which `diff.ts` uses today, would have passed with the first target in a plan of several. New case: two layers upgraded, the adopted type comes from the second target.
   - 10.4: a module that lacks two others has one issue, and `requires` lists each. The brief of TIP8S08 says one issue per entry, so the builder would have met the difference without a test. New case.
2. **Low: `docs/DECISIONS.md` and the contract disagreed on `pinsAfter`.** The decision said the answer is the same for every order of the targets; 10.1 says packs added in one call stand in the order of the targets. The contract is right. New case in `pins-cases.ts`, and a line in `docs/DECISIONS.md`.
3. **Low: `self.test.ts` cut long titles off.** `it.each` with `$title` shortened them ("packs added in one call stand in …"), while the brief asks for `fails when wrong: <title>`. The tests are now made in a loop, with the same assertions and whole titles.

## Changed frozen files

Changed in this review, each with a new record line:
- `packages/config/test/contract/layers/pins-cases.ts`
- `packages/config/test/contract/layers/plan-cases.ts`
- `packages/config/test/contract/layers/self.test.ts`

Changed by the step and reviewed here, left as they are:
- `docs/contracts/configuration.md`
- `docs/contracts/permissions.md`
- `packages/config/test/contract/layers/compose-cases.ts`

`tools/contract-frozen.json`, which the step owns, was rebuilt with `pnpm contract:record`. No path under `protect` was changed.

## Checked

- The clauses against design D1 to D7, 4.1, 4.2, 6 and 10.3, the brief, and the briefs of TIP8S03, S04, S06, S07, S08, S12 and S14. A word diff against main b7b7de539b shows that nothing main had added to 7.3, 7.14, 7.15, 10.4, 10.7 and 10.8 was lost.
- The suites can be met: I wrote throwaway versions of the four functions (`planLayers` from the code of `planUpgrade`) and ran the suites; all 95 cases of the step passed. After my changes I ran the plan suite again with a version that always answers `widened: []`: the two new plan cases passed, and only the two cases about `widened` failed, as they must. The new pins case was run against its own right and wrong answers only. The throwaway files are deleted.
- `tsc` over `packages/config/test/contract/layers`, which `pnpm typecheck` does not cover: no error.

## Runs after the changes

- `pnpm typecheck`, `pnpm lint`, `pnpm check`, side by side: 0, 0, 0.
- The gate's vitest command over `packages/config/`: 2005 tests passed; `fails when wrong:` compose 41, pins 20, pin issues 11, plan 26; `types:` 3.
- `node tools/checks/frozen.mjs`, `node tools/checks/contract.mjs`, the check of codes and `PINS_MAX` (1), the search for 3.7: pass. `tools/contract-pending.json` is `[]`.
- No whole `pnpm verify`, as the brief says. The builder's green run is older than these changes of tests.

## For the chain session

- TIP8-F01-7 of the builder's report stands: the brief of TIP8S08 ("one issue per entry") should say one issue per module. The new case holds the contract's reading.
