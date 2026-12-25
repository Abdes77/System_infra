# Design of part 57: figures and advice

Tracks TFIG1 to TFIG9. Requirement ids `Q57.<n>`. Migrations 5700 to 5799. Home: chain C.
Source: `docs/REQUIREMENTS.md` section 24, `docs/research/dealership/inventory.md`, and the build
report there (ids 02.10, 17.08, 18.04 to 18.11, 24.08). Its functions are built; none of its texts,
screens or names are copied. Fitted to parts 52 and 56 on 25 December 2026.

Words used here. A **figure** is a number worked out from records: a count, a sum, a share. A
**sale** is whatever record type a company uses for something it won or lost: a deal, an order, an
assignment. A **unit** is one identifiable thing a company buys, holds, sells or services. **In
stock** means our own and here: `holding` is `own` and `received_on` is set (part 48, D19); own and not
here yet is **on its way**. Its **age** counts from the later of `acquired_on` and `received_on`, as `days_held` does. **Basis points** are hundredths of a percent: 926 basis points is 9.26 %. **Stored totals** are the sums the
record store keeps up to date for large record types (part 32).

Two example companies run through the text.

- **North** sells boats from two branches. It has units.
- **Plain** is a consulting firm with three legal entities. It has no units. Its "sale" is an
  assignment that was won or lost.

## 1. What this part delivers, and what stays out

A company sees how it is doing against what it planned, why, and what to do about it. Report pages
arrive by e-mail on a schedule, each made with the reader's own rights. Targets, budgets and
what-if scenarios stand beside real results and never change them. Sales, sellers, units, stock,
jobs, hours, parts and several legal entities each have their figures, and every figure opens the
records behind it. Deterministic rules point at old stock, thin margins and unbilled work, with the
evidence. The company's own sales can be compared with a public statistic. Help articles and a list
of first steps speak the industry's words.

What works without units (Plain): scheduled reports, plans and scenarios, sale and seller results,
job and hour figures, group totals, the work calculator, the advice on margin and unbilled work, the comparison with a statistic, and help. What needs units
(North): plan against outcome per unit, stock age, holding cost, the turnover calculator filled from
real stock, and the advice on old stock, prices and purchasing gaps.

What stays out:

- Dashboards, the report builder and sharing (18.01 to 18.03). They exist or belong to T10B and TAS5.
- Statutory group accounts. Group totals here are for management (D13).
- The market value of a unit (TBUY2), the buying calculation (TBUY1), the financing calculator (TFIN1).
- Forecasts made by a model, and any AI that judges a person.

## 2. Design decisions

**D1. No figure is stored; every figure is a question to the record store.** `store.totals` already
applies the caller's access rule and hidden fields, keeps an answer in memory for at most 60 seconds
between callers with the same rights, sums money per currency, and will answer from stored totals
(TS9B) when that is provably the same answer. This part asks it, or asks the owning module's own
query function, and adds arithmetic. *Reason:* `CLAUDE.md` forbids a second copy that skips the
access rule, and a second copy would drift. *Rejected:* a nightly table of figures: old by up to a
day, and either readable by everybody or needed once per role.

The path for a large company, in order:

1. Under 40,000 live records of a type: a live total.
2. From 40,000: stored totals of TS9B. Today they are planned only from blocks on published pages.
   This part adds a registration so that a module can ask for the shapes it needs (D2).
3. When neither fits, for example because a person's access rule cannot be mapped to stored totals:
   the live total runs under the store's 2 second guard. If it is stopped, the answer is
   `TOO_MANY_RECORDS` with the reason `preparing` (stored totals are being built) or `not_available`
   (they cannot serve this access rule). It does not advise a shorter period: no index helps a total,
   so that would promise what is not known. Never an estimate.

The one reading there is, K3: one statement, a count and one sum by one field over 2,000,000 records, took
553 ms once, live. At that speed the guard is reached near 7,000,000 records of one type. Each figure below says how many statements it needs.

**D2. Modules register the totals they need.** `defineTotalsDemand(key, (config, schema, settings) => TotalsShape[])`
in `packages/server/src/totals/demand.ts`. `wantedOf` in `totals/plan-tenant.ts` adds these shapes to
those of the pages. The limits of part 32 stay (8 per type, 24 per tenant, 4 dimensions, 10 measures);
shapes of pages come first. *Rejected:* a hidden page that holds blocks only so that the planner
sees them.

**D3. Values from another record type are kept on the sale or the unit by their owner.** `store.totals`
joins nothing. Margin, cost, extras and days held must therefore be fields of the record that is
summed. The platform has a safe way for that: a computed field with `stored: true` (T07D), hidden
together with its sources. This part reads such fields and never writes them. Section "What this part
uses of part 48" lists those of the unit. *Rejected:* reading 10,000 sales and adding up in the server.

**D4. A company says what its "sale" is.** One module setting, `figures.sales_source`, names the
record type and which field plays which role:

| Role | Field type | Needed |
| --- | --- | --- |
| `state` with `won` and `lost` option ids; optional `undone`, a sale that was won and called off later | choice | yes |
| `decidedOn` (when it was won or lost) | date | yes |
| `amount` | money | yes |
| `seller` | user | for seller figures |
| `orgUnit` | orgUnit | for branches |
| `legalEntity` | legalEntity (T14F) | for companies |
| `channel` | choice | for channels |
| `category` | choice | for the statistic |
| `cost`, `margin` | money | for margin |
| `marginShare` (basis points) | number | for the advice on thin margin |
| `extrasAmount`, `extrasCount`, `extrasMargin` | money, number, money | for extras |
| `unit` | reference to `unit` | for units |

Ids are stored, found once by key, as `packages/server/src/binding/by-keys.ts` does it for the inbox;
a field that is gone makes the setting stale and the figures answer `SOURCE_STALE` instead of a wrong
number. The section `figures` of the industry pack may propose the setting (`salesSource`); an admin confirms
it, or sets it by hand, with or without a pack. *Rejected:* a fixed "sale" type: it would not fit Plain, and the word of one template would
enter the packages, which the check `no-crm-code` refuses.

**The money family.** `cost`, `margin`, `marginShare`, `extrasMargin` of a sale, and `cost_total`, `cost_expected`, `cost_over` of a unit (one field tag, `unit_cost`), belong together:
from two of them the third follows. A measure of the family is given only when the caller may see **all** of the family that is bound. `figures.source.set` returns the
issue `family_split` when a role hides one and not the others.

**D5. A scheduled report is one export per reader, not one file for all.** At the moment of
sending, each reader's access is built by `recipientAccess` and the page is made through the same
path as a report export (`exportReport`, T10B): their roles now, their export rule, their hidden
fields. *Rejected:* one file made as the sender. It would carry the sender's rights to everybody.

- A reader must be a member of the workspace. An address without an account is refused with
  `recipient_not_member` (open question C57-1). A portal user is not a member and is refused too.
- A reader who left gets nothing. The delivery is `skipped`, code `left`, and the schedule's owner is
  told once.
- A reader whose configuration does not hold the page gets nothing: `skipped`, code `no_access`.
- When nobody is left, the schedule pauses with the code `nobody_left`.
- When the owner leaves, the schedule goes on, because no right of theirs is used. Holders of the
  grant `customize` are told once and can take it over.
- Anyone may schedule a report for themself. Naming others needs the grant `customize`.

**D6. Once per period and reader.** A firing writes one row per reader into `tenant.report_deliveries`,
unique by schedule, period and person. A second run of the firing finds the rows and adds none. The
file is stored first (`tenant.print_outputs`, kept 7 days, readable by that person only) and the mail
is sent with those same bytes and the key `report:<delivery id>`. *Reason:* the mail provider answers
409 when a key comes back with another content; a PDF made twice is not the same bytes. The provider
keeps a key for 24 hours, so a delivery that could not be sent within 20 hours of its first attempt
becomes `failed`, code `too_late`, instead of risking a second mail. After the first attempt to send, the file is built again in one case only: the reader's rights have changed (4.5, step 3); what the provider then says about the key is handled there. *Rejected:* building the file
again on each attempt.

**D7. The clock of a schedule is the company's.** The time zone is that of the chosen legal entity,
else of the default one (`tenant.legal_entities.time_zone`, T14E, in main). Periods are calendar periods, except `fiscal_year_to_date` and `last_fiscal_year`, which follow the entity's `fiscal_year_start_month`.

- `nextRunAt` of `packages/workflow/src/schedule.ts` gives the next time for day, week and month, and
  already handles the two clock changes: a time that does not exist becomes the first minute that
  does, a time that comes twice is used the first time.
- It allows month days 1 to 28 only. "Last day of the month" is added in
  `packages/server/src/report-schedules/next.ts` with `zonedInstant` of `@erp/scheduling`.
- The period is worked out from the time the firing was due, not from when it ran. A report due on
  1 February that runs three hours late still covers January.
- A firing missed for longer than a day is not made up, except for the last one: after an outage the
  latest due firing runs, the ones before it are not sent; the schedule's `last_code` becomes `missed` and its owner is told how many.
- To spread the load, a schedule's mails leave within ten minutes after its time; the offset comes
  from the schedule's id and never changes.

**D8. A report says what it lacks.** A small registry, `defineFigureSource`, lets each source of data
say whether it is complete for a period: a failed or paused scheduled import, a connection in error, an import
still running, postings that failed, a period that has not ended. The build itself adds: rows cut
off, a total that was too slow, fields hidden from this reader. The list stands on the first page of
the PDF and in the mail as short sentences with a date. It names a record type only when the reader
may read it.

**D9. The AI picks; the code writes the sentences.** The server first makes a list of statements from
the same tables this reader's PDF shows, each true by calculation: "Branch South fell from 40 to 31
(-22.5 %)". The model gets the statements with ids and answers with at most five ids in an order. The
code prints those statements from the text catalog, in the reader's language, under a heading that says
an AI chose them. *Reason:* no number, direction or comparison can be wrong, a hostile customer name
cannot change a sentence, and it works in every language of the catalog. *Rejected:* free text with
placeholders for numbers, checked afterwards: the numbers can be checked, but not the words "a strong
month" or "because". When the model fails, is late (6 seconds) or the day's allowance is used up, the
summary is left out, the report still goes, and one line says so.

- Statements are made only from groups by choice, branch, legal entity and period. Never by person,
  customer or free text. So no name of a person reaches the model, and the AI judges nobody.
- The call uses `askModel` with a zod output, the task `reports.summary` in `AI_TASKS`, the counter
  `countDaily`, and the EU route when the workspace has `ai.route_eu`.

**D10. Plans have their own two tables.** `tenant.figure_plans` and `tenant.figure_plan_lines`.
*Reason:* a yearly plan is people times months times measures, saved, copied and replaced as one, and
unique per person, month and measure. The record store has neither a unique key over several fields
nor one change over several records. A plan holds no record data, only targets somebody typed.
*Rejected:* a record type "target": 14,400 records for 300 people, each with its own version, and a
double line after a double click.

- One exception to D1, on purpose: a plan **copied from results** holds last year's real totals as targets, and is then read by the plan's rule. The copy is written to the audit log with
  its measures and number of lines, and takes lines of persons only when the copier may see figures of people (D11).

- A month belongs to the fiscal year of the legal entity (`fiscal_year_start_month`).
- "Copy last year" copies the plan or the real results of the year before, with a change in percent.
- A scenario is a plan of kind `scenario` with its assumptions: up to 20 lines, one per category, each with volume, price and margin share, so that the mix can be varied too. It is worked out by a pure function
  and stored only in these tables. No code path leads from a scenario to a sale, a price or an entry.

**D11. A person sees their own figures; others' figures need a permission and a setting.** One rule for every figure, target, actual and entry about a person other than the caller: it is given
only when the setting `figures.people` is on **and** the caller holds the named action `people_figures` on the record type it is worked out from (the bound sale type; for hours the work order type).
An absent action means nobody has it. The setting wins over the action.

- The query runs under `actionPolicy(policy, 'people_figures')`, worked out from the person's **own** policy (D12 says why this matters in a file). So an action with a condition ("only my branch") gives exactly the rows it holds for.
- A plan editor may type a target for a person without it, but does not read the lines or actuals of others. Saving leaves lines the editor cannot see as they are and says how many.
- A rank is given only to someone who holds both, because a rank is a statement about the others.
- The entries behind a share of hours are given for one's own time, and for others only with both. Without them a share comes with totals per branch.
- *Currency.* Amounts per person are converted to one currency before a share or a rank is worked out: `currency`, by default the base currency of the default legal entity, at the rate of the last day of each month (4.6 says how many statements that takes). If a rate is missing, shares and ranks are absent for everybody, with a note.
- Honest limit: a person who may read all sales can count them in a list. The rule decides what the platform prepares, not what the records reveal.

- *Worker monitoring.* From memory, to be checked by a lawyer in each country: GDPR (information,
  purpose, balance of interests), the Swedish co-determination act (MBL section 11, negotiate before
  an important change), the German works council's right (BetrVG section 87(1) number 6). The setting
  that turns on figures per person shows a text about this, and the date and person who turned it on are kept.
- *EU AI Act.* Annex III point 4(b) lists AI that monitors and evaluates workers as high-risk (content
  from memory). Law firms report that the omnibus of 2026 moved the duties of Annex III to 2 December
  2027 ([Orrick](https://www.orrick.com/ja-JP/Insights/2026/07/EU-AI-Act-Update-Digital-Omnibus-Finalizes-8-Compliance-Changes));
  the official journal was not checked. No AI in this part gets a figure about a person, so the case does not arise.

**D12. One function per figure, and every way out calls it.** A figure is declared once: `defineFigure({ key, feature, params, run(f, params) })`. `f` is a `FigureCtx`: the tenant's database, the
access (configuration, schema, policy), the store, the person, language, zone and time. Its members have the names of the request's context, so a module's query function takes it as `ctx`. The result is a `FigureTable`: columns, rows, notes, sentences.

- On screen and for the assistant the procedure builds `f` from the caller's access.
- In a PDF, a spreadsheet and a scheduled report the block `report.figures` asks for it. There `f` is built from `exportAccess` (`packages/server/src/print/access.ts`): the export rule, a store without memory.
- `f` also carries `people: { policy, store } | null`, the access for figures of other persons; `null` when the setting is off. On screen its policy is `actionPolicy(p, 'people_figures')`, in a file `intersectPolicies(actionPolicy(p, 'export'), actionPolicy(p, 'people_figures'))`, both from the person's own policy `p`.
  It cannot be made from the export policy: the result of `actionPolicy` has no named actions any more, so asking it for `people_figures` refuses everybody.
- `runFigure` is the one function that runs a figure, for a procedure and for the print loader. It asks for the figure's feature and for the stop of that feature. While stopped, a page shows the stop's text, and a file leaves the block out and says so in its notes.
- A measure whose fields are hidden is absent: no zero, no dash with a hint. The same holds for sorting, ranks, targets of margin and the rules of advice.
- An amount read from a function of part 48 is absent when it is hidden and `null` when there is none. An absent one is unknown: what needs it is absent too, and it never enters a sum as zero. One that is `null` is left out of the sum, and the number of those left out is said.
- A workflow has no step that reads a figure, so there is nothing to prove there.

*Rejected:* a second function for print: it would drift, and the riskiest way out would be the least tested.

**D13. Group totals are management totals.** The income statements of the legal entities the caller
may read (`ledger.reports.incomeStatement`, T18R) are added by report line. The lines
(`REPORT_LINES` in `packages/ledger/src/accounts.ts`) are the same for every country's chart of
accounts, so different charts need no mapping of our own.

- *Own companies.* The admin links each legal entity to the customer and supplier records that stand
  for it (setting `figures.own_parties`). The server suggests links where the VAT or registration
  number is equal; a person confirms. *Rejected:* guessing from the name.
- *What is taken out, as the ledger really books it.* Only entries of the kinds invoice, credit note, supplier bill and supplier credit (and a reversal of one of these) are read. Payments are not, so exchange differences stay.
  - The seller's side `I`: the income lines of invoice entries whose partner is one of our own companies (the rule puts the partner on them).
  - The buyer's side `P`: a supplier bill puts the partner only on the payable line, so its entry is found by that line. `P` is the net of all other lines of the entry except VAT and exchange differences: cost lines, `grni` (goods for stock, a liability) and price variance.
  - `matched = min(I, P)` over the whole period asked, per pair of companies. It is taken out of income and out of cost, each on **one line of its own** ("internal sales", "internal purchases"). The companies' own lines stay as they are, and **the total result never changes**.
  - What does not match, `I - P`, is not taken out; it is shown with its entries.
- *What is left, named and not estimated.* Goods and units sold inside the group may still be held. How much is not known: a bill's entry does not say it, a stock entry names no supplier, and a unit's cost reaches the stock account by another entry (part 53, D27). So no amount is given, only the sentence that profit
  on goods and units still held inside the group is not removed.
- *Currency.* Each month is converted at the rate of its last day (today's for the running month)
  from `rateSourceFor`. A missing rate leaves that company out, named. *Rejected:* a daily average: twenty
  rate reads per month and company for a figure that claims no such exactness.
- *Not claimed.* No unrealised profit is removed, no share in a subsidiary is set against its equity, no
  minority is worked out. The answer always carries `basis: 'management'` and the text says "management
  total, not statutory group accounts" on the screen, in the PDF and in the spreadsheet.

**D14. Advice is a rule, live, with its evidence.** A rule is code with declared settings. It is a filter
that the record store runs with the reader's rights, so a changed threshold is in force at the next read
and nobody sees advice about a record they may not read. Six rules: old stock, price review, thin
margin, cost overrun, unbilled work, purchasing gap. Each item names its record, its facts, when they were read
and what is missing. It offers a page or a procedure that a person may then use; it changes nothing.
The sentence comes from the catalog; there is no AI wording, because the sentence is already complete
and the assistant can explain it. *Rejected:* a stored list of advice, filled at night: old after every
change, and one more copy of record data.

- "Dismiss", "remind me later" and "done" are kept in `tenant.advice_decisions`: rule, what it is about (a record's id, or a key for a kind of unit), a
  level from 1 to 10, the day the situation began, and who. The server works the item out again for that one subject with the caller's rights; what is no item for the caller is `NOT_FOUND`. The caller sends no level.
- A decision counts for the person who made it. It counts for everybody only when that person holds the named action `advice_decide` on the record type. So a seller cannot make a thin margin disappear for the manager.
- Decided items can be listed, with who, when and why.
- An item comes back when its level has risen, the date has passed, or a new situation began (the price was changed after the decision). Every decision ends after 400 days.
- A purchasing gap is worked out from the decider's own view, so a decision on it always counts for that person alone.
- There is no rule about a person.

**D15. The statistic is public data in the platform's schema.** Series are named by the industry pack, by supplier, dataset and filters only; the address that is called, and the one shown as the source, stand in the supplier's adapter, because a pack holds no address (part 48, D11).
A daily job fetches them once for all companies, like exchange rates (`packages/server/src/adapters/fx.ts`). No tenant data leaves. Each
answer has the period, the own measure it is compared with, and, where the statistic is a count, the market's number; where it is an index the answer is a
comparison of growth, never a share. A turnover index is compared with own revenue, not with a number of sales. Until a contract gives counts by trade, the default series therefore shows growth and no share. First real adapter: Eurostat. Its statistics interface answers as
JSON-stat and its page names no key
([guide](https://ec.europa.eu/eurostat/web/user-guides/data-browser/api-data-access/api-getting-started/api)),
and commercial reuse is allowed when the source is named, with exceptions for data of others
([notice](https://ec.europa.eu/eurostat/en/help/copyright-notice)). Registrations per make and district
are sold or given by trade bodies and need a contract; that is a second adapter, later. Eurostat's
figures are per country or region, which satisfies "period and denominator" but not "make".

**D16. Help is product text, served by the API.** Articles are written once per language in
`packages/help`, use the pack's words, and are never in the client's bundle: the shell is at 319.73 kB
of 350; it gets only a button that loads the help on demand. A company's own instructions stay in its knowledge base (parts 37 and 45). Search uses
`minisearch` (MIT, 7.3.0, looked up on 23 December 2026) in the server's memory. *Rejected:* articles
as records of each tenant: 5,000 copies to update.

**D17. Four tracks more.** The owner's plan has five tracks. TFIG1 held two unrelated things, and
TFIG2, TFIG3 and TFIG4 each held work that waits for different neighbours. Section 11 has the split.

**D18. One module, `figures`.** Its pages reach a workspace as the pinned layer `templates/modules/figures/` (part 48, D1): a pack names the module, or staff add it to any company, with or without a pack. 4.7 has what is in it.
Scheduled reports, help and the settings of this part are routes of the shell and need no module. *Rejected:* also offering the pages as starters in the builder: two copies of one page that drift apart.

**D19. What a pack may say about figures.** Two sections, `figures` and `help` (section "What this part uses of part 48"). What is about a kind of unit is read for its class, so a boat follows the boats pack in a company that also sells cars.
The cost per unit and day (`dayCost`) is only a **starting value**: it stands in the settings as "Starting value for your industry" and is in no figure and no advice before a person has accepted or changed it. *Rejected:* taking it as the default: it would look like the company's own number.

## 3. Data

### 3.1 Tables

All tenant tables start their primary key with `tenant_id`, are protected with `tenant_fn.protect`, and get
a line in `TENANT_TABLES`, a row factory, a Drizzle definition and an entry in `client-role.extras.json`.

**5700 `tenant.report_schedules`** (TFIG1; kind `restore`)

| Column | Type |
| --- | --- |
| `tenant_id`, `id` | uuid, primary key |
| `name` | text, 1 to 100 |
| `page_id` | uuid |
| `vars` | jsonb object, at most 2,000 bytes |
| `period` | text: `yesterday`, `last_week`, `last_month`, `last_quarter`, `last_year`, `month_to_date`, `year_to_date`, `fiscal_year_to_date`, `last_fiscal_year` |
| `from_var`, `to_var` | text, the page's variables that take the period |
| `cadence` | jsonb: `{ every: 'day' \| 'week' \| 'month', weekday?, monthDay?: 1..28 \| 'last', hour, minute }` |
| `legal_entity_id` | uuid, null for the default |
| `time_zone` | text, the zone used for `next_at` |
| `recipients` | jsonb: `{ users: uuid[], roles: uuid[], orgUnits: uuid[] }` |
| `lang` | text or null (null: the reader's language) |
| `summary` | boolean |
| `owner_user_id` | uuid |
| `status` | `active`, `paused` |
| `last_code` | text or null |
| `next_at`, `outbox_id`, `last_fired_at`, `owner_left_at` | timestamptz, uuid, timestamptz, timestamptz |
| `version`, `created_at`, `updated_at` | |

**5701 `tenant.report_deliveries`** (TFIG1; kind `keep`: what was sent stays sent, also after a restore)

`tenant_id`, `id`, `schedule_id`, `period_key` (text, the local date of the firing), `period_from`, `period_to` (dates),
`due_at`, `user_id`, `state` (`queued`, `built`, `sent`, `skipped`, `failed`), `code`, `attempts`,
`first_attempt_at`, `output_id`, `perm_version` (int), `email_id`, `notices` jsonb (catalog keys and counts only), `summary_state`
(`none`, `added`, `left_out`), `created_at`, `sent_at`. Primary key `(tenant_id, id)`; unique
`(tenant_id, schedule_id, period_key, user_id)`; index `(tenant_id, schedule_id, due_at desc)`. Rows are deleted after 400 days.
Both tables hold no figure. The file is in `print_outputs`, which has its own rules.

**The stop for all companies** is track TBUY6 of part 49 (design 49, 4.6: `platform.module_stops`, `platform_api.module_stopped`, `moduleStopped(key)`, `defineModuleStop({ key, title, features, reading })`, staff `moduleStops.list`, `.set`; behaviour as design 55, D27, with a choice per key whether
reading stops too). This part only uses it. A feature may stand under one key: `figures.pages` claims every `figures.*` feature except `figures.statistic`, which the key of that name claims. Keys: `figures.reports`, `figures.summary` (reading goes on), `figures.pages`, `figures.statistic` (reading stops too, because here reading is the load).

**5710 `tenant.figure_plans`** (TFIG6; `restore`)

`tenant_id`, `id`, `name`, `kind` (`target`, `budget`, `scenario`), `legal_entity_id` (null: whole workspace),
`start_month` (date, first of a month), `months` (12), `currency`, `status` (`draft`, `active`, `archived`),
`base_plan_id`, `assumptions` jsonb (at most 16 kB; only for `scenario`), `created_by`, `version`, times.
Unique index on `(tenant_id, coalesce(legal_entity_id, zero uuid), kind, start_month)` where `status = 'active'` and
`kind <> 'scenario'`: one plan in force.

**5711 `tenant.figure_plan_lines`** (TFIG6; `restore`)

`tenant_id`, `plan_id`, `metric` (text), `subject_kind` (`person`, `org_unit`, `legal_entity`, `workspace`), `subject_id`
(uuid; the zero uuid for `workspace`), `month` (date), `value` (bigint: minor units, a count, minutes or basis points,
as the measure says). Primary key: all but `value`. At most 20,000 lines per plan.

**5760 `tenant.advice_decisions`** (TFIG4; `restore`)

`tenant_id`, `rule_key`, `type_id`, `subject` (text, at most 200), `for_user` (primary key; the zero uuid: everybody), `decision` (`dismissed`, `snoozed`, `done`), `seen_level` (1 to 10, worked out by the server), `situation_on` (date),
`until` (date or null), `reason` (a key from a fixed list), `decided_by`, `decided_at`, `version`. `subject` is the record's id; for a kind of unit (purchasing gap) `<field key>:<value>`, with the id of an option or a record as the value, and for a text field its SHA-256. No record data: a level, dates, ids and keys. `decide` also removes the tenant's rows older than 400 days, so no job is needed.

**5770 `platform.trade_statistics`** (TFIG9; platform schema, public data)

`supplier`, `series_key`, `region`, `period_kind` (`month`, `quarter`, `year`), `period_start` (primary key), `value` numeric,
`unit` (`count`, `index`), `published_on`, `fetched_at`, `revision`. Read by the server only through
`platform_api.trade_statistic(p_supplier text, p_series text, p_region text, p_from date, p_to date)`.

**5780 `tenant.first_steps_done`** (TFIG5; `restore`)

`tenant_id`, `user_id`, `step_key` (primary key), `state` (`done`, `skipped`), `at`.

### 3.2 No table for

Sales, sellers, stock, jobs, group totals, calculators: read live. The bindings, limits, units not for selling, own parties, plan editors and the
map to the statistic: module settings (`tenant.module_settings`, module `figures`).

### 3.3 Migration numbers

TFIG1 5700 to 5709; TFIG6 5710 to 5719; TFIG2 5720 to 5729; TFIG7 5730 to 5739; TFIG3 5740 to 5749; TFIG8 5750 to 5759; TFIG4
5760 to 5769; TFIG9 5770 to 5779; TFIG5 5780 to 5789. TFIG2, TFIG7, TFIG3 and TFIG8 plan none. 5790 to 5799 are spare.

### 3.4 Existing tenants

Every migration only adds an empty table. No online step, no conversion, nothing in a tenant's configuration changes; the pages come when the module is added. A new
stored-totals shape (D2) is built by TS9B's own job, which can be stopped and resumed.

**After a restore** the schedules are as in the snapshot and the deliveries are the live ones. `arm` takes the later of `last_fired_at` and the newest delivery's `due_at` as the last run and arms from there, so a period already sent is not sent again.

## 4. Server and API

### 4.1 Pure package `@erp/figures`

New, `packages/figures`, shaped like `packages/stock`: no dependency, one `src/index.ts`, `bigint` for money, rounding half away from
zero as `@erp/money`. Built by TFIG6 (first group), TFIG7, TFIG3, TFIG8 and TFIG9 (the rest).

```ts
distribute(total: bigint, weights: readonly number[]): bigint[];          // cumulative rounding, sum is exact
copyMonths(values: readonly bigint[], changeBps: number): bigint[];
monthsFrom(startMonth: string, count: number): string[];                  // '2027-05-01', ...
scenario(i: ScenarioInput /* lines: { key, volume, price, marginBps }[] */): { months: MonthPlan[]; year: bigint; gap: bigint };
projection(i: { target: bigint; planToDate: bigint; actualToDate: bigint; planLeft: bigint }): { atPlan: bigint; atPace: bigint | null };
shareBps(part: bigint, whole: bigint): number | null;                     // null when whole is 0
rankBy<T>(rows: readonly T[], value: (r: T) => bigint): (T & { rank: number })[];  // equal values share a rank
ageBuckets(days: readonly { days: number; count: number; value: bigint }[], limits: readonly number[]): Bucket[];
holdingCost(entries: readonly { amount: bigint; days: number }[], rateBps: number, perDay: bigint, days: number): { capital: bigint; other: bigint; total: bigint };
averageStock(ends: readonly number[]): Fraction;
turnoverGain(i: TurnoverInput): TurnoverGain;
workGain(i: WorkInput): WorkGain;
outcome(expected: readonly CostLine[], actual: readonly CostLine[], revenue: { expected: bigint; actual: bigint }): Outcome;
eliminate(i: { income: bigint; purchases: bigint }): { matched: bigint; unmatchedIncome: bigint; unmatchedPurchases: bigint };
againstCount(own: bigint, market: bigint): { shareBps: number | null };
againstIndex(own: [bigint, bigint], index: [number, number]): { ownBps: number | null; marketBps: number | null };
```

### 4.2 Procedures

Contract files `packages/api-contract/src/contract/{reportSchedules,figures,help}.ts`. All are of scope `tenant`. "Class" is the class
for the assistant (part 46, D4). Every read of a figure answers `{ asOf, sources: SourceNote[], ... }`.

| Procedure | Feature | Who | Class | Input | Output | Track |
| --- | --- | --- | --- | --- | --- | --- |
| `reportSchedules.list`, `.get` | `reports.schedule` | own, or `customize` for all | read | `{}` / `{ id }` | schedules with next time and last code | TFIG1 |
| `reportSchedules.create`, `.update` | same | member for themself, `customize` for others | always | the columns of 3.1, `commandId`, `expectedVersion` | schedule | TFIG1 |
| `reportSchedules.setStatus`, `.remove`, `.sendNow` | same | as update | always | `{ id, status? , commandId }` | schedule / count | TFIG1 |
| `reportSchedules.preview` | same | as get | read | `{ cadence, period, legalEntityId? }` | the next five times and their periods | TFIG1 |
| `reportSchedules.deliveries` | same | as get | read | `{ id, cursor? }` | rows without figures | TFIG1 |
| `figures.source.get` / `.set` | `figures.core` | member / `customize` | read / always | the roles of D4 | setting, issues, the pack's proposal | TFIG6 |
| `figures.read` | `figures.core`, and the figure's own key | as the figure | read | `{ figure, params }` | the `FigureTable` of D12; what the block `report.figures` calls | TFIG6 |
| `figures.plans.list`, `.get` | `figures.plans` | what the reader may see (5.2) | read | `{ startMonth?, kind? }` / `{ id }` | plans; lines | TFIG6 |
| `figures.plans.save` | same | plan editors | write | `{ id?, name, kind, legalEntityId, startMonth, currency, lines (at most 2,400), replace, expectedVersion?, commandId }` | plan | TFIG6 |
| `figures.plans.copy` | same | plan editors | write | `{ from: { planId } \| { results: startMonth }, startMonth, changeBps, commandId }` | plan (`draft`) | TFIG6 |
| `figures.plans.setStatus`, `.remove` | same | plan editors | always | `{ id, status?, commandId }` | plan | TFIG6 |
| `figures.plans.compare` | same | as get | read | `{ planId, metric, subjectKind, subjectId?, upTo? }` | per month plan, actual, gap; the year; `atPlan`, `atPace`; the filter behind each actual | TFIG6 |
| `figures.scenarios.evaluate` | same | plan editors | read | `{ basePlanId?, assumptions }` | months, year, gap | TFIG6 |
| `figures.sales.summary` | `figures.sales` | member | read | `{ from, to, by: 'none' \| 'channel' \| 'orgUnit' \| 'legalEntity' \| 'category' \| 'month', currency?, compare? }` | won, lost, conversion, amount, cost, margin, extras, open; `filter` per row; without `currency` and with several of them, amounts per currency and no share | TFIG2 |
| `figures.sales.sellers` | same | member; all rows with `people_figures` | read | `{ from, to, orgUnitId?, sort, currency? }` | rows, `rank` or null, rates used | TFIG2 |
| `figures.units.outcome` | `figures.units` | who may read the unit and its costs | read | `{ unitId }` | per kind expected, actual, difference, entries with source type and id; margin with its state; price and margin without tax on both sides; financing income and financing planned apart | TFIG2 |
| `figures.stock.summary` | `figures.stock` | member | read | `{ orgUnitId?, classKey?, currency? }` | of the units in stock: count, count by life-cycle state (18.08, availability), value, sum of asked prices, average age, buckets, holding cost a day, turnover; amounts per currency, or converted when `currency` is given; apart from them the units on their way and those not for selling | TFIG7 |
| `figures.stock.startingValues` | same | `customize` | read | `{}` | the packs' `dayCost`, per pack and currency, for the settings; accepting one is `settings.module.set` | TFIG7 |
| `figures.stock.units` | same | member | read | `{ bucket?, group?, cursor? }` | units of a bucket through `store.list` | TFIG7 |
| `figures.stock.slow` | same | member | read | `{ days, limit }` | groups with stock, on their way, sold, days of supply and what these count (`basis`) | TFIG7 |
| `figures.calculators.turnover`, `.work` | `figures.calculators` | member | read | the inputs of 4.1; `fromStock?`, `currency?` | result with every step | TFIG7 |
| `figures.work.summary` | `figures.work` | member | read | `{ from, to, orgUnitId? }` | capacity, attendance, worked, billed, three shares, open work, revenue, discount | TFIG3 |
| `figures.work.people` | same | own row; all with `people_figures` | read | the same | rows with filters | TFIG3 |
| `figures.work.parts` | same | member | read | `{ planId, orgUnitId? }` | sold, target, what is left per month | TFIG3 |
| `figures.group.incomeStatement` | `figures.group` | who may read the ledger of the entities | read | `{ legalEntityIds, from, to, currency }` | per line: each company and the total; two lines "internal"; unmatched; left out | TFIG8 |
| `figures.group.internalEntries` | same | the same | read | `{ legalEntityIds, from, to, side }` | entry ids and amounts | TFIG8 |
| `figures.group.ownParties.get`, `.suggest` / `.set` | same | `customize` | read / always | links | links, suggestions | TFIG8 |
| `figures.advice.list` | `figures.advice` | member | read | `{ rule?, orgUnitId?, decided?, limit }` | items by rule with facts, evidence ids, freshness, action; with `decided: true` the decided ones with who, when, why | TFIG4 |
| `figures.advice.decide` | same | who sees the item now; for everybody with `advice_decide` | write | `{ rule, typeId, subject, decision, until?, reason, expectedVersion, commandId }` (`null`: no decision known) | decision, its version and whom it counts for | TFIG4 |
| `figures.statistic.series` / `.compare` | `figures.statistic` | member | read | `{}` / `{ series, region, periods }` | series; own, market, share or growth, period, source | TFIG9 |
| `help.search`, `.get`, `.forPlace` | `help.articles` | member | read | `{ query }` / `{ key }` / `{ page?, code? }` | articles in the pack's words | TFIG5 |
| `help.steps.list` / `.mark` | `help.first_steps` | the person | read / write | `{}` / `{ key, state, commandId }` | steps with state | TFIG5 |

Staff (`packages/api-contract-admin`, `packages/server-admin` only): `tradeStatistics.status` and `tradeStatistics.fetchNow`, staff
permission `jobs.manage`. TFIG9. Stopping for all companies: TBUY6.

### 4.3 Feature keys

All new, all off: `reports.schedule` (needs `reports.pages` and `reports.export`), `reports.summary` (needs `reports.schedule`), `figures.core` (what a sale is; the other
`figures.*` keys except `figures.calculators` need it), `figures.plans`, `figures.sales`, `figures.units`, `figures.stock`, `figures.calculators`, `figures.work`, `figures.group`, `figures.advice`, `figures.statistic`, `help.articles`, `help.first_steps`.

### 4.4 Jobs and events

| Job | Queue | What | Track |
| --- | --- | --- | --- |
| `report_schedules.fire` | automation, delayed | writes the deliveries, queues the builds, arms the next. Feature `core`, so that it is not lost while a key is off; it then only arms. `account: 'waits'` (the one rule of design 49, 4.6): for an account that is read-only, restricted or shut it only arms the next firing, writes no delivery, builds nothing and sends nothing; `build` and `send` wait too, and a delivery whose time passed meanwhile is not made up for | TFIG1 |
| `report_schedules.build` | bulk; one at a time per workspace and per worker process (4.5) | builds one reader's file and stores it | TFIG1 |
| `report_schedules.send` | automation | sends the stored file | TFIG1 |
| `report_schedules.arm` | daily, and on `config.published`, `money.entity.updated` | heals a lost job, follows a changed time zone, deletes old rows | TFIG1 |
| `statistics.fetch` | daily, platform | fetches the series the packs name | TFIG9 |

Audit actions: `report_schedule.*`, `figures.source.set`, `figures.plan.*`, `figures.own_parties.set`, `figures.advice.decide`, `help.step.mark`.
Notification kind: `reports.schedule_problem` (on). No handler listens to the events of a unit: figures are read live.

### 4.5 How a scheduled report runs

1. `fire` locks its outbox event, then the schedule row (the lock order of `import-schedules/arm.ts`). It works out the period, resolves
   readers now (people, roles, branches; at most 100, sorted by id; more: `too_many_recipients`, nothing is sent, the owner is told), inserts the
   deliveries `on conflict do nothing`, queues one `build` per new row, and arms the next firing. One transaction.
2. Builds give way. A workspace has one build waiting or running; when it ends it queues the next. A worker process runs one build at a time and puts a second back for 15 seconds, so that of the two places of `bulk` one stays free for imports and exports.
   `build` takes 18 seconds at most. It creates the `print_outputs` row itself, already running, so a waiting report never counts in the reader's limit of 10 own outputs and is never cleaned up as too old.
   `recipientAccess`; the version of the reader's rights **with their branches and groups** (`permissionsVersion(roles, configVersion, attributesHash(...))`) goes into `perm_version`. The data is read once and kept.
   Is `summary` on and are at least 11 seconds left, the statements go to the model for at most 6, so that 5 stay for rendering. Then the document is put together from the kept parts and rendered.
   If the output is already finished, step 2 is only the state change; if it failed or is gone, it is built again as long as no mail was tried.
3. `send` runs with no open transaction. It reads the membership and works out the same version again; if it differs (a role, the configuration, a branch, a group), the file is thrown away and
   built again, at most twice. Then `sendEmail` with the stored bytes. The body has the report's name, the period, the notes of D8, and a link. No
   figure and no summary are in the body, because mail bodies travel through more hands and previews. Over 10 MiB the mail has only the link, which needs signing in.
4. The mail goes to the audience `member`. Its answers are final and kept as the code: `sent`, `invalid`, `suppressed`. (`held`, `paused` and `limited` exist only for outsiders.) A transient fault is tried again with the same key and the same bytes until 20 hours have passed.
   When the provider says that the key is in use and the file was built again after an earlier attempt, the first mail went out: `sent`, code `sent_before_change`.

`buildPrint` gains two optional inputs: `preface` (paragraphs printed before the first block) and `withSheets` (gives the sheets next to the PDF's
document, from the same read, with the kind of every column). Without them its output is byte for byte what it was.

### 4.6 Calculations with their numbers

Each block is a test in `packages/figures/test/worked.test.ts`. Money is in units of currency here, in minor units in the code. The numbers were
checked by a script on 23 December 2026.

**Yearly target over months.** 1,000,000.00 over twelve equal months: 83,333.33, 83,333.34, 83,333.33, and so on (the second of every three is .34), sum exactly
1,000,000.00. Month `i` is `round(total x weights up to i / all weights)` minus the months before. **Copy with +3 %:** 83,333.33 becomes 85,833.33;
83,333.34 becomes 85,833.34.

**Scenario.** Target margin for the year 1,200,000. Real margin after four months 340,000. Eight months left. Ten sales a month at 100,000 with 9 % margin
give 720,000, so the year ends at 1,060,000: gap -140,000. Eleven sales with 10 % give 880,000: 1,220,000, gap +20,000. No sale is touched.
**The mix.** Same target. Six sales a month of kind A at 120,000 with 8 % and four of kind B at 70,000 with 12 % give 460,800 + 268,800 = 729,600: gap -130,400. Five of A and six of B give 384,000 + 403,200 = 787,200: gap -72,800.

**Projection.** Year 12,000,000. Plan to March 3,000,000, real 2,700,000, plan for the rest 9,000,000. `atPlan` = 11,700,000. `atPace` =
2,700,000 + 9,000,000 x 2,700,000 / 3,000,000 = 10,800,000. Without a plan to date `atPace` is null.

**Sellers.**

| Seller | Won | Lost | Conversion | Amount | Margin | Share | Extras | Rank by margin |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Kim | 5 | 7 | 41.67 % | 600,000 | 54,000 | 9.00 % | 9,000 | 2 |
| Sam | 5 | 5 | 50.00 % | 520,000 | 57,200 | 11.00 % | 3,000 | 1 |
| Ali | 3 | 9 | 25.00 % | 330,000 | 23,100 | 7.00 % | 6,000 | 3 |
| All | 13 | 21 | 38.24 % | 1,450,000 | 134,300 | 9.26 % | 18,000 | |

Conversion is won / (won + lost), both decided in the period; open sales are counted apart. **A sale undone later** (state `undone`, part 52) counts neither as won nor as lost: it leaves the month it was won in, also when that month was shown before, and the figures say beside it how many sales of the period were undone (counted by `decidedOn`, never with an amount). The total's share is margin over amount, not the average of shares.
**Two currencies.** The same Kim and Sam, but Ali sold for 210,000 SEK with a margin of 14,700 and for 20,000 EUR with a margin of 4,000, all in one month at 11.20. In SEK: 434,000 and 59,500, share 13.71 %, rank 1; Sam 2, Kim 3.
All: 1,554,000 and 170,700, share 10.98 %. Added without converting, Ali's margin would be 18,700 and the last. Without a rate for EUR nobody gets a rank or a share.
**How it is read.** `store.totals` groups by two fields at most, has no filter per measure and gives at most 1,000 groups; money comes per currency. So: won by group, lost by group, open now by group: three statements, five with the period before; where the setting names `undone`, one more for each of the two periods. Only when another currency than the asked one appears,
one more statement per month of the period (won in that month, by group), so that each month gets its own rate: a year by seller in two currencies is 3 + 12.

**Outcome of a unit.** Expected: purchase 150,000, transport 2,000, preparation 6,000, selling 1,000 = 159,000; price 175,000; margin 16,000. Real:
150,000, 1,800, 11,400, 1,000 = 164,200; price 172,000; margin 7,800. Preparation is 5,400 over; opening it lists the entries, among them the job line that
caused it. `cost_over` of the unit is 164,200 - 159,000 = 5,200: transport stayed 200 under. All prices here are without tax.
**The same with tax,** design 49, 13.1 (25 % on the margin): price 200,000.00 with 7,895.80 tax in it is 192,104.20; bought for 160,520.98, costs 10,000.00. All as planned: margin 21,583.22 expected and real, difference 0.00. Taken with tax, the plan would say 29,479.02 and show a loss that never was. The planned financing, 1,583.22, is no cost of the unit and stands apart: 21,583.22 - 1,583.22 = 20,000.00, the wanted margin.

**Stock on 31 December.** Age is counted from the later of the days bought and received; here each unit was bought before it came. Two units 20 days old worth 300,000; one of 60 days, 200,000; three of 130 days, 420,000; one of 200 days, 90,000. Seven units,
1,010,000, average age 98.6 days. An eighth was ordered on 20 December for 120,000 and is not here: it stands apart as "on its way: 1, 120,000" and is in none of these numbers. A ninth, on consignment, is nowhere in them. Limits 30, 60, 90 give 2, 1, 0, 4. At 7 % a year the money costs 193.70 a day; at 40.00 a day per unit the rest costs 280.00.
**One unit,** ordered 83 and received 73 days ago: 150,000 for 73 days (not 83) and a 6,000 job for 63 days, 7 %: 2,172.49; plus 73 x 40 = 2,920.00; together 5,092.49. A unit stored here for two years and bought today is 0 days old and has cost nothing yet.
**Two currencies.** The seven units belong to the Swedish company; its Finnish one has two more worth 30,000 EUR. Costs per day 40.00 SEK and 4.00 EUR. Without a chosen currency: 1,010,000 SEK and 30,000 EUR; a day 193.70 and 280.00 SEK, 5.75 and 8.00 EUR. In SEK at 11.20: 1,346,000; 258.10 and 369.60 a day. Without a rate for EUR the two units are named in a note and in no sum. Each amount is rounded to minor units in its own currency first, then converted, then rounded again: 5.75 EUR gives 64.40, not the 64.44 of an unrounded 5.7534.

**Turnover.** Month-end counts 50, 52, 55, 58, 60, 62, 60, 58, 57, 60, 63, 64, 61: average 58.46. 240 sold: 4.11 times a year, 88.9 days. A unit ordered on 20 December and received on 8 January is first counted at the end of January. One sold on 28 December and handed over on 4 January is in stock at the end of December and counts as sold in January, once.
**Days of supply.** Two of a kind in stock, nine sold in 90 days: 20 days. With one more on its way 30 days: no purchasing gap under a floor of 30. That is a count of what is here. Part 49 counts what is on sale, here or not: two on sale and an advertised one on its way is 30 at once, and nothing is added to it; six in preparation and one on sale is 70 by ours and 10 by theirs.

**Gain from faster turnover.** 240 sales a year, 60 units in stock at 150,000: 91.25 days. At 60 days the same sales need 39.45 units: 3,082,191.78 less tied up,
saving 215,753.42 at 7 % and 300,000.00 at 40 a day, together 515,753.42 a year. A change that costs 200,000 is paid back in 4.65 months. Or the same stock sells 125 more
a year; at 12,000 margin that is 1,500,000. The two are shown as alternatives and never added.

**Gain from more billed hours.** Five people, 160 hours a month, billed share from 70 % to 80 %: 80 hours. At 1,100 an hour 88,000; parts of 350 per
hour at 25 % margin 7,000; 95,000 a month, 1,140,000 a year.

**Hours.** Attendance 160, on jobs 128, billed 112. Utilisation 128/160 = 80 %. Efficiency 112/128 = 87.5 %. Productivity 112/160 = 70 %.
**Parts target left.** 600,000 for the year, 420,000.01 sold by September: 179,999.99 over three months is 60,000.00, 59,999.99, 60,000.00.

**Group.** Company A (SEK): income 5,000,000, cost 4,200,000. Company B (EUR, 11.20): income 40,000 = 448,000, cost 30,000 = 336,000. A invoices B 67,200. B's bill of 6,000 EUR has a service line of 4,500, booked as cost (50,400), and
goods for stock of 1,500, booked to `grni` (16,800). `I` = 67,200, `P` = 67,200, matched 67,200. Income 5,448,000 - 67,200 = 5,380,800; cost 4,536,000 - 67,200 = 4,468,800; result 912,000 = 800,000 + 112,000. If B has booked only the service line so far: matched 50,400; income 5,397,600, cost 4,485,600, result again 912,000, and 16,800 of A's internal sales are shown as unmatched.

**Statistic.** Count: 48 own sales, market 1,920: 2.50 %; the year before 40 of 2,000: 2.00 %. Turnover index: own revenue 4,000,000 to 4,800,000 is +20.00 %, the trade's index 112.0 to
118.0 is +5.36 %.

### 4.7 Screens

The rule of 9 December 2026 against new screens is over (`docs/REQUIREMENTS.md` section 23). Each track builds its own screens after the API they call.

**How they are made.** Most of this part is a named figure on a page. So there is one new block for all of them, `report.figures`, and the pages are configuration. Only where a person types, moves or decides is there a block of its own.

| New block | What it does | Why none fits | Track |
| --- | --- | --- | --- |
| `report.figures` | shows one registered figure as table, tiles or bars; a row opens what is behind it (its `filter` as a list, or its entries folded out); same block on screen, in the PDF and in the sheet | `report.table` and `figure` add up fields of one record type; these figures come from functions | TFIG6 |
| `figures.plan` | grid of months, typed like a sheet, with copy, spread and paste | the form edits one record, not 12 months of many people | TFIG6 |
| `figures.scenario` | what-if lines beside the real result | the same, and it must never save by itself | TFIG6 |
| `figures.calculator` | inputs with every step of the result (`turnover`, `work`) | no record is behind it | TFIG7 |
| `figures.advice` | items by rule with their facts and three answers | a list of records has neither facts nor a decision | TFIG4 |
| `help.first_steps` | steps with a tick; for any page, and on top of the help drawer | the steps are no records | TFIG5 |

- `useFigure(key, params)` in `@erp/blocks` calls `figures.read`; the other blocks have one hook each. No block fetches by itself. Feature keys: `report.figures` has `figures.core`, and the figure's own key is asked by the server; the others have `figures.plans` (two), `figures.calculators`, `figures.advice` and `help.first_steps`.
- The period, branch and person at the top are the parameter bar (`report.params`, screen half by TUI10); a figure's parameters are bound to its variables.
- **The module's layer** is `templates/modules/figures/`. TFIG6 makes `module.json` (rank 90); each track adds its page and menu item to `objects/`. The keys of all objects begin with `figures_` (`figures_results`), because keys are unique over all layers.

  | Member | Value |
  | --- | --- |
  | `requires`, `types`, `options`, `extensible` | empty: no record type of its own; it works without the module `unit` |
  | `features` | the `figures.*` keys; each track adds its own |
  | `when` | the page and menu item "Stock" need `unit`; "Hours and jobs" need `work` |
  | `roles` | none. Who sees what follows from the reader's own rights; the menu items are for everyone, and a company limits them in its own document. The named actions `people_figures` and `advice_decide` are given by the company's admin in its roles, never by a pack |
  | `tables` | `figure_plans`, `advice_decisions`: a rollback that would hide them is refused |
- **The outcome of one unit is a panel, no page:** `registerRecordPanel({ on: 'unit', key: 'figures_outcome', feature: 'figures.units', order: 25, needs: { fields: ['cost_total'] }, … })`. The page of the unit is not touched. Who may not see costs has no tab and no sign of one; the procedure refuses all the same.
- Limits and rates are module settings; their form is the one of every module (TUI08, step 9: wanted by TFIG6, TFIG7, TFIG4 and TFIG9, no need). Until it is there they are set through `settings.module.*`, also by the assistant. One thing is built for them here: the starting value of the cost per day, on this part's settings page (TFIG7).
- Tiles, bars, tables and colours are those of board 26 and of `report.chart`; every bar chart has its table for a screen reader. Built-in texts are in the catalogs and take the industry's words as `$t(words:<word>.<form>)`, never right after "a", "an" or "the"; of our own there is one word, `sale` (`packages/industry-packs/src/words/figures.ts`); `start` and `end`, never left and right.

**Every screen has these states:** empty (says what is missing and links to where it is set, if the person may set it), loading (a frame of the same height), no right (the figure or column is not there; a page whose only figure is refused says "not available to you"), error (one sentence and "try again"; `TOO_MANY_RECORDS` says why),
module not in the plan (the lock of section 23, drawn by the menu). A hidden column leaves no gap and no hint. Phone: one column, the parameter bar in a drawer, tables scroll inside their frame with the first column fixed.

| Screen | Who | What it must do | Beyond the common states; phone | Made of (board) | Procedures | Step |
| --- | --- | --- | --- | --- | --- | --- |
| Scheduled reports (settings) | everybody for their own; admin for all | list with next time and last result; form in a drawer: page, period, rhythm, readers, language, summary, with the next five times; pause, send now, remove; what was sent to whom and why something was not | paused with its reason; page gone; list becomes cards | list 13, form 25, settings 21 | `reportSchedules.*` | TFIG1S13 |
| Any report page with a figure | who may open the page | the block `report.figures` | notes of D8 above the table | 26 | `figures.read` | TFIG6S12 |
| What counts as a sale (settings) | admin | choose type and fields, see issues and the numbers of the last three months as a check | unset, stale, `family_split` | settings 21, form 25 | `figures.source.*`, `figures.read` | TFIG6S13 |
| Targets and budgets | plan editors; others read | list of plans; grid of months; copy last year with a change; spread a year; make active; plan against result with the sales behind a number | conflict on saving; lines of others not shown, with their number; phone: one person at a time | list 13, `figures.plan`, `report.figures` | `figures.plans.*` | TFIG6S14 |
| What if | plan editors | lines per kind with volume, price, margin share; gap beside the real result; keep as scenario | says "changes nothing" at all times; phone: sliders one under the other | `figures.scenario` (26) | `figures.scenarios.evaluate`, `figures.plans.save` | TFIG6S15 |
| Results | managers; sellers for themselves | by channel, branch, kind and month, with the period before; sellers with rank, or only the own row | figures of people off: own row and why | `report.figures` (26) | `figures.read` | TFIG2S09 |
| Outcome of one unit | who sees its costs | registered panel on the unit: expected, real, difference, folding out to the entry and its source | no costs visible: the panel is not there; tax not yet taken off, or a cost without a rate: said beside the margin | detail 24, `report.figures` | `figures.read` | TFIG2S09 |
| Stock | managers, buyers | count, state, value, asked prices, age by bucket, cost a day, turnover; open a bucket; kinds that stand still; what is on its way and what is not for selling, apart; per currency or in one | rate or cost per day not set: says so and links to it | `report.figures` (26), list 13 | `figures.read` | TFIG7S08 |
| Holding cost (settings) | admin | the pack's starting value for the cost per unit and day: use it, or type another | no pack or none offered: only the field | settings 21, form 25 | `figures.stock.startingValues`, `settings.module.*` | TFIG7S08 |
| Calculators | managers | faster turnover, more billed hours; every step; filled from real stock on request | alternatives stand side by side, never as a sum | `figures.calculator` (26) | `figures.calculators.*` | TFIG7S09 |
| Hours and jobs | service managers; workers for themselves | three shares by branch, people with the right, open and unbilled work, parts against target | entries still running; entries of others only with the right | `report.figures` (26) | `figures.read` | TFIG3S07 |
| Group | owner, finance | companies side by side, the two internal lines, total, what does not match with its entries; the sentence of D13 always visible | a company left out for a missing rate; phone: total first, companies folded | `report.figures` (26) | `figures.read` | TFIG8S08 |
| Own companies (settings) | admin | confirm suggested links between companies and customer or supplier records | nothing to suggest | settings 21, form 25 | `figures.group.ownParties.*` | TFIG8S09 |
| Advice | managers, sellers, service | items by rule with facts and age; open the record; do the offered step; dismiss, remind later, done, with a reason; list of decided items | says whether the decision counts for all; nothing open: says so | `figures.advice` (13, 26) | `figures.advice.*` | TFIG4S09 |
| Market | owner, sales manager | own number beside the statistic, with period, source and "share" or "growth" | not published yet; no series chosen | `report.figures` (26) | `figures.read`, `figures.statistic.series` | TFIG9S07 |
| Statistic series (staff) | staff with `jobs.manage` | state of each series, last fault, fetch now | source off | staff 27, list 13 | `tradeStatistics.*` | TFIG9S07 |
| Help | everybody | a button in the header and beside an error opens a drawer: article for this place, search, read | no article for this place: search; phone: full height | drawer of the shell (25) | `help.search`, `.get`, `.forPlace` | TFIG5S09 |
| First steps | everybody | up to 12 steps with tick, link and article: on top of the help drawer, and as a block on the home page of a role when an admin puts it there. No track builds the "Today" page of section 23, so nothing here waits for it | all done: it goes away | `help.first_steps` (26) | `help.steps.*` | TFIG5S10 |

Browser suite: it is near its time limit, which stays. One short path per row group (one spec file per track, plus the scan of `pnpm test:a11y`); every other state is a component test. Each acceptance step writes the suite's time before and after into its report.

## 5. Isolation, sign-in and permissions

Sign-in does not change. No new door to tenant data: `getTenantDb`, the record store, `commitChange`.

### 5.1 Attack cases (K1)

1. Every new table: read and write with another tenant's id, by the generated suite.
2. A schedule names a page, a person, a role or a legal entity of another tenant: refused at save; planted in the row by SQL: the firing sends nothing.
3. A delivery's `output_id` points at another person's file: `send` refuses, because output, delivery and reader must be the same person and tenant.
4. A plan line names a person or branch of another tenant: refused; `compare` never shows a name it cannot read.
5. `advice.decide` for a record of another tenant, one the caller cannot read, one that is no item now, or a rule that is absent for the caller (margin hidden): `NOT_FOUND`, the same answer for all.
   A seller dismisses "thin margin" on their own sale without `advice_decide`: the manager still sees the item, and finds the decision under `decided`. A client that sends a level is refused by the contract.
6. `group.incomeStatement` with a legal entity of another tenant, or one the caller may not read: `NOT_FOUND`, nothing added.
7. The jobs with a payload of another tenant: `packages/server/test/isolation-jobs/figures.ts`.
8. The 60 second memory: two callers with different hidden fields ask the same figure in a row; the second gets no margin.
9. `figures.read` and the block `report.figures` with a figure whose key is off, or that the caller may not see: the same `NOT_FOUND` as for an unknown figure; the same page in a scheduled file leaves the block out. A sellers' figure in a file for a reader who may see figures of people in one branch and export only their own records holds no more than both rights allow.
10. A reader is moved to another branch between building and sending: the file is built again, or nothing is sent.

### 5.2 Permission matrix (K2), `packages/permissions/test/matrix/part-57.test.ts`

| Case | Margin hidden | Branch reader | No `people_figures` | Not a member any more |
| --- | --- | --- | --- | --- |
| screen, PDF, sheet and scheduled file of every figure below (one test over all registered figures) | as below, under the export rule | only their branch | own row only | no mail, refused |
| seller figures | no margin, no rank by margin | their branch | own row, `rank` null | refused |
| plans, plan against result | lines of margin absent | lines of their branches and their own | own line, also for plan editors; others' lines counted, not shown | refused |
| hours | not relevant | their branch | own hours and own entries; others only as totals per branch | refused |
| unit outcome | costs hidden: no panel, and `NOT_FOUND` for the whole answer; only the price hidden: costs stay, price and margin absent | as the unit | not relevant | refused |
| stock | value and holding cost absent, also of units on their way or not for selling; count and age stay | their branch | not relevant | refused |
| advice, list and decision | thin margin and overrun rules absent, not empty | their branch | not relevant | refused |
| group | not relevant | needs the ledger read right for each entity | not relevant | refused |

Reading a plan: editors (holders of `customize`, or a role in the setting `figures.plan_editors`) see all lines but those of other persons. Others see their own person lines, lines of their
branches and those below (`user.orgUnitsBelow`), and company and workspace lines only with a role in `figures.plan_readers` (default empty). Lines of other persons follow D11 for everybody: the action `people_figures` and the setting. An actual beside a target is always
"of the sales you may see", and the answer says so (`basis: 'own_access'`).

### 5.3 What the independent reviewer examines

On Fable, high effort, before the merge: TFIG1 (reports made as somebody else), TFIG6 (`figures.read` and `report.figures` as the way out for every figure, and the reading of plans), TFIG2 (margin and figures about people), TFIG3 (hours of people), TFIG8 (access across legal entities).
Questions: can any answer, notice, code, rank, order of rows, or absence reveal a hidden field or another person's figure? Is any total shared between callers with different rights? Does any path read as the
system and hand the result to a person? TFIG4 holds an access rule too; its review step is on Fable for sections 5.1 and 5.2 only.
TFIG5, TFIG7 and TFIG9 change no access rule. No code here moves money.

## 6. Frozen contract clauses changed

- `docs/contracts/permissions.md`, new clause after the last of section 5 (number taken when the step runs): "Figures. A figure worked out from records is answered only from reads made with the
  caller's own policy. A measure that reads a field hidden from the caller is absent from the answer. Figures, targets and entries about other persons, and any rank among persons, need the named action
  `people_figures` on the record type they are worked out from, whatever other right the caller holds." Why: the rule binds later parts too. TFIG6 writes it.
- `packages/db/test/contract/platform-api.test.ts`, only if its list of definer functions is exact when the step runs: `trade_statistic` (TFIG9) is added.
- No other. `print_outputs` keeps its two sources; a scheduled report is a `report`.

Each change gets its `CONTRACT` line in `docs/DECISIONS.md` and its independent review. `docs/ARCHITECTURE.md` section 10 names every new procedure (the contract test reads it).

## 7. What people using the app notice

Nothing until a key is on, and for the pages until the module `figures` is in the workspace. Then: a report in the inbox at the time they chose, and the screens of 4.7. No other page waits for any of this. The jobs run on the queues `bulk`
and `automation`, not on `interactive` or `pdf`. A figure that is too large to answer says so within 2 seconds. An upgrade adds empty tables and interrupts nobody. A clock change or a new time zone shows in the "next time".

## 8. Stand-ins, and lines for `docs/HUMAN_TODO.md`

- Mail and PDF: the stand-ins of T07 and T10. Model: the stand-in of the AI harness. Rates: the `fixture` of `FX_SOURCE`.
- Statistic: `TRADE_STATISTIC_SOURCE` = `eurostat`, `fixture` or `off` (default `off`; a missing value stops nothing). The fixture holds invented series.
- Neighbours not built: one port file each with a stand-in under `packages/server/src/figures/ports/`; for units the stand-in is `createPretendedUnits()` of `@erp/units/testing`.

The lines for the owner (statistic contracts per country, lawyer, accountant) are in the shared list handed to the session that publishes this design.

## 9. Tests, measurements and acceptance

| KPI | Target | Command |
| --- | --- | --- |
| KFG1 one mail per period and reader | 0 lost, 0 double over 200 runs with a kill at every step and two workers, and after a restore of the tenant | `pnpm test packages/server/test/report-schedules/kill.test.ts` |
| KFG2 rights in a scheduled file | 0 of at least 60 generated cases show a value the reader's own export would not; a branch or role changed between build and send counts as a case. TFIG6 extends it to pages with `report.figures`, over every registered figure | `pnpm test packages/server/test/report-schedules/rights.test.ts` |
| KFG3 schedule clock | 0 errors over 5 years, 6 time zones, all cadences, against a table worked out apart | `pnpm test packages/server/test/report-schedules/next.test.ts` |
| KFG4 summary | 100 % of printed statements true; 0 names of people in 40 prompts, among them reports with a sellers' figure and with targets per person; hostile names change nothing | `pnpm kpi:ai` |
| KFG5 worked numbers | all of 4.6 to the minor unit | `pnpm test packages/figures` |
| KFG6 figures reconcile | every row's figures equal the sum over the records its `filter` returns, 500 generated cases | `pnpm test packages/server/test/figures/reconcile.test.ts` |
| KFG7 speed | `figures.sales.summary` with 2,000,000 sales, measured first (TFIG2S03): three statements in one currency, five with the period before, and with a second currency one more per month. The target of each case is then fixed at twice its reading; the first at most 3,000 ms p95 | `pnpm kpi:k3` with the part's entry |
| KFG8 group | income less cost equals the sum of the companies' results in 1,000 generated ledgers | `pnpm test packages/figures/test/eliminate.test.ts` |
| KFG9 help | 20 of 20 set questions find the right article in the first three; at TFIG5's acceptance, every failure code of connections and every feature key of parts 48 to 58 then in `main` has an article | `pnpm test packages/help`, `node tools/checks/help-articles.mjs --coverage` |
| K1, K2, K4, K6 | 0 leaks; 100 %; 0 failed of 5,000; within noise | `pnpm kpi:k1 --gate`, `kpi:k2 --gate`, `kpi:k4 --gate`, `kpi:k6` |

Each track is accepted with `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`. One end-to-end test for the part (TFIG2S08): the manager of a branch opens a missed
target and reaches the sales behind it; group management compares two branches; the manager still cannot read the other branch.

## 10. Interfaces others rely on

- `defineTotalsDemand(key, extract)` (TFIG2): any module may ask for stored totals.
- `defineFigureSource({ key, typesOf, state })` in `packages/server/src/figures/sources.ts` (TFIG1): any importer or connection may say that it is incomplete. Parts 49 to 55 register theirs.
- `defineMeasure({ key, unit, needs, actual })` in `packages/server/src/figures/measures.ts` (TFIG6): a measure usable in plans. First ones: `sales_count`, `revenue`, `margin`, `extras`; TFIG3 adds `billed_minutes`, `parts_revenue`.
- `defineFigure({ key, feature, params, run })` in `packages/server/src/figures/figures.ts` (TFIG6): a figure of any module, at once usable in `report.figures`, the PDF, the sheet and a scheduled report. `useFigure` in `@erp/blocks`.
- `defineAdviceRule({ key, feature, needs, params, find })` (TFIG4): parts 49, 53 and 55 may add rules (rentals overdue, stored goods past their date).
- `defineArticle`, `defineFirstStep` (TFIG5): any module may bring an article and steps; none must.
- `buildPrint` with `preface` and `withSheets` (TFIG1).
- `@erp/figures` (TFIG6).

## What this part uses of part 48

Its text (`docs/design/part-48.md`, 10) wins over this one. The unit and the pack are each reached through a port file in `packages/server/src/figures/ports/`.

| What | Names | Used by |
| --- | --- | --- |
| The unit's record, by the caller's own store | `unitType(schema)` (null: no units here). Fields `state`, `class`, `branch`, `legal_entity`, `holding` (`own`, `consigned`, `customer`, `stored`, `none`), `received_on`, `acquired_on`, `disposed_on`, `sold_on`, `sold_internally`, `days_held`, `asked_price`, `asked_price_changed_on` | `ports/unit.ts`: TFIG2, TFIG7, TFIG4 |
| In stock | `holding = own` and `received_on` set (`inStock` of `@erp/units`); age from the later of `acquired_on` and `received_on`, as `days_held` (`ageFrom`, `agedAtLeast`: one place, Q57.50; part 48, D19 says `received_on` and is asked to say this). `received_on` is emptied when a unit leaves; the holding keeps its own copy: `unitHoldings(ctx, ids)`, at most 200 | `ports/unit.ts`: TFIG7, TFIG4 |
| Costs | Stored `cost_total`, `cost_expected`, `cost_over` (total less all expected, empty while nothing is expected), `cost_incomplete`, all with the tag `unit_cost`, in the currency of the holding's legal entity | `ports/unit-costs.ts`: TFIG2, TFIG7, TFIG4 |
| Cost entries and margin | `canSeeUnitCosts(ctx)`; `unitCostEntries(ctx, ids)`, at most 200: `holdingId`, `kind`, `expected`, `amount`, `base` (null: no rate yet), `date`, `legalEntityId` (who bore it), `source` with `line`, `reverses`, `reversed`; `unitMargin(ctx, id)`: `holdingId`, `state`, `net`, `costs`, `margin`. Money is `{ amount, currency }` | `ports/unit-costs.ts`: TFIG2, TFIG7 |
| The module's layer | `templates/modules/figures/module.json`; `composeStack` of `@erp/config/testing`; the check `module-layers` | TFIG6; the other tracks add pages |
| Panel | `registerRecordPanel` with `needs` | TFIG2 |
| Words | `$t(words:<word>.<form>)`, `defineWord`, `resolveWords`, `serverText`, `wordsOf(ctx, language)`; `unit`, `seller`, `buyer`, `branch`, `price` of part 48, `work_order` of part 54, `sale` of ours | every text; TFIG5 in its articles |
| Pack sections | `defineSection`, `startingAmount`; `packSection(ctx, key, { classKey })`: the pack the class comes from, else the neutral value; `packSections(ctx, key)` for a list over all packs | `ports/pack.ts`: TFIG2, TFIG4 to TFIG7, TFIG9 |

**The two sections** (`packages/industry-packs/src/sections/{figures,help}.ts`, module `figures`). No price, rate, address, formula, right or feature key.

| Section, member | Holds | Neutral value | Read | Made by |
| --- | --- | --- | --- | --- |
| `figures.salesSource` | the roles of D4 by keys: a proposal | none | active pack | TFIG6S03; filled in the packs by TFIG2S07 |
| `figures.stockGroupField` | the field that says what "same kind" is: a choice, reference or text field of the unit, checked with `PackRefs` | `class` | by class | TFIG7S03 |
| `figures.ageLimits` | days, rising, 1 to 6 | 30, 60, 90 | by class | TFIG7S03 |
| `figures.dayCost` | `startingAmount()`: a starting value (D19) | none | all packs, in the settings only | TFIG7S03 |
| `figures.statistics` | series of Q57.100, without an address | one Eurostat series | all packs | TFIG9S03 |
| `help` | keys of articles and of first steps to leave out or put first | none | active pack | TFIG5S05 |

`packSection` is built by TIP4 (its S07). `ports/pack.ts` gives the neutral value until then; whichever track of this part builds after it puts the call in, TFIG5S05 at the latest, which needs TIP4.
Who belongs to an audience of first steps follows from rights (Q57.114), not from the pack's role sets: a set is given once and not followed, so it does not say who has it.

## What this part assumes of other parts not built yet

| From | What is needed | In its catalog line? | Without it |
| --- | --- | --- | --- |
| TS9B | `wantedOf` accepts shapes from a registry; no change of its tables | not there; TFIG2 makes the change after its merge | live totals only, up to the 2 second guard |
| TUI10 | the parameter bar and the screen halves of the report blocks | yes | `report.figures` has fixed parameters until then |
| TBUY6 | `moduleStopped(key)` and `defineModuleStop` with `reading: 'goes_on'` or `'stops'` per key | design 49, 4.6 | TFIG1 waits for it |
| TBUY1 | expected purchase price, costs and margin written as TIP3's expected entries | design 49, section 10: `latestCalculation(ctx, { holdingId })`: `expected_price` including tax, `tax` beside it, `null` when there is none or it may not be read | port `ports/purchase-case.ts` asks by holding, so a unit bought twice has the plan of the right purchase. Expected price = `expected_price` less `tax`; the expected costs only when the unit has no expected entries. Without an answer: no expected price and margin, the costs stay |
| TBUY2 | `marketValueOf(ctx, unitIds)`, at most 50 a call: the last saved valuation with day and source, or `price_hidden` (then judged by date only, without a trace), for the price review; `demandOf(ctx, filter, period)`: units on sale at the end of the period, sold and days of supply, for the purchasing gap, so that TFIG4 shows the number the buyer sees; TFIG7's list of slow kinds asks the same port | design 49, section 10 | the price review uses only the time since the last price change; the purchasing gap uses TFIG7's own days of supply. That is another measure: units in stock, also in preparation, against units on sale, also not here yet (Q57.55, Q57.86) |
| TSAL2 (the type is TSAL8's) | on the record type `sale` (`docs/design/part-52.md` 4.2), stored fields, written by its follower `totals`: `amount`, `amount_with_tax`, `extras_amount`, `extras_count`; with the tag `unit_cost`: `cost`, `margin`, `margin_share`, `extras_margin`, `margin_state`; `state` with `open`, `won`, `lost`, `undone`; `decided_on`; `loss_reason`. How often a seller sells an extra is `attachRates` of TSAL16 (its Q52.1613). The margin is without financing income | design 52, 4.2 and A57-52-1: yes, stored | margin and extras are absent for that sale type |
| TFIN2 | `saleIncome(ctx, saleIds)`, expected and realised income from financing, nothing for a caller who may not read `sale_income` | design 53, 10.3 | that line is absent. It always stands apart: it is never on the sale and never added into the stored margin |
| TFIN12 | `unitLedgerOf(ctx, unitIds)`: what the ledger holds for the unit. The outcome of a unit shows a named difference as a note | design 53, 10 | no note |
| TWRK3 | `attendanceTotals`, `capacityTotals`, `workTimeTotals` (`{ from, to, by: 'user' \| 'orgUnit' \| 'day', orgUnitId? }` to minutes) and `attendanceEntries`, `workTimeEntries` (ids, minutes); minutes split at midnight of the legal entity's day; the caller's rights applied inside | no | TFIG3 cannot be built |
| TWRK2, TWRK1 | billed minutes and revenue per work order as stored fields; `billed_on`; state "work done, not billed" | no | utilisation works, efficiency and the rule "unbilled work" do not |
| TWRK4 | parts sold per work order line: amount, cost, date | partly | no parts figures |
| T18R, T18L | `ledger.reports.incomeStatement`; the types `ledger_entry` and `ledger_line` with `entry`, `partner`, `account`, `legal_entity`, `entry_date` | yes | no group totals |
| T17L | partner on the payable line of a supplier bill | yes | purchases between own companies stay unmatched and are shown so |
| T18A | failed postings as a figure source | no | the note "postings failed" is missing |
| Part 55 | nothing is read by a function of its own: rentals, service contracts and storage reach the figures as invoices, and their costs through TIP3. Its section 11 lists no function for figures, and none is needed for these rows. A rented unit stays in stock there (design 55, D29) | | a company names its rental units in the setting `figures.not_for_sale`; they stand apart and are in no old stock, turnover or days of supply (Q57.50) |
| Part 45, TWS5 | nothing; product help stays apart from the company's knowledge | | |
| Part 46 | one row per procedure with the class of 4.2 | yes, by its check | |
| Part 47 | nothing | | |

## Scale and reliability

| Question (COORDINATION section 15) | Answer | Measured |
| --- | --- | --- |
| 5,000 tenants | Nothing runs for a tenant without schedules. If one in five mails a report to five people each morning, 5,000 files are due within ten minutes. They wait in the queue `bulk`, spread by the offset of D7, one build at a time per workspace and worker process. Limits: 20 active schedules per tenant with readers other than the owner, 5 per person for oneself, 100 readers each, 500 files a day | KFG10: 5,000 deliveries of 1,000 tenants with a stand-in renderer of 1.5 s and 8 workers are all sent within 60 minutes; meanwhile no interactive job waits longer than before, within noise; and a person's own `reports.export.pdf`, `reports.export.xlsx` and an import wait at most 5 seconds longer (p95) in other workspaces, at most 20 in one that is sending. `node tools/kpi/report-schedules.mjs` |
| A job killed or run twice | Unique rows, stored bytes, a key per mail, state checked first (D6). Plans are saved in one change. Statistics are written by key; a second fetch writes the same rows. Advice stores only decisions | KFG1; for the others, each job's test runs it twice and killed |
| Cost to normal pages | None. No hook in the save path, no new query on a page. The blocks are loaded when a page uses them; the shell gets one button (TFIG5), nothing else. Stored totals add their usual trigger to a type that asks for them (part 32 measures it) | K6 within noise; shell bundle grows by 0 bytes, by at most 1 kB in TFIG5 |
| Switched off for one tenant | The feature key; within 30 seconds. Queued jobs check it and stop as `skipped`, code `feature_off`; the schedule stays and goes on when the key returns | test per key |
| Switched off for all | Staff set a stop with a reason (TBUY6), in force within 10 seconds. `figures.reports`: the jobs `build` and `send` and the changing procedures of schedules. `figures.summary`: the AI part only. `figures.pages`: every figure but the statistic, on screen and in files, reading too, because here reading is the load. `figures.statistic`: job and answers. Unreadable: the last known value for 5 minutes, then stopped, as the shared helper does | test: with `figures.reports` stopped nothing is sent, the schedules stay armed, and the last due period goes out after the stop is lifted |

## Inventory row -> requirement -> track

| Row (build report id) | Requirements | Track |
| --- | --- | --- |
| Reports by e-mail on a schedule (18.04) | Q57.1 to Q57.18 | TFIG1 |
| Targets, budgets and scenarios (18.05), with the module `figures` | Q57.20 to Q57.34, Q57.117 to Q57.119, Q57.122 | TFIG6 |
| Sales and seller results (18.06) | Q57.35 to Q57.41, Q57.46 | TFIG2 |
| Plan against outcome per deal (18.07) | Q57.42 to Q57.45, Q57.47 | TFIG2 |
| Stock age and tied-up money (18.08) | Q57.50 to Q57.56, Q57.60 | TFIG7 |
| Return calculator (18.11) | Q57.57 to Q57.59, Q57.61 | TFIG7 |
| Job and parts figures (18.10) | Q57.63 to Q57.71 | TFIG3 |
| Group totals; results by unit and internal transfers (18.11) | Q57.73 to Q57.79, Q57.81 to Q57.83 | TFIG8 |
| Exceptions and advice (17.08) | Q57.85 to Q57.95 | TFIG4 |
| Market share (18.09) | Q57.98 to Q57.106 | TFIG9 |
| Help and first steps (02.10, 24.08) | Q57.108 to Q57.116, Q57.120, Q57.121 | TFIG5 |
| Statements and exports (18.11, first part) | none: T18R and T18X | |

## 11. Corrections

**Split.** Nine tracks instead of five.

| Track | Now holds | Why |
| --- | --- | --- |
| TFIG1 | scheduled reports only | targets share nothing with it |
| TFIG6 (new) | plans, scenarios, the sale setting, the package `@erp/figures`, the block `report.figures` | the other tracks of figures stand on it, also on the module's layer it makes |
| TFIG2 | sale and seller results, outcome per unit | |
| TFIG7 (new) | stock and calculators | waits only for TIP3, not for buying and offers |
| TFIG3 | jobs, hours, parts | |
| TFIG8 (new) | group totals | waits for the ledger, not for the service module |
| TFIG4 | advice | |
| TFIG9 (new) | the public statistic | waits for no figure of units |
| TFIG5 | help | |

**Needs.**

- TFIG1: TBUY6, the stop for all companies. The other tracks reach it through TFIG1; TFIG5 connects to no stop.
- TFIG6: TFIG1, for the notes on incomplete sources and the scheduled file the block is proven in; TUI10, for the parameter bar and the screen halves of the report blocks (all its steps can start now). TIP1 (section and words), TIP8 (the module's layer), TIP11 (words in built-in texts).
- TFIG2: added TFIG6 (setting and package), TIP2 and TIP3 (unit, holdings, cost entries, margin), TIP14 (panel), TS9B (registration of shapes). TSAL2 kept (it brings TSAL8, whose record type `sale` is read). TBUY1 itself (`latestCalculation`): TSAL2 no longer brings it (part 52, A57-52-1). TS9B stays a need, because a step changes its file `totals/plan-tenant.ts`; it is far ahead of TSAL2.
- TFIG7: TFIG6, TIP2, TIP3. Not TBUY1 and TSAL2: stock age needs neither.
- TFIG3: added TFIG6, and TWRK2 for billed minutes; T14F and T18R move to TFIG8. TWRK4 is wanted, not needed: only the parts figures wait for it.
- TFIG8: T14F, T18R, TFIG6. T17L is named as wanted, not needed.
- TFIG4: TFIG2, TFIG3 kept, TFIG7 added, with TIP2 and TIP3, whose fields its rules read. The statistic left.
- TFIG9: TFIG6, TIP1 (its member of the section). TFIG5: TIP4 kept; TIP1 (the section `help`) and TIP11 (`wordsOf`) named beside it.
- When two customers are merged (part 52, A00-52-2): once `TSAL6` is in `main`, a table of ours with a pair of type and record id gets `registerRecordMerger` or a line why not (check `merge-tables`); `TSAL6` writes the lines for what is in `main` that day, a later track its own.

**The hold, and what needs nothing of part 48.** No track of parts 49 to 57 starts before TIP2 and TIP8 are in `main` or in the lane as code. Of themselves these need nothing of part 48: all of TFIG1; TFIG3 and TFIG8 but for their page in the module (through TFIG6);
in TFIG6 the package, tables, measures, plans, `defineFigure` and print (S01, S02, S04 to S11; S03 only for the section); TFIG7S01 and S02; TFIG9 but for S03 and S07; TFIG5S01, S02, S03 and S06. They stay held until the chain lifts it for them.

**Sizes.** The catalog had 55 steps for five tracks. The specs have 106 for nine: TFIG1 15, TFIG2 11, TFIG3 9, TFIG4 11, TFIG5 12, TFIG6 17, TFIG7 11, TFIG8 11, TFIG9 9. Eighteen are reviews and acceptances, and 15 are screens, which the first cut did not have. The rest of the
difference is the ports to the neighbours, the clock of the schedules and the way of a figure into print. No track passes 18 steps, so the screens stay with their feature.
