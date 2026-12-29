# TBLK1S06 · The catalogue of names and its check

## Outcome

One command writes, for the client and for the staff app, a file that says for each view and operation what it needs and who may use it, read from the procedures themselves. A check keeps both files true. Both are empty lists today.

## Read

- autobuild/SPEC.md Q60.8; docs/design/part-60.md section 4.1 (last point) and the first paragraph of 4.2
- packages/module-registry/src and packages/api-contract-admin/src/modules/index.ts (TBLK1S05); tools/checks/main-version.mjs (TBLK1S02)
- tools/ai/block-catalogue.ts, tools/checks/ai-catalogue.mjs with its fixtures (the example: one generating function, used by command and check); tools/settings/docs.mjs `enLabel`
- packages/api-contract/src/{json,meta}.ts (`contractToJson`, `ProcedureMeta`), packages/api-contract-admin/src/meta.ts (`AdminMeta`); docs/HOWTO.md "Add a check"; biome.json

## Owns

- tools/modules/catalogue.ts with tools/modules/test/catalogue.test.ts; the script `modules:catalogue` in package.json (`tsx tools/modules/catalogue.ts`)
- packages/module-registry/src/catalogue.json, packages/api-contract-admin/src/modules/catalogue.json, their entries `./catalogue.json` and `./modules/catalogue.json` in `exports`; packages/module-registry/src/catalogue.ts with the entry `./catalogue` and its test
- tools/checks/module-catalogue.mjs, tools/checks/fixtures/module-catalogue/**, its line in tools/checks/index.json (before `selftest`); biome.json (`files.includes`: leave out the two files, as the block catalogue); docs/DECISIONS.md

## Interfaces

- `buildCatalogue({ parts, procedures })` is pure and gives the entries sorted by name: `{ name, kind: 'rows' | 'one' | 'operation', procedure, labelKey, retired? }` with, for a view, `columns`, `title`, `params`, `defaultSort`; for an operation `args`, `row`,
  `batchArg`, `commandId`, `confirm`, `quiet`, `refresh`, `doneKey`, `errors`, `result`, `helpKey`, `redirectHosts`; `params` and `args` as `{ <name>: { field: <description>, labelKey, helpKey? } }`, in the order declared; `toInput: true` for a part that declares its own (a function cannot stand in JSON: `run` of TBLK3 takes it from `MODULE_PARTS` or
  `STAFF_MODULE_PARTS`, loaded when it is needed); and **from the procedure's `meta`**: `feature`, `effect`, and `scope` and `grant` (tenant) or `permission` (staff). Members a part does not have are left out. `procedures` is
  `contractToJson(...).procedures`. TBLK1S07, TBLK2 and TBLK3 read these files.
- **`@erp/module-registry/catalogue`** (`src/catalogue.ts`; types and one small function, imports nothing at run time): `CatalogueEntry` and `catalogueProcedures(entries): ReadonlySet<string>`, every procedure an entry that is not retired names. `call` (TBLK1S07) takes its allowed names from it. The kinds are open:
  TBLK4 adds `settings` with the two procedures of a bound module, `read` and `write`, and extends this one function. Say so in its comment.
- `catalogueProblems({ parts, procedures, labels, main })` gives one sentence per fault: a procedure that does not exist; a view whose effect is not `read`; an operation whose effect is `read`; a label, help, confirm, done or error key, also of a param or arg, without English text; a name in main's file that is gone
  (a name is permanent: the way out is `retired: true`); a retired part may lack its procedure. No `effect` in a tenant procedure's meta counts as `change`, as in the contract. Staff procedures have no `effect` in their meta today: a staff part whose procedure names none is a fault that says so
  (`AdminMeta` is not changed here; TBLK2 brings the first one).
- The command writes both files (`JSON.stringify(list, null, 2)` and a newline). The check compares each with a fresh run and prints `catalogueProblems`; main's version comes from `mainVersionOf`, `unknown` passes with "not compared with main".
- A fixture (a root without `packages/module-registry/src/index.ts`) gives its input as JSON under `current/` (parts, procedures, labels) and main's file as main-version.mjs says, and loads no contract: under 0.6 s each. On the repository the check stays under 5 s, the command under 10 s.

## Done when

- `pnpm modules:catalogue` writes both files as `[]`, and a second run changes nothing
- fixtures with expect.txt: a stale file, a missing file, no such procedure, a view that changes, an operation that reads, a label without text, a name that main had
- catalogue.test.ts: entries for made-up parts over made-up procedures of both contracts, the order, what is left out, each problem once, a retired part, no effect in the meta, a part with its own `toInput`, labels of params and args; `catalogueProcedures` with a retired entry
- `pnpm check:selftest` passes in under 50 s here (`tools/accept/suites.json` gives it 70 s; that number is not changed)
- the client bundle is untouched: nothing of apps/ or packages/runtime imports the files yet
- the gate's commands exit 0; the full verify follows (below)

## Commands

While you build, run only this step's own tests. May run together in one call: `pnpm test tools/modules` beside `pnpm check:selftest`; never `pnpm modules:catalogue` beside `pnpm check` or `pnpm lint` (it rewrites files they read).
Never together: two commands of the browser stack (ports 3000 and up, database `erp_e2e`: `pnpm test:e2e`, `test:a11y`), two that write
`apps/client/dist` (`pnpm bundle:report`, `pnpm kpi:k6`), two `node tools/verify.mjs --only ...` (each empties `.tmp/verify`).
`pg_ctlcluster 16 main start` first if PostgreSQL is down.

Give long calls `timeout: 600000`.

Last, when every code file is final, run every command named under "Done when" once more. **You do not run `pnpm verify`.** The step's one full verify starts when the gate has committed your work, in a
worktree of its own, and the step does not end before it is green. A red one costs an hour and more, so look beyond your own package first: `grep -rl` who imports or lists what you changed, and run
those tests too. Never raise a limit, and never skip, loosen, narrow or repeat less of a test or a check.
A line the gate looks for in the report (those named under "Done when") starts at the first column, without markup.

## For the reviewer

You did not see the work. Register a part of your own in a scratch copy and try to get a wrong right into the file, or a right that differs from the procedure's `meta`. Do the hooks and the builder find in the file everything design 4.1 to 4.3 lets them ask? Is a removed name noticed after a merge of main?
**The full verify of the built code runs beside you** in a worktree of its own (`/home/user/tblk1-verify`: leave it alone). Meanwhile read and edit here as you like, but start nothing that uses a test
database, a browser, a port or many CPUs (`pnpm test`, `test:e2e`, `typecheck`, `lint`, `check`, `check:selftest`, `bundle:report`, `modules:catalogue`): it would disturb the run and give false failures.
Do all your reading first. Then `bash autobuild/steps/tblk1.sh verify TBLK1S06` (`timeout: 600000`; the same call again while it exits 3) until it shows `VERIFY-END`, and then your own commands.
If it is red: repair the cause, prove it with the test that failed, say so in the review, and give the same command again; it then runs on your repaired code. A test of another subject that fails: run
it alone, then once more with `--new`, and write both outputs into the review.
If you changed a file: after `VERIFY-END` this step's tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn until they pass. After a green run you do not run the
full verify again; TBLK1S09 runs it on the final code.

## Out of scope

- Any registered part; the lazy loading in the browser (TBLK1S07); `docs/HOWTO.md` (TBLK1S10).
