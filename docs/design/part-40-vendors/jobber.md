# Jobber: what the import can read

## In short

- **A terms problem comes first.** Jobber's Terms of Service bar staff, contractors, agents and affiliates of any company that offers job tracking and customer management software for home service businesses from using the service without Jobber's written permission [E1]. Our product may well count as one. The owner must settle this before we open an account or register an app (section 6).
- **Strangers cannot connect freely.** An unreviewed (Draft) app is blocked once it is connected to more than 5 paying Jobber accounts. More needs Jobber's approval [E2]. Plan the file route first and treat the API route as conditional.
- **There is an API**: one GraphQL address for all accounts, with OAuth 2 and rotating refresh tokens. It covers every object we asked about [J][E3][T1].
- **By hand** the customer gets one CSV per subject: clients, five work reports and the price book. Notes, photos and files have no account-wide export that we found (section 2.4).
- **The client file has one row per property, not per client** [T4][T5]. Group rows by the first half of `J-ID`.
- **Changes since a time** work by `updatedAt` for clients, requests, quotes and invoices. Jobs, visits, tasks, properties, products and users need another way [J][T1].
- **Jobs, visits, invoices and properties have no record type today.** They are the core of a Jobber account. Without new types most of the history is lost (section 5).
- **Home addresses have no field**: `contact` has no address field, and most Jobber clients may be private persons.
- **Weak spot of this note:** Jobber's own hosts were not reachable, so no Jobber web page was read in full. Exact field names come from Jobber's own but old schema file and from other people's code.

### How facts are marked

| Tag | Meaning |
| --- | --- |
| [J] | Read at source: Jobber's own app template on GitHub, with a full GraphQL schema file. **Old**: last commit 16 January 2023; the app pins API version `2022-03-10`. The schema file does not state its own version. |
| [J2] | Read at source: Jobber's own `grok-bot-mcp` repository, 2026 |
| [E1]…[E24] | Only a search tool's summary or excerpt of a Jobber page, not the page itself. Numbers in section 8 |
| [T1]…[T9] | Read at source, but a **third party's** code or page, not Jobber. Numbers in section 8 |
| [TE] | Third party, search excerpt only |
| [M] | From memory, not checked |
| [Own] | Our own conclusion or proposal, not a vendor fact |

A name marked only [J] may have changed since. The first build step is to read the live schema: the docs panel of Jobber's GraphiQL shows it whole [E4]. One third party says the schema can also be introspected without signing in [T1].

## 1. Who uses it and what a small company keeps in it

Jobber is made for home service businesses: cleaning, plumbing, heating, electrical, lawn care, painting and the like [T9]. The work flows from request to quote to job to visits to invoice [M].

| Jobber's word | What it is |
| --- | --- |
| Client | A person or a company (`isCompany`). May be a lead (`isLead`) or archived (`isArchived`) [J]. Has several emails and phones [J] |
| Contact | An extra person on a client (spouse, tenant, office), with a role and a billing flag. A property can have its own contacts [E5] |
| Property | A place where work is done. A client has none, one or several [E5] |
| Request | An incoming enquiry, often from a web form. May have an assessment (a site visit before quoting) [J][E6] |
| Quote | An offer with line items, deposit, discount and tax [J] |
| Job | The agreed work, one-off or recurring [J] |
| Visit | One booked occasion of a job [J] |
| Invoice | Bill with line items and payment records [J] |
| Task, Event | Calendar entries that are not visits. A task may point to a client and a property [J] |
| Note | Text with optional files, on a client, request, quote, job or invoice [J] |
| Products & Services (Pricebook) | The price list [E7] |
| Team member (user) | Staff, with contact details and rights [J] |
| Custom field, Tag | Custom fields on clients, properties, quotes, jobs, invoices and team members [J][E8]. Tags on clients [J] |

There is no "deal" and no sales pipeline that a company names itself in the schema we read [J]. The statuses are fixed.

## 2. Export by hand

### 2.1 Where to click

| Subject | Path on Jobber.com | Result |
| --- | --- | --- |
| Clients | Clients > More Actions > Export Clients, then VCard or CSV. Admins and the account owner only. Can be limited by tag [E9] | Sent by email. Up to 1,500 clients a file; larger lists come as several files [E9]. One third party counts 1,500 **rows** [TE] |
| Quotes, One-off jobs, Recurring jobs, Visits, Invoices, Requests, Clients report | Insights > Reports > the report > Export > "All Columns" or "Selected Columns" [E10] | One CSV per report, emailed to the sign-in address, usually within 15 minutes. Not possible in the phone app [E10] |
| Products and services | Settings > Products & Services > Export to CSV, or Pricebook > More Actions (two help pages differ) [E7] | CSV by email, at most 1,500 items a file [E7] |

Tell the customer three things:

- Choose "All Columns". "Selected Columns" gives only what is on the screen [E10].
- Widen the report's date range first [Own]. Reports have date filters [E11].
- Send every file of a split export.

Taxation, Waypoints and Job Follow-ups reports cannot be exported [E10]. Salesperson columns need the Connect, Grow or Plus plan. Job costing columns need Grow or Plus [E10].

### 2.2 File form

| Question | Answer |
| --- | --- |
| File names | Not found |
| Encoding | Not found at Jobber. A third-party importer reads UTF-8 and falls back to Windows-1252 for files re-saved by Excel [T5] |
| Separator | "CSV" [E9]. Comma is assumed [M]; detect it |
| Dates | Not found at Jobber. A third party reports that a real export wrote dates in the account's own form, day first, for a US account [T5]. Do not guess from the country: test the whole column |
| Numbers | The symbol sits in the header, as in `Total ($)` [E12]. Decimal and thousand signs in cells: not found. A visit's scheduled duration is a decimal number of hours; `Time tracked` is `HH:mm` [E13] |
| Yes/no | `true` / `false` in the client file [T4]. `yes` / `no` for `Visit completed` in the visits report [E13] |
| Several values in a cell | Client file: emails separated by comma, phones by semicolon [T4]. Line items in the invoice report: one cell, each with quantity and total in brackets [T5] |

### 2.3 Column headers

**Client file.** Jobber's help says it holds tags, property addresses, contact details and custom fields [E9], but we found no list. The headers below are as an importer project wrote them down from one real export of 39 columns (37 fixed names and two kinds of custom field column) [T4], filled out from a second project's list [T5]. Neither is Jobber.

- Identity: `J-ID`, `Is Company?`, `Display Name`, `Company Name`, `Title`, `First Name`, `Last Name`
- Contact: `E-mails`, `Main Phone #s`, `Mobile Phone #s`, `Home Phone #s`, `Work Phone #s`, `Fax Phone #s`, `Other Phone #s`, `Text Message Enabled Phone #`
- Other: `Tags`, `Lead Source`, `Created Date`, `Archived`
- Switches: `Receives automatic visit reminders?`, `Receives automatic job follow-ups?`, `Receives automatic quote follow-ups?`, `Receives automatic invoice follow-ups?`
- Property: `Service Property Name`, `Service Street 1`, `Service Street 2`, `Service City`, `Service State`, `Service Zip code`, `Service Country`
- Billing: `Billing Street 1`, `Billing Street 2`, `Billing City`, `Billing State`, `Billing Zip code`, `Billing Country`
- Custom fields: `CFT[<name>]`, `CFS[<name>]`, `PFT[<name>]` [T4][T5]. We read `C` as client, `P` as property, `T` as text and `S` as a drop-down list [Own]. Other letters are likely; accept any `CF?[…]` and `PF?[…]`.

Rules for this file:

- `J-ID` is `<client number>_<property number>` [T4]; Jobber's help confirms two numbers joined by an underscore and spells it `J_ID` [E14]. Accept both spellings.
- A client with several properties appears on several rows [E9]. A `J-ID` may end in the underscore when there is no property [T5].
- The number in `J-ID` is not the encoded id of the API as such. Whether one can be turned into the other was not found. This matters if a company starts with files and later connects.
- `Zip` / `State` may read `Postal Code` / `Province` in other countries [Own]; the import help uses both forms [E14].
- `Company Name` may hold door codes or other remarks instead of a company. Use `Is Company?` first [T4].

A third party reports a second form of the client headers, each starting with `Client`, in a sample file in Jobber's help [TE]. Not checked.

Jobber's **import** headers are a fallback dictionary, because old Jobber files get reshaped to them: `First name`, `Last name`, `Full name`, `Company name`, `Is Company`, `Main Phone`, `Home Phone`, `Work Phone`, `Mobile Phone`, `Fax`, `Other Phone`, `Text Message Enabled Phone Number`, `Email`, `Street`, `City`, `Province/State`, `Postal Code`, `Country`, billing address columns, `Account Balance`, `Archived`, `Note`, `Tags`, `Lead Source` [E14]. Exact capitals not confirmed.

**Reports.** These are the column names of Jobber's help pages as the search tool gave them. The header text of a real report file was not seen by us nor by the third party that built on the same pages [T5]. The lists may be incomplete. Match without regard to capitals, spaces, `#` and `($)`.

| Report | Columns found |
| --- | --- |
| Quotes [E12] | `Quote #` (always present), `Client name`, `Client email`, `Client phone`, service street, city, state/province, `Service ZIP`, `Salesperson`, `Title`, `Status`, `Line items`, `Subtotal ($)`, `Total ($)`, `Discount ($)`, `Required deposit ($)`, `Collected deposit ($)`, `Job #s`, `Sent to`, `Sent by user`, `Viewed in client hub`, `Drafted date`, `Sent date`, `Changes requested date`, `Approved date`, `Converted date`, `Archived date`, custom fields. `Sent by user` and `Viewed in client hub` are named so only in [T5] |
| Requests [E6] | requested date, `Client name`, `Client email`, `Client phone`, service address, request title, `Status`, `Assessment date`, assigned to, `Quote #s`, `Job #s`, answers to form questions. Exact text of the untagged names: not found |
| One-off jobs [E11] | `Job #`, `Title`, `Created date`, `Schedule start date`, `Closed date`, `Client name`, `Client email`, `Client phone`, `Lead source`, billing address, `Service street`, service city, `Service state/province`, service ZIP, `Visits assigned to`, `Line items`, `Total revenue ($)`, `Invoice #s`, `Quote #`, `Quote discount ($)`, `Online booking`, custom fields. With job costing: `Expenses total ($)`, `Time tracked`, `Labour cost total ($)`, `Line item cost total ($)`, `Total costs ($)`, `Profit ($)`. `Quote discount ($)` and `Total costs ($)` are spelled so only in [T5] |
| Recurring jobs [T5] | `Job #`, `Job title`, client name, email, phone, service and billing address, `Billing type`, `Automatic invoicing`, `Visits assigned to`, `Line items`, `Total ($)`, `Completed visits`, `Number of invoices`, `Schedule start date`, `Schedule end date`, closed date, custom fields. The headers for visit frequency and billing frequency: not found |
| Visits [E13] | `Job #`, `Date`, `Visit title`, `Client name`, `Client email`, `Client phone`, service address, `Visit completed`, `Assigned to`, `Line items`, `One-off job ($)`, `Visit based ($)`, `Scheduled duration`, `Time tracked`, `Job type`, job custom fields. No start time and no completion date were found. `Visit based ($)` is spelled so only in [T5] |
| Invoices [E15] | `Invoice #` (always present), `Client name`, `Client email`, `Sent to`, `Billing street` and the rest of the billing and service address, `Subject`, `Created date`, `Issued date`, `Due date`, `Marked paid date`, `Days to paid`, `Visits assigned to`, `Job #s`, `Status`, `Line items`, `Total ($)`, `Tip ($)`, `Balance ($)`, `Tax (%)`, `Tax amount ($)`, `Deposit ($)`, `Discount ($)`, custom fields |
| Clients report [E16] | `Client`, `Lead source`, `UTM source`, `UTM medium`, `UTM campaign`, `UTM content`, `Sent quotes`, `Sent quotes ($)`, `Jobs`, `Jobs ($)`, `Sent invoices`, `Sent invoices ($)`, `Conversion rate`, `Payment method on file`. Not a replacement for the client file |
| Products and services [E7] | `Name`, `Description`, `Unit Price`, `Unit Cost`, `Taxable` (`TRUE`/`FALSE`), `Category`, `Active` (`TRUE`/`FALSE`). `Category` is `Service` or `Product` on one help page, `Service` or `Material` on the other. These are the **import** columns; that the export has the same ones is likely, not confirmed |

vCard: the fields in the card were not found.

**Language.** Jobber has English and Spanish [E17]. No Swedish version was found. Whether a Spanish user's files have Spanish headers was not found; ask for a test file.

### 2.4 What the export leaves out

- **Photos and files.** Files can be picked and downloaded inside one client's library only, not across clients; that library needs the Plus plan [E18]. A single note with five or more files can be sent as a zip [E19].
- **Notes.** No export of notes was found. Third parties disagree: some say notes on the client come along in one text cell, others say no notes come out [TE]. The 39-column file had no notes column [T4].
- **Payments.** The invoices report shows only the balance and the date marked paid [T5].
- **Tasks and events.** No report was found.
- **Client contacts** (the extra people). No column was found.
- **History**, such as sent messages and status changes: no column found, apart from the dates in the quotes report.
- **Line items as rows.** They sit in one cell; reading them back is fragile. Unit price is not shown there, only quantity and total [T5].

## 3. API for reading

### 3.1 Sign-in

| Item | Value |
| --- | --- |
| Flow | OAuth 2 authorization code. PKCE with S256 is described in Jobber's docs [E3]; one third-party client works without it [T2] |
| Authorize | `https://api.getjobber.com/api/oauth/authorize` [E3][T2] with `response_type=code`, `client_id`, `redirect_uri`, `state` [T2] |
| Token | `POST https://api.getjobber.com/api/oauth/token` with `grant_type` `authorization_code` or `refresh_token`, `client_id`, `client_secret` [E3][T2] |
| Code | Valid 10 minutes, one use [E3] |
| Access token | 60 minutes; the answer has `expires_in: 3600` [E3]. It is a JWT with `exp` [J] |
| Refresh token | No fixed lifetime found. Dies when the admin disconnects the app, on `appDisconnect`, when the client secret is made anew, or on a new sign-in after a scope change [E3] |
| Rotation | On by default. Must stay on for a published app. For apps made after 2 January 2024 the old token dies at once [E3] |

Consequence [Own]: refresh under one lock per connection, store the new refresh token before using the new access token, and never delete the stored token because one refresh failed. Another worker may have just rotated it; a third party had an outage from exactly this [T3].

**Scopes.** They are ticked on the app's page in the Developer Center and shown to the customer on the consent page [E3]. One client reports that there is no scope parameter in the address and that Jobber grants what is ticked [T6]; another does send one [T3]. We found **no official list of scope strings**. Outside sources write both `clients:read` [T2][T3] and `read_clients` [TE]. Take the exact names from the Developer Center.

Tick **read only** for these. The names are the labels third parties and excerpts give:

| Label | Needed for |
| --- | --- |
| Clients | clients, tags, and any client shown inside another object [T6] |
| Requests | requests [T6] |
| Quotes | quotes [T6] |
| Jobs | jobs and their lines [T6] |
| Scheduled Items | visits, assessments, tasks, events [T6] |
| Invoices | invoices [T6] |
| Users | team members, and who is assigned [T6][J] |
| Custom Field Configurations | definitions of custom fields. The label is confirmed for creating them [E8]; that reading needs it too is assumed |
| Products, properties, notes, payments, tax rates | Label not found; check in the Developer Center |

If a scope is missing, Jobber hides the object and adds an error text such as "An object of type User was hidden due to permissions", without an error code [T6]. Treat this as a hard stop for that object, or rows vanish unseen [Own].

### 3.2 Address, version, paging

- One address for all accounts: `POST https://api.getjobber.com/api/graphql` [E4][J]. The gate needs no special rule for it.
- Headers: `Authorization: Bearer <token>`, `Content-Type: application/json`, `X-JOBBER-GRAPHQL-VERSION: <date>` [E4][J]. The version header is required [E4].
- A version is supported for at least 12 months [E4]. Third parties add: reachable up to 18 months, then requests are **silently served by the oldest supported version**; a warning comes under `extensions.versioning` in the answer [T2][T3]. Log that warning.
- Newest version found: `2026-09-25`, in a third party's change log [T2]. Take the current one from Jobber's change log.
- Only breaking and "dangerous" changes are in that log, not additions [E4].
- Paging is by cursor: `first`, `after`, and in the answer `nodes`, `edges`, `pageInfo { hasNextPage endCursor }`, `totalCount` [J]. Without `first`, Jobber counts and returns at most 100 [E20]. A hard maximum for `first` was not found; third parties use 100 for light queries and 20 to 50 for heavy ones [T3][T6][T7].
- Ids are `EncodedId` strings [J]. `ProductOrService.id` was an `Int` in the old schema [J].
- `account { id name }` gives the connected company. Use its `id` to refuse a second connection to another account [Own].

### 3.3 Objects

The base is the old official schema [J]. "Now" marks what third-party code written for 2025 to 2026 versions shows [T1][T2][T3][T7].

| Object | List query | Changes since a time | Fields that matter |
| --- | --- | --- | --- |
| Clients | `clients(filter, searchTerm, first, after)` [J]; now also `sort` [T3] | `filter: { updatedAt: { after, before } }`, also `createdAt`, `isCompany`, `isLead`, `isArchived` [J][T1] | `id`, `isCompany`, `companyName`, `title`, `firstName`, `lastName`, `name`, `secondaryName`, `emails { address description primary }`, `phones { number description primary smsAllowed }`, `billingAddress { street1 street2 city province postalCode country }`, `isLead`, `isArchived`, `balance`, `tags`, `customFields`, `notes`, `noteAttachments`, `createdAt`, `updatedAt`, `jobberWebUri` [J] |
| Properties | `properties(filter: { clientId }, …)` [J]; on a client `clientProperties` [J][T7] | None; read all [J][T1] | `id`, `client`, `address { street1 street2 city province postalCode country }`, `isBillingAddress`, `taxRate`, `customFields` [J]; now `name`, `contacts { firstName lastName email phone }` [T3] |
| Requests | `requests(filter, searchTerm, …)` [J] | `updatedAt`, `createdAt` [J][T1] | `id`, `title`, `requestStatus`, `source`, `client`, `property`, `contactName`, `companyName`, `email`, `phone`, `requestDetails` (form answers), `assessment`, `quotes`, `jobs`, `notes`, `createdAt`, `updatedAt` [J] |
| Quotes | `quotes(filter, sort, searchTerm, …)` [J] | `updatedAt`, `createdAt`, `sentAt` [J][T1] | `id`, `quoteNumber`, `title`, `message`, `quoteStatus`, `client`, `property`, `request`, `jobs`, `amounts { subtotal discountAmount taxAmount depositAmount total }`, `discount { rate type }`, `taxDetails`, `lineItems`, `customFields`, `notes`, `transitionedAt`, `createdAt`, `updatedAt` [J]; now `salesperson`, `lastTransitioned { approvedAt changesRequestedAt convertedAt }`, and `sentAt` still in use [T3] |
| Quote lines | `quote.lineItems` [J] | With the quote | `id`, `name`, `description`, `quantity`, `unitPrice`, `totalPrice`, `category`, `taxable`, `optional`, `recommended`, `textOnly`, `linkedProductOrService` [J]; now `sortOrder` [T3] |
| Jobs | `jobs(filter, sort, searchTerm, …)` [J] | **No `updatedAt` filter.** Sort by `UPDATED_AT` `DESCENDING` and stop at the first older row [T1] | `id`, `jobNumber`, `title`, `instructions`, `jobStatus`, `jobType` (`ONE_OFF`, `RECURRING`), `billingType` (`FIXED_PRICE`, `VISIT_BASED`), `client`, `property`, `quote`, `request`, `lineItems`, `visits`, `invoices`, `visitSchedule`, `invoiceSchedule`, `startAt`, `endAt`, `completedAt`, `total`, `customFields`, `notes`, `createdAt`, `updatedAt` [J] |
| Visits | `visits(filter, sort, timezone, …)` [J] | Only `createdAt`, `startAt`, `endAt`, `completedAt` [J]. Edits are missed [T1]: read again a window by `startAt` [Own] | `id`, `title`, `instructions`, `startAt`, `endAt`, `allDay`, `isComplete`, `completedAt`, `visitStatus`, `job`, `client`, `property`, `assignedUsers`, `lineItems`, `invoice`, `createdBy`, `createdAt` [J] |
| Invoices | `invoices(filter, sort, searchTerm, …)` [J] | `updatedAt`, `createdAt`, `issuedDate`, `dueDate` [J][T1] | `id`, `invoiceNumber`, `subject`, `message`, `invoiceStatus`, `issuedDate`, `dueDate`, `receivedDate`, `client`, `jobs`, `amounts { subtotal discountAmount taxAmount depositAmount paymentsTotal invoiceBalance tipsTotal total }`, `lineItems`, `paymentRecords`, `customFields`, `notes` [J] |
| Tasks | `tasks(filter, sort, …)` now [T1][T3]. The old schema had only `task(id)` and `scheduledItems` with a required date range [J] | `createdAt` only [T1]; no `updatedAt` on a task in what we read [J][T1] | `id`, `title`, `instructions`, `startAt`, `endAt`, `allDay`, `isComplete`, `isRecurring`, `recurrenceSchedule`, `client`, `property`, `assignedUsers`, `createdBy` [J][T3] |
| Events | `scheduledItems(filter: { scheduleItemType, occursWithin { startAt endAt } })` [J] | No | `title`, `description`, `startAt`, `endAt`, `assignedUsers` [J] |
| Products | `products(…)` and `productOrServices(…)` [J]; now `products` with `filter`, `searchTerm` [T3][T7] | None; read all [T1] | `id`, `name`, `description`, `category` (`Product`, `Service`, `Package`), `defaultUnitCost` (this is the **price** the customer pays, as a third party uses it [T7]), `internalUnitCost`, `markup`, `taxable`, `visible` [J] |
| Users | `users(filter: { status })` with `ACTIVATED` or `DEACTIVATED` [J] | None; read all [T1] | `id`, `name { first last full }`, `email { raw }`, `phone { raw }`, `status`, `isAccountOwner`, `isAccountAdmin` [J] |
| Tax rates | `taxRates` [J] | None | `id`, `name`, `label`, `tax`, `default`, `components` [J] |

Things that differ between the old schema and today:

- Money moved under `amounts`. Do not use single money fields on quotes and invoices [J][T2].
- The connection `clientProperties` is safer than the list `properties` on a client: Jobber said the latter would change its form [J].
- On line items, `unitCost` and `internalCost` were removed in version `2023-08-18` [E4]. Use `unitPrice`.
- Extra people on a client: the feature exists [E5]. On a property the field is `contacts` [T3]. The field on `Client` was not found; look for it in the live schema.

**Money** is a `Float` in whole units [J]. Convert to minor units with rounding [Own]. The old schema has no currency field on the account, quote or invoice [J]; check the live schema, else take it from the workspace and let the person confirm.

**Status values** (lower case for all but visits):

| Field | Values |
| --- | --- |
| `requestStatus` | `new`, `unscheduled`, `upcoming`, `today`, `overdue`, `assessment_completed`, `completed`, `converted`, `archived` [J]; `needs_approval` added 2026-04-13 [E4] |
| `quoteStatus` | `draft`, `awaiting_response`, `changes_requested`, `approved`, `converted`, `archived` [J] |
| `jobStatus` | `requires_invoicing`, `archived`, `late`, `today`, `upcoming`, `action_required`, `on_hold`, `unscheduled`, `active` [J] |
| `visitStatus` | `ACTIVE`, `COMPLETED`, `LATE`, `TODAY`, `UNSCHEDULED`, `UPCOMING` [J] |
| `invoiceStatus` | `draft`, `awaiting_payment`, `paid`, `past_due`, `bad_debt` [J]; voided added 2026-05-12, exact spelling not seen [E4] |

Accept an unknown value and report it; Jobber adds values to these lists [E4].

**Custom fields.** Definitions: `customFieldConfigurations(filter: { appliesTo, valueType })` [J]. `appliesTo`: `ALL_CLIENTS`, `ALL_PROPERTIES`, `ALL_QUOTES`, `ALL_JOBS`, `ALL_INVOICES`, `TEAM`. `valueType`: `TEXT`, `NUMERIC`, `TRUE_FALSE`, `AREA`, `DROPDOWN`, `LINK` [J]. Each has `id`, `name`, `readOnly`, `sortOrder`, `transferable`, a default, and `dropdownOptions` for lists and `unit` for numbers and areas [J]. Values sit in `customFields` on the object, a union read with one fragment per kind [J]. The old kinds were `CustomFieldText { valueText }`, `CustomFieldLink { valueText valueUrl }`, `CustomFieldArea { valueArea { length width } }`, `CustomFieldNumber`, `CustomFieldSelect`, `CustomFieldBoolean`. **The last three were later removed from the union** [E4]. We did not find their new names. Read them from the live schema.

**Tags.** `client.tags { nodes { id label } }` [J]. We found no query that lists all tags; collect them from the clients [Own].

**Notes.** `notes` is a connection on client, request, quote, job, invoice and visit [J]. A note has `id`, `message`, `createdAt`, `createdBy`, `lastEditedBy` [J], now also `pinned` [T3]. On requests, quotes, jobs and invoices the list is a union that can also hold notes from earlier steps, such as a client note on a job [J]. So **de-duplicate notes by id** [Own]. Read `createdBy` with a fragment on `User`; it is no longer always a user [T3]. There is no `updatedAt` on a note in the old schema [J].

**Files.** `noteAttachments` on client, request, quote, job and invoice gives `id`, `fileName`, `contentType`, `fileSize`, `status` (`PROCESSING`, `READY`), `url`, `thumbnailUrl`, `createdAt`, `note { id }` [J]. The older `attachments` fields on the note itself are gone since version `2022-09-15` [E4]. How long a `url` lives and which host serves it was not found. That host must be added to the gate, so look at it in the first live test. Pictures on line items (`image`) and products (`fileAttachment`) are apart [J].

### 3.4 Limits

- Requests: 2,500 in 5 minutes [E20], per app and account [T8].
- Query cost: a pool of at most 10,000 points per app and account, refilled at 500 points a second [E20]. Read the numbers from the answer; do not fix them in code [Own].
- The cost is worked out from `first` times the fields asked for, and nested lists multiply. A query dearer than the whole pool never runs [E20].
- State in each answer: `extensions.cost.throttleStatus` with `maximumAvailable`, `currentlyAvailable`, `restoreRate` [J]; also `requestedQueryCost` [E20].
- When the pool is too low: a GraphQL error "Throttled" with `extensions.code` = `THROTTLED` [J][E20]. Look into the body, not only at the HTTP status [Own]. What the request limiter answers was not found; expect 429 [M].
- An expired token gives 401 [E3].

Advice [Own]: always send `first`, also on nested lists. Read clients, then properties, then the rest as flat lists with only the id of the parent. Fetch notes and lines in pages of about 20 parents. Page the inner lists too when `hasNextPage` is true.

### 3.5 Webhooks

`CLIENT`, `PROPERTY`, `REQUEST`, `QUOTE`, `JOB`, `VISIT`, `INVOICE` and others with `_CREATE`, `_UPDATE`, `_DESTROY`, and `APP_DISCONNECT`; signed in `X-Jobber-Hmac-SHA256`, answer within 1 second [E21][T1].

## 4. Settings worth bringing over

| Setting | How to read it | Worth it |
| --- | --- | --- |
| Stages | None to read. Statuses are fixed lists (3.3) | Use a fixed value map |
| Custom fields | `customFieldConfigurations` [J]; from files, only the names (`CFT[…]`) and the values seen | Yes. Type map: `TEXT` to text, `NUMERIC` to number (keep `unit` in the label), `TRUE_FALSE` to boolean, `DROPDOWN` to choice, `LINK` to url (the label is lost), `AREA` to text or two numbers [Own] |
| Users | `users` [J]; from files, only names in `Assigned to` and `Salesperson` | Yes, as people to invite, matched by email |
| Teams | Not found | |
| Rights | Four presets (Field crew, Senior field crew, Crew lead, Manager) or custom, per person [E22] | List only; never imported (part 40, section 1) |
| Tags | From clients | Yes, as options of `contact.tags` |
| Lead sources | `Lead Source` in the client file [T4]; `source` on a request [J]. The API field on a client was not found | As a choice field, if the owner wants it |
| Price list | `products` [J] or the products CSV | No record type for products today |
| Tax rates | `taxRates` [J] | No home today |
| Company details | `account { name companyDetails { … } }` with address, phone, email, website [J] | Yes, for the workspace |
| Templates | Quote templates, up to 30, on all plans [E22]; email and text templates [E22]. No way to read them by API was found | Rebuild by hand |

## 5. Mapping to the CRM template

Keys are those of `templates/crm/objects`. The mapping itself is our proposal [Own].

### 5.1 What has a home

| Jobber | Record type and field | Note |
| --- | --- | --- |
| Client with `isCompany` true | `company`, and one `contact` if a person is named | Else only `contact` |
| `companyName` / `Company Name` | `company.name` (required) | Fallback: `name` / `Display Name` |
| `firstName`, `lastName` | `contact.first_name`, `contact.last_name` | `last_name` is **required**, and Jobber allows a client with only a company or first name. Fallback in order: last name, first name, display name, email |
| `title` (Mr, Dr) | none | Not `contact.job_title` |
| `emails` | `contact.email`, `company.email` | One each. Take `primary`; put the others in a `note` or a new field |
| `phones` | `contact.phone`, `company.phone` | Same |
| `billingAddress` | `company.address` (one text) | **`contact` has no address field** |
| `tags` | `contact.tags` | Options today: `customer`, `partner`, `vip`, `newsletter`, `cold`. Add the others. `company` has no tags |
| `isLead` | tag, for example a new option `lead` | Not the record type `lead`: that one is built around inbox conversations |
| `isArchived` | none | Ask: skip, or bring over with a tag |
| Extra contacts | `contact` with `contact.company` | A role has no field. For a private client there is no company to hang them on |
| User | `company.owner`, `contact.owner`, `deal.owner`, `task.assignee` | Matched by email. One person only; Jobber allows several on a task or visit |
| Request | `deal` | `title` to `deal.name` (required; fallback client name), `client` to `deal.contact` / `deal.company`, form answers to `deal.description` |
| `requestStatus` | `deal.stage` (required) | `new`, `needs_approval`, `unscheduled`, `upcoming`, `today`, `overdue` to `lead`; `assessment_completed`, `completed` to `qualified`; `archived` to `lost`; `converted`: with a job `won`, else by the quote |
| Quote with no request | its own `deal`, or none | `quote.deal` may be empty |
| Stage from a quote | `deal.stage` | `draft`, `awaiting_response` to `proposal`; `changes_requested` to `negotiation`; `approved`, `converted` to `won`; `archived` to `lost` |
| `quoteNumber` / `Quote #` | `quote.number` | The field numbers itself; the import must be able to set the old number |
| Quote client | `quote.contact`, `quote.company` | |
| `quoteStatus` | `quote.status` | `draft` to `draft`; `awaiting_response`, `changes_requested` to `sent`; `approved`, `converted` to `accepted`; `archived` to `declined`. "Changes requested" and "archived" lose their meaning |
| `sentAt` or `createdAt` / `Sent date` | `quote.issued_on` | **Defaults to today** if empty: always set it |
| no expiry date found | `quote.valid_until` | **Defaults to one month from today**: set it empty on purpose |
| `title`, `message` | `quote.notes` | The quote has no title field |
| `amounts.total` | none | `quote.total` is computed from the lines, without tax or a discount on the whole quote. Totals will differ. Compare with `amounts.subtotal` in the report |
| `discount` (`Percent`) | `quote_line.discount_pct` on each line | A fixed amount (`Unit`) has no home; note it |
| Line `name` | `quote_line.product` (required) | |
| Line `description`, `quantity`, `unitPrice` | `quote_line.description`, `quote_line.quantity`, `quote_line.unit_price` | `quote_line.amount` is computed. Text-only lines need quantity and price 0 |
| Line order | `quote_line.position` | `sortOrder`, else the order given |
| Line `optional` | none | An optional line the client did not choose would raise the total. Leave it out and note it |
| Note on client | `note.body`, `note.author`, `note.contact`, `note.company` | The old date and an author without an account need a line in the text, unless the import can set the created date |
| Note on request or quote | `note.deal` | |
| Task | `task.title`, `task.due` (from `startAt`), `task.done` (from `isComplete`), `task.assignee`, `task.contact` | `due` is a date: the time is lost. `instructions`, repetition and property are lost. `priority` stays empty |
| Assessment, past | `interaction` with `kind` = `meeting`, `subject`, `happened_at`, `ends_at`, `contact`, `deal` | |

### 5.2 What has no home

| Jobber | What is lost today | What would hold it |
| --- | --- | --- |
| **Property** | Every service address beyond one company address, its name, its contacts and custom fields. For private clients, every address | New type "property" linked to contact and company. Smallest fix: an address field on `contact` |
| **Job** | What was agreed, price, repetition, billing, instructions, job notes, link from quote to work | New type "job" with lines. A closed job as a `won` deal keeps name, amount and client only |
| **Visit** | Schedule, who does it, done or not, visit lines | New type "visit". The template's `schedule_booking` has `title`, `starts_at`, `ends_at`, `status`, `customer_name`, `location`, `assignee`, but no link to a contact or job and no "done" status. It could take **future** visits only. Its `source` has no value for an import; `manual` is the nearest |
| **Invoice**, payment | Number, amounts, balance, due date, paid or not | Waits for the accounting parts (part 40, section 1). Until then keep the customer's own CSV files |
| Product / service | Price list | New type, or a list for `quote_line.product` |
| Client balance, reminder switches, time sheets, expenses, events, checklists | All | Left out |

Repeating jobs matter most to a cleaning or lawn company that switches [Own]. If they are not brought over, say so in the preview before the import starts, with the counts.

Custom fields on clients become fields on `contact` or `company`. Those on quotes go to `quote`. Those on properties, jobs and invoices have no home until the types exist.

## 6. What the platform's owner must do before a live test

1. **Settle the terms, first.** The competitor clause of the Terms of Service [E1] covers "view, access, or use". It also has the user warrant that they are no competitor and do not act for one [E1]. It may reach a developer account, a test account, and our staff signing in to a customer's account. The excerpt is from a page version that may be about four years old. Read the present page, and ask Jobber for written permission.
2. **Read the Developer Center terms.** They govern apps, separately from the main terms [E1]. We could not get their text. Look for limits on storing data, on moving data to another product, and on competing products.
3. **Never scrape.** Data mining and scraping are forbidden [E1]. A helper that clicks through a customer's account to fetch files is out.
4. **Make two accounts**: a Developer Center account, and apart from it a Jobber account for testing through the developer sign-up link. The test account lasts 90 days; more time by mail to `api-support@getjobber.com` [E4]. A price was not mentioned for either; not confirmed as free.
5. **Fill the test account** with made-up data: a company, a private client with two properties, a client with no last name, a request, quotes in every status with an optional line and a discount, a one-off and a repeating job, visits, invoices, tasks, notes with files, all six kinds of custom field. Do not use GraphiQL on an account that is connected for real: each session there makes the older refresh tokens invalid [E4].
6. **Choose the road:**

| Road | Limit | Demands |
| --- | --- | --- |
| Draft app ("custom integration") | 5 paying accounts, then blocked [E2] | No review. But the docs call this road open only to "specific, approved" customers and developers [E2] |
| Published in the App Marketplace | No such limit found | Two-factor sign-in, a square logo, rotation on, an `APP_DISCONNECT` webhook, a checklist, a live demo meeting, checks of connect, disconnect and reconnect, then typically 2 weeks of beta [E23]. Length of the review and fees: not found |

Reviewers refuse apps that ask for more scopes than they need [E3], so ask for read scopes only. They also check that clients are not doubled [E23]. No published rule was found against an app that helps a customer leave Jobber, nor one that allows it. Expect the question.

The customer owes nobody permission to download their **own** files, as far as we found. That makes the file route the safe start [Own]; still have the terms read for it. Which plans may connect apps was not found: apps set their own plan needs [E24].

## 7. Official SDK or OpenAPI description

| What | Where | Licence |
| --- | --- | --- |
| No client library for the API was found | | |
| App template with OAuth, paging and throttling, and a full schema file `db/schema.json` (old) | github.com/GetJobber/Jobber-AppTemplate-RailsAPI | MIT [J] |
| App template, front end | github.com/GetJobber/Jobber-AppTemplate-React | MIT, as GitHub shows it |
| Live schema | The docs panel in GraphiQL, from the Developer Center [E4] | Not stated |
| Jobber's own MCP server, `https://mcp.getjobber.com/mcp` | github.com/GetJobber/grok-bot-mcp [J2] | None shown. Its tools and terms were not looked at |

There is no OpenAPI description; the API is GraphQL only [E4].

## 8. Sources

All on 21 December 2026.

**Read in full or in the parts named (read at source)**

- [J] `https://github.com/GetJobber/Jobber-AppTemplate-RailsAPI` at `0456ed1`: README, service, queries, configuration, tests, and the types named here in `db/schema.json`
- [J2] `https://github.com/GetJobber/grok-bot-mcp` at `cce19a1`; also the page `https://github.com/GetJobber` (the 10 repositories shown of 66, and 6 pinned)
- Third parties, not Jobber, in the parts named:
  - [T1] `https://github.com/amp-labs/connectors` at `c8f8925`, folder `providers/jobber` (MIT)
  - [T2] `https://github.com/acaracappa/getjobber-cli` at `9041d31`: constants, queries, sign-in, start of the change log (MIT)
  - [T3] `https://github.com/bbuehne/jobber-graphql-client` at `9a0ef01`: queries, client, README (no licence file; read for names only)
  - [T4] `https://github.com/chris-712interactive/cleanScheduler`, `docs/product/tenant-customer-import.md` and pull request 217 (no licence file seen; header names only)
  - [T5] `https://github.com/natehall22/arx-internal-crm` at `5608e2e`, `docs/jobber-import.md`, `lib/jobber-import/columns.ts` and pull request 127 (no licence file seen; header names only). It says that its report headers come from Jobber's help, not from a real file
  - [T6] `https://github.com/claudiob/jbr` at `dca3003`, README in part (MIT)
  - [T7] `https://github.com/brevee12/spark-jobber-server` at `e7bbbcb`, `jobber/client.js` in part (no licence file; names only)
  - [T8] `https://github.com/maton-ai/api-gateway-skill`, `references/jobber/README.md`. Some of its field names contradict the schema; not used for names
  - [T9] `https://github.com/api-evangelist/jobber`, README

**Seen only as a search result summary or excerpt**

- [E1] `https://www.getjobber.com/terms-of-service/`
- [E2] `https://developer.getjobber.com/docs/custom_integrations/`
- [E3] `https://developer.getjobber.com/docs/building_your_app/app_authorization/`, `…/building_your_app/refresh_token_rotation/`, `…/docs/getting_started/`
- [E4] `https://developer.getjobber.com/docs/`, `…/docs/changelog/`, `…/using_jobbers_api/api_queries_and_mutations/`, `…/docs/getting_started/`, `…/building_your_app/testing_your_app/`
- [E5] Client basics, Properties: `https://help.getjobber.com/en/articles/client-basics/`, `https://help.getjobber.com/hc/en-us/articles/115010161128-Properties`
- [E6] `https://help.getjobber.com/hc/en-us/articles/17330334116503-Requests-Report`, `https://help.getjobber.com/en/articles/request-basics/`
- [E7] `https://help.getjobber.com/hc/en-us/articles/115009735848-Products-Services-List`, `https://help.getjobber.com/en/articles/pricebook/`
- [E8] `https://help.getjobber.com/hc/en-us/articles/115009735928-Custom-Fields`, `https://developer.getjobber.com/docs/using_jobbers_api/custom_fields/`
- [E9] `https://help.getjobber.com/hc/en-us/articles/115009619328-Export-Client-Information`, `…/360045644734-How-to-Make-Mass-Updates-to-Clients`
- [E10] `https://help.getjobber.com/en/articles/export-your-data-from-jobber/`
- [E11] `https://help.getjobber.com/hc/en-us/articles/360043189194-One-Off-Jobs-Report`
- [E12] `https://help.getjobber.com/hc/en-us/articles/18551924609815-Quotes-Report`
- [E13] `https://help.getjobber.com/hc/en-us/articles/22081958176407-Visits-Report`
- [E14] `https://help.getjobber.com/hc/en-us/articles/360034980534-Import-Clients`
- [E15] `https://help.getjobber.com/hc/en-us/articles/17291337236247-Invoices-Report`
- [E16] `https://help.getjobber.com/hc/en-us/articles/28490419170071-Clients-Report`
- [E17] `https://help.getjobber.com/en/articles/spanish-language-jobber-mobile-app-faq/`
- [E18] `https://help.getjobber.com/hc/en-us/articles/39800675084439-Files-and-Media-Library`
- [E19] `https://help.getjobber.com/hc/en-us/articles/360000110368-Notes-and-Attachments`
- [E20] `https://developer.getjobber.com/docs/using_jobbers_api/api_rate_limits/`, `https://developer.getjobber.com/docs/`
- [E21] `https://developer.getjobber.com/docs/using_jobbers_api/setting_up_webhooks/`
- [E22] `https://help.getjobber.com/hc/en-us/articles/29292809768983-Quote-Templates`, `…/115009568687-User-Permissions`, `…/360034694073-Variables`
- [E23] `https://developer.getjobber.com/docs/publishing_your_app/app_review_process/`, `…/app_listing_details/`
- [E24] `https://www.getjobber.com/pricing/` and help pages of single apps
- [TE] Third parties: `https://github.com/Brendan-S20/pal-primer/issues/857` (client header forms), `https://rubiconnect.com/en/guides/jobber-messaging-guide` (scope names), and guides on leaving Jobber, among them `https://saaspilotreview.com/export-clients-from-jobber/`, `https://smbcrm.com/blog/jobber-migration-keeping-jobs-quotes-and-clients/`

**Could not be reached**

- `developer.getjobber.com` and `help.getjobber.com`: this session's network does not allow them. `www.getjobber.com` was not tried after that.
- The text of the Developer Center terms: no search result showed it.
- `https://github.com/Brendan-S20/pal-primer`: not public to us (404).

**To check first when someone has access**

1. The present Terms of Service and the Developer Center terms.
2. The scope list in the Developer Center.
3. The live schema: custom field value kinds, contacts on a client, lead source, currency, the voided status, and `updatedAt` filters on jobs, visits and tasks.
4. One real export of each kind: header text, encoding, date form, notes column, Spanish user.
5. The host and lifetime of file addresses.
