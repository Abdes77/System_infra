# Spec of track T15D: document foundations

Part 15 of `docs/plan/BUILD_ORDER.md`, work group L2 of `docs/plan/ROADMAP.md`: the guarantee
"a posted document never changes". The design is `docs/design/part-15.md` (D2 to D10, sections
3.2, 3.5, 4.4, 5, 6, 8, 9, 10 "Typed and document tables"); it holds the exact names and this
spec points at them. Step ids are `T15DS01` to `T15DS14` (renumbered at planning). Migrations: tenant
`1510_documents_guards.sql`, `1511_period_locks.sql`, `1512_invoicing_tables.sql`,
`1513_document_renders.sql`. No online step. Branch `claude/final-build-t15d`. Needs: T14N
(numbering per entity and fiscal year), which brings T07D, T14F, T14E and T03.

Words: a *typed table* holds one record type in columns (records.md §1.5). A *document table*
is a typed table whose rows are drafts, then posted, then possibly reversed. A *line table*
belongs to a document table through a parent column. A *system column* is written only by
platform code; an *operational column* is a system column that may still change after posting.
A *period lock* is the last locked day per legal entity and area.

## Where the track starts

- The record store (`packages/records/src/store/`) with T03's order inside `create` and
  `update`, `claimCommand`, history rows, `storeFile` with a free `kind`, `tenant.file_objects`,
  `records.number.fill`; T07D's `dropComputed`, `nextPatternNumber(tx, field, row)`,
  `record_counter_scopes`, `writeComputed` in `@erp/records/system`; T14N's `{FY}`, `{ENTITY}`,
  `perFieldId` on a `legalEntity` field and `money.numbering.setNext` in
  `packages/server/src/money/numbering.ts`; T14E's `lockEntityCurrency` and `fiscalYearOf`
  (`@erp/money`); T01B's `maintainIndex`; T02B's `tableOf` (a `table` type is read from its own
  table in both layouts). The planner compares these names with the merged code; where a name
  differs, the merged name is used and the behaviour of the design stays.
- `schemaIssues` (`packages/records/src/model/schema.ts`) checks only the table's name pattern
  today; `stackIssues` runs it at publish (configuration.md §4.2, §4.5).
- `rt_sample` is the only typed table (records.md §1.2) and the frozen sample schema uses it.
- `tenant_fn.protect`, the grants pattern and `client-role.extras.json` (`docs/HOWTO.md`, "Add a
  migration").
- Checks other tracks added: a K1 case per job (T02A), K2's matrix folder (T03), `effect` on
  procedures (T01A). After merging `main`, satisfy what they ask (rule 10).

## Requirements

- **Q15.40 Guards.** `1510_documents_guards.sql` with `tenant_fn.period_open`,
  `tenant_fn.document_guard`, `tenant_fn.document_line_guard`, `tenant_fn.period_guard` and every
  rule and error code of design 3.2; the setting `erp.document_write`; deletes refused for
  `erp_client` and `erp_admin` and allowed for the purge function's owner.
- **Q15.41 Period locks table and invoice tables.** `1511_period_locks.sql` and
  `1512_invoicing_tables.sql` exactly as design 3.2 (columns, checks, money pairs, indexes, unique
  number key, `revoke delete`, triggers with their argument lists); Drizzle descriptions,
  factories, extras lines.
- **Q15.42 The registry.** `packages/records/src/model/typed-tables.ts` and `typed-tables/sample.ts`,
  `typed-tables/invoicing.ts` with the exports of design 4.4; `rt_sample` registered as it is; the
  three invoice tables registered with `mapAll`, their system and operational columns as the
  migration's trigger arguments (one test compares them).
- **Q15.43 The schema rule.** `schemaIssues` refuses, with the existing codes, what design D3 and
  4.4 list; records.md §1.5 and §3.2 get the wording of design section 6 with record lines; the
  frozen storage-layout test passes (or is changed with consent as design section 6 says).
- **Q15.44 Store writes.** `dropSystem` after `dropComputed`; `ForbiddenError` for the three writes on
  a system-row type; `document_posted` for writes to a posted document or a line of one; database
  refusals mapped to `ValidationError` (`document_posted`, `period_locked`, `system_column`,
  `document_parent`); records.md §6.8 to §6.10 with a record line; the same behaviour under the
  system policy; both storage settings of the rest of the store unchanged (`pnpm test:legacy` if
  T02B provides it).
- **Q15.45 System writes.** `packages/records/src/store/documents.ts` exported from
  `@erp/records/system`: `lockDocument`, `readChildren`, `writeSystemColumns`, `insertSystemRows`,
  `replaceSystemRows`, `takePostingNumber` with the signatures and rules of design 4.4 (history row,
  index entries, search index, setting on and off around their statements).
- **Q15.46 Numbers at posting.** `autoNumber.at` in the field body, `FieldDef` and configuration.md
  §2.3 and records.md §3.1 (record lines); `invalid_setting` outside a system field of a document
  table; `create` and `records.number.fill` skip such a field; `takePostingNumber`; the `gap_free`
  rule in T14N's `raiseCounter` (design D8).
- **Q15.47 Period locks.** `packages/server/src/finance/periods.ts` (`fiscalPeriodOf`, `periodLocks`,
  `assertPeriodOpen`, `lockPeriod`, `reopenPeriod`) and the procedures `finance.periods.list`,
  `.lock`, `.reopen` of design 4.4 in the `finance` group (created by T15K if merged, else by this
  track; the other track adds its lines); feature key `finance.periods`, in no plan.
- **Q15.48 Stored files.** `1513_document_renders.sql`; `packages/server/src/finance/renders.ts`
  (`storeDocumentFile`, `documentRenders`, `renderDownloadAllowed`) as design D10 and 4.4.
- **Q15.49 Periods page.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: `apps/client/src/views/settings/periods.tsx` at `/settings/periods`,
  lazily loaded, in the menu with the feature and `customize`; catalog namespace `finance`;
  passes the accessibility scan.
- **Q15.50 Existing configuration.** `tools/documents/typed-check.mjs` lists every tenant whose
  published configuration has a `table` type the registry refuses; run on the local seed it lists
  none (design 3.5).
- **Q15.51 Isolation and permissions.** K1 cases 4 to 7 and K2 cases 1 (this track's procedures),
  2 and 3 of design section 5; tenancy.md §1.4 with a record line; reviewer items 2 to 5 examined
  by an agent that did not see the work.
- **Q15.52 Documents.** `docs/ARCHITECTURE.md` (documents, guards, registry, period locks, stored
  files), `docs/HOWTO.md` ("Add a document table": the recipe of design section 10),
  `docs/THREAT_MODEL.md` (the setting is a guard against mistakes, not against SQL as the client
  role), `docs/RUNBOOK.md` (reopening a period), `docs/HUMAN_TODO.md` (the write-once retention
  line of design section 8), `docs/contracts/*.md` as changed, `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KD1 posted rows | 100 % of attack statements refused as the client role | `pnpm test packages/db/test/documents/guards.test.ts` |
| KD2 gap-free numbers | 200 parallel postings in one scope, 20 failing: 180 consecutive numbers, no gap, no duplicate | `pnpm test packages/records/test/documents/numbers.test.ts` |
| K1 isolation leaks | 0; five tables, three procedures covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K3 list speed | not worse than at the start | `pnpm kpi:k3` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |
| KA browser suite | 100 % pass (existing files; no new screen, owner 9 December 2026) | `pnpm test:e2e` |

## What changes for people using the app

At the release: nothing. The tables are empty and no template uses them yet. With
`finance.periods` on, an admin finds Periods under Settings, locks a company's months and can
reopen one with a reason. Everything else of this track is used by invoices (T15I).

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/records.md` | §1.2 (half a sentence), §1.5, §3.2 | T15DS04 |
| `docs/contracts/configuration.md` | §4.2 (one rule on entries: only a template brings such a type) | T15DS04 |
| `docs/contracts/records.md` | §6.8, §6.9, §6.10 | T15DS06 |
| `docs/contracts/records.md` | §6.15 (one sentence) | T15DS07 |
| `docs/contracts/records.md` §3.1, §3.2, §6.8; `docs/contracts/configuration.md` §2.3 | `autoNumber.at` | T15DS09 |
| `docs/contracts/tenancy.md` | §1.4 | T15DS01 (`period_locks`), T15DS02 (the other four tables) |
| `packages/config/test/contract/format.test.ts`, `packages/server-admin/test/contract/templates.test.ts` | the table name of one `storage_changed` case each | T15DS04 |

Each with a `- CONTRACT` line and the review report of its step naming the file. If
`packages/records/test/contract/storage-layout.test.ts` has a case naming another table than
`rt_sample` and expecting no issue, T15DS04 changes that case under the owner's standing consent
with its own record line and independent review, and says so in its report. (Checked at planning: it has
none; the two files of the last row have one each.)

## Corrections at planning (23 December 2026)

Compared with the code of this branch and of `origin/claude/final-build-t14n` (9e3ecdf78). Requirements are unchanged; where a name differs, the merged one is used.

1. **No callable `tenant_fn.period_open`.** The app roles may not execute anything in `tenant_fn` (tenancy.md §1.5), so an invoker trigger cannot call it, and `security definer` would hide the app role in `current_user`. The rule stands inline in `document_guard` and `period_guard`; the application's side is `assertPeriodOpen`; one table of cases tests both. Parts 16 to 18 name `period_open`: told to the chain session.
2. **Form of the functions:** `set search_path = pg_catalog, pg_temp` with every type and table qualified (docs/HOWTO.md), not `pg_catalog, tenant`.
3. **Passes:** `erp_migrator` passes every guard (purge, restore and migrations run as it). A row whose `tenant_id` is not the current tenant is left to row security, which must answer 42501 in the frozen isolation tests.
4. **An insert is always a draft**, with the setting too.
5. **Posting and locking a period could pass each other** in the design. Both now take the legal entity's row first (posting `for key share`, locking `for update`) and read the locks in a later statement.
6. **`storeFile` cannot store a document:** it takes small images only and commits on its own. `storeDocumentFile` writes the object, its `tenant.file_objects` row (kind `document`) and the render row in one `commitChange`. Object keys are `t/<tenant>/<file>`: there is no prefix `documents/`, so the owner's retention line asks for a bucket of its own.
7. **`renderDownloadAllowed`** checks reading the document and every used field. The action `export` does not exist yet (track T12D); T15S adds it.
8. **`nextPatternNumber`** is in `packages/records/src/store/numbering.ts` and takes `perType` in its row (T14NS01): `takePostingNumber` must set it. `writeComputed` is exported from the root of `@erp/records`, not from `@erp/records/system`.
9. **`writeSystemColumns`** has an option `fillEmpty` (correction 17). **`replaceSystemRows`** gets a last argument `keyOf(row)`: no column holds the key.
10. **Background writes** (delete rules, stored formulas, the number fill) meet the guards too. They leave a posted document and its lines as they are, in the query already, and end (T15DS07, T15DS09).
11. **New tables need a restore kind** (`TENANT_TABLES`, docs/design/part-38.md): `guard` for the three invoice tables and `document_renders`, `keep` for `period_locks`. `RETAINED_ON_DELETION` (T11F) is not in the code: told to the chain session.
12. **Two frozen tests** use a table name that is no typed table (last row of the table "Frozen clauses changed").
13. A system field with a formula (`computed`, `defaultValue`) is refused as `invalid_column`, beyond D3, because the store would drop its value.
14. **Reviews are on Opus at `high`, and a Fable look is owed.** `autobuild/COORDINATION.md` section 13 asks for Fable on a change to isolation or permissions; the start order of this session puts every review on Opus (`autobuild/CHAIN_C.md` difference 4). So T15DS11 writes **one** row for the track in `autobuild/FABLE_OWED.md` with the steps and commits a Fable review must still read. The gate runs no full `pnpm verify`; the builder does (`autobuild/CHAIN_C.md` difference 8). A repair of an applied migration is a new file `1514_documents_repair.sql`.
15. **Only a template brings a type on a table with `mapAll`.** `schemaIssues` sees no layers, so a tenant without the invoice template could add its own sound type on `rt_invoice`. The rule stands in `entryIssues` (`invalid_storage`). The parent field of a line type must be a `reference` to the document's type with `onDelete: 'cascade'` (`invalid_column`); else deleting a draft would empty a field the guard keeps.
16. **One lock order everywhere: the document, then its lines, then the company, then the counter.** The store's create, update and remove on a line, the background writes and the system writes all take the document first. The store of today locks the line first; beside a posting that is a deadlock. A change that writes several documents (a credit note and the credited invoice) locks all of them first, in id order, as the recalculation of a page does. The final lock of a line carries the caller's read rule again.
17. **`fillEmpty`, the narrow exception to design 4.4.** A posting fills empty `buyer_*`, `due_date` and `currency` on the header and an empty `tax_code` on a line (design 4.6 step 3, D16). With `fillEmpty: true`, `writeSystemColumns` takes user fields of a draft, or of a line whose document still is one, in the same statement and history row. It refuses to overwrite a field that has a value, and never takes the document's date, its company or a line's parent. Without the option every user field is refused.
18. **Formulas on document and line tables.** `stored: true` is refused (`invalid_setting`): its job would write after posting. A formula that reads an operational field of its own record, or on a document table `updated_at` or `updated_by`, is computed when read. Every other formula of the record itself is stored by the system writes at posting and nothing it reads changes later. A formula added or changed later reaches drafts only.
19. **`at: 'post'` both ways.** It is refused outside the system field `number` of a document table, and `autoNumber` without it is refused on a system field. A number that already exists is `number_taken` (the unique index `<table>_number_key`). The counter goes by the document's own company (or by none) and its own date only (`invalid_setting`): these never change after posting, so a document stays in the scope that numbered it.
20. **`optional` columns.** A column added to a registered table after its first release is `optional` in the registry: a tenant pinned to an older template version must still publish.
21. **`storeDocumentFile` refuses a draft** (`not_posted`, one answer with an unknown document), through `documentStatus` of `@erp/records` (T15DS04). `renderDownloadAllowed` takes the caller's effective `TypePolicy`: a record answered by the store does not tell a hidden field from an empty one.
22. **`id_taken` comes from the primary key only.** `tenant.records_v2` is partitioned, so PostgreSQL names the index of the part (`records_v2_p07_pkey`).
23. **`assertPeriodOpen` takes the company row itself** (`for key share`, before it reads the locks). It works when no row of `period_locks` exists, and postings of one company do not wait for each other there. Two first postings of a company wait for each other in `lockEntityCurrency`, once.
24. **`tenant_fn.restore_swap`** (migration 3810) inserts as `erp_migrator` with triggers on. The guards let the owner role pass on insert, update and delete; T15DS01 and T15DS02 prove it with posted documents, their lines, a render and a locked month.
25. **`gap_free` is judged by the documents** (design D8 says "a scope that already issued a number"). A raise is free while no posted or reversed document stands in the scope. Later it may only skip numbers that a document already carries: so a changed pattern that prints used numbers never leaves a company unable to post, and no raise opens a gap (T15DS12).
26. **A value the database refuses** (checks named `<table>_<column>_check` in 1512) is a `ValidationError` at its field, `unknown_option` or `invalid_format`, not an internal error (T15DS02, T15DS06).

## Out of scope

- Posting, tax, credit notes, payments, template content, blocks (T15I); rendering and sending
  (T15S).
- A fiscal period table; fiscal calendars other than twelve months.
- Ledger areas other than naming them (parts 16 to 18 use them).

## Decisions taken by default

- Documents are records in typed tables, guarded by triggers (design D2, D5).
- The registry is code; tenants cannot point a type at a typed table (design D3).
- Numbers at posting through T07D's counters (design D8); period locks as a date (design D9).
- The first stored file of a kind is the only one (design D10).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T15DS11, T15DS12 | Client `/settings/periods`, lazy, menu with the feature and `customize`: periods with lock and reopen with a reason; namespace `finance`; `e2e/finance-periods.spec.ts`; accessibility scan | `finance.periods.list` and the lock and reopen procedures of `finance.periods` |

Step ids were renumbered when the screens were taken out and again at planning; the design may still name old ones.

## Step outline

The plan is `autobuild/plan.json`; the briefs are `autobuild/steps/T15DS01.md` to `T15DS14.md`. Every review is on Opus at `high` by an agent that did not see the work (T15DS13 has none: commands judge it). "Needs" is the open need of another track; the track session merges it (`autobuild/PLAN_REVIEW.md`).

| Step | Title | Kind | Build | Needs | After | Covers | Old steps |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T15DS01 | Database guards and the period-lock table (1510, 1511) | build | opus, high | nothing open | | Q15.40, Q15.41 | 01, part of 02 |
| T15DS02 | Invoice tables and `document_renders`, guarded; KD1 (1512, 1513) | build | opus, high | nothing open | 01 | Q15.40, Q15.41, Q15.48 | 02, part of 08 |
| T15DS03 | Period locks: `periods.ts`, `finance.periods.*` | build | opus, high | nothing open | 02 | Q15.47 | 07 |
| T15DS04 | Registry, schema and layer rules, check of existing configuration | build | opus, high | nothing open | 02 | Q15.42, Q15.43, Q15.50 | 03, 11 |
| T15DS05 | Stored files: `renders.ts` | build | sonnet, medium | nothing open | 04 | Q15.48 | 08 |
| T15DS06 | Store writes | build | opus, high | T14F/T14NS01 merged | 04 | Q15.44 | part of 04 |
| T15DS07 | Background writes: delete rules, stored formulas | build | opus, high | T14F/T14NS01 merged | 06 | Q15.44 | part of 04 |
| T15DS08 | System writes: `documents.ts` | build | opus, high | T14F/T14NS01 merged | 07 | Q15.45 | 05 |
| T15DS09 | Numbers at posting; KD2 | build | opus, high | T14F/T14NS01 merged | 08 | Q15.46 | part of 06 |
| T15DS10 | K1 cases 4 to 7, K2 cases 1 to 3 | test | opus, high | T14F/T14NS01 merged | 03, 05, 09 | Q15.51 | 09, 10 |
| T15DS11 | Whole flow, repairs, threat model | harden | opus, high | T14F/T14NS01 merged | 10 | Q15.40 to Q15.48, Q15.50 to Q15.52 | 12, 13, 15 |
| T15DS12 | The `gap_free` rule in `raiseCounter` | build | opus, high | T14NS02 merged | 11 | Q15.46 | part of 06 |
| T15DS13 | Acceptance: KD1, KD2, K1 to K7, KA | accept | sonnet, medium | T14NS02 merged | all | Q15.40 to Q15.51 | 14, 16 |
| T15DS14 | Documents | docs | sonnet, medium | T14NS02 merged | 13 | Q15.52 | 17 |
