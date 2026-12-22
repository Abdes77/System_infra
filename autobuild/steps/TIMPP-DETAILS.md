# TIMPP: rules every step of this track shares

Each brief names the sections it needs. Where this file is more exact than `autobuild/SPEC.md`, this file holds: it settles what the spec leaves open. A choice you still have to make gets a
line in `docs/DECISIONS.md`.

## A. Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this track does not).
- **Order of proof.** First the step's own checks, repaired until they pass. Print them (never edit `autobuild/plan.json`):
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='<STEP>').checks)console.log(c.cmd||c)"`.
  Those that read your report come after the report. If your brief asks for a full verify, it comes last and once; after its `exit 0` repeat nothing it contains (typecheck, lint, check, tests).
- **Full verify** (only the steps whose "Done when" names it). `pnpm verify` takes 23 to 27 minutes here and the gate does not run it. In the background:
  `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpp-verify.log 2>&1 &`, then wait with this call, repeated until it prints the `exit` line:
  `timeout 270 sh -c 'until tail -n 1 .tmp/timpp-verify.log | grep -q "^exit "; do sleep 10; done'; tail -n 1 .tmp/timpp-verify.log`.
  Change nothing meanwhile. Only when that line is `exit 0`, write `Verify: exit 0` on a line of its own in your report, and `Verify time: <seconds> s`.
- **A step without a full verify** runs `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` instead; the next full run covers it.
- A failing test of this track: repair the code. A failing test elsewhere: run its file alone; if it passes, start the full verify again and name it under `Verify notes:`; if it fails alone,
  report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- **Rounds:** at most three rounds of measuring and repairing. If a figure or test of the brief still misses then, stop: `STATUS: BLOCKED` with the misses sorted by cause (profile, function, reader, fixture).
- **A wrong fixture or test you may not change** (protected): if your checks stay green without it, list it under `Fixture findings:` (file, row, expected, actual) and your reviewer decides. If it keeps a check from passing,
  finish everything else and report `STATUS: BLOCKED` naming file, row, expected and actual. Never bend a profile to a wrong fixture.
- Test titles named in a brief are the text of the `it`, not of its `describe`; the counts are minimums. No skipped or `todo` test in our files.
- Under `autobuild/` write only your own report. Decisions go at the very end of `docs/DECISIONS.md` under `## Final build, track TIMPP` (the first step makes the heading), one line each, starting `- <STEP>:`.
- **Not ours:** every existing file of `packages/intake` and `packages/intake-files`, with two exceptions: one export line for each of our files in `packages/intake/src/index.ts`, and the surface test below. A fault found
  there goes into the report under `## Fault for the chain session` (input, answer, what you expected). Never repair it, never copy or stand in for a function of either package.
- **The surface test.** TIMPKS10 adds `packages/intake/test/surface.test.ts`, which pins the exports of `@erp/intake`. The chain session decided: the first step of ours that finds it in the tree adds our names to its list, and
  nothing else: `profileSchema`, `matchProfile`, `planFromProfile` (those that exist) and, if it lists types, `Profile`, `ProfileTable`, `ProfileMatch`. The report shows the diff of that file. We export nothing else and add no second entry.
- **A step that waits for another track:** the orchestrator may merge heads of TIMPK and TIMPR that are further along than the step named; use what is there. If a named export is not in the tree, report `STATUS: BLOCKED` and name it. Never merge.
- **M15**: no word of the CRM template (deal, contact, company) and no vendor's name in `packages/` or `apps/`, tests and comments included. In `tools/` and `templates/` they are allowed.
- **Reviewer:** never run the full verify, whatever your general instructions say. After a change run the step's checks again (with a changed file the gate adds typecheck, lint and check); the next full run covers it. The one exception is
  TIMPPS09b: a reviewer who changes `packages/intake/src` runs it.

## B. The profile format

```ts
type ProfileTable = { id: string; recognise: { required: string[][]; optional?: string[][]; fileNames?: string[] } }
  & ( { object: PlanObject; override?: Override[] } | { leaveOut: true; reason: string } );
interface Override { to: string; by: string; map: Record<string, string> }   // field key; group id; the source's word -> option id
```

- **B1 Alias groups.** A column of an export is a list of aliases, each already in the form `normalizeHeader` gives (the schema refuses another form). The group's **id is its first alias**. Every place that names a column
  (`sourceId`, `from.column`, `from.columns`, `transform.currency.column`, `reference.by.column`, `override.by`) names a group id: of the same table, for `by.column` of the table referred to.
- **B2 Tables.** `object.source` equals the profile table's own `id`; `transform.object` of a reference is the id of a profile table that has an `object`.
- **B3 Open values.** What only the file or the workspace knows is an empty text in a profile, filled when the plan is made: `currency: { fixed: '' }` is the workspace's currency, `zone: ''` its time zone. `defaultCountry` is left out.
  A date `format`, `decimal` and `thousands` hold the vendor's usual form; the form found in the column wins.
- **B4 A group no field uses** is allowed only for one of four reasons: `system` (the old system's own bookkeeping), `duplicate` (says the same as a mapped column), `private` (a private matter nobody should import unasked), `scale` (numbers in a unit the
  template's field does not mean). It is never filled and never made a new field; it is listed in `open`. Any other known column gets a field of the template, a new field of section D, or is **left out of the profile**, so that the rules keep it.
- **B5 Tables left out.** `leaveOut: true` with a `reason` (English, at most 200 characters): a table of the export that must not become records (its users, its tickets). It counts as recognised, gets no object, never goes through the rules, and is listed in `open` as
  `type_unknown`. Without it a list of old staff would be imported as contacts.
- **B6 Alternatives.** Several fields of one `object` may share one `to`: the first that is usable in this file is used (TIMPPS02b), the columns of the others count as not mapped. It chooses per file, never per row.
- **B7 Override.** One choice field may depend on further columns: a sale's status decides that it is won whatever its stage says. The entries of one `to` are read in order, the first whose `map` has the row's word decides, else the field's own `choice`. `to` must be a `choice`
  field filled `from: { column }` in every alternative. The column of `by` counts as filling `to`, in the fixtures (`to: ['stage']`) and in every test.
- **B8** The schema also refuses: an alias twice in one table, a table id twice, a group id used that is not in `recognise`, a reference to a table that is not there or is left out, an object `planSchema` refuses (alternatives included). Sizes: 1 to 40 tables, 1 to 300 groups a table,
  1 to 40 aliases a group, at most 5 overrides a table with 100 entries each, 262,144 bytes as JSON in UTF-8, at least one required group.
- **B9 `fileNames`** (normalized too) is never needed and never enough to recognise a table (people rename files). It only decides between two tables of one profile that fit equally well.

## C. Recognising

- **C1** A table is recognised by a profile table when each required group has an alias among its normalized headers. If several tables of one profile fit, the one with most groups (required and optional) present; then the one whose `fileNames` fit (the last part of the table's
  name, normalized, equals it or begins with it and a space); still equal: not recognised.
- **C2** `score` = tables recognised (those left out too) / tables given that have a column. The highest wins, at least one table; an equal highest is `null`. Two tables may be recognised by the same profile table (an export split in parts).
- **C3** When several headers of a table fit one group, the first in alias order is taken; the others count as unknown columns.

## D. What the exports become (fixtures and profiles both follow this; the notes in docs/design/part-40-vendors/ hold the reasons)

One source table gives one kind of record: the plan format has at most one object per table. General:

- `match: { by: 'link' }`, `onError: 'skip_value'`.
- **Choices**: `other: 'new'`. The `map` of a stage or an industry has only words that **equal** the label of an option (`Technology`, `Negotiation`), plus the vendor's word for won to `won` and for lost to `lost`. Every other stage or industry becomes a new option with the source's own word
  (design part-40-settings, P6 and P8); no guessed joining of stages. Fixed words of the vendor that no customer can rename (priorities, `Completed`) may be mapped to the option that means the same.
- **Owner and other people.** A column of the owner fills the template's user field **and** `{ system: 'ownerId' }` (two fields from one column; design part-40-core C13). `by: 'email'` for a column that may hold an address, `by: 'sourceId'` for a column of user ids (the server understands it from TIMPC on). User
  fields: `owner` of company, contact, deal; `assignee` of lead, task; `author` of note. A column of names beside one of ids is `duplicate`.
- **Number of employees** goes to the new field `employees`: no transform makes `size` of a number.
- **Links**: by `sourceId` where the file has the id column, else `by: { column }` with the name (alternatives, B6). A column of ids that may point at several types (a note's parent) fills a reference for each type there is; those that do not fit find nothing at the load, and their notices are false alarms (limit `mixed-ids`).
- **Currency**: a group with the vendor's header and the usual ones (`currency`, `currency code`, `currency iso code`; `valuta` in Swedish exports); without the column the workspace's currency (limit `currency`).
- **New fields** (exact keys and types, made only where the export has the column; also as data in `tools/seed/crm-new-fields.ts`):
  - contact: `mobile_phone`, `business_phone`, `home_phone`, `phone_2`, `phone_3` phone; `email_2`, `email_3` email; `address`, `billing_address`, `notes` longText; `company_name`, `labels` text; `website` url; `lifecycle_stage`, `lead_source` choice; `last_activity` date; `email_opt_out`, `do_not_call`, `is_company`, `private` boolean
  - lead: `company_name` text; `status`, `source` choice; `description` longText; `mobile_phone` phone; `email_opt_out`, `do_not_call`, `converted` boolean
  - company: `employees` number. deal: `pipeline` choice, `lost_reason` text. task: `description` longText, `activity_type` choice, `company` reference to company

| Profile (file) | Tables → type | Phones (`phone`; `mobile_phone`; others) | Particular |
| --- | --- | --- | --- |
| `hubspot` | contacts → contact, companies → company, deals → deal, tasks → task; notes → note only if the note gives headers. Left out: tickets, products, line items, quotes | contact `Phone number`; `Mobile phone number`. Company `Phone number`; none | English and Swedish. Links by `Associated … IDs`. `Deal probability` is 0 to 1: `scale`. Contact `Lifecycle stage` → `lifecycle_stage` |
| `pipedrive` | people → contact, organizations → company, deals → deal, activities → task, notes → note. Left out: products | `Person - Phone`, else `Person - Phone - Work`; `Person - Phone - Mobile`. Organization: none | English only. Headers `<Object> - <Field>`. Links by name. `Deal - Status` overrides `Deal - Stage` (won, lost) |
| `salesforce` | accounts, contacts, leads, opportunities, tasks, notes → company, contact, lead, deal, task, note. Left out: users, cases, events, campaign members, campaigns, quotes | contact and lead `Phone`; `MobilePhone`; contact `HomePhone` → `home_phone`. Account `Phone`; none | API names in every language. A zip. Date-times without a sign are UTC (`zone: 'UTC'`), yes/no `1`/`0`. Links and people by id. `IsWon` = 1 → won, then `IsClosed` = 1 → lost, override `StageName`. `WhatId` → `deal` and `company` of a task |
| `zoho-crm` | accounts, contacts, leads, deals, tasks, notes. Left out: calls, meetings, quotes, products, vendors, campaigns | contact and lead `Phone`; `Mobile`; contact `Home Phone` → `home_phone`. Account `Phone`; none | English labels; do not translate them. `Potential Name` beside `Deal Name`. The `.id` columns for links and people. A zip |
| `jobber` | clients → contact | `Main Phone #s`; `Mobile Phone #s`; `Work Phone #s` → `business_phone`, `Home Phone #s` → `home_phone` | `J-ID` or `J_ID`; service address joined into `address`, billing address into `billing_address` |
| `google-contacts` | contacts-new, contacts-old → contact | `Phone 1 - Value`; none; `Phone 2 - Value`, `Phone 3 - Value` → `phone_2`, `phone_3` | Both header sets. `Labels`, `Group Membership` → the new field `labels` as text: as tags the system group `* myContacts` would become an option on everybody |
| `outlook-contacts` | contacts-classic (English and Swedish), contacts-web → contact; Google's Outlook form is recognised here too | `Mobile Phone`; none; `Business Phone` → `business_phone`, `Home Phone` → `home_phone` | `Categories` → `tags`, separator `;`. `Private` → `private`. Government id, spouse, children, birthday: `private` reason of B4 |
| `vcard` | cards → contact (TIMPPS07b) | `phone_1`; none; `phone_2`, `phone_3` | the reader's fixed columns, design 14.2 |

**The README** (`templates/crm/intake/README.md`) has a section `## <profile id>` for each profile, read by a test:
- a table `column | aliases | goes to | from`: every group; `goes to` is its field keys, or `none: system`, `none: duplicate`, `none: private`, `none: scale`; `from` is the section of the note, or `memory`. A name marked [M] in a note is "from the notes, marked [M]". An alias from memory is allowed only
  when marked so. Never invent a translation: no Swedish alias unless the note has it or you know it, marked `memory`;
- a table `left out | reason` for the tables of B5;
- `Limits:` and under it one line `- <key>: …` for each limit of the plan format that touches this system, with the keys `ids-joined` (several ids in one cell: no link), `split-parent` (the file a link points at came in parts: no link), `missing-required` (rows without a last name, title or subject: the store refuses them),
  `row-filter` (converted leads, private contacts: marked by a field, not left out), `mixed-ids`, `currency` (no currency column: the workspace's is taken), `client-rows` (one client on several rows becomes several records);
- the sentence `No real export file was available.`

## E. The fixture exports

Everything lies under `templates/crm/intake/fixtures/`:

```ts
// types.ts
export interface ExportColumn { header: string; to: string[] | 'sourceId' | 'currency' | null }  // value keys, `ownerId` among them; null: no field, open, or left to the rules
export interface ExpectedRow { sourceId: string | null; values: Record<string, IntakeValue>; issues: { to: string; code: RowIssue['code'] }[];
  missingRequired: string[];                         // required fields of the template that this row leaves empty: the store would refuse it
  limit?: 'ids-joined' | 'client-rows' }             // the plan format cannot say this row rightly: counted beside KIMP1a, not in it
export interface ExportTable { file: string; name: string;
  profileTable: string | null;                       // null: a table of no profile
  type: string | null;                               // null: no records (left out, or of no profile)
  columns: ExportColumn[]; rows: Cell[][]; expected: ExpectedRow[] }  // type null: every `to` null and `expected` empty
export interface VendorExport { id: string; profile: string; language: 'en' | 'sv'; files: { name: string; content: Uint8Array }[]; tables: ExportTable[] }
```

- `make/<system>.ts` builds each export from one invented set of people, organisations and sales, without a clock or `Math.random` (a small seeded generator in `make/people.ts`); `index.ts` gives `EXPORTS`; `write.ts` writes `files/<export id>/…` and `expected/<export id>.jsonl` (one line a row). The written files are committed.
- `name` is the table name the reader will give (design 14.2): a CSV's file name without extension; in a zip the entry's path without extension.
- **Expected values come from the invented person, never from code of `@erp/intake`** (no import from it but types), in the forms of the table below. `reference.object` in expected values is the referred **table's name**. The workspace: country SE for Swedish exports, US for English ones, currency SEK or USD, zone Europe/Stockholm.
- For a row marked `limit`, `values` holds what the plan will really give, and `sourceId` too.
- At least 40 rows a table that gives records (10 for the others); links between tables where there are several; an empty cell in every column that is no id and no switch; long notes (over 2,000 characters, line breaks, quotes, commas, `;`) where a longText field is filled; two date forms in an export with two date columns, each
  column in one form; single cells that cannot be read, with their expected issue code (one broken e-mail, phone, date and amount an export, where such a column is mapped); a few rows without a last name or subject; a column the profile does not list (`to: null`); names with å, ä, ö, an apostrophe and a hyphen.
- **Invented and safe:** domains `example.com`, `example.org`, `example.net`, `*.example`; phones only from the ranges set aside for fiction (US 555-0100 to 555-0199 with an ordinary area code; Swedish numbers PTS sets aside: 070-174 06 05 to 99, 08-465 004 00 to 99, 031-390 06 00 to 99); no real company, no copied sample.
- CSV quoting is one small function (RFC 4180); bytes come from `packages/intake-files/test/make/bytes.ts` (`utf8`, `utf8Marked`, `cp1252`) and a zip from `make/archive.ts` there (`zipped`), imported, not copied. All files together under 2 MB.

**The form of each value** (TIMPKS07 T1 to T14, built; TIMPKS08 A1 to A6). Issue texts are not compared, only `to` and `code`.

| Transform | Value | No value, and why |
| --- | --- | --- |
| any | the cell trimmed, inner white space kept; keyed by the field key, the new field's key or `ownerId` | blank or missing cell: no value, **no issue** |
| `from.columns` | the trimmed cells that are not empty, joined; then the transform | all empty: none |
| `text` | the text | over `maxLength`: `too_long` |
| `email` | lower case | `invalid_email` (also `/o=…`, and two addresses in one cell) |
| `url` | the text as written; `https://` in front when it has no scheme | `invalid_url` (an e-mail address, `5`, a path, white space, no dot in the host) |
| `phone` | E.164 (`+46701740605`), with the workspace's country when there is no `+` or `00` | not a valid number, two numbers in one cell: `invalid_phone` |
| `number` | a JS number | `invalid_number`, `out_of_range` |
| `money` | `{ amount, currency }`: whole minor units by the currency's digits, half away from zero; the ISO code of the currency cell, else the workspace's | amount unreadable: `invalid_money`; a cell that is no currency, or a mark against it: `unknown_currency` |
| `date` | `YYYY-MM-DD` as written | does not fit the format: `invalid_date` |
| `dateTime` | `toISOString()` form with milliseconds and `Z`; wall time in the zone, or its own offset; a day alone is midnight in the zone | `invalid_date` |
| `boolean` | `true` / `false` | word in neither list: `invalid_boolean` |
| `choice` | `{ option: { optionId } }` or `{ option: { newOption: <the cell's word> } }` | over 200 characters: `too_long` |
| `multiChoice` | `{ options: [ … ] }` in the cell's order, repeats once | one bad piece is the issue of the whole field |
| `reference` | `{ reference: { object: <table name>, key: <the cell> } }` | never an issue here |
| `user` | `{ user: { by, key } }`, an e-mail in lower case | by e-mail: `invalid_email` |

`sourceId` is the trimmed cell or `null`.

## F. The measure (`tools/seed/crm-exports-score.ts`, pure; written in TIMPPS04a1, protected from TIMPPS05 on)

```ts
export interface TableRun { table: string; got: { profile: string; profileTable: string } | null;
  mapped: Record<string, string[]>;                  // header -> value keys the plan fills from it (`sourceId` and `currency` too)
  rows: (AppliedRow | { exception: string })[] }     // empty for a table without an object
export interface ExportRun { id: string; tables: TableRun[] }
export function score(exports: VendorExport[], runs: ExportRun[]): SystemScore[];   // one per profile, plus one with system 'all'
```

- `recognised`: of the tables with a `profileTable`, the share that got it; `wrong`: the number of tables that got another profile or profile table, or any where it should be none.
- `rows`: the share of rows that end with at least one value or a coded issue, and no exception. A table that should have rows and has none counts as rows lost.
- `columns`: of the columns with a `to`, and of those the plan fills a template field or a new field of D from, the share where in **every** row without `limit` each of those keys has exactly the expected value or issue. A key the rules made themselves (none of D) is not judged.
- `limits`: per limit key the number of rows; `missingRequired`: the number of rows with any, and per field. Both are shown beside the figures, never inside them.
- Targets: `recognised` 100 % and `wrong` 0; `rows` 100 %; `columns` at least 95 % **for each system**.
