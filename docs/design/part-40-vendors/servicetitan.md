# ServiceTitan: reading a customer's data

## In short

- **This changes the plan.** ServiceTitan's API terms forbid an application whose primary purpose is
  to move customers off ServiceTitan [E1]. An import for "switching in" is exactly that. Do not build
  the connected import of wave 2 (track TIMPV2) before a written yes from ServiceTitan or legal advice.
- An app for more than one customer needs ServiceTitan's written approval [E1]. The approved route is
  the paid partner programme with yearly certification [E2] [E3].
- **"Sign in once" does not hold.** There is no authorize screen. An administrator connects our app
  inside ServiceTitan, then gives us a client id, a secret and a tenant id [D4] [D5]. We must first
  add that customer's tenant id to our app [D3].
- ServiceTitan's help page says third parties may not use a customer's own app key [E4]. So "make your
  own key and paste it here" is not a way around the approval.
- **The usable door is files**, as long as we have not accepted the API terms; section 6.1 says why. Customers and jobs export from search as XLSX or CSV [E5] [E6] [T1];
  reports export as XLSX or PDF [E7]; the pricebook exports as an Excel template [E8].
- Technically the API is good: one fixed host, read-only scopes, export feeds with a continuation
  token, custom fields, tags, users and job files [D2] [P]. Section 3 is kept in case approval comes.
- No complete column list of the customer or job search export was found. A real export is needed.
- Vendor pages could not be opened from here. Section 8 says what each tag is worth.

**Tags.** All dates are 21 December 2026.

| Tag | Meaning |
| --- | --- |
| [D1] to [D9] | Read in full, but in a third party's copy of ServiceTitan's developer docs. The copy is old: it speaks of a 2022 date as still to come. Check each fact on the live portal |
| [P] | Read in a third-party npm package. Its index was generated from ServiceTitan's OpenAPI files, says the package. The names are therefore second-hand |
| [E1] to [E33] | Seen only as a search-result excerpt of a ServiceTitan page. The search tool shortens and rewords, so wording is not exact |
| [T1] to [T4] | Seen only as a search-result excerpt of a third party's page, not the vendor's |
| [R] | Read in this repository |
| [M] | From memory, not checked |
| [J] | Our own judgement or advice, not a vendor fact |

## 1. Who uses it and what a company keeps in it

Home-service contractors: heating and cooling, plumbing, electrical, roofing [M]. Mostly in the USA and
Canada [M]. It is sold by yearly contract and priced per technician, so very small firms are rare [M].

| Object | What it is |
| --- | --- |
| Customer | Who pays. Type is `Residential` or `Commercial` [D6] [P] |
| Location | Where the work is done. Every customer has at least one; a location has one customer [D6] |
| Contact | A person or a phone or email, on a customer or on a location. The same contact on both is two records [D6] |
| Lead | An inquiry that did not become a job; it has a follow-up date [D6] |
| Booking | An incoming request (web form, partner) that staff accept or dismiss [D6] |
| Job, appointment | The work order, and each visit of it, with assigned technicians [P] |
| Project | Groups several jobs [P] |
| Estimate | A quote with items; status Open, Sold or Dismissed [E9] [P] |
| Invoice, payment | The bill of a job, project or membership, and what was paid [P] |
| Membership | A service plan sold to a customer, with recurring services [P] |
| Pricebook | Services, materials and equipment in categories, plus discounts and fees [P] |
| Task | An office to-do, with its own types, sources and resolutions [P] |
| Technician, employee, business unit | Field users, office users, and the departments they belong to [P] |
| Tag type, custom field type | Shared tags and extra fields [P] |

## 2. Export by hand

### 2.1 Where the customer clicks

| What | Path | File |
| --- | --- | --- |
| Customers | Search, choose Customers, no filters, open the dropdown beside the search button, choose the export [E5] [E10] | XLSX or CSV [E5] [E6] |
| Jobs | Search for jobs, same dropdown [T1] | Excel [T1]; CSV follows from the search page [E6] |
| Any report | Run the report, Export [E7] | XLSX or PDF. Leave "Export only aggregated data" off to get single rows [E7] |
| Reports on a schedule | Saved report, More, Schedule [E11] | XLSX or PDF by email [E11] |
| Pricebook | Pricebook, Import/Export, export type "Pricebook (Settings, Materials and Part Link)" [E8] | Excel workbook [E8] |
| Everything, at the end | Ask ServiceTitan (section 2.4) | SQL Server backup, `.BAK` or `.MTF` [E12] |

- The search export needs the permission **Allow Exporting Search Results** [E6]. By default only the
  Administrator role has it [E13]. Tell the customer this first.
- Making custom reports depends on the customer's package [E14].
- A row limit for exports: **not found**. Compare the row count with the count on the screen.
- File names, character encoding, separator, date form and number form: **not found**. Let the file
  reader detect them. US forms are likely (month first, decimal point) [M].

### 2.2 Column headers found

These are column names given by help pages. Whether the file prints them letter for letter is **not
checked**. Reports let the person pick columns, so the order and set vary.

| Export | Columns found | State |
| --- | --- | --- |
| Customer search export | not found | Get a real file |
| Job search export | not found | Get a real file |
| Report "Customer List" | Customer ID, Customer Name, Type, Phone Number, Email, Full Address, Do Not Mail [E15] | Perhaps not complete |
| Report template "Customers", default | Customer Name, Full Address, Phone Number, Email [E16] | Tags can be added [E16] |
| Report template "Locations", default | Location ID, Location Name [E17] | Can add: Customer Name, Customer Address, Customer Type, Location Address, Location Phone [E17] |
| Report template "Jobs" | Job #, Job Type, Business Unit, Completion Date; can add Invoice #, Status, Jobs Total [E14] [E18] [E19] | From three pages; default set not confirmed. Custom fields of job, location and customer can be added [E14] |
| Report template "Estimates", default | Estimate id, estimate name, parent job number, opportunity number, opportunity status, estimate status, recommended flag, subtotal, sold-on date, sold by [E9] | Exact labels not found (these are descriptions) |
| Report template "Invoices", default | Invoice #, Job #, Job Type, Invoice Status, Total, Balance, Invoice Date, Customer Name, Location Address [E20] | |
| Leads, bookings, appointments, notes, tasks, memberships | not found | A "Customer Memberships" template exists with a Membership Status column [E16] |
| Technicians, employees, business units, tag types, custom field types | not found | Expect to copy these by hand |

Pricebook workbook. The set of columns varies with the account's settings [E21]:

| Sheet | Columns found (not complete) |
| --- | --- |
| Categories | Category1, Category2, Category3, CategoryType, Active, Description, one column per business unit [E8] |
| Services | Id, Category.Name, Code, Name, Item Description, Price, MemberPrice, AddOnPrice, AddOnMemberPrice, Cross Sale Group, Upgrades, AddOns, PaysCommission, Sold By %, PaysTechSpecificBonus, Taxable, IsTimeAndMaterial, IsLabor, Hours, MinimumLaborHours [E8] [E21] |
| Materials | Category.Name, Code, Name, Description, Account, Cost of Sales Account, Cost, Price [E8] |
| Equipment | Category.Name, Code, Name, Description, Price, MemberPrice, AddOnPrice, AddOnMemberPrice, UnitOfMeasure, IsInventory, Active, and vendor columns whose name starts with the vendor's name [E21] |

`Active` is written 1 or 0 on the Categories sheet [E8].

Traps:

- ServiceTitan also publishes column lists for files imported **into** it. Do not use them as export headers.
- An account may have a scheduled CSV feed over SFTP, one file each for invoices, customers, locations
  and jobs. It is for accounting and carries posted transactions only [E22]. Its headers: not found.
- One email cell may hold several addresses [E23].

### 2.3 Language of the headers

Swedish headers: not found. The office screens are English only [M]. The newer field app shows Spanish
on a Spanish device [E24], but exports are made in the office app. Expect English headers.

### 2.4 What the export leaves out, and the full copy

- Photos, forms and other files: a third party reports no account-wide photo export [T1].
- Notes and history: no export found. Custom fields: only through a report that adds them [E14].
- Relations: use reports with Customer ID and Location ID. Names alone do not link safely [J].
- ServiceTitan's "Open Data Pledge" promises export to CSV for customers who leave [E25]. A customer
  can point to it when asking for CSV files.
- After the contract ends, ServiceTitan exports the data on request with reasonable efforts, perhaps
  for a fee, and need not keep it longer than 60 days [E12]. The form named is a `.BAK` or `.MTF`
  file [E12]. **Our file readers cannot read that.** Tell customers to export before they give notice.

## 3. API for reading

Build this only after the approval of section 6.

### 3.1 How a customer connects, step by step

1. We create one app in the developer portal and choose its scopes. This gives the **app key** [D3].
2. The customer tells us their **tenant id**. We add it to the app in the portal. Until then their
   administrator cannot see the app [D3] [D4].
3. The customer's administrator opens Settings, Integrations, API Application Access [D8]. This needs
   the permission "Manage API Application Access" [D8].
4. They click Connect New App, choose our app, see the scopes and choose Allow [D4].
5. ServiceTitan shows a **client id** and a **secret**. The secret is made with Generate [E26].
6. They give us client id, secret and tenant id, "in a secure way" [D4]. We store them per connection.
7. To stop, they click Disable at the same place [D4].

What this means for the design [J]:

- The person never signs in on a vendor page and returns. "Signs in once" (part 40 summary) and "at
  most 3 things to do" (KIMP7) are not met. It takes a step of ours, an administrator and three pasted values.
- M9 is right that the host is fixed and that no new gate rule for hosts is needed [R] [D2].
- Decision TOAUS09 applies: the client id and secret belong to one **connection**, never to our
  platform [R]. Only the app key is ours and shared by all customers [D5].
- The sample token in the vendor's docs carries a tenant claim [D1]. Compare it with the typed tenant
  id before the first read, and refuse a difference. Check live that real tokens carry it.
- Disabling is the customer's act. No revoke call was found, so "tokens are revoked" at cut-over
  becomes: delete our copy and ask the customer to click Disable.

### 3.2 Sign-in and hosts

| Item | Production | Integration (test) |
| --- | --- | --- |
| Token address | `https://auth.servicetitan.io/connect/token` [D1] [D7] | `https://auth-integration.servicetitan.io/connect/token` [D1] [D7] |
| API host, same for all customers | `https://api.servicetitan.io` [D2] | `https://api-integration.servicetitan.io` [D2] |

- Flow: OAuth 2 client credentials only; no authorize address, no refresh token [D7].
- Token request: form POST with `grant_type=client_credentials`, `client_id`, `client_secret` [D1].
- The token lives 900 seconds. Keep and reuse it; token requests are throttled [D7].
- Every call: `Authorization` with the token, and `ST-App-Key` with the app key [D1]. The docs' example
  shows the bare token, though the token type is Bearer [D1]. Send `Bearer <token>` and check live [J].
- The app key is the same in both environments; client id and secret are not [D3] [D4].
- Paths look like `/crm/v2/tenant/{tenant}/customers` [P].
- Scopes cannot be changed once the app key exists; a change means a new app [D3]. Get the list right first.

### 3.3 Two ways to read a list

**Export feed** (`/export/` in the path). For full copies. It returns active, inactive and deleted
rows, without filters [D9].

- Query: `from`, `includeRecentChanges`. Answer: `hasMore`, `continueFrom`, `data` [P].
- Leave `from` out to start at the beginning. Then send the last `continueFrom` as `from` [P].
- `from` also takes a date such as `2020-01-01` [P]. That is the first "changed since".
- When `hasMore` is false, wait 5 to 10 minutes before asking again with the saved token [E27].
- `includeRecentChanges=true` is quicker but can repeat rows [P]. Rows need to be idempotent by id.
- No page size parameter exists on the feeds [P].

**Normal list.** For small reads and for objects without a feed.

- Query: `page` (from 1), `pageSize`, `includeTotal`, `sort` such as `+Id` [P]. Default size 50 [P].
- Largest page size is 5000, says an older portal page [E28]. Check per endpoint.
- Answer: `page`, `pageSize`, `hasMore`, `totalCount`, `data` [P].
- Changed since: `modifiedOnOrAfter`, `modifiedBefore`, `createdOnOrAfter`, `createdBefore`, in UTC [P].
- Customers and estimates return only active rows by default. Send `active=Any` for all [P].
- A changed contact does **not** change its customer's or location's modified date. Read contacts apart [D5].

### 3.4 Objects

Path is shown without `/tenant/{tenant}`, which follows `v2`. All names here are from [P].

| Object | Feed | Normal list | Scope |
| --- | --- | --- | --- |
| Customers | `/crm/v2/export/customers` | `/crm/v2/customers` | `tn.crm.customers:r` |
| Phones and emails of customers | `/crm/v2/export/customers/contacts` | `/crm/v2/customers/contacts` | `tn.crm.customers:r` |
| Locations | `/crm/v2/export/locations` | `/crm/v2/locations` | `tn.crm.locations:r` |
| Phones and emails of locations | `/crm/v2/export/locations/contacts` | `/crm/v2/locations/contacts` | `tn.crm.locations:r` |
| Contact persons | none | `/crm/v2/contacts`, then `/{contactId}/contact-methods` and `/{contactId}/relationships` | `tn.crm.contacts:r` |
| Notes on customers, locations, leads | none | `/crm/v2/customers/{id}/notes`, `/crm/v2/locations/{id}/notes`, `/crm/v2/leads/{id}/notes` | scope of the parent |
| Leads | `/crm/v2/export/leads` | `/crm/v2/leads` | `tn.crm.leads:r` |
| Bookings | `/crm/v2/export/bookings` | `/crm/v2/bookings` | `tn.crm.bookings:r` |
| Jobs | `/jpm/v2/export/jobs` | `/jpm/v2/jobs` | `tn.jpm.jobs:r` |
| Job notes | `/jpm/v2/export/job-notes` | `/jpm/v2/jobs/{id}/notes` | feed `tn.jpm.jobnotes:r`, list `tn.jpm.jobs:r` |
| Appointments | `/jpm/v2/export/appointments` | `/jpm/v2/appointments` | `tn.jpm.appointments:r` |
| Who goes to an appointment | `/dispatch/v2/export/appointment-assignments` | `/dispatch/v2/appointment-assignments` | `tn.dis.appointmentassignments:r` |
| Projects | `/jpm/v2/export/projects` | `/jpm/v2/projects` | `tn.jpm.projects:r` |
| Estimates with items | `/sales/v2/export/estimates` | `/sales/v2/estimates`, `/sales/v2/estimates/items` | `tn.sal.estimates:r` |
| Invoices | `/accounting/v2/export/invoices` | `/accounting/v2/invoices` | `tn.acc.invoices:r` |
| Invoice items | `/accounting/v2/export/invoice-items` | inside the invoice | `tn.acc.invoiceitems:r` |
| Payments | `/accounting/v2/export/payments` | `/accounting/v2/payments` | `tn.acc.payments:r` |
| Job files | none | `/forms/v2/jobs/{jobId}/attachments` | `tn.frm.jobs:r` |
| Tasks | none | `/taskmanagement/v2/tasks` | `tn.tsm.tasks:r` |
| Task types, sources, priorities | none | `/taskmanagement/v2/data` | `tn.tsm.data:r` |
| Memberships | `/memberships/v2/export/memberships` | `/memberships/v2/memberships` | `tn.mem.memberships:r` |
| Membership types | `/memberships/v2/export/membership-types` | `/memberships/v2/membership-types` | `tn.mem.membershiptypes:r` |
| Pricebook services | `/pricebook/v2/export/services` | `/pricebook/v2/services` | `tn.pb.services:r` |
| Pricebook materials | `/pricebook/v2/export/materials` | `/pricebook/v2/materials` | `tn.pb.materials:r` |
| Pricebook equipment | `/pricebook/v2/export/equipment` | `/pricebook/v2/equipment` | `tn.pb.equipment:r` |
| Pricebook categories | `/pricebook/v2/export/categories` | `/pricebook/v2/categories` | `tn.pb.categories:r` |
| Discounts and fees | none | `/pricebook/v2/discounts-and-fees` | `tn.pb.discountsandfees:r` |
| Calls | `/telecom/v2/export/calls` | `/telecom/v3/calls` | `tn.tlc.calls:r` |
| Technicians | `/settings/v2/export/technicians` | `/settings/v2/technicians` | `tn.stt.technicians:r` |
| Employees | `/settings/v2/export/employees` | `/settings/v2/employees` | `tn.stt.employees:r` |
| Business units | `/settings/v2/export/business-units` | `/settings/v2/business-units` | `tn.stt.businessunits:r` |
| Tag types | `/settings/v2/export/tag-types` | `/settings/v2/tag-types` | `tn.stt.tagtypes:r` |
| Job types | none | `/jpm/v2/job-types` | `tn.jpm.jobtypes:r` |
| Teams | none | `/dispatch/v2/teams` | `tn.dis.teams:r` |

`:r` marks the read scope; in the portal it is the choice "View" [D3] [P]. Choose View only.
Ask for the fewest scopes: the terms forbid asking for more than the app needs [E1].

### 3.5 Fields that matter

All from [P].

- **Customer:** `id`, `active`, `name`, `type`, `address` (`street`, `unit`, `city`, `state`, `zip`,
  `country`), `customFields`, `balance`, `tagTypeIds`, `doNotMail`, `doNotService`, `mergedToId`,
  `createdOn`, `modifiedOn`. The customer has no email or phone field, and one `name`, not first and last.
  Inactive usually means merged; follow `mergedToId`.
- **Customer contact (feed):** `id`, `customerId`, `type` (`Phone`, `MobilePhone`, `Email`, `Fax`),
  `value`, `memo`, `active`, `phoneSettings.doNotText`. It is one phone or email, not a person.
- **Contact person:** `id`, `name`, `title`, `isArchived`. A relationship has `relatedEntityId` and
  `typeSlug` (`customer`, `location`, `booking`).
- **Location:** `id`, `customerId`, `name`, `address`, `customFields`, `tagTypeIds`, `active`, `mergedToId`.
- **Lead:** `id`, `status` (`Open`, `Dismissed`, `Converted`), `summary`, `priority`, `customerId`,
  `locationId`, `followUpDate`, `campaignId`, `leadCustomerName`, `leadPhone`, `leadEmail`,
  `leadStreet`, `leadCity`, `leadZip`, `tagTypeIds`.
- **Booking:** `id`, `source`, `name`, `address`, `summary`, `start`, `jobId`,
  `status` (`New`, `Converted`, `Dismissed`, `Accepted`).
- **Job:** `id`, `jobNumber`, `customerId`, `locationId`, `jobStatus`, `jobTypeId`, `businessUnitId`,
  `summary`, `completedOn`, `total`, `invoiceId`, `estimateIds`, `soldById`, `tagTypeIds`, `customFields`.
  The feed types `jobStatus` as plain text; the status list in the same spec is `Scheduled`,
  `Dispatched`, `InProgress`, `Hold`, `Completed`, `Canceled`.
- **Appointment:** `id`, `jobId`, `customerId`, `appointmentNumber`, `start`, `end`,
  `arrivalWindowStart`, `arrivalWindowEnd`, `status` (`Scheduled`, `Dispatched`, `Working`, `Hold`,
  `Done`, `Canceled`), `specialInstructions`. The technician is in the assignment, `technicianId`.
- **Estimate:** `id`, `name`, `customerId`, `locationId`, `jobId`, `status` (`value`, `name`),
  `summary`, `createdOn`, `soldOn`, `soldBy`, `subtotal`, `tax`, `items`. Status names: `Open`, `Sold`, `Dismissed`.
- **Estimate item:** `id`, `sku` (`id`, `name`, `displayName`, `type`), `description`, `qty`,
  `unitRate`, `total`, `unitCost`, `itemGroupName`, `chargeable`.
- **Invoice:** `id`, `referenceNumber`, `invoiceDate`, `dueDate`, `subTotal`, `salesTax`, `total`,
  `balance`, `customer`, `location`, `job`, `items`, `customFields`. `total` is **text**, not a number.
- **Task:** `id`, `taskNumber`, `name`, `description`, `status` (`ToDo`, `InProgress`, `OnHold`,
  `Canceled`, `Completed`), `isClosed`, `completeBy`, `priority`, `assignedToId`, `customerId`,
  `jobId`, `comments`, `attachments`, `subTasksData`.
- **Membership:** `id`, `customerId`, `locationId`, `membershipTypeId`, `status` (`Active`, `Suspended`,
  `Expired`, `Canceled`, `Deleted`), `from`, `to`, `billingFrequency`, `nextScheduledBillDate`, `memo`.
- **Pricebook service:** `id`, `code`, `displayName`, `description`, `price`, `memberPrice`, `cost`,
  `taxable`, `hours`, `categories`, `active`. Materials and equipment add `unitOfMeasure` and vendor fields.
- **Employee and technician:** `id`, `userId`, `name`, `email`, `phoneNumber`, `businessUnitId`,
  `active`, `roleIds`; employees also `role`. These answers also hold home address and hourly
  rate. Drop those at the door and never stage them [J].
- **Business unit:** `id`, `name`, `officialName`, `email`, `phoneNumber`, `currency`, `active`.
- **Tag type:** `id`, `name`, `color`, `code`, `importance`, `active`. Records hold only the ids.
- **Note:** `id`, `text`, `isPinned`, `createdById`, `createdOn`, `modifiedOn`.
- **Call (v3 list, inside `leadCall`):** `id`, `receivedOn`, `duration`, `from`, `to`, `direction`
  (`Inbound`, `Outbound`), `callType`, `customer`, `agent`, `recordingUrl`.

Money comes without a currency on these records; `currency` of the business unit is the only one seen [P].
Ask the customer to confirm the currency [J]. Ids are 64-bit numbers [P]: read them as text [J].

**Custom fields.** A record holds `typeId`, `name`, `value` [P]. The types are listed at
`/crm/v2/customers/custom-fields`, `/crm/v2/locations/custom-fields`, `/jpm/v2/jobs/custom-fields`,
and the same ending under projects, invoices, payments, memberships, employees and technicians [P].
Each has `id`, `name`, `dataType` (`Text`, `Dropdown`, `Numeric`) and `dataTypeOptions` [P].

**Files.** The list of job files has no answer shape in the vendor's spec. The package's authors saw
`id`, `fileName`, `createdById`, `createdOn`, `title` in a live account [P]. The bytes are at
`/forms/v2/jobs/attachment/{id}`. They saw it answer 302 to a signed storage address [P]. That
storage host is not known: the gate allows fixed hosts only, so check this early. No list of files
on a customer or location was found.

**Reports by API.** `/reporting/v2/report-category/{report_category}/reports/{reportId}` lists a report's
`fields`, each with `name` and `label`; a POST to `.../data` runs it. Scope `tn.rpr.reports:r` [P].

### 3.6 Limits and webhooks

- Normal calls: 60 a second for each app and each tenant. Reports: the same report once a minute for
  each tenant [E29]. The older docs say 60 a second for each app [D5].
- When hit: 429 [T2]. A vendor text about the answer or about `Retry-After` was not found. The npm
  package obeys `Retry-After` if it is there [P]. Do so, with a growing wait as the fallback.
- Notes and job files cost one call for each record or job. Plan for that, not for the feeds [J].
- Webhooks: old ones took no new subscribers, and new ones had no date, in the old docs [D5]; not needed here.

## 4. Settings worth bringing over

| Setting | Where [P] | Bring it? |
| --- | --- | --- |
| Custom field types | the `custom-fields` lists above | Yes. `Text` to text, `Numeric` to number, `Dropdown` to choice with `dataTypeOptions` |
| Tag types | `/settings/v2/tag-types` | Yes, as choices of the contact's `tags`. Only those used on imported records |
| Employees, technicians | `/settings/v2/employees`, `/settings/v2/technicians` | As invitations. Both lists are needed; many technicians will not want a seat |
| Teams, business units | `/dispatch/v2/teams`, `/settings/v2/business-units` | Business unit as a choice field if there is more than one |
| Pricebook | `/pricebook/v2/...` | No product record type exists. See section 5 |
| Pipelines and stages | none found | Statuses are fixed by ServiceTitan. Project statuses: `/jpm/v2/project-statuses` |
| Job types, cancel and hold reasons | `/jpm/v2/job-types`, `/jpm/v2/job-cancel-reasons`, `/jpm/v2/job-hold-reasons` | Only if a job record type is made |
| Estimate templates | `/sales/v2/estimate-templates` | No home today |
| Campaigns | `/marketing/v2/campaigns` | A text or choice field for "source", if wanted |

By hand, custom fields are at Settings, Operations, Custom Fields [E30], and tags at Settings,
Operations, Tag Types [E31]. With files only, the person copies these or lets the columns show them.

## 5. Mapping to the CRM template

Record types and keys are those of `templates/crm/objects/*.json` [R]. The mapping is a proposal [J].

| ServiceTitan | CRM template | Remark |
| --- | --- | --- |
| Customer, `type` Commercial | `company` | |
| `name` | `company.name` | |
| `address` | `company.address` | Joined to one text |
| contact `Phone`, `MobilePhone` | `company.phone` | First active one |
| contact `Email` | `company.email` | First active one |
| Customer, `type` Residential | `contact` | |
| `name` | `contact.first_name`, `contact.last_name` | One text at the source. `last_name` is required: if it cannot be split, put all there |
| contact values | `contact.phone`, `contact.email` | |
| `address` | **no home** | `contact` has no address field. Add one, or every private customer loses the address |
| `tagTypeIds` | `contact.tags` | Present options: `customer`, `partner`, `vip`, `newsletter`, `cold`. Add the source's names. `company` has no tags field |
| Contact person `name`, `title` | `contact` with `job_title`, `company` | Linked through the relationship |
| Customer `balance`, `doNotMail`, `doNotService`, `creditLimit` | **no home** | `doNotMail` and `doNotText` are wishes of the person: keep them in new fields |
| Location | **no home** | See below |
| Lead `leadCustomerName` | `lead.name` | Required. Else the customer's name, else phone or email |
| `leadEmail`, `leadPhone` | `lead.email`, `lead.phone` | |
| Lead `status`, `summary`, `followUpDate`, `priority`, address | **no home** | `lead` has no such fields. Import `Open` leads only, or add fields |
| Lead `channels`, `last_channel` | leave empty | A phone call is not one of the options |
| Booking `New` | `lead` (`name`) | Skip the others; they became jobs or were dismissed |
| Estimate | `quote` | |
| `customerId` | `quote.company` or `quote.contact` | By customer type |
| `status` Open, Sold, Dismissed | `quote.status` `sent`, `accepted`, `declined` | Open may also mean never sent; `draft` is the other choice |
| `createdOn` | `quote.issued_on` | |
| `name`, `summary` | `quote.notes` | |
| `id` | `quote.number` | `number` counts by itself. Decide whether an import may set it |
| `subtotal`, `tax` | **no home** | `quote.total` is computed from the lines. Report a difference; tax has no field |
| Estimate item `sku.displayName` or `sku.name` | `quote_line.product` | Required |
| `description` | `quote_line.description` | |
| `qty` | `quote_line.quantity` | |
| `unitRate` | `quote_line.unit_price` | To minor units |
| order of the items | `quote_line.position` | |
| `total` | not written | `quote_line.amount` is computed |
| Open estimate, if wanted | `deal` with `stage` `proposal` | Off by default. `Sold` to `won`, `Dismissed` to `lost` |
| Job | **no home** | See below |
| Appointment, done | `interaction`, `kind` `meeting` | `subject`, `happened_at` from `start`, `ends_at` from `end` |
| Appointment, coming | **no home** by default | `schedule_booking` has fitting fields, but it belongs to online booking; mixing them needs a decision |
| Call | `interaction`, `kind` `call` | `direction` `inbound` or `outbound`; `happened_at` from `receivedOn` |
| Note on a customer | `note.body`, `note.author`, `note.company` or `note.contact` | `isPinned` is lost |
| Note on a location or job | `note` on the customer | Put the location's name or the job number first in the text |
| Task `name` | `task.title` | |
| `completeBy` | `task.due` | Date only |
| `isClosed` | `task.done` | |
| `assignedToId` | `task.assignee` | |
| `priority` | `task.priority` `low`, `medium`, `high` | The source's list is the customer's own; ask |
| `customerId` | `task.contact` | `task` has no company field, so tasks of commercial customers lose the link |
| Task `description`, `comments`, subtasks, files | **no home** | `task` has no text field |
| Job files | files on the customer's record | Jobs do not exist, so put the job number in the name |

**What would be lost today**

- **Locations (properties).** The largest loss. One landlord can have fifty addresses. A new record type
  "property" with a link to `company` or `contact` is needed.
- **Jobs and visits.** The work history: what was done, when, by whom. Needs "job" and "visit" types.
- **Invoices and payments.** No type. Balances would be lost. Keep the old PDFs or wait for accounting.
- **Memberships.** Running service plans with billing dates. Losing them costs the customer money. Say so in the preview.
- **Pricebook.** `quote_line.product` is free text; there is no product type.
- **Installed equipment, projects, forms, payroll, stock.** No type.

Until such types exist, a ServiceTitan customer gets an address book, quotes, notes and tasks. That is
not a full switch for a service company. The preview must say this in plain words.

## 6. Before a live test: owner work and terms

### 6.1 What the terms say

This is a reading of excerpts, not legal advice. Someone must read the live pages in full first.

| Point | Source |
| --- | --- |
| No application whose primary purpose is to migrate customers off ServiceTitan or a part of it: section 3.4, item 21. Section 3.4 leaves room for another written agreement with ServiceTitan | [E1] |
| No access to customer data outside the API, also not through a ServiceTitan customer: section 3.4, item 10 | [E1] |
| No sharing of account credentials with a ServiceTitan competitor | [E1] |
| A custom application may serve **one** customer. Serving several needs written approval | [E1] |
| Take only the least data and scopes needed for the approved function | [E1] |
| Do not combine data of several ServiceTitan customers, nor use one's data for another | [E1] |
| API data may not be used to train or measure AI systems | [E1] |
| ServiceTitan may take back permissions at any time for any reason | [E1] |
| Direct competitors may not access the service at all (main terms of use) | [E12] |

- A competing product as such is not forbidden today: the current terms say each side may develop
  competing products [E1]. The 2022 terms were stricter and barred competing applications [E32].
- A trade article says ServiceTitan cut off the partner Podium, with about 1,000 shared customers, after
  it began to sell a competing product with a migration team [T3]. Not confirmed by ServiceTitan here.
- The point about AI needs care: samples for the mapping task (M3) would be API data [J].
- Files the customer exports look safer, but they are **not clearly free**. The vendor itself promises
  export for leaving customers [E25]. But item 10 above, as the excerpt words it, could also cover a
  file that a customer hands to us. These are API terms, so they may bind us only once we accept them
  (by asking for developer access or making an app) [J]. That is one more reason not to register
  before a lawyer has read the terms. Our staff should still never sign in to a customer's
  ServiceTitan account [J].
- Franchise customers may need their franchisor's consent for mass exports [E12].

### 6.2 Steps, if the owner wants the connected import anyway

1. Ask ServiceTitan in writing (integrations@servicetitan.com is the address in the docs [D8]) whether a
   customer-started, read-only import into another product may be approved. Expect a no [J].
2. If yes: the Request Access form on the developer portal. ServiceTitan checks it and gives one integration
   environment with sample data [D8]. An older page speaks of 3 to 5 business days [E33]. Cost: not found.
3. For several customers: the partner programme. It has yearly dues by tier (Silver, Gold, Titanium), plus
   either a fee for each connected customer or a share of revenue. Amounts are in the order form and
   are not public [E2]. Apps are certified again every year [E2].
4. The programme also asks that ServiceTitan stays the main system of record and that data flows
   back to it [E3]. A one-way import to leave does not fit [J].
5. A developer never gets a production environment. Live data needs a real customer who connects us [D2] [D8].

A customer may build an app for itself with its own keys. Its help page ties this to the packages The
Works or Enterprise Plus, and to an app the customer hosts and controls [E4]. Package names may have
changed in 2026 [T4]. It is not a route for our hosted product.

### 6.3 Recommendation [J]

- Move ServiceTitan from "connected, wave 2" to "files, wave 1": a profile for the report exports and the
  pricebook workbook, with a guide of which reports to make and which columns to add.
- Do not register a ServiceTitan app before the question of 6.2 is answered. The same goes for the
  ServiceTitan part of TINT2 (part 37), which is another purpose but needs the same approval.
- Get one real export of each kind from a friendly customer, with the personal data replaced, to fix the headers.

## 7. Official SDK or OpenAPI

- Official SDK: **not found**. The npm packages seen under `@servicetitan` are screen components.
- Official OpenAPI: the developer portal has a page for each API; the npm package names the vendor files, for
  example `tenant-crm-v2.json`, `tenant-jpm-v2.json`, `tenant-salestech-v2.json`, `tenant-settings-v2.json` [P].
  Where to download them, and their licence: **not found**.
- Third party, for reading shapes only: `@masonlandcattle/servicetitan-sdk` 0.10.3, MIT. Its
  `docs/api-index.json` lists 603 operations of 25 specs, with scopes and schemas [P]. MIT covers the
  package; it does not settle the rights in the vendor's schema text. Copy nothing.
- Third party, second check: `servicetitan-node` 0.2.1, MIT. Its hosts and export paths agree with [P].

## 8. Sources

All on 21 December 2026.

### Read in full

Third party's copy of the vendor's developer docs, no licence seen, one commit. Base address:
`https://raw.githubusercontent.com/Personabo-Technologies/Service-Titan-Docs/master/`

| Tag | File |
| --- | --- |
| [D1] | `docs_get-going-first-api-call.md` |
| [D2] | `docs_get-going-environments.md` |
| [D3] | `docs_get-going-create-an-app.md` |
| [D4] | `docs_get-going-manage-client-id-and-secret.md` |
| [D5] | `docs_faqs-app-key-client-id-secret.md`, `docs_faqs-v2-api-and-web-hooks.md` |
| [D6] | `docs_api-resources-crm.md` |
| [D7] | `docs_oauth20.md` |
| [D8] | `docs_get-going-create-a-user.md`, `docs_get-going-getting-access.md` |
| [D9] | `docs_transactional-and-export-apis.md` |

### Read in part

- [P] npm `@masonlandcattle/servicetitan-sdk` 0.10.3 (registry.npmjs.org): the entries of the read operations and
  their schemas in `docs/api-index.json`; parts of `README.md` and `docs/usage.md`.
- npm `servicetitan-node` 0.2.1: start of `README.md`, hosts and export paths in `dist/index.js`.
- [R] `docs/design/part-40.md`, `docs/DECISIONS.md` (line TOAUS09), `templates/crm/objects/*.json`.

### Seen only as a search-result excerpt

ServiceTitan's own pages:

| Tag | Page |
| --- | --- |
| [E1] | https://www.servicetitan.com/legal/api-terms (one search dated it to April 2026) |
| [E2] | https://www.servicetitan.com/legal/app-marketplace-program-guide |
| [E3] | https://www.servicetitan.com/legal/partner-and-app-marketplace-agreement |
| [E4] | https://help.servicetitan.com/docs/understand-approved-integration-paths-in-servicetitan |
| [E5] | https://help.servicetitan.com/docs/exporting-a-list-of-all-customer-emails |
| [E6] | https://help.servicetitan.com/docs/en/use-search-in-servicetitan |
| [E7] | https://help.servicetitan.com/docs/run-report |
| [E8] | https://help.servicetitan.com/docs/pricebook-excel-template and https://help.servicetitan.com/docs/import-and-export-your-pricebook |
| [E9] | https://help.servicetitan.com/how-to/template-estimates |
| [E10] | https://help.servicetitan.com/problem-solution/what-is-the-process-for-exporting-a-list-of-customers-to-excel-in |
| [E11] | https://help.servicetitan.com/docs/measure-performance-and-make-decisions (or [E7]; the excerpt did not say which) |
| [E12] | https://www.servicetitan.com/legal/terms-of-use, with the versions `-apr-2024`, `-oct-2024` and `-jul-2026`. The 60 days come from the main page and April 2024; not seen in the July 2026 excerpt |
| [E13] | https://help.servicetitan.com/how-to/employee-permissions |
| [E14] | https://help.servicetitan.com/docs/jobs-report-template |
| [E15] | https://help.servicetitan.com/docs/customer-list-report |
| [E16] | https://help.servicetitan.com/docs/customers-report-template and https://help.servicetitan.com/v1/docs/customer-memberships-report-template |
| [E17] | https://help.servicetitan.com/roofing/docs/locations-report-template |
| [E18] | https://help.servicetitan.com/how-to/appointments-reporting |
| [E19] | https://help.servicetitan.com/docs/can-i-make-a-report-that-tracks-open-jobs-and-payment-status |
| [E20] | https://help.servicetitan.com/docs/invoices-report-template |
| [E21] | https://help.servicetitan.com/construction/docs/add-and-edit-items-with-the-pricebook-excel-template |
| [E22] | https://help.servicetitan.com/docs/general-csv-integration-guide (links to sample files; open them first) |
| [E23] | https://help.servicetitan.com/problem-solution/how-can-i-efficiently-separate-customer-emails-exported-from-servicetitan (title only) |
| [E24] | https://help.servicetitan.com/v1/docs/field-mobile-app-faq |
| [E25] | https://www.servicetitan.com/features/open-data-pledge |
| [E26] | https://help.servicetitan.com/docs/get-started-with-api-dev-portal-v2 |
| [E27] | https://developer.servicetitan.io/docs/apis/tenant-payroll-v2/endpoints/Export_Timesheets |
| [E28] | https://partnerapis.servicetitan.io/docs/timeouts-and-pagination/ |
| [E29] | https://help.servicetitan.com/docs/default-api-rate-limitsfor-regular-apis-and-reporting-apis |
| [E30] | https://help.servicetitan.com/docs/use-custom-fields |
| [E31] | https://help.servicetitan.com/how-to/add-tag-types |
| [E32] | "API Terms of Use", version of September 2022, a PDF on assets.ctfassets.net |
| [E33] | https://partnerapis.servicetitan.io/docs/getting-access/ |

Third parties:

| Tag | Page |
| --- | --- |
| [T1] | https://origindatapartners.com/guides/export-servicetitan-data |
| [T2] | https://servicepytan.readthedocs.io/en/latest/_sources/troubleshooting.md.txt |
| [T3] | https://www.saastr.com/servicetitan-just-shut-off-podiums-integration-for-1000-shared-customers-agents-turned-a-9-year-partner-into-a-direct-competitor/ |
| [T4] | https://serviceprostack.com/servicetitan-pricing/ |

### Could not be reached

This environment's network has no way to these hosts: developer.servicetitan.io,
help.servicetitan.com, www.servicetitan.com, origindatapartners.com. No page of them was opened.

To open first, once somebody can: [E1] in full, [E4], [E2], and the sample files of [E22].
