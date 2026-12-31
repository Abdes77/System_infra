# TBLK1S07 · The seam in the browser, and the key

## Outcome

Blocks can ask for a module's data and operations through hooks that today answer "unavailable", each app has the one function that turns a known name of a procedure into a call and refuses every other, and the feature `blocks.general` exists, off. No page, request or byte of the first load changes in a way people notice.

## Read

- autobuild/SPEC.md Q60.9, Q60.10; docs/design/part-60.md sections 4.2 (shape of an answer), 4.3, 2 D11 and D12, 6 (last row); autobuild/specs/TBLK4/SPEC.md Q60.61
- packages/blocks/src/hooks.ts lines 670 to 860, meetings.ts (end), index.ts; packages/blocks/test/contract/hooks.test.tsx and helpers.tsx
- packages/runtime/src/data/RuntimeDataProvider.tsx lines 178 to 260 and 1541 to 1660; packages/runtime/src/render/AnswerScreen.tsx lines 55 to 80
- apps/client/src/api.ts lines 150 to 235, apps/client/src/views/shell.tsx lines 225 to 245, apps/admin/src/api.ts lines 1 to 55; packages/module-registry and its catalogue (TBLK1S05, S06)
- docs/HOWTO.md "Add a feature key", "How to change a frozen contract"

## Owns

- packages/runtime/test/modules/cost.test.tsx (new)
- packages/blocks/src/modules.ts, its line in index.ts, the member `modules?` in hooks.ts; packages/blocks/test/modules.test.tsx; the frozen packages/blocks/test/contract/hooks.test.tsx (cases added only), tools/contract-frozen.json
- `call?` in `RuntimeApi`; apps/client/src/module-call.ts and apps/admin/src/module-call.ts with a test each, the wiring in apps/client/src/api.ts, `@erp/module-registry` in apps/client/package.json, pnpm-lock.yaml
- one line of docs/DECISIONS.md on the shell: "TBLK1, KB4: the figure of the plan was main of 29 December (344.25 kB) plus 2 kB; main grew to 348.30 kB by other tracks, so it is measured against the main that is merged, and never over the product's limit of 350 kB, which is not changed"
- the key in packages/config/src/{feature-keys,features}.ts, packages/api-contract/test/contract.test.ts (title and list), what other lists of all keys the verify names; docs/DECISIONS.md

## Interfaces

**Types in `packages/blocks/src/modules.ts`** (blocks import neither the registry nor a contract, so they are written out, as `MoneyContext` is): `ModulesAccess` with every member of design 4.3, names and arguments as there, but `settings(module, params?)`: a bound module may belong to a legal entity
(design 4.6, TBLK4 Q60.60; DECISIONS line), and

- `ModuleRow { id, version?, values: Record<string, FieldValue | null | undefined>, can?: readonly string[] }`; `ModuleRowsState`: as `RecordsState` with `rows: ModuleRow[]`, `hidden: readonly string[]` and the further status `'unavailable'`; `ModuleOneState`: the same with `row: ModuleRow | null`
- `ViewInfo` (name, kind, labelKey, title, columns with type, labelKey, sort, filter, options; `params`), `OperationInfo` (name, labelKey, helpKey, `args`, row, batchArg, confirm, result; `params` and `args` as in the catalogue: `{ field, labelKey, helpKey? }` by name), `OperationOutcome` (`done` with `row?`, `refused` with `BlockDataError`, `cancelled`, `unavailable`), `SettingsAccess`
  (`status` `'loading' | 'ready' | 'error' | 'unavailable'`, `error?`, `refetch()`, descriptions, values, `sources` per key `'default' | 'preset' | 'tenant'`, version, canEdit, `saveOne`, `saveAll`, `reset`, problems): design 4.8 and 4.9 draw loading, *Try again* and where a value comes from. The tracks that fill them (TBLK2 views, TBLK3 operations, TBLK4 settings) may add members, not change these: say so in the comment above each.
- Hooks `useModuleRows(q)`, `useModuleRow(q)`, `useOperation(name)` → `{ info, run }`, `useModuleSettings(module, params?)`: without `modules` they answer `unavailable` (constant objects; `run` resolves to `unavailable`, never throws). Follow `useDataSourceRows`. `useRows(source)` is TBLK2's.

`BlockRuntime.modules?: ModulesAccess`. Nothing provides it yet, and `readingRuntime` of AnswerScreen does not pass it on.

**`RuntimeApi.call?(procedure: string, input: unknown): Promise<unknown>`**. Two traps of the oRPC client, which is a proxy: every property exists on it, so `api.call` is never undefined and a bare client would send a request to a procedure `call`; and a path that ends in `bind`, `valueOf`, `toString` or
`toJSON` is JavaScript's own function (see `bindSchedule`). So `module-call.ts` makes the call from the link with `createORPCClient(link, { path })`, and the clients of api.ts (`api` and each of `previewApiFor`, so that a preview keeps its headers) get a real own `call` that keeps their identity stable and every other
property as it is. `call`:

- loads the catalogue with a dynamic import on its first use (never in the shell), cast to `CatalogueEntry[]` in one place per app (once the file has entries TypeScript reads `kind` from it as `string`; the reviews of TBLK1S06 ask for it) and takes the allowed names from `catalogueProcedures` of `@erp/module-registry/catalogue` (TBLK1S06), never from a rule of its own; a procedure that no entry of the app's own catalogue names, or only a retired one, rejects with the error `NOT_FOUND` and sends nothing. The comparison is exact, on own entries; the configuration never reaches a path (design 5, point 4)
- client: `@erp/module-registry/catalogue.json`; staff: `@erp/api-contract-admin/modules/catalogue.json`, exported for TBLK11, since the staff app gives the runtime no client of its own today. The catalogue can be handed in for tests.

**The key.** `blocks.general` at the end of both lists, with a description that ends in "off unless granted"; that description is its label: there is no other list of labels (checked on 29 December), the staff app shows it under Plans and in a customer's features. In no plan, no seed, not in `STAFF_ONLY_FEATURES`.

**The frozen cases** in hooks.test.tsx: without `modules` each of the four hooks answers unavailable and all hooks of today answer as before; with a stand-in they hand on what it gives; outside a runtime they throw the clear error. Change no case that is there. Then `pnpm contract:record`, and append its line at the end of docs/DECISIONS.md with
clause "optional member `modules` of `BlockRuntime` (design part 60, section 6)", the reason, and `review: autobuild/reports/TBLK1S07.review.md`.

## Done when

- packages/blocks/test/modules.test.tsx and the two tests of module-call: known name, unknown name, `__proto__`, a path of today's contract that is not in the catalogue, a name of the other app, a retired one, a path ending in `bind`; no request in any refused case; a preview client sends its header
- packages/runtime/test/modules/cost.test.tsx (the command design section 9 names for KB4): a configured page of today is drawn with a counting client, once with `call` and `modules` on the runtime and once without: the list of requests is the same, `call` is never used, the catalogue is never loaded
- `pnpm test packages/blocks packages/runtime apps/client apps/admin` passes; `node tools/checks/frozen.mjs` passes; packages/config/test/feature-texts.test.ts and packages/api-contract/test/contract.test.ts pass
- the report has `Shell:` with shellKb of `pnpm bundle:report`: with the figure before your change beside it (348.69 on 30 December; main it was merged with: 348.30). KB4 allows 2 kB more than main, the product's limit of 350 is lower and holds: not over 350, and as little as possible, since every later track shares what is left; and the catalogue is in no file of the shell
- `docs/contracts/**` is unchanged
- the gate's commands exit 0; the full verify follows (below)

## Commands

While you build, run only this step's own tests. May run together in one call: `pnpm test packages/blocks packages/runtime apps/client apps/admin` (no database, about 290 s) beside `pnpm typecheck`; `pnpm bundle:report` (3 s) alone.
Never together: two commands of the browser stack (ports 3000 and up, database `erp_e2e`: `pnpm test:e2e`, `test:a11y`), two that write
`apps/client/dist` (`pnpm bundle:report`, `pnpm kpi:k6`), two `node tools/verify.mjs --only ...` (each empties `.tmp/verify`).
`pg_ctlcluster 16 main start` first if PostgreSQL is down.

Give long calls `timeout: 600000`.

Last, when every code file is final, run every command named under "Done when" once more. **You do not run `pnpm verify`.** The step's one full verify comes
after the gate, on GitHub or in a worktree here, and the step does not end before it is green. A red one costs an hour, and on GitHub machines that all tracks share, so look beyond your own
package first: `grep -rl` who imports or lists what you changed, and run those tests too. Never raise a limit, and never skip, loosen, narrow or repeat less of a test or a check.
A line the gate looks for in the report (those named under "Done when") starts at the first column, without markup.

## For the reviewer

You did not see the work; you are also **the independent reviewer of the frozen contract**: your report lists `packages/blocks/test/contract/hooks.test.tsx` by this full path and says that only cases were added and why the clause is additive. If you change that file, run `pnpm contract:record` again and correct
the hash in the record line. Try to make `call` send something the catalogue does not name. Is a request, a chunk or a render added to a page of today? Will TBLK2, TBLK3 and TBLK4 fit into these types without changing a member?
**You never run the full verify and never wait for one.** Is there a log `.tmp/tblk1/verify-TBLK1S07.log`, it has ended (`grep -aE '^VERIFY-END| FAIL '` in it): when it is red, repair the cause, prove it
with the test that failed and say so in the review. Is there none, GitHub runs it on the code and the documents as you leave them, as soon as you have ended; nothing runs here beside you, so use the tests freely.
If you changed a file: this step's tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn until they pass.

## Out of scope

- `packages/runtime/src/data/modules.ts` and everything that provides `modules` (TBLK2), the run of an operation (TBLK3), settings (TBLK4); any use of the key in a block or a draft (TBLK3, TBLK4).
