# Housecall Pro: what an import can read

Vendor note for part 40 (`docs/design/part-40.md`). Written 21 December 2026.

**How to read the tags**

- **[E1], [E2] …** Seen only through a web search: the search tool's excerpt or summary of the
  vendor's own page, source number in section 8. The page itself was not opened. A name can be
  slightly off, and a page can say more than the excerpt did.
- **[T1] to [T4]** Read at source, but the source is a **third party**: open-source client code or a catalogue.
  It shows what that client sends or expects, not what Housecall Pro promises.
- **[R]** Read at source in our own repository.
- **[J]** Our own judgement or proposal, not a vendor fact.
- **No fact about the vendor is tagged "read at source at the vendor".** Every
  `housecallpro.com` host was unreachable (section 8). Check each one before code depends on it.

**In short**

- Housecall Pro has a public REST API that covers most of what a small service company keeps [E1][T1].
- An API key needs the **MAX** plan (the developer pages say "MAX or XL") [E1][E2]. Customers on
  Basic and Essentials can only bring **files** [J]. So an export-file profile is needed as well as
  a connection [J].
- **OAuth is only for contracted integration partners.** Everyone else uses an API key that an
  administrator of the customer creates [E2][E3]. Plan for the pasted key first [J].
- A key can be made **read-only** [E1]. Ask for that. It still opens all of the account's data [E1].
- **No terms text that forbids this use was found, but the terms were not read.** The separate "API
  Terms of Service" could not be found, and the general terms were cut off before the usage
  restrictions [E2][E4]. The owner must read both before a live test (section 6).
- No "changed since" filter was found for customers, jobs, estimates or leads. Sort by
  `updated_at` where that is allowed and stop at the last known time [T1][J].
- **Custom fields exist on jobs only** [E10]. They are in the jobs export file [E10]; no API field
  for them was found. The file is better than the API here.
- Jobs, appointments, service addresses, invoices and the price book have no home in the CRM
  template today [R]. For this vendor that is the larger part of the data [J].
- No way to read tasks was found, neither by API nor by export.

## 1. Who uses it and what a small company keeps in it

Home-service companies: heating and cooling, plumbing, electrical work, cleaning, landscaping, pest
control and similar trades [T4]. Plans on the 2026 price page: Basic (1 user),
Essentials (up to 5), MAX (up to 8) [E5].

| Object, in the vendor's words | What it is |
| --- | --- |
| Customer | A homeowner or a business; name, company, phone numbers, e-mail, tags, lead source, notes [E6][E13] |
| Address | A customer has one or several service addresses, and a billing address [E13][T1] |
| Lead | A request not yet won; status open, won or lost; becomes an estimate or a job [E7] |
| Estimate | A priced offer with one or several **options**, each with its own lines, total and approval status [E8][T3] |
| Job | The work itself: customer, address, schedule, crew, lines, amounts, tags, notes [E9] |
| Appointment | One visit of a job; a job over several days has several [E9][T2] |
| Segment | A part of a job; it shows as a number after a "-" in the invoice number [E11] |
| Invoice | Belongs to a job; lines, taxes, discounts, payments [E12] |
| Price Book | Services and materials in categories, with price and cost [E14] |
| Employee | Office or field person; assigned to work [E2][E9] |
| Job fields | Two fixed lists, "Job Type" and "Business Unit" [E9][E10] |
| Custom fields | The company's own fields, on jobs only [E10] |
| Pipeline | Three boards: Leads, Estimates, Jobs [E15] |
| Checklist | Form filled in on a job or an estimate, made from templates [E16] |
| Task | To-do for an employee, with due date and description; may belong to a job or an estimate [E17] |
| Event | Blocked time in the calendar; may repeat [T2] |
| Attachment | Photo or file on a customer, job or estimate [E9][E18] |

## 2. Export by hand

Only employees listed as **Admin** can export the customer and job lists [E19].

### Where to click

| What | Steps | What arrives |
| --- | --- | --- |
| Customers | Customers (left menu) > Actions (top right) > Export > check the e-mail address > Send file [E19] | A file by e-mail. The pages disagree: "Excel or .CSV" [E19], "Excel version of the list" [E20], .csv [E21] |
| Jobs | Jobs (left menu) > Actions > Export > Send file [E19][E21] | A .csv by e-mail [E21]; "Excel or .CSV" on another page [E19] |
| Estimates | The estimate list, same Actions > Export [E21] | A .csv by e-mail [E21] |
| Services, materials | Settings > Price Book > Services or Materials tab > Export [E14] | One CSV per tab by e-mail [E14] |
| Payments | "Payments Export" in the reports [E22] | Two files: a summary, and details with one row per payment [E22] |
| Dashboard report | A report on the dashboard > export [E11] | A wide file, columns A to AW [E11] |
| Invoices | An export of the invoice list itself was not found. Invoice number, amounts and due date are in the jobs and dashboard exports [E11][E21] | |
| Leads, tasks, checklists, employees, tags, lead sources | An export was not found. A checklist can be printed to PDF [E16] | |

The customer, job and estimate lists have an "Edit columns" button, and the export follows the
list [E20][E21]. **So two companies' files can have different columns.** Ask the customer to turn on
all columns and remove all filters before exporting [J]. Columns chosen on one customer's "job
history" page do not carry over to the jobs list [E23].

File names, text encoding, separator, date form and number form: **not found.** Expect a US form
(comma, month first, `$` or a plain decimal), detect it, and never assume it [J].

### Column headers

Two sets come from pages that describe a file's columns (price book, dashboard report). The job and
estimate lists are the **names of the columns on screen**. Whether the file spells them the same was
not confirmed. Match them loosely and confirm with one real export [J].

**Price book, services** [E14]: `Industry`, `Category`, `Subcategory_x` (probably numbered, one
per level; not confirmed), `Name`, `Description`, `Uuid` (only in a file that came from an export),
`Price`, `Cost`.

**Price book, materials** [E14]: `Category`, `Subcategory_x`, `Name`, `Description`, `Price`, `Cost`,
`Taxable`, `Unit_of_measure`, and one the excerpt gives as "Material mark up enabled" (exact spelling
not confirmed).

**Jobs, columns on screen** [E21]. The customer's name, email, mobile, home and work numbers,
customer tags, customer lead source, street, street 2, city, state, zip, billed to, company. The
job's Job #, Job name, description, type, status, tags, source, lead source, segments, recurring,
callback, assigned employees, arrival window, created date, scheduled start, scheduled end, completed
date, business unit, notes. Money: Job amount, paid amount, due amount, tax rate, Material cost, Labor
cost, Gross profit, Invoice due date, Invoice last sent date. Then one column per custom field; its
header is the field's name [E10].

**Estimates, columns on screen** [E21]: customer details, Estimate status, Estimate lead source,
Estimate tags, Description, Job type, Business unit, Callback, Employees, Notes, Created date,
Scheduled date, Completed date, Outcome, Options count, and open, won and lost value, sub-total, tax.
No estimate number, no option names and no lines were found in this list.

**Customers**: the columns of the export were **not found**. The list can be *filtered* by tags,
status, lead source, lifetime value, customer type and notifications [E20]. The vendor's *import*
article names these fields, which are a good first dictionary but are not the export's headers:
Customer ID, Display name, First name, Last name, Company, service address, billing address, the phone
fields (mobile, home, work, additional), Emails, Lead source, Tags, Type (homeowner/owner or
business) [E13].

**Dashboard report** [E11], column letters with their meaning (labels partly paraphrased):

- A Invoice Number, B HCP ID (an internal id), C Created At, D Date (the scheduled start); E to H not found.
- I to P: customer display name, first name, last name, email, company, mobile phone, home phone, tags.
- Q to W: address, street, street line 2, city, state, zip, description.
- X to AJ: line items with prices, amount, labor, materials, subtotal, payment history, credit card
  fee, paid amount, due, discount, tax, taxable amount, tax rate.
- AK to AW: job tags, notes (AL, the private notes), employee, job status, finished, payment status,
  invoice sent, arrival window, attachments (a count only), segments, HC Job (AU, booked in the
  vendor's consumer app), tip amount, online booking source.

**Payments details** [E22]: Payment Received Date, job created date, job completed date, Job ID,
Customer ID, Customer Name, Invoice Number, job duration, job description, job status, Payment Type,
Payment Amount (with tax and tip; a refund is negative), Fee Amount, Fee Type.

### Language

The mobile app exists in English and Spanish [E24]. Whether the web app and the export headers follow
the language was not found. No Swedish version was found.

### What an export leaves out

- Files and photos. The dashboard report has only their number, and one help page (some months old)
  says bulk download is not available [E11][E18].
- The lines of an estimate and its options [E21]. Job lines exist as one text cell in the dashboard
  report [E11]; a separate "Service Line Items on Jobs" report is in beta and not on every account [E25].
- Appointments as rows, tasks, checklist answers, leads: no export found.
- A customer's further addresses: not confirmed. Check with a customer that has two.

## 3. API for reading

### Sign-in

**API key (the realistic way)**

- Who: any customer on MAX (or "XL", a name the price page no longer shows) [E1][E2][E5].
- Where: in the app under My Apps > API Key Management > Generate API Key, then a name and a
  permission, **Full access** or **Read-only**. Only an Admin can do it [E1].
- Header: `Authorization: Token <key>` [T1][T2]. The vendor's examples use the `Authorization`
  header [E6]; the word `Token` comes from two clients and from our own branch [R].
- That a key expires was not found.
- One key is one company. With several locations, `GET /company` returns the locations in a
  `locations` object, and the header `X-Company-Id` picks one [E26]. One client reports that a
  key's own account **refuses** the header, so send it only for a sub-location [T2]. A location
  outside the key's reach answers 403 [E26]. The older parameter `location_ids` still works and is
  ignored when the header is sent [E26].

**OAuth 2 (approved partners only)** [E2][E3]

- Authorization code flow. Authorize: `https://pro.housecallpro.com/oauth/authorize`. Token:
  `https://api.housecallpro.com/oauth/token`. The redirect address must match exactly [E3]. An
  older client names the authorize address on `api.housecallpro.com` [T3]; use the vendor's.
- Token request fields: `client_id`, `client_secret`, `grant_type`, `code` or `refresh_token`,
  `redirect_uri`, sent as JSON by both clients [T1][T3].
- Lifetime: the vendor's example shows `expires_in: 2592000`, 30 days [E3]. An expired token
  answers 401 [E3]. Refresh with `grant_type=refresh_token` [E3].
- Whether a refresh makes a new refresh token is **not confirmed**. The answer has a
  `refresh_token` field [T3]: always store the newest one [J].
- Scope: only `public` was seen [E3][T1]. **No read-only scope was found.** With OAuth, "read
  only" is then our promise and not the vendor's limit.
- Call header: `Authorization: Bearer <token>` [E3].

### Host, paging, limits

- One host for all accounts: `https://api.housecallpro.com` [E6][T1][T2]. That fits the fixed-host
  rule of the gate [R].
- Paging by page number: `page`, `page_size`. The answer has `page`, `page_size`, `total_pages`,
  `total_items` and one array named after the object [E6][T1]. Default size is 10 [E6][E12]. The
  largest size was not found at the vendor. Two clients use 200, and one calls that the most it
  gives [T2][T3].
- Order: `sort_by`, `sort_direction` (`asc`, `desc`) [T1]. The default for customers is
  `created_at`, newest first [E6]. **For a full read, sort by `created_at` `asc`**, so that a new
  row does not move the pages while reading [J].
- List parameters are written with brackets: `expand[]=attachments` [E27][T1].
- Rate limit: there is one, and **no number is published** [E2]. Too many calls answer **429** with
  the header `RateLimit-Reset`, the reset time in epoch form [E2]. Numbers on other sites are
  guesses. One client's note says a page of 200 estimates takes about 3 seconds [T3].

### Objects and endpoints

Paths, parameters and sort values below come from one client [T1] unless tagged otherwise. All are
`GET`.

| Object | List | Filters and `expand` | `sort_by` |
| --- | --- | --- | --- |
| Company | `/company` [E26] | | |
| Customers | `/customers` [E6] | `q`; expand `attachments`, `do_not_service` [E6] | `created_at` seen [E6]; others not found |
| Addresses | `/customers/{id}/addresses` [E28] | | `created_at`, `updated_at` [E28] |
| Leads | `/leads` | `status` (`lost`, `open`, `won`), `customer_id`, `employee_ids`, `tag_ids`, `lead_source` | `created_at`, `updated_at`, `id`, `status` |
| Lead lines | `/leads/{id}/line_items` | | |
| Estimates | `/estimates` [E8] | `scheduled_start_min`, `_max`, `scheduled_end_min`, `_max`, `customer_id`, `employee_ids`, `work_status`; expand `attachments` | `created_at`, `updated_at`, `id` |
| Option lines | `/estimates/{id}/options/{option_id}/line_items` | | |
| Jobs | `/jobs` | as estimates; expand `attachments`, `appointments` | `created_at`, `updated_at`, `invoice_number`, `id`, `description`, `work_status` |
| Job lines | `/jobs/{id}/line_items` (array named `data`) [T1][T2] | | |
| Job input materials | listed in the vendor's menu; path not found [E27] | | |
| Appointments | `/jobs/{id}/appointments`, or expand on jobs | | |
| Invoices | `/invoices` [E12]; one: `/api/invoices/{uuid}`; of a job: `/jobs/{id}/invoices` [E12] | `status` (`open`, `pending_payment`, `paid`, `voided`, `uncollectible`, `canceled`), `customer_uuid`, `created_at_min`, `_max`, `due_at_*`, `paid_at_*`, `amount_due_*`, `payment_method` | `created_at`, `updated_at`, `invoice_number`, `status` and others |
| Employees | `/employees` | | yes, values not found |
| Tags | `/tags` | | `created_at`, `name` |
| Lead sources | `/lead_sources` | `q` | |
| Job types | `/job_fields/job_types` | `name` | |
| Business units | no list found; the values are on jobs and estimates [E9] | | |
| Pipeline statuses | `/pipeline/statuses` [E27] | `resource_type`, required: `lead`, `job`, `estimate` | |
| Services | `/api/price_book/services` | `q`; expand `service_materials`, `service_labor_rates`, else both are empty [E27] | yes, values not found |
| Material categories | `/api/price_book/material_categories` | `parent_uuid` | `name`, `updated_at`, `created_at` |
| Materials | `/api/price_book/materials` | `material_category_uuid`, **required** by the client | the same three |
| Events | `/events` | date and employee filters are accepted and **ignored** [T2] | `created_at`, `updated_at` and others |
| Checklists | a section "Checklists" is in the vendor's menu; endpoint not found [E29] | | |
| Tasks | **no endpoint found** | | |

Two notes on addresses:

- The changelog writes `/price_book/services` [E27]; the client calls `/api/price_book/services` [T1].
  Test both.
- Materials can only be read category by category: walk the category tree first [T1][J].

**Changes since a time.** Only `/invoices` has date filters (`created_at_min` and others), and none
on `updated_at` was found [T1][E12]. For leads, estimates and jobs: `sort_by=updated_at`,
`sort_direction=desc`, read until older than the last run minus some overlap [T1][J]. For customers,
test whether `sort_by=updated_at` works; if not, a full read is the fallback [J]. Test also whether a
change in a line, note or appointment moves the parent's `updated_at`. Deletions: no list was found.

### Fields that matter

- **Customer** [E6]: `id`, `first_name`, `last_name`, `email`, `mobile_number`, `home_number`,
  `work_number`, `company`, `notifications_enabled`, `lead_source`, `notes`, `tags`, `addresses`,
  `created_at`, `updated_at`, `company_name`, `company_id`. The last two appear to be the Housecall
  Pro account and not the customer's employer [J]; use `company`. Most may be empty [E6].
- **Address** [T3]: `id`, `type`, `street`, `street_line_2`, `city`, `state`, `zip`, `country`,
  `latitude`, `longitude`.
- **Lead** [E7]: `id`, `number`, `status`, `pipeline_status` (text), `lead_source`, `tags`,
  `assigned_employee`, `total_amount` (**in cents**), `conversions` (`type` Job or Estimate, and
  `id`), `job_fields`, and the customer [T1]. The `note` given when a lead is made is **not** in the
  answer's description.
- **Estimate** [T3][E8]: `id`, `estimate_number`, `work_status`, customer, `address`, `schedule`,
  `work_timestamps`, `assigned_employees`, `estimate_fields` (job type and business unit, each with
  id and name), `options`.
- **Option** [T3][E8]: `id`, `name`, `option_number`, `total_amount`, `approval_status`,
  `approval_status_updated_at` (since August 2026), `status`, `message_from_pro`, `tags`, `notes`,
  `attachments`. The allowed values of `approval_status` were not found.
- **Job** [E9]: `id`, `invoice_number`, `description`, customer, `address`, `notes` (`id`, `content`;
  no author or time seen), `work_status`, `work_timestamps` (`on_my_way_at`, `started_at`,
  `completed_at` [T3]), `schedule` (`scheduled_start`, `scheduled_end`, `arrival_window`, time zone,
  local times, `appointments`), `total_amount`, `subtotal`, `outstanding_balance`,
  `assigned_employees`, `tags`, `lead_source`, `job_fields` (`job_type`, `business_unit`),
  `original_estimate_id`, `original_estimate_uuids`, `recurrence_status`, `recurrence_id`. One client
  reads `original_estimate_id` as the id of an **option**, not of the estimate [T2]; check it.
- **Job `work_status`, answered**: `needs scheduling`, `scheduled`, `in progress`, `complete rated`,
  `complete unrated`, `user canceled`, `pro canceled` [E9][T3]. The **filter** takes other words:
  `unscheduled`, `scheduled`, `in_progress`, `completed`, `canceled` [T1]. A webhook example shows
  `unscheduled` too [E9]. Accept both sets.
- **Line** [E30][T3]: `name`, `description`, `quantity`, `unit_price`, `unit_cost`,
  `unit_of_measure`, `amount`, `taxable`, `kind` (`materials`, `labor`, `fixed gratuity`,
  `fixed discount`, `percent discount`). Read from the single-line page; the list answer is probably
  the same.
- **Appointment** [T3]: `id`, `start_time`, `end_time`, `arrival_window_minutes`,
  `dispatched_employees_ids`.
- **Invoice** [E12]: `id`, `status`, `invoice_number`, `job_id`, `amount`, `subtotal`, `due_amount`,
  `due_at`, `paid_at`, `sent_at`, `service_date`, `invoice_date`, `items` (`name`, `type`,
  `description`, `unit_price`, `unit_cost`, `qty_in_hundredths`, `amount`, `invoiced_amount`), `taxes`,
  `discounts`, `payments`.
- **Employee** [T3][E9]: `id`, `first_name`, `last_name`, `email`, `mobile_number`, `role` (`field
  tech` seen [E31]; the full list was not found), `tags`, and a permissions block with flags such as
  `is_admin` [E31]. One client says the list holds **active employees only** [T2]. Old work still
  names its people inside the job [E9].
- **Price book**: rows have `uuid` and `name` [T1]. Price, cost and unit fields were not found.

**Money.** `total_amount` of a lead is in cents [E7]. One client also treats job totals, option totals
and job line amounts as cents [T2]. For invoices and the price book the unit was not found. Compare
one known amount before trusting it. No currency field was found.

**Custom fields.** No API field found. Job type and business unit are not custom fields; they are in
`job_fields` [E9].

**Attachments.** With `expand`, an item has `id`, `file_name`, `url`, `file_type` [E26]. How long the
`url` lives, and which host serves it, was not found. The gate must allow that host [J].

**Webhooks.** Yes: signed events for customers, jobs, estimates, leads and invoices, with the headers
`api-signature` and `api-timestamp` [T1].

## 4. Settings worth bringing over

| Setting | Facts | Bring over? [J] |
| --- | --- | --- |
| Leads board | Second Contact, Third Contact, Won and Lost were found [E15]; the full list was not. | Yes, from `/pipeline/statuses?resource_type=lead` |
| Estimates board | Unscheduled, Scheduled, In Progress, Completed, Created on Job, Sent, On Hold, Approved, Rejected; also First and Second Follow-Up [E15] | As stages of the deal |
| Jobs board | Unscheduled, Scheduled, In Progress, Completed, Invoice Sent, Invoice Paid [E15] | Only with a job record type |
| Changed boards | An Admin can add, rename, reorder and hide statuses; some are required [E15]. Read them; do not hard-code them. | Yes |
| Custom fields | Jobs only. Six types: Text, Number, Date, Yes/No, Dropdown (one), Checklist (several). At most 20 fields, 20 options each [E10] | Only with a job record type; types guessed from the file |
| Job types | `/job_fields/job_types` [T1] | As a choice |
| Business units | From the jobs [E9] | As a choice |
| Tags | `/tags` [T1]; used on customers, jobs, estimates, employees [E15][T3] | Yes |
| Lead sources | `/lead_sources` [T1] | As a choice; needs a new field |
| People | `/employees` [T1] | As people to invite; roles as a reading aid only |
| Price book | Section 3; or the two CSV files [E14] | Needs a price list; none in the template |
| Company | `name`, `phone_number`, `support_email`, `address`, `website`, `time_zone`, `logo_url` [T3] | As workspace settings |
| Checklist templates, estimate templates, automations | No way to read them was found | List by hand |

## 5. Mapping to the CRM template

Record types, field keys and choices below were read in `templates/crm/objects` [R]. The mapping itself
is a proposal [J].

| Housecall Pro | CRM template | Note |
| --- | --- | --- |
| Customer with `company` | `company.name` | One record per distinct name, matched with care |
| Customer `work_number`, `email`, first address | `company.phone`, `company.email`, `company.address` | Only when there is no person's name |
| Customer `first_name` | `contact.first_name` | |
| Customer `last_name` | `contact.last_name` | **Required.** If empty use the first name; with only `company`, make no contact |
| Customer `email` | `contact.email` | One value |
| `mobile_number`, else `home_number`, else `work_number` | `contact.phone` | One field: the other numbers need new fields |
| Customer `company` | `contact.company` | Reference |
| Customer `tags` | `contact.tags` | Existing choices are `customer`, `partner`, `vip`, `newsletter`, `cold`; others must be added |
| Customer `notes` | `note.body` + `note.contact` | |
| Customer `addresses` (all) | none | Only `company.address` exists, as one text |
| Customer `lead_source`, `notifications_enabled`, `do_not_service` | none | New fields on `contact`. Do not lose the last two: they say who must not be contacted or served |
| Lead | `deal` | **Not** the `lead` type: that is the inbox's lead (channels, last message) and has no amount or source |
| Lead `number` + customer name | `deal.name` | Required; build it |
| Lead customer | `deal.contact`, `deal.company` | |
| Lead `total_amount` | `deal.amount` | Cents; currency from the project |
| Lead `status` | `deal.stage` | `open` → `lead`; `won` → `won`; `lost` → `lost` |
| Lead `pipeline_status` | `deal.stage` | When it is finer than `status`: new stages |
| Lead `assigned_employee` | `deal.owner` | By e-mail |
| Estimate, no lead before it | `deal` | `needs scheduling`, `scheduled`, `in progress` → `qualified`; sent → `proposal`; approved → `won`; rejected → `lost` |
| Estimate made from a lead | the lead's `deal` | Found through the lead's `conversions`, so that one sale is not counted twice |
| Estimate **option** | `quote` | One quote per option |
| `estimate_number` + `option_number` | `quote.number` | The field numbers itself: the import must be able to set it |
| Option's parent | `quote.deal`, `quote.contact`, `quote.company` | |
| `approval_status` | `quote.status` | Approved → `accepted`; rejected → `declined`; sent → `sent`; else `draft`. Vendor values to be checked |
| Estimate's creation date | `quote.issued_on` | The field defaults to today: set it, or old quotes look new. `created_at` is a sort value [T1]; that the answer has it was not confirmed |
| Expiry date | `quote.valid_until` | None found at the source. The field defaults to a month from today: clear it |
| Option `name`, `message_from_pro` | `quote.notes` | |
| Option lines | `quote_line.product` (`name`), `.description`, `.quantity`, `.unit_price`, `.position` | |
| Line `kind` = `percent discount`, `fixed discount` | `quote_line.discount_pct`, or a line with a negative price | A percent on the whole option must be put on each line |
| Option `total_amount` | none | `quote.total` is computed from the lines. Tax and gratuity will make it differ: compare and report |
| Option `notes` | `note.body` + `note.deal` | |
| Job notes | `note.body` + `note.deal` or `note.contact` | Author and time were not seen in the API: `note.author` stays empty |
| Employee | `deal.owner`, `contact.owner`, `task.assignee` | By e-mail, once invited |
| Task (typed by hand; no export found) | `task.title`, `task.due`, `task.assignee`, `task.done` | |
| Attachments | files on the imported record | Track TIMPF; job files wait for a job type |

**What has no home today**

- **Jobs.** There is no job type. Lost: work status, schedule, crew, job type, business unit, custom
  fields, work times, costs and balance. Turning finished jobs into won deals would keep name, customer
  and amount only, and would count work twice where a deal already exists. Recommendation: a `job` record
  type before a Housecall Pro customer switches over in full [J].
- **Appointments.** `schedule_booking` exists (`title`, `starts_at`, `ends_at`, `status`, `location`,
  `assignee` and others) [R]. It could hold future visits as `confirmed` or `cancelled`. But it has no
  link to a contact or a job and takes one assignee. An `interaction` of kind `meeting` could hold past
  visits as history. Neither replaces a visit type [J].
- **Properties (service addresses).** A customer with several addresses keeps one at most. Needs its own
  type, linked to the contact.
- **Invoices and payments.** No type. They wait for the accounting parts.
- **Price book.** No product type. `quote_line.product` is plain text.
- **Checklist answers, blocked time, recurring jobs, service plans.** No type.

**The file `housecall_pro` on `claude/final-build-tint`** (unmerged; read only to compare) [R]:

- Agrees: the host, `Authorization: Token`, `/customers` with `q` and `page_size`, `/leads` sorted by
  `created_at`, `/company`, the customer and address field names, open leads.
- Differs: a comment in its adapter says Housecall Pro has no call that changes a lead. The changelog
  names status updates for leads, jobs and estimates from February 2026 [E27]; a client uses
  `PUT /pipeline/statuses` for it [T2]. This matters for sending, not for reading.
- Missing for an import: it reads at most 10 rows and no further pages. It has no jobs, estimates,
  invoices, employees, price book or statuses, no `X-Company-Id`, and it was built for sending data out.
  The host and the key secret can be shared; the read operations are new.

## 6. What the owner must do before a live test

1. **Read the terms.** Using the API means accepting the "Housecall Pro API Terms of Service" [E2]. The
   text was not found. Ask `apideveloper@housecallpro.com` [E2] or open the link on the developer home
   page. Look for: building or feeding a competing product, copying and storing data, use of a
   customer's key by another company, use of the brand name. Read the usage limits of the general terms
   too (`https://www.housecallpro.com/terms/`, under "Intellectual Property and Website Content"); the
   excerpt stopped there [E4].
   - In our favour: the general terms say that customer data entered by a company stays that company's
     property [E4].
   - The developer page says a use of the brand in marketing needs approval, and nobody may suggest an
     endorsement [E2]. This touches a public "switch from Housecall Pro" page [J].
   - The *Partner Jobs* API is closed to workflow-management and accounting software [E2]. That is
     another API; do not use it.
2. **Get a test account.** A 14-day trial needs no card and is said to give all MAX features [E5]. A
   key should then be possible, but this was not confirmed. No sandbox and no ready sample data were
   found. Create by hand: two customers (one with two addresses), one lead, one estimate with two options,
   one job with two appointments, one invoice, one custom field.
3. **Make a read-only key** in it, and also run the customer, job, estimate and price book exports. Both
   answer most open points of this note.
4. **Cost.** MAX is listed at 299 USD a month paid yearly, or 329 USD paid monthly [E5]. An industry page
   shows 649 USD [E5]. No charge for the API itself was found.
5. **OAuth only if wanted later.** Write to `apideveloper@housecallpro.com` with a description of the
   company, the application's name and its purpose [E2][E3]. Partners sign a contract, and a partnership
   manager answers [E2]. Fee and duration were not found. A product that competes may be refused [J].
6. **Tell customers** to export before they cancel. The vendor may keep data after an account ends but
   has no duty to [E4]. Cancelling needs a phone call with the account owner [E32].

## 7. Official SDK or OpenAPI description

- **Official SDK:** none found.
- **Official OpenAPI file:** the documentation runs on Stoplight [T4]. A third-party catalogue (apis.io)
  shows an OpenAPI 3.1 description with a proprietary licence; it could not be opened, and the
  catalogue's own GitHub repository holds no copy [T4]. Our branch's comment says its fields were checked
  against Housecall Pro's OpenAPI file on 12 November 2026 [R], so one exists. Look for an "Export" button
  at `docs.housecallpro.com`. Read shapes only; copy nothing into the repository.
- **Third-party clients, for reading shapes only:**
  - `@corsair-dev/housecallpro` 0.1.0 (npm, Apache-2.0): widest list of endpoints and parameters.
  - `hcp`, `github.com/claudiob/hcp` (Ruby, MIT): notes from real accounts, active in September 2026.
  - `github.com/BeelineRoutes/housecall` (Go, MIT): field names; older.

## 8. Sources

All dated 21 December 2026.

### Read at source

| Tag | Source | Kind |
| --- | --- | --- |
| [R] | In part: `docs/design/part-40.md` (sections 1 to 6 up to M8, and 13.2), `templates/crm/objects/*.json`; on branch `claude/final-build-tint`: `packages/server/src/connectors/types/housecall-pro.ts` and `packages/server/src/integrations/adapters/housecall-pro.ts` (its opening comment) | our repository |

Third-party sources, read directly. Not the vendor:

| Tag | Source | What was read |
| --- | --- | --- |
| [T1] | `https://registry.npmjs.org/@corsair-dev/housecallpro/-/housecallpro-0.1.0.tgz` | README and `dist/index.js` |
| [T2] | `https://github.com/claudiob/hcp` (through raw.githubusercontent.com) | README, CHANGELOG, the files of `lib/hcp` for client, job, lead, quote, line, visit, estimate list, employee list, events |
| [T3] | `https://github.com/BeelineRoutes/housecall` (through raw.githubusercontent.com) | README, `models.go` (types), `housecall.go`, parts of the list files. |
| [T4] | `https://github.com/api-evangelist/housecall-pro` (through raw.githubusercontent.com) | README of a catalogue about the vendor |

### Seen only as a search result excerpt (vendor pages)

`docs` = `https://docs.housecallpro.com/docs/housecall-public-api/`,
`help` = `https://help.housecallpro.com/en/articles/`.

| Tag | Page |
| --- | --- |
| [E1] | help `8505035-api-overview` |
| [E2] | `https://docs.housecallpro.com/` (home; plans, partners, rate limits, terms) |
| [E3] | docs `b87d37ae48a0d-authentication` and `ZG9jOjU4NjM4-authentication`; the 401 from the changelog [E27] |
| [E4] | `https://www.housecallpro.com/terms/`; `https://www.housecallpro.com/privacy/` |
| [E5] | `https://www.housecallpro.com/pricing/` and an industry page on the same site |
| [E6] | docs `042bd3bf861ae-get-customers`, `7599b1ec89338-get-customer` |
| [E7] | docs `fc11c266161fe-get-lead`, `8961eaf9f1c28-create-lead` |
| [E8] | docs `eae5e9c092ef2-get-a-single-estimate-by-id` (title only), `46e9e1be07621-webhooks`, and the changelog [E27] |
| [E9] | docs `bbabd67bed1ab-get-a-job`, `2dcf481ed7d69-create-a-job`, `46e9e1be07621-webhooks` |
| [E10] | help `361372-custom-fields`, `5610489-get-started-with-job-fields` |
| [E11] | help `2999685-exported-report-breakdown` |
| [E12] | docs `65ce9f430d605-get-invoices`, `eb1f5b5f17290-get-job-invoices` |
| [E13] | help `6584603-prepare-to-import-your-data` |
| [E14] | help `7173129-price-book-import-or-export-services-and-materials` |
| [E15] | help `6185127-getting-started-with-pipeline`, `6185346-pipeline-faqs`, `8490475-using-tags-customers-jobs-and-estimates` |
| [E16] | help `9528709-checklists-overview` |
| [E17] | help `2810183-tasks`, `15351133-tasks-on-jobs-and-estimates` |
| [E18] | help `10371113-customer-attachments-section`, `10159740-capture-and-upload-photos-videos-on-mobile` (which of the help pages says bulk download is missing was not clear) |
| [E19] | help `6797101-how-to-import-export-jobs-and-customers` |
| [E20] | help `7939775-creating-reports-from-the-customer-list` |
| [E21] | help `8241575-customers-job-estimate-list-reporting` |
| [E22] | help `8028448-payments-export` |
| [E23] | help `682495-customer-profile-job-history` |
| [E24] | help `10553447-using-housecall-pro-mobile-apps-in-spanish` |
| [E25] | help `11819119-service-line-items-on-jobs-report` |
| [E26] | docs `4c64fe617d191-multi-location-enabled-ap-is`; for attachments `bbabd67bed1ab-get-a-job` and `b1c3acd657849-update-customer` |
| [E27] | docs `06ba3d648e345-changelog` (last entry seen: 26 August 2026), `a4ca20a18010c-housecall-v1-api` (menu), `p5zsg5n9sbiij-pricebook-api` |
| [E28] | docs `abdc4e24d762b-get-all-of-a-customer-s-addresses` |
| [E29] | docs `a4ca20a18010c-housecall-v1-api` (menu entry only) |
| [E30] | docs `7b05bc804ebcc-update-a-single-line-item-for-a-job`, `1c84b6c79b94f-lists-all-line-items-for-a-job` (title only) |
| [E31] | `https://docs.housecallpro.com/` (glossary), docs `7395e7ae9c4e7-dispatch-job-to-employees`; which page showed the flags was not clear |
| [E32] | help `2366296-housecall-pro-billing-and-account-management` |

### Could not be reached

- `https://docs.housecallpro.com/` and `https://help.housecallpro.com/en/articles/8505035-api-overview`:
  the session's network does not allow these hosts. No other `housecallpro.com` page was tried after that.
- `https://apis.io/apis/housecall-pro/housecall-pro-public-api/` (third-party copy of the OpenAPI
  description): same reason.
- Never found by search: the API Terms of Service; the pages for Get Estimates, Get Employees, Get
  Pipeline Statuses, Get Materials, Get Price Book Services and Checklists.

**Once the hosts are allowed, read first:** the API Terms of Service; Get Jobs and Get Customers (sort
values, largest page); Get Estimates (`approval_status` values); the price book pages (money unit);
Checklists; one real customer export (headers).
