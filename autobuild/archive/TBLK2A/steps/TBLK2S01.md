# TBLK2S01 · The shape of a view

## Outcome

A module's named read has one shape in both contracts, and nothing can be added to the list of names, to the contract or to the server alone. No view is served yet; the tools every later view needs are there.

## Read

- autobuild/SPEC.md Q60.20 and "Corrections", 12 and 13; docs/design/part-60.md sections 4.1, 4.2, 5
- packages/module-registry/src/{view,parts,index}.ts, src/modules/index.ts, test/fixtures.ts; tools/modules/catalogue.ts
- packages/api-contract/src/meta.ts, src/contract/index.ts, src/schemas/ (how `Expr` is an input today: `records.list`); packages/api-contract/test/contract.test.ts
- packages/server/src/procedures/{index,base}.ts, src/middleware/rpc.ts; packages/server/test/isolation/procedure-cases.ts, isolation-inputs/types.ts; packages/server/test/billing-stage/matrix.test.ts lines 137 to 198
- packages/server/src/assistant/rules/{index,registry,audit}.ts; tools/checks/assistant-actions.mjs

## Owns

- packages/api-contract/src/meta.ts (`viewProcedure`), src/contract/views.ts (new), its lines in contract/index.ts and src/index.ts, packages/api-contract/test/views.test.ts (new)
- packages/server/src/procedures/views/index.ts (new, empty group), its line in procedures/index.ts; packages/server/src/assistant/rules/views.ts (new, no row yet) and its line in rules/index.ts
- packages/server/test/isolation-inputs/views.ts and packages/server/test/module-views/inputs.ts (new: the helper); the list in billing-stage/matrix.test.ts
- `@erp/module-registry` in the package.json of packages/api-contract and packages/server; pnpm-lock.yaml

## Do not change

- packages/api-contract-admin (S06); what any procedure of today answers; docs/contracts/**; packages/*/test/contract/**; autobuild/steps/tblk1.sh, tblk2.sh and every file TBLK1*

## Interfaces

`viewProcedure({ feature, grant? }, spec)`: fixes `scope: 'tenant'`, `effect: 'read'`, and throws when it is given a spec whose `procedure` is not `views.<module>.<name>`. A type refuses `effect`, `lockExempt`, `quota`, `publicApi`; what else a twin carries in its meta (`access`) is handed through, so that a view has exactly its twin's.

```ts
input  (kind 'rows') { params?, filter?: Expr, sort?: { column, dir: 'asc' | 'desc' }[] /* at most 2 */, limit?: 1..100 /* 25 */, cursor?: string }
input  (kind 'one')  { params? }
output (kind 'rows') { rows: ModuleViewRow[], nextCursor: string | null, hidden: string[], truncated?: true }
output (kind 'one')  { row: ModuleViewRow | null, hidden: string[] }
ModuleViewRow = { id: string, version?: number, values: Record<string, unknown>, can?: string[] }
```

- `params` is a strict object made from the `f` fields of the spec: an unknown member, a wrong type, a missing required one and more than 128 kB (UTF-8 bytes of its JSON) are `VALIDATION`, before a handler runs. The input is strict too. Where a twin takes no input the call without input works (`params` all optional).
- The row type equals `ModuleRow` of `@erp/blocks` in what it holds; blocks may not import it, so a type test in S07 compares them.
- `views = {}` in the contract until S03. If the contract or a test of today does not take an empty group, say so in the report and leave the group out until S03: the test of the three sets must then still run.
- **The three sets** (views.test.ts): full names of `MODULE_PARTS`' views, paths of the contract's group `views`, and handlers of the server's group are one set; each procedure's meta says `read` and has no `publicApi`. Prove with fixtures that one missing on any side fails.
- **Isolation input from the spec**: `viewInput(spec, { params?, swap?, valid? }): ProcedureEntry` in test/module-views/inputs.ts; a view without params gets the empty input and an empty swap.
- **Stage row**: the list of reads takes `views.<fullName>` of every view of `MODULE_PARTS`, retired ones too: from the names, never from the meta it is to judge.

## Done when

- packages/api-contract/test/views.test.ts: both kinds, every refusal above word by word in `path` and `code`, 128 kB passes and one byte more does not, the three sets and their fixtures
- the router answers `VALIDATION` for a refused input without calling the handler (a fixture router, not a procedure of the product)
- packages/server/test/module-views/inputs.test.ts: the helper gives an entry of the suite's shape for a view with and without an id among its params
- packages/server/test/billing-stage, the four `isolation/procedures*.test.ts`, packages/server/test/assistant/rules.test.ts and packages/api-contract pass; `pnpm check:contract`, `pnpm check:imports` pass
- no kB is added to the client: `pnpm bundle:report` before and after, in the report as `Shell:`

## Commands

While you build, run only this step's tests, one part at a time or two side by side with `VITEST_MAX_WORKERS=1` each (four CPUs; a test near its 5 s fails under more):

- `pnpm test packages/api-contract packages/module-registry`
- `pnpm test packages/server/test/module-views packages/server/test/billing-stage packages/server/test/assistant/rules.test.ts`
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/procedures-2.test.ts packages/server/test/isolation/procedures-valid.test.ts`

Never together: two commands of the browser stack, two that write `apps/client/dist` (`pnpm bundle:report`, `pnpm kpi:k6`), two `node tools/verify.mjs --only ...` (each empties `.tmp/verify`). `pg_ctlcluster 16 main start` first if PostgreSQL is down. A command that may take over nine minutes: `bash autobuild/steps/tblk2.sh run <name> '<command>'`, started once; end your turn rather than ask again and again.

Last, when every code file is final, run every command named under "Done when" once more, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn. **You do not run `pnpm verify`.** This step's code is in the one whole run of TBLK2S03 (order 1214): it comes after the review of TBLK2S03, on GitHub or in a worktree here. A red one costs hours, so look beyond your own package first: `grep -rl` who imports or lists what you changed, and run those tests too. Never raise a limit, and never skip, loosen or repeat less of a test or a check.
A line the gate looks for in the report starts at the first column, without markup.
## For the reviewer

You did not see the work. Try to write a view that is no read, that opens itself to the public API, or that is known on one side only. Does each of S03 to S06 fit without changing a member?
**You never run the full verify and never wait for one**; this step has none of its own.
If you changed a file: this step's tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn until they pass.

## Out of scope

- Any served view (S03 to S05), the staff twin of `viewProcedure` (S06), filter and cursor (S02).
