> Made on 23 December 2026 from the owner's two documents; statuses were read from code, specs and designs, nothing was run.
> The documents describe five commercial products, whose functions may be built and whose texts, screens and names are never copied (CLAUDE.md, Licences).

# Feature inventory of the two dealership documents

Made 23 December 2026 against `origin/main` (b97228fce). A = Dealership-features.pdf, B = Dealership-build-report.pdf; numbers are pages, B also with its requirement id. "-" = not in that document.

- **HAVE**: in main (often behind a feature key that starts off).
- **PLANNED**: whatever is not in main is named by a track of the catalog. Only the track named after the dot or without "In main" is still to come.
- **PARTLY**: something is in main or planned, and a named rest is in no track.
- **MISSING**: the core of the feature is in no package, spec or design found by search.
- **GENERAL**: any company. **ASSET-SELLER**: any company that sells or services identifiable units. **CAR-ONLY**: with its general form.

Some features are one row where a document lists them twice. Evidence was found by searching packages, specs, designs and archived tracks; behaviour was not run.

## 1. Access, plans and administration

| Feature | What it does | A page | B page | Status | Evidence / what is missing | For whom |
| --- | --- | --- | --- | --- | --- | --- |
| Sign-in and identity | Several ways to sign in, linked to one account, with recovery and a second factor | 12, 15 | p4 01.01 | PLANNED | In main: T05, T12F. Company single sign-on and directory: T12E | GENERAL |
| Company structure | Group, legal entities, branches, departments, each with own data and rights | 3, 8, 15, 19 | p4 01.02 | PLANNED | In main: T12B, T12C (org units, rules by unit), T14E (entities). Records pointing at an entity: T14F | GENERAL |
| Roles and invitations | Invite staff; rights per role, record and field, cost prices hidden | 3, 8, 12, 15, 19, 23 | p4 01.03 | HAVE | packages/permissions; T04, T12A, T12C, T12D | GENERAL |
| Live updates | Colleagues' changes appear; two edits of one record are settled | 15, 19 | p4 01.04 | HAVE | T06A (change feed), T03 (merge per field) | GENERAL |
| Audit trail | Who changed what, when, with the earlier value | 3, 19 | p4 01.05 | HAVE | T03 (history), T11A, T12G | GENERAL |
| Plans, modules and limits | Modules and limits per plan | 19 | p4 01.06 | PLANNED | In main: T06B, T06C, feature keys. Several plans and prices: TOF2 | GENERAL |
| Subscription billing | Recurring charges, plan changes, failed payments | - | p4 01.07 | HAVE | T06B, packages/server/src/billing | GENERAL |
| Usage billing by unit used | Meter AI, picture jobs, lookups, messages and signatures; top-ups; failed jobs are free | 5, 17 | p4 01.08 | PARTLY | In main: usage meters (T11B, T13C). AI beyond the allowance: T06D. Missing: meters and prepaid credits for picture jobs, lookups, text messages, signatures | GENERAL |
| Staff console | Support access, tenant set-up, operational failures | - | p4 01.09 | HAVE | apps/admin, packages/server-admin; T11B, T11D, T12G | GENERAL |
| Sandboxed scripts | Small scripts with versions, test, limits, rollback | - | p4 01.10 | PLANNED | In main: T19A. T19B, T19C (staff only) | GENERAL |

## 2. Shared tools and customer relations

| Feature | What it does | A page | B page | Status | Evidence / what is missing | For whom |
| --- | --- | --- | --- | --- | --- | --- |
| One customer record | People and companies with all their history in one place, no duplicates | 11, 12, 15, 21 | p5 02.01 | PARTLY | In main: templates/crm (company, contact), timeline block (T07C, T10D). Planned: matching (TINB4, TIMPD1). Missing: merging two existing records | GENERAL |
| Enquiry inbox and routing | Every enquiry in one inbox with source, owner, priority and a time limit | 2, 6, 11, 12, 21, 26 | p5 02.02, p11 08.05 | PARTLY | In main: TINB, TINB2, TINB3. Planned: TINB4 (qualification), TADI (source). Missing: sharing out among sellers by rule, alert after a time limit, enquiries from marketplaces | GENERAL |
| E-mail, chat and calls in one conversation | All channels in one thread attached to the deal | 6, 21 | p5 02.03 | PARTLY | In main: e-mail, WhatsApp, Messenger, Instagram, website chat. Planned: SMS, voice notes (TCH, no spec yet). Missing: a tracked phone number per listing, missed-call records | GENERAL |
| Email campaigns | Segments by history, newsletter editor, opt-out, minimum interval, results | 11 | p5 02.04 | MISSING | None found (suppressions exist for undeliverable addresses only; letters of TLFE go to strangers) | GENERAL |
| Offline work | Drafts, checks and photos without a connection, sent once later | 19 | p5 02.05 | PARTLY | In main: T21A, T21B. Planned: T21C, which leaves files and photos out | GENERAL |
| Saved views and list export | Saved filters and columns, shared or private; CSV | 3, 8 | p5 02.06 | PLANNED | In main: T09B, CSV export. Personal: TUP1, TUP3 | GENERAL |
| Workflow editor | Triggers, conditions, approvals, waits, calls | 2, 10 | p5 02.07 | HAVE | T08B to T08E, T13F (docs/WORKFLOWS.md) | GENERAL |
| Staff messages | Direct and group chat with files and links to records | 3, 19 | p5 02.08 | PARTLY | In main: comments and mentions on a record (T07C), inbox of notices (T07A). Missing: direct and group messages | GENERAL |
| Languages | App, e-mails and PDFs in several languages, translation editor | 9 | p5 02.09 | PLANNED | In main: catalogs and language maps. Editor: TF14 | GENERAL |
| Help and first steps | Search over everything; help texts, guided set-up | 3, 19 | p5 02.10, p27 24.08 | PARTLY | In main: records.search. Missing: help articles, first-steps list per role | GENERAL |

## 3. Imports and connections

| Feature | What it does | A page | B page | Status | Evidence / what is missing | For whom |
| --- | --- | --- | --- | --- | --- | --- |
| Import with preview | Upload files, map columns, see what is new or changed, bad rows named | 12 | p6 03.01 | PLANNED | In main: CSV import. TIMPK, TIMPR, TIMPS1, TIMPS | GENERAL |
| Matching a unit over time | Match by several identifiers; one unit bought back keeps its earlier sale | 9 | p6 03.02 | PARTLY | Planned: matching of records (TIMPD1). Missing: ownership periods of a unit, several identifiers per unit | ASSET-SELLER |
| Which system owns a field | An outside update never overwrites a protected local value in silence | 3 | p6 03.03 | PLANNED | TIMPD1, TIMPD (part-40-changes.md) | GENERAL |
| Connections to the trade's own systems | Read stock, deals and jobs from the systems the trade uses | 3, 6, 8 | p6 03.04, 03.05 | PARTLY | In main: connector frame (T08A), scheduled imports (T09F). Missing: every named adapter | CAR-ONLY. General form: one adapter per trade system, chosen by the industry pack |
| Import runs and retry | Last run, counts, failures, safe retry | 8 | p6 03.06 | HAVE | T09F (import schedules and their runs) | GENERAL |
| Move from an old system | Trial run, totals compared, undo, cut-over | 19 | p6 03.07 | PLANNED | TIMPS1, TIMPS2, TIMPS, TIMPD | GENERAL |
| Connection settings per provider | Credentials and mapping per provider and branch | 3 | p6 03.08 | PARTLY | In main: T08A, TOAU. Missing: a connection per branch | GENERAL |
| Full export with stable ids | Everything a tenant may take out | 3 | p6 03.09 | PLANNED | In main: CSV. T11F | GENERAL |
| Outgoing webhooks | New leads, messages and orders sent to another system | 6 | p28 (left out) | PLANNED | T09E | GENERAL |
| Public API | Read stock and records from an own website | 7 | p28 (left out) | PLANNED | T09A | GENERAL |

## 4. Units in stock (a car, a boat, a machine)

| Feature | What it does | A page | B page | Status | Evidence / what is missing | For whom |
| --- | --- | --- | --- | --- | --- | --- |
| Unit intake | Create a unit from an identifier or a template: used, new, expected, not yet registered | 3, 12, 19 | p7 04.01 | MISSING | Record types are configurable; no unit type or template exists (part 16 leaves serial numbers out) | ASSET-SELLER |
| Words and fields by industry and class | The class of unit decides labels, fields, units of measure | 16 | p7 04.02 | MISSING | Labels and fields are data per template; nothing switches them by industry or class (step 3) | GENERAL |
| Data from an outside register | Fill a unit from an authority or data supplier; show source and time | 3, 12, 19 | p7 04.03 | MISSING | Connector frame only (T08A) | ASSET-SELLER |
| Risk checks and holds | Debt, lien, history alerts; a flagged unit waits for a decision | 4, 6, 12, 19 | p7 04.04 | MISSING | None found | ASSET-SELLER |
| Unit record | Status, prices, costs, files, notes, events of one unit together | 2, 12, 15, 20 | p7 04.05 | PARTLY | In main: detail, tabs, timeline, attachments, history. Missing: the ready unit type and its links to deals, jobs, costs | ASSET-SELLER |
| Stock list | Filters, saved columns, grid with pictures, same on a phone | 3, 12, 15 | p7 04.06 | PARTLY | In main: list, board, views. Missing: a grid of picture cards | GENERAL |
| Unit life cycle and transfers | Expected, received, in preparation, for sale, reserved, delivered, archived; moves between branches | 3, 10, 20 | p7 04.07 | MISSING | T16C moves quantities, not single units | ASSET-SELLER |
| Price history and costs per unit | Price changes with author; every cost on the unit; margin | 3, 12, 15, 20 | p7 04.08 | PARTLY | In main: field history, computed fields. Missing: cost entries fed by bills and jobs | ASSET-SELLER |
| Equipment and options list | Lists by paste, template or source; key items first; defaults per branch | 3 | p7 04.09 | MISSING | None found | ASSET-SELLER |
| Mobile stock work | Add, photograph and change units on a phone | 3, 12, 15, 19 | p7 04.10 | PARTLY | In main: installable web app. Missing: scan of a code or plate, picture order | GENERAL |

## 5. Sourcing, valuation and buying

| Feature | What it does | A page | B page | Status | Evidence / what is missing | For whom |
| --- | --- | --- | --- | --- | --- | --- |
| Offers from private sellers | Match sellers to wishes; who handles whom | 2, 19 | p8 05.01 | MISSING | None found | ASSET-SELLER |
| Market valuation | Value from sold and listed examples, with confidence and freshness | 2, 19 | p8 05.02 | MISSING | None found; needs licensed market data | ASSET-SELLER |
| Comparable units | Filter similar units, price range, days on market | 2, 19 | p8 05.03 | MISSING | None found | ASSET-SELLER |
| Demand and price outlook | Supply against recent sales, expected selling time, price curve | 2 | p8 05.04 | MISSING | None found | ASSET-SELLER |
| Buying calculation | Expected price, costs and margin give the highest bid; low margin goes to an approver | 2 | p8 05.05 | PARTLY | In main: formulas (T07B, T07D), approval step (T08E). Missing: the calculation itself | ASSET-SELLER |
| Purchase decision | Evidence, comments, approval or refusal with a reason; report of refusals | 2, 19 | p8 05.06 | PARTLY | In main: comments, approvals. Missing: the purchase case, reasons, report | ASSET-SELLER |
| Trade-in | The customer's unit is part of the payment; its outstanding loan counts | 7, 13, 19 | p8 05.07 | MISSING | None found | ASSET-SELLER |
| Consignment | Sell for an owner: term, notice, renewal, commission, settlement | 13, 20 | p8 05.08 | MISSING | None found | ASSET-SELLER |
| Supplier bill to units | One bill split over several units | 19 | p8 05.09 | PARTLY | Planned: supplier invoices (T17I). Missing: split over units | ASSET-SELLER |
| Paying a private seller | Several payout lines, loan paid off, difference billed | 20, 23 | p8 05.10 | MISSING | None found | ASSET-SELLER |

## 6. Inspection, preparation and transport

| Feature | What it does | A page | B page | Status | Evidence / what is missing | For whom |
| --- | --- | --- | --- | --- | --- | --- |
| Condition report | Checks by section with photos and drafts, before or after purchase | 2, 20 | p9 06.01 | MISSING | None found (forms have no checklist with photos) | GENERAL |
| Preparation board | A card per unit moves through stages | 2, 10, 20 | p9 06.02 | PARTLY | In main: board, workflows. Missing: the stage template, card at intake | ASSET-SELLER |
| Process templates | Stages with required, optional and parallel steps, owners, times, per site | 2, 10, 20 | p9 06.03 | MISSING | Workflow trees have no parallel steps and no checklist (docs/WORKFLOWS.md) | GENERAL |
| Handing over to the next team | The next owner gets one notice with a link | 2, 10 | p9 06.04 | HAVE | Workflow steps notify, approval, updateRecord (T07A, T08E) | GENERAL |
| Transport booking | Order transport; booking number and cost on the unit | 20 | p9 06.05 | MISSING | None found | GENERAL |
| Link between preparation and jobs | A finished job moves the right stage | 3, 10 | p9 06.06 | MISSING | Waits for jobs | ASSET-SELLER |
| Links for outside partners | A partner confirms, uploads, finishes a step without an account | 10, 20 | p9 06.07 | PARTLY | Planned: T20D, read-only links to one record. Missing: links that write or upload, links over several units | GENERAL |
| Capacity, delay and time in stage | Queues, late work, idle units, slow stages | 3, 10, 20 | p9 06.08 | MISSING | None found | GENERAL |
| Ready to advertise | The draft advertisement starts when the required work is done | 3, 21 | p9 06.09 | MISSING | None found | ASSET-SELLER |

## 7. Pictures and video

| Feature | What it does | A page | B page | Status | Evidence / what is missing | For whom |
| --- | --- | --- | --- | --- | --- | --- |
| Picture library per unit | Pictures, video, 360 degrees; order; import by link | 4, 12 | p10 07.01 | PARTLY | In main: attachments (JPEG, PNG, GIF, WebP). Missing: video, 360 degrees, a set order, import by link | GENERAL |
| Picture lists | Required angles with examples per class of unit | 4 | p10 07.02 | MISSING | None found | ASSET-SELLER |
| Guided camera | Outline, level, grid, retake | 4, 16 | p10 07.03 | MISSING | None found; the site policy blocks the camera today | ASSET-SELLER |
| Frames and logos | Reusable frames, logo, masked identifiers, per branch | 4, 16 | p10 07.04 | MISSING | None found | GENERAL |
| AI picture editing | New background, light, straightening, in batches; failed jobs are free | 4, 16, 21 | p10 07.05 | MISSING | None found | GENERAL |
| Picture styles per class | Boats, machines, interiors, bikes each treated rightly | 16 | p10 07.06 | MISSING | None found | ASSET-SELLER |
| Approve and label edited pictures | Compare, accept, go back; mark AI edits | 4 | p10 07.07 | MISSING | None found | GENERAL |
| Picture suppliers | Outside photo and video services deliver to the right unit | 5, 21 | p10 07.08 | MISSING | None found | GENERAL |
| Short videos from pictures | Clips with price, music, closing line | 17 | p10 07.09 | MISSING | None found (section 16: advertising makes no pictures or video) | GENERAL |

## 8. Listings and channels

| Feature | What it does | A page | B page | Status | Evidence / what is missing | For whom |
| --- | --- | --- | --- | --- | --- | --- |
| Listing editor | Create, copy, preview, schedule; contents per channel; standard texts | 3, 4, 13, 21 | p11 08.01 | MISSING | None found | ASSET-SELLER |
| Listing checks and attachments | Required fields per channel, forbidden text, documents, video link | 4, 21 | p11 08.02 | MISSING | None found | ASSET-SELLER |
| Publishing to marketplaces | One listing on several outside marketplaces, state and errors per channel | 5, 13, 14, 15, 18, 21 | p11 08.03, 08.09 | MISSING | None found | ASSET-SELLER |
| Rules and bulk changes | Choose units by rule; publish, renew, archive many; cost shown first | 3, 14, 21 | p11 08.04 | MISSING | None found | ASSET-SELLER |
| Listing results | Views, clicks, calls, enquiries, sales per listing | 6, 14, 21 | p11 08.06 | MISSING | None found | ASSET-SELLER |
| Stock in social and paid advertising | New units enter, sold ones leave campaigns; posts on social pages | 6, 14, 16, 17 | p11 08.07 | PARTLY | Planned: part 41 (Meta, Google, TikTok). Missing: a stock feed, unpaid posts | ASSET-SELLER |
| Done-for-you advertising | Campaigns planned and run for the company | 6, 14, 18 | p11 08.07 | PLANNED | Part 41 (TADK to TADV) | GENERAL |
| Campaign pages and badges | A page with chosen units, badge on the picture, start and end | 5, 6, 7 | p11 08.08, p22 19.06 | PARTLY | Planned: site pages (TWS1, TWS7). Missing: chosen units, badges, end date | GENERAL |

## 9. Sales, offers and delivery

| Feature | What it does | A page | B page | Status | Evidence / what is missing | For whom |
| --- | --- | --- | --- | --- | --- | --- |
| Deals with an owner | Customer, unit, status, tasks; handed over with their history | 6, 12, 21 | p12 09.01 | HAVE | templates/crm deal, task, interaction; T10D | GENERAL |
| Trial and viewing bookings | Reserve unit and time, signed trial agreement, return state | 13, 16, 21 | p12 09.02, p24 21.06 | PARTLY | In main: TSCH (one calendar per tenant). Planned: TSCH2, TWS2. Missing: booking a unit or a person, trial agreement, return | ASSET-SELLER |
| Offer builder | Price, discount, trade-in, financing, extras, margin; versions | 6, 16, 21, 23 | p12 09.03 | PARTLY | In main: quotes with lines (T10D). Missing: trade-in, financing, internal margin, versions | GENERAL |
| Extras catalogue | Accessories, services, guarantees that fit the unit; sold per seller | 5, 7, 22 | p12 09.04, p25 22.05 | PARTLY | Planned: product (T15I), shop (TWS10). Missing: fits-which-unit, cost, attach rate | GENERAL |
| Following up offers | Send, remind when unopened, reasons for lost sales, later chances | 11, 12, 21 | p12 09.05 | PARTLY | In main: workflows with e-mail and waits. Missing: opened or not, loss reasons, stop at acceptance | GENERAL |
| Reservations | Hold a unit for a buyer until a time; only one can | - | p12 09.06 | PARTLY | Part 16 leaves reservations out; `packages/scheduling` and `packages/server/src/schedule/holds.ts` already hold a slot with a no-overlap lock, for appointments: reuse | GENERAL |
| Customer checks | Company, VAT number, credit, identity, source of money | 13, 22 | p12 09.07 | PARTLY | In main: VAT-number check (T15V). Missing: credit, identity evidence, source-of-funds review that blocks | GENERAL |
| Delivery checklist | Payment, papers, keys, cover; receipt at handover | 22 | p12 09.08 | MISSING | None found | ASSET-SELLER |
| Change of owner in the register | Report transfer or status to an authority | 14, 18, 19 | p12 09.09 | MISSING | None found | CAR-ONLY. General form: a report to an official register, per country and class (boats, machines, property) |

## 10. Agreements, signatures and documents

| Feature | What it does | A page | B page | Status | Evidence / what is missing | For whom |
| --- | --- | --- | --- | --- | --- | --- |
| Agreement types | Purchase, sale, consignment, trial, rental, storage from deal data | 2, 13, 16, 20 | p13 10.01 | PARTLY | In main: print templates (T10A). Missing: an agreement record with terms and exceptions | GENERAL |
| Document template editor | Fields, joined values, conditions, logo; group and branch versions; fillable PDF | 5, 16 | p13 10.02 | PARTLY | In main: T10A, T10P. Missing: filling an uploaded PDF, inheritance by branch | GENERAL |
| Condition declaration for the buyer | Legal condition sheet, per type of drive or class; shown online | 5, 15, 20, 26 | p13 10.03 | MISSING | None found | CAR-ONLY. General form: a condition sheet per class of unit and country |
| Price signs with a code | Printed sign with price, monthly cost, code to the page | 5, 12, 15, 20 | p13 10.04 | PARTLY | In main: print.barcode (QR), print.image. Missing: sign layouts, a public page to point to | ASSET-SELLER |
| Electronic signatures | National e-identity, signing service or paper; customer signs on a phone | 2, 6, 13, 16, 22, 26 | p13 10.05, p24 21.04 | MISSING | None found | GENERAL |
| Signing order and reminders | One or both parties, in order, mixed with paper | 16, 22 | p13 10.06 | MISSING | None found | GENERAL |
| Archive of signed documents | The exact signed copy stays, by deal, unit and customer | 13, 16 | p13 10.07 | PARTLY | In main: attachments, rights. Planned: stored PDFs of posted invoices (T15D, T15S). Missing: locked signed copies | GENERAL |
| Amend or cancel an agreement | New version, new signatures, credit; old one kept | 22 | p13 10.08 | MISSING | None found | GENERAL |

## 11. Financing, insurance, guarantees and factory orders

| Feature | What it does | A page | B page | Status | Evidence / what is missing | For whom |
| --- | --- | --- | --- | --- | --- | --- |
| Financing calculator | Cash, loan, lease: deposit, term, residual, fees, monthly and total cost | 5, 7, 22 | p14 11.01, p25 22.03 | MISSING | None found | GENERAL |
| Which offer fits which unit | Rules by brand, age, usage, price; fallback | 5 | p14 11.02 | MISSING | None found | ASSET-SELLER |
| Financing applications | Send, follow, decision, expiry, linked to delivery | 22 | p14 11.03 | MISSING | None found | GENERAL |
| Income from financing | Commission and interest margin per lender, hidden from the customer | 22 | p14 11.04 | MISSING | None found | GENERAL |
| Insurance offers | Compare cover, personal premium, accept | 5, 7, 14 | p14 11.05, p25 22.04 | MISSING | None found | ASSET-SELLER |
| Guarantee products | Match by age and usage, mark-up, registration, certificate | 5, 13, 22 | p14 11.06 | MISSING | None found | ASSET-SELLER |
| Manufacturer price lists | Versions; a new price touches new offers only | 22, 23 | p14 11.07 | MISSING | None found (scheduled import T09F can carry files) | GENERAL |
| Product configurator | Version, colours, options that fit together, total price | 23 | p14 11.08 | MISSING | None found | GENERAL |
| Factory orders and tracking | Signed offer becomes an order; customer sees the milestones | 23, 26 | p14 11.09, p24 21.09 | PARTLY | Planned: purchase orders (T17O), portal (T20B). Missing: link to the sale, milestones for the customer | GENERAL |

## 12. Invoicing, payments and accounting

| Feature | What it does | A page | B page | Status | Evidence / what is missing | For whom |
| --- | --- | --- | --- | --- | --- | --- |
| Invoices from an offer, agreement or job | Draft, number, due date, PDF, e-mail | 13, 16, 23 | p15 12.01 | PLANNED | In main: T15T, T15X, T15J. T15I, T15S, T15Q | GENERAL |
| Tax on second-hand goods | Tax on the margin, per unit, beside normal tax | 13, 23 | p15 12.02 | PARTLY | In main: tax package, country packs. Missing: the margin scheme (no hit in packages/tax or country-packs) | GENERAL |
| Payments and reminders | Part payments, open amounts, overdue reminder | 13, 16, 23 | p15 12.03 | PLANNED | T15I, T15W | GENERAL |
| Credits and corrections | Full or part credit that names the original | 13, 22, 23 | p15 12.04 | PLANNED | T15I | GENERAL |
| Many invoices at once | One invoice for several jobs; issue, send or print in one go | 23, 24, 25 | p15 12.05 | MISSING | T15S leaves bulk printing out | GENERAL |
| Paying online | Link or code for an invoice, deposit or order; refunds; local providers; payouts | 14, 23, 26 | p15 12.06, p24 21.05 | PARTLY | Planned: TWS9 (Stripe). Missing: paying an invoice by link, local providers (Swish, Svea), payouts | GENERAL |
| Supplier bills | Match, due dates, approve, block | 23 | p15 12.07 | PLANNED | In main: T17P. T17I, T17W | GENERAL |
| Outside accounting systems | Send invoices, entries, bills to the company's accounting | 8, 23, 26 | p15 12.08 | PARTLY | Planned: own ledger (part 18), SIE 4 file (T18S). Missing: direct links (Fortnox, Visma) | GENERAL |
| Bank and payment matching | Match payments and entries, retry blocked ones | 23 | p15 12.09 | PARTLY | Planned: list of failed postings with retry (T18A). Missing: bank statements (left out by part 18) | GENERAL |
| Financial statements and exports | Result, balance, by cost centre and period | 11, 13, 23 | p15 12.10, p21 18.11 | PLANNED | T18R, T18X | GENERAL |
| Deposits and advances | Take in advance, use on the bill, credit the rest | 24 | p17 14.08 | MISSING | None found | GENERAL |

## 13. Service jobs and staff planning

| Feature | What it does | A page | B page | Status | Evidence / what is missing | For whom |
| --- | --- | --- | --- | --- | --- | --- |
| Workshop on its own | Service module without the sales modules | 24 | p16 13.01 | MISSING | Plans can switch modules; the module does not exist | GENERAL |
| Work orders | Customer or internal job with tasks, photos, meter reading | 24 | p16 13.02 | MISSING | None found | GENERAL |
| Job types and controls | Priorities, states for parts and approval, who may delete | 24 | p16 13.03 | MISSING | None found | GENERAL |
| Estimates and job templates | Rates, fixed prices, parts; customer approves; no bill with unpriced work | 24 | p16 13.04 | MISSING | None found | GENERAL |
| Planning calendar per person | Day and week, drag, capacity, overlap, absence | 10, 24 | p16 13.05 | PARTLY | In main: calendar block with moving. Missing: a column per person, capacity, overlap, absence | GENERAL |
| Technician's day | My jobs on a phone, start and stop time, no prices | 24 | p16 13.06 | MISSING | None found (no time registration) | GENERAL |
| Attendance and leave | Clock in by code, leave requests, approved absence blocks planning | 24 | p16 13.07 | MISSING | None found | GENERAL |
| Loan units | Lend a unit during a job; no sale meanwhile | 24 | p16 13.08 | MISSING | None found | ASSET-SELLER |
| Service reminders | Find who is due by last visit and interval | 11 | p16 13.09 | PARTLY | In main: scheduled workflows, e-mail. Missing: due date from job history, one reminder per visit | GENERAL |

## 14. Parts, service records and job billing

| Feature | What it does | A page | B page | Status | Evidence / what is missing | For whom |
| --- | --- | --- | --- | --- | --- | --- |
| Parts catalogues | Parts and labour times that fit the unit, from suppliers | 24 | p17 14.01 | MISSING | None found | ASSET-SELLER |
| Workshop data suppliers | Jobs, estimates, times from trade data services | 8 | p17 14.02 | MISSING | None found | CAR-ONLY. General form: technical data service per trade |
| Parts stock | Receipts, bins, counts, reserved quantities | 11, 24 | p17 14.03 | PARTLY | In main: T16V. Planned: T16C, T17S. Missing: bins, reservations | GENERAL |
| Parts on a job | Take, return, lock when billed | 24 | p17 14.04 | PARTLY | Planned: stock moves (T16C). Missing: link to a job | GENERAL |
| Service report | Checks, readings, advice, next service; signed and locked | 24 | p17 14.05 | MISSING | None found | GENERAL |
| Internal costs | Work and parts on own units, without customer revenue | 11, 24 | p17 14.06 | MISSING | None found | ASSET-SELLER |
| Part prices and below-cost alerts | List, real price, discount, contribution; exceptions | 11 | p17 14.07 | MISSING | None found | GENERAL |

## 15. Storage for customers

| Feature | What it does | A page | B page | Status | Evidence / what is missing | For whom |
| --- | --- | --- | --- | --- | --- | --- |
| Customers' goods in storage | Own and customers' goods apart; owner, season, state | 15, 25 | p18 15.01 | MISSING | None found | GENERAL |
| Tyre and wheel data | Size per axle, rim, tread depth per wheel | 15, 25 | p18 15.02 | MISSING | None found | CAR-ONLY. General form: measurements per class of stored goods (sails, batteries, tyres) |
| Goods that fit a unit | Find fitting sets, add to an offer, cost on the unit | 15, 25 | p18 15.03 | MISSING | None found | ASSET-SELLER |
| Storage places | Room, rack, shelf; one set per place | 25 | p18 15.04 | MISSING | Part 16 leaves bins out | GENERAL |
| Labels, scan and photos | Print a label per piece; scan opens it | 25 | p18 15.05 | PARTLY | In main: barcode printing (T10A). Missing: scan, photo by code | GENERAL |
| Stocktaking | Count by scan or hand, differences booked | 25 | p18 15.06 | PARTLY | Planned: count moves (T16C). Missing: scanning, single units | GENERAL |
| Seasonal exchange | One set out, one in, in one step, with a job | 25 | p18 15.07 | MISSING | None found | CAR-ONLY. General form: exchange of stored goods in one step (boat gear, equipment) |
| Storage agreement and season billing | Terms, renewal, one bill per season | 25 | p18 15.08 | MISSING | None found | GENERAL |

## 16. Rental

| Feature | What it does | A page | B page | Status | Evidence / what is missing | For whom |
| --- | --- | --- | --- | --- | --- | --- |
| Availability of a unit | One calendar for rental, job, sale and loan; no double booking | 25 | p19 16.01 | PARTLY | `packages/scheduling` and `packages/server/src/schedule/holds.ts` have availability and holds for appointments: reuse | GENERAL |
| Rental agreement | Customer, extra users, planned and real start | 25 | p19 16.02 | MISSING | None found | GENERAL |
| Rental rates and terms | Included usage, extra usage, deposit, own risk | 25 | p19 16.03 | MISSING | None found | GENERAL |
| Billing periods | Day, calendar month, same date, 30 days | 25 | p19 16.04 | MISSING | None found | GENERAL |
| Recurring invoices | A draft per period, never twice | 25 | p19 16.05 | MISSING | T15I leaves recurring invoices out | GENERAL |
| State at handover and return | Photos side by side, also from the customer's phone | 25, 26 | p19 16.06 | MISSING | None found | GENERAL |
| Costs passed on | Billable or not, tax and account kept | 25 | p19 16.07 | MISSING | None found | GENERAL |
| Return and final bill | Extra usage, delay, damage, unused rent | 25 | p19 16.08 | MISSING | None found | GENERAL |

## 17. AI and automation

| Feature | What it does | A page | B page | Status | Evidence / what is missing | For whom |
| --- | --- | --- | --- | --- | --- | --- |
| Assistant by text and voice | Conversation with history, own rights | 9, 19 | p20 17.01 | PLANNED | In main: T13D, chat block. TAS1, TAS3 | GENERAL |
| Ask about the business | Find records, explain figures with their source | 9, 19 | p20 17.02 | HAVE | T13D (grounded answers) | GENERAL |
| Actions after a yes | Shows the change, saves once confirmed | 19 | p20 17.03 | PLANNED | T13B, TAS1, TAS8 | GENERAL |
| Help while building | Proposes pages, fields, workflows | - | p20 17.04 | HAVE | T13E | GENERAL |
| AI step in a workflow | With limits and a person as fallback | - | p20 17.05 | HAVE | T13F | GENERAL |
| Reading labels and papers by camera | Plate, type label, identity card, tyre side; person checks | 15, 16 | p20 17.06 | PARTLY | Planned: TAS2, TIMPU3. Missing: fields per class, identity cards | GENERAL |
| Listing texts and captions | Text from checked facts, in the house style; proofreading | 4, 19, 21 | p20 17.07 | MISSING | Planned only for advertisements (TADW) | GENERAL |
| Exceptions and advice | Old stock, low margin, unbilled work, each with evidence | 8, 9 | p20 17.08 | MISSING | None found | GENERAL |
| Quality checks of the AI | Test sets, limits, costs, manual way when it is down | - | p20 17.09 | PLANNED | In main: T13C, TEVL. TEVL2, part 44 | GENERAL |

## 18. Reports, targets and forecasts

| Feature | What it does | A page | B page | Status | Evidence / what is missing | For whom |
| --- | --- | --- | --- | --- | --- | --- |
| Dashboards per role | Own figures, shortcuts per role | 8, 19 | p21 18.01 | HAVE | T04, figure and chart blocks. Personal order: TUP1 | GENERAL |
| Report builder | Tables, charts, calculated columns, compare periods | 8 | p21 18.02 | HAVE | T10B, packages/print/src/report | GENERAL |
| Sharing a report | Copy or live link, rights checked again | 8, 9 | p21 18.03 | PLANNED | TAS5 | GENERAL |
| Reports by e-mail on a schedule | Branded PDF by day, week or month with AI summary | 9 | p21 18.04 | PARTLY | In main: report PDF (T10B), schedules (T08E). Missing: sending the report by schedule, summary | GENERAL |
| Targets, budgets and scenarios | Per person, branch, company; copy last year; what if | 8, 9, 23 | p21 18.05 | MISSING | Part 18 leaves budgets out | GENERAL |
| Sales and seller results | Sales, margin, conversion, extras, rank, open orders | 9, 13, 21 | p21 18.06 | PARTLY | In main: reports over deals. Missing: margin, extras, rank | GENERAL |
| Plan against outcome per deal | Expected and real costs of one unit, down to the entry | 9 | p21 18.07 | MISSING | None found | ASSET-SELLER |
| Stock age and tied-up money | Days held, holding cost, slow models, thresholds | 10, 12, 15 | p21 18.08 | MISSING | None found | ASSET-SELLER |
| Market share | Own sales against official registrations | 10 | p21 18.09 | MISSING | None found | CAR-ONLY. General form: own sales against a public statistic of the trade |
| Job and parts figures | Capacity, billed hours, productivity, open work | 9, 10, 11 | p21 18.10 | MISSING | None found | GENERAL |
| Return calculator | Gain from faster turnover | 9, 10 | p21 18.11 | MISSING | None found | GENERAL |
| Group totals | One view over several companies | 8, 15 | p21 (check) | PARTLY | In main: entities, exchange rates (T14E, T14R). Missing: consolidation between companies (left out by part 18) | GENERAL |

## 19. Website and showroom

| Feature | What it does | A page | B page | Status | Evidence / what is missing | For whom |
| --- | --- | --- | --- | --- | --- | --- |
| Website on an own domain | Hosting, certificate, availability | 7, 14, 17, 26 | p22 19.01 | PLANNED | In main: custom domains (T20E). TWS1 | GENERAL |
| Ready designs | Several complete designs; switching keeps the content | 17 | p22 19.02 | PARTLY | Planned: design as data, 12 parts with variants (TWS7). Missing: a set of complete designs, layouts for a unit | GENERAL |
| Visual page editor | Drag, drop and edit by hand | 7, 17 | p22 19.03 | MISSING | Left out on purpose: TWS7 "An editor" out of scope; REQUIREMENTS section 19 (see comparison.md) | GENERAL |
| Pages and menus | Nested pages, menus, contact and hours | 7, 14, 17, 18 | p22 19.04 | PLANNED | TWS7, TWS1 | GENERAL |
| Draft, publish, go back | Preview, versions, rollback | 7 | p22 19.05 | PLANNED | TWS1, TWS4 | GENERAL |
| Showroom for an existing website | Stock and forms embedded in a site built elsewhere | 7, 26 | p22 19.07 | MISSING | None found | ASSET-SELLER |
| Found by search engines | Stable addresses, structured data, sitemap | 7, 14, 17 | p22 19.08 | PLANNED | TWS7, TWS1 | GENERAL |
| Custom snippets on a site | Own code with rollback | - | p22 19.09 | MISSING | TWS7 leaves free HTML out; tracking is TWS3 | GENERAL |
| Stock on the website | Units appear when for sale, leave when sold | 7, 14, 17, 26 | p23 20.01 | PARTLY | Planned: bound products (TWS10). Missing: units, imports from marketplaces, removal | ASSET-SELLER |
| Search and filters for visitors | Filter, sort, count, no-match advice, address can be shared | 7, 17 | p23 20.02 | MISSING | None found | ASSET-SELLER |
| Page of a unit | Gallery, facts, price, monthly cost, questions, similar units | 7, 17, 26 | p23 20.03 | MISSING | None found | ASSET-SELLER |
| Saved and compared units | Favourites, side by side, alert on price | - | p23 20.04 | MISSING | None found | GENERAL |
| Enquiry forms | Contact, callback, interest, into the CRM | 14, 17, 18, 26 | p23 20.05 | PLANNED | TWS8 | GENERAL |
| Sell-to-us forms | Seller describes a unit, with photos, for sale, trade-in or consignment | 7, 14, 17, 26 | p23 20.06 | PARTLY | Planned: forms (TWS8, no attachments). Missing: photos, valuation, buying queue | ASSET-SELLER |
| Website chat that knows the stock | Answers from stock and facts, hands over | 18 | p23 20.07 | PARTLY | In main: TINB3, TWEM, TKNW. Planned: TWS17, TKNW2. Missing: answers from stock | GENERAL |
| Chat rules and figures | Says it is AI, deletes after a time, counts questions | 18 | p23 20.08 | PARTLY | In main: AI disclosure setting. Missing: retention per tenant, removal of identity numbers, figures | GENERAL |
| Website figures | Visits, devices, sources, views per unit | 14, 18 | p23 20.09 | PARTLY | Planned: TWS3, TWS13. Missing: figures per unit, searches without a match | GENERAL |
| From advertisement to sale | Which campaign brought which customer | 13, 18 | p23 20.10 | PLANNED | TADI, TADC, TWS13 | GENERAL |

## 20. Customer portal, bookings and online order

| Feature | What it does | A page | B page | Status | Evidence / what is missing | For whom |
| --- | --- | --- | --- | --- | --- | --- |
| Customer accounts | Own offers, documents, bills, service history | 26 | p24 21.01 | PLANNED | In main: T20A. T20B | GENERAL |
| Links to one document | Expiry, revoke | 26 | p24 21.02 | PLANNED | T20D | GENERAL |
| Accept or decline an offer online | The customer answers on a page; old versions refused | 26 | p24 21.03 | PARTLY | Planned: T20D (read-only). Missing: the answer, version check | GENERAL |
| Service booking online | Choose service, price, place, time; becomes a job | 17, 26 | p24 21.07 | PARTLY | Planned: TWS2. Missing: services with price, several places, job templates | GENERAL |
| Booking by partner companies | Branded request page; accept or refuse with a reason | 26 | p24 21.08 | MISSING | None found | GENERAL |
| Which units can be bought online | Per branch or unit, with terms | 7 | p25 22.01 | MISSING | TWS10 sells products, not single units | ASSET-SELLER |
| Trade-in value online | Value from the answers, less a set reduction | 7 | p25 22.02 | MISSING | None found | ASSET-SELLER |
| Buyer's identity and delivery | Identity check; pickup or delivery by distance | 7 | p25 22.06 | PARTLY | Planned: one delivery fee (TWS10). Missing: identity, distance, area | GENERAL |
| Order that waits for approval | Terms frozen, unit held, approved or released with refund | 6, 7 | p25 22.07, 22.08 | MISSING | TWS10 sells at once | GENERAL |

## 21. Marketplace and auctions between companies

| Feature | What it does | A page | B page | Status | Evidence / what is missing | For whom |
| --- | --- | --- | --- | --- | --- | --- |
| Public marketplace | Stock of several companies that agreed, in one place | 6 | p26 23.01 | MISSING | None found | ASSET-SELLER |
| Marketplace enquiries | To the selling company only | 6 | p26 23.02 | MISSING | None found | ASSET-SELLER |
| Private seller gets offers | Several companies bid, seller picks one | 6 | p26 23.03 | MISSING | None found | ASSET-SELLER |
| Trade between companies | Wholesale stock, wanted lists, matches | 19 | p26 23.04 | MISSING | None found | ASSET-SELLER |
| Bidding | Start, end, reserve, steps, late bids refused | 6, 19 | p26 23.05 | MISSING | None found | ASSET-SELLER |
| Auction settlement | Winner, documents, fees, once | - | p26 23.06 | MISSING | None found | ASSET-SELLER |
| Moderation and disputes | Suspicious listings, appeals | - | p26 23.07 | MISSING | None found | ASSET-SELLER |
| One availability everywhere | A sale in one channel closes all others | 13, 21 | p26 23.08, p4 01.04 | MISSING | None found | ASSET-SELLER |

## 22. Release checks and operation

| Feature | What it does | A page | B page | Status | Evidence / what is missing | For whom |
| --- | --- | --- | --- | --- | --- | --- |
| Isolation between companies | Tested on every way data leaves | - | p27 24.01 | HAVE | K1 suite; T11B, T11D | GENERAL |
| Privacy | Consent, retention, export and deletion of one person | 18 | p27 24.02 | PLANNED | T12I, T11F, TWS3 | GENERAL |
| Phone and desktop alike | Same tasks everywhere, accessible | 3, 15, 19 | p27 24.03 | HAVE | Installable web app; e2e/a11y. Native apps are refused by REQUIREMENTS section 2 | GENERAL |
| Tests and safe release | Checks block a bad release | - | p27 24.04 | HAVE | T00, TCI, T11E | GENERAL |
| Monitoring | Failures, queues, alerts | - | p27 24.05 | HAVE | T11D, TOBS, TOBX | GENERAL |
| Backup and restore | Copies, rehearsed restore | 12 | p27 24.06 | HAVE | T01C, TRST1 | GENERAL |
| Scale | Thousands of companies, one cannot slow the others | - | p27 24.07 | HAVE | T06C, TPERF, T02A | GENERAL |

## Counts

| Status | GENERAL | ASSET-SELLER | CAR-ONLY | All |
| --- | --- | --- | --- | --- |
| HAVE | 20 | 0 | 0 | 20 |
| PLANNED | 31 | 0 | 0 | 31 |
| PARTLY | 42 | 12 | 1 | 55 |
| MISSING | 51 | 45 | 6 | 102 |
| All | 144 | 57 | 7 | 208 |

## Where each missing piece is planned

Every PARTLY and MISSING row above, with the track of the first cut that builds it (`autobuild/tracks/part-48.json` to `part-57.json`); a PARTLY row builds only its missing piece. TIP4 (choosing and changing the industry) and TIP5 (the staff signup link) come from the owner's words, not from a row.

| Feature | B | Status | Track | Part |
| --- | --- | --- | --- | --- |
| Usage billing by unit used | 01.08 | PARTLY | TLST4 | 51 |
| One customer record | 02.01 | PARTLY | TSAL6 | 52 |
| Enquiry inbox and routing | 02.02, 08.05 | PARTLY | TSAL6 | 52 |
| E-mail, chat and calls in one conversation | 02.03 | PARTLY | TSAL6 | 52 |
| Email campaigns | 02.04 | MISSING | TSAL7 | 52 |
| Offline work | 02.05 | PARTLY | TPREP1 | 50 |
| Staff messages | 02.08 | PARTLY | TWRK6 | 54 |
| Help and first steps | 02.10, 24.08 | PARTLY | TFIG5 | 57 |
| Matching a unit over time | 03.02 | PARTLY | TIP2 | 48 |
| Connections to the trade's own systems | 03.04, 03.05 | PARTLY | TIP7 | 48 |
| Connection settings per provider | 03.08 | PARTLY | TIP7 | 48 |
| Unit intake | 04.01 | MISSING | TIP2 | 48 |
| Words and fields by industry and class | 04.02 | MISSING | TIP1 | 48 |
| Data from an outside register | 04.03 | MISSING | TIP7 | 48 |
| Risk checks and holds | 04.04 | MISSING | TIP7 | 48 |
| Unit record | 04.05 | PARTLY | TIP2 | 48 |
| Stock list | 04.06 | PARTLY | TIP2 | 48 |
| Unit life cycle and transfers | 04.07 | MISSING | TIP2 | 48 |
| Price history and costs per unit | 04.08 | PARTLY | TIP3 | 48 |
| Equipment and options list | 04.09 | MISSING | TIP3 | 48 |
| Mobile stock work | 04.10 | PARTLY | TIP6 | 48 |
| Offers from private sellers | 05.01 | MISSING | TBUY1 | 49 |
| Market valuation | 05.02 | MISSING | TBUY2 | 49 |
| Comparable units | 05.03 | MISSING | TBUY2 | 49 |
| Demand and price outlook | 05.04 | MISSING | TBUY2 | 49 |
| Buying calculation | 05.05 | PARTLY | TBUY1 | 49 |
| Purchase decision | 05.06 | PARTLY | TBUY1 | 49 |
| Trade-in | 05.07 | MISSING | TBUY3 | 49 |
| Consignment | 05.08 | MISSING | TBUY4 | 49 |
| Supplier bill to units | 05.09 | PARTLY | TBUY5 | 49 |
| Paying a private seller | 05.10 | MISSING | TBUY3 | 49 |
| Condition report | 06.01 | MISSING | TPREP1 | 50 |
| Preparation board | 06.02 | PARTLY | TPREP2 | 50 |
| Process templates | 06.03 | MISSING | TPREP2 | 50 |
| Transport booking | 06.05 | MISSING | TPREP5 | 50 |
| Link between preparation and jobs | 06.06 | MISSING | TWRK5 | 54 |
| Links for outside partners | 06.07 | PARTLY | TPREP4 | 50 |
| Capacity, delay and time in stage | 06.08 | MISSING | TPREP3 | 50 |
| Ready to advertise | 06.09 | MISSING | TPREP3 | 50 |
| Picture library per unit | 07.01 | PARTLY | TLST1 | 51 |
| Picture lists | 07.02 | MISSING | TLST2 | 51 |
| Guided camera | 07.03 | MISSING | TLST2 | 51 |
| Frames and logos | 07.04 | MISSING | TLST3 | 51 |
| AI picture editing | 07.05 | MISSING | TLST3 | 51 |
| Picture styles per class | 07.06 | MISSING | TLST3 | 51 |
| Approve and label edited pictures | 07.07 | MISSING | TLST3 | 51 |
| Picture suppliers | 07.08 | MISSING | TLST1 | 51 |
| Short videos from pictures | 07.09 | MISSING | TLST7 | 51 |
| Listing editor | 08.01 | MISSING | TLST5 | 51 |
| Listing checks and attachments | 08.02 | MISSING | TLST5 | 51 |
| Publishing to marketplaces | 08.03, 08.09 | MISSING | TLST6 | 51 |
| Rules and bulk changes | 08.04 | MISSING | TLST6 | 51 |
| Listing results | 08.06 | MISSING | TLST6 | 51 |
| Stock in social and paid advertising | 08.07 | PARTLY | TLST7 | 51 |
| Campaign pages and badges | 08.08, 19.06 | PARTLY | TSHO2 | 56 |
| Trial and viewing bookings | 09.02, 21.06 | PARTLY | TSAL5 | 52 |
| Offer builder | 09.03 | PARTLY | TSAL2 | 52 |
| Extras catalogue | 09.04, 22.05 | PARTLY | TSAL2 | 52 |
| Following up offers | 09.05 | PARTLY | TSAL2 | 52 |
| Reservations | 09.06 | PARTLY | TSAL1 | 52 |
| Customer checks | 09.07 | PARTLY | TSAL5 | 52 |
| Delivery checklist | 09.08 | MISSING | TSAL5 | 52 |
| Change of owner in the register | 09.09 | MISSING | TSAL5 | 52 |
| Agreement types | 10.01 | PARTLY | TSAL3 | 52 |
| Document template editor | 10.02 | PARTLY | TSAL3 | 52 |
| Condition declaration for the buyer | 10.03 | MISSING | TSAL3 | 52 |
| Price signs with a code | 10.04 | PARTLY | TSHO1 | 56 |
| Electronic signatures | 10.05, 21.04 | MISSING | TSAL4 | 52 |
| Signing order and reminders | 10.06 | MISSING | TSAL4 | 52 |
| Archive of signed documents | 10.07 | PARTLY | TSAL4 | 52 |
| Amend or cancel an agreement | 10.08 | MISSING | TSAL4 | 52 |
| Financing calculator | 11.01, 22.03 | MISSING | TFIN1 | 53 |
| Which offer fits which unit | 11.02 | MISSING | TFIN1 | 53 |
| Financing applications | 11.03 | MISSING | TFIN2 | 53 |
| Income from financing | 11.04 | MISSING | TFIN2 | 53 |
| Insurance offers | 11.05, 22.04 | MISSING | TFIN3 | 53 |
| Guarantee products | 11.06 | MISSING | TFIN3 | 53 |
| Manufacturer price lists | 11.07 | MISSING | TFIN4 | 53 |
| Product configurator | 11.08 | MISSING | TFIN4 | 53 |
| Factory orders and tracking | 11.09, 21.09 | PARTLY | TFIN4, TFIN8 | 53 |
| Tax on second-hand goods | 12.02 | PARTLY | TFIN5, TFIN12 | 53 |
| Many invoices at once | 12.05 | MISSING | TFIN9 | 53 |
| Paying online | 12.06, 21.05 | PARTLY | TFIN10, TFIN14 | 53 |
| Outside accounting systems | 12.08 | PARTLY | TFIN7 | 53 |
| Bank and payment matching | 12.09 | PARTLY | TFIN7, TFIN11 | 53 |
| Deposits and advances | 14.08 | MISSING | TFIN6 | 53 |
| Workshop on its own | 13.01 | MISSING | TWRK1 | 54 |
| Work orders | 13.02 | MISSING | TWRK1 | 54 |
| Job types and controls | 13.03 | MISSING | TWRK1 | 54 |
| Estimates and job templates | 13.04 | MISSING | TWRK2 | 54 |
| Planning calendar per person | 13.05 | PARTLY | TWRK3 | 54 |
| Technician's day | 13.06 | MISSING | TWRK3 | 54 |
| Attendance and leave | 13.07 | MISSING | TWRK3 | 54 |
| Loan units | 13.08 | MISSING | TWRK5 | 54 |
| Service reminders | 13.09 | PARTLY | TWRK5 | 54 |
| Parts catalogues | 14.01 | MISSING | TWRK4 | 54 |
| Workshop data suppliers | 14.02 | MISSING | TWRK4 | 54 |
| Parts stock | 14.03 | PARTLY | TWRK4 | 54 |
| Parts on a job | 14.04 | PARTLY | TWRK4 | 54 |
| Service report | 14.05 | MISSING | TWRK2 | 54 |
| Internal costs | 14.06 | MISSING | TWRK5 | 54 |
| Part prices and below-cost alerts | 14.07 | MISSING | TWRK4 | 54 |
| Customers' goods in storage | 15.01 | MISSING | TRNT4 | 55 |
| Tyre and wheel data | 15.02 | MISSING | TRNT4 | 55 |
| Goods that fit a unit | 15.03 | MISSING | TRNT5 | 55 |
| Storage places | 15.04 | MISSING | TRNT4 | 55 |
| Labels, scan and photos | 15.05 | PARTLY | TRNT4, TRNT7 | 55 |
| Stocktaking | 15.06 | PARTLY | TRNT4, TRNT7 | 55 |
| Seasonal exchange | 15.07 | MISSING | TRNT5 | 55 |
| Storage agreement and season billing | 15.08 | MISSING | TRNT5 | 55 |
| Availability of a unit | 16.01 | PARTLY | TSAL1 | 52 |
| Rental agreement | 16.02 | MISSING | TRNT1 | 55 |
| Rental rates and terms | 16.03 | MISSING | TRNT1 | 55 |
| Billing periods | 16.04 | MISSING | TRNT2 | 55 |
| Recurring invoices | 16.05 | MISSING | TRNT2 | 55 |
| State at handover and return | 16.06 | MISSING | TRNT3 | 55 |
| Costs passed on | 16.07 | MISSING | TRNT6 | 55 |
| Return and final bill | 16.08 | MISSING | TRNT3 | 55 |
| Reading labels and papers by camera | 17.06 | PARTLY | TIP6 | 48 |
| Listing texts and captions | 17.07 | MISSING | TLST5 | 51 |
| Exceptions and advice | 17.08 | MISSING | TFIG4 | 57 |
| Reports by e-mail on a schedule | 18.04 | PARTLY | TFIG1 | 57 |
| Targets, budgets and scenarios | 18.05 | MISSING | TFIG6 | 57 |
| Sales and seller results | 18.06 | PARTLY | TFIG2 | 57 |
| Plan against outcome per deal | 18.07 | MISSING | TFIG2 | 57 |
| Stock age and tied-up money | 18.08 | MISSING | TFIG7 | 57 |
| Market share | 18.09 | MISSING | TFIG9 | 57 |
| Job and parts figures | 18.10 | MISSING | TFIG3 | 57 |
| Return calculator | 18.11 | MISSING | TFIG7, TFIG8 | 57 |
| Group totals | - | PARTLY | TFIG8 | 57 |
| Ready designs | 19.02 | PARTLY | TSHO2 | 56 |
| Showroom for an existing website | 19.07 | MISSING | TSHO2 | 56 |
| Stock on the website | 20.01 | PARTLY | TSHO1 | 56 |
| Search and filters for visitors | 20.02 | MISSING | TSHO1 | 56 |
| Page of a unit | 20.03 | MISSING | TSHO1 | 56 |
| Saved and compared units | 20.04 | MISSING | TSHO2 | 56 |
| Sell-to-us forms | 20.06 | PARTLY | TSHO3 | 56 |
| Website chat that knows the stock | 20.07 | PARTLY | TSHO3 | 56 |
| Chat rules and figures | 20.08 | PARTLY | TSHO3 | 56 |
| Website figures | 20.09 | PARTLY | TSHO3 | 56 |
| Accept or decline an offer online | 21.03 | PARTLY | TSHO4 | 56 |
| Service booking online | 21.07 | PARTLY | TSHO4 | 56 |
| Booking by partner companies | 21.08 | MISSING | TSHO4 | 56 |
| Which units can be bought online | 22.01 | MISSING | TSHO5 | 56 |
| Trade-in value online | 22.02 | MISSING | TSHO3 | 56 |
| Buyer's identity and delivery | 22.06 | PARTLY | TSHO5 | 56 |
| Order that waits for approval | 22.07, 22.08 | MISSING | TSHO5 | 56 |
| Public marketplace | 23.01 | MISSING | TSHO6 | 56 |
| Marketplace enquiries | 23.02 | MISSING | TSHO6 | 56 |
| Private seller gets offers | 23.03 | MISSING | TSHO6 | 56 |
| Trade between companies | 23.04 | MISSING | TSHO7 | 56 |
| Bidding | 23.05 | MISSING | TSHO7 | 56 |
| Auction settlement | 23.06 | MISSING | TSHO7 | 56 |
| Moderation and disputes | 23.07 | MISSING | TSHO6 | 56 |
| One availability everywhere | 23.08, 01.04 | MISSING | TSHO5 | 56 |

## Not planned

Rows in no track:

| Feature | B | Reason |
| --- | --- | --- |
| Visual page editor | 19.03 | REQUIREMENTS section 19: a site is made by an automation and the tenant "does not need to build or edit by hand"; the design of part 45 (TWS7) leaves an editor out. The owner has not refused it in so many words. |
| Custom snippets on a site | 19.09 | The design of part 45 (TWS7) leaves free HTML out, and tracking is built in (TWS3). The owner has not refused it in so many words. |

Wishes of the build report inside other rows that are left out because the owner decided otherwise:

| Wish | B | Reason |
| --- | --- | --- |
| Native iOS and Android apps | 04.10, 24.03, p28 | Installable web app only (REQUIREMENTS section 2) |
| Swedish and English at once | 02.09, 17.01, p28 | English only at launch (REQUIREMENTS section 7) |
| No public API and no outgoing webhooks | p2, p28 | Both stay (REQUIREMENTS section 9; T09A, T09E) |
| No accounting of our own | p28 | The platform keeps its own accounting (part 18); TFIN7 adds links to outside systems beside it |
