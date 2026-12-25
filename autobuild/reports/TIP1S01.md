STATUS: DONE

Verify: exit 0
Verify time: 3360 s

Rule 14: nothing generic, no search. The model was `packages/country-packs` (index, import test); no file was copied from outside.

## Done when

- **`pnpm install --frozen-lockfile` passes, and the browser bundle builds with no output.** Both ran as the step's checks 5 and 6, exit 0: "Lockfile is up to date"; esbuild printed nothing.
- **The four test files pass, nothing skipped.** Check 4: "17 tests passed, every label counted" (`imports:` 3, `lists:` 4, `condition:` 4, `sample:` 6).
- **`node -e "import('./packages/industry-packs/src/index.ts')"` loads.** Check 7, exit 0, with all names the check asks for. `src/testing.ts` loads in plain Node too.
- **Added lines only** in `tools/checks/layout.mjs` and `.dependency-cruiser.cjs`: `git diff ... | grep '^-'` gives only the file headers; the same holds for `pnpm-lock.yaml` and `docs/DECISIONS.md`.
- **`docs/DECISIONS.md` ends with the new section** `## Final build, track TIP1` (check 9, exit 0), 11 lines.
- **`pnpm verify` exits 0.** One run, last line of `.tmp/tip1s01-verify.log`: `TIP1S01 verify exit 0`. Test files 2370 passed, 34 skipped; tests 96818 passed, 63 skipped (no file of this package among the skipped ones). Its typecheck stage took 0.5 s because it was answered from the cache; the uncached run just before (`node tools/verify.mjs --only typecheck`, 0 of 49 cached) took 97 s and passed. The run took about 56 minutes, not the 20 to 30 the brief expects.

`--only lint` and `--only check` also passed on their own. The two greps of the gate find nothing in `src`.

Also tried, and not kept as tests:

- A temporary file in `src` that imported `@erp/config` and `@erp/script-sdk` was refused by `tools/checks/imports.mjs` for both (`not-allowed:industry-packs->config`, `->script-sdk`). It was removed before the full verify.
- `const objects: ConfigObject[] = p` with `p: PackObject[]` typechecks without a cast, so the shape fits. TIP1S07 has the lasting line.

## Deviations

- `conditionTooLong([])` is false and `classCondition(field, [])` throws a `TypeError`; the brief does not say what happens for no class.
- `IconName` is a type of `src/types.ts`, because `src/icons.ts` may hold nothing but `ICON_NAMES`. The class member `icon` has that type.
- The import test also refuses an import of `src/testing.ts` from any file of `src`, not only from `index.ts`.
- The parts of the pack have exported names the brief does not give: `PackAi`, `PackRoleSet`, `PackIdentifier`, `PackClass`, `PackStates`, `PackEquipment`, `PackOption`, `Measure`, and the unions `ModuleKey`, `Purpose`, `UnitFieldKey`, `PublicUnitColumn`.
- Differences from `docs/design/part-48.md` and the spec, where the brief holds: the package imports only `zod` (Q48.101 also allows `@erp/posts`); `retired` stands on every part; the codes `removed_equipment` and `removed_option` are added; `packObjects` will answer `PackObject[]`, not `ConfigObject[]`.

For later steps:

- `samplePack()` names only the modules `unit` and `work`, so `sampleModules()` covers all of them and `unknown_type` can be raised with it. It still holds the section `suppliers`, as the brief asks.
- `.dependency-cruiser.cjs` gives `apps/client` and `apps/admin` every folder that is not server-only, so these two apps may import the new package already, by the existing rule. No package has it in its list.

Skipped: none.

For the chain session: no failing test, no finding.
