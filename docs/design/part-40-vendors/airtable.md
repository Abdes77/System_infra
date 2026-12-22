# Airtable: vendor notes for part 40

Read on 21 December 2026. Airtable's own web sites (`airtable.com`, `support.airtable.com`) are blocked from the
machine that wrote this (tested before this note; not tried again). What was opened are Airtable's own npm packages; the rest is search extracts.

## Summary

**Marks.** Each sentence, row or bounded list ends with one.

| Mark | Meaning |
| --- | --- |
| [S:blocks] | read at source: `@airtable/blocks` 3.0.1, the type file `shared/types/field_core.d.ts` unless another is named |
| [S:js] | read at source: `airtable` 0.12.2 (the official JavaScript client) |
| [S:mcp] | read at source: `@airtable/mcp-cli` 0.2.9, README |
| [E] | search extract of an Airtable page; the page was not opened. Extracts are worded by the search tool, so check exact spelling in the live page |
| [EX] | search extract, not the vendor (forum post by a user, or another company's page) |
| [P] | third-party package `pyairtable` 3.5.1 (MIT), read as text; not the vendor |
| [M] | from memory, not checked |
| [A] | advice of this note, not a fact about Airtable |

**What matters most**

1. **The terms need an answer before the connection is built.** Airtable's Developer Terms are reported to forbid using its
   APIs to compete with its core products, and to require a direct competitor's prior written consent before it uses the
   APIs or integrations at all [E]. See section 6. The file route (CSV) does not use the API.
2. **The structure can be read completely, on every plan.** One call, `GET /v0/meta/bases/{baseId}/tables` with scope
   `schema.bases:read`, gives every table with fields, types, options and views [E]. Create the whole structure from it
   before reading a row [A].
3. **Links are fields.** A `multipleRecordLinks` field names the linked table, the field that mirrors it on the other side,
   and a "prefers one record" flag [S:blocks]. The value is a list of record ids [E]. Import each pair once, not twice [A].
4. **Money has a symbol, not a currency code** [S:blocks]. The customer must confirm the currency for each currency field [A].
5. **The budget is small on the Free plan**: 1,000 API calls per workspace per month, against 100,000 on Team [E]. Rows
   come 100 per call [E]; comments cost at least one call per record. Count the calls first and show the number [A].
6. **File links die after about two hours** [E]. Download each file while its page of rows is being processed [A].

## 1. Who uses it and what a small company keeps in it

Airtable is a table builder: the customer makes the tables, so there is no fixed set of objects [M]. Airtable offers
ready templates such as Sales CRM, Project tracker and Simple applicant tracker, and lists the first and last under
Small Business [E]. Expect companies, contacts, deals, projects, tasks, stock, events and job applicants [M].

| Airtable's word | What it is | Id prefix | Mark |
| --- | --- | --- | --- |
| Workspace | a group of bases; the plan and the API call budget belong to it | `wsp` | budget [E], rest [M] |
| Base | one database with its own tables | `app` | [M] |
| Table | rows and columns; it has one primary field that names each record | `tbl` | primary field [P], rest [M] |
| Field | a column with a type and options | `fld` | [S:blocks], prefix [P] |
| Record | a row | `rec` | [S:blocks] |
| View | a saved way to look at one table | `viw` | [P] |
| Interface | screens built on top of a base | (not needed) | [M] |
| Automation, extension | rules and add-ons in a base | (not needed) | [M] |

Size limits:

| Plan | Records per base, all tables together | Attachment space per base | API calls per workspace per month |
| --- | --- | --- | --- |
| Free | 1,000 | 1 GB | 1,000 |
| Team | 50,000 | 20 GB | 100,000 |
| Business | 125,000 | 100 GB | no monthly cap |
| Enterprise Scale | 500,000 or more | 1,000 GB | no monthly cap |

The table is [E] (workspace settings page). Also [E]: at most 1,000 tables and 1,000 views per base, 500 fields per
table, 1,500 bases per workspace, and one file up to 5 GB.

## 2. Export by hand

### Where to click and what comes out

1. Open the base and the table, in the web or desktop app; the mobile app cannot do this [E].
2. Open a grid view, click the arrow beside the view's name, choose **Download CSV** [E].
3. Repeat for every table: a base with 5 tables gives 5 files [E]. No export of a whole base in one step exists [E].

| Point | Fact | Mark |
| --- | --- | --- |
| Which rows | only rows that pass the view's filters; use a view with no filter | [E] |
| Which columns | only fields visible in the view; unhide all first | [E] |
| Who may | every permission level of a base, read-only included | [E] |
| Who may not | an admin can block CSV download for all; Enterprise Scale only by the newer page, Business too by an older one (the extracts disagree) | [E] |
| Shared view | the person who shares it can switch off copying, which also removes the download | [E] |
| Interface pages | separate CSV export, per page, off until switched on | [E] |
| Excel | no direct `.xlsx` export | [E] |
| File name | table name, a hyphen, view name, `.csv` | [M] |
| Separator | comma | [M] |
| Quotes | double quotes round a cell with a comma, quote or line break; a quote inside is doubled | [M] |
| Encoding | UTF-8; users report a byte order mark at the start. Strip it, or the first header does not match | BOM [EX], UTF-8 [M] |

Ask the customer, for each table, to make a new grid view with no filter and no hidden field, and to use that [A].

### Headers and values

The header row holds the field names as shown in the grid; types, options, descriptions and ids are not in the file [M].
(That field descriptions are left out is also [E].) No official page describing the value forms was found. **This table must
be checked with a test base before the file reader relies on it.**

| Field type | In the CSV | Mark |
| --- | --- | --- |
| Text, email, URL, phone | the text | [M] |
| Long text, rich text | the text with its line breaks; rich text as markdown | [M] |
| Single select | the option's name | [M] |
| Multiple select | names joined by commas in one cell; ambiguous if a name holds a comma | [EX] |
| Linked records | names (primary field) of the linked records, joined by commas in one cell; no ids | [EX] |
| Attachment | file name and URL per file. The URL dies after a few hours. An older page says attachments are not in the CSV; the extracts disagree | [E] |
| | the form is `name (url)`, several joined by commas | [M] |
| Checkbox | `checked` or empty | [M] |
| | one old forum post saw `1 checked out of 1` for every row | [EX] |
| Date, date and time | as displayed: it follows the field's own date format, so `D/M/YYYY` and `M/D/YYYY` both occur | [M] |
| Currency | as displayed: symbol, separators, decimals, e.g. `$1,250.00` | [M] |
| Number, percent | as displayed; percent with `%` | [M] |
| Duration | as displayed, e.g. `1:30` | [M] |
| Rating, auto number, count | the number | [M] |
| User, created by, last modified by | the person's name; whether the e-mail can appear was not found | [M] |
| Formula, rollup, lookup | the shown result, as text | [M] |
| Barcode, button | barcode text; what a button gives was not found | [M] |

Airtable's own importer accepts these words for a checkbox: `checked`/`unchecked`, `x`, `yes`/`no`, `on`/`off`,
`1 checked out of 1`/`0 checked out of 1` [E]. Accept the same list when reading [A].

**Account language.** Date form is a setting of the field: `local`, `friendly`, `us`, `european` or `iso` [S:blocks].
`local` and `friendly` can follow the person's locale; whether the CSV does so was not found [M]. Number fields have
their own setting for thousands and decimal separators [E]. So detect forms per column, not once for the file [A].

### What is lost with a CSV

- Left out: record comments, field descriptions, the base guide, data held only in extensions [E].
- Also lost: types, options and their colours, record ids, link identity, views, revision history [M].
- Links can only be matched by name. Two linked records with the same name cannot be told apart. A known workaround: the
  customer adds a formula field `RECORD_ID()` in the linked table, and a rollup of it in the exported table [EX].
- Suggest the customer adds one `RECORD_ID()` formula column per table before exporting. It gives a stable key for
  loading a newer file again [A].

**Snapshots** are not an export. Restoring one makes a new base inside Airtable; it has the comments but not the revision
history [E]. Revision history cannot be downloaded in the product [E].

## 3. API for reading

### Host, version, calls

| Point | Fact | Mark |
| --- | --- | --- |
| API host | `https://api.airtable.com` | [S:js] |
| Same for every customer | the client has one default host. No separate host for bases stored in Europe or Australia was found; check with an Enterprise Scale customer | [S:js] / [E] |
| Version | in the path: `/v0/...` | [S:js] |
| Version header | the client also sends `x-api-version: 0.1.0` and `x-airtable-application-id`; no page requiring them was found | [S:js] |
| Sign-in header | `Authorization: Bearer <token>`, for both kinds of token | [S:js], both kinds [P] |

| Read | Call | Scope | Mark |
| --- | --- | --- | --- |
| Who am I | `GET /v0/meta/whoami` | none; the e-mail needs `user.email:read`; granted scopes are listed only for OAuth tokens | [E] |
| Bases | `GET /v0/meta/bases` | `schema.bases:read` | path [P], scope [E] |
| Structure of a base | `GET /v0/meta/bases/{baseId}/tables` | `schema.bases:read` | [E] |
| Records | `GET /v0/{baseId}/{tableIdOrName}` | `data.records:read` | path [S:js], scope [E] |
| Records, long query | `POST /v0/{baseId}/{tableIdOrName}/listRecords` | same | path [S:js] |
| One record | `GET /v0/{baseId}/{tableIdOrName}/{recordId}` | `data.records:read` | path [P], scope [E] |
| Comments of a record | `GET /v0/{baseId}/{tableIdOrName}/{recordId}/comments` | `data.recordComments:read` | path [P], scope [E] |
| People of a base | `GET /v0/meta/bases/{baseId}` with `include` | `schema.bases:read` or `workspacesAndBases:read` | path [P], scopes [E] |

### Sign-in: token or OAuth

Old API keys no longer work. Airtable names two ways: a personal access token for a person's own use, and OAuth for an
integration that serves others [E]. **For us it is OAuth** [A]; a personal access token is good for our own tests.

**OAuth 2, authorization code with PKCE**

| Point | Fact | Mark |
| --- | --- | --- |
| Authorize | `https://airtable.com/oauth2/v1/authorize`, `response_type=code` | [E] (forum examples on Airtable's site) |
| Token and refresh | `/oauth2/v1/token` | path [E] |
| | host `https://airtable.com`, not `api.airtable.com` | [M]; confirm |
| Body | form encoded | [E] |
| PKCE | required [M]; `code_challenge` and `code_challenge_method=S256` on authorize, `code_verifier` of 43 to 128 characters on token | [E] |
| State | sent and returned; compare it. Since 13 March 2025 `code_challenge` is no longer returned in the redirect, though the reference may still say so | [E] |
| Redirect address | must match a registered one exactly; HTTPS except localhost; no wildcard, no fragment | [E] |
| Client secret | optional; advised when a server asks for tokens. With a secret, send the `Authorization: Basic` header made of client id and secret; without one, do not send that header | [E] |
| Scopes | separated by spaces; at least one | [E] |
| Access token | 60 minutes (`expires_in`) | [E] |
| Refresh token | 60 days (`refresh_expires_in`); unused for that long, the person must authorize again | [E] |
| Rotation | each refresh gives a new pair and ends the old pair. Store both in one step | [E] |
| Two refreshes at once | HTTP 409 when the token was refreshed a moment ago; let one worker refresh | [E] |
| Token calls | below 10 per second per token | [E] |
| `invalid_grant` | code expired or already used, wrong redirect address or client id, or verifier does not fit | [E] |

**Scopes to ask for.** Needed: `schema.bases:read`, `data.records:read`. For comments: `data.recordComments:read`. To
show which account is connected: `user.email:read`. All four are basic scopes, open to all users [E]. Do not ask for
`data.records:write`, `schema.bases:write` or `webhook:manage` [A].

**What the customer grants.** In the consent window the person picks bases, whole workspaces, or everything now and in
future [E]. This can change at any time afterwards [E]. So: read the list of bases after sign-in, show it, and treat a
base missing on a later run as "access removed", not "deleted" [A]. The token never does more than the person's own
permission in the base [E].

**Admins can stop it.** On Enterprise Scale an admin can block integrations that are not on an allowlist, and
personal access tokens too [E].

**Personal access token**: made at `airtable.com/create/tokens` [S:mcp]; it has scopes and a list of bases or
workspaces [E]. No standard expiry was found; an Enterprise admin can set a maximum age [E].

### How the structure is read

`GET /v0/meta/bases` gives `bases`, each with `id`, `name`, `permissionLevel`, and `offset` when there are more [P].
Page size (1,000 [M]) was not found. The levels are `none`, `read`, `comment`, `edit`, `create` [M].

`GET /v0/meta/bases/{baseId}/tables` gives `tables`; the answer covers all tables and no paging was found [E]/[P]:

| Level | Keys | Mark |
| --- | --- | --- |
| Table | `id`, `name`, `description`, `primaryFieldId`, `fields`, `views`; also `dateDependencySettings` | [P] |
| Field | `id`, `name`, `type`, `description`, `options` | [P]; type names and options [S:blocks] |
| View | `id`, `name`, `type`, and `visibleFieldIds` (grid views only) when asked with `include=visibleFieldIds` | [E], `id`/`name`/`type` [P] |
| View, personal | `personalForUserId` when the view belongs to one person | [P] |

Airtable may add new field types and does not count that as a breaking change; clients must cope with unknown ones [E]. The third-party
client also met an undocumented type, `manualSort` [P]. Unknown type: bring it as text, and say so in the report [A].

**Link fields** (`multipleRecordLinks`), options [S:blocks]:

| Option | Meaning |
| --- | --- |
| `linkedTableId` | the table it points to (can be the same table) |
| `inverseLinkFieldId` | optional: the field on the other side that mirrors it |
| `viewIdForRecordSelection` | optional: a view that limits what can be picked |
| `isReversed` | order of display only |
| `prefersSingleRecordLink` | the screen allows one record, **but more can be present** through paste or programs |

The "can be the same table" remark is [M]. A linked table is always in the same base [M]; links between bases are made
with synced tables, which appear as ordinary tables with `isSynced` fields ([S:blocks] for the flag, rest [M]).

How to import links [A]:
1. Pair each link field with its `inverseLinkFieldId`; make one relation, and show the mirror as its other side.
2. `prefersSingleRecordLink` true: count the real values; if any row has two or more, use multiReference.
3. The flag on the two sides together tells the kind: one-to-many has it on one side only.
4. Load all rows of all tables first, then set links from the record ids. Record ids are the outside keys.

### How rows are read

Query parameters accepted by the official client [S:js]: `fields`, `filterByFormula`, `maxRecords`, `pageSize`, `offset`,
`sort`, `view`, `cellFormat`, `timeZone`, `userLocale`, `returnFieldsByFieldId`, `recordMetadata`.

| Point | Fact | Mark |
| --- | --- | --- |
| Answer | `records`, each with `id`, `createdTime` (ISO), `fields`; and `offset` when there is another page | [E], keys also [P] |
| Page size | `pageSize`, 100 by default and at most | [E] |
| Next page | send the `offset` back unchanged; no `offset` means the end. It is an opaque text, not a number | [S:js], opaque [M] |
| Iterator expiry | after idle time or a server restart: HTTP 422, `LIST_RECORDS_ITERATOR_NOT_AVAILABLE`; start the table again. How long it lives was not found (users were unsure) | [EX] (forum users quoting the docs) |
| Total number of rows | not in the answer | [M] |
| `maxRecords` | cuts the total over all pages; do not set it | [E] |
| `returnFieldsByFieldId` | true: keys are field ids. Default false: names. **Always use true**, names can change mid-run | [E], advice [A] |
| `view` | returns the view's rows in the view's order; hidden fields still come back. Do not send it when importing | [E], advice [A] |
| `cellFormat` | `json` (default) gives typed values; `string` gives the text a person sees and needs `timeZone` and `userLocale` | [E] |
| Use | always `json`. `string` could serve as a one-page test of how a value looks | [A] |
| Empty fields | left out: empty text, empty list and `false` are not returned. Extract is of "Get record"; the list call behaves the same | [E], list call [M] |
| Comment counts | `recordMetadata` with `commentCount` adds `commentCount` to each record | [S:js], value name [P] |
| Address length | 16,000 characters; the client switches to `listRecords` by POST before that. `timeZone` and `userLocale` stay in the address even then | [S:js] |

A missing key therefore means "empty", and for a checkbox "not ticked" [A].

### Changes since a time, and deletions

- There is no "changed since" parameter in the list of the official client [S:js].
- Use `filterByFormula` with `IS_AFTER(LAST_MODIFIED_TIME(), DATETIME_PARSE("..."))`; users report it works [EX]. One user
  got all records each time [EX], so test it.
- `LAST_MODIFIED_TIME()` gives the last change made by a user in a field that is not computed [E]. A changed lookup or rollup
  does not move it [EX]. Whether a mirrored link change moves the other record was not found; test it.
- A new record with nothing edited may have no last-modified time; also filter on `CREATED_TIME()` [M].
- No "modified" value comes with a record unless the table has such a field [M]. Take the start time of our run, minus a
  few minutes, as the next mark [A].
- **Deletions are not reported by the list call** [EX]. Read all record ids with one small field and compare [A]. That costs
  one call per 100 rows. Deleted records can be restored from the trash for 7 days [E].
- For a one-time move, a full second read by record id is simplest and safest on small bases [A].

### People, comments, files

**People.** A user value has `id`, `email`, and optionally `name` and `profilePicUrl` [S:blocks]. In a field with several
people it can also be a **group**; then `email` can be a comma-separated list of addresses [S:blocks]. Match by e-mail
only when it is one address [A]. The list of people of a base (`include=collaborators` [P]) is open to all plans since
6 April 2026, and accepts `schema.bases:read` since 24 March 2026 [E]. It gives the user id, e-mail and permission level,
split into people added to the base and people added to the workspace [P].

**Comments.** Only per record: up to 100 a page, newest first, with `offset` [E]. A comment has `id`, `text`, `createdTime`,
`lastUpdatedTime`, `author`, `mentioned`, `parentCommentId`, `reactions`, `attachments` [P]. A reply can arrive on another
page than its parent [E]. In the text a mention looks like `@[usr...]`; look the name up in `mentioned` [P]. Read
`commentCount` with the rows first and fetch comments only where it is above zero [A].

**Files.** An attachment value is a list of `id`, `url`, `filename`, `size`, `type`, `thumbnails` [S:js]. The `url` works for
at least 2 hours after it was received; Airtable may change the time [E]. After that read the record again for a new one [E].
The form of the address is not guaranteed; do not parse it [E]. Whether fetching the file counts as an API call was not
found; the file host is a different one from the API host [M], so the fixed-host list must allow it [A]. **Check the host
name in a live answer.**
(The comment in the npm package that such addresses do not expire is older than the change of 8 November 2022 [S:blocks]/[E].)

### Limits

| Limit | Value | Answer when hit | Mark |
| --- | --- | --- | --- |
| Per base, all plans | 5 requests per second | HTTP 429, then **wait 30 seconds** before anything works again | [E] |
| Per person or service account with personal access tokens | 50 requests per second in total | not stated in the extract; expect 429 [M] | [E] |
| Per OAuth token | not found | | |
| Per month and workspace | see section 1 | 429 with `PUBLIC_API_BILLING_LIMIT_EXCEEDED`; the count starts again on the first of the month | [E] |

- The limits are shared with the customer's other integrations on that base [M]. Stay at 3 to 4 per second [A].
- The official client waits on a 429: random up to 5 seconds, doubling, up to 10 minutes [S:js]. Whether a `Retry-After`
  header is sent was not found; the client does not read one [S:js]. Wait 30 seconds plus a little [A].
- Tell the two 429 answers apart by the error code. On the monthly one, stop and tell the customer; waiting does not help [A].
- Error answers handled by the client [S:js]: 401 (token), 403 (no permission), 404, 413, 422, 429, 500, 503. The body has
  `error` with `type` and `message`; sometimes `error` is plain text [M].
- Estimate for a base: 2 calls + rows / 100 per table (rounded up) + one or more per record with comments [A]. Example: 900 rows with
  400 commented records is some 420 calls, close to half of a Free plan's month.

**Webhooks**, one line: `POST /v0/bases/{baseId}/webhooks` [P] needs `webhook:manage` and Creator permission, ends after 7 days
unless refreshed, at most 10 per base and 2 per OAuth integration [E], and does report removed records
(`destroyedRecordIds`) [P]; not needed for a one-time move [A].

## 4. Settings worth bringing over

| Setting | Can it be read? | Bring? [A] |
| --- | --- | --- |
| Tables, fields, types, options, descriptions | yes, base schema, every plan [E] | yes, all |
| Options of selects, with id, name, colour | yes; colour is missing if colouring is off [S:blocks]. Names such as `blueLight2`, `greenBright` [S:blocks] | yes; map to the nearest token colour, keep the order |
| Primary field | yes [P] | yes, as the record's title. It can be a formula [M]: then store the text |
| Views: name, type, visible fields of a grid | yes, base schema [E]/[P] | name and visible columns |
| Views: filter, sort, group, colour | **not found** in any API. Keys of the view model are only those of section 3 [P] | cannot; the row order can be had by reading with `view` |
| View endpoints of their own (list views, view metadata) | Enterprise only: the Free, Team and Business plans have all base data endpoints except views [E] | not needed |
| People and permission level | yes, all plans since April 2026 [E] | yes, as invitations to confirm |
| Date format, time zone, number decimals, symbols | yes, in field options [S:blocks] | yes, as display hints |
| Formula text | `options.formula` in the web API [P]; the npm type file does not list it [S:blocks] | show it in the report; do not run it |
| Interfaces, automations, forms, extensions | no reading endpoint found | no; tell the customer |
| Templates | a template is just a base that was copied [M] | nothing to bring |

View types in the type file `base/types/view.d.ts`: `grid`, `form`, `calendar`, `gallery`, `kanban`, `block` [S:blocks].
Timeline, Gantt and list views exist in the product too [E]/[M]; treat unknown types as a plain table [A].

## 5. Mapping table

**Two dialects: take care.** The type file of `@airtable/blocks` describes values inside an Airtable extension. The web API
gives a simpler form for some types: a select is just the name, a link is just the id [E]. The column "Value" is the web
API with `cellFormat=json`. Types and options are [S:blocks] for all rows except the last. The mark in the table is for the
value; "same" means the form in the type file, not confirmed for the web API. The column "Platform" is [A].

| Airtable type | Name in the product | Options | Value (JSON, in words) | Mark | Platform |
| --- | --- | --- | --- | --- | --- |
| `singleLineText` | Single line text | none | text | same | text |
| `multilineText` | Long text | none | text; may hold mention marks `<airtable:mention id="...">@Name</airtable:mention>` | same | longText; replace marks by the name |
| `richText` | Long text with formatting | none | text in Airtable's markdown | same | longText |
| `email` | Email | none | text, not guaranteed valid | same | email; invalid ones reported |
| `url` | URL | none | text, may lack `https://` | same | url |
| `phoneNumber` | Phone | none | text, any form | same | phone |
| `number` | Number | `precision` 0 to 8 | number | same | number |
| `percent` | Percent | `precision` 0 to 8 | number as a fraction: 0.5 is 50% | same | number; say if stored as 0.5 or 50 |
| `currency` | Currency | `precision` 0 to 7, `symbol` | number in main units, not cents | same | money; code confirmed by the customer, then convert to minor units; report values with more decimals than the currency has |
| `singleSelect` | Single select | `choices`: `id`, `name`, `color` | text: the option's name | [E] | choice |
| `multipleSelects` | Multiple select | `choices` | list of names | [E] | multiChoice |
| `date` | Date | `dateFormat` | text `YYYY-MM-DD` | same (ISO 8601); exact form [M] | date |
| `dateTime` | Date with time | `dateFormat`, `timeFormat` (12 or 24 hour), `timeZone` (`utc`, `client` or a zone name) | text, ISO 8601 in UTC | same; UTC [M] | dateTime |
| `checkbox` | Checkbox | `icon`, `color` | true, or missing | [E] | boolean; missing is false |
| `multipleRecordLinks` | Link to another record | see section 3 | list of record ids | [E] | reference or multiReference |
| `singleCollaborator` | User | list of `choices` | object: `id`, `email`, `name` | [P], also same | user |
| `multipleCollaborators` | User, several allowed | list of `choices` | list of such objects, also groups | [P], also same | no list of users on the platform: first person to user, all names to text. Or a multiReference to people |
| `multipleAttachments` | Attachment | `isReversed` | list: `id`, `url`, `filename`, `size`, `type`, `thumbnails` | [S:js] | attachment |
| `rating` | Rating | `icon`, `max` 1 to 10, `color` | whole number | same | number |
| `duration` | Duration | `durationFormat` | number of seconds | [E] | number; note the unit in the label |
| `barcode` | Barcode | none | object: `text`, optional `type` | [P], also same | text |
| `autoNumber` | Autonumber | none | number | same | number, as a plain value; it does not go on counting |
| `createdTime` | Created time | `result`: date or dateTime | text, ISO 8601 | same | dateTime, or the record's own created time |
| `lastModifiedTime` | Last modified time | `isValid`, `referencedFieldIds`, `result` | text, ISO 8601 | same | dateTime, optional |
| `createdBy`, `lastModifiedBy` | Created by, Last modified by | `choices` | one user object | [P], also same | user, else text |
| `count` | Count | `isValid`, `recordLinkFieldId` | number | same | number, or leave out: it can be counted again |
| `formula` | Formula | `isValid`, `referencedFieldIds`, `result` (type and options) | text, number, true, or a list of texts or numbers | [E] | type by `result.type`; a fixed value, no longer calculated |
| `rollup` | Rollup | as formula, plus `recordLinkFieldId`, `fieldIdInLinkedTable` | as formula | same | as formula |
| `multipleLookupValues` | Lookup | `isValid`, `recordLinkFieldId`, `fieldIdInLinkedTable`, `result` | list of the looked-up values, in the web API without the record they came from | list [EX], rest [M] | usually leave out: the link already gives it. Else text |
| `button` | Button | none | object: `label`, `url` (or null) | [E] | no home; `url` only if the customer wants it |
| `externalSyncSource` | Sync source | `choices` | text: the source's name | [E] | choice or text; often leave out |
| `aiText` | AI text | `prompt`, `referencedFieldIds` | object: `state` (`empty`, `loading`, `generated`, `error`), `value`, `isStale`, optional `errorType` | same, also [P] | longText from `value`, only when `state` is `generated` |
| `manualSort` | (hidden, undocumented) | not found | not found | [P] | skip |

More to watch:

- **Calculated fields with an error** can give an object with only `error` (e.g. `#ERROR!`) or only `specialValue` (e.g. `NaN`)
  where a number is expected: keys [P], examples [M]. Treat as empty and report.
- `isValid: false` on a formula, rollup, count or lookup means that it is broken in Airtable [S:blocks]. Skip and report [A].
- **Looked-up selects**: the web API reports the real select type; only the extension kit shows text [S:blocks].
- **Select values are names, options have ids.** Match value to option by exact name [A].
- Fields can be locked, or filled by a sync; both can still be read [M].
- **No home on the platform** [A]: button action, live formula, rollup, lookup and count, auto number counting, checkbox and
  rating icons, field colours, revision history, reactions to comments, percent and duration as types of their own.

## 6. Before a live test: what the owner must do

1. **Read the terms and decide.** By the extracts:
   - *Developer Terms*, part on commercial conduct: no use of the APIs to replicate or compete with Airtable's core products or
     services; whoever is, is affiliated with, represents or becomes a direct competitor needs Airtable's **prior written
     consent** before using the APIs or integrations. Airtable may review any integration and refuse access at its
     own discretion [E].
   - *Acceptable Use Policy*: no use of the services to develop a competing product, for benchmarking or for competitive analysis [E].
   - Whether a CRM platform with custom tables counts as a "direct competitor" is a question for the owner or a lawyer. The
     exact wording and the version in force were **not read**: open `airtable.com/company/developer-terms` and
     `airtable.com/company/aup`.
   - On the customer's side, the Master Subscription Agreement lets customers download their data from the service at any time before
     the end of the contract [E]. So the CSV route, with the customer's own files, looks the safe one [A].
2. **Register the integration** (only after point 1) at `airtable.com/create/oauth`: name, redirect address, scopes,
   client secret [E].
3. **Before other people can authorize it**: privacy policy address, terms of service address and support e-mail. One extract calls
   the e-mail optional, another lists a missing one as a cause of `access_denied` [E]; fill in all three [A].
4. **Review by Airtable**: no review step for OAuth integrations was found, and no separate partner programme that would be required [E].
   Listing in the marketplace is another matter and not needed [M].
5. **Cost**: none found for registering. A free account is enough for reading bases, rows and comments, within 1,000 calls a month [E].
   Do test runs in a Team trial or with small bases [A].
6. **Test account**: one workspace with a base that has every field type of section 5; a link pair with two records in a "single" field;
   a table linked to itself; a comma in an option name; currencies `$`, `€` and `kr`; dates in US and European form; a formula with an
   error; 250 rows; comments with a reply; a file above 100 MB [A]. Export each table as CSV and settle the [M] rows of section 2 with it.

## 7. Official packages and descriptions

| Name | Version | Licence | Use for reading shapes |
| --- | --- | --- | --- |
| `airtable` (npm) | 0.12.2 | MIT | paths, query parameters, errors, attachment and user shapes. **No types for the structure API** |
| `@airtable/blocks` (npm) | 3.0.1 | **`UNLICENSED` in package.json: copy nothing** | the list of field types, options and values (extension dialect) |
| `@airtable/mcp-cli` (npm) | 0.2.9 | MIT | nothing on the web API; it talks to `https://mcp.airtable.com/mcp` |
| `@airtable/blocks-cli` (npm) | 3.0.3 | `UNLICENSED` | nothing of use |
| `pyairtable` (PyPI) | 3.5.1 | MIT | third party, but the fullest shapes of structure, comments, people and webhooks |

Versions and licences were read in the package files. An official OpenAPI description was not found; the vendor's web page
"Field types and cell values" is the reference for the web API dialect [E].

## 8. Sources

All on 21 December 2026.

**Opened and read (packages, as text, never run):** `airtable` 0.12.2, `@airtable/blocks` 3.0.1, `@airtable/mcp-cli` 0.2.9
and `@airtable/blocks-cli` 3.0.3 from `registry.npmjs.org` (of the last only package data and a word search);
`pyairtable` 3.5.1 from `pypi.org`.

**Seen only as search extracts, the vendor's pages:**

- `https://airtable.com/developers/web/api/` followed by: `oauth-reference`, `scopes`, `authentication`, `rate-limits`, `billing-plans`,
  `changelog`, `field-model`, `get-base-schema`, `list-records`, `get-record`, `list-comments.md`, `get-user-id-scopes`,
  `list-webhooks`, `create-a-webhook`, `model/webhooks-payload`
- `https://airtable.com/developers/web/guides/` followed by: `oauth-integrations`, `personal-access-tokens`, `webhooks-api`
- `https://support.airtable.com/articles/` followed by: `7735693959-managing-api-call-limits-in-airtable`,
  `5189551686-getting-started-with-airtable-views`, `7403739720-creating-and-managing-airtable-bases`,
  `9671148410-airtable-attachment-url-behavior`, `9139007724-attachment-fields-in-airtable`,
  `9412806945-importing-third-party-data-into-airtable`, `7330071120-airtable-formula-field-functions-reference`,
  `2163132802-taking-and-restoring-snapshots-in-airtable`, `4837035377-managing-trash-in-airtable`,
  `3516802427-record-level-revision-history-in-airtable`, `2277136852-airtable-plans-overview`,
  `6811769763-third-party-integrations-via-oauth-overview`, `9934989703-creating-personal-access-tokens`,
  `7002681256-collaboration-export-controls-in-admin-panel`, `5450095623-airtable-base-permissions`,
  `9656884884-settings-airtable-admin-panel`, `3345708696-data-residency-at-airtable`,
  `9701435990-number-based-fields-in-airtable`, `9428033215-url-length-limitations-for-web-api-requests`,
  `9362950318-using-builder-hub-in-airtable`, `8078126534-getting-started-with-airtable-interface-designer`
- `https://support.airtable.com/docs/` followed by: `workspace-settings-page-overview`, `airtable-webhooks-api-overview`
- `https://www.airtable.com/company/` followed by: `developer-terms`, `aup`, `msa`, `tos`; and `https://www.airtable.com/templates`

**Seen only as search extracts, not the vendor:** user posts on `https://community.airtable.com` (iterator expiry
`pagination-returns-422-error-5396`; byte order mark `strange-characters-in-csv-export-file-17172`; `RECORD_ID()` workaround
`export-record-id-for-linked-fields-on-csv-export`; checkbox text `csv-import-extension-merge-update-...-47233`; last-modified filter
`getting-all-records-modified-after-a-date-16587`; deletions `using-api-to-retrieve-deleted-records-15346`), and
`https://convertcsvonline.com/guides/airtable-csv`, `https://exploremydata.com/dashboards/airtable-dashboard` (comma-joined cells).

**Could not be reached:** the vendor's own sites are blocked by this machine's network settings (tested before this note, so not
tried again): `airtable.com`, `www.airtable.com`, `support.airtable.com`, `community.airtable.com`, `api.airtable.com`. None of the
pages listed above as extracts was opened. Pages to open first when a person can: developer terms,
`oauth-reference`, `list-records`, `field-model`, `rate-limits`.
