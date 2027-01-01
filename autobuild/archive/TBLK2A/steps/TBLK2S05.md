# TBLK2S05 · recordView, with inbox.leads

## Outcome

Data that is records reaches a block as a view without a second way around the rules of records: which rows, which fields and what may be filtered is what the record store says for the caller. The leads of the inbox are the first.

## Read

- autobuild/SPEC.md Q60.24, Q60.27 and "Corrections", 7, 17; docs/design/part-60.md section 5, point 3 and the row of `recordView`
- packages/server/src/inbox/leads.ts lines 40 to 60, 180 to 340, 560 to 665; src/procedures/inbox.ts (`asMember`, `leads`); packages/api-contract/src/contract/inbox.ts lines 555 to 580
- packages/records/src/store/list.ts (what `list` refuses for a hidden field), docs/contracts/records.md 6.2 to 6.4; how `t.config.recordTypes` tells which fields a person sees
- packages/server/src/assistant/rules/inbox.ts line 170 (`pageGrounds`); packages/server/src/module-views and the reports of S02 to S04

## Owns

- packages/server/src/module-views/record.ts; packages/server/test/module-views/records.test.ts (new), cases in twins.test.ts
- packages/module-registry/src/modules/inbox.ts, packages/server/src/procedures/views/inbox.ts and the other places of a view; what of inbox/leads.ts must be exported

### Added after TBLK2S01 and TBLK2S02

- `docs/ARCHITECTURE.md`, section 10: one row for each new view (group `views`). `contract.test.ts` of the API contract compares the contract with that table and is red without it. (Found in TBLK2S01.)
- `viewInput` (isolation inputs, TBLK2S01) throws when a param of the view is not named: name every param, with `null` for one that is not used. No tsconfig includes `packages/server/test`, so types there are not checked: prove by running, not with `@ts-expect-error`.
- `readQuery` reads only cursors whose keys are the sort columns. A list with its own `order(row)`, or a view that carries the store's cursor, calls it without `cursor` and reads that with `decodeCursor(cursor, query.q, keys, { id })` and a check of its own on the keys, or adds an option to `readQuery`.
- `makeCursor` takes any printable id, but `readQuery` takes back only a UUID unless `id: viewId` is given: the test of every maker reads a second page.

### Added after TBLK2S03

- `rowsHandler(spec, { hidden, can, hiddenDefault, id }, load)` in `packages/server/src/module-views/handler.ts` reads the query, maps the errors and checks each value against its field type; `load` gives `{ rows, nextCursor, truncated? }`. It serves kind `rows` only.
- `can` is a record of functions, `{ 'members.remove': (ctx, row) => boolean }`, so that its names are checked when the server starts.
- A new module's texts need a line in `packages/i18n/test/i18n.test.ts`; a new exported function of `@erp/db` one in `packages/db/test/write-path/exports.test.ts`.
- A test that writes many rows into a shared table changes the plans of other tests, also after it deleted them: give it a database of its own, as the plan test of `packages/server/test/module-views/sql.test.ts` does.

### Added after TBLK2S04

- A new view of class `read` also needs: a title in `packages/server/src/assistant/locales/en.json`, the same one under `assistant.actions` in `packages/i18n/locales/en.json`, and a line in `EMPTY` of `packages/server/test/assistant/grounds.test.ts` (`hidden` is an empty list).
- `rowAnswers` and `refusing` in `packages/server/src/module-views/handler.ts` serve a new maker; `load` also gets `asked`, the limit and cursor as sent. Every maker runs in `mapped` of `packages/server/src/auth/refusals.ts`.
- A column absent from a row means "hidden from you". A value that there is none of is `null`.

## Do not change

- packages/records; `inbox.leads.list`; docs/contracts/**; packages/*/test/contract/**; TBLK1* files, tblk1.sh, tblk2.sh

## Interfaces

`recordView(spec, { type(ctx), fields(ctx), where?(ctx, params), join?(ctx, rows), can? })`

- `type` and `fields` (column → field id) are asked per request. A field that is not bound, or not in what this person sees of the type, puts its column into `hidden`: in no row, in no filter, in no sort.
- Reading is one `t.store.list` with the view's filter and sort put into field ids; paging, order and the store's limits are the store's. The view's cursor carries the store's cursor and the view's own fingerprint; neither is told apart by the caller.
- `join(ctx, rows)` gets only rows the store returned, and what it gives for another id is dropped. A joined column has neither `sort` nor `filter`, or the maker throws at start.
- `version` of a row is the record's. Nothing of the record but the view's columns leaves the server.
- `where` narrows only; it is joined by `and` and can never widen what the store gives.

**`inbox.leads`**: feature `inbox.core`, no grant, as its twin. Columns: `name` (the lead type's label field; sort and filter where the store allows), `channels`, `lastChannel`, `lastMessagePreview`, `lastMessageAt` (sort), `assignee` (user; filter), joined `unreadCount`, `lastInboundAt`. Params: `channel`, `assignee` as the twin's filter, if they are not simply filters. The twin's `unreadOnly` is left out. Default order: newest message first. Does the company hide `lastMessageAt` from this person, the twin refuses the whole question, since the store does not sort by a hidden field; so does the view, when no sort is named (`hiddenDefault: 'refuse'`, S02). With a visible sort named it answers. Never another order without a word, and nothing of the time in a cursor. An inbox that is not set up: the twin's own refusal. Assistant: `read` with the grounds of the twin's rows.

**The places of a new view** (all in this step, or the main tests go red): its spec in `packages/module-registry/src/modules/<module>.ts` with its line in `index.ts`; its procedure in `packages/api-contract/src/contract/views.ts`; its handler in `packages/server/src/procedures/views/<module>.ts`; its isolation input (made by the helper of S01) in `packages/server/test/isolation-inputs/views.ts`; its row in `packages/server/src/assistant/rules/views.ts`, of the class of its twin; English texts of its labels in `packages/i18n/locales/en.json`, in the module's own namespace (`ar-XB.json` as the repository makes it); `pnpm modules:catalogue`. No new feature key and no `publicApi`.

## Done when

- records.test.ts: a record hidden by a role's rule, by a branch, removed a moment ago; a hidden field (in `hidden`, not in `values`, refused in filter and sort as an unknown one); a person without the type; an unbound and a stale inbox; a join that answers for an id nobody asked
- the company hides `lastMessageAt` from a role: without a sort the view refuses where its twin does (`VALIDATION` on `sort`, the words of an unknown column); with `name` as sort it answers, and no decoded cursor holds a time
- twins.test.ts: `inbox.leads` and `inbox.leads.list`, at least 200 rounds: random roles, filters, pages to the end; same rows, same order, same values
- `packages/records` and the twin are unchanged (`git diff --stat`)
- the suites named in S01 and the checks named in S03 pass with the new view

## Commands

While you build, run only this step's tests, one part at a time or two side by side with `VITEST_MAX_WORKERS=1` each (four CPUs; a test near its 5 s fails under more):

- `pnpm test packages/server/test/module-views`
- `pnpm test packages/server/test/procedures/inbox.test.ts packages/server/test/inbox/leads-unread.test.ts packages/server/test/inbox/leads-resolve.test.ts packages/server/test/inbox/records.test.ts packages/server/test/isolation/inbox.test.ts`
- `pnpm test packages/api-contract packages/module-registry tools/modules packages/server/test/billing-stage packages/server/test/assistant`
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/procedures-2.test.ts packages/server/test/isolation/procedures-valid.test.ts`

Never together: two commands of the browser stack, two that write `apps/client/dist` (`pnpm bundle:report`, `pnpm kpi:k6`), two `node tools/verify.mjs --only ...` (each empties `.tmp/verify`). `pg_ctlcluster 16 main start` first if PostgreSQL is down. A command that may take over nine minutes: `bash autobuild/steps/tblk2.sh run <name> '<command>'`, started once; end your turn rather than ask again and again.

Last, when every code file is final, run every command named under "Done when" once more, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn. **You do not run `pnpm verify`.** This step's code is in the one whole run of TBLK2S08 (order 1214): it comes after the review of TBLK2S08, on GitHub or in a worktree here. A red one costs hours, so look beyond your own package first: `grep -rl` who imports or lists what you changed, and run those tests too. Never raise a limit, and never skip, loosen or repeat less of a test or a check.
A line the gate looks for in the report starts at the first column, without markup.
## For the reviewer

You did not see the work. Look for a way to learn a hidden field: through the order, a filter, `hidden` itself, the number of rows, an error's words. Is there any read of records beside the store?
**You never run the full verify and never wait for one**; this step has none of its own.
If you changed a file: this step's tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn until they pass.

## Out of scope

- The page of the inbox (TBLK9 and later); totals.
