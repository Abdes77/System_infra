# TBLK1S05 · The package in which modules name their data and operations

## Outcome

`@erp/module-registry` exists: a module describes a named read ("view") or act ("operation") once, in data, and a wrong description fails when the code loads. No module uses it yet.

## Read

- autobuild/SPEC.md Q60.7; docs/design/part-60.md section 2 rows D4 to D6 and section 4.1; autobuild/specs/TBLK3/SPEC.md Q60.42 to Q60.44 (what operations need later)
- packages/settings-registry: package.json, tsconfig.json, src/{define,names,index}.ts, `FieldDescription` and `f` in src/fields.ts, test/entry.test.ts (the example this package follows)
- packages/records/src/model/index.ts (`FieldTypeKey`, `FIELD_TYPE_KEYS`); .dependency-cruiser.cjs lines 1 to 80, 242 to 275, 296 to 340; tools/checks/layout.mjs; packages/api-contract-admin/package.json

## Owns

- packages/module-registry/** (package.json, tsconfig.json, src, test); packages/api-contract-admin/src/modules/index.ts, its entry `"./modules"` and dependency in that package.json
- its lines in .dependency-cruiser.cjs, tools/checks/layout.mjs and docs/ARCHITECTURE.md sections 1 and 2 (folder table, list of allowed imports); pnpm-lock.yaml (`pnpm install`); docs/DECISIONS.md

## Interfaces

Exports of `@erp/module-registry`, exactly as design 4.1 writes them: `defineView`, `defineOperation`, `defineModuleParts`, `PART_NAME_PATTERN`, types `ViewColumn`, `ModuleViewSpec`, `ModuleOperationSpec`, `ModuleParts`,
`ModulePartError` (thrown for a bad declaration, its message names the part), and `MODULE_PARTS: readonly ModuleParts[]` from `src/modules/index.ts`, empty. `src/names.ts` holds the pattern, imports nothing and has the
entry `./names`, so that TBLK3 can use it in `@erp/config` without the rest (that export is TBLK3's). `STAFF_MODULE_PARTS` in `@erp/api-contract-admin/modules` is the empty staff list.

- A view gets `fullName` `<module>.<name>` and its procedure `views.<module>.<name>` from code, never as input. Both kinds take `retired?: true`; an operation also `quiet?: true`. Specs are frozen; `toInput` defaults to
  the args as they are, with `version` and `commandId` added when the spec declares them.
- **Refused** when it is declared: a name outside the pattern; more than 40 columns, none, or a column name outside `/^[A-Za-z][A-Za-z0-9_]{0,63}$/` (`NAME_PATTERN` of `@erp/config`, which may not be imported: a test compares the two); a type that is not
  in `FIELD_TYPE_KEYS`; a choice column without options, options on another type, a value twice; `title` or `defaultSort` that name no column, `defaultSort` on a column without `sort`; a label, help, confirm or done key that is no catalog key
  (`LABEL_KEY_PATTERN`); a required param or arg after an optional one (`f.nullable`); `row.idArg` or `batchArg` that name no arg; `confirm.typed` without `row`; `quiet` together with `confirm`; an entry of `refresh` or `confirm.preview` that is neither a
  part name nor (refresh only) `records:<type key>`; an empty procedure; a part listed under another module; a name twice in a module, a module twice in a list.
- **Pure**: may import `@erp/settings-registry`, `@erp/records/model`, `@erp/records/expr` and `zod` only; no React, contract, server or Node module. Rule in .dependency-cruiser.cjs. Who may import it: `api-contract`, `api-contract-admin`, `runtime`,
  `builder`, `server`, `server-admin` (named by design 4.1 to 4.3; TBLK2 to TBLK4 would each add them) and the apps, not `blocks`: blocks know no module. Mind the loop that gives every folder `script-sdk`.
- `"sideEffects": false`. A test file needs `// @vitest-environment node` at its top.

Existing code first: this is glue of this platform; reuse the field builder, the patterns and the error style of settings-registry instead of a second set (one line `Rule 14:` in the report).

## Done when

- packages/module-registry/test: one refused case for each point above with its message, good examples of both kinds with every optional member, types that infer; an import test like settings-registry's entry.test.ts
- `pnpm test packages/module-registry` and `pnpm check:imports` pass, and a forbidden import tried by hand (for example of `@erp/api-contract`) turns the second red
- `node tools/checks/layout.mjs`, `pnpm check:licences` and `pnpm install --frozen-lockfile` pass
- the gate's commands exit 0 and the full verify ran to its end (below)

## Commands

While you build, run only this step's own tests. May run together in one call: `pnpm test packages/module-registry`, `pnpm check:imports`, `pnpm check:licences` and `pnpm typecheck` beside each other.
Never together: two commands of the browser stack (ports 3000 and up, database `erp_e2e`: `pnpm test:e2e`, `test:a11y`), two that write
`apps/client/dist` (`pnpm bundle:report`, `pnpm kpi:k6`), two `node tools/verify.mjs --only ...` (each empties `.tmp/verify`), and anything beside a full verify.
`pg_ctlcluster 16 main start` first if PostgreSQL is down.

Last, when every code file is final, one full verify: `bash autobuild/steps/tblk1.sh verify TBLK1S05`. It runs in the background (up to an hour); give the
same command again until it shows `VERIFY-END`, and edit nothing meanwhile. With `exit 0` the report gets the line `Verify: exit 0 in <n> s`. After a
repair the same with `--new`. A test of another subject that fails: run it alone, then verify once more; if it fails again, `STATUS: BLOCKED` with
both outputs. Never raise a limit, and never skip, loosen, narrow or repeat less of a test or a check.
A line the gate looks for in the report (`Verify:`, and those named under "Done when") starts at the first column, without markup.

## For the reviewer

You did not see the work. TBLK2, TBLK3 and TBLK4 build on these types at the same time: compare every member with design 4.1 and with what sections 4.2 to 4.6 read from it. Can a wrong declaration of a kind the design names still load? Is something in the type that the design does not have?
If you changed a file: this step's tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn until they pass. You do not
run the full `pnpm verify`; TBLK1S09 runs it on the final code.

## Out of scope

- The catalogue (TBLK1S06), any view or operation (TBLK2, TBLK3), `defineBoundModule` (TBLK4), `f.pick` (TBLK5), the export from `@erp/config` (TBLK3).
