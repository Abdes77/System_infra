Changed: tests only, in `packages/builder/test/condition/model.test.ts` and `words.test.ts`. No source file was changed and no frozen contract file was touched, by the step or by this review.

## Found and changed

All are gaps in the specification that TUI02S02b must meet and may not edit. None is a wrong expectation.

1. Medium, `model.test.ts`: the size limits around list variables were not pinned where the engine has them.
   - A list variable at the ninth level is accepted by `parseRoleCondition`, but only the eighth level (accepted) and the tenth (refused) were tested. Refusing the ninth would have passed. Added: "is finished: a list variable at the ninth level".
   - With a list variable anywhere, a condition ten levels deep is refused, because `expandRoleVarsChecked` adds a level. Only a variable at the deepest line was tested. Added: "a line at the tenth level, with a list variable at the second".
2. Low, `model.test.ts`: "more than 200 lines and groups" tested 202. It now tests 201, the first number the engine refuses.
3. Low, `words.test.ts`: the report and `docs/DECISIONS.md` settle that `mayReachAll` counts a variable under `ne` whatever stands around it, but no test held `not` over `ne`. Added.
4. Low, `words.test.ts`: the report settles that a variable without words is said neutrally, but `expectWords` does not look for `user.id` or for another caller's names. Added a test with `user.id` and `trigger.person`.

The size expectations of 1 and 2 were checked against `parseRoleCondition` with a throwaway test, since removed. Items 3 and 4 follow TUI02-CONDITION.md and the step's own decisions; they cannot run green before the functions exist.

## Checked without a finding

- Types against the block "Types" of TUI02-CONDITION.md; the cases against its section "Cases" and `vars.ts`; signatures and the entry file.
- The new export in `packages/config/src/index.ts`: `contract.ts` there warns that the index of `@erp/permissions` brings the role variables into the client shell. The client was built with and without the export: the role variable code is only in the builder's chunk, whose file name is the same both times.

## Runs

- `cases.test.ts` and `access-rules.test.ts`: 360 passed (before my edits, which do not touch them).
- `vitest list` of the folder: 169 tests. A run of it: 297 passed, 865 failed, each only with "built by TUI02S02b".
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, after the edits.
- Full `pnpm verify`: exit 1 in 2087 s, so there is no exit 0 line here. The brief foresees it, since the step's tests are red until TUI02S02b. 72,931 tests passed, 866 failed: the 865 above and one other.

## Review items

- The one other failure: `packages/db/test/registry/sealed-path.test.ts`, case 5b, found a dated part still to be created. This step touches nothing there. Alone it then passed three times out of three. The full run crossed midnight UTC, which probably made the new part due; I did not prove that. No second full run was made.
