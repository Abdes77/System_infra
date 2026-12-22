# HubSpot: facts for the importer

Written 21 December 2026 for part 40. Every fact carries a mark:

- **[S]** read at source: HubSpot's own file was opened. "SDK" is the npm package
  `@hubspot/api-client` 14.1.3. "SPEC" is HubSpot's OpenAPI repository, commit `93455bc`.
- **[X]** read at source through a search extract: the search tool returned text from HubSpot's own
  page, the page itself was not opened. Wording and exact strings need a check.
- **[M]** from memory or from a third-party page, not checked.

A mark at the end of a paragraph, table row or bullet covers all of it. Lines that start with
"Advice" are conclusions of this note, not vendor facts.

HubSpot's sites could not be opened from this machine (network policy). Hosts to allow for a full
check: `developers.hubspot.com`, `knowledge.hubspot.com`, `legal.hubspot.com`,
`community.hubspot.com`, `www.hubspot.com`; for a live test also `app.hubspot.com` and
`api.hubapi.com`. No live call and no real export file was used for this note.

**Six things to know first**

1. **Build on the dated API, version `2026-09`.** v4 loses support on 30 March 2027, v1 to v3 in
   September 2027 [X]. The newest SDK still calls v3 and v4 paths only [S], so its paths are the old ones.
2. **An app that is not listed on HubSpot's Marketplace stops at 25 customer accounts** and shows a
   warning at sign-in [X]. Listing needs a review (section 6).
3. **The OpenAPI files are not licensed for outside use** (section 7) [S]. Read facts only; copy or
   generate nothing from them.
4. **The terms allow a competing product, with conditions**: no harm to HubSpot, no training of AI
   on the data, and deletion of the customer's data in some cases (section 6) [X]. The deletion clause
   needs a lawyer's reading, because an import keeps the data.
5. **Search stops at 10,000 results.** The list endpoints do not, but cannot filter by date [S, X].
6. **An export file has no notes, calls, emails or meetings** and its headers can be in Swedish [X].

## 1. Who uses it and what a small company keeps in it

HubSpot is a CRM with sales, marketing and service tools. Many small companies start on the free
plan: two users, 1,000 contacts, 10 custom properties, one pipeline per object type [X].

HubSpot calls a field a *property*, a record type an *object*, and a link between records an
*association* [X].

| Object | What it holds | Note |
| --- | --- | --- |
| Contacts | People | E-mail is the usual identifier; a contact can lack a name [X] |
| Companies | Organisations | Matched by *Company domain name* [M] |
| Deals | Sales, in a pipeline with stages | One or more pipelines [X] |
| Leads | A prospecting record tied to an existing contact | Needs Sales Hub Professional or Enterprise, so most small companies have none [X] |
| Activities (formerly *engagements*) | Calls, emails, meetings, notes, tasks; also *communications* (WhatsApp, LinkedIn, SMS) and postal mail | Each is an object of its own in the API [S] |
| Products, line items, quotes | Price list; lines of a deal or quote; offers | A quote's lines are copies, separate from the deal's lines [X] |
| Tickets | Support cases | No home in our template |
| Segments (formerly *lists*) | Saved groups of records | API paths still say `lists` [S] |
| Users, teams, owners | Staff; an *owner* is a user a record can be assigned to | [S] |

Many small companies have no lead records. They mark a contact instead, with *Lifecycle stage* and
*Lead status* [M].

## 2. Export by hand

### 2.1 Where the customer clicks

- Records (contacts, companies, deals, tickets and so on): open the object's page, open a view that
  shows everything ("All ..."), then the view settings, *Sharing*, *Export* [X]. The place of the
  button has moved over time; older accounts show *Export* above the table [M].
- Choose the file format, a name, and the language of the column headers. Under *Customize*, choose
  **"All properties and associations on records"** and, for CSV, **"All associated records"** [X].
  The default gives only the columns of the view and at most 1,000 associated records a column [X].
- Tasks: CRM, Tasks, open the view, *Export* above the table. CSV by default; the header language
  can be chosen [X].
- Products: CRM, Products, *Export* [X]. Quotes: from the quotes page; old ("legacy") quotes have
  their own page under Revenue, Quotes [X].
- Property definitions: Settings, Properties, *Export all properties*. One spreadsheet with name,
  internal name, type, description, group and options [X]. Advice: ask for this file too. It gives the
  internal names and choice lists that the record export lacks.
- The user needs Super Admin or the Export permission [X, stated for products, quotes and segments].
- A link comes by e-mail and expires after 30 days [X].
- At most 300 exports in 24 hours, three at once [X].

### 2.2 The file

| Question | Answer |
| --- | --- |
| Files | One file per object and per export. No export of the whole account in one go was found [X] |
| Formats | CSV, XLS or XLSX [S, X] |
| Zip | A CSV over 2 MB arrives zipped [X] |
| Split | Several files above 1,000,000 rows (CSV, XLSX) or 65,535 rows (XLS) [X] |
| Columns | XLS stops at 256 and XLSX at 16,384; further columns are dropped. CSV has no limit [X] |
| Order | *Record ID* first, then all properties in alphabetical order, associations last [X] |
| Encoding | UTF-8, probably without a byte order mark [M: community posts]. Detect it |
| Separator | Comma [M]. Detect it |
| Dates | Not found. From memory `YYYY-MM-DD HH:mm` or `YYYY-MM-DD`, in an unstated time zone [M]. Confirm with a real export |
| Numbers | Not found. From memory plain digits with a decimal point and no currency sign [M] |
| Several choices in one cell | Semicolon. Confirmed for import files and for the API; not for export files [X]. Assume `;` and check |
| Several associated records | IDs separated by semicolons [M: community post] |
| File name | Not found. From memory `hubspot-crm-exports-<name>-<date>.csv` [M]. Do not use it as the only fingerprint |

Choice values are labels by default. Whether the dialog can give internal values was not found; the
exports API can (`exportInternalValuesOptions`: `NAMES`, `VALUES`) [S].

### 2.3 Column headers

A header is the property's **label**, not its internal name. A company can rename labels of its own
properties, and some default labels [M].

**Language: chosen per export, not fixed by the account.** The headers of HubSpot's default
properties are translated; the values are not [X]. Swedish is one of the 45 languages of the
exports API (`SV`) [S]. Custom properties keep the label the company wrote [M].

The labels below are those of HubSpot's help pages. They are **not** copied from an export file.
Letter case may differ ("First name" or "First Name"), so compare without case. Confirm with a real export.

| Object | English labels [X] | Swedish labels |
| --- | --- | --- |
| All | `Record ID`, `Create date` | `Post-ID` in one Swedish page, `Record-ID` in another [X]. Accept both |
| Contacts | `First name`, `Last name`, `Email`, `Phone number`, `Mobile phone number`, `Job title`, `Company name`, `Contact owner`, `Lifecycle stage`, `Street address`, `City`, `Postal code`, `Country/Region` | `Förnamn`, `Efternamn`, `E-post`, `Telefonnummer`, `Jobbtitel`, `Företagsnamn`, `Kontaktägare`; `Stängningsdatum` here means "became a customer" [X]. Others not found |
| Companies | `Company name`, `Company domain name`, `Website URL`, `Phone number`, `Industry`, `Number of employees`, `Employee range`, `Annual revenue`, `Street address`, `Street address 2`, `City`, `Postal code`, `Country/Region`, `Description`, `Owner` (from memory `Company owner` [M]) | not found |
| Deals | `Deal name`, `Deal stage`, `Pipeline`, `Amount`, `Close date`, `Deal owner`, `Deal probability`, `Closed lost reason` | `Belopp` for *Amount* [X]; others not found |
| Leads | `Lead Name`, `Lead Owner`, `Lead Pipeline`, `Lead Pipeline Stage`, `Lead Label`, `Lead Type` | not found |
| Tasks | `Task title`, `Due date`; status, priority, type and notes columns not found | not found |
| Products | `Name`, `SKU`, `Unit price`, `Unit cost`, `Billing frequency`, `Product type`; description column not found | not found |
| Line items | `Quantity`, `Unit price`, `Unit discount`, `Net price`, `SKU` | not found |
| Quotes | not found | not found |

Associations come as two columns: the names, and the record IDs. Seen in community posts:
`Associated Company` and `Associated Company IDs` [M]. Labelled associations may add columns such as
one for the primary company [M].

Advice: link files by the ID column, never by name. Without `Record ID` in both files, a later fetch
of changes cannot match either.

Advice: to get the full list of labels in any language, ask the properties endpoint with its
`locale` parameter once from a test account [S], and build the header dictionary from the answer.

### 2.4 What an export leaves out

- Notes, calls, emails and meetings are not in the export of contacts, companies or deals. HubSpot
  points to the export of a single contact, to activity reports, or to the API [X]. The single-contact
  export gives activities in separate files, one contact at a time [X]: no use for a whole company.
- Files and attachments [M]. Expect at best an ID or a link.
- History of a property: a separate export per property, in UTC [X].
- Line items are not an export of their own; they appear as an association of deals and quotes [X].
  Quantity and price per quote line are therefore likely missing [M].
- Pipelines: only the stage names in use, without order or probability [M].
- Custom properties **are** included with "All properties" [X].

Advice: a customer who wants the history moved must use the connection, not files.

## 3. API for reading

### 3.1 Which version

HubSpot moved from numbered versions to dates in 2026 [X].

| Version | State |
| --- | --- |
| `2026-09` | Current, recommended. Generally available since 8 or 9 September 2026 [X] |
| `2026-03`, `2025-09` | Older dated versions, present in SPEC [S] |
| `2027-03-beta` | Next one, in beta [S, X] |
| v4 (associations) | Unsupported from 30 March 2027 [X] |
| v1, v2, v3 | Unsupported from September 2027 [X] |
| OAuth v1 token endpoint | Deprecated on 16 February 2027 [X] |

New versions come every March and September. Each is supported for 18 months from its release [X].
By that rule `2026-09` ends around March 2028. **The connector needs a version change at least every
18 months**; keep the version in one constant. "Unsupported" means no fixes and no promise, not a
certain switch-off [X].

One page still names September 2027 for v4 as well; plan for the earlier date.

The path shape changed: `/crm/v3/objects/contacts` (SDK) became `/crm/objects/2026-09/contacts`
(SPEC) [S]. HubSpot says many answers are the same as in v3, but not all [X].

### 3.2 Signing in

**OAuth 2, authorization code.**

| Item | Value |
| --- | --- |
| Authorize | `https://app.hubspot.com/oauth/authorize` with `client_id`, `redirect_uri`, `scope`, `optional_scope`, `state` [S] |
| Token | `POST https://api.hubapi.com/oauth/2026-09/token`, form encoded; `grant_type` is `authorization_code` or `refresh_token` [S] |
| Check, revoke | `POST /oauth/2026-09/token/introspect`, `POST /oauth/2026-09/token/revoke` [S] |
| Access token | 30 minutes; use `expires_in`, do not fix the number [X] |
| Refresh token | Does not expire today according to a HubSpot blog post [X]. The answer always carries a `refresh_token` [S]: store the one that comes back |
| Account id | `hub_id` in the token answer [S] |
| PKCE | The token endpoint accepts `code_verifier` [S]; the general guides found do not describe PKCE [X]. Test it |
| Who may connect | A Super Admin, or a user with Marketplace access plus the permissions the scopes stand for [X] |

SPEC still names `/oauth/v1/token` in its security block [S]. Trust the dated endpoint, which is also
in SPEC and in the current guide.

`optional_scope`: scopes the account cannot give are dropped silently [X]. Read `scopes` in the token
answer [S] and import only what was granted. A scope in `scope` that the plan lacks blocks the
install [M]. So leads, custom objects and similar must be optional.

**Service key (alternative).** A Super Admin, or a user with Developer tools access, creates a key
with chosen scopes in their own account and gives it to us [X]. No app, no 25-account limit, no
Marketplace review [M]. It was in public beta on the pages found [X]. It replaces *legacy private
apps*, which can no longer be created since 26 October 2026 (28 September for new accounts) [X].
Whether HubSpot accepts service keys as the normal way for an outside product was not found.

### 3.3 Scopes to ask for (read only)

Every object has its own scope. The per-object scopes for calls, emails, meetings, notes and tasks
are newer; older documents say those are covered by the contacts scope.

| Scope | For | Mark |
| --- | --- | --- |
| `oauth` | Account details | [S] |
| `crm.objects.contacts.read` | Contacts; in older files also all activities | [S] |
| `crm.objects.companies.read` | Companies | [S] |
| `crm.objects.deals.read` | Deals | [S] |
| `crm.objects.owners.read` | Owners and their teams | [S] |
| `crm.schemas.contacts.read`, `crm.schemas.companies.read`, `crm.schemas.deals.read` | Property definitions, pipelines | [S] |
| optional `crm.objects.notes.read`, `crm.objects.tasks.read`, `crm.objects.calls.read`, `crm.objects.meetings.read`, `crm.objects.emails.read` | Activities | [S] |
| optional `sales-email-read` | Content of emails; without it the older API blanks it out | [S] name, [X] effect |
| optional `crm.objects.leads.read` | Leads; Sales Hub Professional or higher | [S], [X] |
| optional `crm.objects.products.read`, `crm.objects.line_items.read`, `crm.objects.quotes.read` | Price list, lines, quotes | [S] |
| optional `files.read` | Files. Replaces the broad `files`, which also allows writing | [S] |
| optional `files.ui_hidden.read` | "View hidden files". Attachments may need it; test | [S] |
| optional `settings.users.read`, `settings.users.teams.read` | Users, teams | [S] |
| optional `crm.lists.read` | Segments; `crm.segments.read` is accepted too | [S] |
| optional `crm.object_tags.read` | Definitions of tags | [S] |
| optional `settings.currencies.read` | Currencies and rates | [S] |
| optional `crm.objects.custom.read`, `crm.schemas.custom.read` | Custom objects; higher plans only [M] | [S] |

- New apps must use the narrow scopes since 8 September 2026 [X]. SPEC still lists the old `files` too [S].
- **Conflict.** SPEC holds two sets of files for `2026-09`. One names only
  `crm.objects.contacts.read` for calls, notes, meetings and tasks, and that or `sales-email-read`
  for emails. The other accepts any of about 50 read scopes on every object [S]. That looser list
  cannot be the real rule. Test each scope alone in a test account.
- `crm.objects.communications.read` does **not** exist in SPEC [S]. Communications and postal mail
  are read with the contacts scope in the narrower files [S].
- Never ask for `crm.export`: only a Super Admin can grant it [X], and we do not need it.
- **Sensitive data.** Properties marked sensitive have scopes of their own, for example
  `crm.objects.contacts.sensitive.read.v2` and `crm.objects.contacts.highly_sensitive.read.v2` [S].
  Listed apps must not ask for them [X]; an older guide describes an approval path for partners [X].
  Trust the listing rule. Such values (health data, identity numbers) stay behind. `dataSensitivity`
  on the properties endpoint shows them [S]: tell the customer which fields were not read, if the
  definitions can be read without the scope.

### 3.4 Host, and accounts in the EU

One host for every customer: `https://api.hubapi.com` [S]. Accounts hosted in the EU use the same
authorize address on `app.hubspot.com`; their own screens run on `app-eu1.hubspot.com` [X]. No
separate EU API host is documented in what was found. The gate's fixed-host rule is met.
`GET /account-info/2026-09/details` returns `portalId`, `uiDomain`, `dataHostingLocation`,
`timeZone`, `companyCurrency`, `additionalCurrencies` and `accountType` [S].

Two answers point to **other hosts**: a file's signed URL and an export's result URL [S]. Their host
names were not found. See 3.8.

### 3.5 Endpoints per object

All under `https://api.hubapi.com`, all [S] in SPEC.

| Object | List | Search |
| --- | --- | --- |
| Contacts | `GET /crm/objects/2026-09/contacts` | `POST /crm/objects/2026-09/contacts/search` |
| Companies | `GET /crm/objects/2026-09/companies` | `POST /crm/objects/2026-09/companies/search` |
| Deals | `GET /crm/objects/2026-09/0-3` | `POST /crm/objects/2026-09/0-3/search` |
| Leads | `GET /crm/objects/2026-09/leads` | `POST /crm/objects/2026-09/leads/search` |
| Calls, emails, meetings, notes, tasks, communications, postal mail | `GET /crm/objects/2026-09/calls`, `emails`, `meetings`, `notes`, `tasks`, `communications`, `postal_mail` | the same path plus `/search` |
| Products, line items, quotes | `GET /crm/objects/2026-09/products`, `line_items`, `quotes` | the same path plus `/search` |
| Any object, custom ones too | `GET /crm/objects/2026-09/{objectType}` | `POST /crm/objects/2026-09/{objectType}/search` |
| Owners | `GET /crm/owners/2026-09` | filter `email` |
| Users | `GET /settings/users/2026-09`; working details `GET /crm/objects/2026-09/users` | |
| Teams | `GET /settings/teams/2026-09`; members `GET /settings/teams/2026-09/{teamId}/members` | |
| Properties | `GET /crm/properties/2026-09/{objectType}` | |
| Pipelines | `GET /crm/pipelines/2026-09/{objectType}` | |
| Custom object types | `GET /crm-object-schemas/2026-09/schemas` | |
| Segments | `POST /crm/lists/2026-09/search`; members `GET /crm/lists/2026-09/{listId}/memberships` | |
| Tags | `GET /crm/object-tags/2026-09/{objectTypeId}` | |

`0-3` is the type id of deals. The general path takes `{objectType}`; whether it accepts the word
`deals` in `2026-09` as v3 did should be tested. Batch read:
`POST /crm/objects/2026-09/{objectType}/batch/read` [S], 100 ids a call [X].

**Paging of lists.** `limit` (default 10) and `after`; the next cursor is `paging.next.after` [S].
The maximum is 100: the SDK reads with 100 [S], the documented number was not found [M]. For
owners the default is 100 [S]. Segment search pages by `offset` and `count`, at most 500 [S].

**Always name the properties.** Only a few come back by default [M]. Pass the wanted ones, custom
ones included, in `properties`; unknown names are ignored without an error [S]. With hundreds of
custom properties the address gets too long [M]: list only the ids, then use batch read.

**A record** has `id`, `createdAt`, `updatedAt`, `archived` and `properties`; every property value is
a string or null [S].

### 3.6 Fields that matter

Internal names. Verify each against the properties endpoint of a test account. SPEC does not list
the properties of an object.

| Object | Properties | Mark |
| --- | --- | --- |
| Contacts | `firstname`, `lastname`, `email`, `phone`, `mobilephone`, `company`, `website`, `hs_additional_emails`, `createdate`, `lastmodifieddate` | [X] |
| Contacts, more | `jobtitle`, `address`, `city`, `state`, `zip`, `country`, `lifecyclestage`, `hs_lead_status`, `hubspot_owner_id`, `notes_last_contacted` | [M] |
| Companies | `name`, `domain`, `website`, `phone`, `city`, `state`, `industry`, `numberofemployees`, `hs_lastmodifieddate` | [X] |
| Companies, more | `address`, `address2`, `zip`, `country`, `annualrevenue`, `description`, `hubspot_owner_id` | [M] |
| Deals | `dealname`, `pipeline`, `dealstage`, `amount`, `closedate`, `dealtype`, `description`, `hubspot_owner_id`, `hs_lastmodifieddate` | [X] |
| Deals, more | `deal_currency_code`, `hs_deal_stage_probability`, `closed_lost_reason` | [M] |
| Leads | `hs_lead_name`, `hs_lead_type`, `hs_lead_label`, `hs_pipeline`, `hs_pipeline_stage` | [X] |
| Notes | `hs_timestamp`, `hs_note_body` (up to 65,536 characters), `hubspot_owner_id`, `hs_attachment_ids` | [X] |
| Tasks | `hs_timestamp` (**the due date**), `hs_task_subject`, `hs_task_body`, `hs_task_status`, `hs_task_priority`, `hs_task_type`, `hubspot_owner_id` | [X] |
| Calls | `hs_timestamp`, `hs_call_title`, `hs_call_body`, `hs_call_direction` (`INBOUND`, `OUTBOUND`), `hs_call_duration` (milliseconds), `hs_call_disposition` (an id, not a label), `hs_call_status`, `hs_call_recording_url` | [X] |
| Emails | `hs_timestamp`, `hs_email_subject`, `hs_email_text`, `hs_email_html`, `hs_email_direction` (`EMAIL`, `INCOMING_EMAIL`, `FORWARDED_EMAIL`), `hs_email_status`, `hs_email_headers` | [X] |
| Meetings | `hs_timestamp`, `hs_meeting_title`, `hs_meeting_body`, `hs_internal_meeting_notes`, `hs_meeting_start_time`, `hs_meeting_end_time`, `hs_meeting_location`, `hs_meeting_outcome` | [X] |
| Communications | `hs_timestamp`, `hs_communication_channel_type` (`WHATS_APP`, `LINKEDIN_MESSAGE`, `SMS`; trim it), `hs_communication_body`, `hubspot_owner_id` | [X] |
| Quotes | `hs_title`, `hs_quote_number`, `hs_expiration_date`, `hs_status`, `hs_template_type` | [X] |
| Line items | `name`, `quantity`, `price` (list price of one), `amount` (total after discount), `hs_discount_percentage`, `hs_product_id`, `hs_line_item_currency_code`, `recurringbillingfrequency` | [X] |
| Line items, more | `description`, `hs_sku`, `discount` (an amount per unit), `hs_position_on_quote` | [M] |
| Products | `name`, `description`, `price`, `hs_sku`, `hs_cost_of_goods_sold`, `recurringbillingfrequency` | [M] |

- Note, call, meeting and e-mail bodies can hold HTML [M]. Turn them into plain text.
- Task status is `NOT_STARTED` or `COMPLETED`; the examples also use `WAITING` [X]. Only
  `COMPLETED` is done. Priority is `LOW`, `MEDIUM`, `HIGH` and also `NONE` [X].
- HubSpot removes 44 old properties from the API from 30 March 2027 [X]. The list was not found.

**Custom properties** are read like all others, by name. Their definition has `name`, `label`,
`type`, `fieldType`, `options` (each with `label`, `value`, `hidden`, `displayOrder`),
`calculated`, `hubspotDefined`, `archived` and `dataSensitivity` [S].

| `type` | `fieldType` | Value in an answer |
| --- | --- | --- |
| `string` | `text`, `textarea`, `html`, `phonenumber`, `file` | Text; a file property holds an id [M] |
| `number` | `number` | Digits, at most one decimal point [X] |
| `bool` | `booleancheckbox` | `true` or `false` [M] |
| `enumeration` | `select`, `radio` | One option **value** (not the label) [S] |
| `enumeration` | `checkbox` | Several values, separated by `;` [X] |
| `date` | `date` | A day; ISO 8601 or milliseconds at midnight **UTC** [X]. Never shift it to the local zone |
| `datetime` | `date` | ISO 8601 or milliseconds, UTC [X] |

SPEC gives the values of `type` and `fieldType`; the pairs come from the guide and memory [S, X, M].

### 3.7 Links between records

- `associations` on a list call returns the ids of linked records, a comma-separated list of object
  types [S]. It does not work on batch read [X]. In v3 it may show only the **primary** company of a
  record [X, stated for the v3 associations batch read]; not confirmed for `2026-09`.
- Better: `POST /crm/associations/2026-09/{fromObjectType}/{toObjectType}/batch/read` [S], up to
  1,000 ids a call [X]. Each link has `toObjectId` and `associationTypes` with `category`, `typeId`
  and `label` [S]. Page with the `after` of each record [S].
- For one record: `GET /crm/objects/2026-09/{objectType}/{objectId}/associations/{toObjectType}`,
  500 a page [S].
- Primary company: type 1 for contact to company, 5 for deal to company. Plain link: 279 and 341.
  A deal's line items: 19; a quote's lines: 67; a quote's deal: 64 [S, SDK].

Many links per record are normal. A deal can have several contacts and companies, a note can hang
on a contact, a company and a deal at once. Our template holds one of each (section 5).

### 3.8 Files

- Attachments sit in `hs_attachment_ids` on notes, calls, emails and meetings, ids separated by `;` [X].
- Details: `GET /files/2026-09/files/{fileId}` with `name`, `extension`, `size`, `type`, `access`, `url` [S].
- Content of private files: `GET /files/2026-09/files/{fileId}/signed-url` gives `url` and
  `expiresAt` [S]. The plain `url` of a private file answers 404 [X].
- New: `GET /files/2026-09/files/{fileId}/download`. HubSpot recommends it for `SENSITIVE` files
  only [S]. It is the one way that starts on the fixed API host. SPEC does not describe the answer
  (bytes or a redirect) [S].

Advice: the gate allows fixed hosts only. Test the download endpoint first. If it redirects, or
refuses private files, the hosts of signed URLs must be found and added to the connector.

### 3.9 Asking for changes since a time

**The list endpoints cannot do it**: they have no date filter and no sort [S].

**Search can.** Filter on `hs_lastmodifieddate`; for contacts the property is `lastmodifieddate` [X].

| Limit of search | Value |
| --- | --- |
| Results per query | 10,000 in total; going past it gives error 400 [X] |
| Page | up to 200 [S] |
| Rate | 5 requests a second per account, on its own counter [X] |
| Body | 3,000 characters [X], so many custom property names do not fit |
| Filter groups | 6 [S] |
| Freshness | New and changed records appear after "a few moments" [X] |
| Archived records | Never returned [X] |

Advice for the adapter:

1. First import: use the **list** endpoints. No total limit, and the normal rate.
2. Changes: search with "modified since", sorted by the modified date, ascending. Before 10,000
   results, start a new query from the last date seen. If more than 10,000 records share one instant
   (after a mass import), split further by `hs_object_id`.
3. Overlap each run by some minutes, because search lags. The link table makes repeats harmless.
4. For a small account, a full list every time is simpler: 10,000 contacts are 100 calls, and
   `updatedAt` tells what changed.
5. Deleted records: list with `archived=true` [S]. Merged records: the old id still answers and gives
   the surviving record [X].
6. A new or removed link may not change the modified date [M]. Read the links again at cut-over.

### 3.10 Rate limits

| Kind of access | Per 10 seconds | Per day |
| --- | --- | --- |
| Marketplace OAuth app | 110 per connected account [X] | none stated in what was found [X] |
| Private app, Free and Starter | 100 per app [X] | 250,000 per account, shared by all its apps [X] |
| Private app, Professional | 190 per app [X] | 625,000 [X] |
| Private app, Enterprise | 190 per app [X] | 1,000,000 [X] |
| Service key | as private apps [X] | as private apps [X] |

The SDK's text and the certification page say 100 for OAuth [S, X]; the usage page says 110. Stay
at 9 a second, as the SDK does [S].

Over the limit: status **429** with `policyName` and `message` in the body [S, X].
`TEN_SECONDLY_ROLLING` means wait 10 seconds. Search has the message "You have reached your secondly
limit."; wait 1 second [S]. A daily limit resets at midnight in the time zone set in HubSpot [X].
Headers: `X-HubSpot-RateLimit-Max`, `X-HubSpot-RateLimit-Remaining`,
`X-HubSpot-RateLimit-Interval-Milliseconds`; the daily ones are missing for OAuth [X]. Failed
requests should stay under 5% of the day's calls [X].

Errors have `category`, `message`, `correlationId`, `context` [S]. A missing scope shows as
`MISSING_SCOPES` with `requiredGranularScopes` [X].

### 3.11 Webhooks and the exports API

- Webhooks exist, set per app, plus a "journal" that keeps three days of events [X]; not needed for an import.
- `POST /crm/exports/2026-09/export/async` makes the files of section 2 by API [S]: 30 a day, one
  at a time, link valid five minutes [X], Super Admin needed [X]. Do not use it.

## 4. Settings worth bringing over

| Setting | Read from | Remark |
| --- | --- | --- |
| Pipelines and stages | `GET /crm/pipelines/2026-09/{objectType}` | `label`, `displayOrder`, stages; for deals `metadata.probability`, 0.0 to 1.0 [S] |
| Default stages | the same | Appointment scheduled 20%, Qualified to buy 40%, Presentation scheduled 60%, Decision maker bought-in 80%, Contract sent 90%, Closed won 100%, Closed lost 0% [X] |
| Custom fields | `GET /crm/properties/2026-09/{objectType}` | Take those with `hubspotDefined` false that hold a value somewhere. Skip `calculated` and `hidden` |
| Choice lists | `options` of a property | Keep `value` as key and `label` as text |
| Owners | `GET /crm/owners/2026-09` | `id`, `email`, `firstName`, `lastName`, `teams`, `type` (`PERSON` or `QUEUE`). Ask again with `archived=true` for people who left [S] |
| Users and teams | section 3.5 | An **owner id is not a user id**; an owner has both `id` and `userId` [S]. Records point to the owner id |
| Tags | `GET /crm/object-tags/2026-09/{objectTypeId}` | A HubSpot tag is a **rule with a colour**, set automatically, on objects with pipelines such as deals and tickets [S, X]. Contacts have no free tags; companies use a custom property or segments instead [M] |
| Segments | `POST /crm/lists/2026-09/search` | Name, size, members [S]. Offer the ones the customer picks as contact tags |
| Products | products object | No price list record type in our template (section 5) |
| Currencies, time zone | `GET /account-info/2026-09/details` | [S] |
| Templates, sequences, workflows, reports | not looked into | List by name at most (part 40, section 1) |

## 5. Mapping to the CRM template

Every key and choice below was checked in `templates/crm/objects/*.json` on 21 December 2026.
**(R)** marks a required target field.

### 5.1 Fields

| HubSpot | Goes to | Rule |
| --- | --- | --- |
| Company `name` | `company.name` **(R)** | May be empty: use `domain`, then "Unnamed company" and the id |
| Company `website`, else `domain` | `company.website` | Add `https://` |
| Company `phone` | `company.phone` | |
| (none) | `company.email` | HubSpot companies have no default e-mail property [M] |
| Company `industry` | `company.industry` | About 150 values against 7; see 5.2 |
| Company `numberofemployees` | `company.size` | Number to a range; see 5.2 |
| Company address properties | `company.address` | Join to one text |
| Company `hubspot_owner_id` | `company.owner` | Through the owner's e-mail |
| Contact `firstname` | `contact.first_name` | |
| Contact `lastname` | `contact.last_name` **(R)** | Often empty: use `firstname`, then the part of the e-mail before the @ |
| Contact `email` | `contact.email` | Further addresses are in `hs_additional_emails`; one fits |
| Contact `phone`, else `mobilephone` | `contact.phone` | One fits |
| Contact `jobtitle` | `contact.job_title` | |
| Primary company | `contact.company` | If none is primary, the first. The text property `company` is not a link |
| Contact `hubspot_owner_id` | `contact.owner` | |
| Contact `notes_last_contacted` | `contact.last_contacted` | |
| Segments the customer picks, or `lifecyclestage` `customer` | `contact.tags` | See 5.2 |
| Deal `dealname` | `deal.name` **(R)** | |
| Deal `dealstage` with `pipeline` | `deal.stage` **(R)** | See 5.2. Several pipelines: part 40, M10 |
| Deal `amount`, `deal_currency_code` | `deal.amount` | To minor units. No currency on the deal: the company currency of the account |
| Deal `closedate` | `deal.expected_close` | Has a time; take the day in the account's time zone |
| Deal `hs_deal_stage_probability` | `deal.probability` | HubSpot uses 0 to 1. The template says only "number": settle the scale |
| Deal `description` | `deal.description` | |
| Primary company, first contact | `deal.company`, `deal.contact` | |
| Deal `hubspot_owner_id` | `deal.owner` | |
| Lead `hs_lead_name` | `lead.name` **(R)** | |
| E-mail and phone of the lead's contact | `lead.email`, `lead.phone` | A HubSpot lead has none of its own [M] |
| Lead owner | `lead.assignee` | |
| Call, meeting, e-mail | `interaction.kind` = `call`, `meeting`, `email` | |
| Title or subject | `interaction.subject` **(R)** | Often empty: use the kind and the date |
| `hs_meeting_start_time`, else `hs_timestamp` | `interaction.happened_at` **(R)** | Always present: `hs_timestamp` is required in HubSpot [X] |
| `hs_meeting_end_time`; call: start plus duration | `interaction.ends_at` | |
| Call direction; e-mail direction | `interaction.direction` | `INBOUND` and `INCOMING_EMAIL`: `inbound`. `OUTBOUND` and `EMAIL`: `outbound`. `FORWARDED_EMAIL`: leave empty |
| Body | `interaction.body` | Add internal meeting notes, outcome and recording link as lines |
| Links | `interaction.company`, `.contact`, `.deal` | One each |
| Note `hs_note_body` | `note.body` **(R)** | Empty when the note is only an attachment: use the file name |
| Note `hubspot_owner_id` | `note.author` | |
| Links of a note | `note.company`, `.contact`, `.deal` | One each |
| Task `hs_task_subject` | `task.title` **(R)** | Else the start of `hs_task_body` |
| Task `hs_timestamp` | `task.due` | A date; the time of day is lost |
| Task `hs_task_status` | `task.done` | `COMPLETED` is true |
| Task `hs_task_priority` | `task.priority` | `LOW`, `MEDIUM`, `HIGH` to `low`, `medium`, `high`; `NONE` empty |
| Task owner; links | `task.assignee`; `task.deal`, `task.contact` | No company link on a task |
| Quote `hs_quote_number` | `quote.number` | Our field numbers itself. Whether an import may set it must be decided |
| Quote `hs_status` | `quote.status` | See 5.2 |
| Quote create date | `quote.issued_on` | Set it: the default is today |
| Quote `hs_expiration_date` | `quote.valid_until` | Set it: the default is one month from now |
| Quote `hs_title` and comments | `quote.notes` | No title field |
| Links of a quote | `quote.deal`, `quote.company`, `quote.contact` | |
| Line item `name` | `quote_line.product` **(R)** | |
| Its quote | `quote_line.quote` **(R)** | Only lines linked to a quote |
| `quantity` | `quote_line.quantity` **(R)** | Empty: 1 |
| `price` | `quote_line.unit_price` **(R)** | Empty: 0, and report it |
| `hs_discount_percentage` | `quote_line.discount_pct` | A discount given as an amount per unit: work out the percentage |
| `description`, position | `quote_line.description`, `quote_line.position` | |

`quote.total` and `quote_line.amount` are computed and must not be written. Compare them with
HubSpot's `amount` in the report: taxes, fees and quote-wide discounts make them differ.

### 5.2 Choices that do not match

| Target | Our options | HubSpot | Proposal |
| --- | --- | --- | --- |
| `deal.stage` | `lead`, `qualified`, `proposal`, `negotiation`, `won`, `lost` | Each company's own stages | Better to bring their stages over (M10). If not, default set: Appointment scheduled `lead`; Qualified to buy `qualified`; Presentation scheduled `proposal`; Decision maker bought-in and Contract sent `negotiation`; Closed won `won`; Closed lost `lost`. Own stages: probability 1 is `won`, 0 is `lost` (check: a stage at 0% need not be lost), the rest the person decides |
| `company.industry` | `technology`, `finance`, `healthcare`, `retail`, `manufacturing`, `education`, `other` | About 150 [X] | A value map; the rest `other`, or add their values |
| `company.size` | `s1_10`, `s11_50`, `s51_250`, `s251_1000`, `s1000_plus` | A number, or a range | By number. HubSpot's own ranges may cross our borders [M]: prefer the number |
| `contact.tags` | `customer`, `partner`, `vip`, `newsletter`, `cold` | No tags | `lifecyclestage` `customer` to `customer`; others need new options |
| `quote.status` | `draft`, `sent`, `accepted`, `declined`, `expired` | `DRAFT`, `PENDING_APPROVAL`, `REJECTED`, `APPROVAL_NOT_NEEDED` found [X], plus probably `APPROVED` [M]; no full list found | First three `draft` (`REJECTED` is an inner approval, **not** a customer's no). Published: `sent`, or `expired` when the date has passed. `accepted` only from a signed or paid sign, property not found |
| `interaction.kind` | `call`, `meeting`, `email` | Also WhatsApp, LinkedIn, SMS, postal mail | No option fits. Import as a note with the channel in the first line, or add options |
| `lead.channels`, `lead.last_channel` | `email`, `whatsapp`, `messenger`, `instagram`, `widget`, `test` | Nothing alike | Leave empty |

### 5.3 What has no home

- Products and price lists: there is no product record type. Offer a new type or leave out.
- Line items on a **deal** without a quote. Tickets, custom objects, invoices, orders, subscriptions.
- The lead's stage, label and type, and its links: `lead` has no reference to a contact or company.
  Our `lead` is made for incoming messages. Advice: offer HubSpot leads as deals in stage `lead`, or
  only as contacts, before using `lead`.
- Second and further links (contacts of a deal, records of a note), association labels, second
  e-mail and phone. Advice: put them in the text, never drop them silently.
- Who made a call or wrote an e-mail: `interaction` has no user field.
- Task notes and type: `task` has no body.
- Lifecycle stage and lead status: suggest one choice field each on `contact`.
- Reason a deal was lost, parent companies, consent and subscription state. **Consent matters by
  law**: tell the customer that marketing opt-outs are not moved by this mapping.

## 6. What the platform's owner must do before a live test

1. **Create a free developer account** and an app in the *developer platform* with HubSpot's
   command line tool, project version `2026.09`, sign-in type `oauth`, distribution "marketplace" [X].
   Client id and secret are on the app's Auth tab [X]. The account is free [X]. Do not create a legacy app: they
   lose support in September 2027 and are refused for new listings since 2 November 2026 [X].
2. **Verify the domain** of the app. Without it the sign-in page carries an extra warning [X].
3. **Use a developer test account.** Up to 10 per account, with a trial of the highest plan and
   sample contacts, companies and deals [X]. It ends after 90 days without API calls and can be
   renewed [X]. Notes, calls, tasks, quotes and files must probably be added by hand [M]. Also make
   one *configurable* test account on the free level [X] to see what is missing there.
4. **Decide the way to market:**

| Way | Accounts | Price in effort |
| --- | --- | --- |
| Marketplace OAuth app, not listed | 25, test accounts not counted; no exceptions [X] | None; sign-in shows "unverified" [X]; a community post says the customer must accept the risk [M] |
| The same, listed | No limit [X] | Review, below |
| Private OAuth app | 10 named accounts [X] | None; for pilots |
| Service key made by the customer | No limit found [M] | The customer creates and pastes a key |
| Export files | No limit | No activities, no links to files |

5. **Listing** needs: at least three accounts that are not ours with activity in the last 30 days;
   OAuth only; no scope that is not used; no sensitive scopes; a public setup guide; a supported
   version [X]. First answer within 10 business days, the whole process within about 60 days [X]. A fee
   was not found, nor clearly excluded. *Certification* is a later, voluntary step (60 accounts, six months listed) [X].

Advice: start with files and the unlisted app for the first customers, and apply for the listing as
soon as three real customers are connected. The 25 accounts are used up by imports, so ask customers
to disconnect after cut-over. Whether that frees a place was not found.

**Terms** (Developer Terms and Developer Policy, seen in extracts only) [X]:

- A product may rebuild or replace HubSpot functions as long as this does no harm to HubSpot, its
  customers or partners. Both sides may build competing products. No clause against moving customers away, and
  no ban on one-time migration, was found. "Harm" is wide, and HubSpot can end access with or
  without notice. Files remain the fallback.
- Customer data belongs to the customer.
- Data may be stored only for reasonable, lawful periods needed to provide the service, and must be
  deleted when the customer stops using the service or asks. **An imported record that the customer
  now keeps in our product seems within this, but the wording needs a legal check.** Raw staged rows
  must go on time (part 40: 30 days).
- Data from the API must not be used to train or improve AI models, except for one customer's own
  benefit with its express permission. Asking a model for a mapping is not training [M]; the evaluation
  cases and learned profiles must hold no customer data.
- No going around rate limits.

## 7. Official SDK and OpenAPI description

| | SDK | OpenAPI files |
| --- | --- | --- |
| Name, place | `@hubspot/api-client`, npm | GitHub, `HubSpot/hubspot-public-api-spec-collection`, folder `PublicApiSpecs` |
| Version | 14.1.3, the latest; npm entry changed 24 November 2026 | Commit `93455bc`, 21 December 2026 |
| Licence | `package.json` says ISC; its `LICENSE` file and README say Apache 2.0. Both are allowed here | **None for us.** The README says the files are proprietary, not licensed for external use, and meant for HubSpot's own Postman work |
| Covers | v3 and v4 paths only; no dated version | v1 to v4, `2025-09` to `2027-03-beta` |
| Use | Shapes of answers may be read and, with a `THIRD_PARTY.md` row, copied | Facts only. No copied schema, no generated types, no file in our repository or tests |

All [S]. Advice: write the `2026-09` types by hand from HubSpot's public reference pages, once the
documentation host is reachable. Record the SDK as Apache-2.0 (the full text is in the package).

## 8. Sources

All on 21 December 2026.

**Opened [S].**

- `/home/user/hubspot/hubspot-public-api-spec-collection` (commit `93455bc`): `README.md`; in
  `PublicApiSpecs`, the `2026-09` files of CRM (Associations, Associations Schema, Calls,
  Communications, Companies, Contacts, Crm Owners, Deals, Emails, Exports, Leads, Line Items, Lists,
  Meetings, Notes, Object Tags, Objects, Pipelines, Postal Mail, Products, Properties, Quotes,
  Schemas, Tasks, Users), Auth, Files, Settings (Multicurrency, Teams, User Provisioning), Account.
- npm package `@hubspot/api-client` 14.1.3: `package.json`, `LICENSE`, `README.md`,
  `lib/src` (constants, retry, OAuth address, association types), paths in `lib/codegen`.
- `templates/crm/objects/*.json` of this repository.

**Search extracts [X].** Under `developers.hubspot.com`:

- `/changelog/`: `introducing-date-based-api-versioning`,
  `legacy-apis-and-legacy-apps-whats-going-unsupported-and-when`,
  `deprecating-support-for-hubspot-v4-apis`, `new-marketplace-distribution-app-install-limits`,
  `legacy-private-app-creation-sunset`, `service-keys`, `fall-2026-spotlight`,
  `app-listing-and-app-certification-requirement-updates-for-may-2026`,
  `remove-sunset-crm-object-properties-from-the-api`,
  `our-ecosystem-vision-for-the-agent-era-updated-developer-terms`,
  `new-permission-requirements-for-installing-public-apps`,
  `announcement-new-scope-required-to-get-the-content-of-email-engagements`,
  `bug-fix-batch-read-limit-for-hubspot-associations-api`, `increasing-our-api-limits`.
- `/docs/developer-tooling/platform/`: `versioning`, `usage-guidelines`.
- `/docs/getting-started/account-types`; `/docs/developer-tooling/local-development/configurable-test-accounts`.
- `/docs/apps/developer-platform/`: `build-apps/manage-apps-in-hubspot`, `build-apps/create-an-app`,
  `build-apps/app-configuration`, `build-apps/authentication/scopes`,
  `build-apps/authentication/account-service-keys`,
  `build-apps/migrate-an-app/update-your-app-to-granular-scopes`,
  `list-apps/listing-your-app/app-marketplace-listing-requirements`,
  `list-apps/apply-for-certification/certification-requirements`.
- `/docs/api-reference/latest/`: `authentication/manage-oauth-tokens`, `crm/search-the-crm`,
  `crm/using-object-apis`, `crm/properties/guide`, `crm/exports/guide`,
  `crm/associations/associate-records/guide`, `crm/objects/object-tags/guide`, `files/guide`, and
  the guides of calls, notes, tasks, meetings, communications, leads, quotes and line items.
- `/docs/api-reference/legacy/migration-guide`; `/docs/api/scopes`; `/sensitive-data` (old);
  `/blog/build-with-confidence-app-governance`; `/blog/oauth-token-management-hubspot-integrations`.

Under `knowledge.hubspot.com`: `/import-and-export/export-records`, `/import-and-export/export-contact-data`,
`/import-and-export/set-up-your-import-file`, `/tasks/export-tasks`,
`/account-management/export-your-content-and-data`,
`/account-management/migrate-your-account-data-to-another-regional-data-center`,
`/properties/organize-and-export-properties`, `/products/create-and-manage-products`,
`/quotes/manage-quotes`, `/object-settings/set-up-and-customize-pipelines`,
`/integrations/manage-access-to-apps`, the default properties pages of contacts, companies, deals,
leads, activities, products and line items; Swedish: `/sv/properties/hubspots-default-contact-properties`,
`/sv/customer-success/use-the-customer-success-workspace`, `/sv/properties/stage-calculated-properties`.

Under `legal.hubspot.com`: `/hs-developer-terms`, `/hubspot-developer-policy`,
`/hubspot-product-and-services-catalog/free-tools`.

**Third-party posts, not checked [M]:** threads on `community.hubspot.com` about association columns,
encoding of exports, and the warning for unverified apps.
