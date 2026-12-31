# Design of part 18: accounting

Part 18 of `docs/plan/BUILD_ORDER.md`, work group M5 (accounting and general ledger) of
`docs/plan/ROADMAP.md`. Requirement ids are `Q18.<n>`. Migrations use the numbers `1800` to
`1899`; there is no online step. Written 8 December 2026 against `main` (the MVP and track T00)
and the designs of parts 0, 2, 3, 8, 10, 12, 14 and 15. The part is cut into eight tracks; each
has its own spec under `autobuild/specs/<track id>/SPEC.md`.

| Track | What it builds | Needs | Steps | Numbers | Spec |
| --- | --- | --- | ---: | --- | --- |
| T18P | The package `@erp/ledger`: account kinds, roles and report lines, two starter charts, entry checks, the posting rules of invoices and payments, the arithmetic of balances and statements, Swedish VAT boxes and the EC sales list, the SIE 4 writer and reader | none | 13 | none | `autobuild/archive/T18P/SPEC.md` |
| T18L | The ledger core: accounts, journal entries and lines as typed tables guarded by the database, posting with gap-free numbers, reversal, balances kept by the database, ledger settings, the entry blocks and the template content | T15D, T12D, T18P | 27 | tenant `1800` to `1803` | `autobuild/specs/T18L/SPEC.md` |
| T18A | Automatic posting: invoices, credit notes, payments and voided payments become ledger entries; tax accounts; the list of unposted documents | T18L, T15I | 18 | tenant `1810`, `1811` | `autobuild/specs/T18A/SPEC.md` |
| T18R | Financial reports: trial balance, balance sheet, income statement, account statement, journal | T18L | 15 | none | `autobuild/specs/T18R/SPEC.md` |
| T18V | The VAT report (Swedish return boxes) and the EC sales list | T18L, T15K | 11 | none | `autobuild/specs/T18V/SPEC.md` |
| T18S | SIE 4 export of a fiscal year, and import of a chart and opening balances | T18L | 12 | tenant `1830` | `autobuild/specs/T18S/SPEC.md` |
| T18W | Journal entries in workflows: the step `ledger.post` and an approval workflow | T18L, T08E | 6 | none | `autobuild/specs/T18W/SPEC.md` |
| T18X | Ledger reports exported to PDF and spreadsheet through report exports | T18R, T18V, T10B | 6 | none | `autobuild/specs/T18X/SPEC.md` |

Words used below. The **general ledger** (the ledger) is the set of all posted journal entries
of a legal entity. A **journal entry** (an entry; Swedish *verifikation*) is a dated document
with at least two **lines**; each line names an **account** and a **debit** or a **credit**
amount; the debits equal the credits. The **chart of accounts** (the chart) is the list of
accounts. An account's **kind** is one of asset, liability, equity, income, expense; its
**report line** says where it appears in the balance sheet or the income statement. A **balance**
is debit minus credit. An **account role** is a named purpose ("receivables", "bank", "output VAT
25 %") that settings map to one account, so posting rules never name account numbers. A
**source** is a document of another module (an invoice, a payment, later a stock movement or a
purchase invoice) from which an entry is made automatically. **SIE 4** is the Swedish standard
text file for moving a ledger between accounting programs. A **full ledger reader** is a person
whose role reads every account and every line of the ledger, with no row condition and no hidden
amount (D9). Other words (typed table, document table, system column, posting, period lock, tax
code, tax category) are those of `docs/design/part-15.md`.

## 1. What this part delivers

A tenant's admin switches accounting on, installs a starter chart (Swedish, following the BAS
numbering, or a generic one) with one click and maps the account roles. Accountants write
journal entries as drafts, line by line, and post them: posting checks that the entry balances,
that every account is live and that the period is open, takes the next number of a gap-free
series per legal entity and fiscal year (`JE-FY2027-000001`), and makes the entry unchangeable.
The database itself refuses an unbalanced entry, any later change, any deletion and any posting
into a locked period, and keeps the balance of every account per month in the same
transaction. A posted entry is corrected only by a reversing entry. Posted invoices, credit
notes, payments and voided payments become ledger entries within seconds, with exchange
differences booked; documents that could not be posted (an account missing, a locked period, no
exchange rate) wait in a list with a retry. Reports show the trial balance, the balance sheet,
the income statement (also per cost centre or project), the statement of any account and the
journal; they answer from the monthly balances for full ledger readers and through the person's
own permissions for everyone else. The VAT report fills the boxes of the Swedish VAT return and
the EC sales list. A fiscal year exports as an SIE 4 file, and a chart with opening balances is
imported from one. A workflow can send an entry for approval before it is posted, and the
reports export to PDF and spreadsheet. Everything visible is behind feature keys that start off;
template content reaches a tenant only when staff apply the upgrade.

What stays out:

- Filing anything (VAT return, EC sales list, annual report, income tax return): decision 024
  keeps filing out of scope; this part prepares the figures and the SIE file.
- Bank statements and reconciliation (camt.053 import, matching): a later module.
- Fixed-asset registers and depreciation runs, accruals, budgets, consolidation of several
  entities, revaluation of open foreign-currency items at period end, closing entries (D8):
  manual entries do these today.
- Charts per legal entity (D3), more than one number series per entity (D6), dimensions beyond
  cost centre and project.
- Purchase-side VAT boxes 20 to 24, 30 to 32, 50 and 60 to 62: part 17 adds them with purchase
  invoices (section 10).
- SIE import of historic journal entries (`#VER`), SIE types 1 to 3 export, SAF-T.
- Webhooks for ledger events (T09E's registry): a later small change.

## 2. Design decisions

### Tracks

**D1. Eight tracks.** The work splits by what each piece needs.

- T18P is pure code with no workspace import and no tenant data: account kinds, starter charts,
  the posting rules as functions from figures to lines, the arithmetic of reports, VAT boxes and
  the SIE format. It needs nothing and starts today.
- T18L is the guarantee "a posted entry balances and never changes" and the ledger itself. It
  needs T15D (the registry of typed tables, `document_guard`, `document_line_guard`, system
  writes, numbers at posting, `tenant.period_locks`; T15D brings part 14 and T07D through
  T14N), T12D (the named action `post`) and T18P. It does not need invoices (T15I) or tax setup
  (T15K): manual entries need neither, and the tax-account mapping moves to T18A. So T18L runs
  beside T15I.
- T18A turns documents of part 15 into entries: it needs T18L and T15I (posted invoices, tax
  rows, payments, their events; T15I brings T15K).
- T18R reads the ledger only: T18L.
- T18V reads ledger lines by tax code and the tax codes' categories: T18L and T15K. It reads no
  invoice table, so it does not need T15I (D17).
- T18S writes and reads SIE files from the ledger: T18L (files through T03, which T15D brings).
- T18W needs T18L and T08E (step runners). T18X needs T18R, T18V and T10B (report exports).

Rejected: one track of 26 steps (`autobuild/tracks.json`): it would wait for T15I, T08E and T10B
and then run about a hundred steps in a row. Rejected: the reports inside T18L: they share no
file with posting except the hook member and would make T18L forty steps long.

Files where two tracks of this part add lines (T18P is the only track that can run before T18L
and shares no file with the others except the two check files):

| File | Tracks | What each adds |
| --- | --- | --- |
| `tools/checks/layout.mjs`, `.dependency-cruiser.cjs` | T18P | the package `ledger`, its allowed importers |
| `packages/config/src/features.ts` | T18L, T18A, T18R, T18V, T18S, T18W | `ledger.core`; `ledger.autopost`; `ledger.reports`; `ledger.vat`; `ledger.sie`; `ledger.workflows` |
| `packages/api-contract/src/contract/ledger.ts` | T18L creates; T18A, T18R, T18V, T18S add one import and one member each | the `ledger` group, composed from one file per track (`ledger-autopost.ts`, `ledger-reports.ts`, `ledger-vat.ts`, `ledger-sie.ts`) |
| `packages/server/src/procedures/ledger.ts` | same | handlers, composed the same way |
| `packages/api-contract/src/contract/index.ts`, `packages/server/src/procedures/index.ts` | T18L | the group `ledger` |
| `packages/db/src/schema/tenant.ts`, `packages/db/test/tenant-rows.ts`, `packages/db/test/client-role.extras.json` | T18L, T18A, T18S | their tables |
| `packages/server/test/isolation-inputs/ledger.ts`, `packages/server/test/isolation/part-18.test.ts`, `packages/permissions/test/matrix/part-18.test.ts` | all but T18P and T18X | their cases of section 5 |
| `templates/crm/objects/ledger_pages.json`, `navigation.json`, `roles.json` | T18L creates the pages file; T18A, T18R, T18V, T18S add pages or one block node each | pages, navigation lines, role rules |
| `packages/blocks/src/hooks.ts`, `packages/runtime/src/data/RuntimeDataProvider.tsx` | T18L creates the member `ledger`; T18A, T18R, T18V add functions to it | optional hook members |
| `packages/blocks/src/standard.ts`, `docs/BLOCKS.md` | T18L, T18A, T18R, T18V | block registrations |
| `apps/client/src/router.tsx`, `views/shell.tsx` (settings menu) | T18L, T18S | routes `/settings/ledger`, `/settings/sie` |
| `apps/client/src/views/settings/ledger.tsx` | T18L creates; T18A adds the section "Tax accounts" | sections |
| `packages/server/src/jobs/index.ts` (`registerServerJobs()`) | T18A, T18S | jobs |
| `docs/contracts/permissions.md` §5.2, §6.1, §6.2, `packages/permissions/test/contract/system-importers.allow.json` | T18L, T18A, T18S | the balances rule; the SIE file rule; importers of `@erp/records/system` |
| `packages/i18n/locales/*` | all but T18P | namespace `ledger` (keys grouped per track) |

Files shared with tracks of other parts, where a merge keeps both sides:
`packages/records/src/model/typed-tables.ts` and its folder (T15D, later parts 16 and 17);
`packages/records/src/store/write.ts` (the database-error map of T15D); `templates/crm/objects/roles.json`
(the `finance` role of T15I, D12), `product.json` (T15I; T18A adds one field);
`apps/client/src/views/settings/periods.tsx` (T15D; untouched, the area `ledger` already shows);
`docs/contracts/*.md` (record lines of many tracks).

### The ledger

**D2. Accounts, entries and lines are records in typed tables.** Decision 007 names journal
entries as a system record type; decision 024 puts the general ledger and the chart "as system
record types on top of the document lifecycle"; part 15 (D2) made invoices records in typed
tables for the same reasons. So `tenant.rt_ledger_account`, `tenant.rt_ledger_entry` (a document
table, area `ledger`) and `tenant.rt_ledger_line` (its line table) are registered in `TYPED_TABLES`
and carry record types of the CRM template. Lists, forms, filters, totals, row and field rules,
history, attachments (T03's `attachment` field holds the supporting documents of an entry), print
templates, workflows, the AI layer and CSV export work on them unchanged. Rejected: plain tables
with their own procedures and screens (every builder feature rebuilt for one module); the
shared `records` table (the database could not guard posted rows or check balance, and amounts
would be JSON).

**D3. One chart per tenant.** Accounts are shared by all legal entities of a tenant; the number
is unique per tenant. A tenant is one company or one group, and a group uses one chart in
practice; entities that need different charts use different number ranges. Settings that point
at accounts (roles, D11) are per entity. Rejected: a chart per entity (every account, mapping and
import multiplied by entities, and the account picker would depend on the entry's entity).
*What would change this:* a tenant whose entities must keep charts with overlapping numbers; then
`rt_ledger_account` gains a nullable `legal_entity_id` and the unique index moves to
`(tenant_id, coalesce(legal_entity_id, …), number)`, additively.

**D4. The database refuses an unbalanced entry.** Decision 024 asks for guarantees "enforced by
the database, not only by the application". T15D's `document_guard` already makes a posted entry
unchangeable and refuses posting into a locked `ledger` period. On top of it, the trigger
`tenant_fn.ledger_entry_check()` (before update, draft to posted) refuses the posting unless the
entry has 2 to 1,000 live lines, every line has an account and exactly one of debit and credit
greater than zero, the debits equal the credits and equal the header's `total`, every account
exists, is live and active, every line carries the header's entity, date and kind and `posted =
true`, and every amount is in the header's currency (`LEDGER_UNBALANCED`, `LEDGER_LINE`,
`LEDGER_ACCOUNT`). The posting code checks the same first (with `@erp/ledger`'s `checkEntry`), so a
person sees a clean refusal; the trigger is the last guard. Rejected: application checks only.

**D5. The database keeps the monthly balances.** `tenant.ledger_balances` holds, per entity,
account and calendar month, the sums of debit and credit of posted lines. The trigger
`tenant_fn.ledger_entry_balances()` (after update, draft to posted) adds the entry's lines into it
in the posting transaction. Because a posted entry never changes and is never deleted (T15D) and
a correction is a new entry, "balances = sums of posted lines" holds by construction; a writer
guard (`tenant_fn.ledger_balances_guard()`, `LEDGER_BALANCE_WRITE`) refuses any write that does
not come from that trigger, and `tools/ledger/verify-balances.mjs` compares the two for the
runbook. Writers of one entity already wait for each other on the number counter (D6), so the
balance rows add no new contention. Months, not days: a fiscal period is a calendar month
(part 15, D9), and a range that starts or ends inside a month adds the lines of those edge days
(D10). Rejected: summing lines on every report (a balance sheet of a tenant with millions of
lines would take seconds, `docs/REQUIREMENTS.md` section 8 "feels instant"); a job that keeps
balances after the fact (a report could disagree with the journal for a while).

**D6. One gap-free series per entity and fiscal year.** The entry's `number` is a system text
field with `autoNumber: { pattern: 'JE-{FY}-{seq:6}', perFieldId: <legal_entity>, dateFieldId:
<entry_date>, at: 'post' }` (part 15, D8). Swedish law asks for verifications numbered in an
unbroken sequence; one series per year and entity meets it, for manual and automatic entries
alike, and the entry's `kind` says where it came from. Rejected: series per kind (the
`autoNumber` field has one pattern; several series add nothing the kind does not show).

**D7. Lines carry copies of their entry's entity, date, kind and state.** Reports by account and
period need to filter lines without reading their entries, and the records engine (D10) filters
through the store, which cannot join. So `rt_ledger_line` has the system columns
`legal_entity_id`, `entry_date`, `entry_kind`, `posted` (false until posted), `balance` (signed:
debit minus credit) and `vat_role` (D17), written by the posting code just before the header
flips to posted; the check trigger of D4 refuses a posting whose lines disagree with the header.
A line of a posted entry never changes again (T15D's line guard).

**D8. No closing entries; the result is computed.** At year end many programs book a closing entry
that empties the income and expense accounts into equity, and then hide it from the income
statement. Here the balance sheet computes two equity lines: "Result of the period" (income and
expense accounts from the fiscal year's first day to the date) and "Result of earlier years not
booked" (income and expense accounts before that day). An accountant books the allocation of
results (for example to retained earnings after the annual meeting) as a manual entry, which
moves the amount from the computed line to the booked one. Closing a year means locking it:
`finance.periods.lock` with area `all` through the year's last day (part 15, D9). Every report is
then a plain sum of lines, with no entry that some reports skip. Rejected: closing entries (a
second source of truth, and every report needs an exception for them).

**D9. Who reads the balances.** `docs/contracts/permissions.md` §5.2 lets a copy of record data
reach a caller only through `getMany` of the caller's own store. `ledger_balances` is such a
copy (sums of lines). The rule is changed, under the owner's standing consent, for this one table:
balances are read only for a **full ledger reader**, whose access policy on the line type and on
the account type allows `read` with no condition of any kind and hides none of the fields the
reports use (lines: `account`, `legal_entity`, `entry_date`, `posted`, `debit`, `credit`,
`balance`; accounts: `number`, `name`, `kind`, `report_line`). Such a person could add up every
line themselves, so a sum shows them nothing new. The test is `fullLedgerReader(policy, types)`
in `packages/server/src/ledger/balances.ts`; its answer is recomputed from the caller's policy on
every request. Rejected: refusing reports to everyone else (a department head whose role reads
only the lines of their cost centre is a real user of an income statement, D10); serving balances
to anyone who may read the report page (a role with a row rule would see figures of rows it
cannot read).

**D10. Two engines, one answer.** Every report figure comes from `ledgerSums(ctx, query)`, which
picks the engine:
- **balances** (full ledger readers): full months from `ledger_balances`; the edge days of a range
  that does not start on the first or end on the last of a month from the lines of those days
  (system totals, bounded to at most two months of lines);
- **records** (everyone else, and any query filtered by cost centre, project or partner):
  `ctx.store.totals` over the line type, filter `posted = true`, entity, date range and the extra
  filters, grouped by `account`, with sums of `debit` and `credit`. Row rules and hidden fields
  apply as in any list; a hidden `debit`, `credit` or `account` refuses the report
  (`FORBIDDEN`, reason `ledger_fields_hidden`).

For a full reader both engines return the same figures (KPI KR2). Each result says which engine
answered (`engine`), so tests can check and nobody needs to guess.

**D11. Account roles, not account numbers, in code.** `@erp/ledger` defines `ACCOUNT_ROLES`
(section 4.1) with every role this part and parts 16 and 17 need (`receivables`, `bank`,
`sales_goods`, `output_vat`, `fx_gain`, …, `inventory`, `cogs`, `payables`, `grni`, `input_vat`).
`tenant.ledger_settings.accounts` maps roles to accounts per entity; installing a starter chart
fills the map. Posting rules ask for a role and refuse with `account_missing` when it is unmapped.
Rejected: posting rules as data (a rule language for a handful of fixed transactions); account
numbers in code (they differ between charts and countries).

**D12. Posting is a named action; the roles of the template.** T12D's `TypeRule.actions` gives the
key `post` on the entry type: post, reverse and retry automatic postings. The template's roles
`admin` and `finance` hold it and every right on the ledger types; `sales` and `viewer` get
nothing on the ledger (financial data). The `finance` role is created by T15I; whichever of T15I
and T18L merges second adds its rules to the same role object (the merge keeps both sides).
Rejected: posting with the `update` right (a person who drafts would issue legal entries).

**D13. Manual entries only are reversible by hand.** `ledger.entries.reverse` reverses an entry of
kind `manual` or `opening`: a new posted entry of kind `reversal` with every line's sides swapped,
dated the chosen day (default the original's date when its period is open, else the request must
name an open day), and the original becomes `reversed` with `reversed_by_id` (T15D allows posted to
reversed and lets operational columns change). Entries made from a source are corrected at their
source (a credit note, a voided payment), so the ledger and the source never disagree
(`use_source`). A reversal is not reversed again (`not_reversible`); a new manual entry does it.

**D14. Dimensions are two references.** A line may name a cost centre and a project: record types
`ledger_cost_center` and `ledger_project` in the shared `records` table (name, code unique,
active), referenced by `cost_center_id` and `project_id`. Reports filter by them through the
records engine. Rejected: a dimension framework with any number of dimensions (SIE `#DIM`
supports more; two cover the common case; a third is an additive column later).

**D15. Opening balances are an entry.** A tenant that starts mid-life books its opening balances as
an entry dated the first day of its first fiscal year here: by hand (a manual entry) or from an
SIE file (kind `opening`, T18S). Automatic posting starts on the day the settings name
(`autopost_from`), so documents before it are not booked twice.

### Automatic posting (T18A)

**D16. Sources are a registry; the posting is a job after the source's event.** A source is
defined once with `defineLedgerSource` (section 4.3): its key, the events that start it, how to
load it with system reads, and how to build the lines with `@erp/ledger`'s rules. The job
`ledger.autopost` runs on each such event, records one row per source in
`tenant.ledger_postings` (unique per source key and id, so a repeated event posts nothing twice),
and creates the entry with `createSystemEntry` in one change with that row. A refusal (an
unmapped role, a locked `ledger` period, no exchange rate) leaves the row `failed` with its
reason; the page "Unposted documents" lists them with Retry (with a typed rate where one is
missing) and Skip (with a reason, audited). A schedule sweeps the last seven days hourly for
sources whose event was lost; `ledger.reconcile` lists every posted source since `autopost_from`
without an entry. Part 15's code is not edited. Parts 16 and 17 add their sources as one file
each. Rejected: posting the entry inside the invoice's posting transaction (part 15's posting
would need the ledger installed and mapped, and every ledger refusal would refuse the invoice).

**D17. VAT figures come from the ledger.** Every automatic line carries the tax code of what it
books, and posting sets `vat_role` on each line with a tax code: `sales_tax` or `purchase_tax`
for lines on output or input VAT accounts (report lines `bs.vat.output`, `bs.vat.input`),
`sales_base` for other lines on income accounts and `purchase_base` for lines on expense or asset
accounts. The VAT report sums lines by tax code and role for a period, maps codes to categories
and rate classes from `tenant.tax_codes`, and fills the boxes. Manual corrections with a tax code
count too, and part 17's purchase lines join without a change here. The report compares the VAT
it computes with the movement of the VAT accounts and shows any difference. Rejected: reading
invoice tax rows (they carry no date or entity, manual corrections would be missed, and part 17
would need a second path).

**D18. Exchange differences are booked when a payment or a credit closes an invoice.** A payment in
the invoice's currency is booked at the rate of its day (`rateSourceFor(...).rateOn`): the bank
line at that rate, the receivable cleared at the invoice's rate, the difference to `fx_gain` or
`fx_loss`. Rounding leaves cents on the receivable after several part-payments; so each posting
row keeps `document_id` (the invoice) and `receivable_base` (its signed effect on the receivable in
base currency), and the posting that brings the invoice's open amount to zero adds a line that
empties what is left. No rate for the day: the posting fails `no_rate` and Retry takes a rate.
Invoices whose own posting was skipped (before `autopost_from`) get no closing line.

### Files and formats

**D19. SIE 4 is written and read by our own code.** SIE is an open Swedish standard (SIE-gruppen)
for moving ledgers between programs; accountants in Sweden expect it. Export: type 4E (chart,
opening and closing balances, results, every entry of a fiscal year), encoded in code page 437 as
the format requires (`#FORMAT PC8`). Import: the chart (`#KONTO`, `#KTYP`, `#SRU`) and the opening
balances of year 0 (`#IB 0`) as one `opening` entry. The export runs as a job and is stored through
T03's `storeFile`; the download re-checks that the person is a full ledger reader (D9), because
the file holds the whole ledger. The format details are written from memory: the builder checks
them against SIE-gruppen's published format description when reachable, otherwise keeps them and
adds the line of section 8. Rejected: a library (none with an allowed licence was known; the
format is small).

**D20. Starter charts are data in `@erp/ledger`.** Two charts: `se-bas` (about 90 accounts in the
classes and numbers of the Swedish BAS chart, names in Swedish and English written for this
platform, roles and tax accounts mapped) and `generic` (about 60 accounts numbered by class, names
in English). Installing adds the accounts whose number is free and fills unmapped roles. The BAS
numbering is a public convention used by every Swedish program; the names are our own. The builder
checks the chart against BAS-kontogruppen's current chart and its terms of use when reachable;
an accountant's check is a line of section 8.

Where today's plan documents differ: `DATA_MODEL.md` has no ledger tables; they are those of
section 3. Decision 024's "general ledger and chart of accounts as system record types" holds
(D2). The audit's M5 row ("None beyond L2" frozen clauses) is corrected in section 11.

## 3. Data

All migrations are additive. Tenant tables start their primary key with `tenant_id`, call
`select tenant_fn.protect('tenant.<name>')` in the creating migration, have no foreign key, get a
Drizzle description in `packages/db/src/schema/tenant.ts`, a row factory in
`packages/db/test/tenant-rows.ts` and their grant line in `packages/db/test/client-role.extras.json`.
Typed tables follow part 15 section 10 "Typed and document tables": the ten system columns of
records.md §1.1 in order, `extra jsonb not null default '{}'`, the two indexes of §1.3, the checks
`version >= 1` and `extra` object, a money pair check per money column, `revoke delete … from
erp_client, erp_admin`. Functions live in schema `tenant_fn`, `language plpgsql`, `set search_path
= pg_catalog, tenant`, not `security definer`, and raise `raise exception '<CODE>'`.

No online step: no existing row changes. Existing tenants get the tables empty; nothing is visible
until a key is on and the template upgrade is applied.

### 3.1 T18L

**`1800_ledger_accounts.sql`**: `tenant.rt_ledger_account` (typed table, user rows):

| Column | SQL | Field key, type | Notes |
| --- | --- | --- | --- |
| `number` | `text not null`, check `^[0-9A-Za-z][0-9A-Za-z.\-]{0,19}$` | `number`, text, required, `unique: true` | unique index `rt_ledger_account_number_key on (tenant_id, number) where deleted_at is null` |
| `name` | `text not null` | `name`, text, required | the type's label field |
| `kind` | `text not null`, check in `('asset','liability','equity','income','expense')` | `kind`, choice, required | |
| `report_line` | `text not null`, check `^(bs\|pl)\.[a-z_]+(\.[a-z_]+)?$` | `report_line`, choice (options = `REPORT_LINES`) | `bs.*` needs kind asset, liability or equity; `pl.*` income or expense (check) |
| `sru_code` | `text not null default ''`, check `^[0-9]{0,4}$` | `sru_code`, text | Swedish tax form code |
| `tax_code` | `text` | `tax_code`, text | default code offered on lines |
| `active` | `boolean not null default true` | `active`, boolean | |
| `note` | `text` | `note`, longText | |

Function and trigger `tenant_fn.ledger_account_guard()` (`before update or delete`, for each row):
when a posted line uses the account (`exists (select 1 from tenant.rt_ledger_line where tenant_id
= old.tenant_id and account_id = old.id and posted)`), a change of `number` or `kind`, or setting
`deleted_at`, raises `ACCOUNT_IN_USE`; a delete by `erp_client` or `erp_admin` raises
`DOCUMENT_DELETE`.

**`1801_ledger_balances.sql`**: `tenant.ledger_balances`:

| Column | Type | Notes |
| --- | --- | --- |
| `tenant_id`, `legal_entity_id`, `account_id` | `uuid not null` | |
| `month` | `date not null` | check `extract(day from month) = 1` |
| `debit`, `credit` | `bigint not null default 0` | minor units of the entity's base currency; checks `>= 0` |
| `lines` | `integer not null default 0` | check `>= 0` |
| `updated_at` | `timestamptz not null default now()` | |

Primary key `(tenant_id, legal_entity_id, account_id, month)`. Grants `SELECT, INSERT, UPDATE`.
Trigger `tenant_fn.ledger_balances_guard()` (`before insert or update`): unless
`current_setting('erp.ledger_balance', true) = 'on'`, `LEDGER_BALANCE_WRITE`.

**`1802_ledger_journal.sql`**: two typed tables and two functions.

`tenant.rt_ledger_entry` (document table; trigger `tenant_fn.document_guard('ledger', 'entry_date',
'legal_entity_id', '<sys>', 'status,reversed_by_id')`; "sys" marks a system column):

| Column | SQL | Field key, type | |
| --- | --- | --- | --- |
| `kind` | `text not null default 'manual'`, check `^[a-z][a-z_]{0,29}$` | `kind`, choice (`manual`, `opening`, `reversal`, `invoice`, `credit_note`, `payment`, `payment_void`; parts 16 and 17 add options) | sys |
| `status` | `text not null default 'draft'`, check in `('draft','posted','reversed')` | `status`, choice | op |
| `number` | `text` | `number`, text, `autoNumber` at post (D6) | sys |
| `legal_entity_id` | `uuid` | `legal_entity`, legalEntity, required | |
| `entry_date` | `date` | `entry_date`, date, required, default `TODAY()` | |
| `description` | `text` | `description`, text, required | |
| `reference` | `text` | `reference`, text | the receipt or outside reference |
| `source` | `text`, check `^[a-z][a-z_]{0,29}$` | `source`, text | sys (the source key of D16: `invoice`, `payment`, …) |
| `source_id` | `text`, check uuid shape | `source_id`, text | sys (the source's id; a payment is a plain row, not a record, so this is no reference field) |
| `source_ref` | `text` | `source_ref`, text | sys (the source's number, shown and searchable) |
| `reverses_id` | `uuid` | `reverses`, reference to `ledger_entry` | sys |
| `reversed_by_id` | `uuid` | `reversed_by`, reference to `ledger_entry` | op |
| `currency` | `text`, check `^[A-Z]{3}$` | `currency`, text | sys |
| `total` | `bigint` + `total_currency text` | `total`, money | sys |
| `posted_at` | `timestamptz` | `posted_at`, dateTime | sys |
| `posted_by` | `uuid` | `posted_by`, user | sys |

Indexes: unique `rt_ledger_entry_number_key on (tenant_id, legal_entity_id, number) where number is
not null`; unique `rt_ledger_entry_source_key on (tenant_id, source_id, kind) where source_id is not
null and deleted_at is null`; `rt_ledger_entry_date_idx on (tenant_id, legal_entity_id, entry_date)
where status <> 'draft' and deleted_at is null`.

`tenant.rt_ledger_line` (line table; trigger `tenant_fn.document_line_guard('rt_ledger_entry',
'entry_id', '<sys>')`):

| Column | SQL | Field key, type | |
| --- | --- | --- | --- |
| `entry_id` | `uuid` | `entry`, reference to `ledger_entry`, required, indexed | |
| `position` | `numeric` | `position`, number | |
| `account_id` | `uuid` | `account`, reference to `ledger_account`, required, indexed | |
| `description` | `text` | `description`, text | |
| `debit`, `credit` | `bigint` + `_currency text` | money | |
| `amount_currency` | `bigint` + `_currency text` | `amount_currency`, money | the amount in a foreign currency, for information |
| `cost_center_id` | `uuid` | `cost_center`, reference to `ledger_cost_center`, indexed | |
| `project_id` | `uuid` | `project`, reference to `ledger_project`, indexed | |
| `partner_id` | `uuid` | `partner`, reference to `company`, indexed | |
| `vat_number` | `text` | `vat_number`, text | the partner's VAT number as on the source |
| `tax_code` | `text`, check `^[A-Z0-9_]{1,12}$` | `tax_code`, text | |
| `legal_entity_id` | `uuid` | `legal_entity`, legalEntity | sys |
| `entry_date` | `date` | `entry_date`, date | sys |
| `entry_kind` | `text` | `entry_kind`, text | sys |
| `posted` | `boolean not null default false` | `posted`, boolean | sys |
| `balance` | `bigint` + `balance_currency text` | `balance`, money | sys (debit − credit) |
| `vat_role` | `text`, check in `('sales_base','sales_tax','purchase_base','purchase_tax')` | `vat_role`, choice | sys |

Indexes: `rt_ledger_line_parent_idx on (tenant_id, entry_id) where deleted_at is null`;
`rt_ledger_line_account_idx on (tenant_id, legal_entity_id, account_id, entry_date) where posted and
deleted_at is null` (account statements, edge days, the account guard);
`rt_ledger_line_date_idx on (tenant_id, legal_entity_id, entry_date) where posted and deleted_at
is null`; `rt_ledger_line_tax_idx on (tenant_id, legal_entity_id, tax_code, entry_date) where posted
and tax_code is not null and deleted_at is null`.

`tenant_fn.ledger_entry_check()` (trigger `rt_ledger_entry_check`, `before update`, for each row,
`when (old.status = 'draft' and new.status = 'posted')`): the rules of D4 over the live lines of
`new.id` (read under the tenant's row security), with the accounts read from `rt_ledger_account`.
Codes: `LEDGER_UNBALANCED` (fewer than two lines, debits ≠ credits, or ≠ `total`), `LEDGER_LINE` (a
line with no account, both or neither side, a negative amount, an amount in another currency, a
copy column that differs from the header, `posted` false, `balance` ≠ debit − credit),
`LEDGER_ACCOUNT` (an account missing, deleted or inactive).

`tenant_fn.ledger_entry_balances()` (trigger `rt_ledger_entry_balances`, `after update`, `when
(old.status = 'draft' and new.status = 'posted')`): `set_config('erp.ledger_balance', 'on', true)`;
`insert into tenant.ledger_balances (…) select tenant_id, legal_entity_id, account_id,
date_trunc('month', entry_date)::date, sum(debit), sum(credit), count(*) from tenant.rt_ledger_line
where tenant_id = new.tenant_id and entry_id = new.id and deleted_at is null group by … on conflict
(tenant_id, legal_entity_id, account_id, month) do update set debit = ledger_balances.debit +
excluded.debit, credit = …, lines = …, updated_at = now()`; `set_config('erp.ledger_balance',
'off', true)`.

**`1803_ledger_settings.sql`**: `tenant.ledger_settings`: `tenant_id`, `legal_entity_id uuid not
null`, `chart text not null default ''` (check `^[a-z0-9_-]{0,20}$`, the starter installed),
`accounts jsonb not null default '{}'` (check object; role key → account id),
`auto_post boolean not null default true`, `autopost_from date`, `version integer not null default
1`, `created_at`, `updated_at`, `updated_by uuid`. Primary key `(tenant_id, legal_entity_id)`.
Default grants.

### 3.2 T18A

**`1810_ledger_tax_accounts.sql`**: `tenant.ledger_tax_accounts`: `tenant_id`, `tax_code_id uuid not
null`, `output_account_id uuid`, `input_account_id uuid`, `reverse_output_account_id uuid`,
`reverse_input_account_id uuid` (the last two for part 17's self-assessed VAT), `version`,
`updated_at`, `updated_by`. Primary key `(tenant_id, tax_code_id)`. Default grants.

**`1811_ledger_postings.sql`**: `tenant.ledger_postings`:

| Column | Type | Notes |
| --- | --- | --- |
| `tenant_id`, `id` | `uuid not null` | |
| `source` | `text not null` | check `^[a-z][a-z_]{0,29}$`; the source key |
| `source_id` | `uuid not null` | |
| `document_id` | `uuid` | the invoice a receivable belongs to (D18) |
| `legal_entity_id` | `uuid` | |
| `source_date` | `date` | |
| `state` | `text not null` | check in `('posted','failed','skipped')` |
| `entry_id` | `uuid` | the entry made |
| `receivable_base` | `bigint not null default 0` | signed effect on the receivable, base minor units |
| `issue` | `text not null default ''` | refusal code |
| `detail` | `jsonb not null default '{}'` | check object; e.g. `{ role }`, `{ from, to, day }` |
| `attempts` | `integer not null default 0` | |
| `created_at`, `updated_at` | `timestamptz not null default now()` | |
| `updated_by` | `uuid` | who retried or skipped |

Primary key `(tenant_id, id)`; unique `(tenant_id, source, source_id)`; index `(tenant_id,
document_id) where document_id is not null`; index `(tenant_id, state, updated_at) where state =
'failed'`. Grants `SELECT, INSERT, UPDATE`.

### 3.3 T18S

**`1830_ledger_exports.sql`**: `tenant.ledger_exports`: `tenant_id`, `id`, `format text not null`
(check in `('sie4')`), `legal_entity_id uuid not null`, `year_start date not null`, `year_end date not
null`, `state text not null` (check in `('queued','running','done','failed','expired')`), `file_id
uuid`, `bytes bigint`, `sha256 text`, `issue text not null default ''`, `requested_by uuid not null`,
`created_at`, `finished_at timestamptz`, `expires_at timestamptz`. Primary key `(tenant_id, id)`;
index `(tenant_id, requested_by, created_at desc)`. Grants `SELECT, INSERT, UPDATE`.

### 3.4 Existing tenants

Nothing is converted. The registry entries apply to every stack; no stored configuration names the
new tables. Tenants without the keys see nothing new. Ledger tables join part 11's retention list
and part 12's erasure exceptions by rule 10 of `autobuild/CHAIN.md` when those tracks are merged
(section 10, last list).

## 4. Server, API and client

### 4.1 T18P: `@erp/ledger`

`packages/ledger`, entry `src/index.ts`, no dependency, `"sideEffects": false`, browser-safe. The
layout check and dependency rules list it as a target for `server`, `blocks`, `runtime` and
`builder`; it imports nothing of the workspace. Money is whole minor units of one currency
(`number`, checked safe integers); dates are `YYYY-MM-DD` strings; nothing converts currencies (the
server passes base amounts it computed with `@erp/money`).

| File | Exports |
| --- | --- |
| `accounts.ts` | `ACCOUNT_KINDS`; `normalSide(kind): 'debit' \| 'credit'`; `REPORT_LINES: readonly ReportLine[]` (`{ key, statement: 'bs' \| 'pl', section, kinds, order, label: LanguageMap }`); `reportLine(key)`; `ACCOUNT_ROLES: readonly AccountRole[]` (`{ key, kinds, usedBy: 'ledger' \| 'invoicing' \| 'inventory' \| 'purchasing', label }`); `accountNumberOk(text)`; `kindFitsReportLine(kind, line)` |
| `starter.ts` | `STARTER_CHARTS` (`'se-bas'`, `'generic'`); `starterChart(id): StarterChart` (`{ id, name, country, accounts: { number, name: LanguageMap, kind, reportLine, sruCode?, taxCode? }[], roles: Record<role, number>, taxAccounts: Record<taxCode, { output?: string; input?: string; reverseOutput?: string; reverseInput?: string }> }`); `STARTER_CHECKED_ON` |
| `entry.ts` | `EntryLine` (`{ accountId; debit; credit; description?; costCenterId?; projectId?; partnerId?; vatNumber?; taxCode?; amountCurrency?: { amount; currency } }`); `checkEntry(lines, opts?: { maxLines?: number }): EntryIssue[]` (`{ path, code }`: `no_lines`, `too_many_lines`, `line_empty`, `line_both_sides`, `line_negative`, `out_of_range`, `unbalanced`); `entryTotals(lines)`; `reverseLines(lines)`; `mergeLines(lines)` (adds lines with the same account, dimensions, partner, VAT number and tax code; drops zero lines) |
| `rules/invoice.ts` | `invoiceEntry(input: InvoicePostingInput, map: AccountMap): RuleResult` |
| `rules/payment.ts` | `paymentEntry(input: PaymentPostingInput, map: AccountMap): RuleResult`; `settlementLine(receivableLeft, map)` |
| `sums.ts` | `SumRow` (`{ accountId; debit; credit }`); `splitRange(from, to): { months: { first: string; last: string } \| null; edges: { from: string; to: string }[] }`; `addSums(a, b)`; `trialBalance(accounts, opening, period)`; `balanceSheet(accounts, upTo, resultOfYear, resultEarlier)`; `incomeStatement(accounts, sums)`; `runningBalance(opening, lines)` |
| `vat.ts` | `VatFigure` (`{ taxCode; category; rateClass; role: 'sales_base' \| 'sales_tax' \| 'purchase_base' \| 'purchase_tax'; amount }`); `swedishVatBoxes(figures): { box: string; amount: number }[]`; `ecSalesList(rows): EcRow[]`; `wholeUnits(minor, digits)` |
| `sie.ts`, `cp437.ts` | `writeSie4(input: SieExport): Uint8Array`; `parseSie(bytes): { ok: true; file: SieFile } \| { ok: false; issues: { line: number; code: string }[] }`; `cp437Encode`, `cp437Decode` |

```ts
interface AccountMap {
  role(key: string): string | null;                          // account id
  taxAccount(taxCode: string, side: 'output' | 'input' | 'reverseOutput' | 'reverseInput'): string | null;
}
interface InvoicePostingInput {
  kind: 'invoice' | 'credit_note'; customerId: string | null; buyerVatNumber: string | null;
  totalBase: number;
  lines: { netBase: number; taxCode: string; category: string; supply: 'goods' | 'services'; revenueAccountId: string | null }[];
  taxRows: { taxCode: string; category: string; taxableBase: number; taxBase: number }[];
}
interface PaymentPostingInput {
  method: 'bank' | 'card' | 'cash' | 'other'; bankBase: number; clearedBase: number;
  customerId: string | null; refund: boolean;                 // amounts are positive; refund swaps sides
}
type RuleResult = { ok: true; lines: EntryLine[] } | { ok: false; issue: { code: 'account_missing'; role?: string; taxCode?: string } | { code: 'source_unbalanced'; difference: number } };
```

**Invoice rule.** Debit `receivables` with `totalBase` (partner, VAT number); credit each line's
`netBase` to its product's revenue account, else to the role chosen by category and supply
(`K` → `sales_goods_eu`; `AE` → `sales_services_eu`; `G`, `O` → `sales_export`; `E`, `Z` →
`sales_exempt`; otherwise `sales_goods` or `sales_services`; each specific role falls back to
`sales_goods` or `sales_services` when unmapped), with the line's tax code; credit each tax row's
`taxBase` (when not zero) to `taxAccount(code, 'output')`, else role `output_vat`, with the tax code.
A credit note swaps every side. Lines are merged (`mergeLines`), then checked; a difference is
`source_unbalanced` (part 15, D14 makes it zero).

**Payment rule.** Debit the role of the method (`bank`, `card`, `cash`, `other_payment`) with
`bankBase`; credit `receivables` with `clearedBase`; the difference to `fx_gain` (bank more) or
`fx_loss`; a refund swaps every side. `settlementLine(left, map)`: one line on `receivables` that
brings `left` to zero, against `fx_gain` or `fx_loss`.

**Report arithmetic.** `trialBalance` gives per account opening, debit, credit and closing (signed,
debit positive) and totals, ordered by number. `balanceSheet` groups `bs.*` report lines into
assets and equity-and-liabilities, assets shown debit-positive and the rest credit-positive, adds
the two computed result lines (D8) to equity, and returns the difference (zero for a sound
ledger). `incomeStatement` groups `pl.*` lines with income credit-positive and expense
debit-positive, and the subtotals `operating_result` (revenue, other income, goods, external,
personnel, depreciation, other operating), `result_after_financial`, `result_before_tax` (after
appropriations), `result` (after tax).

**Report lines** (keys): balance sheet `bs.assets.intangible`, `bs.assets.tangible`,
`bs.assets.financial`, `bs.assets.inventory`, `bs.assets.receivables`, `bs.assets.other_current`,
`bs.assets.cash`, `bs.equity.capital`, `bs.equity.retained`, `bs.equity.result`, `bs.untaxed`,
`bs.provisions`, `bs.liabilities.long`, `bs.liabilities.payables`, `bs.vat.output`, `bs.vat.input`,
`bs.vat.settlement`, `bs.liabilities.tax`, `bs.liabilities.other_current`; income statement
`pl.revenue`, `pl.other_income`, `pl.goods`, `pl.external`, `pl.personnel`, `pl.depreciation`,
`pl.other_operating`, `pl.financial_income`, `pl.financial_expense`, `pl.appropriations`, `pl.tax`.

**Account roles** (keys): `receivables`, `bank`, `card`, `cash`, `other_payment`, `sales_goods`,
`sales_services`, `sales_goods_eu`, `sales_services_eu`, `sales_export`, `sales_exempt`,
`output_vat`, `input_vat`, `vat_settlement`, `fx_gain`, `fx_loss`, `rounding`, `retained_earnings`,
`year_result`, `opening_balance`; for part 16 `inventory`, `cogs`, `stock_adjustment`; for part 17
`payables`, `purchases_goods`, `purchases_services`, `grni` (goods received, not invoiced),
`purchase_variance`.

**VAT boxes** (Sweden, sales side; from memory, checked by the builder against Skatteverket's form
SKV 4700 when reachable): `05` the bases of `sales_base` with category `S`; `10`, `11`, `12` the
`sales_tax` of rate class `standard`, `reduced`, `reduced2`; `35` bases of `K`; `39` bases of `AE`;
`36` bases of `G`; `40` bases of `O`; `42` bases of `E` and `Z`; `48` all `purchase_tax`; `49` the
sum of `10`, `11`, `12` (and of `30` to `32`, `60` to `62` once part 17 fills them) minus `48`.
Sales amounts are credit-positive. Box amounts are whole units of the currency, the minor units
dropped toward zero (`wholeUnits`). `ecSalesList` gives per buyer VAT number the goods (`K`) and
services (`AE`) bases in whole units, the triangular column 0.

**SIE 4.** `writeSie4` emits, in this order: `#FLAGGA 0`, `#PROGRAM`, `#FORMAT PC8`, `#GEN`,
`#SIETYP 4`, `#FNAMN`, `#ORGNR`, `#RAR 0` and `-1`, `#KPTYP`, `#VALUTA`, `#KONTO`, `#KTYP`, `#SRU`,
`#IB`, `#UB`, `#RES`, then each `#VER` with its `#TRANS` lines in braces; amounts with a point and
the currency's digits; text in double quotes with `"` and `\` escaped; object lists for the two
dimensions (`#DIM 1` cost centre, `#DIM 6` project) as `{1 "code" 6 "code"}`. `parseSie` reads
every label above, ignores unknown labels with a warning, and returns issues with line numbers.

### 4.2 T18L: the ledger core

**Registry** `packages/records/src/model/typed-tables/ledger.ts` and one line in `typed-tables.ts`:
`rt_ledger_account` (`mapAll`), `rt_ledger_entry` (`mapAll`, `document: { area: 'ledger',
dateColumn: 'entry_date', entityColumn: 'legal_entity_id' }`, system and operational columns as in
3.1), `rt_ledger_line` (`mapAll`, `parent: { table: 'rt_ledger_entry', column: 'entry_id' }`).

**Store error map** (`packages/records/src/store/write.ts`, T15D's map of database errors): two more
codes, `ACCOUNT_IN_USE` → `ValidationError { path: 'number', code: 'account_in_use' }` (path
`id` for a removal) and `LEDGER_UNBALANCED`, `LEDGER_LINE`, `LEDGER_ACCOUNT` → `ValidationError {
path: 'id', code: 'entry_unbalanced' | 'entry_line' | 'entry_account' }`.

**Server** `packages/server/src/ledger/`:

- `context.ts`: `ledgerTypes(schema)`: `{ account, entry, line, costCenter, project } | null`, found
  by table with `documentTypeOf` and the type keys (`null` answers `NOT_FOUND` reason
  `ledger_not_installed`).
- `accounts.ts`: `installChart(ctx, { chart, legalEntityId, commandId })`: one change with
  `claimCommand`; creates, through the caller's store, each starter account whose number is free;
  fills each unmapped role of the entity's settings with the starter's account (by number);
  records `chart`; returns `{ added, skipped, rolesSet }`. `accountsByIds(c: SystemCtx, ids)` for the
  posting checks.
- `post.ts` (imports `@erp/records/system`):

```ts
interface SystemEntryInput {
  legalEntityId: string; date: string; kind: string; description: string; reference?: string;
  source?: { key: string; id: string; ref: string };
  reverses?: string;
  lines: EntryLine[];                     // from @erp/ledger; amounts in the entity's base currency
}
createSystemEntry(c: SystemCtx, input: SystemEntryInput): Promise<{ id: string; number: string }>;
postEntry(c: SystemCtx, entryId: string, opts?: { expectedVersion?: number }): Promise<RecordRow>;
postManualEntry(ctx: RequestCtx, input: { id: string; expectedVersion: number; commandId: string }): Promise<RecordRow>;
```

  `postEntry`, inside the caller's transaction: `lockDocument` (not `draft`: `not_draft`; version:
  `CONFLICT`); `readChildren` of lines; `getEntity` (archived: `archived_entity`); `checkEntry` (issues
  at the line's path); accounts exist, live, active (`unknown_account`, `inactive_account`); every
  amount in the entity's base currency (`currency_mismatch`); `assertPeriodOpen(tx, entity, 'ledger',
  date, 'entry_date')`; `lockEntityCurrency`; for each line `writeSystemColumns` of `legal_entity`,
  `entry_date`, `entry_kind`, `posted` true, `balance`, `vat_role` (D17; from the account's kind and
  report line); `takePostingNumber`; `writeSystemColumns` of the header (`status` posted, `number`,
  `currency`, `total`, `posted_at`, `posted_by`). The triggers of 3.1 then check and add balances.
  Database refusals are mapped as the store maps them. `createSystemEntry` inserts the header
  (`insertSystemRows`, status `draft`) and its lines, then calls `postEntry`. `postManualEntry`:
  types; `ctx.store.get` (`NOT_FOUND`); `ctx.store.allows(entry, 'post', id)` (`FORBIDDEN`); kind
  `manual` or `opening`; one `commitChange` (action `ledger.entry.post`, object `{ kind: 'record',
  id }`): `claimCommand`, `postEntry`, `completeCommand`. Event `ledger.entry.posted` `{ typeId,
  id, kind, legalEntityId }`; returns `ctx.store.get`.
- `reverse.ts` (imports `@erp/records/system`): `reverseEntry(ctx, { id, date?, description?,
  commandId })` (D13): `post` allowed; posted (`not_posted`), not reversed (`already_reversed`), kind
  `manual` or `opening` (`use_source` for source kinds, `not_reversible` for `reversal`); date
  default the original's when open, else `period_locked` at `date`; one change: `claimCommand`,
  `createSystemEntry` (kind `reversal`, `reverses`, swapped lines, description "Reversal of <number>"
  from the catalog), `writeSystemColumns` of the original (`status` reversed, `reversed_by`),
  `completeCommand`. Event `ledger.entry.reversed` `{ id, reversalId }`. `reverseSystemEntry(c,
  entryId, { kind, date, source })` does the same for T18A without the action check.
- `balances.ts` (imports `@erp/records/system` for the edge-day totals):

```ts
interface SumsQuery { legalEntityId: string; from: string | null; to: string;   // inclusive; from null = since the beginning
  accountIds?: string[]; costCenterId?: string; projectId?: string; partnerId?: string; taxCode?: string }
fullLedgerReader(policy: AccessPolicy, types: LedgerTypes): boolean;          // D9
ledgerSums(ctx: RequestCtx, q: SumsQuery): Promise<{ engine: 'balances' | 'records'; currency: string; rows: SumRow[] }>;
ledgerSumsSystem(c: SystemCtx, q: SumsQuery): Promise<SumRow[]>;              // balances engine, for jobs (SIE export)
verifyBalances(db: TenantDb, legalEntityId?: string): Promise<{ accountId: string; month: string; stored: [number, number]; lines: [number, number] }[]>;
```

  The engine choice is D10; a query with a dimension, partner or tax code always uses records.
  `verifyBalances` reads both sides with system reads and returns differences (none expected).
- `settings.ts`: `ledgerSettings(db, entityId)`, `setLedgerSettings(ctx, input)` (one change; roles
  must be keys of `ACCOUNT_ROLES` (`unknown_role`) and name live accounts whose kind the role allows
  (`role_kind`); `autopost_from` a date). Audit action `ledger.settings.set`.
- `tools/ledger/verify-balances.mjs`: for each tenant (or `--tenant <id>`), prints differences and
  exits 1 when any; a line of `docs/RUNBOOK.md`.

| Procedure | Feature | Who, effect | Input | Output |
| --- | --- | --- | --- | --- |
| `ledger.chart.starters` | `ledger.core` | member, read | `{}` | `{ charts: { id, name, country, accounts: number }[] }` |
| `ledger.chart.install` | `ledger.core` | admin, change (and create on the account type) | `{ chart: 'se-bas' \| 'generic', legalEntityId, commandId }` | `{ added: string[]; skipped: string[]; rolesSet: string[] }` |
| `ledger.entries.check` | `ledger.core` | member, read | `{ id }` | `{ debit, credit, difference, currency, issues: { path, code }[] }` (through the caller's store) |
| `ledger.entries.post` | `ledger.core` | action `post`, change | `{ id, expectedVersion, commandId }` | `RecordRow` |
| `ledger.entries.reverse` | `ledger.core` | action `post`, change | `{ id, date?, description?, commandId }` | `{ id, number }` |
| `ledger.settings.get` | `ledger.core` | member, read | `{ legalEntityId }` | `LedgerSettings` |
| `ledger.settings.set` | `ledger.core` | admin, change | `{ legalEntityId, expectedVersion?, patch: { accounts?: Record<string, string \| null>; autoPost?: boolean; autopostFrom?: string \| null } }` | `LedgerSettings` |

`LedgerSettings = { legalEntityId, chart, accounts: Record<string, string>, autoPost, autopostFrom,
roles: { key, kinds, usedBy }[], version }`. "Admin" is `grant: 'customize'`.

**Template content** (`templates/crm/objects/`, ids made once with `newId()` and kept):
`ledger_account.json`, `ledger_entry.json` (with the `autoNumber` of D6), `ledger_line.json`,
`ledger_cost_center.json` and `ledger_project.json` (`json` storage: `name` text required, `code`
text unique, `active` boolean); `ledger_pages.json`: pages "Chart of accounts" (list: number, name,
kind, report line, active; filter by kind), "Account" (form), "Journal" (list: number, date, kind,
description, total, status; filters by entity, status, kind, date), "Journal entry" (header form,
`ledger.lines`, `ledger.summary`, attachments field), "Cost centres", "Projects"; a navigation
section "Accounting"; every page `feature: 'ledger.core'`. `roles.json`: `admin` and `finance` every
right on the five types and `actions: { post }` on `ledger_entry` (`update` and `delete` of entries
and lines only `when` `status = 'draft'`); `sales`, `viewer` nothing.

**Client.** `BlockHooks` gains the optional member `ledger` (`check`, `post`, `reverse`, `settings`),
filled by the runtime provider. Blocks (feature `ledger.core`, lazily loaded, catalog namespace
`ledger`, logical directions):

- `ledger.lines` (the page's record is the entry): an editable table of lines through the record
  hooks (add, change, reorder by `position`, remove); account picker (live accounts, by number and
  name); debit and credit inputs in the entity's currency; cost centre, project, tax code; the
  running difference with `checkEntry`; read-only once posted.
- `ledger.summary`: debit, credit, difference and issues from `check` (drafts) or the stored total
  (posted); "Post" with a confirmation naming the series and the period; "Reverse" with a date
  (shown with the action and for kinds `manual`, `opening`); a link to the reversal or the original.

Page `apps/client/src/views/settings/ledger.tsx` at `/settings/ledger`: per entity, "Install a
starter chart" (when the tenant has no account), the role map (one select per role, grouped by
`usedBy`), automatic posting on or off and its start date.

### 4.3 T18A: automatic posting

`packages/server/src/ledger/sources/` (each file imports `@erp/records/system`):

```ts
interface LedgerSourceDoc { sourceId: string; legalEntityId: string; date: string; documentId: string | null }
interface LedgerSource {
  key: string;                               // 'invoice', 'payment', 'payment_void'
  topics: readonly string[];                 // events that start it
  idOf(payload: Json): string | null;        // the source id in the event
  load(c: SystemCtx, id: string): Promise<LedgerSourceDoc & { data: unknown } | null>;
  build(c: SystemCtx, doc, map: AccountMap, prior: PostingRow[]): Promise<
    | { entry: Omit<SystemEntryInput, 'legalEntityId' | 'date'>; receivableBase: number }
    | { skip: string } | { issue: string; detail?: Json }>;
}
defineLedgerSource(def: LedgerSource): void;      // index.ts lists one file per source
ledgerSources(): readonly LedgerSource[];
loadAccountMap(c: SystemCtx, legalEntityId: string, settings): Promise<AccountMap>; // roles + tax accounts
```

- `invoice.ts` (topic `invoicing.document.posted`; skips other kinds of document): reads the invoice,
  lines and tax rows with `readChildren`; product revenue accounts with a system read of the products
  named; `invoiceEntry`; entry kind `invoice` or `credit_note`, date `issue_date`, source ref the
  number, description from the catalog with the customer's name; `document_id` the invoice (for a
  credit note, the credited invoice); `receivable_base` `±total_base`; when the credit closes the
  invoice (its `open_amount` is 0), the settlement line of D18.
- `payment.ts` (topic `invoicing.payment.recorded`): reads the payment row (`tenant.invoicing_payments`
  through `getTenantDb`, not record data) and its invoice; `bankBase` = the amount converted with
  `rateSourceFor(tenantId).rateOn({ from, to: base, day: paid_on })` (the same currency as base: the
  amount; no rate and none given at retry: issue `no_rate`); `clearedBase` = the amount converted at
  the invoice's `exchange_rate`; `paymentEntry`; settlement when the invoice's open amount is 0;
  kind `payment`, date `paid_on`.
- `payment-void.ts` (topic `invoicing.payment.voided`): `reverseSystemEntry` of the payment's entry,
  kind `payment_void`, dated the payment's `paid_on`; `receivable_base` the negation; no entry for the
  payment yet: `skip` `nothing_posted`.

`packages/server/src/ledger/autopost.ts` and job `ledger.autopost` (queue `automation`, feature
`ledger.autopost`, `onEvent` for every topic of every source): returns at once without ledger
types, settings for the entity, `auto_post`, or when the source's date is before `autopost_from`
(row `skipped`, `before_start`); otherwise one `ctx.commit`: insert or lock the posting row by
`(source, source_id)`; nothing to do when it is `posted`; `build`; `createSystemEntry`; row
`posted` with `entry_id`, `document_id`, `receivable_base`, `attempts + 1`. A refusal (`build`'s
issue, a `ValidationError` of posting such as `period_locked`, `account_missing`) writes the row
`failed` with the code and detail in a separate change and does not throw; any other error throws
(retried by the queue). Event `ledger.entry.posted` as manual posting.

Schedule `ledger.autopost.sweep` (`defineSchedule`, every 3,600 s): returns at once when the
feature is off or no entity has `auto_post`; lists posted invoices (system store, `posted_at` in the
last 7 days) and payments (`created_at` in the last 7 days) without a posting row, at most 500 per
run, and queues `ledger.autopost` for each with `jobEvent`; returns `again` when more remain.

| Procedure | Feature | Who, effect | Input | Output |
| --- | --- | --- | --- | --- |
| `ledger.postings.list` | `ledger.autopost` | member who reads the entry type, read | `{ state?: 'failed' \| 'skipped' \| 'posted', cursor? }` | `{ rows: Posting[]; nextCursor }` (50 per page) |
| `ledger.postings.retry` | `ledger.autopost` | action `post`, change | `{ id, rate?: string, date?: string }` | `Posting` (runs the build now, in the request) |
| `ledger.postings.skip` | `ledger.autopost` | action `post`, change | `{ id, reason }` (1 to 500 characters) | `Posting` (audited `ledger.posting.skip`) |
| `ledger.reconcile` | `ledger.autopost` | member who reads the entry type, read | `{ legalEntityId, from, to }` | `{ missing: { source, id, ref, date }[]; failed: number }` (at most 500 listed) |
| `ledger.postNow` | `ledger.autopost` | action `post`, change | `{ source, sourceId }` | `Posting` (for a missing one from `reconcile`) |
| `ledger.taxAccounts.list` | `ledger.autopost` | member, read | `{}` | `{ rows: { taxCodeId, code, category, outputAccountId, inputAccountId, reverseOutputAccountId, reverseInputAccountId, version }[] }` |
| `ledger.taxAccounts.set` | `ledger.autopost` | admin, change | `{ taxCodeId, expectedVersion?, outputAccountId?, inputAccountId?, reverseOutputAccountId?, reverseInputAccountId? }` | the row |
| `ledger.taxAccounts.installStarter` | `ledger.autopost` | admin, change | `{ chart }` | `{ mapped: string[] }` (tax codes whose code the starter maps, by account number) |

`retry` with `rate` passes it to the payment source as the rate of the day (`detail.rate`); with
`date` (only for `period_locked`) it books on that open day and records the date in `detail`.

Template: `product.json` gains `revenue_account` (reference to `ledger_account`); block node
`ledger.postingState` on the "Invoice" page; page "Unposted documents" (`ledger.postings`) in the
"Accounting" section. Blocks (feature `ledger.autopost`): `ledger.postingState` (the entry made for
the page's invoice, or its failure with Retry), `ledger.postings` (the list with Retry, Skip,
"Find missing" from `reconcile` and "Post now"). The settings page gains "Tax accounts" (per tax
code, the four accounts; "Map from the starter chart").

### 4.4 T18R: reports

`packages/server/src/ledger/reports/` (`trial-balance.ts`, `statements.ts`, `account-statement.ts`,
`journal.ts`), each over `ledgerSums` and the arithmetic of `@erp/ledger`. Fiscal years from the
entity's `fiscal_year_start_month` with `fiscalYearOf` (`@erp/money`). A range is at most ten years
(`range_too_long`); `from` after `to` is `invalid_range`. Every procedure needs read of the account
type with `number`, `name`, `kind` visible (`FORBIDDEN` reason `ledger_fields_hidden`).

| Procedure | Feature | Who, effect | Input | Output |
| --- | --- | --- | --- | --- |
| `ledger.reports.periods` | `ledger.reports` | member, read | `{ legalEntityId }` | `{ years: { label, start, end, months: { start, end, locked: boolean }[] }[] }` (from the first posted entry's year to next year) |
| `ledger.reports.trialBalance` | `ledger.reports` | member, read | `{ legalEntityId, from, to, includeZero? }` | `{ currency, engine, rows: { accountId, number, name, kind, reportLine, opening, debit, credit, closing }[], totals }` |
| `ledger.reports.balanceSheet` | `ledger.reports` | member, read | `{ legalEntityId, at, compareAt? }` | `{ currency, engine, assets: Section[], equityAndLiabilities: Section[], resultOfYear, resultEarlier, totals: { assets, equityAndLiabilities, difference }, compare? }` |
| `ledger.reports.incomeStatement` | `ledger.reports` | member, read | `{ legalEntityId, from, to, compareFrom?, compareTo?, costCenterId?, projectId? }` | `{ currency, engine, sections: Section[], subtotals: { key, amount, compare? }[] }` |
| `ledger.reports.accountStatement` | `ledger.reports` | member, read | `{ legalEntityId, accountId, from, to, cursor?, limit? }` (1 to 500, default 200) | `{ currency, opening, lines: { lineId, entryId, number, date, description, debit, credit, running }[], closing, nextCursor }` |
| `ledger.reports.journal` | `ledger.reports` | member, read | `{ legalEntityId, from, to, cursor?, limit? }` (1 to 200 entries) | `{ entries: { id, number, date, kind, description, total, lines: { account, number, name, debit, credit }[] }[]; nextCursor }` |

`Section = { line, label, amount, compare?, accounts: { accountId, number, name, amount, compare? }[] }`.
The account statement and the journal read lines and entries with `ctx.store.list` (the caller's
rows and fields only, sorted by `entry_date`, then entry number, then position); opening and closing
come from `ledgerSums`. The cursor carries the list cursor and the running balance at the page's end.

Blocks (feature `ledger.reports`): `ledger.trialBalance`, `ledger.balanceSheet`,
`ledger.incomeStatement` (settings `{ period?: 'fiscalYear' \| 'quarter' \| 'month' \| 'custom';
compare?: 'none' \| 'previousPeriod' \| 'previousYear'; showAccounts?: boolean }`; each shows an
entity and period bar of its own), `ledger.accountStatement` (settings `{ account: 'record' \|
'picker' }`); hook member `ledger.reports` (`periods`, `trialBalance`, `balanceSheet`,
`incomeStatement`, `accountStatement`, `journal`). Template: pages "Trial balance", "Balance sheet",
"Income statement", "Journal report" in "Accounting"; the "Account" page gains
`ledger.accountStatement` with `account: 'record'`.

Tool `tools/perf/ledger.ts` (`pnpm perf:ledger`): seeds database `erp_perf` (the K3 database, its own
marker row) with one entity of 2,000,000 posted lines (500,000 entries of four lines, 36 months,
300 accounts) through the posting path's SQL as the migrator (drafts, then posted in batches of
1,000 entries so the triggers run); then times `trialBalance` and `balanceSheet` for a fiscal year
through the procedure functions as a full reader, 50 runs each, and prints p95 (`--gate` exits 1
above 300 ms).

### 4.5 T18V: VAT

`packages/server/src/ledger/vat.ts`: `vatReport(ctx, { legalEntityId, from, to })`: through the
records engine (the caller's store), totals of `balance` over posted lines with a tax code, grouped
by `tax_code`, once per `vat_role` (four queries); the tax codes with `taxCodesAt(db, to)` (T15K) for
category and rate class (a code not found is a row with `category: null`, issue `unknown_code`);
`swedishVatBoxes` when the entity's country is `SE` (else `boxes: null`); the movement of every
account whose report line starts with `bs.vat.` (records engine); `check = { computed, accounts,
difference }`. `ecSales(ctx, …)`: lines with role `sales_base` and a code of category `K` or `AE`,
grouped by `vat_number` (if the store's `totals` refuses a text group, `store.list` in pages of
1,000 summed in code), with `ecSalesList`.

| Procedure | Feature | Who, effect | Input | Output |
| --- | --- | --- | --- | --- |
| `ledger.vat.report` | `ledger.vat` | member, read | `{ legalEntityId, from, to }` | `{ currency, rows: { taxCode, category, rateClass, salesBase, salesTax, purchaseBase, purchaseTax, issue? }[], boxes: { box, amount }[] \| null, accounts: { accountId, number, name, movement }[], check: { computed, accounts, difference } }` |
| `ledger.vat.ecSales` | `ledger.vat` | member, read | `{ legalEntityId, from, to }` | `{ rows: { vatNumber, country, goods, services, triangular }[] }` |

Blocks (feature `ledger.vat`): `ledger.vatReport`, `ledger.ecSales` (each with an entity and period
bar; months and quarters); hook member `ledger.vat`. Template page "VAT report" in "Accounting".

### 4.6 T18S: SIE

`packages/server/src/ledger/sie/` (`export.ts` and `import.ts` import `@erp/records/system`):

- `requestExport(ctx, { legalEntityId, yearStart, commandId })`: full ledger reader (D9; else
  `FORBIDDEN` reason `full_reader_required`); `yearStart` the first day of a fiscal year with posted
  entries; one change: the export row `queued` and `enqueueJob('ledger.sie.export', { exportId })`.
  More than 200,000 lines in the year: `VALIDATION` `too_large`.
- Job `ledger.sie.export` (queue `bulk`, feature `ledger.sie`): row `running`; system reads of the
  entity, the accounts, `ledgerSumsSystem` for `#IB`, `#UB` (year 0 and −1) and `#RES`, the entries
  of the year by number with their lines (pages of 1,000 entries); `writeSie4`; `storeFile` with kind
  `ledger_export`; row `done` with file id, bytes, SHA-256, `expires_at` now + 7 days; event
  `ledger.sie.exported`. Over 15 s: `failed` `too_slow`.
- Schedule `ledger.sie.cleanup` (every 86,400 s): rows `done` past `expires_at`: the file removed
  through T03's object store, row `expired`.
- `download(ctx, { id })`: the requester or an admin; full ledger reader again; `done` and not
  expired; `signDownload` for 5 minutes.
- `previewImport(ctx, { legalEntityId, file })` and `runImport(ctx, { legalEntityId, file, accounts,
  opening, commandId })`: base64 at most 5 MB; `parseSie` (issues → `VALIDATION` `sie_parse` with
  the line); accounts: new numbers created through the caller's store (kind from `#KTYP` `T` asset,
  `S` liability, `I` income, `K` expense, else by Swedish class; equity by number `20xx`; report line
  by class and number range from `@erp/ledger`); opening: `#IB 0` lines of balance accounts as one
  `createSystemEntry` of kind `opening` on the year's first day (`opening_unbalanced` with the
  difference; `opening_exists` when a posted `opening` entry of that day exists; `unknown_account`
  without `accounts`). Admin, create on the account type and `post`.

| Procedure | Feature | Who, effect | Input | Output |
| --- | --- | --- | --- | --- |
| `ledger.sie.export` | `ledger.sie` | full ledger reader, change | `{ legalEntityId, yearStart, commandId }` | `LedgerExport` |
| `ledger.sie.exports` | `ledger.sie` | member, read | `{}` | `{ exports: LedgerExport[] }` (the caller's; all for an admin; newest 50) |
| `ledger.sie.download` | `ledger.sie` | as above, read | `{ id }` | `{ url }` |
| `ledger.sie.preview` | `ledger.sie` | admin, read | `{ legalEntityId, file }` | `{ program, company, orgNumber, years, accounts: { number, name, kind, exists }[], opening: { number, amount }[], openingDate, difference, issues }` |
| `ledger.sie.import` | `ledger.sie` | admin + create + `post`, change | `{ legalEntityId, file, accounts: boolean, opening: boolean, commandId }` | `{ accountsAdded: string[]; opening: { id, number } \| null }` |

Page `apps/client/src/views/settings/sie.tsx` at `/settings/sie`: export a fiscal year, the list of
exports with download, and import with a preview step.

### 4.7 T18W: workflows

Step type `ledger.post` (`packages/workflow/src/steps/ledger-post.ts`, line in the index; schema `{
type: 'ledger.post'; target: { kind: 'trigger' } | { kind: 'var'; name } }`; feature
`ledger.workflows`; refs the entry type) and its runner (`packages/server/src/workflows/steps/
ledger-post.ts`): `postManualEntry` with the run principal's store and actor and the step run's
command id; a refusal is `fail` with its code; a transient error throws. Form
`packages/builder/src/workflows/steps/ledger-post.tsx`. Template `ledger_workflows.json` (`enabled:
false`): "Approve journal entry" (button trigger on `ledger_entry` while `status = 'draft'`; approval
by role `finance`; on approval `ledger.post`; on rejection a notification to the starter).

### 4.8 T18X: exports of ledger reports

The five report blocks of T18R and T18V get print definitions (`packages/print/src/blocks/ledger/` and
the screen side in `packages/blocks/src/blocks/print/` as T10A's recipe) so that `reports.export`
(T10B) writes them into a PDF and one sheet each into a spreadsheet. Their data comes from the same
server functions as the procedures, called with the output's user (T10B's `printAccess`), so an
export never shows more than the screen. The first step reads T10B's `export.ts`: if the print walk
has no way for a block to load its own data, the track adds one generic hook there
(`definePrintData(blockType, loader)`) and records it in `docs/ARCHITECTURE.md`.

### 4.9 Staff-only code

None. Staff switch the keys with the existing override tools; template upgrades use the existing
Upgrades screen; `tools/ledger/verify-balances.mjs` is a repository tool for the runbook.

## 5. Isolation, sign-in and permissions

Sign-in does not change. No grant key changes. New: eight tenant tables (three typed); four trigger
functions; system writes to record tables from server code; the named action `post` on the entry
type; a copy of line sums (`ledger_balances`) and a file of the whole ledger (SIE) served under the
full-reader rule; jobs on events of part 15.

**K1 cases** (inputs in `packages/server/test/isolation-inputs/ledger.ts`, cases in
`packages/server/test/isolation/part-18.test.ts`; A attacks, B is the victim):

| # | Track | Case |
| ---: | --- | --- |
| 1 | T18L | Row factories for the three typed tables, `ledger_balances`, `ledger_settings` (the table-driven suite proves A cannot read, insert, update or delete B's rows) |
| 2 | T18L | As the client role in A: a line naming B's entry is refused `DOCUMENT_PARENT`; posting an A entry whose line names B's account is refused `LEDGER_ACCOUNT`; the balances trigger of an A posting writes only A's rows; `ledger_account_guard` ignores B's lines |
| 3 | T18L | `ledger.entries.post`, `reverse`, `check`, `chart.install`, `settings.*` in A with B's ids: `NOT_FOUND`, the same as for a random id; B unchanged |
| 4 | T18L | `ledgerSums` in A (both engines) never counts B's rows; `verifyBalances` in A reads only A |
| 5 | T18L | Counters: A and B with the same pattern; postings in A do not advance B's series |
| 6 | T18A | Row factories for `ledger_tax_accounts`, `ledger_postings` |
| 7 | T18A | `tenant job ledger.autopost`: an event of A naming B's invoice or payment id makes no entry and reads nothing of B; `tenant job ledger.autopost.sweep` in A lists only A's documents |
| 8 | T18A | `ledger.postings.*`, `reconcile`, `postNow`, `taxAccounts.*` in A with B's ids: `NOT_FOUND`; B unchanged |
| 9 | T18R | Every `ledger.reports.*` in A with B's entity or account id: `NOT_FOUND`; figures of A unaffected by B's postings |
| 10 | T18V | `ledger.vat.*` in A with B's entity: `NOT_FOUND`; B's lines with the same tax codes not counted |
| 11 | T18S | Row factory for `ledger_exports`; `tenant job ledger.sie.export` with A's payload naming B's export id writes nothing; `tenant job ledger.sie.cleanup` removes only A's files; `download` of B's export from A: `NOT_FOUND`; the stored file is under A's prefix |
| 12 | T18S | An SIE import in A whose accounts or balances match B's creates only A rows |
| 13 | T18W | The step `ledger.post` in A whose target is B's entry: the step fails `not_found`; B unchanged |

**K2 cases** (`packages/permissions/test/matrix/part-18.test.ts`):

1. (T18L) Every admin procedure without `customize`: `FORBIDDEN`; every procedure with its feature
   off: `NOT_FOUND`.
2. (T18L) A person's `records.update` with values for system fields of an entry or line: ignored;
   `records.update` or `remove` of a posted entry or its line: `document_posted`; changing the number
   or kind of a used account, or removing it: `account_in_use`.
3. (T18L) `ledger.entries.post` and `reverse` without the action `post`: `FORBIDDEN`; with it but
   without read of the entry: `NOT_FOUND`; reversing an `invoice` entry: `use_source`.
4. (T18L) The engine rule (D9): a full reader gets `engine: 'balances'`; a role with a row rule on
   lines (cost centre X only) gets `engine: 'records'` and sums of its own lines only; a role with
   `debit` hidden gets `FORBIDDEN` `ledger_fields_hidden`; a role with `account.name` hidden on
   accounts gets `records`.
5. (T18A) `postings.retry`, `skip`, `postNow` without `post`: `FORBIDDEN`; `taxAccounts.set` without
   `customize`: `FORBIDDEN`; `postings.list` without read of the entry type: `FORBIDDEN`.
6. (T18R) Each report for a role without read of accounts: `FORBIDDEN`; the account statement and
   journal for a role with a row rule list only its rows.
7. (T18V) The VAT report for a role with a row rule counts only its lines; with `balance` hidden:
   `FORBIDDEN`.
8. (T18S) `sie.export` and `download` for a role that is not a full reader: `FORBIDDEN`
   `full_reader_required`, also when the role changed after the export was made; `import` without
   `post` or without create on accounts: `FORBIDDEN`.
9. (T18W) A workflow running as a role without `post`: the step fails `forbidden`.

**What the independent reviewer must examine** (an agent that did not see the work; Fable at
`high`, `docs/REQUIREMENTS.md` section 12):

1. (T18L) `1800` to `1803`: every refusal of `ledger_entry_check`, `ledger_account_guard` and
   `ledger_balances_guard` against a statement that tries it as the client role; that the balance
   setting is reset; the row-security reads; grants and factories.
2. (T18L) `post.ts`, `reverse.ts`: the action check, every write a system write inside one change,
   `assertPeriodOpen` before the number, the copy columns of lines; the permissions.md §6.1
   additions.
3. (T18L) `balances.ts`: `fullLedgerReader` against every shape of `TypePolicy` the merged code has
   (row conditions, unit and group rules, tags, `via`); that the balances engine is never used for a
   restricted reader or a filtered query; the permissions.md §5.2 wording.
4. (T18A) `autopost.ts` and the sources: system reads only of the event's own tenant, the unique
   posting row, the failure path, the sweep's bound; §6.1 additions.
5. (T18S) The export job and `download` (full reader at request and at download, expiry, the file
   kind and prefix), the import (caller's store for accounts, `post` for the opening entry); §5.2 and
   §6.1 additions.
6. Every changed frozen clause of section 6 against the code.

## 6. Frozen contract clauses changed

Each change is made by the step that needs it, which runs `pnpm contract:record` and appends its
`- CONTRACT` line to `docs/DECISIONS.md`; its review report names the file; `node
tools/checks/frozen.mjs --reviewed` passes at the track's end.

| Track | File | Clause | New wording (in substance) | Why |
| --- | --- | --- | --- | --- |
| T18L | `docs/contracts/tenancy.md` | §1.4 | `rt_ledger_account`, `rt_ledger_entry`, `rt_ledger_line`: no `DELETE`; `ledger_balances`: `SELECT, INSERT, UPDATE`, written only by the posting trigger. | D2, D5 |
| T18L | `docs/contracts/records.md` | §6.8 to §6.10 (the database refusals T15D listed) | Also `account_in_use`, `entry_unbalanced`, `entry_line`, `entry_account` as `ValidationError`. | D4, 3.1 |
| T18L | `docs/contracts/permissions.md` | §5.2 | A new sentence: "Ledger balances (`tenant.ledger_balances`) are sums of posted journal lines. They are read only for a caller whose policy allows `read` of the journal line type and of the account type with no condition and hides none of the fields the sums use or group by (`fullLedgerReader`, recomputed on every request); every other caller gets ledger figures from `totals` of its own store." | D9 |
| T18L | `docs/contracts/permissions.md` | §6.1, §6.2 | Three more importers: `packages/server/src/ledger/post.ts`, `reverse.ts`, `balances.ts`; `system-importers.allow.json` with them. | D4, D10 |
| T18A | `docs/contracts/tenancy.md` | §1.4 | `ledger_postings`: `SELECT, INSERT, UPDATE`. | 3.2 |
| T18A | `docs/contracts/permissions.md` | §6.1, §6.2 | Importers `packages/server/src/ledger/autopost.ts`, `packages/server/src/ledger/sources/invoice.ts`, `payment.ts`, `payment-void.ts`. | D16 |
| T18S | `docs/contracts/tenancy.md` | §1.4 | `ledger_exports`: `SELECT, INSERT, UPDATE`. | 3.3 |
| T18S | `docs/contracts/permissions.md` | §5.2 | Ledger export files (SIE) are made and downloaded only for full ledger readers, checked at the request and again at the download. | D19 |
| T18S | `docs/contracts/permissions.md` | §6.1, §6.2 | Importers `packages/server/src/ledger/sie/export.ts`, `import.ts`. | D19 |

If T15D's wording of the refused-database-codes clause sits in another paragraph number when T18L
runs, the step changes that paragraph. Not changed: `field-types.test.ts`, `expr-cases.json`,
`store-cases.json`, `storage-layout.test.ts` (no new field type; `rt_sample` untouched).

## 7. What people using the app notice

At each release: nothing. The migrations add empty tables; no key is on; no template object arrives
before staff apply the upgrade.

With the keys on and the upgrade applied: an "Accounting" section with Chart of accounts, Journal,
Cost centres, Projects, Unposted documents and the reports; Settings gains Ledger and SIE. A posted
entry cannot be edited or deleted; the screen offers a reversal for manual entries and points
automatic entries to their invoice or payment. Posting into a locked month is refused with the month
named. An invoice page shows its ledger entry. The periods page (part 15) already lists the area
`ledger`; locking `all` through a year's last day closes the year.

Kept small by: no stored data changed; no interruption; blocks and pages lazily loaded (K6); the
auto-post job returns at once for tenants without the ledger; reports read monthly balances.

## 8. Stand-ins and lines for `docs/HUMAN_TODO.md`

No outside service, so no stand-in.

Lines (each marked with its track, written by that track's documents step):

- T18L, section 1: "Decide which plans get `ledger.core`, `ledger.autopost`, `ledger.reports`,
  `ledger.vat`, `ledger.sie`, `ledger.workflows`; then apply the CRM upgrade that carries
  accounting. Turn on `ledger.autopost` only after a tenant's roles are mapped."
- T18P, section 9: "A Swedish accountant checks the starter chart `se-bas` in
  `packages/ledger/src/starter.ts` against the current BAS chart (and BAS-kontogruppen's terms of
  use for its numbering), and the box mapping in `vat.ts` against Skatteverket's VAT return (SKV
  4700)." When the builder could not reach the pages, also: "The SIE 4 labels and encoding in
  `packages/ledger/src/sie.ts` were written from memory; confirm them with SIE-gruppen's format
  description."
- T18S, section 9: "Import one exported SIE 4 file (`pnpm ledger:sie-sample` writes
  `docs/samples/ledger/sample.se`) into a Swedish accounting program, or check it with SIE-gruppen's
  test tool, once."
- T18V, section 12: "Before a tenant files from the VAT report, a Swedish accountant compares one
  quarter of the report with a return made by hand."

## 9. Tests and measurements

| Track | Suite | Proves |
| --- | --- | --- |
| T18P | `packages/ledger/test/` | kinds, roles, report lines; both starter charts sound (numbers unique, kinds fit lines, every role mapped to an account of an allowed kind); `checkEntry` cases; the invoice rule on at least 60 cases (every category, credit notes, product accounts, missing roles) and 5,000 generated invoices that always balance (KP1); the payment rule with gains, losses, refunds, settlement; `splitRange`, `trialBalance`, `balanceSheet` (difference 0 on 1,000 generated ledgers), `incomeStatement`; VAT boxes on 40 cases; SIE write and parse round trip on fixed ledgers and 200 generated ones, and the 256 bytes of code page 437 (KP2) |
| T18L | `packages/db/test/ledger/guards.test.ts` | as the client role: unbalanced, one-line, wrong-currency, inactive-account postings, line changes after posting, balance writes, used-account changes (KL2: 100 % refused) |
| T18L | `packages/server/test/ledger/` | post (every refusal, repeat-safe), reverse, install chart twice, settings; `balances.test.ts` 2,000 random postings and reversals over three entities and two fiscal years, 50 at a time, then `verifyBalances` empty (KL1); `gap-free.test.ts` 200 parallel postings in one scope of which 20 are unbalanced: 180 consecutive numbers (KL3); `post-latency.test.ts` 50 lines p95 at most 800 ms (KL4); both engines |
| T18L | `packages/blocks/test/ledger/`, `e2e/ledger.spec.ts` | the blocks; install the Swedish chart, write an entry of three lines, see the difference, post, see the number, reverse; the pages in the accessibility scans |
| T18A | `packages/server/test/ledger/autopost/` | each source; the job with repeated events; failures and retry with a rate and a date; skip; sweep; reconcile; `complete.test.ts`: 500 random invoices, credit notes, payments and voids in three currencies, every event delivered twice: exactly one entry each, 0 missing (KA1), every receivable of a closed invoice 0 in base currency (KA2) |
| T18A | `e2e/ledger-autopost.spec.ts` | post an invoice, see its entry; a payment; a failure for an unmapped role, map it, retry |
| T18R | `packages/server/test/ledger/reports/` | each report on fixed ledgers; `engines.test.ts` 100 generated ledgers: balances and records engines equal for a full reader (KR2); restricted readers; the cursor |
| T18R | `tools/perf/ledger.ts` | KR1 |
| T18R | `e2e/ledger-reports.spec.ts` | the four report pages with a period change and a comparison |
| T18V | `packages/server/test/ledger/vat.test.ts`, `e2e/ledger-vat.spec.ts` | the report and boxes on 40 fixture ledgers computed by hand (KV1); unknown codes; the EC list |
| T18S | `packages/server/test/ledger/sie/`, `e2e/ledger-sie.spec.ts` | export of a fixture year equals a golden file; export of 100,000 lines within 15 s (KS1); download rule; preview and import (chart, opening, every refusal); round trip export → import into an empty tenant gives the same trial balance |
| T18W | `packages/server/test/workflows/ledger-post.test.ts` | the step and the template workflow |
| T18X | `packages/server/test/reports/ledger-export.test.ts` | each block in a PDF (stand-in renderer) and a spreadsheet; a restricted user's export equals their screen |
| all | `isolation/part-18.test.ts`, `matrix/part-18.test.ts` | section 5 |

KPIs of the part: K1 0 leaks, every new table, procedure and job covered (T18L, T18A, T18R, T18V,
T18S, T18W). K2 100 % (same tracks). K3 not measured: no change to how records are listed (T18L only
adds codes to the store's error map). K4 0 failed requests (T18L, T18A, T18S add migrations). K5
unchanged. K6 not worse (blocks lazy). Part KPIs: KP1 posting rules and report arithmetic 100 % of
fixed and generated cases; KP2 SIE and code page 100 %; KL1 balances equal line sums, 0 differences;
KL2 100 % of attack statements refused; KL3 0 gaps and 0 duplicates; KL4 posting 50 lines p95 at most
800 ms; KA1 0 missing and 0 duplicate automatic entries; KA2 closed invoices leave 0 on receivables;
KR1 trial balance and balance sheet of a fiscal year at 2,000,000 lines p95 at most 300 ms; KR2 both
engines equal; KV1 100 % of VAT fixtures; KS1 a year of 100,000 lines exported within 15 s.

Each spec names its acceptance commands; the common form is
`pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6 --strict`
with the suites that apply to the track.

## 10. Interfaces other parts rely on

Stable from the merge of the named track. Parts 16 and 17 post stock and purchase documents to the
ledger with these; no other part builds on the ledger.

**Package `@erp/ledger` (T18P).**

- `EntryLine`, `checkEntry`, `mergeLines`, `reverseLines`; `AccountMap`; `ACCOUNT_ROLES` with the roles
  of 4.1 (part 16: `inventory`, `cogs`, `stock_adjustment`; part 17: `payables`, `purchases_goods`,
  `purchases_services`, `grni`, `purchase_variance`, `input_vat`); a part that needs another role adds
  it to `ACCOUNT_ROLES` and its starter accounts to `starter.ts` (one line each).
- Posting rules are pure functions in `src/rules/<source>.ts` returning `RuleResult`; part 16 adds
  `rules/stock.ts`, part 17 `rules/purchase.ts` and `rules/supplier-payment.ts`.
- `swedishVatBoxes(figures)`: part 17 fills the purchase boxes (`20` to `24`, `30` to `32`, `50`, `60` to
  `62`) from `purchase_base` and `purchase_tax` figures by category inside the same function, with
  test cases; `48` and `49` already count `purchase_tax`.

**Posting (T18L).**

- `createSystemEntry(c: SystemCtx, input: SystemEntryInput): Promise<{ id, number }>` from
  `packages/server/src/ledger/post.ts`, inside the caller's change; amounts in the entity's base
  currency; refusals as `ValidationError` codes of 4.2 (`period_locked`, `unknown_account`,
  `inactive_account`, `unbalanced`, `currency_mismatch`, `archived_entity`).
- `reverseSystemEntry(c, entryId, { kind, date, source })` from `reverse.ts`.
- Entry kinds are free text matching `^[a-z][a-z_]{0,29}$`: part 16 uses `stock`, part 17
  `purchase_invoice`, `purchase_credit`, `supplier_payment`; each adds the option to the `kind`
  choice of `ledger_entry.json`. No migration.
- Lines carry `tax_code` and get `vat_role` at posting (D17): purchase lines on expense or asset
  accounts with an input tax code become `purchase_base`; lines on accounts of report line
  `bs.vat.input` become `purchase_tax`.
- Period areas: the ledger checks `ledger` (and `all`); part 16's `inventory` and part 17's
  `purchases` locks guard their own documents.
- Types: `ledgerTypes(schema)` from `context.ts`; tables `rt_ledger_account`, `rt_ledger_entry`,
  `rt_ledger_line`; type keys `ledger_account`, `ledger_entry`, `ledger_line`, `ledger_cost_center`,
  `ledger_project`.
- Settings: `ledgerSettings(db, entityId)`; `tenant.ledger_settings.accounts` (role → account id).
- Figures: `ledgerSums(ctx, q)`, `ledgerSumsSystem(c, q)` from `balances.ts`; `fullLedgerReader`.
- Event `ledger.entry.posted` `{ typeId, id, kind, legalEntityId }`, `ledger.entry.reversed` `{ id,
  reversalId }`.

**Automatic posting (T18A).**

- `defineLedgerSource(def)` (4.3) with a file under `packages/server/src/ledger/sources/` and a line in
  its `index.ts`; the file is added to permissions.md §6.1 by the part that adds it. The job
  `ledger.autopost` picks up its topics; its K1 case is part 18's (the job is one), plus the part's own
  case for its source.
- `loadAccountMap(c, entityId, settings)`; `tenant.ledger_tax_accounts` (input and reverse-charge
  accounts for part 17); `tenant.ledger_postings` with `document_id` and `receivable_base` (part 17
  keeps payables the same way with its own `document_id`; the column name stays).
- `ledger.postings.*` list every source; the "Unposted documents" page shows them.

**Names.** Feature keys, procedures, events and jobs start with `ledger.`; catalog namespace `ledger`;
file kind `ledger_export`; record type keys of 10 above.

**Assumed about parts not merged.**

- T15D (`docs/design/part-15.md` 4.4, 10): `TYPED_TABLES` with a file per module, `typedTable`,
  `documentTypeOf`, `fieldOfColumn`, `isSystemField`; `document_guard`, `document_line_guard` with the
  arguments of part 15 3.2; `erp.document_write`; `lockDocument`, `readChildren`, `writeSystemColumns`,
  `insertSystemRows`, `takePostingNumber` in `@erp/records/system` (`insertSystemRows` also on a
  document table and on a line table of user rows); `autoNumber.at: 'post'`; `assertPeriodOpen`,
  `fiscalPeriodOf`, `finance.periods.*` listing any area; the store's map of database errors.
- T15I: `rt_invoice`, `rt_invoice_line`, `rt_invoice_tax` and their fields as part 15 section 10
  "Invoices"; `tenant.invoicing_payments`; events `invoicing.document.posted`,
  `invoicing.payment.recorded`, `invoicing.payment.voided`; the `finance` role and `product` type in
  the template.
- T15K: `tenant.tax_codes`, `taxCodesAt(db, day)`.
- Part 14: `getEntity`, `lockEntityCurrency`, `rateSourceFor`, `convertAmount`, `currencyDigits`,
  `fiscalYearOf`, the `legalEntity` field, `{FY}` with `perFieldId`.
- T12D: `TypeRule.actions`, `store.allows(typeId, action, recordId?)`, an absent key never allows.
- T03: `claimCommand`, `completeCommand`, the `attachment` field, `storeFile` with a free kind,
  `signDownload`, the object store's `remove`, unique fields; T02A: `defineJob`, `onEvent`,
  `defineSchedule`, `enqueueJob`, `jobEvent`, queues `automation` and `bulk`, `again`,
  `runJobsUntilIdle`, a K1 case per job; T02B: `store.totals` on typed tables.
- T08B, T08E: `defineStepType`, `defineStepRunner`, `StepContext.principal`, the template workflow
  format. T10B: `reports.export`, its print walk, `printAccess`.
- T11F (if merged): T18L adds `rt_ledger_account`, `rt_ledger_entry`, `rt_ledger_line`,
  `ledger_balances` (T18A `ledger_postings`) to `RETAINED_ON_DELETION`, but for a document table
  and its line tables, which the registry keeps without an entry (T15D, step S5a; `docs/HOWTO.md`,
  "Add a document table", point 6); T12I (if merged): the
  template marks `ledger_entry` and `ledger_line` `retainOnErasure: true`; TS10: never moves a typed
  table. Each is rule 10 of `autobuild/CHAIN.md`, not a need.

If an assumption does not hold when a step starts, the step uses the merged name and keeps the
behaviour described here; if the behaviour is missing, it stops and reports.

## 11. Corrections

- `autobuild/tracks.json`: replace T18 (26 steps) by eight tracks:
  - `T18P`, part 18, "Ledger package (charts, posting rules, report arithmetic, SIE)", groups "M5:
    package @erp/ledger", `needs: []`, 13 steps.
  - `T18L`, part 18, "Ledger core: accounts, journal entries, posting, balances", groups "M5",
    `needs: ["T15D", "T12D", "T18P"]`, 27 steps.
  - `T18A`, part 18, "Automatic posting of invoices and payments", groups "M5", `needs: ["T18L",
    "T15I"]`, 18 steps.
  - `T18R`, part 18, "Financial reports", groups "M5", `needs: ["T18L"]`, 15 steps.
  - `T18V`, part 18, "VAT report and EC sales list", groups "M5", `needs: ["T18L", "T15K"]`, 11 steps.
  - `T18S`, part 18, "SIE export and import", groups "M5", `needs: ["T18L"]`, 12 steps.
  - `T18W`, part 18, "Journal entries in workflows", groups "M5", `needs: ["T18L", "T08E"]`, 6 steps.
  - `T18X`, part 18, "Ledger reports exported", groups "M5", `needs: ["T18R", "T18V", "T10B"]`, 6
    steps.
  108 steps in place of 26. Branches `claude/final-build-t18p` … `-t18x`. T18P starts today.
- `T16` and `T17`: a part that posts its documents to the ledger needs `T18A` (sources,
  `createSystemEntry`, the roles); their designs decide whether they post.
- `docs/plan/BUILD_ORDER.md`, part 18: "Needs first" is L2 (T15D), F10's named actions (T12D), M2
  (T15I, for automatic posting only), the tax codes of part 15 (T15K, for the VAT report), F5 (T08E,
  for T18W) and F7 (T10B, for T18X). Size about 13 thousand lines of code and 10 thousand of tests, 108
  steps (table: 26).
- `docs/plan/DATA_MODEL.md` 6.3 and 6.4: the ledger tables of section 3 (`rt_ledger_account`,
  `rt_ledger_entry`, `rt_ledger_line`, `ledger_balances`, `ledger_settings`, `ledger_tax_accounts`,
  `ledger_postings`, `ledger_exports`).
- `autobuild/audit/code-facts-and-contracts.md`, row M5: frozen clauses are tenancy §1.4, records §6.8 to
  §6.10, permissions §5.2, §6.1 and §6.2 (section 6), not "None beyond L2".
- `docs/plan/ROADMAP.md`, M5: holds; filing stays out (decision 024); SIE is the Swedish exchange format
  of the ledger.

## Country packs re-cut (9 December 2026)

Owner decisions of 9 December 2026, afternoon, and its correction (`docs/DECISIONS.md`;
`docs/REQUIREMENTS.md` section 7): each legal entity keeps its books by the country pack of its country
(`docs/design/part-14.md`, "Country packs re-cut", P1 to P12): starter chart, tax accounts, tax return,
SIE. There is no generic chart: an entity in a country without a pack has no accounting
(`no_country_pack`). The full track table is in `autobuild/designs/recut-country-packs.md`.

| Track | Change | Needs (new) | Steps |
| --- | --- | --- | ---: |
| T18P | no starter charts, no Swedish boxes; `checkChart`; `gross_profit` (L1, L2) | | 13 → 12 |
| T18L | chart install from the pack and the `chart` applier; one chart per pack (L3); `requirePack` | + T14K, T14S | 25 → 26 |
| T18A | tax accounts keyed by pack and code; filled from the pack (L4) | | 17 |
| T18R | labels and income-statement layout from the pack (L2) | | 11 |
| T18V | the tax return from the pack's definition; purchase fixtures of T17V (L5) | + T14S | 9 → 10 |
| T18S | SIE only for packs listing `sie4`; imports into the entity's pack chart (L6) | + T14S | 11 |
| T18W, T18X | unchanged | | 5, 6 |

**L1. Charts are pack data.** D20 is replaced: `se-bas` is the Sweden pack's chart (T14S) and
`us-gaap-starter` the US pack's (T14U); `@erp/ledger` keeps the vocabulary (`ACCOUNT_KINDS`,
`REPORT_LINES`, `ACCOUNT_ROLES`) and gains `checkChart(chart)` returning `{ path, code }[]`
(`unknown_report_line`, `kind_report_line`, `unknown_role`, `role_unmapped`, `role_kind`,
`unknown_account`, `duplicate_number`, `bad_number`). `@erp/country-packs` holds the same key lists
(`REPORT_LINE_KEYS`, `ACCOUNT_ROLE_KEYS`) so it can validate packs without importing the ledger; T18L
proves the lists equal and that every registered pack's chart passes `checkChart`. Rejected: the pack
package importing `@erp/ledger` (it would wait for T18P and tie data to code); charts kept in the ledger
package (a new country would change core code).

**L2. Statements follow the pack.** `incomeStatement` adds `gross_profit` (`pl.revenue` − `pl.goods`);
T18R shows it for `statementLayout: 'by_function'` (US) and labels lines with the pack's `reportLabels`
(for example `bs.vat.output` "Sales tax payable"). Fiscal years from any month: `fiscalYearOf` (T14P)
and `fiscal_year_start_month` (T14E) already serve every report; nothing new.

**L3. One chart per pack, not per tenant.** D3 chose one chart per tenant and named what would change
it: entities that need charts with overlapping numbers. A tenant with a Swedish and a US entity is that
case. `rt_ledger_account` gains `pack_id text not null` (a system column; check `^[a-z]{2}$`) and the
unique index becomes `(tenant_id, pack_id, number) where deleted_at is null`. An account made by a
person takes the pack of the entity named in the save, or the only pack applied in the tenant
(`pack_required` otherwise). Posting refuses a line on an account of another pack than the entry's
entity (`account_other_pack`, also in `ledger_entry_check`). Settings map roles per entity to accounts of
its pack. Two entities of one country share their pack's chart, as D3 intended. Reports, SIE and the
account picker read the entity's pack only.

**L4. Tax accounts by pack and code.** `1810_ledger_tax_accounts.sql`: `tenant.ledger_tax_accounts`
(`tenant_id`, `pack_id text not null`, `tax_code text not null` check `^[A-Z0-9_]{1,12}$`,
`output_account_id`, `input_account_id`, `reverse_output_account_id`, `reverse_input_account_id`,
`version`, `updated_at`, `updated_by`; primary key `(tenant_id, pack_id, tax_code)`). Filled from the
pack's `chart.taxAccounts` by the `chart` applier and by `ledger.taxAccounts.fromPack`
(`.installStarter` is not built). `loadAccountMap` reads by the entity's pack. US sales tax goes to the
account of `US_ST`; jurisdictions are not split in the ledger (T15R reports them from invoice tax rows).

**L5. The tax return from the pack.** `ledger.vat.report` answers `boxes` from
`evaluateTaxReport(reportOf(pack, 'tax_return'), figures)` (or `null` when the pack has none), with
`returnId`; figures carry `purchaseKind` from the pack codes (T15K `taxCodesAt`); `ecSales` needs an
`ec_sales_list` report in the pack (`not_in_pack`). The purchase boxes of part 17 D24 are in the Sweden
pack's definition; T17V is removed and its fixtures run in T18V.

**L6. SIE belongs to the Sweden pack.** Export and import require `sie4` in the pack's `exports`; import
adds accounts to the entity's pack chart with kind and report line from `chart.classReportLines`.

**Isolation.** No new table; `pack_id` is a column of a table already protected. The reviewer of T18LS08
examines that the cross-pack refusal holds in the database as well as in the store.

**Corrections.** `autobuild/tracks.json` (chain session): T18L needs T14K and T14S; T18V and T18S need
T14S; step estimates as the table above. Section 10: "One chart per tenant" reads "one chart per pack in
a tenant"; `starterChart` is not an interface; `ledger_tax_accounts` is keyed by pack and code.
