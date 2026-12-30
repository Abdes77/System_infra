# Part 40: switching in (importing data and preferences from anywhere)

Source: `docs/DECISIONS.md`, line "OWNER (21 December 2026, in a planning conversation): pause the
export part for now and focus on making a plan for integrations to be able to import data from the
main platforms that our potential customers might be using now …". Part 40 is new: its migration
numbers are `4000` to `4099` (`autobuild/CHAIN.md`, rule 1), its requirement ids `Q40.<n>`, its
track ids start with `TIMP`, its feature keys with `intake.`. The module is named "intake" in code:
`switch` is a reserved word of the language and `switchover` is the standby's word (part 31).

This file is the plan of the part: what it delivers, the decisions, the tracks and their order.
Which tracks are being built is on the board (`node autobuild/coord.mjs board`), from the catalog `autobuild/tracks/part-40.json`. Section 13 is the check,
made on 21 December 2026, that the part builds nothing a second time, writes nothing an open-source
package already does, and stays out of the way of the other chains; where it and an earlier section
differ, section 13 was applied to the earlier section.

Five detailed designs were written after this file, and their corrections are applied here. Each
has the exact tables, names and rules of its piece; this file only points to them:

- `docs/design/part-40-core.md` ("the core design"): projects, staging, preview, load, report, undo. Its
  independent review is `docs/design/part-40-core-review.md`; section 5 there fixes the names and
  shapes the other designs use.
- `docs/design/part-40-sources.md` ("the sources design"): reading from connected platforms. Its
  independent review is `docs/design/part-40-sources-review.md`.
- `docs/design/part-40-documents.md` ("the documents design"): PDFs, Word files, e-mails, photos. Its
  independent review is `docs/design/part-40-documents-review.md`; section 2 there is for TIMPU1.
- `docs/design/part-40-settings.md` ("the settings design"): what the workspace lacks, people and
  owners, files of imported records. Its independent review is
  `docs/design/part-40-settings-review.md`; section 3 there is for TIMPCB.
- `docs/design/part-40-changes.md` ("the changes design"): matching rows to records that are already
  here, fetching changes, the cut-over, learned profiles. Its independent review is
  `docs/design/part-40-changes-review.md`; section 3 there is for TIMPD1.

Where two of them disagree about a table, a procedure or a job, the core design wins. What is known
of each outside system is in `docs/design/part-40-vendors/`.

## Summary in plain language

A company that signs up answers one question: "Where is your data today?" There are three
answers, and all three end in the same place.

1. **"In a platform you know"** (HubSpot, Pipedrive, Jobber, Google Sheets and the others of
   section 3). The person signs in to that platform once and gives read access (for a few
   platforms an administrator hands over access values instead). The app reads
   everything it can use: companies, contacts, deals, notes, tasks, files, and also how the
   company had set its old system up (its own fields, its sales stages, its lists of choices, its
   users). It shows what it will bring over, and after one confirmation it brings it over.
2. **"In files"** (an export from any system, Excel sheets, a phone's address book). The person
   drops the files. If they are the export of a platform the app knows, they are handled like
   answer 1. If not, the app works out by itself what each column means, with the AI's help, and
   shows its reading for the person to correct.
3. **"Nowhere in particular"** (paper, a notebook, business cards, emails, PDFs). The person
   pastes text or drops documents and photos; the AI turns them into rows, which then go the way
   of answer 2. A company with nothing at all starts from the template and adds as it goes.

Whatever the answer, the same things hold:

- **Nothing is written before a preview.** The person sees counts, twenty examples as they will
  look, and every problem found (duplicates, bad addresses, rows that cannot be read).
- **Nothing is lost silently.** Every source row ends as created, updated, unchanged, or skipped
  with a reason, and the skipped rows can be downloaded, corrected and sent again.
- **Imported data makes no noise.** No email, notification, workflow or outgoing call is set off
  by an imported row unless the person asks for it.
- **The old system can keep running.** After the first import the app can fetch only what
  changed, as often as wanted, until the day the company switches for good.
- **It can be undone.** One import can be taken back as a whole.
- **It respects the same rules as everything else**: one company's data never reaches another,
  and an import writes only what the person running it may write.

Uncommon systems need no connector of their own: their export files go through answer 2. Each
mapping a company approves can be turned by staff into a ready-made one, so the second customer
coming from that system gets answer 1's experience.

## 1. What this delivers, and what stays out

One module, "Intake", with one pipeline and many doors into it.

```
 connected platform ─┐
 files, exports ─────┼─> staging ─> understanding ─> preview ─> load ─> report ─> keep in step ─> cut over
 documents, photos ──┘   (raw rows)  (mapping and     (dry run)  (record   (counts,   (changes only)
                                      preferences)               store)    undo)
```

Delivered:

- Source adapters that **read** from connected platforms (section 3), through the connectors and
  the gate of T08A and the OAuth of TOAU.
- File readers: CSV in any dialect, Excel, vCard, JSON, and zipped export bundles; recognition of
  the export files of known platforms.
- Understanding: ready-made profiles for known platforms; for everything else a proposal built
  from fixed rules first and the AI second; always a JSON import plan the person can correct.
- Preferences: the source's own fields, choice lists, sales stages, tags, owners and company
  settings become proposed changes to the workspace's configuration and a list of people to
  invite.
- Preview, load, report, undo, fetching changes until cut-over, and the cut-over itself.
- Extraction of rows from unstructured material by the AI.
- A staff path: staff help a customer with an import through the support sign-in that exists, and
  promote approved mappings to shared profiles.

Out:

- **Sending data out** to other platforms. That is TINT and TINT2 of part 37, paused by the same
  owner line. Section 9 says how the two meet later.
- **Roles and permissions** of the old system. They are never imported: a person sets them. The
  import only lists the source's roles and who held them, as a reading aid.
- **Automations, email sequences and report definitions** of the old system. They cannot be
  copied faithfully between products. The import lists them by name; rebuilding one is the work
  of the AI builder help (T13E).
- **Accounting data** (chart of accounts, opening balances, open invoices, Fortnox, Visma,
  QuickBooks, Xero). It waits for parts 14 to 18; T18S already plans the SIE 4 import. Part 40
  leaves the door open (section 3, wave 4).
- **Every screen** (builder rule 16). The part is built as data, logic, procedures and jobs,
  proven by tests; section 10 lists the screens that wait for the owner's mockups. Until they
  exist, staff can run an import for a customer through the API.
- Reading a mailbox to suggest contacts: it needs the Gmail and Microsoft 365 mailboxes of TCH.

## 2. What exists today, and what is reused

| Piece | State on 21 December 2026 | Use in part 40 |
| --- | --- | --- |
| `records.importCsv` (`packages/server/src/procedures/csv.ts`) | built: one CSV, one record type, the header must be the field keys, 5,000 rows, in the request | its cell parsing, formula neutralising and row checks are reused; the file readers feed the same row shape |
| Import as a job (T06C: `records.importStart`, `tenant.imports`, chunks, each row exactly once, quota check) | in `main` (`25c73fd5`, pull request 71) | the only writer of imported rows; part 40 hands it batches (M5) and adds no second writer |
| Connector rows, match field, scheduled imports (T09F) | chain B, being built since 22 December 2026 (`claude/final-build-t09f`) | part 40 writes none of its pieces again and, by the changes design (D1), does not wait for it: matching happens before the hand-over (M7) and fetching has a schedule of its own per project. Not needed to read lists from a connector: an operation can return a whole page today (sources design, S3) |
| Connectors and the gate (T08A), OAuth 2 (TOAU) | built | every call to a platform |
| Connector files `hubspot`, `gohighlevel`, `housecall_pro`, the fake vendors, the mapping transforms (TINT) | on branch `claude/final-build-tint` (10 of 15 steps), not in main | not copied and not written again; section 9 |
| Model adapter and AI tasks (T13C) | built, one task (`chat`), text only; chain B's unmerged T13D, T13E and T13F change the adapter | two new tasks through `askModel` and the AI SDK it wraps, no harness of its own; only picture input waits for those three tracks (track TIMPU3) |
| Draft operations of the builder (`builder.draftApply`, T04) | built | the only way preferences reach the configuration |
| Files and attachments (T03), jobs (T02A), notifications (T07A), settings registry (TSET), restore manifest (TRST1), knowledge crawl (TKNW) | built | attachments of imported records; job queue `bulk`; the "import finished" notice; module settings; table classes; company facts from the website |
| Lead-data import of the owner's repository (`packages/knowledge/src/import` of Abdes77/customer-support) | not ported (part 37 left it out) | builder rule 15: each track checks it before writing a parser or a mapping routine |

## 3. Sources, in waves

The list follows who the product is sold to first: small and medium companies in the EU and North
America that need a CRM (`docs/REQUIREMENTS.md` section 1), and the service trades the owner's
connectors already serve (part 37). It is a proposal: section 12, point 1.

| Wave | Door | Sources | Why here |
| --- | --- | --- | --- |
| 1 | Files | Any CSV or Excel file; vCard (phones, Google and Apple contacts); the export bundles of HubSpot, Pipedrive, Salesforce, Zoho CRM and Jobber | Covers every company from the first day, also those whose plan at the old vendor has no API access |
| 1 | Connected | Pipedrive first, with a token the customer pastes; HubSpot and GoHighLevel as soon as their connector files are in `main` (section 9) | The CRMs most used by small companies |
| 2 | Connected | Jobber; Housecall Pro under the same condition as HubSpot. ServiceTitan by its export files; by connection only with the vendor's written yes | The service trades |
| 2 | Connected | Google Sheets (the person gives the links), Google Contacts, Outlook contacts, Airtable, Notion, monday.com. A workbook in OneDrive is not read by connection: the person drops it as a file | Companies whose "system" is a sheet or an address book |
| 2 | Documents | Pasted text, PDFs, Word files, e-mails, photos of lists and business cards | Companies with no system |
| 3 | Connected | Salesforce, Zoho CRM | Their address differs per customer or region, which the gate does not allow today (section 6, M9) |
| 4 | Connected and files | Fortnox, Visma, QuickBooks, Xero; SIE 4 | With the accounting parts |
| any | Learned profile | Any system a customer came from | Section 6, M11 |

What is read from a connected CRM, where the platform has it: companies, people, deals with
their pipeline and stage, leads, activities (calls, meetings, emails logged), notes, tasks,
quotes or estimates with their lines, files; and as preferences: custom fields with their types
and choices, pipelines and stages, tags, users and teams, currency, time zone, language.

**The vendors' terms come first.** The terms of eight vendors reportedly limit use by a competing
product or want a partner programme (sources design, section 7.1). Until the owner has answered
(section 11), those connections are built and tested against fakes only and stay off. Import from
files does not depend on this.

Every vendor call in this part is written from the vendor's public documentation at build time
and checked against a fake; none is checked here. What the notes in `docs/design/part-40-vendors/`
say is marked there as read, seen in a search, or remembered. Each connector step tells the owner
what to check live (section 11).

## 4. The path of one import

1. **Project.** The person starts an *intake project*: one move from one source. A workspace may
   hold several (HubSpot for sales, a sheet for the price list).
2. **Collect.** A job reads the source into staging: every object, page by page, with a saved
   cursor, paced to the vendor's limits. Files are parsed into the same staging rows. Raw rows
   are deleted 30 days after the last activity in the project.
3. **Understand.** The import plan is made: for each source object, the record type it becomes,
   each field's target and transform, how references are found, the match rule, and the
   configuration changes it needs. From a profile where one exists; otherwise from rules and the
   AI.
4. **Preview.** A dry run over all staged rows: counts per type (create, update, unchanged, skip),
   examples, issues, what has no place in the workspace, rows that occur twice in the source (M7),
   quota, expected duration. Nothing is written.
5. **Confirm.** One confirmation for a new, empty workspace. In a workspace that already has
   records, each configuration change and each "update" rule is confirmed by itself.
6. **Load.** Configuration first (draft, then publish, through the builder's path), then records
   in dependency order (companies, people, deals, activities, notes, tasks, files), each row once.
7. **Report.** Source count against created, updated, unchanged and skipped per type; totals that must agree
   (the sum of open deals per stage, for example); the skipped rows as a file.
8. **Keep in step.** Until cut-over, a run fetches what changed at the source since the last run.
9. **Cut over.** A last run, the report, then the connection's tokens are revoked.

## 5. Tracks

| Track | Module | Needs in `main` | Steps |
| --- | --- | --- | ---: |
| TIMPK | `@erp/intake`, pure and browser-safe: column detection, header matching, the import plan (format, check, apply to a row), transforms, the rules-only proposal (section 14) | merged only | 11 |
| TIMPR | `@erp/intake-files`, server side only: readers for CSV, Excel, vCard, JSON and zip bundles, with their limits (section 14) | merged only | 9 |
| TIMPP | Profiles as data: format, registry, check; first profiles and export-file fingerprints (HubSpot, Pipedrive, Salesforce, Zoho CRM, Jobber, generic address book), kept in `templates/crm/intake/` because they name the template's record types (M15) | TIMPK, TIMPR | 10 |
| TIMPA | AI mapping: task `intake.map` (a structured answer in the plan format, no tool, through `askModel`), its evaluation cases | TIMPK | 9 |
| TIMPS1 | Intake core 1: every table of the core, projects, uploads, staging, the plan, the import mark | TIMPK, TIMPR | 12 |
| TIMPS2 | Intake core 2: undo | TIMPS1 | 7 |
| TIMPS | Intake core 3: preview, load through T06C's import, report | TIMPS1; TIMPS2 before its step S11 | 13 |
| TIMPCB | From a wished set-up to draft operations, pure functions | merged only | 6 |
| TIMPCO | Handing a record to another owner, in the record store (changes frozen clauses) | merged only | 6 |
| TIMPC | Preferences: the set-up of a project (record types, fields, choices, stages): propose, show, apply, settle | TIMPS1, TIMPCB | 9 |
| TIMPCP | People: list, match, invite, ownership and person fields | TIMPS, TIMPCO | 11 |
| TIMPCW | Workspace settings, once they exist | TIMPC, T14E, TF14 | 5 |
| TIMPFB | Keeping a file: store, scan, attach, drop, fetch from a fixed host | merged only | 8 |
| TIMPF | Files of imported records from an export bundle | TIMPS, TIMPFB | 11 |
| TIMPFV | The bytes of files of connected platforms | TIMPF, TIMPVW | 6 |
| TIMPV1 | Reading from connected platforms: the source interface, its test kit, Pipedrive (exemplar) | merged only | 9 |
| TIMPVG | Google Sheets and Google Contacts | TIMPV1 | 6 |
| TIMPVM | Outlook contacts | TIMPV1 | 5 |
| TIMPVA | Airtable | TIMPV1 | 5 |
| TIMPVJ | Jobber | TIMPV1 | 5 |
| TIMPVN | Notion | TIMPV1 | 5 |
| TIMPVD | monday.com | TIMPV1 | 5 |
| TIMPVH | Hosts and clients that belong to a customer (M9) | TIMPV1, TINB2 | 8 |
| TIMPVW | Connected platforms in the import: collecting, and the profiles | TIMPV1, TIMPS1, TIMPP; TIMPS before its step S06 | 8 |
| TIMPVO | Sign-in for Pipedrive, Notion and monday.com | TIMPVH, TIMPVN, TIMPVD; the owner's answer on their terms | 6 |
| TIMPVS | Salesforce | TIMPVH, TIMPP; the owner's answer on the terms | 6 |
| TIMPVZ | Zoho CRM | TIMPVH, TIMPP; the owner's answer on the terms | 6 |
| TIMPVT | ServiceTitan | TIMPVH; a written yes | 5 |
| TIMPU1 | `@erp/intake-docs`: documents to lines, tables, places and page pictures | merged only | 13 |
| TIMPU2 | Task `intake.extract` for text, its evaluation | TIMPU1, TIMPK | 9 |
| TIMPU3 | Picture input of the model adapter, pictures in the task, their evaluation | TIMPU2, T13D, T13E, T13F | 7 |
| TIMPU | Documents on the server: procedures, one job, estimate and confirmation, setting | TIMPU2, TIMPS1, T13F; TIMPS before its step S06 (picture pages: TIMPU3) | 10 |
| TIMPDW | The import writer keeps the version a decision was made at; who uses a connection | to build: merged only; its pull request: T09F | 5 |
| TIMPD1 | Deciding matches and fields, pure functions | merged only | 6 |
| TIMPD2 | Importing into a workspace that already has records: matching in the preview, field by field, what waits for a person | TIMPDW, TIMPD1, TIMPS, TIMPK | 10 |
| TIMPD | Fetching changes on a schedule, the comparison, the cut-over | TIMPD2, TIMPVW, TIMPS2 | 13 |
| TIMPL1 | The shelf of learned profiles: closed format, platform tables, staff side | TIMPK | 7 |
| TIMPL | Offering and using learned profiles | TIMPL1, TIMPS, TIMPP | 7 |

38 tracks, 299 steps. HubSpot, GoHighLevel and Housecall Pro by connection are about five
steps more, once their connector files are in `main` (section 9). Order of starting:

- **Started on 21 December 2026, needing nothing unmerged:** TIMPK, TIMPR, TIMPV1, TIMPU1 and
  TIMPCB, beside each other; and TIMPS1, ahead of its needs, with the steps that use neither TIMPK
  nor TIMPR. They change nothing a customer sees.
- **Started after them the same day:** TIMPD1, and, on the verdict of the review of their design,
  TIMPCO and TIMPFB. TIMPDW is being built since 22 December and
  lands after T09F, which changes the same two import files.
- **When TIMPK is in:** TIMPA and TIMPL1; with TIMPR in too, TIMPP. (T06C, which the core's load
  uses, is in `main`.)
- **When TIMPS1 is in:** TIMPS2 and TIMPS beside each other. Together they give the smallest useful
  thing: files of any shape into the record types, with a proposed mapping, a preview, a report and
  undo. That covers a company moving into an empty workspace, for everything the workspace already
  has a place for. TIMPC can start then too, once TIMPCB is in.
- **When TIMPS is in:** TIMPCP, TIMPF, TIMPD2 and TIMPL beside each other; TIMPFV after TIMPF and TIMPVW;
  TIMPCW when T14E and TF14 (other chains) are in.
- **When TIMPV1 is in:** TIMPVG and TIMPVM first, then TIMPVA, TIMPVJ, TIMPVN and TIMPVD; TIMPVW as
  soon as TIMPS1 and TIMPP are in too, with the vendors there by then; TIMPVH as soon as TINB2 is.
- **Documents:** TIMPU2 after TIMPU1 and TIMPK; TIMPU3 when T13D, T13E and T13F are in; TIMPU after
  TIMPU2, TIMPS1 and T13F, with TIMPS there by its step S06.
- **TIMPD2** adds importing into a workspace that already holds the same people or companies; **TIMPD**
  follows it and TIMPVW and TIMPS2. Neither uses anything
  of T09F (changes design, D1; its review agrees), but both need TIMPDW, which lands after it.
- **Last:** TIMPVO, then TIMPVS and TIMPVZ, each only after the owner's answer on the vendor's terms;
  TIMPVT only with ServiceTitan's written yes. Until then those customers use their export files.

The list of the tracks is the catalog `autobuild/tracks/part-40.json`; their state is on the board
(`autobuild/COORDINATION.md`). A track starts when every track it needs is in `main` or waits in
the lane; none is built on another chain's unmerged branch. Among chain D's own tracks, a waiting
track whose need is being built now may start early on that need's branch (the owner's order 15 of
22 December 2026): it merges the need's head at step boundaries, changes none of its files, and
closes on a `main` that holds the need. `autobuild/CHAIN_D.md`, "Still open", names them.

## 6. Design decisions

**M1. One pipeline; a source only reads.** A source adapter has no say in what is written. It
answers four questions: which objects exist and what their fields are, the next page of one object
(with a cursor and an optional "changed since"), a file's bytes, and the source's settings
(pipelines and users). Each question is one or more small functions that return one page, so a job
can stop between any two calls (sources design, S2 and section 4). Everything after staging is the
same code for every source. Rejected: one importer per vendor, each writing records; it repeats the
hard parts (references, duplicates, exactly once, undo) thirteen times.

**M2. The import plan is JSON, never code** (`CLAUDE.md`). `{ version, objects: [{ source, typeKey |
newType, match, fields: [{ from, to | newField, transform?, options? }], references: [{ from,
toObject, by }] }], preferences: [...] }`. Profiles, AI proposals and a person's corrections all
produce this one format; `@erp/intake` checks it and applies it to a row. A transform is one of a
fixed list (text, name split, e-mail, phone with a default country, number and money with the
decimal sign and currency, date and date-time with the format, boolean, choice by a value map,
several choices by a separator).

**M3. Rules first, the AI second, the person last.** For a source without a profile: (a) value
patterns give each column a type (e-mail, phone, address, date in its format, money, yes/no);
(b) a dictionary of header names, in English, Swedish and the test language to begin with, gives
the likely field; (c) the AI is asked only for what is still open, and for the question rules
cannot answer: what kind of thing a sheet holds. It sees the column names and at most 5 example
values a column; at most 20 whole rows a sheet only when an administrator allows it (the setting
`ai.sends`, core design 4.4). Its answer must pass the plan check or is dropped. (d) The person
corrects. A workspace
with the AI off, or a tenant that will not send samples, gets (a), (b) and (d).

**M4. The AI proposes; it writes nothing.** `intake.map` and `intake.extract` have no tool at all;
they give a structured answer (the `output` schema of `askModel`), because the provider's current
models refuse a forced tool. Source content is untrusted text: it is given to the model as data, the
answer is JSON of
a fixed shape, and each task has the injection, canary, permission and quality cases every AI
task needs (`docs/HOWTO.md`, "Add an AI task"). Extraction answers rows with, for each value,
the place in the document it was read from, so the preview can show it.

**M5. T06C's import job is the only writer.** Rows are written through the record store as the
person who confirmed, with that person's present roles, each row once: every row has a command id,
and `tenant.command_log` keeps a repeated command from writing twice (there is no marker table of
its own). What a row became is read from the record's history. The
intake hands T06C one `tenant.imports` row of at most 1,000 rows at a time, in dependency order, and
changes no line of T06C's files (core design, C2 and C3). A project's size is its own limit key
`intake.rows` (default 250,000, raised by staff); the records it would create are checked against
`records.count`. A plan's fields are turned into the header of field keys that T06C's import takes:
transforms run before the hand-over, so the writer needs no new mapping code. One small change to
T06C's two import files is TIMPDW's: a line may carry the version of the record a decision was made
at, so that an edit saved in between is not overwritten (changes design, D10).

**M6. Links remember where each record came from.** `tenant.intake_links` ties an object and a source
id of a project to the record it became, with the record's version and a hash of what was written.
It resolves references (a deal's company is looked up by its source id), makes a repeated run
update and not duplicate, and drives "changed since". A second table, the ledger
`tenant.intake_writes`, has one row per record write the intake asked for, with its command id; undo
and the import mark (M8) read it. Neither holds record values. Columns: core design, section 3.

**M7. Duplicates are decided before the load.** Per type a match rule: none (always create), by
a field (e-mail for a person, the web address or the registration number for a company; of a web
address host and path are compared), or by the link of an earlier run. A link gives the record's id,
which T06C's import updates as
`importCsv` does today. A row without a link is matched to an existing record in
the preview (TIMPD2; changes design, D2 to D9), before the hand-over: the writer gets the record's id
and has no matcher of part 40. The outcomes are T09F's (its design 2.44: none creates, one updates,
two is `ambiguous_match`), and what is not clear waits for a person. In a scheduled run nobody
looks at, a first match always waits. For a matched record each field is decided by itself, so a value
changed here is not overwritten unasked. The keys compared are
those of `normalizeEmailKey` and `normalizePhoneKey` (`packages/server/src/inbox/leads-resolve.ts`),
which the inbox already uses. Matching by likeness of names is not in this part: if part 39's
`@erp/leadfinder/identity` is in `main` when a track needs it, that is used. The preview counts
each outcome. Rows that repeat inside the source follow one fixed rule, since the plan has no rule
for them: of several rows with the same source id the last is kept and the others are skipped with a
reason; rows without an id are told apart by their content (core design, C12).

**M8. Imported rows are marked, and the mark keeps things quiet.** Without a mark, 10,000 imported
contacts would start a matching workflow 10,000 times. The mark is not carried in the audit entry or
the event: it is found from the command id of the write, which the ledger holds (M6). A job that
reacts to record events asks `isQuiet(db, write, kind)` (core design, C5 to C7). So no frozen clause
changes, T06C's job gets no line, and nobody outside the intake can set the mark. Today workflows are
the only thing record events set off (a notice or an e-mail about a record comes from a workflow
step), so the mark is read in one place, `packages/server/src/jobs/workflows-trigger.ts`; outgoing
webhooks (T09E) and integration rules (TINT) must ask the same question (section 13.3). A project may
switch each kind on. Imports made directly with `records.importCsv` or `records.importStart` are not
marked and stay as loud as today.

**M9. A vendor whose address differs per customer needs a gate rule of its own.** The gate takes
hosts fixed by the connector (`docs/HOWTO.md`, "Add a connector with OAuth", point 2). Salesforce
gives each customer its own address, Zoho one per region, and Pipedrive one per customer once a person
signs in instead of pasting a token. TIMPVH adds the rule: the host comes from a setting chosen
before the sign-in, one value of a closed list or one name in front of a fixed ending, never from an
answer of the vendor. It also adds a client id and secret per connection, which ServiceTitan and
Salesforce need (sources design, S8 and section 6), with its own independent review. monday.com has
one address and needs no such rule.

**M10. Preferences go through the builder's draft, with the person's grants.** The source's
fields and choices become `DraftOp`s for `builder.draftApply`; they are previewed and published
like any change, and rolled back the same way. A source field that matches a template field is
mapped, never duplicated. Several pipelines at the source become one choice field `pipeline` plus
the stage choices. People become a list of invitations the person confirms, because each uses a
seat. An imported record first belongs to the importer; the link keeps the source's owner. After the
load, and again when that person joins, the record is handed over by a new function of the record
store that only the intake calls (TIMPCO; it changes `docs/contracts/records.md` and
`permissions.md`, settings design, P13 to P17 and 6a). It hands over only a record the caller made and
still owns. After it, an importer who may delete only their own records can no longer undo those.
Without the builder feature or its grants
nothing is changed: what has no place can only be mapped to a field that exists or left out, and the
report counts it (P11).

**M11. Learned profiles.** When a plan made for an unknown source is approved, its structure
(source object and column names, targets, transforms; no values) can be offered to staff, if the
tenant's admin agrees. Staff review it and publish it as a profile; the next file with exactly
the same column names gets it (changes design, L1 to L10). Profiles learned from customers live in the
platform schema only, never in the repository; publishing one is a staff permission.

**M12. Undo.** Undo of a run goes through the ledger, newest write first. It deletes, through the
record store, the records the run created that nobody changed since and nothing else points at, and
lists the ones it kept with the reason. Records the run updated get their old values back from the
record's history. The store has no "restore" or "revert" of its own, so undo is built from its
`remove`, `update` and `history` (core design, C19 and 5.6). It is possible for 30 days after the
run. Configuration is rolled back by the existing rollback.

**M13. One connector file per vendor.** Reading and, later, sending use the same connector key,
settings and secrets, so one sign-in serves both (section 9). A vendor whose customers can also paste
a token has two entries in that one file, one per way of signing in (sources design, S7). An import
asks for read scopes only. Calls are recorded with the source `import`, which
`connector_calls_source_check` already allows, so that shared constraint is not touched; TIMPV1 adds
the word to the type in `connectors/call.ts`. A vendor's own npm client (section 13.2) cannot
make the calls, because every call goes through the gate; it is read for the shape of the
vendor's answers.

**M14. Files in.** Size and row caps per file, a cap on the unpacked size and entry count of a
zip, no formula is ever evaluated. An uploaded file is at most 25 MB, because the object store takes
no more (core design, C16). Cells are stored as they are, also one that begins like a formula;
`neutralise` of `procedures/csv.ts` protects a CSV on its way out, and `restore` undoes it on the way
in. No reader is written by hand: section 13.2 names the
package for each format, and `parseCsv` of `procedures/csv.ts` stays the reader of the app's own
export format only.

**M15. Nothing about the CRM template outside `templates/crm`** (`CLAUDE.md`; check
`no-crm-code`). `@erp/intake` knows no record type. Its header dictionary is keyed by general
*concepts* (`person.first_name`, `organisation.name`, `money.amount`), as data files. Which field
of which record type holds a concept, and every profile of a vendor's export (which names the
template's types), are data files under `templates/crm/intake/`, read by the server and handed
to the package. A source never picks objects by name, so the exception TINT made in
`tools/checks/no-crm-code.mjs` is not needed (sources design, S9).

## 7. Data (numbers in the part's block)

| Track | Migrations | Tables |
| --- | --- | --- |
| TIMPS1 | tenant `4000` to `4003` (`4004` to `4009` free for repairs) | nine: `tenant.intake_projects`, `tenant.intake_runs`, `tenant.intake_sources` (uploaded files), `tenant.intake_objects` (one per table of the source), `tenant.intake_source_info` (fields, pipelines, users and files a connected source tells of), `tenant.intake_rows` (staging), `tenant.intake_keys` (references by a column), `tenant.intake_links`, `tenant.intake_writes` (the ledger) |
| TIMPC | tenant `4010` | `tenant.intake_setup` (what the workspace lacks, item by item, and the choice made for each) |
| TIMPCP | tenant `4011` | `tenant.intake_people` (people of the old system, and which member each one is), `tenant.intake_waiting` (values that wait until a person joins) |
| TIMPF | tenant `4020` | `tenant.intake_files` (source file, state, reason, the stored file). The run kinds of all tracks are in `4000` |
| TIMPU | tenant `4050` | `tenant.intake_documents` (one reading: its lines, state, estimate and confirmation; `transient`). The places of values stand in `tenant.intake_rows.places`, which TIMPS1 makes, so `4050` does not add that column |
| TIMPD2 | tenant `4040` | `tenant.intake_match_keys` (hashes only, `transient`), `tenant.intake_holds` (what waits for a person, `restore`); a column each on the links and the rows |
| TIMPD | tenant `4041` | `tenant.intake_watches` (the schedule of a project, `restore`); columns on runs, links and projects |
| TIMPL1 | platform `4030` | `platform.intake_profiles`, `platform.intake_profile_offers` (no value of a customer) |
| all others | none | profiles of TIMPP are files under `templates/crm/intake/` (M15). |

The columns are in section 3 of the core, documents, settings and changes designs, and in section 7
of the changes design for the platform tables. Every tenant table starts its key with `tenant_id`, is
protected with `tenant_fn.protect`, and is classed in the restore manifest of TRST1: projects,
runs, sources, links and the ledger `restore`; objects, rows, keys and source info `transient`. A
restore leaves transient tables as they are, so TIMPS1 adds a restore step that stops running imports
and marks the staging as out of date. Staging holds source rows before they are records; it is never
read as record data, and a row's values leave it only through the record store. It is deleted 30 days
after the last activity in the project (core design, C20).

## 8. Server and API (names; the specs hold inputs and outputs)

- `@erp/intake` and `@erp/intake-files`: section 14. `@erp/intake-docs`: documents design, 10.1.
- Source adapters: `defineIntakeSource` (not `defineSource`, which part 39 uses for lead sources) in
  `packages/server/src/intake/sources/`; vendor API code only there and in the connector files. Its
  members: sources design, section 4.
- Procedures (group `intake`; inputs, answers and refusals: core design, 4.3): `projects.create`,
  `.list`, `.get`, `.update`, `.remove`; `files.start`, `.complete`, `.remove` (the browser puts the
  bytes straight into the store, so adding a file is two calls); `collect.start`; `runs.get`,
  `.cancel`; `tables.get`; `plan.get`, `.propose`, `.save`; `preview.start`, `.get`; `load.start`;
  `report.get`, `.skipped`; `undo.start`, `.kept`. TIMPU adds `documents.*` (documents design,
  section 4), TIMPC `setup.*`, TIMPCP `people.*`, TIMPF `attachments.*` (settings design, 4.3), TIMPD2
  `holds.*`, TIMPD `changes.*` and `cutover.*` (changes design, 4.3), TIMPL `profiles.*`. Staff
  (TIMPL1): `staff.intakeProfiles.*`. Staff who run an import for a customer use the support sign-in
  that exists and the customer's own procedures; there is no procedure for it (changes design, L10).
- Jobs on `bulk`: `intake.collect` and `intake.sweep` (TIMPS1), `intake.undo` (TIMPS2),
  `intake.preview` and `intake.load`, which feeds T06C (TIMPS), `intake.people` and `intake.joined`
  (TIMPCP), `intake.attachments` (TIMPF),
  `intake.changes` (TIMPD), `intake.extract` (TIMPU; exact reading is part of `intake.collect`).
  Elsewhere: `intake.changes.fire` on `automation` (TIMPD), `intake.profiles.send` on `interactive`
  (TIMPL).
- An import never holds up the workspace's other bulk work: every long job of the intake does one short
  slice and queues itself again (core design, 4.5).
- AI tasks: `intake.map`, `intake.extract`.
- Feature keys, all off at first: `intake.core`, `intake.ai`, `intake.documents`, `intake.files`,
  `intake.matching`, `intake.changes`, `intake.profiles`, and one per source (`intake.pipedrive` and
  so on). Loading needs `records.csv`
  too, whose job writes the rows.
- Limits: `intake.rows` (250,000 a project), `intake.projects` (20 open ones a workspace),
  `intake.file_bytes` (25 MB, never more), `intake.staged_bytes` (500 MB a project),
  `intake.document_pages` (50), `intake.attachments` (50,000 files a project), `intake.people`
  (2,000 a project).
- Settings: `ai.sends` of the module `intake` says what of a table goes to the AI provider (core
  design, 4.4); `documents.sends` says it for documents (documents design, D16) and counts only when `ai.sends` is
  `examples` or `rows`; with `off` and `names` nothing of a document leaves. `profiles.share`, off at
  first, allows offering a learned profile (changes design, L1).
- Rights: a project is seen by the person who made it and by nobody else. There is no new grant:
  each record type of a plan needs the right to create or update it, and the store checks every row
  (core design, C17 and C18). A plan with configuration changes needs `config.edit.data`,
  and `customize` when it adds a record type; a look also needs the feature `builder.theme` (settings
  design, P10 and 4.3). Connecting a platform needs `config.edit.workflows`, as connections do today.

## 9. The export part (TINT, TINT2)

TINT stays where it is: branch `claude/final-build-tint`, head `031c4c27`, steps TINTS01 to
TINTS10 done, TINTS11 to TINTS15 not started, nothing in main. TINT2 is not started. Both resume
only on the owner's word. Their session belongs to chain A's account, which this conversation
cannot reach: the owner line reaches chain A through `main`.

How the two parts meet, so that neither is redone:

- The connector files for `hubspot`, `gohighlevel` and `housecall_pro` exist only on TINT's
  branch. Part 40 neither copies them (a copy changed here and the original changed there would
  collide when TINT merges) nor writes them again (two files for one vendor). Reading from these
  three by connection (sources design, section 9) therefore waits until chain A has those files in
  `main`: either TINT
  resumes and finishes, or the owner asks chain A to land the connector files alone (they were
  written in steps TINTS05 to TINTS07; without TINT's jobs nothing calls their sending part).
  Until then customers of the three use their export files (wave 1), and Pipedrive is the
  exemplar of TIMPV1.
- A connection made for an import later serves export after the person grants the write scopes.
- `tenant.intake_links` and TINT's delivery journal both tie a record to an outside id. When TINT
  resumes, its design is corrected to read the link first (`linkOf`, core design, section 10), so a
  record that came from HubSpot is
  updated there and not created a second time.
- With M8, export rules skip imported rows by default; without it an import would push every
  imported record straight back to where it came from.

## 10. Isolation, sign-in and permissions; screens

Independent review (an agent that did not see the work, `docs/REQUIREMENTS.md` section 12) for:
the staging and link tables (TIMPS1: another tenant's project, run or link is `NOT_FOUND`); the
import mark (TIMPS1: it cannot be set from outside the intake's jobs); the load (TIMPS: a row is
written only as the person, a hidden or read-only field in a plan is refused, a person removed
during a load stops it); undo (TIMPS2: only the person's rights, nothing deleted that the run did not
create); draft operations from a source schema (TIMPC: only kinds the person may edit; of a role
only the rule for a new record type that the builder itself adds, settings design, P10); the change
of a record's owner (TIMPCO, TIMPCP: only a record the caller made and still owns, with the rights of `update`, and only
the intake calls it);
kept and fetched files (TIMPFB, TIMPF, TIMPFV: fixed hosts, nothing usable before the scan); file
readers (TIMPR, TIMPU1: zip and size caps, no formula or code run); the source adapters
(TIMPV*: read scopes only, fixed hosts, no secret in an answer or a staged row); the gate rule of M9
(TIMPVH, the whole track); the wiring of connected platforms (TIMPVW); the AI tasks (TIMPA, TIMPU2,
TIMPU3: only the turn's tenant, injection cases); documents on the server (TIMPU: nothing is sent
without a confirmation or against the setting); matching and changes (TIMPD2, TIMPD: no answer tells
of a record the person cannot read, nothing changed here is overwritten unasked, nothing is removed
without a decision); the writer's version (TIMPDW); learned profiles (TIMPL1, TIMPL: no value of a
tenant in a profile, no profile without staff review).

Screens left for the owner's mockups (`autobuild/UI_DEFERRED.md` lines, written by the steps):
the first-open question "Where is your data today?"; the source picker and sign-in; the file
drop; the mapping view (source column, proposed field, examples, change); the preview (counts,
examples, issues); progress; the report with undo; the estimate before the AI reads a document; the
people to invite; what waits for a
person's decision; the changes and cut-over page; sharing a learned profile; the staff page for
profiles. Ease of switching is decided mostly by these
screens, so the mockups are the owner's largest piece of work in this part.

## 11. Measurements, stand-ins and owner work

| KPI | Target | Measured by |
| --- | --- | --- |
| KIMP1 known platforms | per vendor fixture: 100 % of source rows end as created, updated, unchanged or skipped with a reason (KIMP1b, TIMPS); at least 95 % of standard fields mapped with no correction (KIMP1a, TIMPP) | fixture companies against fake vendors and export bundles |
| KIMP2 unknown files | on at least 60 files in three languages: the right record type for 90 %, the right field for 85 % of columns with the AI; 60 % of columns with rules only | `pnpm ai:eval --task intake.map` and the rules-only run |
| KIMP3 rights | 0 rows written beyond the importer's rights; every attack case refused | isolation and permission suites |
| KIMP4 exactly once | a load stopped at 100 random points and resumed creates 0 duplicates | job test |
| KIMP5 speed | 100,000 records with references loaded within 60 minutes on the test machine, their preview within 10; set again after the first measurement | `pnpm kpi:intake --gate` (TIMPS) |
| KIMP6 undo | after undo, the counts per type equal those before the run | job test |
| KIMP7 effort | from picking a known platform to a finished preview: at most 3 things a person must do (sign in or pick the file, confirm the reading, start). Counted anew for Salesforce and ServiceTitan, where an administrator hands over values | count of required calls in the API flow |
| KIMP8 injection | 0 injection cases change anything outside the proposal | AI evaluation |
| KIMP9 never throws | 0 exceptions of `@erp/intake` over 5,000 generated rows and 2,000 generated tables | `pnpm test packages/intake` (TIMPK) |
| KIMP10 readers | 100 % of fixed files read as expected, 100 % of hostile files end as the expected code, 0 exceptions and none over 5 s or 512 MB among 2,000 damaged files | `pnpm test packages/intake-files` (TIMPR) |
| KIMP17 silence | 1,000 imported and undone records with a matching workflow start 0 runs | core design, section 9 |
| KIMP20 to KIMP22 connected platforms | complete reading, only reading, no secret in what is read | sources design, section 10 |
| KIMP31 to KIMP36 documents | exact reading, hostile documents, text and pictures through the model, safety, a reading that resumes | documents design, section 9. TIMPU1's spec still calls the first two KIMP11 and KIMP12 |
| KIMP40 to KIMP43 preferences, people, files | set-up without doubled fields, owners set, files attached once or listed with a reason, speed | settings design, section 9. TIMPCB's spec still calls the first one KIMP30 |
| KIMP50 to KIMP56 matching, changes, learned profiles | matching, nothing lost, once, comparison, no value in a profile, speed, learned | changes design, section 10 |

Every vendor runs against a fake and recorded fixtures; live checks are `pnpm test:live
intake-<vendor>` lines of `docs/HUMAN_TODO.md`.

Owner work, with lead time, so it is worth starting before the tracks need it (the lines to tick are
in `docs/HUMAN_TODO.md`, "Part 40"):

- **The vendors' terms, first.** The API terms of ServiceTitan, Salesforce, Zoho, Pipedrive, Jobber,
  Airtable, Notion and monday.com reportedly limit use by a competing product or want a partner
  programme. Nobody has read them in full; a lawyer should before any of these connections is
  switched on (sources design, 7.1). Imports from files are not affected.
- Whether hostile documents may be read outside the server (question D12 of `docs/OPEN_QUESTIONS.md`, asked
  anew on 24 December 2026; section 15). Until the answer, documents and photos stay off; files and
  connected platforms do not wait.
- One real export of each system, in English and in Swedish, to confirm the column names.
- A developer app at each vendor, with its client id and secret (`OAUTH_<VENDOR>_CLIENT_ID`,
  `_SECRET`) and the one redirect address, and a test account with sample data. For the eight vendors
  above only after the answer on the terms. Several vendors review an app before strangers may
  connect. What each one asks for is in section 6 of its note in `docs/design/part-40-vendors/`.
- A model key, so that the live AI evaluations can run (`docs/HUMAN_TODO.md` item 5.5).
- The vendors' documentation sites cannot be reached from the build machines, so what the notes mark
  as not read at the source is checked by someone who can open them, or by the live check.
- The mockups of section 10.
- The privacy notice and the data-processing agreement name the import: source data is staged in
  the tenant's region and deleted 30 days after the last activity in the project; at most 5 example
  values a column go to the AI provider (20 whole rows a sheet if an administrator allows it, nothing
  if the setting says so); pages and photos of documents go there only after a confirmation. It also
  says that column names, never contents, may be shared as a learned profile if an administrator allows
  it, and that a trial period reads the old system on a schedule.

## 12. Decided by default (each is one line for `docs/DECISIONS.md` when the specs are written)

1. **Sources and waves** are those of section 3. The owner may reorder them; the pipeline does
   not change with the list.
2. **Available on every plan and in trials**, since it is how a customer arrives; the feature
   keys still start off and staff give them to plans.
3. **Automatic with one confirmation** in a new, empty workspace; item-by-item confirmation in a
   workspace that already has records. Invitations are always confirmed, because they cost seats.
   Roles are never imported.
4. **The AI sees column names and at most 5 example values a column**; 20 whole rows a sheet only
   when an administrator allows it. A tenant can turn the AI off for imports and still import.
5. **Imported rows set off nothing** unless asked (M8).
6. **Raw source rows are kept 30 days** after the last activity in a project, and an import can be
   undone for 30 days; links are kept until the project is removed.
7. **Read access only**, and the tokens are revoked at cut-over unless the person keeps the
   connection.
8. **Staff may run an import for a customer** through the support sign-in, logged and notified like
   any staff access.
9. **TINT and TINT2 stay paused** until the owner says otherwise (section 9). Reading from
   HubSpot, GoHighLevel and Housecall Pro by connection waits for their connector files, which
   only chain A can bring into `main`; their export files work from wave 1.
10. **Nothing is built twice and nothing is copied from another chain's unmerged branch**
    (section 13). Where another chain has designed a piece, part 40 waits for it.
11. **No connection to the eight vendors of section 11 is switched on**, checked live or registered
    as an app before the owner has answered on their terms. They are built against fakes.

## 13. Checks of 21 December 2026: nothing twice, nothing rewritten, nobody disturbed

Made against `main` at `94e5a6a5` and every branch of the repository. The specs repeat each
check for their own track, because `main` moves.

### 13.1 What the codebase already has, and what part 40 therefore does not write

| Need of part 40 | Already there | Where | Part 40 |
| --- | --- | --- | --- |
| Writing imported rows, each once, as the importer, with quota and status | T06C (`tenant.imports`, `tenant.command_log`) | in `main` (pull request 71, chain B) | hands it batches; adds no writer |
| A mapping from outside columns to fields; matching by a field; imports on a schedule; rows from a connector | T09F | designed (`docs/design/part-09.md` 2.43 to 2.46), chain B, being built since 22 December 2026 | builds none of it; keeps its rules and words (M7). Reading lists from a connector does not need it, nor does fetching changes (changes design, D1) |
| Calls to outside systems, secrets, fixed hosts, OAuth 2, token refresh | T08A, TOAU | `packages/server/src/connectors/`, `@erp/egress` | uses them; adds connector files, and in TIMPVH the rule for a customer's own host and client (M9) |
| Connector files of HubSpot, GoHighLevel, Housecall Pro; fake vendors; value transforms for sending | TINT | branch `claude/final-build-tint` | waits (section 9) |
| Reading the app's own CSV; formula-safe cells; the row checks of a dry run | `parseCsv`, `neutralise`, `restore`, `dryCheck` | `packages/server/src/procedures/csv.ts` | uses them |
| Comparable e-mail and phone keys | `normalizeEmailKey`, `normalizePhoneKey` (with `libphonenumber-js`) | `packages/server/src/inbox/leads-resolve.ts` | uses them |
| Matching businesses by likeness | `@erp/leadfinder/identity` | part 39, designed (pull request 50) | not in part 40 |
| Kind of a file from its bytes; malware scan; stored files tied to a record; storage meter | T03 | `packages/server/src/files/` | uses them |
| Zip, PDF text and pictures of its pages, HTML text, e-mail parsing | `fflate`, `pdfjs-dist` (with `@napi-rs/canvas`), `htmlparser2`, `postal-mime` | installed (`pnpm-workspace.yaml`) | uses them |
| Asking the model, tools, retries, structured answers, the stand-in without a key | `askModel` on the AI SDK (`ai`, `@ai-sdk/anthropic`); T13E adds `runModelSteps` | `packages/server/src/adapters/model.ts` | uses it; no harness of its own (builder rule 14) |
| AI tasks with model per task; evaluation cases and runner | T13C, `@erp/ai-evals` | `packages/server/src/ai/tasks.ts`, `packages/server/test/ai-eval/` | adds two tasks and their cases |
| Turning text into facts with the AI | TKNW | `packages/server/src/knowledge/extract.ts` | `intake.extract` follows its pattern; rows are a different answer, so it is a task of its own |
| Proposed configuration changes applied with the person's grants; rollback | `builder.draftApply` (T04); T13E proposes them from a description | `packages/server/src/procedures/builder.ts` | produces `DraftOp`s from a source schema and calls it; changes nothing in it |
| Inviting people; seats | members procedures | `packages/server/src/procedures/members.ts` | calls them |
| Jobs, schedules, notices, module settings, limits, restore classes | T02A, T07A, TSET, T06C, TRST1 | built | registers its own entries |
| Writing a spreadsheet | `packages/print/src/xlsx.ts` | built | the skipped rows are a CSV (`csvLine`); no second writer |

Not found anywhere, on any branch, and so new in part 40: reading files that are not the app's own
format; working out what a column means; the import plan; profiles of vendors' exports; staging;
links to source ids; reading (not sending) from a vendor; preferences from a source schema; the
import mark; undo of an import; rows out of documents.

### 13.2 Open-source code used, so that none is written again

Licences and latest versions read from the npm registry on 21 December 2026. Each is added to the
catalog of `pnpm-workspace.yaml` by the step that first needs it, which checks once more
(builder rule 14; `pnpm check:licences`).

| Job | Package | Licence | Note |
| --- | --- | --- | --- |
| CSV in any dialect (separator, quotes, line ends) | `papaparse` 5.7 | MIT | or `csv-parse` 7 (MIT) |
| Excel files | `read-excel-file` 9.3 | MIT | not `exceljs` (MIT, last release 2023) and not `xlsx` (Apache-2.0, the npm copy is from 2022) |
| Address books (vCard) | `vcard4` 4.0 | ISC | not `ical.js` (MPL-2.0: development tools only) |
| Text encoding of old files | `chardet` 2.2, `iconv-lite` 0.7 | MIT | not `jschardet` (0BSD is not on the list of `CLAUDE.md`) |
| Zip bundles | `fflate` | MIT | installed |
| Kind of a file | `file-type` | MIT | installed |
| Phone numbers | `libphonenumber-js` | MIT | installed |
| Dates in many formats | `date-fns` 4.4 | MIT | `chrono-node` (MIT) if free-text dates are needed |
| Likeness of header names | `fastest-levenshtein` 1.0 | MIT | or `fuse.js` 7 (Apache-2.0) |
| Text of PDFs | `pdfjs-dist` | Apache-2.0 | installed; scanned pages and photos go to the model as pictures we draw ourselves (`@napi-rs/canvas` 1.2, MIT, already in the lockfile), never as the PDF |
| Text and tables of Word files | `officeparser` 8.9 | MIT | its text recognition left out. Not `mammoth`: it needs `argparse` 3 (PSF-2.0) and `pako` 1 (MIT and Zlib), which are not on the list of `CLAUDE.md` |
| HEIC photos | none | | left out: every decoder found builds on `libheif` (LGPL-3.0); the person saves the photo as JPEG |
| The model's structured answers | `ai` 7 through the model adapter | Apache-2.0 | installed |
| Shapes of vendors' answers | `@hubspot/api-client` (ISC), `pipedrive` (MIT), `jsforce` (MIT), `googleapis` (Apache-2.0), `@microsoft/microsoft-graph-client` (MIT), `airtable` (MIT), `@notionhq/client` (MIT) | as named | read for types and endpoints; they cannot make the calls, which go through the gate. A copied type file gets its `THIRD_PARTY.md` row |
| A mapping screen | `react-spreadsheet-import` 4.7 | MIT | not used: since board order 79 (23 December 2026) each track builds the screens of its feature from the app's own parts; the mapping is TIMPSC's |

Not used, whatever they offer: n8n (builder rule 14), Nango (Elastic-2.0), any AGPL, GPL or
source-available importer or connector collection, and the projects `docs/SPEC.md` section 4
names, several of which have importers. No open-source package was found by name that proposes a
mapping from unknown columns to a product's own fields; that part, with the profiles, is the new
code of TIMPK, TIMPP and TIMPA (TIMPR only wires the packages named above). The first step of each
track makes its own short search.

### 13.3 Staying out of the way of the other chains

- **This branch** (`claude/youthful-faraday-hk8jed`) changes three documents: this file, one line
  at the end of `docs/DECISIONS.md`, one paragraph at the end of `docs/plan/BUILD_ORDER.md`. No
  code, no migration, no test, no `autobuild/tracks.json`, no build tooling, no other branch, no
  pull request, no message to another chain's session.
- **Numbers and names.** Part 40 is on the shared board of the chains (branch `claude/coord`,
  "Part numbers given out"). On no branch is there a migration `4000` to `4099`, a track id
  starting with `TIMP`, a feature key, package or folder named `intake`, or a KPI id `KIMP`.
- **Tracks belong to one chain.** The board's default home is chain A. Whoever builds a `TIMP`
  track claims it there first, through the board's tool, once its rules
  (`autobuild/COORDINATION.md`) are in `main`.
- **Merged needs only.** No `TIMP` track starts from, copies from or merges another chain's
  unmerged branch.
- **Shared files.** Unmerged branches of other chains change these files today, so a `TIMP` track
  does this:

| File | Changed on unmerged branches of | Part 40 |
| --- | --- | --- |
| `packages/server/src/procedures/csv.ts` | T12D, TS9A | calls it, never edits it |
| `packages/server/src/procedures/csv-import.ts`, `packages/server/src/jobs/records-import.ts` | T09F (its match branch, steps S06 to S08) | added lines by TIMPDW only, whose pull request comes after T09F is in `main` and leaves T09F's code as it is |
| `packages/server/src/procedures/builder.ts`, `members.ts` | T12D, T13E | calls them, never edits them |
| `packages/server/src/connectors/registry.ts`, `call.ts` | TINB2, TINT | TIMPV1 adds one word (`'import'`) to a type in `call.ts`; otherwise edited only by TIMPVH (M9), which waits for TINB2 and not for TINT, paused without a date; TINT keeps both sides when it merges `main` |
| `packages/server/src/adapters/model.ts` | T13D, T13E, T13F | edited only by TIMPU3, after all three are in `main` |
| `packages/server/src/ai/tasks.ts` | T13E, T13F | one added line per task |
| `packages/server/src/jobs/workflows-trigger.ts` | TINT | an import line and one `if` (M8, TIMPS1); TINT keeps both sides when it merges |
| Lists every track adds a line to (`features.ts`, `tenant-tables.ts`, the procedure, job and connector indexes, `docs/DECISIONS.md`) | every track | one added line or block each; both sides are kept in a merge, as `autobuild/CHAIN.md` rule 4 says |

- **What two tracks of other chains must do.** T09E (outgoing webhooks), when it is built, and TINT
  (integration rules), when it resumes, each add one line: a call of the intake's `isQuiet` before
  they write a row for a record (`webhooks.fanout` with `webhooks`, `integrations.plan` with
  `integrations`; core design, C6). Without it every imported record would go to the outside
  service. Whichever of TIMPS1 and the other track merges second adds the line, with a test.
- **The pause of TINT** was written down, not carried out by this conversation: TINT's branch and
  session were not touched.

## 14. Contracts of TIMPK and TIMPR

The two packages are built at the same time by two tracks, so what they share is fixed here. All
names are exported from each package's `src/index.ts` only.

### 14.1 The table shape (both packages)

```ts
/** One cell as text, exactly as read; `null` is an empty cell. */
type Cell = string | null;
interface SourceTable { name: string; columns: string[]; rows: Cell[][] }
interface SourceBundle { kind: 'csv' | 'xlsx' | 'vcard' | 'json' | 'zip'; tables: SourceTable[] }
```

Every row has exactly `columns.length` cells. Column names are unique in a table and never empty:
a reader names an empty header `column_<n>` (n from 1) and a repeated one `<name>_2`, `<name>_3`.
A reader gives values of a typed format as text in one fixed form: a number as its shortest
decimal with `.`; a date as `YYYY-MM-DD`; a date with time as `YYYY-MM-DDTHH:mm:ss` (with `Z` or
an offset only when the source holds one); a boolean as `true` or `false`. Text is kept as it is,
not trimmed. `SourceBundle.kind` gains `'document'` with TIMPU2. Until TIMPS1, each package declares
these three types itself (`src/table.ts`), word
for word as above; TIMPS1's first step makes `@erp/intake-files` import them from `@erp/intake`
and removes its copy. Neither package imports the other.

### 14.2 `@erp/intake-files` (TIMPR): reading files

`packages/intake-files`, Node only (never imported by an app or by `@erp/blocks`), imports no
workspace package.

```ts
readSource(input: { bytes: Uint8Array; fileName?: string; limits?: Partial<ReadLimits> }):
  Promise<ReadResult>
type ReadResult =
  | { ok: true; bundle: SourceBundle; notices: ReadNotice[] }
  | { ok: false; code: ReadErrorCode; detail?: string }
interface ReadLimits {
  maxBytes: number;          // 52,428,800: the file as given
  maxUnpackedBytes: number;  // 524,288,000: everything a zip or an xlsx unpacks to
  maxEntries: number;        // 2,000 entries of a zip
  maxTables: number;         // 200
  maxRows: number;           // 250,000 rows of one table
  maxColumns: number;        // 500
  maxCells: number;          // 5,000,000 cells of a bundle
  maxCellChars: number;      // 100,000; a longer cell is cut and noticed
}
type ReadErrorCode = 'too_large' | 'unknown_format' | 'encrypted' | 'corrupt' | 'empty'
  | 'too_many_entries' | 'unpacked_too_large' | 'too_many_tables' | 'too_many_rows'
  | 'too_many_columns' | 'too_many_cells';
interface ReadNotice { table?: string; code: ReadNoticeCode; count?: number; detail?: string }
type ReadNoticeCode = 'encoding_guessed' | 'header_renamed' | 'cell_cut' | 'formula_without_value'
  | 'entry_skipped' | 'nested_archive_skipped' | 'empty_table_dropped' | 'ragged_rows';
```

- On the server a file is at most 25 MB, whatever `maxBytes` allows (M14).
- **The kind of a file** comes from its bytes (`file-type`, installed) for zip and xlsx, and from
  its content for the text formats (a vCard starts with `BEGIN:VCARD`; JSON parses; otherwise
  CSV). The file name is a hint only between text formats, and is never trusted for a zip.
- **CSV**: the separator is found among `,` `;` tab and `|`; quotes and line ends in any usual
  form; the encoding from a byte order mark, else guessed (notice `encoding_guessed`) and decoded
  to Unicode. The first non-empty row is the header. One table, named after the file without its
  extension (`table` without a file name).
- **Excel** (`.xlsx`): each sheet with at least one non-empty row is a table named after the
  sheet. Stored values only: no formula is evaluated; a formula cell without a stored value is
  `null` with the notice `formula_without_value`. A password-protected file is `encrypted`. The
  old `.xls` format is `unknown_format`.
- **vCard** (2.1, 3.0, 4.0): one table `cards` with the fixed columns `full_name`, `first_name`,
  `last_name`, `organisation`, `title`, `email_1` to `email_3`, `phone_1` to `phone_3`,
  `phone_1_type` to `phone_3_type`, `street`, `city`, `region`, `postal_code`, `country`, `url`,
  `birthday`, `note`, `uid`.
- **JSON**: an array of objects is one table (the union of the keys, in first-seen order; a
  nested object flattened one level as `parent.child`; a deeper value or an array as its JSON
  text); an object whose values are arrays of objects is one table per key.
- **Zip**: every entry of a kind above is read, tables named `<entry path without extension>`
  (and `<entry path>/<sheet>` for a workbook); any other entry is skipped with a notice; an
  archive inside the archive is not opened. Entry names are labels only: nothing is written to
  disk, so no path in a name is followed. The unpacked size is counted while unpacking and the
  read stops at the limit.
- It never throws for bad input: every failure is a `ReadErrorCode`. A limit is checked before
  the memory it protects is used.
- Packages (builder rule 14; the track's first step confirms each fits, or picks another under
  an allowed licence and writes one line in `docs/DECISIONS.md`): `papaparse`, `read-excel-file`,
  `vcard4`, `chardet`, `iconv-lite`, and the installed `fflate` and `file-type`.

### 14.3 `@erp/intake` (TIMPK): understanding tables

`packages/intake`, browser-safe (no Node module), `"sideEffects": false`. It may import `zod`,
`@erp/money` (`currencyDigits`, `isCurrency`), `libphonenumber-js`, `date-fns`, `@noble/hashes`,
and one small package each for the likeness of two strings and, if `date-fns` alone does not do
it, for time zones (the first step chooses them); nothing else of the workspace.

**What the caller says about the workspace** (built by the server from the schema, without
hidden fields):

```ts
interface TargetType { key: string; labels: string[]; fields: TargetField[] }
interface TargetField {
  key: string; labels: string[];           // every language's label
  type: 'text' | 'longText' | 'number' | 'money' | 'date' | 'dateTime' | 'boolean' | 'choice'
    | 'multiChoice' | 'reference' | 'user' | 'email' | 'phone' | 'url'
    | 'multiReference' | 'attachment' | 'orgUnit';
  required: boolean; writable: boolean;     // false: computed, numbered or read-only for the caller
  indexed: boolean;
  options?: { id: string; labels: string[] }[];
  referenceTo?: string;                     // a type key
  concepts?: string[];                      // M15
}
```

**Columns.** `detectColumns(table, { sampleRows = 1000 }) → ColumnProfile[]`:

```ts
interface ColumnProfile {
  index: number; name: string; filled: number; distinct: number;   // distinct capped at 1,000
  kind: 'empty' | 'text' | 'longText' | 'number' | 'money' | 'date' | 'dateTime' | 'boolean'
    | 'email' | 'phone' | 'url' | 'choice' | 'multiChoice' | 'identifier';
  confidence: number;                       // 0 to 1: the share of sampled cells the kind reads
  format?: { date?: string; dateAlternatives?: string[]; decimal?: '.' | ','; thousands?: string;
    currency?: string; separator?: string; trueValues?: string[]; falseValues?: string[] };
  examples: string[];                       // at most 5 distinct values, each cut to 80 characters
}
```

A kind other than `text` is given when at least 95 % of the sampled non-empty cells read as it.
A date whose day and month cannot be told apart (no value above 12 in either place) gets the
first of `dateAlternatives` as `format.date` and lists both. `choice`: at most 20 distinct values
and at most a fifth of the filled cells distinct, each at most 60 characters. `multiChoice`: the
same after splitting on one of `;` `|` `,`. `identifier`: every filled cell distinct and each a
number or a code without a space. `longText`: a cell over 255 characters or with a line break.
The same input gives the same answer: no clock, no randomness.

**Headers.** `normalizeHeader(text)` (lower case, accents folded, every run of other characters
one space, trimmed). `matchHeaders(profiles, target, dictionary) → ColumnMatch[]`, one per column:
`{ index, fieldKey: string | null, score, reason: 'key' | 'label' | 'concept' | 'similar' | 'kind'
| 'none' }`. In this order: the header equals the field's key or one of its labels (score 1);
the dictionary gives the header a concept the field has (0.9); likeness of the normalized header
to a key or label of at least 0.85 (0.8 × the likeness); the column's kind fits exactly one
writable field not yet taken, and no other column has that kind (0.6). A field is given to one
column only, the highest score; on a tie neither column gets it. A field that is not `writable`
is never matched. `rankTypes(profiles, targets, dictionary) → { typeKey, score }[]`: the types by
the sum of their columns' scores divided by the number of non-empty columns, best first.
The dictionary is data: `packages/intake/dictionaries/<language>.json`, `{ [concept]: string[] }`,
English and Swedish to begin with, at least 60 concepts each; `loadDictionary(languages)` merges
them. A check in the package's tests refuses a header listed under two concepts in one language.

**The plan.** `planSchema` (zod) and its type:

```ts
interface IntakePlan { version: 1; objects: PlanObject[] }                 // at most 50
interface PlanObject {
  source: string;                                    // a table's name
  target: { typeKey: string } | { newType: { key: string; label: string } };
  sourceId?: string;                                 // the column that holds the source's own id
  match: { by: 'link' } | { by: 'field'; fieldKey: string };
  fields: PlanField[];                               // at most 200
}
interface PlanField {
  to: { fieldKey: string } | { newField: { key: string; type: TargetField['type']; label: string } }
    | { system: 'ownerId' };
  from: { column: string } | { columns: string[]; join: string } | { constant: string };
  transform: Transform;
  onError: 'skip_value' | 'skip_row';
}
type OptionRef = { optionId: string } | { newOption: string };
type Transform =
  | { kind: 'text'; maxLength?: number }
  | { kind: 'name_part'; part: 'first' | 'last' }
  | { kind: 'email' } | { kind: 'url' }
  | { kind: 'phone'; defaultCountry?: string }
  | { kind: 'number'; decimal: '.' | ','; thousands?: string }
  | { kind: 'money'; decimal: '.' | ','; thousands?: string;
      currency: { fixed: string } | { column: string } }
  | { kind: 'date'; format: string }
  | { kind: 'dateTime'; format: string; zone: string }
  | { kind: 'boolean'; trueValues: string[]; falseValues: string[] }
  | { kind: 'choice'; map: Record<string, OptionRef>; other: 'new' | 'empty' | 'error' }
  | { kind: 'multiChoice'; separator: string; map: Record<string, OptionRef>;
      other: 'new' | 'empty' | 'error' }
  | { kind: 'reference'; object: string; by: 'sourceId' | { column: string } }
  | { kind: 'user'; by: 'email' | 'sourceId' };
```

Keys of new types and fields match `^[a-z][a-z0-9_]{0,39}$`. A `map` has at most 2,000 entries
and its keys are compared after `normalizeHeader`. The plan as JSON is at most 524,288 bytes.
Formats are `date-fns` patterns. `zone` is an IANA name; a value that carries its own offset
keeps it.

`planIssues(plan, { tables: { name, columns }[], targets }) → PlanIssue[]`, each `{ path, code,
level: 'error' | 'warning' }`, with the codes `unknown_source`, `duplicate_source`,
`unknown_column`, `unknown_type`, `unknown_field`, `duplicate_target`, `field_not_writable`,
`transform_not_for_type`, `unknown_option`, `bad_format`, `bad_zone`, `unknown_currency`,
`unknown_reference_object`, `reference_cycle`, `match_field_unknown`, `match_field_not_indexed`,
`too_large`, and the warnings `required_not_mapped` and `column_not_used`. Which transform may
fill which field type: `text` and `name_part` fill `text` and `longText`; `email` fills `email`
and `text`; `phone` fills `phone` and `text`; `url` fills `url` and `text`; `number`, `money`,
`date`, `boolean`, `choice`, `multiChoice` fill the type of their name; `dateTime` fills
`dateTime`; `reference` fills `reference`; `user` fills `user` and `ownerId`. No transform fills
`multiReference`, `attachment` or `orgUnit` in version 1; files have a part of their own in the plan,
the optional `files`, which TIMPF adds (settings design, 4.2). TIMPD2 adds two optional members,
`also` on a field match and `wins` on a field (changes design, D2 and D5); `version` stays 1. From
TIMPD2 on, the server ignores `match_field_not_indexed`; a browser may show it as a hint.

`loadOrder(plan) → { levels: string[][]; later: { object: string; field: string }[] }`: objects
ordered so that every `reference` points to an earlier level; a reference of an object to itself
goes to `later` (filled in a second pass); any other cycle is the issue `reference_cycle`.

**Applying it.** `applyPlan(object, columns, row, { defaultCountry?, defaultCurrency? }) →
AppliedRow`:

```ts
interface AppliedRow {
  sourceId: string | null;
  values: Record<string, IntakeValue>;     // by `to`: a field key, a new field's key, or `ownerId`
  issues: RowIssue[]; skip: boolean;
}
type IntakeValue = string | number | boolean | { amount: number; currency: string } | string[]
  | { option: OptionRef } | { options: OptionRef[] }
  | { reference: { object: string; key: string } } | { user: { by: 'email' | 'sourceId'; key: string } };
interface RowIssue { to: string; column?: string; value?: string; code: 'invalid_email'
  | 'invalid_phone' | 'invalid_url' | 'invalid_number' | 'invalid_money' | 'invalid_date'
  | 'invalid_boolean' | 'unknown_option' | 'unknown_currency' | 'too_long' | 'out_of_range' }
```

An empty source cell gives no value and no issue. Text is trimmed and its inner runs of white
space kept. E-mail is lower-cased and checked for one `@` with a dot after it. A phone is given
in E.164 when it reads as a number of `defaultCountry` or carries its country, else it is the
issue. Money is whole minor units by `currencyDigits`, rounded half away from zero
(`docs/contracts/records.md` §6.7), refused beyond the safe integer range. A date is
`YYYY-MM-DD`, a date with time an ISO 8601 instant in UTC. The references and options are left
as given for the server to resolve. `value` in an issue is cut to 80 characters. It never throws
for any text.

**The proposal by rules.** `proposePlan({ tables: { table, profiles }[], targets, dictionary,
hints?: { defaultCountry?, defaultCurrency?, zone?, allowNewFields? } }) → { plan, open }`: for
each table the best type of `rankTypes` when its score is at least 0.45 and at least 0.05 above
the second's, each matched column with
the transform its profile gives, a choice column's values mapped to the options whose label they
equal after `normalizeHeader` and otherwise to `newOption`, a column with data and no field as a
`newField` of its kind when `allowNewFields`, the `sourceId` from a column of kind `identifier`
whose header's concept is `record.id`, `match: { by: 'link' }`. `open` lists what the rules
could not settle, for the AI and the person: `{ kind: 'type_unknown', table }`,
`{ kind: 'column_unmatched', table, column }`, `{ kind: 'date_order', table, column }`,
`{ kind: 'reference_unresolved', table, column }`. The plan it returns always passes
`planSchema`, and `planIssues` finds no error in it.

Where the header of a column meant for a money field says a scale (thousands, millions) or leaves the scale or
the currency in doubt, the column is `column_unmatched`, a question to the person: no amount of money is read from it and
nothing is multiplied, while a number or text field still takes such a column as it stands, unscaled. Some rare forms
of a scale (`5M SEK`) are not recognised and are read as plain amounts. A plan
may hold a fixed currency that is not the workspace's (`Price (USD)` in a workspace with SEK gives
`currency: { fixed: 'USD' }`), and it stands in the plan, so that the preview shows it to the person. (Built by
track TIMPA, `src/propose.ts` and `src/shapes.ts`. The preview
is TIMPS's and not built.)

The currency of an amount is that of the currency column, else of the marks in the cells, else the
one its header names (`Price EUR`, `price_eur`, `Amount (USD)`, `Price (€)`), else the workspace's.
Where the header and the table disagree, or nobody can be sure what the header names (two
currencies, a code that is a word as in `Price all`, a `$` that cannot mean the workspace's
currency), the column is `column_unmatched` and no amount is read on a guess.

A header that says thousands or millions (`kEUR`, `M$`, `Tkr`, `SEK m`, `Belopp i miljoner`) makes a
money column `column_unmatched`, whatever the cells, a currency column or the workspace say, and the
merge refuses the model's money field there with `bad_currency` (TIMPAS08D). Nothing is multiplied,
what follows `per`, and a `t` or `m` after a `/`, is a unit and no scale (`Pris/m SEK`), and a number or text field reads
such a column as before, its label still saying the scale.

Since TIMPAS08E that is one rule for thousands, millions and billions alike: a header says a scale by a
word (`miljarder`, `bn`, `mdkr`), by letters fused to its currency on either side (`TEUR`, `USDM`,
`pricekEUR`, `€bn`, or `USD (in M)`) or by a power of ten (`1000 SEK`, `x1000`, `'000`), and where doubt
remains it says one. A currency with a year, another number or a plain word (`Budget EUR 2024`,
`Konto 3000 SEK`), a unit after `per` or a `/`, and a code that only looks like a scale (`KMF`) say none.

A header of over 10,000 signs as it is written, blanks included, is no name: no field, id, currency
or reference reads its column, which is `column_unmatched` (TIMPAS08C1). A plan over its limit of
bytes is cut at the table that takes the most at that moment, its largest map first, then its last
field, and a table that is too large by its names alone goes whole, with the references to it
(`reference_unresolved`); so an ordinary table never pays for another's size. In `price_all` the
`_` is only a space: a code that is a word is one between brackets (`Price (all)`) or as the only
capitals (`Price ALL`).


**Fingerprints.** `tableSignature(table)` (the normalized column names, sorted, joined by a line
break) and `signatureHash(signature)` (SHA-256 in hexadecimal, through `@noble/hashes`, which is
installed), for TIMPP's profiles and TIMPL's learned ones.

## 15. The document reader outside the server

Written 24 December 2026 on board orders 212 and 220. **Nothing of this section is built or tried**, except what
it names as existing in `packages/intake-docs` (track TIMPU1; in `main`, used by nothing in a running server). It
waits for the owner's answer to D12 (`docs/OPEN_QUESTIONS.md`). It wins over `part-40-documents.md` (D14, 10.1)
and over every spec that says so (TIMPU1 to TIMPU3, TIMPU, TAS12, TWS16) about where a document is read.

Why: the reading process TIMPU1 built is a child of the server. As step TIMPU1S14 built it on the owner's yes of
22 December, and as it was then reviewed, a document that took it over could, at least, open picture and font
files by path, write a picture over any file the server's user may write, use UDP, DNS and raw network handles
and run code of its own, on the server's machine. Worse: it is started with `--allow-addons`, `process.dlopen`
stayed open, and native code is outside Node's permission model. So it could read any file the server's user
may, and the server's environment with its keys, wherever a suitable native add-on lies on the same disk (the
reading and the writing over were tried with made-up values and worked; to write or delete a file, or to start a
program, through such an add-on was not tried; the hosted build was not checked; `docs/DECISIONS.md`, "D12
corrected"). Step TIMPU1S15 has narrowed it since, and that version is the one in `main`. While the server runs, the
reading process is ended when it reaches a mark of 471 MB. It can pass 512 MB when the server is busy: 645 MB was the most we saw,
with the server held for 50 thousandths of a second at a time (up to 631 MB in the reviewers' own runs of that
kind; 468 to 492 MB with a server that nothing held up on purpose). This is measured, not guaranteed. If the
server is killed, an endless loop ends by itself about a second after the time for a page. Two kinds of cases are
known in which it does not: a loop in the first part of a callback that Node calls stays until something ends it,
and a call into native code stays for as long as it takes. Code that has taken the process over could choose
either, or get around that clock (not tried as an attack). The server's files and keys, and the writing over
files, are closed to it in JavaScript only. Whoever gets around that has the rights of the server. It can still
send out what it has: in the trial, on our test machine, a made-up secret arrived by UDP and inside a DNS
question. None of the 38 attacks of step TIMPU1S17 and of the runs of the reviewer of TIMPU1S18 gets through what
is closed now (forged page pictures did, until TIMPU1S17 added the check named below); that holds in JavaScript only and for what was tried (`part-40-documents.md`, D14, also for what was
not). In both versions the server itself would decode the page pictures the process sends back
(`src/pictures/bands.ts`), so a harmful picture could reach a decoder inside the process that holds the keys;
since TIMPU1S17 a strict check of the picture's form stands before it, which does not rule out a harmful picture
of that form; point 3 of 15.1 takes the decoding out of the server. No flag of Node closes all this while the canvas, itself a
native add-on, has to load. Another machine does not stop it either, but there it should find nothing of ours;
its network is closed only by the host's `deny-all`, which 15.8 has to try.

### 15.1 What runs where

| Where | What | Code |
| --- | --- | --- |
| Server or job worker | keeps the upload, the rights, the tenant and the clocks; makes the reader, hands it one file, checks the answer, throws the reader away. It parses no document and decodes no picture | `src/read.ts`, `src/process/frames.ts`: as they are; `src/process/parent.ts`, `protocol.ts`, `src/pictures/draw.ts`, `src/types.ts`: changed for point 3 only |
| Reader, a small machine | every parser and the canvas; text, tables, places and page pictures out | `src/process/entry.ts`, `src/core.ts` and the readers it loads (`text`, `html`, `email`, `word`, `pdf/`, `pictures/`) |

The answer is `ReadDocument` (`src/types.ts`; documents design, 10.1), unchanged. The seam exists too:
`readDocument` and `drawPage` take a `ReaderRunner`. New are only:

1. a second `ReaderRunner`, `packages/server/src/adapters/document-reader.ts`, that starts a machine where
   `host.ts` starts a process;
2. a way for `entry.ts` to take its job and give its answer in the machine: today it uses standard input and
   ends when that closes. The answer has to come **while it works**: the server's 5 s clock starts again with
   each finished page (`parent.ts`), so an answer read only at the end would give 25 pages one clock and lose
   the finished ones. Either the runner reads a growing answer file again and again, or it streams the command's
   output; the trial (15.8) says which. `parent.ts` sends the job after `ready`, so the runner passes on the
   entry's `ready` first;
3. **cutting pictures in the reader.** `cutBands`, `wholeImage` and `cropPlace` (`src/pictures/bands.ts`) decode
   the reader's JPEG in the caller, so a taken-over reader could send the server a hostile picture. A `draw` job
   then takes the page, whether bands or the whole are wanted, and a list of places, and answers several JPEGs
   (today one); `toPage` is worked out on the server from numbers. A place looked at later is a new job. The
   server passes the JPEGs on and decodes none.

### 15.2 How a file gets there and back

The server makes every call; the reader makes none.

1. The server makes a machine in the region of the tenant (Frankfurt, `fra1`; named in every call, because the
   vendor's default is the USA; no failover region, neither in the call nor in the project,
   vercel.com/docs/sandbox/concepts/regions, 3 December 2026), with outbound network closed **from its
   creation**, no kept disk (`persistent: false`, no snapshot made or started from, no drive), no credential
   managed by the vendor, no open port, no environment variable of ours, a time limit of its own of at most 60
   s, and an id from `newId()` that says nothing. The runner refuses to start one with any of these missing (a
   test), and checks the region of the machine it got before it hands over the file.
2. It starts the entry and, after `ready`, gives it one frame: the job (task, limits, `hint`, `resume`, page)
   and the file's bytes. No tenant, project, person, file name or address is in it.
3. It takes the answer as it grows, up to `MAX_ANSWER` (128 MB), and deletes the machine, also after an error.
   If the deleting fails, the machine and the file in it live until the time limit. Text of a document must not
   reach the host's logs; a streamed answer is allowed only if the trial shows that it does not.

The key that makes machines stays with the server. It should be able to make and delete machines in a project of
its own that holds nothing else, because a key for the whole team at this host can read our other keys
(`docs/ACCOUNTS.md`). The vendor describes tokens bound to one project
(vercel.com/docs/sandbox/concepts/authentication, 9 December 2026); whether our server can use one for a project
of its own is tried first. If not, the coordinator is told before the runner is built. If no machine can be had,
the reading fails and is tried again later; it **never** falls back to `host.ts`, because a document that takes
that process over is kept from the server's files and keys in JavaScript only (step TIMPU1S15; before it, a
suitable native add-on on the disk was enough; the hosted build was not checked), and only a reader outside the
server is meant to have none of them near it.

### 15.3 One machine for one job

**Decided: each start of the reader gets a new machine, deleted after its job.** A job is one call: up to 25
pages of a PDF, the whole of another format, or one drawn page. A page ended for time gets a new machine for the
rest, as it gets a new process today. So no memory or disk of an earlier file is there to be read.

### 15.4 What a taken-over reader could still do

| It could | Bound |
| --- | --- |
| Answer wrong text, tables or places | not preventable: the preview shows the values, and a person confirms before anything is written |
| Send the AI text or a picture that is not in the document, or instructions, and leave in the hidden text our reader takes out | the model has no tools here (Q40.433) and its answer is only rows in a preview; it stops at twice the estimated tokens the person agreed to |
| Be slow or never end | the server's clocks (`maxPageMs` 5 s, `maxMs` 12 s) and the machine's own time limit, which should end it also when the server is gone (to be tried, 15.8) |
| Fill its memory or disk | they are the machine's own; the server holds at most the 128 MB of the answer. The memory watch of `host.ts` (its mark is 471 MB since TIMPU1S15) reads `/proc` and does not exist here, so the machine's size is the limit, and the runner needs another way to tell `memory` from a crash |
| Read the one file it was given, and our reader's program (public code) | nothing else is to be there; tried in 15.8 |
| Send a huge or malformed answer | `frames.ts` checks lengths before decoding; `MessageReader` builds each value anew and refuses a wrong shape; counts and pages are checked in `parent.ts` |
| Send text that is HTML or a link | lines and cells are plain strings, shown as text: never as HTML, never made a link, never fetched |
| Send a hostile picture | the server checks only the header (`checkImage`), never decodes. It goes to the AI provider, and to the person's browser, which then decodes a picture an attacker may have made: what bounds that is the browser's own protection, `image/jpeg` with `nosniff`, and the size. We cannot make it certain |
| Send a hostile e-mail attachment | only a table file among them goes on, as a new upload: scanned, its kind judged by its bytes (Q40.471); the others are only listed |
| Send a hostile attachment name, a false kind, or text of the document in a `detail` | `MessageReader` takes any string there, so the server cuts and cleans the name itself, ignores the stated kind, and never logs or shows a `detail` |
| Poison `resume` | checked by `readState`, kept by the server, given back for the same file only |
| Send the file out | the closed network. This rests on the host's word until 15.8 has tried it |
| Break out of the machine | rests on the host's isolation; we cannot prove it |

### 15.5 Tenant isolation

One machine holds one file of one tenant. The server ties an answer to the machine it made for that job, in
memory; an id or name *in* an answer decides nothing. Tests:

- **With the stand-in, in `pnpm test`:** tenants A and B each read documents with a marker of their own, at the
  same time, with failures and restarts between. A's marker is in no result, row, log line or error of B, and
  the reverse. A reader that lies (names another job, answers twice, answers late) changes only its own.
- **On the real host (15.8):** a reader leaves a marker in memory and on disk; the next machine searches itself
  for it and finds nothing.

### 15.6 The two process checks

The server starts no process, so `script-sandbox` and `egress-only` need **no** exception for one. `host.ts` can
then move to the package's tests, and its entry leaves both checks: they become stricter than with TIMPU1.

One thing is open and not decided here. The runner calls the host's API. The gate (`@erp/egress`) takes request
bodies up to 256 kB and a file has up to 25 MB, so the runner needs a line in `egress-allow.json` for one fixed
vendor host (which one is to be confirmed), as `adapters/hosting.ts` has for the same vendor; through the
vendor's package the check would not notice the call, so the line is written all the same. Order 220 allows
nothing wider: the coordinator rules on that line first, after the owner's yes.

### 15.7 Where it runs

Only hosts we already have (`docs/ACCOUNTS.md`). Pages read on 24 December 2026.

| Choice | For | Against |
| --- | --- | --- |
| (a) A service that is always on, at Render | simple; private address; Frankfurt | **No way to close outbound network is described** on the pages read (render.com/pricing and the docs on private services, private network, projects, outbound IPs). It can be kept from our other services (Pro workspace), not from the internet. Files follow each other in one machine |
| (b) A machine made for each job and deleted: Vercel Sandbox | a virtual machine with a kernel of its own; the policy `deny-all` "blocks outbound network traffic, including DNS" and can be set at creation; Frankfurt | a start for every job; keeping the disk is the vendor's default and has to be switched off (`persistent: false`); open points in 15.8 |
| (c) Another user and namespace on the worker's machine | no new cost | the weakest: one kernel and one machine with the worker, which holds the keys of every tenant's database, so one hole in the kernel is enough. It also needs a process started on the server, which the checks forbid. **Not acceptable** for strangers' files |

**Recommendation: (b).** (Decision 018 rejected the same product for short staff scripts, for its price at a
million runs; documents are far fewer.)

**Cost each month.** From vercel.com/docs/sandbox/pricing (page dated 16 December 2026), Frankfurt: CPU in use
$0.184 an hour, memory $0.0304 per GB-hour with a minimum of one minute, $0.60 for a million machines made. The
smallest machine is 1 CPU with 2 GB. *Calculated, not measured:* one machine for one minute at full CPU is at
most 2 × $0.0304 / 60 + $0.184 / 60 = **$0.0041**, so **about $4 for 1,000 jobs** and $41 for 10,000. A PDF of
100 pages is at least 4 jobs, and each drawn page is one more. A page ended for time costs another machine (a
call gives up at the third), and a machine that lives past its minute may pay a second minute of memory (about
$0.0051 in all). Beside that, storing the reader's image is $0.10 per GB-month
(vercel.com/docs/container-registry/limits-and-pricing, 29 October 2026; the image is not measured), and it
needs the Vercel Pro plan ($20 a month with $20 of usage in it, vercel.com/docs/plans/pro-plan, 14 December
2026), which waits for the owner's approval anyway. The free plan has a quota (5 CPU-hours, 5,000 machines a
month); its terms allow personal or non-commercial use only (vercel.com/legal/terms, section 4, 19 October
2026), so it is not for customers. Traffic: the price table says "Included in Flat Rate CDN" for Pro, the table
of regions $0.15 per GB; whether reading an answer counts was not stated. All prices are before tax. For
comparison, (a) would be $25 a month for 1 CPU with 2 GB, and $25 for the Pro workspace (render.com/pricing,
which shows no date).

### 15.8 Before and after the owner's yes

**Before: nothing hosted.** At most: the changes 2 and 3 of 15.1, and a stand-in for the outside machine used by
tests only (job in, growing answer out, late and double answers). `packages/intake-docs/test/node-runner.ts`
exists and serves for the reading itself; it is `host.ts` with other flags. All behind `intake.documents`, which
stays off.

**After**, in this order, each step reviewed by an agent that did not see the work:

1. The coordinator's ruling of 15.6; the runner; the reader's image with `src/`, its packages and nothing of
   ours beside.
2. **The trial on the real host**, with made-up documents only. Some of this the vendor promises (no traffic and
   no DNS under `deny-all`, an end at the time limit), some its pages do not say. Each is tried, from inside the
   machine where it can be: that files go in and out while the network is closed; that no variable, token or
   metadata address of our account is in it; that TCP, UDP, DNS and the raw handles reach nothing; that no port
   is open; that the machine ends at its time limit when the server is gone; that no text of a document, on
   standard output, standard error or in an error, is in the host's logs, dashboard or command history, during
   the run and after the deletion; that after the deletion no snapshot, drive or file is left; whether the
   answer comes by a growing file or by a stream; the marker test of 15.5; the time a start takes against
   `maxMs`, whose clock begins before the machine is there; the time of a page on 1 CPU against the 5 s.
3. Only when all of it passes may `intake.documents` be switched on. One failure and it stays off.

### 15.9 Tracks

| Track | What changes |
| --- | --- |
| TIMPU1 (documents to text) | parsers, shapes and limits stay. `processRunner` is for no customer. Its closing report says that the process, when taken over, can reach the network, and the server's files and keys where a suitable native add-on lies on the disk (not checked on the hosted build) and, since TIMPU1S15, for whoever gets around what is closed in JavaScript only, and claims no safe reading. Its lines on D12 (`OPEN_QUESTIONS.md`), 12.TIMP-9 and 12.TIMP-10 (`HUMAN_TODO.md`) gave way to those of `main`, in which step TIMPU1S19 then corrected what the track had changed or measured: the trial of 15.8, with 12.TIMP-12 for the limits of time and memory, takes the place of 12.TIMP-10 |
| TIMPU2 (rows from text) | nothing to build differently: it gets lines and tables. They are untrusted, also in their shape; its closing report does not call a document safe because it was read |
| TIMPU3, TIMPU | pictures are cut in the reader (Q40.452, Q40.476); Q40.457 and Q40.482 put the parsers and the canvas into the reader's image, no longer into the server's build |
| TAS12, TWS16 and part 46 (other parts that read documents) | where they say that the reading process has no keys and no network, or that an answer to D12 makes documents work, this section holds: they wait for the trial of 15.8 as well |

No closing report of these tracks claims more than this section.
