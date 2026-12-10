# Spec of track T15D: document foundations

Part 15 of `docs/plan/BUILD_ORDER.md`, work group L2 of `docs/plan/ROADMAP.md`: the guarantee
"a posted document never changes". The design is `docs/design/part-15.md` (D2 to D10, sections
3.2, 3.5, 4.4, 5, 6, 8, 9, 10 "Typed and document tables"); it holds the exact names and this
spec points at them. Step ids are `T15DS01` to `T15DS17`. Migrations: tenant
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
| `docs/contracts/records.md` | §1.5, §3.2 | T15DS03 |
| `docs/contracts/records.md` | §6.8, §6.9, §6.10 | T15DS04 |
| `docs/contracts/records.md` §3.1; `docs/contracts/configuration.md` §2.3 | `autoNumber.at` | T15DS06 |
| `docs/contracts/tenancy.md` | §1.4 | T15DS02 |

Each with a `- CONTRACT` line and the review report of its step naming the file. If
`packages/records/test/contract/storage-layout.test.ts` has a case naming another table than
`rt_sample` and expecting no issue, T15DS03 changes that case under the owner's standing consent
with its own record line and Fable review, and says so in its report.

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

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T15DS13 → T15DS11, T15DS14 → T15DS12, T15DS15 → T15DS13, T15DS16 → T15DS14, T15DS17 → T15DS15, T15DS18 → T15DS16, T15DS19 → T15DS17; removed: T15DS11, T15DS12.

## Step outline

Tier and effort are suggestions. T15DS01 to T15DS06, T15DS09 and T15DS10 change what the database
or the store allows (tenant isolation and permissions); their review is by Fable at `high`, an
agent that did not see the work. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T15DS01 | Guard functions | build | `1510_documents_guards.sql`; unit tests of each function on a scratch table made by the test. Proven by `pnpm db:migrate`, `pnpm test packages/db/test/documents` | opus, high | fable, high | Q15.40 |
| T15DS02 | Tables | build | `1511`, `1512`, Drizzle, factories, extras; tenancy.md §1.4 with its record line; `guards.test.ts` on the real tables (KD1). Proven by `pnpm db:migrate`, `pnpm test packages/db/test/documents` | opus, high | fable, high | Q15.41, Q15.40 |
| T15DS03 | Registry and schema rule | build | `typed-tables.ts` and its two files; the rule in `schemaIssues`; records.md §1.5, §3.2 with record lines; tests; the trigger-argument comparison test. Proven by `pnpm test packages/records`, `pnpm test:contract` | opus, high | fable, high | Q15.42, Q15.43 |
| T15DS04 | Store writes | build | `dropSystem`, the system-row refusal, `document_posted`, the error mapping; records.md §6.8 to §6.10 with a record line; tests on both storage settings. Proven by `pnpm test packages/records`, `pnpm test:contract`, `pnpm test:contract:indexed` | opus, high | fable, high | Q15.44 |
| T15DS05 | System writes | build | `documents.ts` and its export; tests (history row, index entry, setting reset, inside one transaction). Proven by `pnpm test packages/records/test/documents` | opus, high | fable, high | Q15.45 |
| T15DS06 | Numbers at posting | build | `autoNumber.at`, the skip in create and fill, `takePostingNumber`, the `gap_free` rule; records.md §3.1 and configuration.md §2.3 with record lines; `numbers.test.ts` (KD2). Proven by the test, `pnpm test:contract` | opus, high | fable, high | Q15.46 |
| T15DS07 | Period locks | build | `finance/periods.ts`, the three procedures (contract, schemas, handlers), the feature key; `periods.test.ts`. Proven by `pnpm test packages/server/test/finance/periods.test.ts` | opus, high | opus, high | Q15.47 |
| T15DS08 | Stored files | build | `1513`, factory, extras, tenancy.md §1.4 line extended; `finance/renders.ts`; `renders.test.ts`. Proven by the test, `pnpm db:migrate` | opus, high | opus, high | Q15.48 |
| T15DS09 | Isolation cases | test | K1 cases 4 to 7 with their inputs. Proven by `pnpm kpi:k1 --gate` | opus, high | fable, high | Q15.51 |
| T15DS10 | Permission matrix | test | K2 cases 1 to 3 for this track. Proven by `pnpm kpi:k2 --gate` | opus, high | fable, high | Q15.51 |
| T15DS11 | Existing configuration check | build | `tools/documents/typed-check.mjs` and its test. Proven by running it on the local seed | sonnet, medium | opus, medium | Q15.50 |
| T15DS12 | Integration | integrate | A scratch document of the invoice type in a test tenant: draft, lines, a system write, a number at posting, the period lock refusing, the posted row refusing a change, a stored file. Proven by `pnpm test packages/server/test/finance/documents-flow.test.ts` | opus, high | opus, high | all |
| T15DS13 | Harden | harden | Repairs the reviews left open. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/checks/frozen.mjs --reviewed` | opus, high | opus, high | Q15.40 to Q15.51 |
| T15DS14 | Speed and upgrade | test | `pnpm kpi:k3` against the start, `pnpm kpi:k4 --gate`; results in the report | sonnet, medium | none | Q15.44 |
| T15DS15 | Threat model | docs | The `docs/THREAT_MODEL.md` lines of Q15.52 checked by a reviewer against the guards. Proven by `pnpm verify` | sonnet, high | opus, high | Q15.52 |
| T15DS16 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6 --strict`; KD1, KD2 in the report; `node tools/accept/run.mjs --floor` | sonnet, medium | none | all |
| T15DS17 | Documents | docs | The other lines of Q15.52. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q15.52 |

Order: T15DS01, then T15DS02; T15DS03 after T15DS02; T15DS04 after T15DS03; T15DS05 after
T15DS04; T15DS06 after T15DS05; T15DS07 and T15DS08 after T15DS02 (independent of the store
steps); T15DS09 and T15DS10 after T15DS08 and T15DS06; T15DS11 after T15DS03; T15DS12 after all of these; then T15DS13 to T15DS17 in order.
