# Pipedrive: notes for the importer

For the builders of part 40 (`docs/design/part-40.md`): what Pipedrive holds, how it comes out by
file and by API, and where it lands in the CRM template. Written 21 December 2026.

**Marks.** Every fact carries one:

- **[S]** read at source: the file of Pipedrive's own SDK package was opened (npm `pipedrive` 43.0.2).
- **[X]** read through a search extract of Pipedrive's own page; the page itself was not opened.
  The extract is a summary, so wording and exact strings need a check.
- **[M]** from memory or from a third-party page (named as such), not checked.
- **[T]** read in our own repository (template files, part 40).

A mark at the end of a paragraph, bullet or table row covers all of it. "Advice" marks our own
conclusion, not a vendor fact.

**Not reachable.** Pipedrive's sites are blocked by the network rules of the machine this was
written on. Hosts to allow for a second check: `developers.pipedrive.com`, `pipedrive.readme.io`,
`support.pipedrive.com`, `devcommunity.pipedrive.com`, `www.pipedrive.com`. For the live test also
`oauth.pipedrive.com`, `api.pipedrive.com` and the test company's own `<company>.pipedrive.com`.

## Read this first: what changes the plan

1. **The terms forbid use by competitors.** Section 4 of the Terms of Service says a direct
   competitor of Pipedrive may not access the service. It also forbids use to develop, provide or
   use a competing product. The Developer Agreement applies these limits to apps too. [X] A CRM that
   registers an app at Pipedrive is close to that line. The owner should get this read by a lawyer
   before an app is registered (section 6).
2. **The API host differs per customer.** The token answer names it (`api_domain`). [S] This is the
   case that decision M9 of part 40 puts in the last wave, while Pipedrive is in the first. [T]
   See "Host" in section 3.
3. **Version 2 for most objects, version 1 for the rest.** The old version 1 lists for deals,
   persons, organizations, activities, products, pipelines and stages are out of support since
   1 August 2026. [X] Leads, notes, files, users and mail exist only in version 1. [S]
4. **The export's column headers are not confirmed.** Only third-party pages show them. One real
   export must be read before a file profile is written (section 2).

## 1. Who uses it and what a small company keeps in it

Pipedrive is a sales CRM for small and medium companies, sold per seat. The plans are Lite, Growth,
Premium and Ultimate. [X] Older accounts may still use the old names (Essential to Enterprise). [X]

| Pipedrive's word | What it is | Mark |
| --- | --- | --- |
| Organization | A company | [S] |
| Person | A contact; belongs to at most one organization; several e-mail addresses and phone numbers | [S] |
| Deal | A sale, in one stage of one pipeline; status open, won or lost; may be archived | [S] |
| Lead | An unqualified sale in the "Leads Inbox", outside the pipelines; linked to a person or an organization; can be converted to a deal | [S], name of the inbox [X] |
| Activity | Something planned or done, with a type. The standard types are call, meeting, task, deadline, email and lunch; a company can add its own | [X] |
| Note | Formatted text on a deal, person, organization, lead, project or task | [S] |
| Product | A catalog item with a price per currency; attached to deals as lines | [S], prices [X] |
| File | An attachment on a deal, person, organization, activity, product, lead or project | [S] |
| Mail | Messages of a synced mailbox, linked to a deal, person or organization | [S] |
| Project, task | An add-on module for work after the sale; its "task" is not an activity | [S], add-on [M] |
| Smart Docs | Quotes and proposals as documents; part of Premium and Ultimate, extra on Lite and Growth | [X] |

## 2. Export by hand

### Where to click

Two ways, with different rights:

| Way | Clicks | Who may | What comes out |
| --- | --- | --- | --- |
| **Export data page** (best for moving) | Tools and apps > Export data; choose a type and its options; choose "Excel" or "CSV"; Export; then download under "Generated exports" with the cloud icon | By type: only global admins | One file per type: leads, deals, organizations, people, products, activities, projects, notes, files |
| **List view** | Open the list of deals, leads, projects, contacts or organizations; set a filter; choose columns with the gear icon; "..." > Export filter results | Anyone with the permission "Export data from list views"; only what that person can see | Only the filtered rows and the shown columns. A deals list can mix deal, person and organization columns |

All of the table: [X].

- Leads and the full deals list can be exported as not archived, archived or all. The customer must
  pick **all**. [X]
- Activities can be limited by date (done, due, added, last updated). [X]
- Notes come as HTML or as plain text. [X] Advice: ask for HTML, it keeps lists and links.
- A finished export stays available for 28 days. Third-party page, not checked. [M]
- Some third-party guides describe a full ZIP of CSV files under "Data backups" on higher plans.
  Pipedrive's own pages showed no such option. Trust Pipedrive's pages: one file per type. [M]

### The files

| Question | Answer |
| --- | --- |
| Formats | CSV or Excel `.xlsx` [X] |
| File names | not found |
| Encoding, byte-order mark, separator | not found. One Pipedrive page describes its CSV as separated by commas [X]. Detect it, do not assume |
| Date, time zone and number form | not found. Each user has a "Date/number format" setting [X]; whether exports follow it is unknown. Detect it per column and ask when unclear |
| Rows per file | not found. (Import into Pipedrive allows 200,000 rows and 50 MB [X]; that is not the export limit) |

### Column headers

**No page of Pipedrive's own that lists the export headers was found.** What third-party pages say:

- Each header is `<Object> - <Field>`: the object's name, a space, a hyphen, a space, the field. The
  reason is that one row can hold fields of a deal, its organization and its person. [M]
- The columns depend on what was chosen in the list view. There is no fixed set. [M]

Headers seen on third-party pages, English, **all [M], each to be confirmed with a real export**:

| Export | Headers seen |
| --- | --- |
| Deals | `Deal - ID`, `Deal - Title`, `Deal - Value`, `Deal - Currency`, `Deal - Pipeline`, `Deal - Stage`, `Deal - Status`, `Deal - Owner`, `Deal - Add time`, `Deal - Won time`, `Deal - Expected close date`, `Deal - Source Channel`, `Organization - Name`, `Person - Name` |
| People | `Person - Name`, `Person - Email`, `Person - Phone`, `Person - Organization`, `Person - Label` |
| Organizations | `Organization - Name`; other headers not found |
| Leads, activities, notes, products, files | not found |

Two points where the memory of real exports differs from the pages above. Look for both: "Add time"
may be shown as "Deal created", and e-mail and phone may be split by kind, for example
`Person - Email - Work`. [M]

**Custom fields.** Pipedrive says exports of deals include default, custom and system fields. [X]
One third-party guide says the header is then an internal id, not the field's name. That conflicts
with the pattern above and with Pipedrive's advice to export, change and import again by column name.
Expect the name, accept both, and check. [M]

**Language.** Each user picks an interface language, and other users are not affected. [X] Swedish
is in the language list of Pipedrive's own website [X]; that it is offered inside the app is
likely but was not confirmed. Whether headers follow the language: **not found**. No Swedish header
was found, so none is listed here.

Advice for the reader of files:

- Match in two steps: split at the first ` - `, look up the object word, then the field word.
- Do not demand a full header row as the fingerprint. Two or more columns with a known object word
  before ` - ` are enough.
- Ask the customer to set the interface to English for the export. One export in English and one in
  Swedish from the test account settles the question.
- Ask for the `ID` columns. Without them, rows can be linked only by name.

### What an export leaves out

- Activities, notes and files linked to deals and contacts are not in the deal and contact files;
  each is its own export. [X]
- Lines of deals: products can be exported as the catalog or as products linked to deals. [X]
- Not offered in the list of types: mail messages, change history, users, pipelines and stages as
  settings, field definitions with their options, Smart Docs, automations. [X] Stages, options and
  owners that no exported row uses are therefore lost in the file way.
- What the "files" export holds (the files themselves, or a list with links): not found.

## 3. API for reading

### Sign-in

| Point | Value | Mark |
| --- | --- | --- |
| Way | OAuth 2, authorization code. PKCE with S256 is supported | [S] |
| Authorize | `https://oauth.pipedrive.com/oauth/authorize` with `client_id`, `redirect_uri`, `response_type=code`, `state`, `code_challenge`, `code_challenge_method` | [S] |
| Token and refresh | `POST https://oauth.pipedrive.com/oauth/token`, form body, client id and secret in a Basic header | [S] |
| Revoke | `POST https://oauth.pipedrive.com/oauth/revoke` with `token` and `token_type_hint`. Revoking the refresh token marks the app as uninstalled | [S] |
| Code | valid 5 minutes | [X] |
| Access token | about 1 hour. Pages show 3599 and 3600 seconds; use `expires_in` | [X] |
| Refresh token | dies after 60 days without use; each use gives 60 new days. The guide says the same refresh token comes back; another page speaks of an "already exchanged" one. Always store what the answer holds | [X] |
| Token answer | `access_token`, `refresh_token`, `expires_in`, `scope`, `api_domain` | [S] |
| Other way | a personal API token of a user; it has all rights of that user, also writing | [S] exists, rights [M] |

- **Scopes are set on the app** in the Developer Hub, and a user accepts all or none. [X] The SDK
  sends no `scope` in the authorize address. [S] Our sign-in sends one. [T] Check live that
  Pipedrive ignores or accepts it.
- **Sign-in is per user, not per company.** [X] The import sees only what that user may see. Advice:
  tell the customer that a global admin must connect, and check it with `GET /users/me`.
- An ordinary user needs the permission "Install apps". [X]
- Advice: use OAuth. The personal token cannot be limited to reading.

### Read-only scopes to ask for

| Scope | Needed for | Mark |
| --- | --- | --- |
| `base` | always on; own user, user settings, currencies | [S], "always on" [X] |
| `deals:read` | deals, pipelines, stages, deal fields, lines of deals, notes, files, filters | [S] |
| `contacts:read` | persons, organizations, their fields, notes, files | [S] |
| `activities:read` | activities, activity types, activity fields (version 1), files | [S] |
| `leads:read` | leads, archived leads, lead labels, lead sources, lead fields | [S] |
| `products:read` | products, product fields | [S] |
| `users:read` | users, teams | [S] |
| `mail:read` | only if mail is imported; ask for it separately | [S] |
| `recents:read` | `/recents`, change history; not needed for a first import | [S] |

There are also `projects:read`, `goals:read` and `search:read`; not needed. [S] Never ask for
`admin`: it lets an app change settings and needs an admin to install. [X]

**Trap:** in version 2, `GET /activityFields` accepts only `admin`. Version 1's
`GET /activityFields` accepts `activities:read`. Use version 1 for this one. [S]

### Host

- Base address of an account: `{api_domain}/api/v2` and `{api_domain}/api/v1`. [S] `api_domain`
  holds the company's own domain, in the form `https://<company>.pipedrive.com`. [X]
- It is therefore **not the same for every customer**. It comes with each token answer and can
  change, so store it anew at each refresh. [X]
- A common host, `https://api.pipedrive.com`, also exists. The SDK starts with it before a token is
  there. [S] Forum answers say both work and that the company's own is preferred. [X]
- Our own rule today: a connector with OAuth must have fixed hosts (`docs/HOWTO.md`). [T]
- Advice: two choices for TIMPV1. (a) Bring the gate rule of M9 forward: one label under
  `pipedrive.com`, taken from `api_domain` only. This is the vendor's documented way. (b) Use
  `api.pipedrive.com` as the one fixed host, once a live test with an OAuth token shows it works.
  Prefer (a).

### Paging, in general

| Version | Way | Size |
| --- | --- | --- |
| 2 | `cursor`; the answer has `additional_data.next_cursor`, null at the end | `limit`, 100 if left out, at most 500 [S] |
| 1, most lists | `start` and `limit`; the answer has `additional_data.pagination.more_items_in_collection` and `next_start` | default 100, at most 500 [X]; files at most 100 [S] |

The rows are in `data`. For leads the SDK describes the paging values directly under
`additional_data`, without `pagination`. [S] Accept both.

### The lists

Address is relative to the base; "v2" and "v1" say which. All rows [S] unless marked.

| Object | List | Changes since | Fields that matter |
| --- | --- | --- | --- |
| Organizations | v2 `GET /organizations` | `updated_since`, `updated_until` | `id`, `name`, `owner_id`, `address` (object: `value`, `route`, `street_number`, `postal_code`, `locality`, `country` and others), `website`, `linkedin`, `industry` (number), `annual_revenue`, `employee_count`, `label_ids`, `custom_fields`, `add_time`, `update_time`, `is_deleted` |
| Persons | v2 `GET /persons` | same | `id`, `name`, `first_name`, `last_name`, `org_id`, `owner_id`, `emails` and `phones` (each: `value`, `primary`, `label`), `label_ids`, `custom_fields`, `add_time`, `update_time`; and `job_title`, `birthday`, `postal_address`, `notes`, only if contact sync is on |
| Deals | v2 `GET /deals` (not archived) and v2 `GET /deals/archived` | same, on both | `id`, `title`, `value`, `currency`, `status`, `pipeline_id`, `stage_id`, `person_id`, `org_id`, `owner_id`, `probability`, `expected_close_date`, `won_time`, `lost_time`, `lost_reason`, `close_time`, `label_ids`, `origin`, `channel`, `custom_fields`, `is_archived`; `source_lead_id` with `include_fields` |
| Lines of deals | v2 `GET /deals/products` with `deal_ids` (at most 100 ids) | none; read again for changed deals | `id`, `deal_id`, `product_id`, `name`, `quantity`, `item_price`, `currency`, `discount`, `discount_type` (`percentage`, `amount`), `tax`, `tax_method`, `sum`, `comments`, `order_nr`, `billing_frequency` |
| Leads | v1 `GET /leads` and v1 `GET /leads/archived` | `updated_since` on `/leads` only | `id` (text, not a number), `title`, `person_id`, `organization_id`, `owner_id`, `value` (`amount`, `currency`), `expected_close_date`, `label_ids` (texts), `source_name`, `is_archived`, `archive_reason`, `deal_id`, `add_time`, `update_time`. Converted leads are left out unless `converted=true` |
| Activities | v2 `GET /activities` | `updated_since`, `updated_until` | `id`, `subject`, `type`, `owner_id`, `due_date`, `due_time`, `duration`, `done`, `marked_as_done_time`, `note`, `public_description`, `priority`, `deal_id`, `person_id`, `org_id`, `lead_id`, `project_id`, `participants`, `location`, `custom_fields` |
| Notes | v1 `GET /notes` | `updated_since` | `id`, `content` (HTML), `user_id`, `deal_id`, `person_id`, `org_id`, `lead_id`, `project_id`, `task_id`, `add_time`, `update_time`, `active_flag` |
| Files | v1 `GET /files`; the bytes: v1 `GET /files/{id}/download` | none; sort by `update_time` and stop at the last seen | `id`, `file_name`, `name`, `file_size`, `deal_id`, `person_id`, `org_id`, `activity_id`, `lead_id`, `product_id`, `mail_message_id`, `inline_flag`, `remote_location`, `active_flag` |
| Products | v2 `GET /products` | `updated_since` | `id`, `name`, `code`, `description`, `unit`, `tax`, `category`, `prices` (`price`, `cost`, `currency`), `custom_fields` |
| Users | v1 `GET /users` (no paging) | none | `id`, `name`, `email`, `active_flag`, `is_deleted`, `role_id`, `timezone_name`, `default_currency`, `locale` |
| Teams | v1 `GET /legacyTeams` | none | `id`, `name`, `manager_id`, `users` |
| Pipelines, stages | v2 `GET /pipelines`, v2 `GET /stages` | none | pipeline: `id`, `name`, `order_nr`, `is_deal_probability_enabled`; stage: `id`, `name`, `pipeline_id`, `order_nr`, `deal_probability` |
| Mail | v1 `GET /deals/{id}/mailMessages`, same under `/persons/{id}` and `/organizations/{id}`; `include_body=1` | none | `subject`, `from`, `to`, `message_time`, `body`, `snippet`, `sent_flag`, `draft_flag`, `mail_thread_id` |
| The account | v1 `GET /users/me`, v1 `GET /currencies` | none | `company_id`, `company_name`, `company_domain`, `company_country`, `language`; currency: `code`, `decimal_points`, `is_custom_flag` |

### Dates and changes

- Form of `updated_since`: RFC 3339 without parts of a second, for example `2026-03-04T05:06:07Z`. [S]
- Version 2 answers use RFC 3339; version 1 files use `YYYY-MM-DD HH:MM:SS`. [X] for the first,
  [S] for the second. Times are UTC, also an activity's `due_time`. [X]
- `/recents` (version 1) lists changes of activities, deals, files, notes, persons, organizations,
  products, users and others since `since_timestamp` (`YYYY-MM-DD HH:MM:SS`, UTC). Leads are not in
  its list. [S] Advice: use `updated_since` per object; it needs no extra scope.
- Deleted deals can be asked for with `status=deleted`, up to 30 days back. [S] For persons,
  organizations and activities no such filter exists in version 2. [S] `/recents` may show them;
  check live.
- Archived deals and leads are missing from the normal lists since 15 July 2025. [X] Always read
  the archived list too.

### Custom fields, options and labels

- Definitions: v2 `GET /dealFields`, `/personFields`, `/organizationFields`, `/productFields`,
  `/dealProductFields`; v1 `/activityFields` and `/leadFields`. [S]
- A definition has `field_name`, `field_code`, `field_type`, `is_custom_field`, `options`
  (`id`, `label`, `color`) and `subfields`. The code of a custom field is a random text of 40
  characters, different in every account. Standard fields have readable codes. [S] Version 1 names
  them `key` and `edit_flag` instead of `field_code` and `is_custom_field`. [X]
- **Values in version 2** are in one object `custom_fields`, keyed by that code. [S] A money value
  holds its amount and currency together there. An address is an object. [X] The exact form of time,
  date range and time range values was not found; look at `subfields` and a live answer.
- **Values in version 1** (leads) are at the top level of the record, with separate keys for the
  parts. [X] Leads have no custom fields of their own; they use those of deals. A lead's empty
  field is left out of the answer. [S] The SDK's lead type does not list them: read the unknown
  keys that match a deal field's code. [S]
- **Choices** come as option ids. With `include_option_labels=true`, version 2 lists for deals,
  persons, organizations and activities give `{ id, label }` instead. [S] Advice: keep the ids and
  translate with the definitions, since ids stay when somebody renames a label.
- `custom_fields` in the request limits the answer to at most 15 fields. Leave it out: then all
  come. [S]
- Field types: `varchar`, `varchar_auto`, `text`, `double`, `monetary`, `enum` (one choice), `set`
  (several), `user`, `org`, `people`, `phone`, `time`, `timerange`, `date`, `daterange`, `address`,
  and system types such as `int`, `boolean`, `status`, `stage`, `visible_to`. [S]
- **Labels** of deals, persons and organizations are options of a field and have number ids
  (`label_ids`, or with names through `include_labels=true`). [S] **Lead labels** are a list of
  their own with text ids: v1 `GET /leadLabels`, with `name` and `color`. [S] The two sets do not
  share ids, even when the names are the same.

### How records link

person `org_id` → organization; deal `org_id`, `person_id` → organization, person; lead
`organization_id`, `person_id`; activity `deal_id`, `lead_id`, `person_id`, `org_id`, plus
`participants` (`person_id`, `primary`); note and file by the same kinds of id; line `deal_id`,
`product_id`; stage `pipeline_id`; every `owner_id` and `user_id` → user. [S] More people on one
deal: v1 `GET /deals/{id}/participants`, one call per deal. [S] A converted lead names its deal in
`deal_id`; import only one of the two. [S]

Version 2 no longer sends the linked records along, only their ids. [X]

### Files

- One request per file. The answer reportedly leads on to a file store at Amazon, on another host.
  Forum post, old. [X] The gate must decide if it follows that; check live, and do not send the
  token to the other host.
- Files kept outside (Google Drive) could not be downloaded this way, says a staff answer of 2021.
  [X] Bring them as a link or list them as skipped.
- Skip `inline_flag` files unless their note or mail is imported (advice).

### Rate limits

Two limits work at the same time. [X] for this whole part.

| Plan | Daily tokens per company | OAuth requests in 2 seconds, per access token |
| --- | --- | --- |
| Lite | 30,000 × seats | 80 |
| Growth | 60,000 × seats | 160 |
| Premium | 150,000 × seats | 400 |
| Ultimate | 210,000 × seats | 480 |

- The daily budget is shared by all users and all apps of the customer's account. Top-ups can be
  bought. It resets at midnight of the server's time zone, not the customer's.
- Cost of a request: one record 2, a list 20, a search 40. Version 2 costs about half, so a list
  page is taken as 10. File download: cost not found.
- Search has its own limit: 10 requests in 2 seconds. Do not use search for importing.
- Over a limit: `429`. Who keeps on gets `403`. Headers: `x-ratelimit-limit`,
  `x-ratelimit-remaining`, `x-ratelimit-reset`. A `Retry-After` header was not found.
- No header with the rest of the daily budget was found (the old `x-daily-requests-left` is for API
  tokens and writing only).

Advice: ask for 500 rows a page, so 50,000 version 2 records cost about 100 pages or 1,000 tokens.
What costs is one call per record: files, participants, mail. Keep a budget per day in the job (for
example at most half of 30,000 × seats), because the customer's other apps stop when we use it up.
On `429`, wait for the reset; if it returns after several short waits, treat it as the daily limit
and continue the next day from the saved cursor.

### Versions and dates

- 14 April 2025: the old lists of version 1 marked as deprecated, to be reachable until 31 December
  2025. [X]
- 1 August 2026: declared out of support. They may still answer, but can change or go without
  notice. This later notice is the one to trust. [X]
- The list covers activities, deals, persons, organizations, products, pipelines, stages and
  search. [X] SDK 43.0.2 no longer has the version 1 lists of these. [S]
- Staff said in January 2026 that leads stay in version 1 for the foreseeable future. [X] Version 1
  notes, files and users are not marked as deprecated in the SDK. [S] The version 1 field lists are
  still in the SDK, but version 2 replaces them; use them only for activities and leads. [S]

**Webhooks:** exist (version 2), need the `admin` scope [S] or a scope of their own [X]; not needed,
since asking for changes is enough.

## 4. Settings worth bringing over

| Setting | Where | Advice |
| --- | --- | --- |
| Pipelines and stages, with order and probability | v2 `/pipelines`, `/stages` [S] | Stage choices. Several pipelines: also a choice field `pipeline` (M10). The same stage name in two pipelines has two ids: map by id |
| Custom fields, types, options | field lists, section 3 [S] | Bring only `is_custom_field` ones with a value in at least one row; the 40-character code is the source id, the name the label |
| Labels of deals, persons, organizations; lead labels | field options; `/leadLabels` [S] | Persons: `tags`. Others: a new field for several choices |
| Activity types | v1 `/activityTypes`: `name`, `key_string`, `is_custom_flag`, `active_flag` [S] | The activity's `type` equals `key_string` [X] |
| Lost reasons | text in `lost_reason` [S]; a fixed list may exist as options of that field [M] | A new field |
| Users | v1 `/users` [S] | List of people to invite. Inactive and deleted users still own records: show them as former users |
| Teams | v1 `/legacyTeams` [S]; which plans have teams: not found | Reading aid only |
| Roles, visibility groups | need `admin` [S] | Not read (part 40 never imports rights) |
| Products and prices per currency | v2 `/products` [S] | No home in the template, section 5 |
| Currency, language, time zone, country | v1 `/users/me`, `/users` [S] | Proposals for the workspace settings. `locale` is the date and number format, not the language [S] |
| Mail templates, automations, Smart Docs templates, reports | no list in the SDK [S] | Name them by hand; not importable |

## 5. Mapping to the CRM template

Every target key and choice below was looked up in `templates/crm/objects/*.json`. [T] Source names
are API names of section 3. [S] The mapping itself is advice.

| Pipedrive | Target | How |
| --- | --- | --- |
| **organization** `name` | `company.name` (required) | |
| `website` | `company.website` | add `https://` when missing |
| `address.value` | `company.address` | one text |
| `industry` | `company.industry` | option id → label → `technology`, `finance`, `healthcare`, `retail`, `manufacturing`, `education`, `other`. Pipedrive's list is different; propose, a person confirms |
| `employee_count` | `company.size` | number → `s1_10` (1 to 10), `s11_50`, `s51_250`, `s251_1000`, `s1000_plus` |
| `owner_id` | `company.owner` | through the list of people |
| (no such field) | `company.phone`, `company.email` | empty, unless a custom field holds them |
| **person** `first_name`, `last_name` | `contact.first_name`, `contact.last_name` (required) | when `last_name` is empty: split `name`; one word only goes to `last_name` |
| `emails`, `phones` | `contact.email`, `contact.phone` | the `primary` one, else the first; the others to a new field or "Other imported details" |
| `job_title` | `contact.job_title` | only with contact sync; otherwise often a custom field with that name |
| `org_id` | `contact.company` | link |
| `owner_id` | `contact.owner` | |
| `label_ids` | `contact.tags` | choices are `customer`, `partner`, `vip`, `newsletter`, `cold`; match by name, else add the label as a new choice |
| newest done activity | `contact.last_contacted` | leave empty, or compute after the load |
| **deal** `title` | `deal.name` (required) | |
| `org_id`, `person_id` | `deal.company`, `deal.contact` | |
| `value` + `currency` | `deal.amount` | to minor units by the currency's `decimal_points`; custom currencies (`is_custom_flag`) are a row error to show |
| `status`, `stage_id` | `deal.stage` (required) | `won` → `won`, `lost` → `lost`; open → the choice of its stage. Template choices: `lead`, `qualified`, `proposal`, `negotiation`, `won`, `lost`. Others are added or mapped by a person |
| `expected_close_date` | `deal.expected_close` | |
| `probability`, else the stage's `deal_probability` | `deal.probability` | the second only if the pipeline has probability on |
| `owner_id` | `deal.owner` | |
| `lost_reason`, `won_time`, `lost_time`, `label_ids`, pipeline, `is_archived` | no home | new fields when used |
| (no such field) | `deal.description` | empty; good place for the lines of a deal as text |
| **lead** | see below | |
| **activity**, done, type call, meeting or email | `interaction` | `kind` = `call`, `meeting`, `email`; `subject` → `subject` (required); start → `happened_at` (required); start + `duration` → `ends_at`; `note` → `body` (HTML to text); links → `company`, `contact`, `deal` |
| **activity**, all others | `task` | `subject` → `title` (required); `due_date` → `due`; `done` → `done`; `owner_id` → `assignee`; `priority` → `priority` (`low`, `medium`, `high`) through the activity field's options; links → `deal`, `contact` |
| **note** `content`, `user_id` | `note.body` (required), `note.author` | HTML to text; links → `company`, `contact`, `deal` |
| **mail message**, if chosen | `interaction`, `kind` = `email` | `sent_flag` → `direction` `outbound`, else `inbound`; `message_time` → `happened_at`; skip drafts |
| **file** | attachment of the linked record | order: deal, person, organization; the activity's or note's record when that is the link |

**Leads.** The template's `lead` is a person who wrote in through a channel (`name`, `email`,
`phone`, `channels`, `last_message_at`, `last_message_preview`, `last_channel`, `assignee`). [T]
Pipedrive's lead is a possible sale with a title, a value, a close date and links. Advice: import a
Pipedrive lead as a **`deal` with `stage` = `lead`**: `title` → `name`, `value` → `amount`,
`organization_id` → `company`, `person_id` → `contact`, `expected_close_date` → `expected_close`,
`owner_id` → `owner`. Mapping to `lead` keeps only the name, e-mail, phone and owner, and loses the
rest. The mapping plan should let the customer choose. Archived leads: off by default.

**Lines, products and quotes.** The template has no product type. A deal's lines are not a quote:
they have no number, date or status. Smart Docs quotes have no list in the SDK. [S] Advice: create
no `quote` records by default. If the customer asks, one `quote` per deal (`deal`, `company`,
`contact`, `status` = `draft`) with `quote_line`: `name` → `product` (required), `comments` →
`description`, `quantity` → `quantity` (required), `item_price` → `unit_price` (required),
`order_nr` → `position`, and `discount` → `discount_pct` only when `discount_type` is
`percentage`. Then also:

- Discounts by amount and prices including tax have no field.
- `quote.issued_on` and `quote.valid_until` fill themselves with today's dates unless set. [T]
- `quote.total` and `quote_line.amount` are computed and cannot be written. [T]

**Required target fields that the source may leave empty**

| Target | When empty | Advice |
| --- | --- | --- |
| `contact.last_name` | persons with one name | the whole `name` |
| `interaction.happened_at` | done activity without a time or date | `due_date` + `due_time` (UTC); without a time the date at 12:00 in the customer's time zone; without a date `marked_as_done_time`, then `add_time` |
| `interaction.subject`, `task.title` | `subject` may be null [S] | the activity type's name |
| `note.body` | a note with only a picture | skip with a reason |
| `quote_line.quantity`, `unit_price` | rare | row error |

For `interaction.happened_at`: older done activities may carry the time they were ticked off instead
of the planned one. [X]

**Links that get lost.** `task` has no company field, and nothing links to a `lead`. [T] An activity
only on an organization becomes a task without a link; write the organization's name into the title,
or add a field. More than one participant: only the primary one is kept. Project and its tasks: no
home, not imported.

## 6. What the platform's owner must do before a live test

1. **Settle the terms first** (point 1 at the top). Read section 4 of the Terms of Service and the
   Developer Agreement (its section 5 applies those limits; developers must report a violation
   within one day). [X] If the answer is "we are a competitor", the connected way may be closed and
   the file way stays: the customer exports their own data. Pipedrive's page on the EU Data Act
   says EU customers may export their data and switch, without a fee, and that Pipedrive gives
   reasonable help. [X] Whether this also covers an app used by the new provider was not found; it
   is a question for the lawyer.
2. **Ask for a developer sandbox account** with the form on the developer site, choosing the option
   for building an app that integrates with Pipedrive; that opens the Developer Hub. It has 5 seats
   and can hold sample data. It is deleted when no app is made within 45 days, or when none is live
   within 6 months. [X] Cost: older forum posts say that a paid account is needed, the
   documentation does not mention it. Not settled. [X]
3. **Register the app** in the Developer Hub: name, callback address (must be public and working),
   the scopes of section 3. This gives the client id and secret. [X]
4. **Choose private or public; it cannot be changed later.** [X]

   | | Private app | Public app |
   | --- | --- | --- |
   | Review | none | yes, up to 21 business days; demo video, test accounts, terms and privacy pages |
   | Other companies can install | yes, with a direct link, once the app is set to "live" | after approval, by link; in the Marketplace once published |
   | In the Marketplace | no | yes, when published |

   The whole table: [X]. Advice: start with a private app; its link is all an import needs. A fee
   for review or listing: not found.
5. **Test data**: two pipelines with one stage name in common; won, lost and archived deals; leads
   with labels, one converted; a person with one name and two e-mail addresses; each custom field
   type; notes with formatting; a file on each kind of record; done and open activities.
6. **Check live:** the host question; the `scope` in the authorize address; the refresh token's
   behaviour; the forms of time and range fields; where a file download leads; the `429` headers;
   one export per type, in English and in Swedish.

## 7. Official SDK and API description

| What | Where | Version | Licence |
| --- | --- | --- | --- |
| Node client, versions 1 and 2, generated from the OpenAPI files | npm `pipedrive`, repository `pipedrive/client-nodejs` | 43.0.2 | MIT [S] |
| OpenAPI description, version 1 | `https://developers.pipedrive.com/docs/api/v1/openapi.yaml` | 1.0.0 [S] | not found |
| OpenAPI description, version 2 | `https://developers.pipedrive.com/docs/api/v1/openapi-v2.yaml` | 2.0.0 [S] | not found |

The addresses of the OpenAPI files: [X]. The SDK is read for shapes only; the calls go through our
gate (part 40, M13). [T]

## 8. Sources

All read on 21 December 2026.

**Opened files (SDK package `pipedrive` 43.0.2, local copy) [S]:** `package.json`, `LICENSE`,
`README.md`; `dist/versions/v1/configuration.js`, `dist/versions/v2/configuration.js` (sign-in,
host); under `dist/versions/v1/api` and `dist/versions/v2/api` all `*-api.js` (addresses, scopes,
parameters) and the `*.d.ts` of the lists named in section 3; under `dist/versions/v1/models` and
`dist/versions/v2/models` the types of these objects.

**Opened files (our repository) [T]:** `docs/design/part-40.md`, `docs/HOWTO.md`,
`templates/crm/objects/{company,contact,deal,lead,interaction,note,task,quote}.json`.

**Pipedrive's pages, through search extracts only [X]:**

- `developers.pipedrive.com/changelog/post/`: `deprecation-of-selected-api-v1-endpoints`,
  `deprecated-apiv1-endpoints-become-out-of-support`,
  `breaking-change-archived-deals-and-leads-will-not-be-returned-in-existing-endpoints-and-will-not-be-editable`,
  `breaking-changes-token-based-rate-limits-for-api-requests`,
  `apiv2-endpoints-now-stable-improved-performance-lower-token-costs`,
  `announcing-search-api-rate-limit`, `new-parameter-in-oauth-oauthtoken-responses`,
  `introducing-new-fields-api-v2`, `introducing-new-oauth-scopes-for-webhooks`,
  `new-webhooks-and-api-improvements`, `change-in-how-future-activities-behave`,
  `breaking-change-reducing-maximum-page-size-for-files-endpoints`,
  `introducing-a-new-labels-field-and-modifying-the-behavior-of-the-existing-label-field`
- `developers.pipedrive.com/docs/api/v1/`: `openapi.yaml`, `openapi-v2.yaml`, `Oauth`, `Persons`,
  `Activities`, `Files`, `Leads`
- `pipedrive.readme.io/docs/`: `core-api-concepts-rate-limiting`, `guide-for-optimizing-api-usage`,
  `core-api-concepts-pagination`, `core-api-concepts-requests`, `core-api-concepts-custom-fields`,
  `pipedrive-api-v2-migration-guide`, `webhooks-v2-migration-guide`,
  `marketplace-oauth-authorization`, `marketplace-oauth-and-api-proxy-status-codes`,
  `marketplace-scopes-and-permissions-explanations`, `developer-sandbox-account`, `developer-hub`,
  `marketplace-creating-a-proper-app`, `marketplace-registering-a-private-app`,
  `marketplace-app-approval-process`, `app-sharing-adding-apps-to-multiple-users`
- `support.pipedrive.com/en/article/`: `exporting-data-from-pipedrive`, `products`,
  `updating-pipedrive-data-with-a-spreadsheet`, `importing-data-into-pipedrive-with-spreadsheets`,
  `how-can-i-change-my-language-or-date-number-format`, `usage-limits-in-pipedrive`,
  `new-pipedrive-plans`, `what-features-do-the-pipedrive-plans-have`, `smart-docs`, `activities`,
  `contact-sync`, `pipedrive-marketplace-apps-integrations`
- `www.pipedrive.com/en/`: `terms-of-service`, `developer-agreement`, `legal/eu-data-act`,
  `features/data-import-export`, `newsroom/pipedrive-introduces-its-crm-software-platform-in-four-new-languages`
- `devcommunity.pipedrive.com`, threads on: leads in version 2 (20012), the base address (5662),
  `due_time` in UTC (3090), sandbox accounts (330), file downloads (3006, 6611, 4931)

**Third-party pages, through search extracts only [M]:** `exploremydata.com/dashboards/pipedrive-dashboard`
and `operelio.com/templates/from/pipedrive` (export headers), `workspace369.com/blog/how-to-export-from-pipedrive`,
`resources.rework.com/guides/data-migration/exporting-from-pipedrive` (custom field headers),
`entrepreneurscirclehelp.zendesk.com` (ZIP of all data). The page or search answer that gave the 28
days was one of these; which one was not recorded.
