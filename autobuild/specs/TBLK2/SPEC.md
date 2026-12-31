# Spec of track TBLK2: module views, a module's own data as a source for the blocks

Part 60, order 935. Design: `docs/design/part-60.md` (2 D1, D2, D5, D6, D16; 4.2, 4.3; 5; 9). Steps `TBLK2S01` to `TBLK2S16`. No migration; one index may be needed for `audit.entries` and is then added as `tenant/6000` (additive, `create index` as `docs/HOWTO.md` says). Branch `claude/final-build-tblk2`. Needs: `TBLK1`.

Words: a *view* is a module view. Its *twin* is the procedure of today that answers the same data. *Kind* `rows` is a paged list, kind `one` is one row.

## Where the track starts

- `TBLK1` brought `defineView`, `defineModuleParts`, the catalogue with its check, `ModulesAccess`, the hooks that answer `unavailable`, `RuntimeApi.call`, the key `blocks.general`.
- `procedure(meta)` in `packages/api-contract/src/meta.ts`; `authorizeProcedure` in `packages/server/src/middleware/rpc.ts` checks session, stage, feature, grant and quota from the `meta`. Every procedure needs an isolation input in `packages/server/test/isolation-inputs/` and a row in the billing-stage matrix.
- `Expr` and `evaluate`: `@erp/records/expr`. Cursors: `packages/records/src/store/cursor.ts`. Field types: `packages/records/src/contract.ts` (`FIELD_TYPES`).
- Twins: `members.list`, `people.list`, `config.resolved` (roles), `limits.status` (seats), `audit.list`, `inbox.leads.list`; staff: the procedures behind `/tenants` and `/plans` in `packages/server-admin`.
- Lists read by polling every 30 seconds while visible: `packages/runtime/src/data`.

## Requirements

- **Q60.20 The shape.** `viewProcedure(meta, spec)` in `packages/api-contract/src/meta.ts` and its staff twin, with input and output of design 4.2; scope and `effect: 'read'` are fixed; `params` has at most 128 kB. The router group is `views.<module>.<name>`; a test proves that names, procedures and specs are the same set.
- **Q60.21 Filter, sort, cursor.** `packages/server/src/module-views/query.ts`: at most 20 conditions, depth 3, two sort columns, only marked columns that this person may see, else `VALIDATION` `unknown_column` with the same words for hidden, unknown and unmarked; `invalid_cursor` for another query's cursor.
- **Q60.22 `sqlView`.** Keyset paging on the sort columns and the id, nulls placed the same way on every page, every value a parameter, fragments only from code, `limit + 1` rows and no `count`.
- **Q60.23 `listView` and `oneView`.** At most 500 rows, filtered and sorted by `evaluate`; more than 500 is logged once per hour and answered with `truncated: true` beside `nextCursor: null`.
- **Q60.24 `recordView`.** Ids, filter and hidden fields through the record store as the caller; joined data only for ids the store gave back; a hidden field is in `hidden` and in no row.
- **Q60.25 `can`.** A maker may say per row which operations of the module are possible now; names outside the module are an error when the server starts.
- **Q60.26 Staff makers.** `packages/server-admin/src/module-views/` with the staff permission in the `meta`; a customer's data is opened as its twin opens it and leaves the same audit row.
- **Q60.27 First views.** `members.all`, `members.invitations`, `roles.all`, `people.all`, `members.seats`, `audit.entries`, `inbox.leads`; staff `tenants.all`, `plans.all`. Each gives what its twin gives to the same person, no more.
- **Q60.28 In the browser.** `packages/runtime/src/data/modules.ts` (`view`, `useRows`, `useOne`): paging by `loadMore`, keys by tenant, view, params, filter, sort; read again like records; a view that is unknown, retired or not allowed is `null` and asks nothing. `useRows(source)` in `@erp/blocks` reads records or a view and gives one shape with columns as `FieldTypeKey`.
- **Q60.29 Ahead.** `DataNeed` has a second member `{ source: 'module', view, params?, … }`, started when a page is about to open.
- **Q60.30 Attack cases.** Every row of the table of design section 5 that names a view, for each view of this track, in `packages/server/test/isolation/part-60-views.test.ts` and `packages/permissions/test/matrix/part-60-views.test.ts`; a helper `viewCases(spec, …)` that every later view reuses.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KB2 speed | p95 at most 150 ms per page with 1,000,000 rows in one tenant, first and 1,000th page; with the 5,000-tenant data set and 25 readers p95 at most 250 ms; no `count` | `node tools/perf/module-views.mjs --gate` |
| KB3 isolation and permissions | 0 leaks; 100 % | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| Same as the twin | 1,000 random people, filters and pages: 0 differences | `pnpm test packages/server/test/module-views/twins.test.ts` |
| KB4 cost | 0 requests more on a page without a view | `pnpm test packages/runtime/test/modules/cost.test.tsx`, `pnpm kpi:k6 --gate` |

## What changes for people using the app

Nothing yet: no page uses a view.

## Frozen clauses changed

`packages/blocks/test/contract/define.test.ts`: `DataNeed` with `source: 'module'` is allowed; needs of today stay. Additive; record line and review.

## Out of scope

Lists on a page (`TBLK5`), operations (`TBLK3`), the portal (no view has the audience), the public API (a view never has `publicApi`), views for data sources of part 9.

## Decisions taken by default

- Page size 25, at most 100. A view of kind `rows` that a chart reads answers at most 100 grouped rows.
- `row: null` for "not there" and "not yours".
- A view has no cache of its own on the server.
- If `audit.list` already has the index its order needs, no migration is written.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TBLK2S01 | The shape of a view | build | `viewProcedure` in both contracts, group `views`, the test of the three sets, isolation input and stage row made from the spec. `pnpm test packages/api-contract packages/api-contract-admin` | opus, high | opus, high | Q60.20 |
| TBLK2S02 | Filter, sort, cursor | build | `module-views/query.ts`, cursor export, random tests against `evaluate`. `pnpm test packages/server/test/module-views/query.test.ts` | opus, high | opus, high | Q60.21 |
| TBLK2S03 | `sqlView`, with `audit.entries` | build | the maker, the view, its index if missing. `pnpm test packages/server/test/module-views/sql.test.ts`, `pnpm db:migrate` twice | opus, high | opus, high | Q60.22, Q60.27 |
| TBLK2S04 | `listView`, `oneView`, with the views of people | build | makers; `members.*`, `roles.all`, `people.all`. `pnpm test packages/server/test/module-views/list.test.ts` | opus, high | opus, high | Q60.23, Q60.25, Q60.27 |
| TBLK2S05 | `recordView`, with `inbox.leads` | build | the maker and the view. `pnpm test packages/server/test/module-views/records.test.ts` | opus, high | opus, high | Q60.24, Q60.27 |
| TBLK2S06 | Staff makers, `tenants.all`, `plans.all` | build | `packages/server-admin/src/module-views/`, staff specs and catalogue. `pnpm test packages/server-admin/test/module-views`, `pnpm check:imports` | opus, high | opus, high | Q60.26, Q60.27 |
| TBLK2S07 | In the browser | build | `packages/runtime/src/data/modules.ts` with a stand-in for tests. `pnpm test packages/runtime/test/modules` | opus, high | opus, high | Q60.28 |
| TBLK2S08 | One reading hook, and reading ahead | build | `useRows(source)`, columns as field types, `DataNeed`. `pnpm test packages/blocks`, `node tools/checks/frozen.mjs` | opus, high | opus, high | Q60.28, Q60.29 |
| TBLK2S09 | Attack cases | test | the two files and `viewCases`. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q60.30 |
| TBLK2S10 | Speed | test | `tools/perf/module-views.mjs`. `node tools/perf/module-views.mjs --gate` | sonnet, medium | opus, high | KB2 |
| TBLK2S11 | **Review of the change to permissions** | review | by an agent that did not see the work, as design section 5 says; findings with a failing test each | fable, high | none | Q60.20 to Q60.30 |
| TBLK2S12 | Repairs of the review | build | each finding at its cause. The tests of S11, `pnpm kpi:k1 --gate` | opus, high | opus, high | what S11 found |
| TBLK2S13 | Break it | harden | an agent that did not see the work: a role changed while paging, rows added and removed between pages, 200 kB params, equal sort values, every language's sorting. `pnpm test packages/server/test/module-views` | opus, high | opus, high | all |
| TBLK2S14 | Integration | integrate | all views through the real client; twins compared. `pnpm verify` | opus, medium | opus, high | all |
| TBLK2S15 | Acceptance | accept | `pnpm accept:run --only verify,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k3,kpi:k6 --strict`, KB2 | sonnet, medium | none | all |
| TBLK2S16 | Documents | docs | `docs/HOWTO.md` "Show a module's data in a block", `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md` | sonnet, medium | sonnet, medium | all |

Order: S01, S02; S03 to S06 may run two at a time; S07, S08; S09, S10; S11 to S16.
