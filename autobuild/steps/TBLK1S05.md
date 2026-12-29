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

Exports of `@erp/module-registry`, as design 4.1 writes them, with the three additions below: `defineView`, `defineOperation`, `defineModuleParts`, `PART_NAME_PATTERN`, types `ViewColumn`, `ModuleViewSpec`, `ModuleOperationSpec`, `ModuleParts`,
`ModulePartError` (thrown for a bad declaration, its message names the part), and `MODULE_PARTS: readonly ModuleParts[]` from `src/modules/index.ts`, empty. `src/names.ts` holds the pattern, imports nothing and has the
entry `./names`, so that TBLK3 can use it in `@erp/config` without the rest (that export is TBLK3's). `STAFF_MODULE_PARTS` in `@erp/api-contract-admin/modules` is the empty staff list.

- A view gets `fullName` `<module>.<name>` and its procedure `views.<module>.<name>` from code, never as input. Both kinds take `retired?: true`; an operation also `quiet?: true`. Specs are frozen; `toInput` defaults to
  the args as they are, with `version` and `commandId` added when the spec declares them.
- **Three additions to design 4.1**, each with a DECISIONS line that gives its reason. (1) `params` and `args` are `Record<string, PartField>`, `PartField { field: AnyField; labelKey: string; helpKey?: string }`, the shape of `ObjectPropertyDescription` in
  settings-registry: `OperationForm` (TBLK3, Q60.42) needs a label, `viewProcedure` (TBLK2, Q60.20) needs `field.schema`; a bare `FieldDescription` has neither. (2) `redirectHosts?: readonly string[]` on an operation, exact host names: TBLK3 follows a redirect "only to the host
  the operation names" (Q60.44). (3) `confirm.typed` is allowed without `row`: the text to type is then the operation's label (design section 11, row TSHO7: the switch that joins the market). Say it in the comment of the type.
- **Refused** when it is declared: a name outside the pattern; more than 40 columns, none, or a column name outside `/^[A-Za-z][A-Za-z0-9_]{0,63}$/` (`NAME_PATTERN` of `@erp/config`, which may not be imported: a test compares the two); a type that is not
  in `FIELD_TYPE_KEYS`; a choice column without options, options on another type, a value twice; `title` or `defaultSort` that name no column, `defaultSort` on a column without `sort`; a label, help, confirm or done key, also of a param or arg, that is missing or no catalog key
  (`LABEL_KEY_PATTERN`); a required param or arg after an optional one (`f.nullable`); `row.idArg` or `batchArg` that name no arg; `result: 'redirect'` without `redirectHosts`, `redirectHosts` with another result, a host that is not a plain lower-case host name; `quiet` together with `confirm`; an entry of `refresh` or `confirm.preview` that is neither a
  part name nor (refresh only) `records:<type key>`; an empty procedure; a part listed under another module; a name twice in a module, a module twice in a list.
- **Pure**: may import `@erp/settings-registry`, `@erp/records/model`, `@erp/records/expr` and `zod` only; no React, contract, server or Node module. Rule in .dependency-cruiser.cjs. Who may import it: `api-contract`, `api-contract-admin`, `runtime`,
  `builder`, `server`, `server-admin` (named by design 4.1 to 4.3; TBLK2 to TBLK4 would each add them) and the apps, not `blocks`: blocks know no module. Mind the loop that gives every folder `script-sdk`.
- `"sideEffects": false`. A test file needs `// @vitest-environment node` at its top.

Existing code first: this is glue of this platform; reuse the field builder, the patterns and the error style of settings-registry instead of a second set (one line `Rule 14:` in the report).

## Done when

- packages/module-registry/test: one refused case for each point above with its message, good examples of both kinds with every optional member, types that infer; an import test like settings-registry's entry.test.ts
- `pnpm test packages/module-registry` and `pnpm check:imports` pass, and a forbidden import tried by hand (for example of `@erp/api-contract`) turns the second red
- `node tools/checks/layout.mjs`, `pnpm check:licences` and `pnpm install --frozen-lockfile` pass
- the gate's commands exit 0; the full verify follows (below)

## Commands

While you build, run only this step's own tests. May run together in one call: `bash autobuild/steps/tblk1.sh lanes 'pnpm test packages/module-registry && pnpm check:imports && pnpm check:licences' 'pnpm typecheck'`.
Never together: two commands of the browser stack (ports 3000 and up, database `erp_e2e`: `pnpm test:e2e`, `test:a11y`), two that write
`apps/client/dist` (`pnpm bundle:report`, `pnpm kpi:k6`), two `node tools/verify.mjs --only ...` (each empties `.tmp/verify`).
`pg_ctlcluster 16 main start` first if PostgreSQL is down.

Give long calls `timeout: 600000`.

Last, when every code file is final, run every command named under "Done when" once more. **You do not run `pnpm verify`.** The step's one full verify starts when the gate has committed your work, in a
worktree of its own, and the step does not end before it is green. A red one costs an hour and more, so look beyond your own package first: `grep -rl` who imports or lists what you changed, and run
those tests too. Never raise a limit, and never skip, loosen, narrow or repeat less of a test or a check.
A line the gate looks for in the report (those named under "Done when") starts at the first column, without markup.

## For the reviewer

You did not see the work. TBLK2, TBLK3 and TBLK4 build on these types at the same time: compare every member with design 4.1 and with what sections 4.2 to 4.6 read from it. Can a wrong declaration of a kind the design names still load? Is something in the type that neither the design nor the three additions have?
**The full verify of the built code runs beside you** in a worktree of its own (`/home/user/tblk1-verify`: leave it alone). Meanwhile read and edit here as you like, but start nothing that uses a test
database, a browser, a port or many CPUs (`pnpm test`, `test:e2e`, `typecheck`, `lint`, `check`, `check:selftest`, `bundle:report`, `modules:catalogue`): it would disturb the run and give false failures.
Do all your reading first. Then `bash autobuild/steps/tblk1.sh verify TBLK1S05` (`timeout: 600000`; the same call again while it exits 3) until it shows `VERIFY-END`, and then your own commands.
If it is red: repair the cause, prove it with the test that failed, say so in the review, and give the same command again; it then runs on your repaired code. A test of another subject that fails: run
it alone, then once more with `--new`, and write both outputs into the review.
If you changed a file: after `VERIFY-END` this step's tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn until they pass. After a green run you do not run the
full verify again; TBLK1S09 runs it on the final code.

## Out of scope

- The catalogue (TBLK1S06), any view or operation (TBLK2, TBLK3), `defineBoundModule` (TBLK4), `f.pick` (TBLK5), the export from `@erp/config` (TBLK3).
