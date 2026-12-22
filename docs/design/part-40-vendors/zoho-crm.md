# Zoho CRM: facts for switching in (part 40)

Written 21 December 2026 for the builders of part 40 (tracks TIMPP and TIMPV4). Facts about an
outside system only; the design is `docs/design/part-40.md`.

**Marks.** Every fact carries one.

- **[S1]**, **[S2]** … read at source on 21 December 2026; the number points to section 8.
- **[W]** seen only in a search result about a page of the vendor that could not be opened. Check it.
- **[W3]** the same, but the page is not the vendor's.
- **[M]** from memory, not checked.
- **[D]** our own conclusion or advice, not a fact about the vendor.

**Read this first.** The vendor's websites (`www.zoho.com`, `help.zoho.com`) could not be opened from
the session that wrote this. The API facts come from the vendor's own OpenAPI repository and SDKs on
GitHub, which are current (last changed October to December 2026). The facts about export by hand,
prices, credits and terms are therefore mostly [W] or [M]. Section 6 lists what to check live.

## 1. Who uses it and what a small company keeps in it

Zoho CRM is used by small and medium companies, often together with other Zoho products [M]. Editions:
Free, Standard, Professional, Enterprise, Ultimate [W]. It is also part of the bundles Zoho One and
CRM Plus [W]. Bigin is a separate, smaller Zoho CRM product with its own API; it is not covered [M].

Zoho calls an object a **module**. The name in the API never changes; the name on the screen can be
renamed by the customer ("Deals" may read "Projects") [M].

| Module (English screen name) | API name | Mark | What a small company keeps in it |
| --- | --- | --- | --- |
| Leads | `Leads` | [S2] | People not yet qualified. Converting a lead makes a contact, an account and perhaps a deal |
| Accounts | `Accounts` | [S2] | Companies |
| Contacts | `Contacts` | [S2] | People |
| Deals (once "Potentials") | `Deals` | [S2] | Sales, with stage and pipeline |
| Tasks | `Tasks` | [S2] | To-dos |
| Meetings | `Events` | [S2] | Calendar events |
| Calls | `Calls` | [S2] | Phone calls, made or planned |
| Notes | `Notes` | [S2] | Text attached to any record |
| Products | `Products` | [S2] | The price list |
| Price Books | `Price_Books` | [S2] | Discount rules on top of the products |
| Quotes | `Quotes` | [S2] | Quotes with lines |
| Campaigns | `Campaigns` | [S2] | Marketing campaigns |
| Vendors, Sales Orders, Purchase Orders, Invoices, Cases, Solutions | `Vendors`, `Sales_Orders`, `Purchase_Orders`, `Invoices`, `Cases`, `Solutions` | [S2] | Less used by small companies [M] |
| Custom modules | chosen by the customer; `generated_type` is `custom` | [S1] | Anything |

The "what it holds" column is [M]. That screen name "Meetings" equals `Events` is [M].

## 2. Export by hand

### 2.1 Three ways

| Way | Where the customer clicks | What they get | Mark |
| --- | --- | --- | --- |
| **Module export** | Setup > Data Administration > Export, choose a module (also a subform or Notes) | CSV, or XLSX. One module at a time | [W] |
| **Data backup** | Setup > Data Administration > Data Backup | ZIP with one CSV per module, module metadata and record images; attachments in ZIPs of their own | [W] |
| **List view or report export** | the menu of a list view or a report | CSV, XLS or PDF, only the columns shown | [M] |

The data backup is the one to ask a customer for: it holds every module and the attachments [D].

### 2.2 Module export

| Fact | Value | Mark |
| --- | --- | --- |
| Most records in one export | 200,000 as CSV; 50,000 as XLSX. Older posts say 3,000: out of date | [W] |
| Exports a day | Free 10, Starter 50, Standard 100, Professional 250, Enterprise 500, Ultimate 1,000 | [W] |
| Most fields | 200 chosen fields; or "Exclude Fields" with at most 20 | [W] |
| Filters | 25 criteria | [W] |
| Fields of linked records | only when picked, from at most five lookup modules | [W] |
| Record id column | there unless the person leaves it out | [W] |
| Delivery | a download link, as a ZIP, valid for seven days | [W] |
| Encoding | the person can choose the character set of a CSV; Zoho recommends UTF-8 | [W] |
| Masked fields | exported masked, left out or unmasked, by a setting | [W] |
| Who may do it | needs the export permission in the profile | [M] |
| File name | not found. The module's name is likely; recognise a file by its headers, never by its name | [D] |
| Separator | comma | [M] |
| Date and number form | not found. Dates may follow the exporting user's own format or be ISO-like (`2026-03-01`, `2026-03-01 14:05:00`) | [M] |

**Dates and numbers: do not guess** [D]. Take the form from the column's values, as `@erp/intake`
does. Each Zoho user has their own date format (49 choices), time format (`HH:mm` or `hh:mm a`),
decimal separator (comma or period) and thousands separator (comma, period or space) [S1].

### 2.3 Data backup

| Fact | Value | Mark |
| --- | --- | --- |
| How often | at once, weekly, twice a month, or monthly | [W] |
| Free backups a month | Free none; Standard, Professional and Enterprise 2; Ultimate 4 | [W] |
| Cost of one more | "$10" in an old community post; the help says the price is shown by country. Free edition must buy a one-time backup | [W] |
| Who | administrators | [W] |
| Link lifetime | at most 7 days from the backup | [W] |
| Size | ZIPs of at most 1 GB; larger ones are split into several files | [W] |
| File names | the vendor's SDK documentation shows a name of the form `Data_001.zip` | [S2] |
| Attachments ZIP name, and names of the CSV files inside | not found. CSV names of the form `Accounts_001.csv` are likely | [M] |
| How an attachment points to its record | not found; look for an attachments CSV with the parent's id | [M] |

The backup can also be asked for by API (`/crm/bulk/v8/backup`, `/backup/urls`, `/backup/history`)
[S2]. We do not need it: it takes a scope that creates something [M], and its files come from another
host (3.3) [D].

### 2.4 Column headers

**Headers are the field labels, not the API names** [W]. They are what this account shows, so:

- **A customer who renamed a field exports the new name** [M].
- **Headers follow the language.** A user reported a backup with Japanese column names [W]. So expect
  Swedish headers from a Swedish account. Whether it is the language of the user or of the company
  was not found. **No list of Swedish headers was found.** Builders must take them from a real
  Swedish test account (section 6) and must not translate the English ones [D].

**Id columns.** An export has `Record Id`, and for each link and each user two columns: one with the
name and one with the id, whose header is the label plus `.id`, for example `Account Name` and
`Account Name.id` [M]. This could not be confirmed at source. Ids may be written with the prefix
`zcrm_` in front of the digits [M]. Strip it before comparing with ids from the API [D].

The labels below are the vendor's standard English labels. All headers in this table are **[M]**
(the matching API names in section 3 are [S2]). Order is not known. A profile must need only a few
of them to recognise a file.

| Module | Column headers in English, all [M] |
| --- | --- |
| Every module | `Record Id`, `<Module> Owner.id`, `<Module> Owner`, `Created By.id`, `Created By`, `Modified By.id`, `Modified By`, `Created Time`, `Modified Time`, `Last Activity Time`, `Tag`, `Description` |
| Leads | `Lead Owner`, `Company`, `First Name`, `Last Name`, `Title`, `Email`, `Phone`, `Fax`, `Mobile`, `Website`, `Lead Source`, `Lead Status`, `Industry`, `No. of Employees`, `Annual Revenue`, `Rating`, `Email Opt Out`, `Skype ID`, `Salutation`, `Secondary Email`, `Twitter`, `Street`, `City`, `State`, `Zip Code`, `Country` |
| Contacts | `Contact Owner`, `Lead Source`, `First Name`, `Last Name`, `Account Name`, `Vendor Name`, `Email`, `Title`, `Department`, `Phone`, `Home Phone`, `Other Phone`, `Fax`, `Mobile`, `Date of Birth`, `Assistant`, `Asst Phone`, `Email Opt Out`, `Skype ID`, `Salutation`, `Secondary Email`, `Twitter`, `Reporting To`, `Mailing Street`, `Mailing City`, `Mailing State`, `Mailing Zip`, `Mailing Country`, `Other Street`, `Other City`, `Other State`, `Other Zip`, `Other Country` |
| Accounts | `Account Owner`, `Rating`, `Account Name`, `Phone`, `Account Site`, `Fax`, `Parent Account`, `Website`, `Account Number`, `Ticker Symbol`, `Account Type`, `Ownership`, `Industry`, `Employees`, `Annual Revenue`, `SIC Code`, `Billing Street`, `Billing City`, `Billing State`, `Billing Code`, `Billing Country`, `Shipping Street`, `Shipping City`, `Shipping State`, `Shipping Code`, `Shipping Country` |
| Deals | `Deal Owner`, `Amount`, `Deal Name`, `Closing Date`, `Account Name`, `Stage`, `Type`, `Probability (%)`, `Next Step`, `Expected Revenue`, `Lead Source`, `Campaign Source`, `Contact Name`, `Pipeline`, `Reason For Loss`, `Overall Sales Duration`, `Sales Cycle Duration` |
| Tasks | `Task Owner`, `Subject`, `Due Date`, `Contact Name`, `Related To`, `Status`, `Priority`, `Closed Time` |
| Meetings (`Events`) | `Title`, `Location`, `All day`, `From`, `To`, `Host`, `Contact Name`, `Related To` |
| Calls | `Call Owner`, `Subject`, `Call Type`, `Call Purpose`, `Contact Name`, `Related To`, `Call Start Time`, `Call Duration`, `Call Duration (in seconds)`, `Call Result`, `Call Agenda`, `Outgoing Call Status` |
| Notes | `Note Owner`, `Note Title`, `Note Content`, `Parent ID` |
| Products | `Product Owner`, `Product Name`, `Product Code`, `Vendor Name`, `Product Active`, `Manufacturer`, `Product Category`, `Sales Start Date`, `Sales End Date`, `Unit Price`, `Commission Rate`, `Tax`, `Usage Unit`, `Qty Ordered`, `Quantity in Stock`, `Reorder Level`, `Handler`, `Quantity in Demand`, `Taxable` |
| Price Books | `Price Book Owner`, `Price Book Name`, `Active`, `Pricing Model`, `Description` |
| Quotes | `Quote Owner`, `Quote Number`, `Subject`, `Deal Name`, `Quote Stage`, `Valid Until`, `Contact Name`, `Account Name`, `Carrier`, `Team`, billing and shipping address columns, `Sub Total`, `Discount`, `Tax`, `Adjustment`, `Grand Total`, `Terms and Conditions` |
| Campaigns | `Campaign Owner`, `Type`, `Campaign Name`, `Status`, `Start Date`, `End Date`, `Expected Revenue`, `Budgeted Cost`, `Actual Cost`, `Expected Response`, `Numbers sent` |

Three labels are confirmed as labels: `Deal Name` and `Potential Name` (both occur for the same
field), and `Lead Owner` for the field `Owner` of Leads [S1]. A profile should accept `Potential Name`
beside `Deal Name` [D].

### 2.5 What an export leaves out

| Left out | Module export | Data backup | Mark |
| --- | --- | --- | --- |
| Attachments | yes | no, in their own ZIPs | [W] |
| Notes | not in the parent's file; exported by themselves as Notes | in a file of their own | [W] for the export, [M] for the backup |
| Quote lines and other subforms | exported by themselves as a subform | in a file of their own | [W] for the export, [M] for the backup |
| Custom fields | included | included | [M] |
| Emails sent and received | yes | not found, check | [M] |
| History (stage changes, timeline) | yes | not found, check | [M] |
| Settings (pipelines, layouts, choice lists) | yes | "module metadata" is included; its form was not found | [W] |
| Contact roles of a deal | yes | not found, check | [M] |
| Records the person may not see | yes | not applicable, an administrator makes it | [M] |

## 3. API for reading

### 3.1 Version

Version **8** is the current REST version: the OpenAPI repository has only `v8.0`, last changed on
11 December 2026 [S1], and the newest SDK packages on npm are the "8.0" ones; no "9.0" package or
repository exists [S2][S4]. There is no other published version to move to [D].

### 3.2 Signing in (OAuth 2, authorization code)

| Item | Value | Mark |
| --- | --- | --- |
| Authorize | `https://accounts.zoho.com/oauth/v2/auth` | [S1] |
| Token and refresh | `https://<accounts host>/oauth/v2/token`, POST; the client id and secret go in the body | [S2] |
| Revoke | `https://<accounts host>/oauth/v2/token/revoke`, POST, with the refresh token as `token` in the body | [S2] |
| Header of each call | `Authorization: Zoho-oauthtoken <token>` (not `Bearer`) | [S2][S3] |
| Get a refresh token | `access_type=offline`; the default is `online`, without one | [W] |
| Get one again on a second sign-in | `prompt=consent` | [W] |
| Several scopes | separated by a **comma** | [M] |
| PKCE for a server-side app | not found whether it is accepted, ignored or refused | check live |
| Parameters on the redirect back | `code`, `location` (the data centre), `accounts-server` (its accounts address) | `code`, `location` [W]; `accounts-server` [M] |
| Lifetime of `code` | 2 minutes; another page says 3. One use | [W] |
| Fields of the token answer | `access_token`, `refresh_token`, `api_domain`, `expires_in` | [S2] |
| `scope`, `token_type` in the answer | likely | [M] |
| Access token lives | 1 hour | [W] |
| Refresh token lives | until revoked | [W] |
| Refresh tokens kept | 20 for each user; the 21st **silently ends the oldest** | [W] |
| Access tokens alive for one refresh token | 15 on the CRM page, 10 on the general page: they disagree, use 10 | [W] |
| New access tokens | 10 in 10 minutes for one refresh token, then refused until the ten minutes are over | [W] |
| `code`s | 10 in 10 minutes for one client | [W] |

A token belongs to one data centre and to one environment (production, sandbox or developer). It
works nowhere else [S2].

**Consequences for our OAuth code** [D]. Four things differ from what
`packages/server/src/connectors/oauth/` does today:

1. It has one fixed `tokenUrl`. Zoho needs the one of the customer's data centre, for the code, for
   every refresh and for the revocation.
2. It joins scopes with a space, both when asking and when reading `scope` from the answer. Zoho
   needs a comma ([M], check first).
3. It has one client secret. Zoho may give one for each data centre (3.4).
4. It always sends a PKCE challenge. Test that Zoho accepts it for a server-side app.

Refresh once an hour, once for each connection, never in parallel.

### 3.3 Hosts, per data centre

The data centre is where the customer's account was created. It never follows from their language or
country: a Swedish company is probably on EU but may be on US [D].

| Data centre | Accounts host | API host | Sandbox / developer API hosts | Upload host (not needed) | Web app | Mark of accounts and API host |
| --- | --- | --- | --- | --- | --- | --- |
| US | `accounts.zoho.com` | `www.zohoapis.com` | `sandbox.zohoapis.com`, `developer.zohoapis.com` | `content.zohoapis.com` | `crm.zoho.com` | [S2] |
| EU | `accounts.zoho.eu` | `www.zohoapis.eu` | `sandbox.zohoapis.eu`, `developer.zohoapis.eu` | `content.zohoapis.eu` | `crm.zoho.eu` | [S2] |
| India | `accounts.zoho.in` | `www.zohoapis.in` | `sandbox.zohoapis.in`, `developer.zohoapis.in` | `content.zohoapis.in` | `crm.zoho.in` | [S2] |
| Australia | `accounts.zoho.com.au` | `www.zohoapis.com.au` | `sandbox.zohoapis.com.au`, `developer.zohoapis.com.au` | `content.zohoapis.com.au` | `crm.zoho.com.au` | [S2] |
| Japan | `accounts.zoho.jp` | `www.zohoapis.jp` | `sandbox.zohoapis.jp`, `developer.zohoapis.jp` | `content.zohoapis.jp` | `crm.zoho.jp` | [S2] |
| Canada | **`accounts.zohocloud.ca`** | **`www.zohoapis.ca`** | `sandbox.zohoapis.ca`, `developer.zohoapis.ca` | `upload.zohocloud.ca` | `crm.zohocloud.ca` | [S2] |
| Saudi Arabia | `accounts.zoho.sa` | `www.zohoapis.sa` | `sandbox.zohoapis.sa`, `developer.zohoapis.sa` | `files.zoho.sa` | `crm.zoho.sa` | [S2] |
| China | `accounts.zoho.com.cn` | `www.zohoapis.com.cn` | `sandbox.zohoapis.com.cn`, `developer.zohoapis.com.cn` | `content.zohoapis.com.cn` | `crm.zoho.com.cn` | [S2] |
| United Arab Emirates | `accounts.zoho.ae` | `www.zohoapis.ae` | not found | not found | `crm.zoho.ae` | [W], see below |
| United Kingdom | `accounts.zoho.uk` | not found; `www.zohoapis.uk` by the pattern | not found | not found | `crm.zoho.uk` | accounts [W], API [M] |

The sandbox, developer and upload hosts in the first eight rows are [S2]. The web app column is [M]:
use it only to recognise a pasted address, never to call it.

**The United Arab Emirates** is new. The hosts stand in the documents of other Zoho products (Forms,
Creator, Books) [W]. The CRM OpenAPI lists `ae` as a data centre for a few resources, among them
workflow rules, email drafts and data enrichment [S1]. The SDKs do not know it [S2]. An outside article gives January
2026 as its start [W3]; another says no `.ae` address exists yet [W3].

**The United Kingdom** is in Zoho's general OAuth list [W] but in no CRM source that was read. An
outside guide says that UK customers are served from the EU [W3].

**Two disagreements inside the vendor's own files.** The OpenAPI files write the host as
`zohoapis.{dc}` without `www.`, and China as `cn` [S1]. The SDKs use `www.zohoapis.…` and `com.cn`
[S2]. Use the SDKs' form: it is what the shipped code calls [D].

**Files and bulk results.** Attachments, photos and files are read from the API host under
`/crm/v8/…` [S1]. The bulk read result is read from `/crm/bulk/v8/read/{jobId}/result` on the API
host [S1]; `download_url` in the job's answer is a path without a host [W]. The host
`download-accl.zoho.com` (also `.in`) appears in the SDKs only for bulk **write** results, backups and
audit logs [S2]. We need none of these [D].

### 3.4 Learning the data centre safely

How it works at the vendor:

- The browser may always start at `accounts.zoho.com`. Zoho sends the person to their own data centre
  and names it in `location` [W].
- `https://accounts.zoho.com/oauth/serverinfo` answers the accounts address of each location [W].
- The token answer names the API address in `api_domain` [S2].
- **Several data centres must be switched on** for our app in the API console ("multi-DC"). The client
  id is the same everywhere. **The secret is by default a different one for each data centre**; a
  setting makes one secret valid for all [W].

What our app must do [D]:

1. Keep the table of 3.3 as a fixed list in the connector: location code, accounts host, API host.
2. Read `location` from the redirect and look it up. Unknown or missing: stop with a clear message.
   Codes are likely `us`, `eu`, `in`, `au`, `jp`, `ca`, `sa`, `cn`, `ae`, `uk` ([M], check).
3. **Never call the address in `accounts-server`.** Anyone can write it into the redirect address, and
   we would send our client secret and the code to it. At most compare it, character by character,
   with the row found in step 2; if they differ, refuse.
4. Bind `state` to the person's session first, as today; read `location` only after that check.
5. Compare `api_domain` with the API host of the same row. If they differ, refuse. Do not follow it.
6. Store the location code in the connection, never a host.
7. Do not call `serverinfo` while running. A builder reads it by hand to refresh the table.
8. Simplest safe form: ask the person for their data centre first, or start at `accounts.zoho.com`
   and trust only the fixed list. Both end in the same check.

A community post (old) says that a sandbox token answers `api_domain` with the production address [W].
We do not support sandboxes for customers, so this matters only in our own tests [D].

### 3.5 Scopes, read only

| Scope | For | Mark |
| --- | --- | --- |
| `ZohoCRM.modules.READ` | records of all modules, deleted records, related records, record photos | [S1] |
| `ZohoCRM.modules.<module>.READ`, for example `ZohoCRM.modules.Leads.READ`; price books are `Pricebooks`, custom modules `Custom` | one module, when we want less | [S1] |
| `ZohoCRM.modules.notes.READ` | notes | [S1] |
| `ZohoCRM.modules.attachments.READ` | list and download attachments | [S1] |
| `ZohoCRM.settings.modules.READ` | which modules exist | [S1] |
| `ZohoCRM.settings.fields.READ` | fields and their choices | [S1] |
| `ZohoCRM.settings.layouts.READ` | layouts; needed to find pipelines | [S1] |
| `ZohoCRM.settings.pipeline.READ` | pipelines and stages | [S1] |
| `ZohoCRM.settings.tags.READ` | tags | [S1] |
| `ZohoCRM.settings.global_picklist.READ` | choice lists shared by several fields | [S1] |
| `ZohoCRM.settings.related_lists.READ` | names of related lists | [S1] |
| `ZohoCRM.settings.roles.READ`, `ZohoCRM.settings.user_groups.READ` | roles and groups, as a reading aid | [S1] |
| `ZohoCRM.settings.currencies.READ` | currencies and rates | [S1] |
| `ZohoCRM.users.READ` | users | [S1] |
| `ZohoCRM.org.READ` | the company | [S1] |
| `ZohoCRM.coql.READ` | queries | [S1] |
| `ZohoCRM.bulk.READ` | bulk read jobs, also to create one (a job changes no customer data) | [S1] |
| `ZohoCRM.files.READ` | files in file-upload fields | [S1] |
| `ZohoCRM.templates.email.READ`, `ZohoCRM.templates.inventory.READ` | templates | [S1] |

- Never ask for `ZohoCRM.modules.ALL`, `ZohoCRM.settings.ALL` or any `CREATE`, `UPDATE`, `DELETE` [D].
- The SDK notes say that related records need `modules`, `settings.fields` and `settings.related_lists`
  together, else the answer is `OAUTH_SCOPE_MISMATCH` [S2]. They name the `.ALL` forms; test with
  `.READ` [D].
- Whether `ZohoCRM.modules.READ` alone also covers notes and attachments is unclear. Ask for the three
  together [D].
- The app sees only what the signing-in person sees. Ask an **administrator** to connect [D].

### 3.6 Reading records

`GET https://<API host>/crm/v8/<module API name>` [S1][S2]

| Subject | Value | Mark |
| --- | --- | --- |
| `fields` | **required**; comma-separated API names; at most **50** | [S1] |
| `per_page` | 1 to 200 | [S1] |
| `page` | from 1; only the first 2,000 records can be reached this way | [S1] |
| `page_token` | from `info.next_page_token`; needed after 2,000; reaches 100,000 records | [S1] |
| Life of a page token | `info.page_token_expiry` says it; 24 hours, and it belongs to the user [W] | [S1] |
| Changing a parameter mid-way | error `TOKEN_BOUND_DATA_MISMATCH` | [S1] |
| `sort_by` | `id`, `Created_Time` or `Modified_Time`; `sort_order` `asc` or `desc` | [S1] |
| `ids` | read named records | [S1] |
| `converted` | `false`, `true`, `both` (converted leads) | [S1] |
| Answer | `data` (list) and `info` (`page`, `per_page`, `count`, `more_records`, `next_page_token`, `previous_page_token`, `page_token_expiry`, `sort_by`, `sort_order`) | [S1] |
| Nothing found | status **204 with an empty body**, not an empty list | [S1] |

**More than 50 fields.** Read the module twice with different `fields` and join by `id`, or use bulk
read [D].

**More than 100,000 records.** Use bulk read [D].

**Errors of the list:** `LIMIT_EXCEEDED` (more than 50 fields), `DISCRETE_PAGINATION_LIMIT_EXCEEDED`
(past 2,000 without a token), `PAGINATION_LIMIT_EXCEEDED` (past 100,000), `EXPIRED_VALUE` (token too
old), `REQUIRED_PARAM_MISSING`, `INVALID_MODULE`, `OAUTH_SCOPE_MISMATCH` (401), `NO_PERMISSION` (403)
[S1].

**One record:** `GET /crm/v8/<module>/<id>` [S1]. This is the way to get subforms, such as quote lines.
`$has_more` in the answer tells that a subform or a multi-link field has more rows [S1].

**How many there are:** `GET /crm/v8/<module>/actions/count` [S1]. Useful for the preview and the
report [D].

### 3.7 What changed, and what was deleted

- **Changed:** header `If-Modified-Since` with an ISO 8601 time. The SDK has it on the list and on the
  single record [S2]; the OpenAPI file has it on deleted and on related records but **not** on the
  list [S1]. A search result says that the example on the list's help page has it [W]. Test it. For
  related records the time is in RFC 2822 form instead [S1].
- Expect status 304 when nothing changed [M].
- **Second way:** sort by `Modified_Time` descending and stop at the first record older than the last
  run [D]. Or COQL with a condition on `Modified_Time` [D].
- `Modified_Time` may not move when only a note or an attachment was added [M]. Read `Notes` by its own
  `Modified_Time` [D].
- **Deleted:** `GET /crm/v8/<module>/deleted`, `type` = `all`, `recycle` or `permanent`; `page`,
  `per_page` (200), `If-Modified-Since`. Each item: `id`, `display_name`, `type`, `deleted_time`,
  `deleted_by`, `created_by` [S1].
- How long permanently deleted records stay in that list was not found.
- Webhooks: notifications exist (`/crm/v8/actions/watch` [M]); not needed.

### 3.8 Endpoints and fields per object

The list endpoint is `/crm/v8/<API name>` for every module. API names below are [S2]. Every module
has `id`, `Owner`, `Created_Time`, `Modified_Time`, `Created_By`, `Modified_By` [S2]. A link or user is
an object with `id` and `name`; a user also has `email` [S1].

| Module | Fields that matter, all [S2] |
| --- | --- |
| `Leads` | `Company`, `First_Name`, `Last_Name`, `Full_Name`, `Salutation`, `Designation` (screen: Title [M]), `Email`, `Secondary_Email`, `Phone`, `Mobile`, `Fax`, `Website`, `Lead_Source`, `Lead_Status`, `Industry`, `No_of_Employees`, `Annual_Revenue`, `Rating`, `Email_Opt_Out`, `Street`, `City`, `State`, `Zip_Code`, `Country`, `Description`, `Tag`, `Converted__s`, `Converted_Account`, `Converted_Contact`, `Converted_Deal`, `Converted_Date_Time`, `Last_Activity_Time` |
| `Accounts` | `Account_Name`, `Phone`, `Fax`, `Website`, `Account_Number`, `Account_Type`, `Account_Site`, `Industry`, `Employees`, `Annual_Revenue`, `Ownership`, `Rating`, `Parent_Account`, `SIC_Code`, `Billing_Street`, `Billing_City`, `Billing_State`, `Billing_Code`, `Billing_Country`, the same five with `Shipping_`, `Description`, `Tag` |
| `Contacts` | `First_Name`, `Last_Name`, `Full_Name`, `Salutation`, `Account_Name`, `Title`, `Department`, `Email`, `Secondary_Email`, `Phone`, `Mobile`, `Home_Phone`, `Other_Phone`, `Date_of_Birth`, `Reporting_To`, `Lead_Source`, `Email_Opt_Out`, `Mailing_Street`, `Mailing_City`, `Mailing_State`, `Mailing_Zip`, `Mailing_Country`, the same five with `Other_`, `Description`, `Tag`, `Last_Activity_Time` |
| `Deals` | `Deal_Name`, `Account_Name`, `Contact_Name`, `Amount`, `Stage`, `Pipeline`, `Closing_Date`, `Probability`, `Expected_Revenue`, `Type`, `Lead_Source`, `Campaign_Source`, `Next_Step`, `Reason_For_Loss__s`, `Currency`, `Exchange_Rate`, `Description`, `Tag` |
| `Tasks` | `Subject`, `Due_Date`, `Status`, `Priority`, `Who_Id`, `What_Id`, `Closed_Time`, `Recurring_Activity`, `Remind_At`, `Description`, `Tag` |
| `Events` | `Event_Title`, `Start_DateTime`, `End_DateTime`, `All_day`, `Venue`, `Participants`, `Who_Id`, `What_Id`, `Recurring_Activity`, `Description`, `Tag` |
| `Calls` | `Subject`, `Call_Type`, `Call_Start_Time`, `Call_Duration`, `Call_Duration_in_seconds`, `Call_Purpose`, `Call_Agenda`, `Call_Result`, `Outgoing_Call_Status`, `Who_Id`, `What_Id`, `Voice_Recording__s`, `Description`, `Tag` |
| `Notes` | `Note_Title`, `Note_Content`, `Parent_Id` (with `module.api_name`, `id`, `name` [S1]), `$attachments` [S1] |
| `Products` | `Product_Name`, `Product_Code`, `Product_Active`, `Product_Category`, `Unit_Price`, `Usage_Unit`, `Tax`, `Taxable`, `Vendor_Name`, `Manufacturer`, `Qty_in_Stock`, `Description`, `Tag` |
| `Price_Books` | `Price_Book_Name`, `Active`, `Pricing_Model`, `Pricing_Details` (`from_range`, `to_range`, `discount`), `Description` |
| `Quotes` | `Quote_Number`, `Subject`, `Quote_Stage`, `Valid_Till`, `Deal_Name`, `Account_Name`, `Contact_Name`, `Quoted_Items`, `Sub_Total`, `Discount`, `Tax`, `Adjustment`, `Grand_Total`, `Currency`, `Exchange_Rate`, billing and shipping address fields, `Terms_and_Conditions`, `Description` |
| `Campaigns` | `Campaign_Name`, `Type`, `Status`, `Start_Date`, `End_Date`, `Budgeted_Cost`, `Actual_Cost`, `Expected_Revenue`, `Expected_Response`, `Num_sent`, `Parent_Campaign`, `Description` |

- **`Who_Id` is the person** (a contact) and **`What_Id` is the other record** (account, deal, …) [M].
  `What_Id` comes with its module in `$se_module` [M].
- **Quote lines** are in `Quoted_Items` [S2]. The line fields seen in the vendor's examples of stock
  documents are `Product_Name`, `Quantity`, `List_Price`, `Discount`, `Total`,
  `Total_After_Discount`, `Net_Total`, `Line_Tax`, `Sequence_Number` [S1]; that `Quoted_Items` has
  exactly these is [M]. `Discount` of a line is an amount or a percentage: check on a live record.
- Do not write field names into the program: read them from `settings/fields` first and ask only for
  those that exist [D].

**Notes.** All at once: `GET /crm/v8/Notes` with `fields`, `ids`, `page`, `per_page`, `page_token`,
`sort_by` [S1]. The help page mentions only `page` and `per_page` [W]. For one record:
`GET /crm/v8/<module>/<id>/Notes` [S1]. Prefer the first; it costs far fewer calls [D]. Text may hold
simple markup [M].

**Attachments.** `GET /crm/v8/<module>/<id>/Attachments` lists; `…/Attachments/<attachment id>` gives
the bytes [S1]. Items have `File_Name`, `Size`, `Parent_Id`, `$type` (`File` or `Link URL`) and
`$link_url` [S1]. A link has no bytes; asking for them is an error [S1]. This is one call for each
record; no list of all attachments was found [D].

**Photo of a record:** `GET /crm/v8/<module>/<id>/photo`, a PNG [S1]; Leads, Contacts, Accounts,
Products and Vendors have one [S2].

**File-upload fields:** `GET /crm/v8/files?id=<file id>` [S1].

### 3.9 Settings endpoints

| What | Endpoint | Notes | Mark |
| --- | --- | --- | --- |
| Modules | `GET /settings/modules` | `api_name`, `module_name`, `singular_label`, `plural_label`, `generated_type`, `api_supported`, `visibility`, `viewable` | [S1] |
| Fields | `GET /settings/fields?module=<name>` | `api_name`, `field_label`, `data_type`, `custom_field`, `length`, `decimal_place`, `pick_list_values`, `lookup`, `formula`, `unique`, `system_mandatory`, `read_only`, `visible`. All layouts together; which fields are mandatory in a layout is not said | [S1] |
| Choices | in `pick_list_values`; also `GET /settings/fields/<id>/pick_list_values` | `display_value` is shown, `actual_value` is stored, `reference_value`, `sequence_number`, `colour_code`, `type` (used or not) | [S1] |
| Layouts | `GET /settings/layouts?module=<name>` | the choices of `Stage` here carry `probability`, `forecast_type`, `forecast_category` | [S1] |
| Pipelines | `GET /settings/pipeline?layout_id=<id>` | **once for each layout of Deals.** Each pipeline has `display_value`, `actual_value`, `default` and `maps`; each entry of `maps` is a stage with `display_value`, `actual_value`, `sequence_number`, `colour_code`, `forecast_type` ("Open", "Closed Won", "Closed Lost") | [S1] |
| Tags | `GET /settings/tags?module=<name>` | `id`, `name`, `color_code` | [S1] |
| Shared lists | `GET /settings/global_picklists` | | [S1] |
| Users | `GET /users?type=AllUsers` | `id`, `full_name`, `first_name`, `last_name`, `email`, `role`, `profile`, `status`, `confirm`, `language`, `locale`, `time_zone`, `date_format`, `decimal_separator`, `number_separator`. `AllUsers`, `ActiveUsers`, `DeactiveUsers`, `DeletedUsers` and others can be asked for | [S1] |
| Roles, groups | `GET /settings/roles`, `GET /settings/user_groups` | | [S1] |
| Company | `GET /org` | `company_name`, `currency`, `iso_code`, `currency_locale`, `time_zone`, `country_code`, address, `website`, `paid_type` and `license_details` (which edition is likely here, check) | [S1] |
| Currencies | `GET /org/currencies` | `iso_code`, `is_base`, `is_active`, `exchange_rate`, `decimal_places` | [S1] |
| Email templates | `GET /settings/email_templates` | 200 a page | [S1] |
| Quote templates | `GET /settings/inventory_templates` | 200 a page | [S1] |

All paths are below `/crm/v8`.

**Which stage means won or lost:** use `forecast_type`, never the stage's name [D].

**Store `actual_value`, show `display_value`.** Records carry the shown or the stored value depending
on the field [M]; build the choice map from both [D].

**API names of custom fields.** They begin with a letter and hold only letters, digits and `_`, at most
50 characters [S1]. They are made from the first English label and stay when the label changes [M]. A
number is added when a name is taken (`Region1`) [M]. System fields added later end in `__s` [S2].
Do not tell custom from standard by the name; use `custom_field` [D].

**Money.** Amounts are plain decimal numbers [S2]. With several currencies on, the record has
`Currency` (ISO code) and `Exchange_Rate` [S2]; without, use the currency of `/org` [D].

### 3.10 COQL and bulk read

**COQL:** `POST /crm/v8/coql` with `select_query` [S1]. At most 2,000 records a call (default 200),
100,000 in total for one condition, 500 fields, 25 conditions, no condition on long text; **notes only
for administrators** [S3]. An error example of the vendor speaks of 200 records and 50 fields; the
vendor's own notes call that text out of date [S3]. It is useful for reading what changed: fewer calls
than the list [D].

**Bulk read**, base address `https://<API host>/crm/bulk/v8` [S1]:

| Step | Call | Notes | Mark |
| --- | --- | --- | --- |
| 1 | `POST /read` with `query` (`module`, `fields`, `page`, `criteria` or `cvid`), `file_type` | one page is **200,000** records; page 2 is the next 200,000 | [S1] |
| 2 | `GET /read/<job id>` | `state`: `ADDED`, `QUEUED`, `IN PROGRESS`, `COMPLETED` (`FAILURE` is listed for the create answer); then `result` with `count`, `per_page`, `more_records`, `download_url` | [S1] |
| 3 | `GET /read/<job id>/result` | a ZIP with one CSV, `<job id>.csv` | ZIP [S1], name [W] |

- Headers of the CSV are **API names**, and `id` is always there [W]. Links are ids only [M]. So a bulk
  file is not the same as an export by hand; give it its own fingerprint [D].
- At most 200 fields; above that, **all** fields are given. `page` goes up to 500 [W].
- The file stays for one day. At most 10 downloads a minute, then 429 [W].
- Not every module can be read this way (`MODULE_NOT_SUPPORTED`) [S1]. Which ones was not found.
- Do not build the address from `download_url`: build it from the job id and our fixed host [D].

**Recommendation** [D]: the list for accounts up to some tens of thousands of records and for "keep in
step"; bulk read for a first import of a large account.

### 3.11 Limits

There is no "calls a second" limit; Zoho counts **credits in the last 24 hours** and calls at the same
time [W].

| Edition | Credits in 24 hours | Most | Calls at the same time, per company and app | Mark |
| --- | --- | --- | --- | --- |
| Free | 5,000 | 5,000 | 5 | [W] |
| Standard, Starter | 50,000 + 250 for each user | 100,000 | 10 | [W] |
| Professional | 50,000 + 500 for each user | 3,000,000 | 15 | [W] |
| Enterprise, Zoho One | 50,000 + 1,000 for each user | 5,000,000 | 20 | [W] |
| Ultimate, CRM Plus | 50,000 + 2,000 for each user | no limit | 25 | [W] |

An older page of the vendor gives lower numbers and counts the calls per user; the v8 page is newer
[W]. A further limit of 10 at the same time ("sub-concurrency") holds for some heavy calls in every
edition; which ones was not found [W].

| Call | Credits | Mark |
| --- | --- | --- |
| List or single record, settings, users, attachment | 1 each ("all other APIs") | [W] |
| COQL | 1 up to 200 records, 2 up to 1,000, 3 up to 2,000 | [S3] |
| Start a bulk read job | 50 | [W] |

**When a limit is hit:** status **429**, `code` `TOO_MANY_REQUESTS`, both for credits and for calls at
the same time [W]. The vendor's example also has `details.retry_after`, `limit` and `window` [S1]; its
notes speak of a `Retry-After` header [S3]. Neither may be there: fall back to waiting longer each
time [D]. A header `X-API-CREDITS-REMAINING` may come once half is used [W].

**Pacing** [D]: at most 3 calls at the same time (Free allows 5 for the whole app), and stop at half of
the day's credits, because the customer's other tools share them. Attachments cost most: one call for
each record to list them and one for each file. Offer them as a separate choice.

**Editions without API.** None was found: the Free edition has 5,000 credits, so it has API access [W].
Check that on a Free account. Export by hand is also there in Free, 10 a day [W].

### 3.12 Proposed allow-list

| Host (exact) | Purpose | Source | Mark |
| --- | --- | --- | --- |
| `accounts.zoho.com`, `accounts.zoho.eu`, `accounts.zoho.in`, `accounts.zoho.com.au`, `accounts.zoho.jp`, `accounts.zohocloud.ca`, `accounts.zoho.sa` | token, refresh, revoke | SDK | [S2] |
| `www.zohoapis.com`, `www.zohoapis.eu`, `www.zohoapis.in`, `www.zohoapis.com.au`, `www.zohoapis.jp`, `www.zohoapis.ca`, `www.zohoapis.sa` | all reading, files, bulk results | SDK | [S2] |
| `accounts.zoho.com.cn`, `www.zohoapis.com.cn` | the same for China. **Leave out** until a customer needs it; it is a separate service under Chinese law | SDK | [S2], advice [D] |
| `accounts.zoho.ae`, `www.zohoapis.ae` | the same for the Emirates. Add after a live check | other Zoho products | [W] |
| `accounts.zoho.uk`, `www.zohoapis.uk` | the same for the UK. **Do not add** until `serverinfo` and a real account confirm it | general OAuth page; the API host is a guess | [W], [M] |
| `sandbox.zohoapis.<dc>`, `developer.zohoapis.<dc>` | only our own tests, never in production | SDK | [S2] |

For customers in the EU and North America four pairs are enough at first: US, EU, Canada and Australia
or India as wanted [D].

**Refuse** [D]:

- any wildcard, such as `*.zoho.com` or `*.zohoapis.com`. Zoho hosts pages, sites and code of its
  customers under its own names [M], so a name ending in `zoho.com` proves nothing. No wildcard is needed;
- `zohoapis.<dc>` without `www.`, `accounts.zoho.ca`, `www.zohoapis.cn`: near-misses;
- `download-accl.zoho.*`, `content.zohoapis.*`, `upload.zohocloud.ca`, `files.zoho.sa`: write or backup;
- `crm.zoho.*`, `*.zohopublic.*`, `*.zohocdn.*`: web pages and pictures. A picture linked in a note is
  not fetched;
- any host from `accounts-server`, `api_domain`, `download_url`, `$link_url` or a record;
- pairs from two rows: a token of the EU goes only to the EU's API host;
- redirects to another host.

**So M9 is easier for Zoho than for Salesforce** [D]. No "host inside a pattern" rule is needed. A
closed list of about seven pairs, chosen by a location code, is enough. The part of M9 "a host the
token answer names" should for Zoho be "a check of the answer against the row already chosen".

## 4. Settings worth bringing over

Endpoints are [S1] (section 3.9); "worth it" is [D].

| Setting | From | Worth it | Note |
| --- | --- | --- | --- |
| Pipelines and stages | layouts, then `settings/pipeline` | yes | several pipelines and layouts possible; order in `sequence_number`; won/lost in `forecast_type` [S1] |
| Custom fields and choices | `settings/fields` | yes | bring only `custom_field` true or a standard field that is used and has no home [D] |
| Tags | `settings/tags` for each module | yes | tags belong to one module [S1] |
| Users | `users` | yes, as invitations | also deactivated and deleted ones, as old owners [D] |
| Roles, profiles, groups, territories | `settings/…` | list only | part 40 never imports permissions |
| Company | `org`, `org/currencies` | yes | name, currency, time zone, country |
| Products | module `Products` | list; no record type yet | section 5 |
| Price books | module `Price_Books` | no | discount rules by amount; no home |
| Email and quote templates | `settings/email_templates`, `settings/inventory_templates` | names only | their markup and merge fields are Zoho's own [M] |
| Workflows, blueprints, assignment and scoring rules | `settings/…` | names only | part 40 does not copy automations |

**Field types.** The vendor's names (`data_type`) in the left column are from the list for creating
fields and from the examples [S1]. The platform's types are those of `FIELD_TYPES` in
`packages/records/src/contract.ts`. The right side is our proposal [D].

| Zoho `data_type` | Platform type | Note |
| --- | --- | --- |
| `text` | `text` | |
| `textarea` (also rich text) | `longText` | strip markup |
| `email` | `email` | |
| `phone` | `phone` | needs a default country |
| `website` | `url` | often without `https://` [M] |
| `picklist` | `choice` | options from `pick_list_values`; leave out unused ones unless a record has them |
| `multiselectpicklist` | `multiChoice` | a list in the API; one cell joined by `;` in a file [M] |
| `date` | `date` | |
| `datetime` | `dateTime` | the API gives an offset; store UTC |
| `integer`, `double`, `percent` | `number` | |
| `bigint` | `text` | ids and long numbers must not lose digits |
| `currency` | `money` | decimal number to minor units, with the record's currency |
| `boolean` | `boolean` | |
| `autonumber` | `text` | keep the old number as text |
| `lookup` | `reference` | when the target module is brought over, else its name as `text` |
| `multi_module_lookup` | `reference` | one per target; the platform's reference has one target type |
| `multiselectlookup` | `multiReference` | read through a linking module [S3] |
| `ownerlookup`, `userlookup` | `user` | by e-mail |
| `multiuserlookup` | `text` | names; no list of users in the platform |
| `fileupload`, `imageupload` | `attachment` | bytes through `/files` |
| `profileimage` | none | `Record_Image`; not worth it |
| `formula`, `rollup_summary` | value as `text` or `number` | the formula itself is not brought over |
| `subform` | own record type, or left out | quote lines have a home |
| `address` | `longText` | parts joined by lines |
| `consent_lookup`, `multireminder`, `event_reminder`, `jsonobject` | none | |

## 5. Mapping to the CRM template

Keys were read from `templates/crm/objects/*.json` on 21 December 2026. "Label" stands for the
English export header [M]; the API names are [S2]. All mappings are proposals [D].

**Accounts to `company`**

| Zoho field | Key | Transform |
| --- | --- | --- |
| `Account_Name` | `name` (required) | |
| `Website` | `website` | add `https://` |
| `Phone` | `phone` | |
| none | `email` | Zoho has no standard e-mail on accounts; a custom one may exist |
| `Industry` | `industry` | value map below |
| `Employees` | `size` | number to range: `s1_10`, `s11_50`, `s51_250`, `s251_1000`, `s1000_plus` |
| `Billing_Street`, `Billing_Code`, `Billing_City`, `Billing_State`, `Billing_Country` | `address` | joined; `Shipping_…` if billing is empty |
| `Owner` | `owner` | by e-mail |

`industry` options: `technology`, `finance`, `healthcare`, `retail`, `manufacturing`, `education`,
`other`. Zoho's standard list was not found at source; it is about types of telecom and software
customers [M] and fits badly. Add the customer's own values as new options, or `other` [D].

**Contacts to `contact`**

| Zoho field | Key |
| --- | --- |
| `First_Name`, `Last_Name` | `first_name`, `last_name` (required; also in Zoho [M]) |
| `Email` | `email` |
| `Phone`, else `Mobile` | `phone` |
| `Title` | `job_title` |
| `Account_Name` | `company` (by id) |
| `Owner` | `owner` |
| `Tag` | `tags` (fixed options `customer`, `partner`, `vip`, `newsletter`, `cold`; others become new options) |
| `Last_Activity_Time` | `last_contacted` (nearest; it also moves on other activity) |

**Deals to `deal`**

| Zoho field | Key |
| --- | --- |
| `Deal_Name` | `name` (required) |
| `Account_Name` | `company` |
| `Contact_Name` | `contact` (others are in the deal's contact roles, `/Deals/<id>/Contact_Roles` [S1]) |
| `Amount` + `Currency` | `amount` |
| `Stage` | `stage` (required) |
| `Closing_Date` | `expected_close` |
| `Probability` | `probability` |
| `Owner` | `owner` |
| `Description`; `Next_Step` added below | `description` |

Stage map. The Zoho defaults are [W]; "Closed Lost to Competition" occurs in some accounts [W].

| Zoho stage | Template option |
| --- | --- |
| Qualification | `qualified` |
| Needs Analysis | `qualified` |
| Value Proposition | `qualified` |
| Identify Decision Makers | `qualified` |
| Proposal/Price Quote | `proposal` |
| Negotiation/Review | `negotiation` |
| Closed Won | `won` |
| Closed Lost, Closed Lost to Competition | `lost` |

This map joins four stages into one. In an empty workspace it is better to take over the customer's own
stages in their order and to map only the closed ones by `forecast_type` [D]. The template's `lead` has
no counterpart. Several pipelines become the choice field `pipeline` (M10).

**Leads to `lead`**

The template's `lead` is made for the inbox. It has `name` (required), `email`, `phone`, `channels`,
`last_message_at`, `last_message_preview`, `last_channel`, `assignee`.

| Zoho field | Key |
| --- | --- |
| `Full_Name`, else `Last_Name`, else `Company` | `name` |
| `Email` | `email` |
| `Phone`, else `Mobile` | `phone` |
| `Owner` | `assignee` |

**No home:** `Lead_Status`, `Lead_Source`, `Company`, address, `Rating`, `Description`. This loses what
makes a Zoho lead useful. Either add `status`, `source` and `company_name` as new fields, or offer to
bring leads in as contacts [D]. The template has **no lead status**, so no value map is possible. The
standard values are [M]: Attempted to Contact, Contact in Future, Contacted, Junk Lead, Lost Lead, Not
Contacted, Pre-Qualified, Not Qualified. ("Not Contacted" and "Qualified" occur in the vendor's
examples [S1].)

**Leave out converted leads** (`converted=false`): they already are contacts, companies and deals [D].

**Calls and Events to `interaction`**

| Zoho field | Key |
| --- | --- |
| module | `kind`: `call` for `Calls`, `meeting` for `Events` (`email` stays unused) |
| `Subject` / `Event_Title` | `subject` (required) |
| `Call_Start_Time` / `Start_DateTime` | `happened_at` (required) |
| start + `Call_Duration_in_seconds` / `End_DateTime` | `ends_at` |
| `Call_Type` | `direction`: Outbound to `outbound`, Inbound and Missed to `inbound` (values other than Outbound are [M]) |
| `Description`, `Call_Agenda`, `Call_Result`, `Venue` | `body`, joined |
| `Who_Id` | `contact` |
| `What_Id` | `company` or `deal`, by its module |

Planned calls and future meetings would also land here with a future `happened_at`. Decide in TIMPP
whether to leave them out or make planned calls tasks [D].

**Notes to `note`**

| Zoho field | Key |
| --- | --- |
| `Note_Title` + `Note_Content` | `body` (required), the title as the first line |
| `Owner` or `Created_By` | `author` |
| `Parent_Id` | `company`, `contact` or `deal`, by `module.api_name` |

Notes on leads, products and activities have no link in the template. Notes of a lead can go to its
contact when the lead was converted [D].

**Tasks to `task`**

| Zoho field | Key |
| --- | --- |
| `Subject` | `title` (required) |
| `Due_Date` | `due` |
| `Status` | `done`: true for Completed, else false. Other values [M]: Not Started, Deferred, In Progress, Waiting for input |
| `Priority` | `priority`: Highest, High to `high`; Normal to `medium`; Low, Lowest to `low`. Only "High" was seen at source [S1], the rest [M] |
| `Owner` | `assignee` |
| `What_Id` | `deal`, when it is a deal |
| `Who_Id` | `contact` |

No home: the text (`Description`), a task on a company, repeats.

**Quotes to `quote` and `quote_line`**

| Zoho field | Key |
| --- | --- |
| `Quote_Number` | `number` (the template numbers by itself; keep the old number) |
| `Deal_Name`, `Account_Name`, `Contact_Name` | `deal`, `company`, `contact` |
| `Quote_Stage` | `status`: Draft to `draft`; Negotiation, Delivered, On Hold to `sent`; Confirmed, Closed Won to `accepted`; Closed Lost to `declined`; past `Valid_Till` and open to `expired`. "Delivered" was seen [S1], the rest [M] |
| `Created_Time` (date) | `issued_on` |
| `Valid_Till` | `valid_until` |
| `Terms_and_Conditions`, `Description`, `Subject` | `notes` |
| computed | `total` |
| line `Sequence_Number` | `quote_line.position` |
| line `Product_Name` (its name) | `quote_line.product` (required) |
| line description | `quote_line.description` |
| line `Quantity` | `quote_line.quantity` (required) |
| line `List_Price` | `quote_line.unit_price` (required) |
| line `Discount` | `quote_line.discount_pct`, an amount turned into a percentage |
| computed | `quote_line.amount` |

`total` is the sum of the lines. Zoho's `Grand_Total` also has tax, a discount on the whole quote and an
adjustment, so **the two will differ**. The report must compare with the sum of the lines, or show the
difference [D].

**No home in the template:** Products, Price Books, Campaigns, Vendors, Orders, Invoices, Cases,
Solutions, custom modules, e-mails, attachments (only when the record type has an attachment field),
the second phone and address, the parent company, contact roles, history. Old owners who are not
invited stay as a name in "Other imported details" (M10).

## 6. What the platform's owner must do before a live test

1. **A Zoho account and a CRM organisation**, in the **EU** data centre. The Free edition is enough for
   sign-in and lists [D]; a trial of a higher edition is needed for several pipelines and custom
   modules [M]. A free developer edition is said to exist [M].
2. **Register the app** at `https://api-console.zoho.com` [S1] as "Server-based Application", with a
   name, a home page and the redirect address [S2]. No cost was found [M].
3. **Switch on the data centres** in the app's settings, and choose one secret for all of them [W]. If
   that choice is not there, hand over one secret for each data centre.
4. **A second small account in the US data centre**, to prove that the choice of host works [D].
5. **Sample data:** some records in every module, a custom field of each type, two pipelines, tags, a
   note with a file, a quote with two lines, a deleted record, å, ä and ö in names, and a contact with a
   comma in its name [D].
6. **Two exports by hand and one backup**, with the user's language once in English and once in Swedish.
   Hand them to the builder: they are the only way to settle section 2.4 [D].

**Check live, in this order:** does the scope list need commas; is PKCE accepted; what are `location`,
`accounts-server` and `api_domain`; does `If-Modified-Since` work on the list; export headers and their
language; date form in the CSV; file names in the backup; what a 429 looks like.

**Review and partner programme.** No review was found for an app that a customer connects by OAuth.
Listing in Zoho Marketplace is a separate, optional path with its own vendor agreement [W]; we do not
need it [D]. Whether an app without review shows a warning or has a limit on companies was not found.

**Terms: ask before launch.** Zoho's general terms list, among things that are not allowed, use of the
services "for any form of competitive or benchmarking purposes" [W]. The same list forbids offering a
service based on theirs without written permission [W]. The CRM terms forbid using functions that the
API documentation does not show [W]. The full text could not be read. The developer terms, on the
other hand, say that competing apps are to be expected [W].

How we read it [D]: a customer who fetches their own data with a documented API is the normal use, and
in the EU they have rights of their own to take their data with them (GDPR article 20; the Data Act on
switching between cloud services [M]). But **we** hold a developer account and are a competing CRM.
This needs a person who reads the terms, best a lawyer, before the connector goes live. The export
bundle has no such question: the customer makes it and gives it to us. It should stay the first way.

## 7. Official SDK and OpenAPI

| What | Where | Version | Licence | Mark |
| --- | --- | --- | --- | --- |
| OpenAPI files, one per resource, with notes and examples | `github.com/zoho/crm-oas`, folder `v8.0` | commit `389119c`, 11 December 2026 | **none stated**: no licence file, nothing in the README | [S1] |
| TypeScript SDK | `github.com/zoho/zohocrm-typescript-sdk-8.0`, npm `@zohocrm/typescript-sdk-8.0` | 4.0.0, 15 October 2026 | Apache-2.0 (licence file, README and npm) | [S2][S4] |
| Node.js SDK | `github.com/zoho/zohocrm-nodejs-sdk-8.0`, npm `@zohocrm/nodejs-sdk-8.0` | 6.0.0, 21 November 2026 | Apache-2.0 | [S4][S5] |
| Java, Python, PHP SDKs | `github.com/zoho/zohocrm-java-sdk-8.0`, `…python…`, `…php…` | changed 15 December, 21 and 27 November 2026 | Apache-2.0 (licence files) | [S5] |
| Notes for coding assistants | `github.com/zoho/crm-skills` | commit `72dc3fb`, 18 September 2026 | none stated | [S3] |

- **No licence means: do not copy.** Read the OpenAPI files for names and shapes; copy no text, schema or
  example into the repository, and make no client from them [D].
- The SDK may be read. Do not install it: every call goes through our gate (M13), and it brings `mysql`,
  `winston`, `ts-node` and an old `got` as dependencies [S4].
- The TypeScript SDK sends its own calls to hosts by data centre, but it cannot be told about the
  Emirates or the UK [S2].

## 8. Sources

### Read on 21 December 2026

| No. | Source |
| --- | --- |
| S1 | `https://github.com/zoho/crm-oas` at commit `389119c`: `README.md`, `python/sample_api_runner.py`, and in `v8.0/` the folders `record`, `modules`, `fields`, `layouts`, `pipeline`, `tags`, `users`, `roles`, `user_groups`, `org`, `currencies`, `notes`, `related_notes`, `related_records`, `related_lists`, `attachments`, `record_photo`, `files`, `coql`, `bulk_read`, `pick_list_values`, `global_picklists`, `deal_contact_roles`, `email_templates`, `inventory_templates`, `apis`; server lists and scopes of all folders |
| S2 | `https://github.com/zoho/zohocrm-typescript-sdk-8.0` at commit `0bc26ed`: `README.md`, `LICENSE`, `versions/4.0.0/README.md`, and in `versions/4.0.0/` the data centre files (`routes/dc`), the token class, `utils/util/constants.ts`, the record field list, the record and backup operations. Its host names were compared with those in the other four SDKs: the same |
| S3 | `https://github.com/zoho/crm-skills` at commit `72dc3fb`: `skills/zoho-crm/references/api.md`, `skills/zoho-crm/assets/coql/coql-limitations.dou.md` |
| S4 | `https://registry.npmjs.org/@zohocrm/typescript-sdk-8.0`, `https://registry.npmjs.org/@zohocrm/nodejs-sdk-8.0` (and the "9.0" names, which do not exist) |
| S5 | Licence files, host tables and the latest change date of `zoho/zohocrm-nodejs-sdk-8.0`, `zohocrm-java-sdk-8.0`, `zohocrm-python-sdk-8.0`, `zohocrm-php-sdk-8.0` on GitHub |

### Not reached (host refused by the session's network rules)

Tried and refused: `www.zoho.com` (`multi-dc.html`, `api-limits.html`, `get-records.html` and
`scopes.html` below `/crm/developer/docs/api/v8/`), `help.zoho.com` (Export CRM Data),
`zohowebstatic.com` (a training PDF on data administration), and two guides of other companies
(`blackbadger.biz`, `clonepartner.com`).

The facts marked [W] come from search results about these pages. Open them first when the network
allows it:

- `https://www.zoho.com/crm/developer/docs/api/v8/` with `multi-dc.html`, `api-limits.html`,
  `status-codes.html`, `get-records.html`, `get-notes.html`, `auth-request.html`, `access-refresh.html`,
  `token-validity.html`, `scopes.html`, `field-meta.html`, `create-custom-field.html`,
  `backup-overview.html`, `get-backup-urls.html`, `schedule-data-backup.html`,
  `bulk-read/limitations.html`, `bulk-read/download-result.html`
- `https://www.zoho.com/accounts/protocol/oauth/multi-dc.html`, `…/oauth/token-limits.html`,
  `…/oauth/web-apps/authorization.html`
- `https://www.zoho.com/forms/help/restapi/v1/introduction/` (the Emirates' hosts)
- `https://help.zoho.com/portal/en/kb/crm/data-administration/export-data/articles/export-crm-data`
- `https://help.zoho.com/portal/en/kb/crm/data-administration/data-backup/articles/requesting-data-backup`
- `https://help.zoho.com/portal/en/community/topic/how-to-change-export-csv-column-name-to-api-name`
  (headers in Japanese)
- `https://help.zoho.com/portal/en/community/topic/enhanced-data-export-features-xlsx-format-custom-character-encoding-and-selective-record-export`
- `https://www.zoho.com/terms.html`, `https://www.zoho.com/crm/terms.html`,
  `https://www.zoho.com/developer/terms.html`, `https://www.zoho.com/marketplace/vendor-agreement.html`
