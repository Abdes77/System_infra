STATUS: DONE

TBLK1S05 "The package in which modules name their data and operations". The full `pnpm verify` was not run, as the brief says: it follows after the gate.

Built: `@erp/module-registry` (`packages/module-registry/src/`: `names.ts`, `check.ts`, `view.ts`, `operation.ts`, `parts.ts`, `modules/index.ts`, `index.ts`), the empty list `MODULE_PARTS`, and `STAFF_MODULE_PARTS` in `@erp/api-contract-admin/modules`. No module uses it yet.

Done when
- `packages/module-registry/test`: `view.test.ts`, `operation.test.ts` and `parts.test.ts` hold at least one refused case with its message for each point of the brief, good examples of both kinds with every optional member (`fixtures.ts`), and type tests that `pnpm typecheck` checks (the package's tsconfig includes `test`). `entry.test.ts` walks the imports as the one of settings-registry does.
- `pnpm test packages/module-registry`: `Test Files 4 passed (4)`, `Tests 118 passed (118)`.
- `pnpm check:imports`: `imports ok: 7606 files, 40869 imports`.
- Forbidden imports tried by hand, each run exit 1, the files put back afterwards. `@erp/api-contract` alone: `packages/module-registry/src/index.ts -> @erp/api-contract: not-allowed:module-registry->api-contract`. In a second run also `react`, `node:fs`, a type of `@orpc/contract`, `@erp/records` (its root) and `@erp/script-sdk` were refused, and `@erp/module-registry` in `packages/blocks/src/index.ts`; `zod` and `@erp/records/expr` passed.
- `node tools/checks/layout.mjs`: `layout ok: 4 apps, 54 packages`.
- `pnpm check:licences`: `licences ok: 922 packages`.
- `pnpm install --frozen-lockfile --offline`: `Already up to date`, exit 0.
- The gate's lanes (tests beside typecheck, lint, check): `lane 1: exit 0 in 61 s`, `lane 2: exit 0 in 157 s`; `verify: pnpm typecheck ok`, `verify: pnpm lint ok`, `verify: pnpm check ok in 100.6 s`. The gate's first command, `tblk1.sh verified`, was not run.
- Also run, because they read what changed: `pnpm test packages/api-contract-admin tools/checks`: `Tests 819 passed (819)`; `pnpm test tools/test/vitest-projects.test.ts`: `Tests 76 passed (76)`.

Rule 14: no search; this is glue of the platform. Reused from `@erp/settings-registry`: `f` with its types, `LABEL_KEY_PATTERN`, `MODULE_PATTERN` (for `records:<type key>`; a test compares it with the key pattern of `@erp/config`) and the host rule of `f.text({ format: 'domain' })`. No package was added.

Deviations (each has a line in docs/DECISIONS.md unless it says otherwise):
- `ModuleOperationSpec` has a member that neither the design nor the three additions have: `ownInput?: true`, set by code when the declaration brought its own `toInput`. `toInput` is always there afterwards, so TBLK1S06 could not write its `toInput: true` without it.
- Exported besides the names of the brief: `defineModuleList` (refuses a module listed twice; the staff list needs it from another package), and the types `PartField`, `PartFields`, `PartValues` (no DECISIONS line for the last two).
- Refused beyond the list of the brief: an arg `version` or `commandId` that the default `toInput` would overwrite, a param or arg name outside `NAME_PATTERN`, an option without a value, values outside their fixed list. `multiChoice` counts as a choice column. A view and an operation of one module may not share a name.
- `apps/client` and `apps/admin` may import the package; `apps/portal` and `apps/worker` may not.
- `zod` is allowed by the import rule but is no dependency, because nothing here imports it (no DECISIONS line).

For the reviewer and the next steps:
- Not checked here: that a name in `refresh` or `confirm.preview` exists, or that the previewed view is of kind `one`. The brief asks for the pattern only, and one module cannot see another's parts. The brief of TBLK1S06 does not list these two faults either, so today such a declaration loads.
- `@erp/records/model` reaches the formula parser (`chevrotain`, `big.js`) in its import graph, through `schemaIssues`; that was so before. Both packages say `"sideEffects": false`. The effect on a bundle was not measured, because no app imports the package yet.
- `autobuild/state.json` is changed in the working tree; it was already changed when this step began, and this step did not write to it.

Skipped: none.
