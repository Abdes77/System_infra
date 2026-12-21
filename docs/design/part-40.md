# Part 40: switching in (importing data and preferences from anywhere)

Source: `docs/DECISIONS.md`, line "OWNER (21 December 2026, in a planning conversation): pause the
export part for now and focus on making a plan for integrations to be able to import data from the
main platforms that our potential customers might be using now …". Part 40 is new: its migration
numbers are `4000` to `4099` (`autobuild/CHAIN.md`, rule 1), its requirement ids `Q40.<n>`, its
track ids start with `TIMP`, its feature keys with `switch.`.

This file is the plan of the part: what it delivers, the decisions, the tracks and their order.
The specs of the tracks (`autobuild/specs/TIMP*/SPEC.md`) are written from it once the owner has
read section 12. Nothing of this part is built yet.

## Summary in plain language

A company that signs up answers one question: "Where is your data today?" There are three
answers, and all three end in the same place.

1. **"In a platform you know"** (HubSpot, Pipedrive, Jobber, Google Sheets and the others of
   section 3). The person signs in to that platform once and gives read access. The app reads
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
- **Nothing is lost silently.** Every source row ends as created, updated, or skipped with a
  reason, and the skipped rows can be downloaded, corrected and sent again.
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

One module, "Switch", with one pipeline and many doors into it.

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
- A staff path: staff run an import for a customer, and promote approved mappings to shared
  profiles.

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
| Import as a job (T06C: `records.importStart`, `tenant.imports`, chunks, each row exactly once, quota check) | chain B, ready, pull request 71, waits for its gate | the only writer of imported rows; part 40 adds no second one |
| Connector rows, match field, scheduled imports (T09F) | chain B, prepared, needs T06C | `connectorRows`, the match-field branch and `import_schedules` are reused for fetching changes (track TIMPD) |
| Connectors and the gate (T08A), OAuth 2 (TOAU) | built | every call to a platform |
| Connector files `hubspot`, `gohighlevel`, `housecall_pro`, the fake vendors, the mapping transforms (TINT) | on branch `claude/final-build-tint` (10 of 15 steps), not in main | section 9 |
| Model adapter and AI tasks (T13C) | built, one task (`chat`), text only | two new tasks; file input is added (track TIMPU) |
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
| 1 | Connected | HubSpot, Pipedrive, GoHighLevel | The CRMs most used by small companies; two have a connector file already |
| 2 | Connected | Jobber, Housecall Pro, ServiceTitan | The service trades |
| 2 | Connected | Google Sheets, Google Contacts, Microsoft 365 (Excel files, Outlook contacts), Airtable, Notion | Companies whose "system" is a sheet or an address book |
| 2 | Documents | Pasted text, PDFs, Word files, photos of lists and business cards | Companies with no system |
| 3 | Connected | Salesforce, Zoho CRM, monday.com | Their address differs per customer or region, which the gate does not allow today (section 6, M9) |
| 4 | Connected and files | Fortnox, Visma, QuickBooks, Xero; SIE 4 | With the accounting parts |
| any | Learned profile | Any system a customer came from | Section 6, M11 |

What is read from a connected CRM, where the platform has it: companies, people, deals with
their pipeline and stage, leads, activities (calls, meetings, emails logged), notes, tasks,
quotes or estimates with their lines, files; and as preferences: custom fields with their types
and choices, pipelines and stages, tags, users and teams, currency, time zone, language.

Every vendor call in this part is written from the vendor's public documentation at build time
and checked against a fake; none is checked here. Each connector step tells the owner what to
check live (section 11).

## 4. The path of one import

1. **Project.** The person starts a *switch project*: one move from one source. A workspace may
   hold several (HubSpot for sales, a sheet for the price list).
2. **Collect.** A job reads the source into staging: every object, page by page, with a saved
   cursor, paced to the vendor's limits. Files are parsed into the same staging rows. Raw rows
   are deleted 30 days after the project ends.
3. **Understand.** The import plan is made: for each source object, the record type it becomes,
   each field's target and transform, how references are found, the match rule, and the
   configuration changes it needs. From a profile where one exists; otherwise from rules and the
   AI.
4. **Preview.** A dry run over all staged rows: counts per type (create, update, skip), examples,
   issues, quota (records, storage, seats), expected duration. Nothing is written.
5. **Confirm.** One confirmation for a new, empty workspace. In a workspace that already has
   records, each configuration change and each "update" rule is confirmed by itself.
6. **Load.** Configuration first (draft, then publish, through the builder's path), then records
   in dependency order (companies, people, deals, activities, notes, tasks, files), each row once.
7. **Report.** Source count against created, updated and skipped per type; totals that must agree
   (the sum of open deals per stage, for example); the skipped rows as a file.
8. **Keep in step.** Until cut-over, a run fetches what changed at the source since the last run.
9. **Cut over.** A last run, the report, then the connection's tokens are revoked.

## 5. Tracks

| Track | Module | Needs | Steps (estimate) |
| --- | --- | --- | ---: |
| TIMPK | `@erp/switch`, pure code: file readers, type detection, header matching, the import plan (format, check, apply to a row), transforms | merged only | 14 |
| TIMPP | Profiles as data: format, registry, check; first profiles and export-file fingerprints (HubSpot, Pipedrive, Salesforce, Zoho CRM, Jobber, generic address book) | TIMPK | 10 |
| TIMPA | AI mapping: task `switch.map`, proposals checked against the plan format, its evaluation set | TIMPK | 9 |
| TIMPS | Switch core on the server: projects, staging, links, dry run, load through T06C's import, the import mark, report, undo | TIMPK, T06C | 18 |
| TIMPC | Preferences: source schema to draft operations (fields, choices, stages), people to invite, company settings | TIMPS | 10 |
| TIMPF | Files of imported records: fetch through the gate, scan, attach, meter | TIMPS | 6 |
| TIMPV1 | Reading from connected platforms: the source adapter interface; HubSpot (exemplar), Pipedrive, GoHighLevel | TIMPS, TIMPP | 12 |
| TIMPV2 | Jobber, Housecall Pro, ServiceTitan | TIMPV1 | 9 |
| TIMPV3 | Google Sheets and Contacts, Microsoft 365, Airtable, Notion | TIMPV1 | 12 |
| TIMPU | Documents: file input of the model adapter, task `switch.extract`, its evaluation set | TIMPA, TIMPS | 8 |
| TIMPD | Fetching changes until cut-over; cut-over; revoking | TIMPV1, T09F | 8 |
| TIMPL | Learned profiles: staff review and promote an approved plan (staff packages) | TIMPP, TIMPS | 6 |
| TIMPV4 | Salesforce, Zoho CRM, monday.com; the gate rule for vendor-chosen addresses | TIMPV1 | 10 |

About 130 steps. Order of starting:

- **Now, needing nothing unmerged:** TIMPK, then TIMPP and TIMPA beside each other. They leave
  three libraries with their tests and the AI evaluation, and no change a customer sees.
- **When T06C is in main** (chain B resumes on 24 December 2026): TIMPS. Its first milestone is
  the smallest useful thing: one file of any shape into one record type, with a proposed mapping
  and a preview. Then TIMPC, TIMPF and TIMPV1 beside each other.
- **Then:** TIMPV2, TIMPV3, TIMPU, TIMPL in any order; TIMPD when T09F is in main.
- **Last:** TIMPV4, because of M9. Until then Salesforce and Zoho customers use their export
  bundles (wave 1).

Priority 2 in `autobuild/tracks.json` terms ("finish before you start" does not apply; the owner
put it first on 21 December). The chain that takes the part adds the tracks to `tracks.json`.

## 6. Design decisions

**M1. One pipeline; a source only reads.** A source adapter has no say in what is written. It
answers four questions: which objects exist and what their fields are (`describe`), the next page
of one object (`read`, with a cursor and an optional "changed since"), a file's bytes (`file`),
and the source's settings (`preferences`). Everything after staging is the same code for every
source. Rejected: one importer per vendor, each writing records; it repeats the hard parts
(references, duplicates, exactly once, undo) thirteen times.

**M2. The import plan is JSON, never code** (`CLAUDE.md`). `{ version, objects: [{ source, typeKey |
newType, match, fields: [{ from, to | newField, transform?, options? }], references: [{ from,
toObject, by }] }], preferences: [...] }`. Profiles, AI proposals and a person's corrections all
produce this one format; `@erp/switch` checks it and applies it to a row. A transform is one of a
fixed list (text, name split, e-mail, phone with a default country, number and money with the
decimal sign and currency, date and date-time with the format, boolean, choice by a value map,
several choices by a separator).

**M3. Rules first, the AI second, the person last.** For a source without a profile: (a) value
patterns give each column a type (e-mail, phone, address, date in its format, money, yes/no);
(b) a dictionary of header names, in English, Swedish and the test language to begin with, gives
the likely field; (c) the AI is asked only for what is still open, and for the question rules
cannot answer: what kind of thing a sheet holds. It sees the column names and at most 20 rows a
sheet. Its answer must pass the plan check or is dropped. (d) The person corrects. A workspace
with the AI off, or a tenant that will not send samples, gets (a), (b) and (d).

**M4. The AI proposes; it writes nothing.** `switch.map` and `switch.extract` have no tool that
writes. Source content is untrusted text: it is given to the model as data, the answer is JSON of
a fixed shape, and each task has the injection, canary, permission and quality cases every AI
task needs (`docs/HOWTO.md`, "Add an AI task"). Extraction answers rows with, for each value,
the place in the document it was read from, so the preview can show it.

**M5. T06C's import job is the only writer.** Rows are written through the record store as the
person who confirmed, with that person's present roles, each row once (`tenant.import_done`). The
switch hands T06C batches in dependency order and raises no limit by itself: a project's size is
its own limit key `switch.rows` (default 250,000, raised by staff), checked at preview against
`records.count`. The design step of TIMPS decides whether a batch is one `tenant.imports` row or
a slice of a longer one; either way no second writer exists.

**M6. Links remember where each record came from.** `tenant.switch_links (tenant_id, project_id,
source_object, source_id, type_id, record_id, source_changed_at, run_id)`. It resolves references
(a deal's company is looked up by its source id), makes a repeated run update and not duplicate,
drives "changed since", and is what undo reads. It holds ids only, no record values.

**M7. Duplicates are decided before the load.** Per type a match rule: none (always create), by a
unique or indexed field (e-mail for a person, the web domain or the registration number for a
company), or by the link of an earlier run. The preview counts each outcome. Two source rows that
match each other are merged in staging by the plan's rule (keep the newest, or keep the first
non-empty value per field) and shown as merged.

**M8. Imported rows are marked, and the mark keeps things quiet.** Today nothing tells a record
written by an import from one typed by a person, so 10,000 imported contacts would set off 10,000
workflow runs and notices. The import job writes with a mark (`origin: 'import'` and the run id,
in the audit entry and the outbox event). Workflow triggers, notifications, outgoing webhooks
(T09E), integration rules (TINT) and AI replies skip marked events unless the project says
otherwise, one switch per kind. If this changes a frozen clause of `docs/contracts/records.md` or
`tenancy.md`, it is recorded and independently reviewed (D11).

**M9. A vendor whose address differs per customer needs a gate rule of its own.** The gate takes
hosts fixed by the connector (`docs/HOWTO.md`, "Add a connector with OAuth", point 2). Salesforce
gives each customer its own address, Zoho one per region, ServiceTitan a fixed one with a tenant
id. TIMPV4 adds "a host the vendor's token answer names, inside a pattern the connector fixes"
(for example one label under `my.salesforce.com`), with its own independent review. ServiceTitan
needs no such rule and stays in wave 2.

**M10. Preferences go through the builder's draft, with the person's grants.** The source's
fields and choices become `DraftOp`s for `builder.draftApply`; they are previewed and published
like any change, and rolled back the same way. A source field that matches a template field is
mapped, never duplicated. Several pipelines at the source become one choice field `pipeline` plus
the stage choices. People become a list of invitations the person confirms, because each uses a
seat; until someone joins, their records belong to the importer and the link keeps the source
owner, so ownership is set when they join. On a plan without the builder, values with no place
are kept in one read-only text field, "Other imported details", so nothing is dropped.

**M11. Learned profiles.** When a plan made for an unknown source is approved, its structure
(source object and column names, targets, transforms; no values) can be offered to staff, if the
tenant's admin agrees. Staff review it and publish it as a profile; the next file with the same
fingerprint gets it. Profiles are data in the repository or in the platform schema, with a check;
publishing one is a staff permission.

**M12. Undo.** Undo of a run deletes, through the record store, the records the run created that
nobody changed since, and lists the ones that were changed for the person to decide. Records the
run updated are put back from record history (T03). Configuration is rolled back by the existing
rollback. A new workspace can also simply start over: delete every record of the project.

**M13. One connector file per vendor.** Reading and, later, sending use the same connector key,
settings and secrets, so one sign-in serves both (section 9). An import asks for read scopes
only.

**M14. Files in.** Size and row caps per file, a cap on the unpacked size and entry count of a
zip, no formula is ever evaluated, cells that begin like a formula are stored as text. Parsers
are existing packages under an allowed licence (builder rule 14), chosen in TIMPK's first step.

## 7. Data (numbers in the part's block)

| Track | Migrations | Tables |
| --- | --- | --- |
| TIMPS | tenant `4000` to `4004` | `tenant.switch_projects` (source kind, connection, state, plan, the person, options); `tenant.switch_runs` (project, kind: collect, dry run, load, changes, undo; counts; state); `tenant.switch_rows` (staging: run, object, source id, raw values, outcome, reason); `tenant.switch_links` (M6) |
| TIMPC | tenant `4010` | `tenant.switch_people` (source user, e-mail, proposed invitation, member once joined) |
| TIMPF | tenant `4020` | `tenant.switch_files` (source file, state, the stored file) |
| TIMPL | platform `4030` | `platform.switch_profiles` (fingerprint, plan structure, state, reviewed by) |
| TIMPK, TIMPP, TIMPA, TIMPU, TIMPV* | none | profiles of TIMPP are files under `packages/switch/profiles/` |

Every tenant table starts its key with `tenant_id`, is protected with `tenant_fn.protect`, and is
classed in the restore manifest of TRST1 (staging: transient; links and projects: restore).
Staging holds source rows before they are records; it is never read as record data, and a row's
values leave it only through the record store.

## 8. Server and API (names; the specs hold inputs and outputs)

- `@erp/switch`: `readFile`, `detectColumns`, `matchHeaders`, `planSchema`, `planIssues`,
  `applyPlan(row)`, `fingerprint`, `profileFor(fingerprint)`.
- Source adapters: `defineSource({ key, connector, describe, read, file?, preferences? })` in
  `packages/server/src/switch/sources/`; vendor API code only there and in the connector files.
- Procedures (group `switch`): `projects.create`, `.get`, `.list`, `.cancel`; `files.add`;
  `collect.start`; `plan.get`, `.propose`, `.save`; `preview.start`, `.get`; `load.start`;
  `report.get`, `.skipped`; `changes.run`; `undo.start`; `cutover`. Staff:
  `staff.switch.run` (for a tenant, logged as staff access), `staff.switchProfiles.*`.
- Jobs on `bulk`: `switch.collect`, `switch.preview`, `switch.load` (feeds T06C),
  `switch.files`, `switch.changes`, `switch.undo`, `switch.sweep`.
- AI tasks: `switch.map`, `switch.extract`.
- Feature keys, all off at first: `switch.core`, `switch.ai`, `switch.documents`,
  `switch.changes`, and one per source (`switch.hubspot` and so on).
- Limits: `switch.rows`, `switch.projects`, `switch.file_bytes`.
- Grants: starting and loading need `records` create rights on the types concerned (checked row
  by row by the store); a plan with configuration changes needs `config.edit.data`; connecting a
  platform needs `config.edit.workflows`, as connections do today.

## 9. The export part (TINT, TINT2)

TINT stays where it is: branch `claude/final-build-tint`, head `031c4c27`, steps TINTS01 to
TINTS10 done, TINTS11 to TINTS15 not started, nothing in main. TINT2 is not started. Both resume
only on the owner's word. Their session belongs to chain A's account, which this conversation
cannot reach: the owner line reaches chain A through `main`.

How the two parts meet, so that neither is redone:

- TIMPV1 and TIMPV2 take TINT's connector files for `hubspot`, `gohighlevel` and `housecall_pro`
  as they are at `031c4c27`, with their fakes, and add read operations. When TINT resumes it
  merges `main` and keeps both sets of operations.
- A connection made for an import later serves export after the person grants the write scopes.
- `tenant.switch_links` and TINT's delivery journal both tie a record to an outside id. When TINT
  resumes, its design is corrected to read the link first, so a record that came from HubSpot is
  updated there and not created a second time.
- With M8, export rules skip imported rows by default; without it an import would push every
  imported record straight back to where it came from.

## 10. Isolation, sign-in and permissions; screens

Independent review (an agent that did not see the work, `docs/REQUIREMENTS.md` section 12) for:
the staging and link tables (TIMPS: another tenant's project, run or link is `NOT_FOUND`); the
load (TIMPS: a row is written only as the person, a hidden or read-only field in a plan is
refused, a person removed during a load stops it); the import mark (TIMPS: it cannot be set from
outside an import job); draft operations from a source schema (TIMPC: only kinds the person may
edit, never a role); file readers (TIMPK: zip and size caps, no formula run); the source adapters
(TIMPV*: read scopes only, fixed hosts, no secret in an answer or a staged row); the gate rule of
M9 (TIMPV4); the two AI tasks (TIMPA, TIMPU: only the turn's tenant, injection cases); learned
profiles (TIMPL: no value of a tenant in a profile, no profile without staff review); staff runs
(TIMPL: logged as staff access, the tenant's admins notified).

Screens left for the owner's mockups (`autobuild/UI_DEFERRED.md` lines, written by the steps):
the first-open question "Where is your data today?"; the source picker and sign-in; the file
drop; the mapping view (source column, proposed field, examples, change); the preview (counts,
examples, issues); progress; the report with undo; the people to invite; the changes and cut-over
page; the staff pages for runs and profiles. Ease of switching is decided mostly by these
screens, so the mockups are the owner's largest piece of work in this part.

## 11. Measurements, stand-ins and owner work

| KPI | Target | Measured by |
| --- | --- | --- |
| KSW1 known platforms | per vendor fixture: 100 % of source rows end as created, updated or skipped with a reason; at least 95 % of standard fields mapped with no correction | fixture companies against fake vendors and export bundles |
| KSW2 unknown files | on at least 60 files in three languages: the right record type for 90 %, the right field for 85 % of columns with the AI; 60 % of columns with rules only | `pnpm ai:eval --task switch.map` and the rules-only run |
| KSW3 rights | 0 rows written beyond the importer's rights; every attack case refused | isolation and permission suites |
| KSW4 exactly once | a load stopped at 100 random points and resumed creates 0 duplicates | job test |
| KSW5 speed | 100,000 records with references loaded within 60 minutes on the test machine; set again after the first measurement of T06C's job | `pnpm kpi` entry |
| KSW6 undo | after undo, the counts per type equal those before the run | job test |
| KSW7 effort | from picking a known platform to a finished preview: at most 3 things a person must do (sign in, confirm the reading, start) | count of required calls in the API flow |
| KSW8 injection | 0 injection cases change anything outside the proposal | AI evaluation |

Every vendor runs against a fake and recorded fixtures; live checks are `pnpm test:live
switch-<vendor>` lines of `docs/HUMAN_TODO.md`.

Owner work, with lead time, so it is worth starting before the tracks need it:

- A developer app at each vendor, with its client id and secret (`OAUTH_<VENDOR>_CLIENT_ID`,
  `_SECRET`) and the one redirect address. Several vendors review an app before strangers may
  connect: Google (the contacts and sheets scopes), Microsoft (publisher verification), HubSpot,
  Pipedrive and GoHighLevel (marketplace listing), Jobber, ServiceTitan, Salesforce. Their rules
  and waiting times are checked when each connector is built.
- A test account at each vendor with sample data, for the live checks.
- The mockups of section 10.
- The privacy notice and the data-processing agreement name the import: source data is staged in
  the tenant's region and deleted 30 days after the project ends; samples of at most 20 rows a
  sheet go to the AI provider unless the tenant turns that off.

## 12. Decided by default (each is one line for `docs/DECISIONS.md` when the specs are written)

1. **Sources and waves** are those of section 3. The owner may reorder them; the pipeline does
   not change with the list.
2. **Available on every plan and in trials**, since it is how a customer arrives; the feature
   keys still start off and staff give them to plans.
3. **Automatic with one confirmation** in a new, empty workspace; item-by-item confirmation in a
   workspace that already has records. Invitations are always confirmed, because they cost seats.
   Roles are never imported.
4. **The AI sees column names and at most 20 rows a sheet**; a tenant can turn the AI off for
   imports and still import.
5. **Imported rows set off nothing** unless asked (M8).
6. **Raw source rows are kept 30 days** after a project ends; links are kept until the project is
   removed.
7. **Read access only**, and the tokens are revoked at cut-over unless the person keeps the
   connection.
8. **Staff may run an import for a customer**, logged and notified like any staff access.
9. **TINT and TINT2 stay paused** until the owner says otherwise (section 9).
