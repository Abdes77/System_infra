# TBLK2S07 · Views in the browser

## Outcome

A block that asks for a view by name gets its rows, page after page, kept fresh like records, for exactly the person who is signed in. A page that uses no view asks nothing more and loads nothing more.

## Read

- autobuild/SPEC.md Q60.28 and "Corrections", 14; docs/design/part-60.md section 4.3
- packages/blocks/src/modules.ts, test/modules.test.tsx; packages/runtime/test/modules/cost.test.tsx
- packages/runtime/src/data/{data-sources,keys,cache,errors,ahead}.ts, src/data/live/newest-page.ts; RuntimeDataProvider.tsx lines 60 to 120, 178 to 330, 660 to 720, 1455 to 1730 (memos hang on `api`)
- packages/module-registry/src/catalogue.ts; apps/client/src/{module-call,api}.ts; autobuild/archive/TBLK1/reports/TBLK1S07.md and TBLK1S07.review.md

## Owns

- packages/runtime/src/data/modules.ts (new), its keys in keys.ts, its memo and its place in the runtime in RuntimeDataProvider.tsx, `@erp/module-registry` in packages/runtime/package.json, pnpm-lock.yaml
- packages/runtime/test/modules/{views.test.tsx,stand-in.ts} (new); cases added to cost.test.tsx

### Added after TBLK2S04

- A `listView` over more than 500 rows answers `truncated` and a `nextCursor` that works within the 500: expect both together (SPEC Q60.23 says `nextCursor: null`; the code follows the brief of TBLK2S04).
- A column absent from a row means "hidden from you". A value that there is none of is `null`.

### Added after the merge of TBLK1

- TBLK1 and `main` 2efc83bb8f are merged in since TBLK2S06 (e68674a5cb). TBLK1's run files lie in `autobuild/archive/TBLK1/`; main's text of a file it changed counts, not the line numbers here.

## Do not change

- the members of `ModulesAccess`; what TBLK1's cases in cost.test.tsx ask; apps/*/src/module-call.ts; docs/contracts/**; packages/*/test/contract/**; TBLK1* files, tblk1.sh, tblk2.sh

## Interfaces

`createModulesAccess({ call, tenantId, userId, features, grants, client, cache, catalogue })` gives `ModulesAccess`.

- `modules` is there when the client has `call` as a property of its own (`Object.hasOwn(api, 'call')`: on an oRPC client every name exists), and stays there or absent for the life of the runtime. `readingRuntime` of AnswerScreen gets none.
- **The catalogue** is loaded with a dynamic import on the first use of a view on a page, never before; until then `view(name)` answers null and `useRows` `pending`. After it: null for unknown, retired, of an operation, without its feature or its grant; then `useRows` is `unavailable` and asks nothing. If a page needs `view` to answer later than its first drawing, the runtime's object becomes a new one once, as its comment says.
- The same name gives the same object while the rights are the same. Rights that changed: new object, and the cache is emptied as for records.
- **Key**: `['modules', tenantId, view, params, filter, sort, pageSize]`, members in a fixed order, so that equal questions are one request. Never another user's or tenant's answer (the own cache of the provider, `ownCache`).
- Pages with `loadMore` through `nextCursor`; `hasMore` from it. Read again as record lists are: every 30 seconds while the page is visible and no feed runs, and with a feed as the newest page does. After `invalid_cursor` the list starts at its first page once.
- Refused, lost and wrong answers become `error` with the runtime's words; rows already read stay. A 402 or a refusal is not asked again in a loop.
- `useOne`: as above with `row` and `null`.
- `operation` and `settings` answer null, `run` resolves to `unavailable`, `settingsHref` null: TBLK3 and TBLK4 fill them.
- A type test holds the contract's row (S01) and `ModuleRow` equal both ways, as `DATA_SOURCE_ROWS_MATCH_CONTRACT` does.
- `stand-in.ts`: a server of views for tests, which TBLK3, TBLK5 and later reuse: rows, params, delays, refusals, a count of requests.

## Done when

- views.test.tsx: each point above, among them two blocks with one question (one request), a view of the staff's catalogue, a name as `__proto__`, a sign-in as another user, a hidden page (no polling), rights taken away while the page is open
- cost.test.tsx: its cases pass unchanged with the real provider in place; a new case: a configured page without a view makes the same list of requests as before and never loads the catalogue
- `pnpm test packages/runtime packages/blocks/test/modules.test.tsx apps/client/test/module-call.test.ts` passes
- `Shell:` in the report with shellKb before and after (`pnpm bundle:report`; 341.77 at TBLK1S08, main then 341.15): at most 2 kB over the merged main in the whole track, never over 350, the catalogue in a chunk of its own

## Commands

While you build, run only this step's tests, one part at a time or two side by side with `VITEST_MAX_WORKERS=1` each (four CPUs; a test near its 5 s fails under more):

- `pnpm test packages/runtime/test/modules packages/runtime/test/data packages/blocks/test/modules.test.tsx`
- `pnpm test packages/runtime/test/render packages/runtime/test/nav packages/runtime/test/live packages/runtime/test/feed-provider.test.tsx`
- `pnpm test packages/runtime/test/inbox packages/runtime/test/meetings packages/runtime/test/offline apps/client`
- `pnpm bundle:report` alone

Never together: two commands of the browser stack, two that write `apps/client/dist` (`pnpm bundle:report`, `pnpm kpi:k6`), two `node tools/verify.mjs --only ...` (each empties `.tmp/verify`). `pg_ctlcluster 16 main start` first if PostgreSQL is down. A command that may take over nine minutes: `bash autobuild/steps/tblk2.sh run <name> '<command>'`, started once; end your turn rather than ask again and again.

Last, when every code file is final, run every command named under "Done when" once more, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn. **You do not run `pnpm verify`.** This step's code is in the one whole run of TBLK2S08 (order 1214): it comes after the review of TBLK2S08, on GitHub or in a worktree here. A red one costs hours, so look beyond your own package first: `grep -rl` who imports or lists what you changed, and run those tests too. Never raise a limit, and never skip, loosen or repeat less of a test or a check.
A line the gate looks for in the report starts at the first column, without markup.
## For the reviewer

You did not see the work. Draw a page with two views and change the user, the rights, the language: does an old row stay on screen? Count requests in the network tab's sense, not in the code's. Does TBLK3's `refresh` find the keys?
**You never run the full verify and never wait for one**; this step has none of its own.
If you changed a file: this step's tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn until they pass.

## Out of scope

- `useRows(source)` and reading ahead (S08); offline copies of views; the staff app's runtime (TBLK11).
