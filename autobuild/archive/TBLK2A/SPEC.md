# Spec of track TBLK2: module views, a module's own data as a source for the blocks

Part 60, order 935. Design: `docs/design/part-60.md` (2 D1, D2, D5, D6, D16; 4.2, 4.3; 5; 9). Steps `TBLK2S01` to `TBLK2S16`. No migration; none is expected: the audit log has its index (last section, 4). Branch `claude/final-build-tblk2-f`. Needs: `TBLK1` (its S01 to S07 are in this branch; the rest comes from `main` before `TBLK2S14`).

Words: a *view* is a module view. Its *twin* is the procedure of today that answers the same data. *Kind* `rows` is a paged list, kind `one` is one row.

## Where the track starts

- `TBLK1` brought `defineView`, `defineModuleParts`, the catalogue with its check, `ModulesAccess`, the hooks that answer `unavailable`, `RuntimeApi.call`, the key `blocks.general`.
- `procedure(meta)` in `packages/api-contract/src/meta.ts`; `authorizeProcedure` in `packages/server/src/middleware/rpc.ts` checks session, stage, feature, grant and quota from the `meta`. Every procedure needs an isolation input in `packages/server/test/isolation-inputs/` and a row in the billing-stage matrix.
- `Expr` and `evaluate`: `@erp/records/expr`. Cursors: `packages/records/src/store/cursor.ts`. Field types: `packages/records/src/contract.ts` (`FIELD_TYPES`).
- Twins: `members.list` (members, invitations and seats), `people.list`, `config.resolved` (roles), `audit.list`, `inbox.leads.list`; staff: `tenants.list` and `plans.list` in `packages/server-admin/src/procedures`.
- Lists read by polling every 30 seconds while visible: `packages/runtime/src/data`.

## Requirements

- **Q60.20 The shape.** `viewProcedure(meta, spec)` in `packages/api-contract/src/meta.ts` and its staff twin, with input and output of design 4.2; scope and `effect: 'read'` are fixed; `params` has at most 128 kB. The router group is `views.<module>.<name>`; a test proves that names, procedures and specs are the same set. The output has the optional member `truncated`.
- **Q60.21 Filter, sort, cursor.** `packages/server/src/module-views/query.ts`: at most 20 conditions, depth 3, two sort columns, only marked columns that this person may see, else `VALIDATION` `unknown_column` with the same words for hidden, unknown and unmarked; `invalid_cursor` for another query's cursor. A hidden default sort is never applied, and nothing of a hidden column is in a cursor (last section, 17).
- **Q60.22 `sqlView`.** Keyset paging on the sort columns and the id, nulls placed the same way on every page; where no sort column can be null, in the index's own order and with a position the index can seek (last section, 2); every value a parameter, fragments only from code, `limit + 1` rows and no `count`. An optional `finish` adds to the rows of the page, in the same transaction, what is read by their ids.
- **Q60.23 `listView` and `oneView`.** At most 500 rows, filtered and sorted by `evaluate`; more than 500 is logged once per hour and answered with `truncated: true` beside `nextCursor: null`. A list without a sort of its own names the values that make its order, so that the cursor holds a place and not a number (last section, 19).
- **Q60.24 `recordView`.** The record type and the fields are a function of the request, since a company binds them itself. Ids, filter and hidden fields through the record store as the caller; joined data only for ids the store gave back; a hidden field is in `hidden` and in no row.
- **Q60.25 `can`.** A maker may say per row which operations of the module are possible now; names outside the module are an error when the server starts.
- **Q60.26 Staff makers.** `packages/server-admin/src/module-views/` with the staff permission in the `meta`; a customer's data is opened as its twin opens it and leaves the same audit row; a view leaves none where its twin leaves none.
- **Q60.27 First views.** `members.all`, `members.invitations`, `roles.all`, `people.all`, `members.seats`, `audit.entries`, `inbox.leads`; staff `tenants.all`, `plans.all`. Each gives what its twin gives to the same person, no more: the same rows and, for every column it has, the same value; a column it leaves out is named in the step's report. `people.all` answers a search or given ids with the twin's limits and no further page; a full list of the members is `members.all` (last section, 18).
- **Q60.28 In the browser.** `packages/runtime/src/data/modules.ts` (`view`, `useRows`, `useOne`): paging by `loadMore`, keys by tenant, view, params, filter, sort; read again like records; a view that is unknown, retired or not allowed is `null` and asks nothing. `useRows(source)` in `@erp/blocks` reads records or a view and gives one shape with columns as `FieldTypeKey`.
- **Q60.29 Ahead.** `DataNeed` has a second member `{ source: 'module', view, params?, … }`, started when a page is about to open.
- **Q60.30 Attack cases.** Every row of the table of design section 5 that names a view, for each view of this track, in `packages/server/test/isolation/part-60-views.test.ts` and `packages/permissions/test/matrix/part-60-views.test.ts`; a helper `viewCases(spec, …)` that every later view reuses.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KB2 speed | p95 at most 150 ms per page with 1,000,000 rows in one tenant, first and 1,000th page; with the 5,000-tenant data set and 25 readers p95 at most 250 ms; no `count` | `node tools/perf/module-views.mjs --gate` |
| KB3 isolation and permissions | 0 leaks; 100 % | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, each to its end |
| Same as the twin | at least 1,000 random people, filters and pages, counted and asserted by the test: 0 differences | `pnpm test packages/server/test/module-views/twins.test.ts` |
| KB4 cost | 0 requests more on a page without a view | `pnpm test packages/runtime/test/modules/cost.test.tsx`, `pnpm kpi:k6 --gate` |

## What changes for people using the app

Nothing yet: no page uses a view.

## Frozen clauses changed

`packages/blocks/test/contract/define.test.ts`: `DataNeed` with `source: 'module'` is allowed; needs of today stay. Additive; record line and review (TBLK2S08).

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
| TBLK2S03 | `sqlView`, with `audit.entries` | build | the maker, the view. `pnpm test packages/server/test/module-views/sql.test.ts` | opus, high | opus, high | Q60.22, Q60.27 |
| TBLK2S04 | `listView`, `oneView`, with the views of people | build | makers; `members.all`, `members.invitations`, `members.seats`, `roles.all`, `people.all`. `pnpm test packages/server/test/module-views/list.test.ts` | opus, high | opus, high | Q60.23, Q60.25, Q60.27 |
| TBLK2S05 | `recordView`, with `inbox.leads` | build | the maker and the view. `pnpm test packages/server/test/module-views/records.test.ts` | opus, high | opus, high | Q60.24, Q60.27 |
| TBLK2S06 | Staff makers, `tenants.all`, `plans.all` | build | `packages/server-admin/src/module-views/`, staff specs and catalogue. `pnpm test packages/server-admin/test/module-views`, `pnpm check:imports` | opus, high | opus, high | Q60.26, Q60.27 |
| TBLK2S07 | In the browser | build | `packages/runtime/src/data/modules.ts` with a stand-in for tests. `pnpm test packages/runtime/test/modules` | opus, high | opus, high | Q60.28 |
| TBLK2S08 | One reading hook, and reading ahead | build | `useRows(source)`, columns as field types, `DataNeed`. `pnpm test packages/blocks`, `node tools/checks/frozen.mjs` | opus, high | opus, high | Q60.28, Q60.29 |
| TBLK2S09 | Attack cases | test | the two files and `viewCases`. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q60.30 |
| TBLK2S10 | Speed | test | `tools/perf/module-views.mjs`. `node tools/perf/module-views.mjs --gate` | sonnet, medium | opus, high | KB2 |
| TBLK2S11 | **Review of the change to permissions** | review | by an agent that did not see the work, as design section 5 says; findings with a failing test each | fable, high | none | Q60.20 to Q60.30 |
| TBLK2S12 | Repairs of the review | build | each finding at its cause. The tests of S11, `pnpm kpi:k1 --gate` | opus, high | opus, high | what S11 found |
| TBLK2S13 | Break it | harden | an agent that did not see the work: a role changed while paging, rows added and removed between pages, 200 kB params, equal sort values, every language's sorting. `pnpm test packages/server/test/module-views` | opus, high | opus, high | all |
| TBLK2S14 | Integration, with TBLK1 from `main` | integrate | all views through the real client; twins compared. `pnpm verify` | opus, high | opus, high | all |
| TBLK2S15 | Acceptance | accept | `pnpm accept:run --only test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k3,kpi:k4,kpi:k6,kpi:k7 --strict`, KB2; `pnpm verify` is the shared whole run of S14 | sonnet, medium | none | all |
| TBLK2S16 | Documents | docs | `docs/HOWTO.md` "Show a module's data in a block", `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md` | sonnet, medium | opus, high | all |

Order: one after the other, S01 to S16. The plan, the checks of each step and which steps share a whole run: `autobuild/plan.json`.

## Corrections of this copy, from the code of 31 December 2026

The copy in `autobuild/specs/TBLK2/SPEC.md` is as it was planned. This one differs where the code does:

1. **The seats.** `limits.status` has no seats. `members.list` answers them (`seats { used, limit }`, `countSeats`), so it is the twin of `members.seats`: feature `core`, grant `manageMembers`.
2. **Cursors.** `decodeCursor` takes only a UUID as id, `afterSql` compares `r.id … ::uuid` ascending, and neither is exported. S02 exports them, with the check of the id and the order of the id as options; without the options every byte of today's cursors and statements stays. In `sqlView` the id runs in the direction of the last sort column, because only then the index `(tenant_id, at, id)` serves `at` descending. The rest of the order has to be the index's too: `nulls last` on a column that is never null, or `und-x-icu` put on `lower(name)`, make PostgreSQL 16 sort every row; and the position `(x is null or x < p or …)` is a filter that reads all rows before the page, where the row comparison `(at, id) < (…, …)` is an index condition (both tried on 16.16). So a column may be `notNull` or bring its own `order`, and S03 and S06 prove the plan by test.
3. **A page-level step in `sqlView`.** The staff names of `audit.entries` are looked up for the rows of a page. The makers of the design have no place for it: `finish(tx, rows)`.
4. **No migration.** `audit_log_v2_at_idx (tenant_id, at, id)` is there (migration `tenant/1121`). The old table `tenant.audit_log` has only its primary key; `audit.list` reads it so today, new databases write v2 (`tenant/1120`), and `pnpm db:logs` moves the others. The number 6000 stays free.
5. **The audit log's names.** Table names of the log may stand only in `packages/db/src/logs.ts` (check `log-tables`): the view's source and the condition `hiddenFromTenant` come from there.
6. **`detail` of the audit log is no column.** No field type holds free JSON, and the answer of `audit.list` masks it per person. The view leaves it out; so it can be neither filtered nor sorted. The track that shows the log (`TUI02`) decides whether a text of it is added.
7. **`recordView`.** The lead's type and fields are the company's own binding (`boundInbox`), so `type` and `fields` are functions of the request. `unreadCount` and `lastInboundAt` are joined and can be neither filtered nor sorted; the twin's `unreadOnly` is left out, because it pages over another table.
8. **Text order.** The record store sorts text with `und-x-icu`; `evaluate` compares with JavaScript's `<`. `listView` sorts text with `Intl.Collator('en')`, whose order is the root one, and filters with `evaluate` as it is. `'und'` is no language to Node: it takes that of the process (`en-US` here, `sv-SE` with a Swedish environment).
9. **Names that `Expr` knows without being told** (`id`, `createdAt`, `ownerId`, …) are refused in a view's filter unless the view has a filterable column of that name.
10. **Staff.** `AdminMeta` has no `effect`; S06 adds it as an optional member that only staff views set, so that no staff procedure of today changes. A staff procedure that is not in `READ_ONLY_PROCEDURES` (`packages/server-admin/src/audit.ts`) leaves an audit row: the two views are added there, as their twins are. The rows of `plans.all` have the plan's key as id, and no `version`: a plan's version is a text, and the row's is a number.
11. **No total.** `tenants.list` answers a `count(*)`; the view does not.
12. **Dependencies.** `@erp/module-registry` is added to `packages/api-contract` (S01), `packages/server` and `packages/server-admin` (S01, S06) and `packages/runtime` (S07). `.dependency-cruiser.cjs` allows it already.
13. **Two more places for each view of the tenant's API**: a row for the assistant in `packages/server/src/assistant/rules/views.ts` (check `assistant-actions`), of the class of its twin; and the hand list of reads in `packages/server/test/billing-stage/matrix.test.ts`, which S01 fills from the specs.
14. **`ModulesAccess`** has every member required. Until `TBLK3` and `TBLK4` the runtime's `operation` and `settings` answer null, `run` answers `unavailable`, and `settingsHref` answers null.
15. **Roles in a list.** No field type holds a list of role ids (`multiChoice` wants its options in the spec), so `roles` of the two views of people is one text with the roles' names, neither sortable nor filterable.
16. **`TBLK1` is not in `main`.** Nothing of S01 to S13 needs what is missing (its S08 to S10). It is taken in at the latest before S14.
17. **A hidden default sort.** The order and the cursor, which anybody can read, would tell of a column this person may not see. It is not applied: the order is the id's alone. `inbox.leads` refuses instead when the company hides `lastMessageAt`, because its twin does. By name that person gets the leads, without `lastInboundAt` and without `unreadCount`: the twin, which gives them no list, is the only procedure that tells the count (`hiddenWith`). An attack case for every view with a default sort (S09).
18. **`people.all` is no list of everybody.** `people.list` answers at most 20 people to a text, or up to 100 given ids. A view with pages would give every member every name. So it takes `query` and `ids` as params, keeps the twin's limits, and `nextCursor` is null. A full list of the members is `members.all`, with the grant `manageMembers`.
19. **Order without a sortable column.** `members.invitations`, `roles.all` and `plans.all` keep the order of their twins: by `createdAt` descending, by `key`, by the plan's `sort`. The maker gets these values from `order(row)`, and the cursor carries them with the id, so a row that is removed while somebody pages loses no other.
20. **KB2 and K3 share `erp_perf`.** The tool makes the parts of the past 24 months before the million rows, and removes the 5,000 customers when it ends.
