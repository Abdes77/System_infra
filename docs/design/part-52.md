# Part 52: sales and agreements

Design of 24 December 2026 (chain F). It is fitted to the designs of part 48 (`docs/design/part-48.md`), part 50 and part 54 in `main` (`b069e2035`) to the designs of parts 49, 53, 55 and 57 on `origin/claude/parts-49-53-55-57-design` (`91442ed28`) and to that of part 56 on `claude/part-56-design-f` (a draft of the same day). What the owner wants is `docs/REQUIREMENTS.md` section 24; it wins over this page. The tracks are `autobuild/tracks/part-52.json`, their specs `autobuild/specs/TSAL<n>/SPEC.md`. Requirement ids are `Q52.<n>`, KPI ids `KSAL<n>`, migrations 5200 to 5299, needs asked of other parts `A<part>-52-<n>`. Facts about code are of `main`; what another part has only designed is called "asked" or "designed".

## 1. In plain words

**For an ordinary user.** A sale is one customer buying one or more things. You open it, make an offer, send it, and see whether the customer opened it. The customer answers from the link. When the answer is yes, the thing is taken out of the hands of every other seller. You fill the agreement from the sale instead of typing it, the customer signs on a phone, on your tablet or on paper, and the signed copy can never be changed. You make the invoice from the offer, go through the delivery list, and hand over. If a sale is called off, one button does what must follow, and says what still waits for a person.

**For an admin.** Everything is off until the company's plan has it. The admin sets when a sale counts as won, how long a reservation lasts, how much discount a seller may give alone, the texts of agreements per branch, what a delivery needs, who checks a customer, how enquiries are shared out, and how often a customer may be written to.

**For the owner's staff.** Staff put the features into plans. Every module can be stopped for one company or for all (section 9). Signing services, phone numbers, registers, marketplaces and credit checks are suppliers behind an adapter with a stand-in; none is bought or switched on by this part.

Two companies test every decision here: a **boat yard** that sells boats, used ones partly for private owners; and an **installer of heating systems** that sells services and devices, has no units at all and still wants offers, agreements, signing and campaigns.

**Stays out.** Price signs (10.04, `TSHO1`). Buying online and the customer's own pages (part 56, `TSHO4`, `TSHO5`, `TSHO7`). Rental periods (part 55). Taking in a customer's unit (part 49). Money on account and set-off (`TFIN6`, `TBUY3`). Price rules and price lists for selling: `TBUY2` names them as ours, but no feature of the inventory asks for them; a price on an offer is typed or comes from the unit, the product or a configuration (section 21).

## 2. What exists already and what is reused

| Needed | Exists today, or designed by | What this part does with it |
| --- | --- | --- |
| Records with rights, history, files, numbers | the record store, `autoNumber`, `record_versions` | Sales, offers, extras, agreements, trials, checks and campaigns are record types. No second store |
| Real tables for busy types | T15D: typed tables, system columns, `mapAll`; part 48 section 18: `owner` | The types of section 4 |
| Units, holders, sale periods, costs, margin | part 48, 10.2 (TIP2, TIP3) | Called, never copied. Our tables hold ids of units, never their fields |
| A module's types in a company | part 48, 10.3 (TIP8) | `templates/modules/sales`, `agreements`, `campaigns` |
| Panels of other modules on a page | part 48, 10.5 (TIP14): block `module_panels` | On the pages of the sale and of the offer; our panels stand on `unit`, `customer`, `person`, `invoice`, `deal` |
| Totals and tax | `packages/tax` (`lineNet`, `calculateDocument`) | The offer calculates with the invoice's own function |
| Invoices, credits | T15I, `createDraftInChange` (T15Q), `creditInvoiceInChange`, `defineDraftSource` (TFIN13) | Called, never copied. This part writes nothing into the ledger |
| Financing, configuration, covers | part 53 | Their calculations; the offer keeps the snapshot |
| Part payment with a thing | part 49: `partPaymentTerms`, `openCase` | Shown on the offer; the money side is theirs |
| Lists to tick, links for people without an account | part 50: TPREP1, TPREP4 | Used, with two additions asked (6.4) |
| PDF of a page | `renderDocumentPdf`, `packages/print/src/blocks/` | Offer, agreement, receipt, certificate of signing |
| E-mail | `sendEmail`, `sendTenantMail`, `email_suppressions` | Offers, signing, reminders; campaigns get a stream of their own (6.10) |
| Conversations with customers | `packages/server/src/inbox/`, channel contract | Sharing out, calls and marketplaces go into it |
| Matching of two names or addresses | `packages/server/src/intake/decide/` (TIMPD1) | The merge screen proposes pairs with it |
| Overlap of times without a database extension | `packages/scheduling` | The pure part is reused. `schedule_holds` is not: it knows one calendar per company, no unit and no end |
| Company number check | `adapters/vies.ts`, its evidence table (T15K) | One kind of customer check |
| `quote`, `quote_line`, `deal` of the template `crm` | `templates/crm` | Untouched. A deal can start a sale; its panel shows it. A company that keeps `quote` keeps it |

## 3. Decisions

| # | Choice | Reason | Rejected |
| --- | --- | --- | --- |
| D1 | **Twenty-one tracks instead of seven** (section 15) | The first cut chained everything: an offer waited for the settlement of a purchase, signing for agreements, sharing out enquiries for marketplaces. Each new track waits only for what it calls | Seven tracks of up to 40 steps |
| D2 | **One table answers whether a unit is free** (`tenant.unit_bookings`). Every use is an interval with a purpose, judged under the lock of the unit | A sale, a rental, a loan and a job must see each other. A lock on the unit is taken by every one of them anyway | An exclusion constraint of the database (needs `btree_gist`, refused in `docs/DECISIONS.md`, and cannot express the exceptions of 4.1). `schedule_holds` |
| D3 | A hold with an end lapses **by reading**: everybody treats a hold whose end is past as gone. A job only tidies up and tells people | A job may be late or killed. The answer to "is it free" must not depend on it | A job that frees units |
| D4 | The record is the **sale**, its word "sale". It is a type of its own, not the deal of `crm` | A module works without the template `crm`; a deal is a hope with a stage, a sale is an agreement with units, money and a handover. `no-crm-code` forbids code that knows a deal | Fields on `deal` |
| D5 | A sale has four states, `open`, `won`, `lost`, `undone`; what happened inside is a **day**, not a state | Signed, invoiced, paid and delivered come in any order. A list of states for every order would be wrong for half the companies | A long chain of states |
| D6 | **A sale is won when it binds.** The company chooses: at the customer's yes (default) or at the last signature. Only a function writes it | Figures, buying and reports need one day | A person sets a field |
| D7 | **The unit's holder changes at the handover, always** (question 4 of part 48) | Until then it stands with us, we carry it and it is insured by us. That a unit stays our property until paid is a term of the agreement, not a holder | At signing or at payment |
| D8 | **A credit note never undoes a sale by itself** (question 1). Undoing is an act of a person with a right and a reason; the credit is one of its results | A full credit is often a correction followed by a new invoice. If it freed the unit, a second buyer could take a unit that is sold | `back` in the change that posts the credit |
| D9 | **Only this part lowers the sale price after a part credit** (question 2), from the invoice as it stands, in a follower | One writer; the whole price that is left is read, never a difference, so twice is once | Each module lowers it |
| D10 | An offer is a chain of **versions**. A sent version is frozen; a change makes a new one, which replaces it | What the customer answers is what the customer saw | Editing a sent offer; several open offers side by side: two could be accepted |
| D11 | The answer is to the whole version, yes or no | The lines of a sale belong together: the discount on the boat was given for the trailer. Part 54's estimate is answered per line because its lines do not | Yes per line |
| D12 | An offer does not reserve. The customer's yes does, and can be refused because the unit is gone | Ten offers for one unit are normal | Reserving at sending (a tick at sending does it for who wants it) |
| D13 | Totals of an offer are those of an invoice made from it | Same function, same rounding, same tax. KSAL3 proves 0 difference | A calculation of ours |
| D14 | A limit for discounts is told as a discount, **never as a minimum margin** | "Your margin is too low" tells a seller who may not see costs what the unit cost | A margin limit shown to the seller |
| D15 | Cost, margin and margin share of a sale carry the tag of the unit's cost, `unit_cost` | Who may not see the cost of a unit must not work it out from a sale | A tag of our own: forgotten in one role, everything is open |
| D16 | A set of parts sold on another unit is a line with `into` (question 3). It is held, its state and holder are not moved | Part 55 exchanges the sets. Two writers of one state would undo each other | We move it |
| D17 | A unit taken in part payment is not a line; it stands beside the offer | It is a purchase with its own papers, tax and loan. A negative line would be wrong tax | A negative line |
| D18 | **Agreements and signing are separate from sales.** A module `agreements`, and signing as a service for any file | Rental, consignment, storage and a service report need them; the installer needs them without sales | Inside the module `sales` |
| D19 | A template is a list of clauses with keys. A branch stores only the clauses it changes | A new clause of the group reaches every branch; a branch sees what it changed | A copy of the whole template per branch: out of date after the first change |
| D20 | An agreement keeps the **text it was made with**, not a reference to the template | A template changes; an agreement does not | Rendering from the template at any time |
| D21 | The signed file is archived as it is: our bytes, the service's bytes, or the scan. Beside it a certificate of our own says who signed when and how | Changing a signed file, even adding a page, breaks its seal | One merged PDF |
| D22 | A link or screen signature is an ordinary electronic signature, and the app says so. A stronger one is a service behind an adapter | The law of many countries asks a stronger one for some agreements; the app cannot judge that, the template can demand it | Promising more than it is |
| D23 | A customer check answers only "open" or "passed" to sellers; that it was not passed, and why, is only for who reviews | Suspicion of money laundering must not reach the customer through a seller | Showing the reason |
| D24 | Two customers are merged by **re-pointing every link through the record store**, with a log that can take it back for 30 days. Posted documents stay as they are | History and rights stay right; an invoice names who it was sent to | A pointer that every reader must follow: one that forgets shows half a customer |
| D25 | A rule for sharing out enquiries is JSON. The time limit is a row per conversation with a time, not a workflow | Workflows cannot wait for "until a person answers"; a row can be asked | A new kind of wait in workflows |
| D26 | Consent and refusal are one place for every purpose, keyed by a hash of the address too | A refusal must hold when the record is deleted, merged or imported again | A tick on the customer |
| D27 | Campaigns use a separate stream of mail | Bad campaigns must never stop invoices and codes for signing in | The one stream of today: more than 5 % returned mail stops all mail of a company |
| D28 | Clicks are counted, openings not (off by default, a choice of the company) | Mail programs open pictures by themselves; the number is wrong and is tracking | Counting openings by default |

## 4. Data

Rules for all: primary key starts with `tenant_id`; `tenant_fn.protect`; money in minor units with a currency; times in UTC, a day in the legal entity's zone. The column "Restore" is the kind in `TENANT_TABLES`. "Record type" means typed table, `mapAll`, reached only through the record store.

| Table | Track | Restore | What one row is |
| --- | --- | --- | --- |
| `account_pauses` | TSAL0 | keep | a time in which the account was read-only or shut |
| `unit_bookings` | TSAL1 | restore | one use of one unit |
| `rt_sale` (record type `sale`), `sale_units` | TSAL8 | restore | a sale; a unit in it |
| `sale_follow` | TSAL8 | transient | something still to be looked after (4.4) |
| `unit_watchers` | TSAL8 | restore | a seller who wants to be told when a unit is free: `unit_id`, `user_id`, `created_at`, `told_at` |
| `rt_offer`, `rt_offer_line` (`offer`, `offer_line`) | TSAL2 | restore | a version; a line of it |
| `offer_financing` | TSAL2 | restore | a frozen financing calculation of a version |
| `offer_answers` | TSAL2 | keep | the evidence of an answer, only added; one for an offer and the hash of its terms |
| `offer_part_payments` | TSAL9 | restore | a thing taken in part payment, as calculated when sent |
| `rt_sale_extra` (`sales_extra`) | TSAL16 | restore | an extra that can be offered |
| `sale_extra_ranks` | TSAL16 | transient | how often an extra was sold with a class of unit |
| `sale_invoice_lines` | TSAL10 | restore | an offer line on an invoice line |
| `offer_follow_ups` | TSAL17 | restore | opened, reminded, answered |
| `offer_link_codes` | TSAL17 | transient | the code a yes by link needs, and to which address |
| `rt_agreement` (`agreement`), `agreement_subjects`, `agreement_texts`, `agreement_templates`, `agreement_template_versions`, `agreement_forms` | TSAL3 | restore | an agreement; what it is about; texts; a filled-in PDF form |
| `rt_condition_sheet` (`condition_sheet`), `condition_sheet_values` | TSAL3 | restore | a condition sheet of a unit; its answers |
| `signature_requests`, `signature_signers`, `signature_events`, `signed_documents` | TSAL11 | keep | 4.3 |
| `rt_sale_delivery` (`sale_delivery`) | TSAL5 | restore | a handover with its receipt |
| `rt_sale_visit` (`sale_visit`) | TSAL12 | restore | a trial or a viewing |
| `customer_checks`, `customer_check_events` | TSAL13 | keep | a check; what was done |
| `register_reports` | TSAL14 | keep | a report sent to a register |
| `record_merges`, `record_merge_moves`, `record_not_doubles` | TSAL6 | restore | a merge; one link that was moved; two records that are not the same |
| `enquiry_rules`, `enquiry_turns`, `enquiry_limits` | TSAL18 | restore, restore, restore | a rule; whose turn; a time limit |
| `phone_numbers`, `phone_calls` | TSAL19 | keep | a number we rent; a call |
| `marketplace_enquiries` | TSAL20 | keep | the id at the marketplace of an enquiry taken in |
| `contact_permissions`, `contact_sends` | TSAL15 | **keep** | a consent or refusal; a letter sent for a purpose |
| `campaigns` as record type `campaign` on `rt_campaign`, `campaign_segments`, `campaign_recipients`, `campaign_events` | TSAL7 | restore, restore, keep, keep | a campaign; a group; a letter to one person; what came back |

"keep" is chosen where going back in time would do harm outside: a refusal would be forgotten, a letter sent twice, a signature lost, a rented number forgotten.

### 4.1 `tenant.unit_bookings`: one availability (TSAL1)

Columns: `tenant_id`, `id`, `unit_id`, `purpose` (`sale`, `offer`, `online_order`, `auction`, `rental`, `job`, `loan`, `visit`), `source_type`, `source_id`, `from_at`, `to_at` null, `sale_id` null, `company_id` null, `contact_id` null, `price` and `currency` null, `expires_at` null, `must_return` boolean, `out_at` null, `ended_at` null, `end_reason` (`released`, `lapsed`, `replaced`) null, `created_by`, `created_at`. Unique `(tenant_id, source_type, source_id, unit_id) where ended_at is null`, and as a second guard behind the lock `(tenant_id, unit_id) where ended_at is null and purpose in ('sale','offer','online_order','auction')`: one claim a unit; a lapsed row is ended before a new one is written. Index `(tenant_id, unit_id) where ended_at is null`, and `(tenant_id, expires_at) where ended_at is null and expires_at is not null`.

**Live** is a row with `ended_at` empty and `expires_at` empty or later than the clock. The clock is read **after** the unit's lock is held (`clock_timestamp()`), not the start of the transaction.

**Two uses clash** when both are live and their intervals overlap; an interval includes its start and not its end; `to_at` empty never ends; a use with `must_return` that has gone out and has not been released reaches to the later of `to_at` and just after the present moment. So while it is **overdue** every new use that begins now is refused, one that begins later is not; uses booked before stay and are shown as in danger. Taking away or moving only `expires_at` with `changeHold` is never refused by an overdue use. `sale`, `offer`, `online_order` and `auction` are **claims**: somebody is to have the unit for good. Exceptions, both ways round, and no others:

| Together | Allowed | Why |
| --- | --- | --- |
| `job` with a claim | yes | A unit that is sold is being prepared for its buyer |
| `job` with `job` | yes | Two orders on one unit, engine and paint, are normal (part 54, D10) |
| `job` with `loan`, `rental` or `visit` | no | It is in work, not outside |
| `visit` with a claim of the same party | yes | The buyer tries what is reserved for them |
| a claim of one party with a **planned** visit of another | yes; `sale` ends that visit (`replaced`) and its host is told; `offer`, `online_order` and `auction` leave it | A viewing tomorrow must not refuse the buyer of today |
| a claim with a visit of another party that is out; a new visit of another party on a claimed unit | no | |
| a claim with a claim of **the same sale** | the later ends the earlier (`replaced`) in the same change | The buyer's own hold must not block the buyer |
| a claim with a claim | no | One buyer. Claims have no `to_at`, only `expires_at` |
| `rental` or `loan` that ends before the planned delivery day, with a claim | yes, by the intervals | A unit sold today and delivered in March may be let in January |

**The same party** is: the same `sale_id`, or the same `company_id`, or the same `contact_id`.

`sale` starts on the planned delivery day when one is set and later than today, else now.

### 4.2 The sale (TSAL8)

Record type `sale`, table `rt_sale`. A person writes: `customer` (company), `contact` (person), at least one of the two (a rule of the store, not of the table: an erasure empties the contact); `seller` (user), `branch`, `legal_entity`, `unit` (reference, optional column, the main unit), `currency`, `channel`, `category` (choices), `invoice_to` (company, when a lender or another company is invoiced), `buyer_entity` (one of our own companies buys), `note`, `payment_way` (transfer, card, cash, financing, other; added by TSAL13), `origin_type`, `origin_id`. The system writes: `number` (`S-…`, at creation), `state`, `planned_delivery` (only `sales.reserveChange` and the answer to an offer set it, because the holds of the units begin on it: both call `changeHold` in the same change and are refused together), `decided_on`, `reserved_until`, `signed_on`, `invoiced_on`, `delivered_on`, `loss_reason`, `loss_note`, `chance_on`, `current_offer`, `accepted_offer`, `amount`, `amount_with_tax`, `extras_amount`, `extras_count`, and with the tag `unit_cost`: `cost`, `margin`, `margin_share` (basis points), `extras_margin`, `margin_state` (`none`, `tax_open`, `expected`, `actual`); `undo_state` (`none`, `asked`, `credit_open`, `awaits_return`, `done`), `undo_reason`.

`customer`, `contact`, `unit`, `buyer_entity`, `legal_entity`, `currency` cannot change after `won` (`sale_decided`; a merge of records may), customer and contact not after a yes either, also while a check is open: another buyer means that the yes is void, the sale is lost and opened again, and the new buyer is asked; seller and branch can, with history: a sale is handed over.

`tenant.sale_units`: `sale_id`, `unit_id`, `role` (`sold`, `into`), `line_key`, `booking_id`, `period_id`, `holding_id`, `state` (`wanted`, `reserved`, `sold`, `delivered`, `awaits_return`, `returned`, `released`, `needs_person`), `undo_at`, `price`, `currency`, `updated_at`. At most 50 per sale. It says what the sale did; whether the unit is free stands only in `unit_bookings`.

**`amount`** is what the customer is asked for without the tax that the customer is shown. A line taxed on the margin shows no tax, so its whole price counts: a net amount would give the margin away. A sale decided by hand without an offer counts net only when the unit's scheme is known as `ordinary`, else with its whole price and `tax_open`. `margin` is the sum of `unitMargin` for each unit sold plus extras and services less their cost, in the currency of the legal entity; while any unit answers `tax_open`, so does the sale. It has **no** income from financing (part 53 shows that apart).

**Stored figures follow.** `cost` and `margin` are written by the follower `totals` when an offer is accepted, an invoice or credit is posted, a cost of the unit is added (`unit.cost.added`) or a sale is delivered. They are for lists and figures; the page of the sale reads `unitMargin` live and says when the two differ.

### 4.3 What cannot be changed or removed

- **A sent offer.** Columns and lines are system columns of a typed table with `rows: 'system'`; a trigger refuses every change of a version that is not `draft`, except `state`, `answered_*`, `answer_comment`, `replaced_by`, `pdf_file`, `pdf_sha256` and what says how the letter went out (a letter can be sent again).
- **A sale** that has an accepted offer, an invoice, a signature or a unit is not deleted (`onDelete: block`); it is lost or undone.
- **A signed document.** `signed_documents`: `id`, `request_id`, `source_type`, `source_id`, `file_id`, `kind` (`original`, `signed`, `scan`, `certificate`), `sha256`, `bytes`, `signed_at`, `keep_until`, `held`. App roles cannot delete a file's row as today, and every way of the app that would mark one as deleted asks here first (`file_held`); a trigger on `file_objects` refuses **changes** of key, size and hash of such a file. The owner's functions for a restore and for removing a whole company may delete it. The row here also keeps `file_key`, `file_name` and `content_type`, and a replay hook `signatures.files` (in `REPLAY_REQUIRED`) writes back, inside the swap, a file's row that the restored state does not know. After `keep_until` a file is released by staff with a reason, or by the nightly job when the company switched `release_by_itself` on; the trigger allows nothing else. The nightly job re-reads a sample of 50 files a company and compares; the page of the document compares at every download, and says so.
- **A template version** that was used is never changed; editing makes a new one.

### 4.4 What follows from a sale: `sale_follow`

Things that must happen because of a sale, but in another module or with another lock, are **remembered in a row and done by looking**. It is the way of part 54, 4.4. TSAL0 writes the neutral core `packages/server/src/follow/` (`wantFollow(c, { table, id, kinds, at? })`, `defineFollower({ table, kind, lock, run, after? })` with `after` for a call that opens a change of its own, the job, the sweep, `defineNightly`); TSAL8 registers this table.

`tenant.sale_follow`: `sale_id`, `kind`, `want` (bigint), `done` (bigint), `due_at`, `tries`, `last_error`; primary key `(tenant_id, sale_id, kind)`. **No foreign key to the sale**: it would lock the sale from the change of an invoice. Several wants in one change are written sorted by sale, then kind.

1. The change that causes something adds 1 to `want`. It takes no lock on the sale and may be called while units or invoices are locked.
2. The follower locks the sale, reads the world as it is, writes what is missing, sets `done` to the `want` it read. If `want` has grown it runs again.
3. It carries no data in the job: twice, late or in another order comes to the same.
4. After a restore every sale that is open, or won and not handed over, or was changed in the 30 days before the point of the restore wants every kind once; not every sale of two years, which would be millions of runs in the largest company.
5. An error is tried again with growing pauses, 8 times over 24 hours; then the responsible gets one notice and the sale shows "something waits".

| Kind | What it looks at and does |
| --- | --- |
| `units` | For each row of `sale_units` the live hold: gives a unit back that this sale no longer holds, or makes it `reserved` (6.2). **Never `sold`**: only `decideSale` does that |
| `totals` | amount, cost, margin, extras |
| `offers` | an offer past `valid_until`: writes `expired` and ends the holds it had; reading treats it as over from that second |
| `invoice` | the invoices that hold lines of this sale: `invoiced_on`, lines that are free again, advances, a full credit without an undo asks a person (6.5, 6.6) |
| `price` | `setSalePrice` with the price that is left; wanted at every posting of an invoice or a credit of the sale |
| `agreements` | `signed_on`; won by the last signature or by the last check that passed. An agreement counts only when its row for the sale carries the `terms_sha256` of what was agreed (6.8); another one is shown as "signed for other terms" and the seller is told once |
| `links` | makes, renews and ends links (a link to a replaced version stays and only says so). **It holds no lock of ours** (`lock: 'none'`, as in part 54, 4.4) and writes `done = greatest(done, seen)`: part 50 takes the link's row first, so whoever holds a sale, an offer, an agreement or a signature request never touches a link. Until it ran, `view` and `run` look at the state and refuse |
| `others.<key>` | one kind for each part registered with `defineOther({ key, run, after? })`, so that one that fails holds up no other; who wants `others` wants them all: `part_payment` (part 49: the case is linked; let go of after a loss), `covers` (part 53, at the handover) |
| `visits` | visits of a sale that changed its day, its customer or ended (TSAL12) |
| `erase` | after an erasure (4.5) |

### 4.5 When a person must be forgotten

The register is `registerPersonEraser` (`packages/server/src/privacy/erasers.ts`; made by TSAL0 unless TPREP1 or T12I was there before; TWRK1 needs TSAL0). Each track registers its own in the step that makes its table.

| Where | What happens |
| --- | --- |
| Sale without an accepted offer, its offers of every state with their file, the answer's name and comment, visit, follow-up, question in the inbox, marketplace enquiry | contact, names, notes, `intro`, comment, address emptied, files released; the row stays for the figures |
| Sale that binds, accepted offer, invoice, agreement signed | kept as long as the law asks (`retainOnErasure`); the person is shown as "erased" outside these papers |
| Handover of a kept sale: `person`, note | emptied; the signed receipt is a signed document |
| Register report: `answer` | emptied; number, day and state stay |
| Address and code of a link to an offer | deleted |
| Agreement not signed, open signing | signing cancelled, text and values emptied, file deleted |
| Signed document, signer, certificate | kept until `keep_until`; then released as 4.3 says |
| Customer checks | supplier's answer, evidence and notes deleted; kind, day and result stay when the sale is kept |
| Calls | number and name emptied |
| `contact_permissions` | **the refusal stays as a hash** (HMAC with a key of the company, as part 50 does for addresses; a plain hash can be guessed; a hash is made anew when the address is next at hand, at a letter or a change of the permission; a key leaves the ring only when no refusal hangs on it any more, and the admin sees how many still do); a consent is deleted |
| Campaign recipients | address and name emptied, the id of the letter stays |
| Merge log | values of the person emptied; undoing is over |

An erasure takes the shared lock of the restore as part 54, 4.5 says, and writes `tenant.redactions` through `redactLater` for what a restore would bring back. The guards of 4.3 let it through only with `erp.sales_erase = on`, which the eraser sets for its own statements, as part 54 does.

### 4.6 What a restore does

- `keep` tables are ahead of the restored ones. `signature_requests` completed after the point are announced again: the event `signature.completed` is raised once more and the receivers do nothing when they know it. Signed documents whose sale or agreement is gone are listed for staff, never deleted.
- An offer that is `sent` again while `offer_answers` holds an answer **with the same `terms_sha256`** shows the seller "answered before the restore" with a button that applies it; nobody answers it a second time by link. An answer to other terms is never applied: an offer that went back to a draft, was changed and sent again is answered anew, and the seller reads what the customer had said to the old terms. A yes whose offer is a draft, gone or changed is told once to the seller and to who approves discounts (`after-restore.ts`); nothing happens by itself.
- `contact_sends` keep the interval; `campaign_recipients` keep a letter from being sent twice; a campaign that is back in `draft` or `scheduled` while its recipients say "sent" is put to `stopped` with the reason `restored`.
- `phone_numbers` rented after the point are listed; nothing is ended by itself.
- Requests for a signature that are still open are listed: their links are dead, and a person sends new ones with one button (TSAL11, Q52.1125).
- A merge of records that the restore has undone: rows of `keep` tables go back to the record they came from; a consent and a passed check that had moved are void, a refusal and a "not passed" stay with both, and the admins get the list (TSAL6, Q52.628).
- Bookings are restored with the units. `sale_follow` is made anew (4.4, rule 4). Links of part 50 are ended by its own rule; the page of the offer says "send again".

### 4.7 Migrations

| Track | Numbers | Track | Numbers |
| --- | --- | --- | --- |
| TSAL0 | 5208, 5212 | | |
| TSAL1 | 5200 to 5204 | TSAL5 | 5255 to 5258 |
| TSAL8 | 5205 to 5207, 5209 to 5211 (5210 platform) | TSAL12 | 5259 to 5262 |
| TSAL2 | 5213 to 5219 | TSAL13 | 5263 to 5267 |
| TSAL16 | 5220 to 5223 | TSAL14 | 5268 to 5271 |
| TSAL9 | 5224, 5225 | TSAL6 | 5272 to 5277 |
| TSAL10 | 5226 to 5229 | TSAL18 | 5278 to 5281 |
| TSAL17 | 5230 to 5233 | TSAL19 | 5282 to 5284 |
| TSAL3 | 5234 to 5241 | TSAL20 | 5285 to 5287 |
| TSAL11 | 5242 to 5249 | TSAL15 | 5288 to 5291 |
| TSAL4 | 5250 to 5254 | TSAL7 | 5292 to 5299 |

All only add. Nothing existing is filled or changed: companies of today have no sales. No online step is needed.

## 5. What part 52 needs from others, and what it gives

Everything of a neighbour is called through one file per area, `packages/server/src/<area>/ports.ts`, which has a stand-in for each. The first thing a step does with a neighbour is to check the names here against the code in `main`; a difference goes into `docs/DECISIONS.md` and changes that file only.

### 5.1 The answers to part 48, section 15

1. **Who calls `back`, and when.** Nobody at the credit note itself (D8). A person undoes the sale (`sales.undo`, 6.7). The follower `units` then calls `moveUnitState(…, 'back')` when the credit is posted and the holder has not changed; when the thing comes back, `sales.returned` calls `receiveUnit` with `undoesSale`. For a consignment part 49 calls `back` in the change of every full credit, also of one that only corrects. The follower never makes a unit `sold` again: the sale shows "taken back by the credit", its hold stays, so nobody else gets the unit, until a person chooses "called off" or "invoiced again" (6.6). When the thing stays with the buyer nothing is undone.
2. **Who lowers the price.** Only the follower `price` of this part (6.6).
3. **`into`.** A line has `unit` and `into`, both references. The line's unit is priced and has its cost, but part 52 moves neither its state nor its holder: it holds it with purpose `offer` from the customer's yes (or from sending, when the line says so, then with the end of `valid_until`, which the yes takes away) until the module that exchanges it releases it, the line is removed or the offer or the sale ends. The unit named in `into` is our own or consigned (`into_not_ours`). Without `into` a set is an ordinary unit in an ordinary sale: so it is for a customer's unit, where the state and the holder of the set do move (part 55, D26). A line without `into` whose unit is of a class that goes into others is allowed.
4. **When the holder changes.** At the handover (D7), in `deliverSale`.
5. **The word is "sale"** in code, places and texts. A pack may change it as it may every word (`words/sale.ts`: `sale`, `offer`, `agreement`, `visit`, `delivery`).
6. **Panels.** `module_panels` stands once on the page of the sale (`on: 'sale'`) and once on that of the offer (`on: 'offer'`). A unit sold before it came: its state goes `expected` → `reserved` → `sold`; it cannot be `delivered` before `received_on` (`not_arrived`). The day it is expected is read with `unitForSale(...).expectedOn: string | null`, a day; the sale shows "expected on" and proposes it as the first day for the handover. A panel gets only `{ typeId, recordId }`, as part 48 says, and asks `saleFacts` for units and day.

### 5.2 What this part calls

| Of | Function | Track |
| --- | --- | --- |
| Part 48 | `lockUnits`, `moveUnitState`, `openSalePeriod`, `closeSalePeriod`, `setSalePrice`, `changeUnitHolder`, `receiveUnit`, `unitForSale`, `unitHolder`, `unitHoldings`, `unitMargin`, `canSeeUnitCosts`, `findUnits`, `registerSaleOwner` | TSAL1, TSAL8, TSAL10, TSAL5 |
| Part 48 | `packSection`, `defineSection`, `defineWord`, `registerRecordPanel` | all with a pack section |
| Part 49 | `consignmentOf(ctx, unitId)` (may be sold, lowest price, way) through `registerClaimCheck` (6.1) and before `won`; `partPaymentTerms(ctx, caseId)`; `openCase`; `linkCaseToSale` (asked, 5.4) | TSAL8, TSAL9 |
| Part 53 | `financingOffers`, `calculate`, `planToInput`; `configurationIssues(ctx, ids)` before sending; `marginPreview`, `marginAllowed` (asked, 5.4); `setLineUnit(c, { invoiceLineId, unitId, role })`; `applyAdvances`, `advancesOf`; `registerCoversForSale`; `defineDraftSource`, `removeDraftInChange`, `creditInvoiceInChange`, `creditedLines` | TSAL2, TSAL10, TSAL5 |
| Part 15 | `createDraftInChange` (T15QS04), `calculateDocument` | TSAL2, TSAL10 |
| Part 50 | `startChecklist`, `checklistOf`, `lockChecklist`, `ensureChecklistTemplate`; `defineLinkAction`, `createActionLink`, `revokeActionLinks` | TSAL5, TSAL17, TSAL11 |
| Part 43, TIMPL, TADI | matching code of TIMPD1; `tenant.record_origins` when TADI is in `main` | TSAL6, TSAL20 |

### 5.3 What this part gives

| Name | Track | For |
| --- | --- | --- |
| `holdUnit(c, { unitId, purpose, from, to, source, saleId?, companyId?, contactId?, price?, expiresAt?, mustReturn?, replaces? })` → `{ held: true, bookingId, repeated }` or `{ held: false, reason, clashes }`; `reason` is `unit_taken`, `not_ours`, `on_hold`, `claim_refused` or `other_times`. `holdUnits(c, [...])` for several: all or none, units locked sorted in one call. `registerHoldOwner({ typeId, ended(c, rows) })` is called for every hold that ends by itself or is replaced | TSAL1 | 54, 55, 56 |
| `changeHold(c, { source, unitId?, from?, to?, expiresAt?, saleId?, companyId?, contactId? })` same answer, and `not_held`; nothing changed when refused | TSAL1 | 55 |
| `markOut(c, { source, unitId?, at })`, `releaseUnit(c, { source, unitId?, at, reason? })` → `{ released: number }`; a second time 0 | TSAL1 | 54, 55 |
| `unitAvailability(ctx, unitIds)` at most 200: per unit `{ free, reason: 'claimed' \| 'in_use' \| 'on_hold' \| null }` now, never by whom; `availabilityOf(ctx, { unitIds, from, to })` at most 200 units; `clashesOf(ctx, { unitId, purpose, from, to, party? })` | TSAL1 | 55, 56 |
| `saleOf(ctx, typeId, id)` for a sale, an agreement, an offer, an invoice or a unit → a list of `{ saleId, customer, unitIds, invoiceIds }`: an invoice can hold several sales | TSAL8, TSAL10 | 49, 53, 57 |
| `saleFacts(ctx, saleIds)` at most 200: state, decidedOn, plannedDelivery, deliveredOn, signedOn, customer, currency, unitIds; a field the caller may not read is left out | TSAL8 | 53, 57 |
| `agreedTermsOf(tx, saleId)` → `{ sha256, from: 'offer' \| 'units' } \| null`: what was agreed in a sale, the one source for the `terms_hash` of a sale. A sale that is won: `agreed_sha256` and `agreed_from`, two system fields that `decideSale` writes when it wins, and `setAgreedTerms` when the lines of a sale won by hand are written down and no paper with the present terms is out or signed (the accepted offer's `terms_sha256`, else the hash over the units `sold` with price and currency in the order of their ids; no unit and no offer: they stay empty and nothing is agreed until the lines are written down), so that an offer written down later or an undo of a part does not make a good signature look wrong; `.reopen` empties them. A sale still open: the accepted offer's (TSAL2, `acceptedTermsOf`, through a port), else null | TSAL8, TSAL2 | TSAL3, TSAL4, TSAL5 |
| `offerForCustomer(ctx, offerId)` → the current version for the customer's eyes: lines, totals, `version`, `termsHash`, file, `current`, `state`; never a cost, a margin, an approval or a check | TSAL2 | TSAL17, TSHO4 |
| `answerOffer(c, { offerId, version, termsHash, decision, name, reason?, comment?, how, linkId?, portalUserId?, language })` → `{ answered: true, state, saleState }` or `{ answered: false, reason }` with a refusal of 6.3; it does not throw, so that the notice to the seller stays | TSAL2 | TSAL17, TSHO4 |
| `openSaleInChange(c, { origin, customer or buyer, legalEntityId, branchId, currency, lines, priceEntry, total, plannedDelivery?, holdOf?, won, invoice, key })` → `{ saleId, repeated }`; `cancelSaleInChange(c, { origin, reason })`; one sale per origin | TSAL2 | TSHO5, TSHO15 |
| `addOfferLine(c, { offerId, kind, unitId?, into?, text?, price, cost?, hold? })` → `{ lineKey }`, only on a draft; `offerForLine(ctx, lineKey)`; events with `lineKeys` (6.11) | TSAL2 | TRNT5 |
| `askAboutOffer(c, { offerId, message, name, how, linkId?, portalUserId? })` → `{ questionId, conversationId: string \| null }`, null for a first question, because the inbox makes the conversation in its own job: a question or a wish for a change; the offer stays open, reminders to the customer stop until a person has answered | TSAL17 | TSHO4 |
| `publicConditionSheet(db, unitId)`, registered with `registerShowroomSheet(read)` of TSHO1 when that is in `main` (whichever is later adds the line) | TSAL3 | TSHO1 |
| `defineAgreementKind(...)`, `createAgreementInChange(c, { kind, source, subjects, values, language, branchId })` → `{ agreementId }`, `agreementsOf(ctx, subjects)` | TSAL3 | 49, 55 |
| `signAgreementInChange(c, { agreementId, expiresAt?, methods? })`, `amendAgreementInChange(c, { agreementId, values, subjects })` → `{ agreementId }`, `cancelAgreementInChange(c, { agreementId, way, reason })`, `endAgreement(c, { agreementId, on })` | TSAL4 | 49, 55 |
| `agreement.signed`, `agreement.cancelled`, `agreement.declined`, `agreement.expired` `{ agreementId, signedAt, subjects: { typeId, id, termsHash }[] }` | TSAL4 | 49, 53, 55 |
| `requestSignature(c, { file: { id, sha256 }, signers, source, methods?, inOrder?, expiresAt?, language?, keepFrom? })` → `{ requestId }`; `signedDocumentsOf(ctx, sources)` at most 200 sources; `endSigned(c, { source, on })`, from when the time to keep the papers runs, for things that go on; `cancelSignature(c, { source, reason? })`; events `signature.completed { source, fileId, sha256, signedFileId? }`, `signature.declined`, `signature.expired`, `signature.cancelled { source }` | TSAL11 | 54 (TWRK7) |
| `mayContact(ctx, { typeId, id }, purpose)` → boolean; `recordContact(c, …)` | TSAL15 | 54 (TWRK10), TLFE |
| `defineContactPurpose({ key, letter, basis, days? })`; `refusedAll(tx, channel, address)` → boolean, for a letter without a purpose that nobody waits for | TSAL15 | 53 to 58, the workflow step `email`, TSHO2 |
| `askVisitInChange(c, { unitId, kind, wishes, buyer or customer, note?, language, key })` → `{ visitId, repeated }`, state `asked`, no hold | TSAL12 | 56 |
| `customerChecksOf(ctx, { typeId, id })`, `askCheckInChange(c, { typeId, id, kind, source })`, `registerCheckGate`, event `customer.check.decided` | TSAL13 | TSHO5 |
| `registerRecordMerger({ key, tables, move, undo })` | TSAL6 | every part with ids of records in its own tables |
| `defineSegmentPart(...)` (6.10) | TSAL7 | 54, 55, 56 |
| `registerDeliveryNeed({ key, on, check })` | TSAL5 | 53, 55 |

`holdUnit` is as part 54 asked (A52-54-1); part 55's additions are in it. A second call with the same source and unit and the same times answers `repeated: true`; with other times it is refused as `other_times`, and `changeHold` is the way. `replaces` names a source whose hold on the same unit ends in the same change (`replaced`): so a hold of an online order, an offer or an auction becomes the sale's without a moment in between.

### 5.4 Needs for the board, in exact wording

- **A48-52-1** (TIP8). `MODULE_KEYS` gets `agreements` (rank 48) and `campaigns` (rank 85). TSAL3 or TSAL7 adds the line if TIP8 is in `main` without it.
- **A48-52-2** (TIP14). The place `deal` in `PANEL_PLACES` (the block stands on the page of the deal already, part 48, 10.5), so that a sale made from a deal shows there. Until then the sale links to the deal and not back.
- **A48-52-3** (TIP2). `registerSaleOwner` gets the member `awaitsReturn(tx, unitIds): Promise<Set<string>>`; `units.intake` by a person refuses such a unit with `sale_awaits_return` and names the sale. Until then the sale shows "taken in without the sale", and the follower repairs nothing.
- **A48-52-6** (TIP8). A layer of kind `base` may carry `when` for a workflow or a rule of a role, as a module may: `templates/crm` moves a deal when its sale is won or lost, and a workspace without sales has no type `sale`. If TIP8 does not do it, TSAL8S04 does (5210).
- **A48-52-4** (TIP2). `unitForSale` gives `expectedOn`, the day of the open expected holding.
- **A50-52-1** (TPREP4). `defineLinkAction` gets `downloads?: (view) => { fileId, name }[]` (its `files?` is for uploads) and the route `POST /api/links/file` `{ fileId }`: only an id the action's own `downloads` names at that moment, clean after the scan, answered as a signed address of 60 seconds, counted per link. TSAL11 builds it and A50-52-2 in part 50's route module (5244); TSAL17 needs TSAL11 and uses them, with an independent review on isolation.
- **A50-52-2** (TPREP4). `action_links` gets `first_opened_at` and `last_opened_at`, written at `open` at most once a minute, and `defineLinkAction` gets `opened?(c, subject)`. The page calls `open` from a button-free script after the token was read, so a mail program that only fetches the address opens nothing.
- **A50-52-3** (TPREP4). The change of a link action (`LinkChange`) gets `address: string | null`, the network address of who uses the link; an action may keep it in its own evidence. Until then the evidence says "not known".
- **A50-52-4** (TPREP4). While an account is `restricted` or `shut` the page of a link says a kind sentence instead of 404 and takes no answer (TSAL0, Q52.024); `extendActionLinks(c, { action, subject, by })` prolongs live links by the time of the pause, past the 90 days if need be. TSAL11 builds both in part 50's route module (5244), with the same review.
- **A53-52-1** (TFIN5, its design 4.6). A part credit **does** change the unit's sale price: part 48, 10.2 and this page. TFIN5 writes no price; the net of a sold unit is the lower of the price as it stands and what is left of its invoice line (`soldLineLeft`), so it is right also before our follower `price` has run, and nothing is taken off twice.
- **A53-52-2** (TFIN13). `defineDraftSource` with the key `sales`. `owns` answers the drafts on which one of our invoice lines **stands now**, joined through the invoice line and never by our stored `invoice_id`; so a draft emptied by combining is no longer ours and can be removed in the same change. `moved` writes the new `invoice_id` into our rows, without a lock on a sale, and wants `invoice`; `removed` marks them released and wants `invoice`.
- **A53-52-3** (TFIN6). `applyAdvances` is called by our follower after the draft exists, with a command id made of advance, invoice and all that was ever received on that advance (`received` of `advancesOf`; it only grows, while what is left may stand at the same figure twice), so that a second receipt of one deposit is not taken for a repetition; again at the event `advances.changed` of a sale, and when the invoice is posted, for money that is held (`security`).
- **A53-52-5** (TFIN13). `EXTENSION_ORDER` gets the key `sales`, last: TSAL10's `check` compares lines of an invoice with their offer (`below_offer`, before 6.6); it takes no lock.
- **A53-52-4** (TFIN5). `marginAllowed(db, { unitId, day, buyer? })` → `{ allowed, assumed }`, for the server only: whether a line may be taxed on the margin, for a seller who may not see costs. We pass the buyer; without one the answer is that for a sale at home to a private buyer, and our page says so.
- **A54-52-1**. `TWRK7S06` needs `TSAL11`, not `TSAL4`. `TWRK10S05` needs `TSAL15`, not `TSAL7`, and calls `recordContact` in the change that sets `sent`, with the row's id as key: `mayContact` alone starts no interval and gives no `stopUrl` for the letter. In `TWRK11S01` the test "unit reserved for a buyer" changes: a **job** on a unit reserved for a buyer starts; a **loan** is refused.
- **A49-52-2** (TBUY3, TBUY4). A value of a kind that is a cost or a return carries its own tag (`price` and `loan` of `purchase`: `buying_money`). Defines the kind `consignment` (`runs: true`) with `defineAgreementKind`, makes and signs it with the calls of 5.3, and calls `endAgreement` when the consignment ends; without it the time to keep the papers never begins.
- **A55-52-2** (TRNT1, TRNT5). The same, tags included, for `rental` and `storage`, at the return.
- **A54-52-3** (TWRK1). The core of followers is `packages/server/src/follow/`, made by TSAL0 (4.4): TWRK1 registers its table there and writes no core of its own in `packages/server/src/work/follow.ts`. **TWRK1 needs TSAL0** (decided by the chain session of chain F on 25 December 2026): TSAL0 makes the core first and TWRK1 uses it; nothing is moved afterwards. The entry `redactions` in `REPLAY_REQUIRED` is TSAL0's, not TWRK1's.
- **A00-52-3** (T12I, TPREP1, TWRK1). `privacy/erasers.ts`, `tenant.redactions` with `redactLater` (5208), `jobs/after-restore.ts` and `files/made-file.ts` are in nobody's `main` yet: TSAL0 makes what is missing, in the form of part 50, and every later track uses it.
- **A00-52-4** (the workflow step `email`, changed by TSAL15; TSHO2). Both ask `refusedAll(tx, channel, address)` before a letter that nobody is waiting for, and skip an address that said "nothing at all any more". Workflows whose letters people are waiting for (an order, an appointment) are ticked in the settings of `contacts` and do not ask; until an admin has saved this list once, no workflow asks: such a letter then still goes to somebody who refused everything, which the settings page says openly, and the admins get a notice every 7 days; a skipped letter stands in the run as "refused". It asks only while `contacts.permission` is on: with the feature off nothing changes for workflows that run today.
- **A44-52-1** (TSI1, TAB6). The reminders of an offer (days, way, three letters) are made with `defineAutomation` and registered with `registerAutomation`, so that they have versions, and the letters of TSAL2, TSAL11, TSAL12 and TSAL17 as tested texts, judged by offers that are answered (TSAL12: by viewings that take place), because TAB6 judges today by what a company pays the platform, which does not fit letters to its customers. The sharing out of enquiries (TSAL18) gets versions in the same way: the minutes to the first answer and what follows, as far as the company has set nothing; judged by first answers in time. Stay outside, because the words must stand still or are the company's own: terms and "we have noted your yes", codes, the stop page and the texts of consent (TSAL15), campaigns (TSAL7), why somebody gets a mail. The later of TSAL17 and those tracks connects it (TSAL17, Q52.1728).
- **A48-52-5** (TIP2; decided by the chain session of chain F on 25 December 2026). The functions for rows of the system in TIP2S01 have nothing to do with units. They get no track of their own: TIP2 builds S01 first and pushes it reviewed, and TSAL7 starts early on that commit. The need of TSAL7 stays TIP2: it merges only after TIP2 is in `main`.
- **A54-52-2, A55-52-3**. The history parts of a campaign's group "a service is due" (TWRK10) and "a rental ended" (TRNT1), with `defineSegmentPart`; "offer lost" is TSAL17's.
- **A55-52-1**. The purposes, the end of a hold, `changeHold`, `markOut` and the clashes are as asked. Part 55 holds a set of an offer line with `purpose: 'offer'`, `source: { typeId: 'offer_line', id: lineKey }` and `saleId`; the customer's yes finds that hold and takes away its end. The event for a set is `sale.offer.accepted` with `lineKeys`; part 55 releases it with `releaseUnit` and the same source when it has exchanged the sets.
- **A00-52-2** (parts 48, 49, 53, 54, 55, 56, 57). When `TSAL6` is in `main`, a table of yours with a pair of type and record id needs `registerRecordMerger` or a line that says why not (check `merge-tables`); `TSAL6` writes the lines for every table that is in `main` that day.
- **A57-52-1** (TFIG2). The sale's fields are those of 4.2. A fourth state `undone` counts neither as won nor as lost; a sale undone later leaves the month it was won in, and the figures say how many. `TFIG2` needs `TBUY1` itself: `TSAL2` no longer brings it.
- **A56-52-6** (part 56; its own needs A56-52-1 to 5 are all met by 5.3). One link for an offer, not two: `TSAL17` makes the link action `sales.offer`, its page and `sales.offers.link`, because following up must know that it was opened. The evidence `offer_answers` is written by `answerOffer` itself in our table (5219), for every way to answer; `TSHO4` keeps the signed-in customer's pages, without a table, an action or a panel of its own; our page of the offer shows the answers. Agreed with the designer of part 56 on 24 December 2026. `TSHO4` needs `TSAL17` and not `TPREP4`. `TSHO5` needs `TSAL2`, `TSAL10` and `TSAL13`, not `TSAL5`. After `check_open` for a new buyer it goes the way of 6.3: `customerFromBuyerInChange` (TSAL2), `askCheckInChange`, then the sale.
- **A56-52-11** (part 56). A customer asks for a viewing or a trial on the company's pages: `askVisitInChange` (TSAL12, 5.3; `key` makes a form sent twice one visit) makes a visit in the state `asked`, which holds nothing; a person confirms it with `sales.visits.plan` or declines it. The letter "confirmed" or "not possible" is sent by TSAL12, not by part 56. Name and address of who asked stand on the visit; a customer is made only when a person confirms. The form and its protection against misuse are part 56's. Agreed with its designer on 25 December 2026: the form stands on a unit's page (TSHO1), a suspect entry makes no visit until a person lets it through, at most 3 open wishes per address, and the page never says "booked". The number is part 56's own, as is A56-52-12 for `refusedAll` in TSHO2.
- **A49-52-1** (TBUY3). Part 49's `termsHash` holds what the thing pays for, so the case is linked **when it is chosen for the offer**, before anything is sent: `linkCaseToSale(c, { caseId, saleTypeId, saleId: string \| null })` → `{ linked }`, null when it is taken off the offer or the sale is lost, as long as the case is not `agreed`; and `partPaymentTermsInChange(c, caseId)` for the yes by link, behind which stands no member. It writes `sale_type_id` and `sale_id` of a case that exists; is refused as `case_linked` when it names another sale. `openCase` cannot do it: the case is open long before. The sale's id is asked with `saleOf`.
- **A51-52-1** (TLST6). Its adapters give the enquiries that wait at a marketplace, take an answer when the marketplace can, and name the listing and the unit of a marketplace's number. Until then the letters in a connected mailbox are the way in.
- **A00-52-1** (keeper). 110 procedures of twenty-one tracks go into K1 and K2, which are near their time limits (orders 439, 461). Each track measures both before and after and asks the keeper before a limit is reached; no track raises a limit or lowers a count of cases.
- **A12-52-1** (T12I). The erasers of 4.5 are registered under the keys `sales`, `agreements`, `signatures`, `customer_checks`, `calls`, `contacts`, `campaigns`, `merges`.

## 6. Server

Code: `packages/sales` (`@erp/sales`, pure: overlap, versions, discounts, totals of a sale, rules of segments, clause resolution), `packages/server/src/availability/`, `sales/`, `agreements/`, `signatures/`, `customers/` (merge, checks), `enquiries/`, `calls/`, `contacts/`, `campaigns/`, `registers/`. Schemas in `packages/api-contract/src/schemas/<area>.ts`. Each area has one file `system.ts`, the only one that may import `@erp/records/system`.

**The lock order, everywhere.** The row of a link → sales by id → offers and their lines → agreements by id → signature request → customer → identifiers → units → `unit_bookings` → rows of `sale_units` → the rest. **What is called from the change of an invoice, a unit or a stock balance takes no lock on a sale**: it wants a follower. A function that holds a unit never calls part 15. **All units of one act are locked in one call** (`lockUnits` sorts them): in the yes, the undo, the handover and every follower; so two offers with the same two units in different order cannot block each other. **Links are part 50's and are never touched while one of ours is locked** (4.4, `links`).

**The order inside a procedure.** Feature on; read the record with the person's own store (else `not_found`); the named action; lock; look again; write; audit row and event in the same change; read the answer with the person's own store. A command that a person can send twice carries `commandId`. A setting belongs to a settings module named like the area and is written small with underscores, as the registry of settings asks.

### 6.1 Availability (TSAL1)

`holdUnit` locks the unit (`lockUnits`; free when the caller has it), reads the clock, ends the hold named in `replaces`, ends what has lapsed, reads the live rows, asks `clash()` of `@erp/sales`, writes. It refuses `rental` and `loan` for a unit whose holder is not `own`, a claim for one that is neither own nor consigned nor expected (`not_ours`; an `offer` hold of a set with `into` included), and every purpose but `job` while part 48's hold on the unit says so (`on_hold`). `registerClaimCheck({ key, check(c, { unitId, purpose, price? }) })`, asked again with `askClaims(c, …)` by `decideSale`, lets part 49 refuse a claim on a consigned unit, also for a price below the lowest one (`below_lowest_price`); a check that throws refuses.

**A hold that ends by itself or is replaced** is ended by whoever comes first, the next `holdUnit` or the job. Both do the same: end the row, raise `unit.hold.changed`, call the `ended` of its owner (`registerHoldOwner`). For a sale that only wants `units` and `totals`; the seller is told by the follower, once.

A clash shows the purpose and the times to everybody who may read the field `state` of the unit; the source with its name and link only to who may read that record. A unit has at most 200 live uses.

The job `units.booking_lapse` runs at `expires_at` (`runAt`), ends the row under the lock when it is still live and past, and raises `unit.hold.changed`. When it never runs, nothing is wrong but the notice is missing. This track writes no state of a unit.

### 6.2 The sale and its reservation (TSAL8)

Two places move a unit for a sale, both under its lock. `settleUnitState(c, unitId)` looks whether there is a live hold with purpose `sale` of an open sale: then `reserved`; none, and the unit is `reserved` through us: `back`. It decides from the rows as they are and never from what the caller believes, so a late job about an old reservation cannot free a unit that a new buyer holds. Called again while a sale still waits, with nothing new, `decideSale` writes nothing at all: no row, version, event or audit; else a seller could read from the traces that a check was not passed. `decideSale` alone makes a unit `sold`; the undo alone gives a sold one back. **Any refusal of `holdUnits` or `moveUnitState` refuses the whole act with its code** (`unit_taken`, `on_hold`, `not_ours`, `claim_refused`, `not_allowed`, `fields_missing`); a customer reads one and the same sentence for all of them.

- **Reserve** (`sales.reserve` `{ saleId, unitId, until, commandId }`): `holdUnit` with purpose `sale`, `expiresAt`, party; row `reserved`; `settleUnitState`. `until` is at most `max_reserve_days` (module `sales`, default 14) after the first reservation of this unit for the same party, also when it was made longer, let go and made again or moved to another sale of theirs; a break of 90 days begins anew; longer needs `decide`. Refused: `unit_taken` with the clash. The first of two wins, the second sees who may be asked, not who the buyer is; where nobody sells (an order on the website, a rental) they see that and until when, with the record for who may read it.
- **Longer, shorter, release, another delivery day**: `sales.reserveChange` (`changeHold` in the same change; a day that meets a rental is refused with the clash), `sales.reserveRelease`.
- **When the end comes**: the unit is free for the next reader at that second; the follower moves its state, tells the seller and the people who asked to be told (`sales.waitFor`: `unit_watchers`, at most 20 sellers a unit, each told once).
- **Won** (`decideSale`): `won_when` (module `sales`) is `accepted` or `signed`. In one change: the booking loses its end and gets the planned delivery day; each unit `sold`; `openSalePeriod` when none is open; `closeSalePeriod(reason: 'sold', price, internal)` with the price **with tax** of its line; `decided_on` in the legal entity's zone. With `signed` the yes takes the unit without an end: a buyer's yes must not lapse by itself; after 7 days without a signature the seller is told, each week again. By hand with the action `decide`, for a company that makes no offers, with the prices typed. **A check that stops `won` and is still open** (6.9): the yes is recorded, the unit is held without an end, the sale stays `open` and shows "waits for a check"; the customer reads only "thank you, we will come back to you". The passed check wants `agreements`, which decides the sale; a check that is not passed leaves it to the reviewer and the sales leader to lose it.
- **Lost** (`sales.lose` `{ reason, note?, chanceOn? }`): only an open sale; ends offers and holds and wants `links` and `agreements` for links and signing; asks for a reason of the list. A lost sale can be opened again within 90 days: `accepted_offer`, `signed_on`, `decided_on` and the prices of its units are emptied, so that nothing old can win it; its unit is asked for anew.
- **Handover** (`deliverSale(c, { saleId, unitIds, on, at, source })`): for each unit `changeUnitHolder` to the customer, then `moveUnitState('delivered')`; for a buying entity `receiveUnit` (holder `own`, `legalEntityId` the buyer) follows in the same change, so that the unit stands `received` in the buyer's stock (TSAL8 proves it with `in_stock_since`); the booking is released; `delivered_on` when it was the last. A unit that is out with somebody else (a rental, a loan or a visit with `out_at`) refuses as `in_use`. TSAL8 has the core and its button "handed over" with a day; TSAL5 puts the needs, the receipt and the list in front.

`registerSaleOwner({ module: 'sales', isOn })` is registered here: from then on nobody moves a unit to `reserved` or `sold` on its own page (`sale_has_owner`). **A company that switches the module on with units already `reserved` or `sold` by hand** sees them in a list "without a sale" with two buttons: make a sale, or leave. Nothing is made by itself. With the module off again the unit's page works as before.

### 6.3 Offers (TSAL2, TSAL16, TSAL9)

`rt_offer`: `sale`, `revision` (the number of the version; every typed table has a column `version` of its own), `state` (`draft`, `sent`, `accepted`, `declined`, `withdrawn`, `replaced`, `expired`), `price_entry` (`net`, `with_tax`), `valid_until`, `language`, `intro`, `terms`, `planned_delivery`, `reserve_on_send`, totals (`net`, `tax`, `total`), with tag `unit_cost`: `cost`, `margin`; `asked_discount` (basis points, largest), `approval_state` (`not_needed`, `needed`, `asked`, `approved`, `refused`), `approved_by`, `pdf_file`, `answered_at`, `answered_how`, `answered_name`, `answer_comment`, `replaced_by`. `rt_offer_line`: `offer`, `position`, `line_key`, `kind` (`unit`, `extra`, `service`, `fee`), `unit`, `into`, `extra_item`, `product`, `configuration_id`, `text`, `quantity`, `unit_name`, `asked_price`, `asked_with_tax`, `price`, `entered_price`, `discount`, `tax_code`, `supply`, `hold`, `cost` (tag), totals. `line_key` is an id that stays the same through all versions; it is "the line" for other modules. At most 200 lines.

- **Prices typed with tax.** For a private buyer the seller types what the customer pays. `priceFromTotal` finds the net price whose invoice total is nearest. Some totals cannot be reached (a tax rate leaves gaps of one cent); the page then shows the real total **before** sending and offers the nearest two.
- **Totals** call `calculateDocument` with the same lines the invoice will get (`toInvoiceLines` in `@erp/sales`, used by both). A line taxed on the margin is shown without a tax, with the words the invoice will carry; whether it may be is `marginPreview` for a caller who sees costs and `marginAllowed` (A53-52-4) for the server otherwise, which tells the seller only "tax on the margin: yes or no", for the sale's customer; while there is none, "yes, for a private buyer in this country".
- **A line's price with tax.** The invoice rounds tax per rate over the whole document, so a line has no tax of its own. `lineTotalsWithTax` in `@erp/sales` shares the tax of a rate over its lines by the largest remainder, ties by position; the sum is always the document's. The sale price of a unit is this number, everywhere.
- **Discount.** `asked_price` comes from the unit, the product or the configuration and is kept. The setting `discount_limit` (module `sales`) per role (basis points from the asked price, per line and for the sum) decides `approval_state`. Above it the offer cannot be sent; `sales.offers.askApproval` tells who has the action `approve_discount`; they see price, discount and, with the right to costs, the margin. For the limit a unit's asked price is the highest of the last 30 days, so nobody lowers it first and offers then; a lowering by somebody who may approve discounts counts at once. The paper shows only the asked price of today. A change of a line after approval asks again. A line without an asked price has no discount and says so.
- **Sending** (`sales.offers.send` `{ offerId, expectedVersion, to, reserveUntil?, commandId }`), in one change: draft and whole (`line_without_price`, `no_customer`, `configuration_invalid`, `unit_not_ours`, `approval_needed`, and for a consigned unit `below_lowest_price` from `consignmentOf` with the line's price with tax; `decideSale` asks it again); totals calculated anew and equal to what the seller saw, else `total_changed`; financing and part payments frozen; state `sent`; the earlier version `replaced`; the hold when asked for. Then a job makes the PDF and a second one sends it: no link and no letter before the file is there; the link is made by the job that sends the letter, with the code of `links`, because its address can be read only once. `valid_until` default 14 days.
- **The answer.** `answerOffer` locks the sale, then the offer; only `sent`, not past `valid_until`, only once (`offer_answered`, `offer_over`), only the version and `termsHash` the customer saw (`offer_replaced`). It writes `offer_answers` (`offer_id`, `sale_id`, `version`, `terms_sha256`, `total`, `currency`, `file_sha256`, `decision`, `name`, `reason`, `comment`, `how`, `code_used`, `link_id`, `portal_user_id`, `language`, `at`; insert only) in the same change. A yes locks all its units at once; for a unit this sale holds already `changeHold` takes away the end and sets the delivery day, for the others `holdUnits`; one that is refused, for whatever reason, by a hold or by `decideSale`, refuses the whole answer. All the answer writes runs in a savepoint and is rolled back to it; only the refusal and the notice to the seller stay. After a yes the contact's address of the sale gets one letter "we have noted your yes to offer <number of the sale>/<revision>" with the file (a sale made by another module sends none: that module tells its own customer), always when a member of staff wrote it down, so that a yes nobody gave is found at once; the yes also wants `agreements`. When it is refused, the customer reads "please speak to us, this is no longer free", the seller is told at once, the offer stays open. Then won (6.2) or reserved. Staff can write down a yes or no that was given by telephone or on paper: `how` is `link`, `portal`, `staff`.
- **Sales made by another module.** `openSaleInChange` is for an order that was approved online and a deal between companies: it makes the sale, an offer of one version marked `accepted` with the lines given, takes over the hold named in `holdOf`, and with `won` decides it, all in the caller's change, also from a job. `origin` is `{ kind: 'online_order' | 'market_deal', id }`. With `invoice` a follower makes the draft (6.5), never the change itself. A second call for the same origin gives the same sale (a unique index on the origin; a person or an import cannot write these two kinds of origin, `origin_reserved`); a `buyer` that is no record yet becomes a person or company first; lines that do not add up to `total` are refused. `cancelSaleInChange` loses an open sale; a won one gets an undo that is asked for (6.7), with the author named by the module. With `won` a check that stops `won` and has not passed refuses the whole change with `check_open`, unlike a customer's yes (6.2): the module books money in the same change and must not end half done. For a buyer who is no record yet the module then calls `customerFromBuyerInChange(c, buyer)` in a change of its own, asks for the check on that record with `askCheckInChange`, and calls again with `customer` when it has passed. Discounts are not judged: the module has asked its own approver.
- **Financing.** `offer_financing`: `offer_id`, `plan_version_id`, `input`, `result`, `chosen`. Calculated with part 53's engine; at sending it is calculated again and must be equal. The offer never shows our income from it.
- **Extras (TSAL16).** `sales_extra`: name (language map), text, `product` (optional), price and whether it is with tax, `cost` (tag `unit_cost`), tax code, `supply`, `fits` JSON with closed fields `classes`, `makers`, `models`, `year_from`, `year_to`, `measure_max`; empty fits everything, also a sale without a unit. `sales.extras.forSale` answers what fits with the reason, at most 200, those most often sold with this class first (`sale_extra_ranks`, counted at night). Cost of an extra with a product comes from the product when it has one. Attach rate: sales won with at least one extra by sales won, per seller, from `extras_count`; TFIG2 shows it.
- **Part payment (TSAL9).** A panel on the offer: choose or open a buying case (`openCase`), read `partPaymentTerms`: value, loan to be paid off, what counts for the payment, what is missing. Choosing links the case to the sale. Sending needs a case that is `offered` or `agreed`, so no seller names a value nobody approved. Frozen at sending with its `termsHash`; other terms at the answer refuse with `terms_changed`. The PDF shows it under the total as "you give us" and "you still pay". It changes neither total nor tax.

### 6.4 Following up (TSAL17)

The link action `sales.offer` (part 50): `view` gives the PDF's facts, its file (A50-52-1), yes, no, a question. Opening it is recorded (A50-52-2). A yes needs six digits sent to the address the link was made for (setting `offer_code`, on; the rules of 6.8), because it takes a unit off the market; a no and a question do not; a signed-in customer and staff need none. A question becomes a message in the inbox, on the sale (`askAboutOffer`). `offer_follow_ups`: `offer_id`, `kind` (`unopened`, `unanswered`, `ending`), `due_at`, `done_at`, `how`. Defaults: not opened after 3 days, not answered after 7, two days before the end; each one may be a letter to the customer (`offer_follow_up`; a letter about a running offer needs no consent but respects a refusal), or a task for the seller. Each reads offer and sale at the moment it runs, under the sale's lock, and a new link that a letter needs is asked for from `links` first: an answer, a new version, a loss or a withdrawal ends all. **A letter goes out only if the offer is open at that moment.** Lost needs a reason: `sales.lossReasons` of the pack or the company; `chance_on` tells the seller on that day, once.

### 6.5 From the sale to the invoice (TSAL10)

`sales.invoice` `{ saleId, lineKeys?, commandId }`: locks the sale; takes the lines of the accepted offer that stand on no live invoice; refuses `not_won`, `already_billed` (with the invoice), `nothing_to_bill`, `check_open`; makes a draft through the caller's own store with `createDraftInChange` (lines, supply, tax code, `customerId` or `buyer`, `invoice_to` first), `setLineUnit(role: 'sale')` for units with their holding; writes `sale_invoice_lines` (`line_key`, `invoice_id`, `invoice_line_id`, `released_at`; unique `(tenant_id, sale_id, line_key) where released_at is null`). All in one change. It settles first, under the sale's lock, what the invoices say (the work of the follower `invoice`), so that a draft deleted a second ago does not answer `already_billed`; a sale that is being called off refuses with `being_called_off`. **Money on account comes after**: the follower `invoice` calls `applyAdvances` on the draft and again when it is posted for money that is held (A53-52-3), and is woken by `advances.changed` for a deposit whose own bill is posted only later. The invoice's total for the same lines equals the offer's; when a tax rate changed since, the preview says so and the invoice is right.

A company without offers types the lines on the sale's page into an offer that is marked "agreed" by staff: there is one place for lines.

**Who wakes the follower `invoice`:** `owns`, `moved`, `removed` of `defineDraftSource` (A53-52-2) when drafts are combined or removed by a function; `record.deleted` of an invoice or an invoice line when a person deletes one; `invoicing.document.posted` for invoices and credits. It reads the invoices as they are and frees or re-points lines; a posting wants `price` and `totals` too.

**A draft changed by hand.** When an invoice is posted, the follower `invoice` compares the net of each line of ours with its line of the offer. Lower, and who posted it has no `approve_discount` on the sale: one notice `sales.invoiced_below_offer` to who has it in the branch, and the sale shows it until one of them confirms. Where posting has a `check` phase (part 53, 4.0) it refuses `below_offer` for such a person instead, unless who may allow it has confirmed that sum, in that currency, on the draft: a limit for discounts must not end where the invoice begins.

### 6.6 After a credit

The follower `invoice` reads the posted invoices of the sale and their credits (`creditedLines`).

- **The price.** At every posting of an invoice or a credit of the sale it wants `price` for each unit, so also a draft that was lowered by hand or an invoice made again at another price is followed. That follower locks the unit, reads the price that is left of its line with tax, and calls `setSalePrice` with `was` from the period; `price_changed` means read again (up to 5 times, then the next try). Zero is not a price: a line credited in full is treated as a full credit.
- **Full credit without an undo.** Nothing is moved. The sale gets the notice "This sale was credited in full. Was it called off, or is it invoiced again?" with both buttons; its lines are free for a new invoice. "Credited in full" means every line of **this sale**: posted credit lines (`creditedLines`) reach the net of each, whatever else stands on the invoice. The unit keeps its hold: no second buyer can take it by accident. A unit of our own stays `sold`; a consigned one was given `back` by part 49, and "invoiced again" runs `decideSale` anew for it (a new sale period, the owner's terms asked again).

### 6.7 A sale is called off after it was won

`sales.undo` `{ saleId, reason, note, commandId }`, action `decide`. It says before what will happen, from the facts: signed agreements (cancel them, TSAL4), invoices (credit), money received (paid back by whoever keeps the money: part 15 and `TFIN6`), a unit taken in part payment (its case is part 49's and is shown, never undone by us), covers and financing (part 53's, shown), the unit.

**First the drafts.** `sales.undo` removes this sale's drafts in its own change (`removeDraftInChange` with `by: 'sales'`); a draft shared with another sale is refused as `draft_shared`, with its link: the person takes our lines out first. From then on `sales.invoice` refuses. If the follower later finds a posted invoice on an undone sale all the same, it sets `credit_open` again and tells the responsible.

| Where the unit is | What happens |
| --- | --- |
| reserved | released, `back` |
| sold, not handed over, nothing posted | the undo itself releases it and calls `moveUnitState(…, 'back')` with `onlyFrom: ['sold']`; `settleUnitState` never touches a sold one |
| sold, not handed over, invoice posted | waits until this sale's lines are credited in full; then released, `back` |
| the unit went to somebody else while the key was off (`needs_person` before the undo) | the undo itself releases our booking and the row; the unit is not touched. A `needs_person` that came up inside the undo is never released by a follower |
| handed over | `awaits_return`; `sales.returned` takes it in on the sale's page: `receiveUnit` with `undoesSale` |
| stays with the buyer | a person says so (`sales.returned` with `outcome: 'stays'`), with a reason; this unit's part of the sale is not undone, a credit is a matter of the invoice |

The draft of the credit is made at once (`creditInvoiceInChange`) **with the lines of this sale**, when the person may post; else somebody who may is told; whole when every line of the invoice is ours, where the negative lines that part 53 wrote for an advance count as ours. A part of an invoice with an advance cannot be credited alone: the dialog names `advance_on_invoice` as the first step (credit the whole invoice, then invoice what stays). A person with the right posts it. A set-off with a part payment stands in the way of posting (`linked_payment`, part 49): the dialog names it as the first open step.

A unit that is being called off is not handed over any more (`being_called_off`).

`sales.undo` takes `unitIds?`. With a part of the units the sale stays `won` and their lines are credited. **`undone` is written only when both are true**: every unit is back or released, and every posted line of the sale is credited in full. So a sale without units waits for its credit too. `undo_state` shows the first thing still open (`credit_open`, then `awaits_return`); each unit has its own state in `sale_units`. `sale_not_last` (somebody else had the unit since) and `internal_sale` end the undo of that unit as `needs_person`, with the way that is left. Until all is done the sale is `won` with the banner "being called off".

### 6.8 Agreements and signing (TSAL3, TSAL11, TSAL4)

**Kinds.** `defineAgreementKind({ key, module, feature, subjects, values, read(ctx, source) })`: `values` is a closed list of `{ key, type: text | number | money | day | party | unit | list, label, required, tag? }`; `read` gives them through the person's own store. A value with a tag the author may not see refuses the kind for them (`values_hidden`): an agreement never carries a value its author cannot see. Ours: `sale`, `purchase`, `trial`, `free` (typed facts, no source). Part 49 defines `consignment`, part 55 `rental` and `storage`.

**Templates.** `agreement_templates`: `id`, `kind`, `name`, `org_unit_id` null (the group), `base_template_id` null, `active`. `agreement_template_versions`: `template_id`, `version`, `languages`, `body` JSON: an ordered list of clauses `{ key, title, text, showWhen?, locked?, page_break? }`, `published_at`. Text is a language map with facts written `{{values.key}}`, lists as a table of a closed form, joined facts by their keys (`{{values.unit.maker}} {{values.unit.model}}`); no code, no HTML. The page carries the letterhead of the legal entity with its logo, or the branch's logo when it has one. `showWhen` is a filter in JSON over the values. A branch's template has `base_template_id` and stores only `{ key, change: replace | remove | add_after, … }`; a clause that the group marked `locked` cannot be changed. `resolveTemplate(chain)` in `@erp/sales` goes from the group down the tree of branches (at most 6 levels). A base clause that is gone while a branch changed it is shown to the admin as "your change has no place any more" and stays out. Publishing a new base version tells the branches which of their clauses it touched; existing agreements do not change.

**An agreement.** `rt_agreement`: `number` (`A-…`), `kind`, `source_type`, `source_id`, `customer`, `contact`, `branch`, `legal_entity`, `language`, `revision`, `previous`, `amends` (the signed version it would replace), `state` (`draft`, `ready`, `signing`, `signed`, `cancelled`, `replaced`, `declined`), `values` JSON, `clauses` JSON (the resolved text), `extra_terms`, `exceptions`, `template_version_id`, `file`, `sha256`, `signed_at`, `cancelled_at`, `cancel_reason`, `cancel_way` (`both`, `one_sided`). `values` and `clauses` stand in a side table, `agreement_texts`: only `agreements.get` gives text and file, after it has read the source with the person's own store; `file` carries the tag `price`. `agreement_subjects`: `agreement_id`, `type_id`, `record_id`, `terms_hash`, at most 50. Making it (`agreements.create`) reads the values, resolves the text, shows what is missing. **An agreement of a sale is made only from what was agreed**: the accepted version of the offer; for a sale won without an offer its units with their prices; neither: `nothing_agreed`. Sending it for signing and signing it in a change refuse `terms_changed` when a subject's `terms_hash` is not the one its module gives now. **Who may read the text**: besides the source and the tag `price` on `file`, every tag that a value of the kind names (`values[].tag`); one that is hidden hides text and file (`textHidden`), also in the papers of 6.8 and in `signatures.file`: the price a company paid for a unit stands in its purchase agreement. `extra_terms` and `exceptions` are typed by the person for this one agreement; a clause changed for one agreement is marked "differs from the template", and the setting `changes_need` (module `agreements`) can ask the action `approve_terms` for it. *Ready* makes the PDF once and takes its hash; from then on only a new version.

**A PDF form of others** (`agreement_forms`). An admin uploads a PDF with fields, links each field to a value of a kind. The worker checks it (at most 40 pages, 10 MB, 500 fields; not encrypted, no XFA, no script: `form_not_supported`), fills and flattens it. The library is chosen in TSAL3S08 between two MIT ones, `@cantoo/pdf-lib` and `@libpdf/core`: maintained within 12 months, fills text, tick and choice fields, embeds a font for Arabic; else it is written down as not possible and the step ends without the feature. It opens files of strangers, so it runs only in the separate reader of part 40, section 15, never in a request and never beside our keys; until owner question D12 is answered the feature says "not connected".

**Condition sheets.** `condition_sheet`: `unit`, `form_key`, `form_version`, `country`, `values`, `state` (`draft`, `published`, `replaced`), `published_at`, `file`. The forms come from the pack's section `sales.conditionForms` by class and country: a list of closed fields, each a fact of the unit, a finding of an inspection or typed. A published sheet does not change; a new one replaces it. `publicConditionSheet(db, unitId)` gives the published one with the fields the form marks `public`.

**Signing any file (TSAL11).** `signature_requests`: `id`, `source_type`, `source_id`, `file_id`, `sha256`, `title`, `state` (`open`, `completed`, `declined`, `expired`, `cancelled`), `in_order`, `expires_at`, `language`, `provider`, `external_ref`, `completed_at`; one live request per source. `signature_signers`: `position`, `party` (`company`, `customer`, `other`), `name`, `email`, `user_id`, `method` (`service`, `link`, `screen`, `paper`), `state` (`waiting`, `asked`, `opened`, `signed`, `declined`), `signed_at`, `evidence` JSON (time, address of the network, method, the hash that was shown, the text agreed to; the drawing of a hand as its strokes). At most 10 signers. `signature_events`: every step, only added.

- *Link*: part 50's link action `signatures.sign`; the page shows the file, asks for the name, a drawing or a typed name and a tick. A code by e-mail to the signer's address is on by default (`link_code` (module `signatures`): 6 digits, 10 minutes, 5 tries, at most 3 codes an hour, kept as a hash; after 15 wrong ones in all the signer is locked, who asked is told, and only a new link sent by a person opens it again): who only has the forwarded letter cannot sign. *Screen*: the seller hands over a tablet; the app is locked into a full-screen page with the file, and coming back asks for the seller's sign-in. *Paper*: print, sign, upload the scan; a person says that all pages are there; the scan is the signed copy. *Service*: adapter `SignatureProvider { key, methods, create, read, cancel, download, verifyWebhook }`, asked again by our reference before anything is sent a second time. National identities come through the service.
- When all have signed, each signer with an address gets one letter with a link (90 days, action `signatures.copy`) to the signed file and its certificate.
- With `in_order` the next is asked when the one before has signed; methods can be mixed.
- Reminders after 3 and 7 days, then two days before the end; default end 30 days. An end, a refusal or a cancelled source ends everything at once; a signature that arrives after that is kept as an event and completes nothing (`too_late`).
- *Completed*: once all have signed nothing can be cancelled any more (`already_signed`, also when the request is completed and the source has not heard of it yet), and nothing expires. The job `signatures.complete` makes the certificate first, because a file cannot be drawn inside a change; then one change writes `signed_documents` for the original, the service's file or the scan and our certificate and raises `signature.completed`. The certificate is a page of ours: title, hash, who, when, how; it says in plain words which kind of signature it is.
- A signing by a service is counted for the plan through the port of `TLST4`, once per request, when a real supplier is on.
- A template or a kind can demand `minMethod: 'service'`; then link and screen are not offered.

**Agreements with signing (TSAL4).** `agreements.sign` calls `requestSignature` with the parties of the kind; the event moves the agreement to `signed`, raises `agreement.signed` with its subjects, the `termsHash` each was made with and `previousId` for an amendment, and wants the follower `agreements` for a sale. A refusal raises `agreement.declined`; an end, and a signing that a person stopped, raise `agreement.expired`, each with the same subjects. The same acts exist for other modules in their own change (5.3); the link of a signer is made by `links` and ends with `expiresAt`.

- *Amend*: a new version from the present facts with its own text; the old one stays in force until the new one is signed by the same parties, then `replaced`: the one that is replaced is the version of the same number that is `signed`, whatever came between, and nothing but a signature replaces a signed version.
- *Cancel*: `both` makes a short agreement of kind `cancellation` that names the old one and is signed; `one_sided` asks for reason, day and the paper that was sent. It raises `agreement.cancelled`; what follows for money is the subject's module (a sale: 6.7).
- The archive has no screen of its own store: a list of agreements and signed files by sale, unit and customer, with "file unchanged" checked when opened.

### 6.9 Handover, trials, checks, registers (TSAL5, TSAL12, TSAL13, TSAL14)

**Handover.** `sale_delivery`: `sale`, `planned_at`, `place`, `person` (who receives), `state` (`planned`, `ready`, `done`, `cancelled`), `checklist_run_id`, `units`, `readings` (one a unit), `handled_by`, `note`, `receipt_state`, `items` (what was given: keys, papers), `receipt_file`, `done_at`. `registerDeliveryNeed({ key, on, check(ctx, { saleId, unitIds, deliveryId }): { state: 'ok' | 'open' | 'refused', text, link? } })`; ours: `paid` (invoices paid or the setting allows credit), `signed`, `checks`, `checklist` (TPREP1), `unit_here`, `no_other_use`, `papers` of the unit's pack section; part 53 adds `cover`. Each need is `must` or `may` by setting. `sales.delivery.deliver` calculates them again under the lock; an open `must` refuses with the list. The action `override` with a reason goes past ours; never past what part 48 refuses (`not_arrived`, a hold on the unit) and never past `checks` that were not passed. The receipt is a file signed by link, screen or paper; delivering waits for it only when the setting says so. Then `deliverSale`, the reading of the meter, the covers through the follower. "Delivery" is one unit or several; a sale can be handed over in parts.

**Trials and viewings.** `sale_visit`: `kind` (`viewing`, `trial`), `unit`, `customer`, `contact`, `sale`, `host`, `place`, `branch`, `from_at`, `to_at`, `state` (`asked` by the customer, without a hold; `planned`, `out`, `back`, `cancelled`, `missed`), `agreement`, `licence_seen_by`, `licence_seen_at`, `out_usage`, `back_usage`, `out_state`, `back_state`, `note`. Planning holds the unit with purpose `visit`; a clash refuses and shows free times. Two visits of one host at once are only shown. A `trial` goes `out` only when its agreement (kind `trial`) is signed and, if the class asks, the licence was seen: by the check `licence` when TSAL13 is in `main`, else by the host who confirms it; the hold has `must_return`. *Back* asks for time and reading; an hour late tells the host, a day late the branch. A visit starts a sale with one button.

**Customer checks.** `customer_checks`: `id`, `type_id`, `record_id`, `sale_id` null, `kind` (`company`, `tax_number`, `credit`, `identity`, `funds`, `licence`), `state` (`asked`, `running`, `review`, `passed`, `not_passed`, `expired`), `valid_until`, `amount`, `currency`, `source_kind`, `source_id`, `result` JSON, `evidence_file`, `reviewed_by`, `reason`, `provider`, `external_ref`. Rules (`check_rules` (module `sales`)): from which amount, for which way of paying, class or country a kind is needed, and what it stops: `won`, `invoice`, `deliver`. A rule with an amount adds up the other sales of the same buyer within `linkedDays` (default 30) for which it holds too, so that a purchase cut in two is judged as one; two at the same second wait for one another (`lockBuyer`). `registerCheckGate` puts the question into the functions `decideSale`, `sales.invoice` and `deliverSale` themselves, so no other door goes round it; with `sales.delivery` on, `sales.handOver` refuses with `use_delivery`. A new amount or customer asks the rules again; `decideSale` and `sales.invoice` give the gate the total with tax of the accepted offer, services included, not the units' prices and not the stored amount of the sale. Who has the action `review` sees result, reason and evidence and decides; the person who made the sale cannot decide its check when the setting `four_eyes` is on (default on for `funds`). Everybody else sees `open` ("waits for <reviewer>") or `passed`; a check that was not passed looks like an open one to them, asking again answers the same, and no notice goes to the seller after it. The event `customer.check.decided` is for jobs of the platform only, as `unit.cost.added`: no workflow and no webhook of a company gets it. Evidence: by default no copy of an identity paper, only kind, last four characters, end date and who saw it. Suppliers are adapters with stand-ins; the number check uses part 15's.

**Registers.** `register_reports`: `id`, `register_key`, `unit_id`, `sale_id`, `kind` (`new_owner`, `status`, `export`), `payload_hash`, `state` (`draft`, `sending`, `sent`, `confirmed`, `refused`, `unclear`, `by_hand`), `external_ref`, `sent_at`, `answer`, `tries`. Adapter `RegisterReporter { key, countries, classes, kinds, check, send, find }`, bound to units through `supplier_bindings` (TIP7) with a purpose of its own, `register_report`; TIP7's `register` only asks. It is proposed after a handover, with the facts the register asks for from the pack section `sales.registers`, and a person sends it. An answer that never came makes it `unclear`: the job asks `find` by our reference; it is **never sent again by itself**. Without a supplier: by hand, with the number and the day.

### 6.10 Customers, enquiries, calls, consent, campaigns

**Merging two records (TSAL6).** For any record type on which a role has the named action `merge` (the template `crm` gives it to admins for `company` and `contact`); no new member in the format of a type. `records.merge.preview` `{ typeId, keepId, goneId }` → both records field by field, what will move with numbers, what stands in the way. `records.merge.start` `{ …, choices, commandId }` needs the action `merge` on the type, reading both whole, and changing both; fields hidden from the caller are kept from the survivor and named as "a field you cannot see differs", never shown.

1. In one change: both records locked by id; refused `merging`, `portal_account` (the other one has a portal login: an admin ends or moves it first), `open_signature`, `lead_open` (one of the two is a lead that the inbox still answers), `not_mergeable` (a type the inbox makes its leads of); the survivor gets the chosen values; a row in `record_merges` with the state `running`. The other record stays as it is and shows "is being merged".
2. The job `records.merge` moves links in batches of 200 through the store's system way: every reference field of every type, `record_links`, comments, files, tasks, conversations, consents, tables with a pair (type, id). `record_merge_moves` has one row per link. It can be stopped and goes on where it was. At the end, under the lock of both records, it looks once more for links that came meanwhile, moves them, asks the refusals of step 1 again (one that answers now makes the merge wait for the person), gives the survivor the values that must be unique, and **deletes the other record as `remove` does**, except that links written down as staying do not block it and no rule of deletion runs. `restoreMerged` in the record store, for the undo only, brings it back. So lists, search and reading need no new state. `records.merge.of` `{ typeId, id }` tells the page of a merged id where to go. The merge may change `customer` of a won sale.
3. **What does not move**: posted documents, signed agreements, audit rows, versions. They name who they were made for. So that the survivor's page shows them, a filter `reference = survivor` finds those of the merged ids too: `expandMerged` in the record store, one lookup in a small index, **only after the rights were applied and never inside a rule of a role**. A portal customer therefore does not see the papers of the other record that stay. What moves he would see: when the record that is kept has a portal login, the preview says how much, and starting asks for that to be confirmed (`portal_would_see`).
4. *Undo* within 30 days: the other record is restored; links that still point to the survivor and were moved go back; what was changed since is listed and stays.

`registerRecordMerger` for tables of modules; a check `merge-tables` in `pnpm check` fails when a tenant table with a pair of type and id has neither a merger nor a line that says why not. The screen "possible doubles" uses TIMPD1's matching for at most 200 proposals a run; "not the same" is remembered (`record_not_doubles`).

**Sharing out enquiries (TSAL18).** `enquiry_rules`: `position`, `filter` JSON over channel, source, language, branch, unit class, amount, words; `give_to` (`person`, `turn`, `least_open`), `people`, `priority`, `first_answer_minutes`, `after_limit` (`tell`, `next_person`, `both`). The first rule that fits wins, when a conversation begins without an owner. *Turn* is a counter locked for the rule (`enquiry_turns`), people whom somebody has marked as away are passed over (by hand; from part 54's absences when it is in `main`); while the company is closed an enquiry waits for the opening. The branch is that of the channel (a column of `5281`). Nobody there: the branch's list and a notice. `enquiry_limits`: `conversation_id`, `due_at`, `state`. Minutes count in working hours. The limit ends at the first answer of a **person** (not of an automatic reply or the assistant), when the conversation is closed or handed over by hand. A job at `due_at` reads and then acts; at most 3 people in a row, then the leaders named in the setting `leaders` (module `enquiries`), per branch.

**Numbers and calls (TSAL19).** `phone_numbers`: `number`, `use` (`branch`, `campaign`, `unit`), `subject_type`, `subject_id`, `forward_to`, `provider`, `state` (`renting`, `active`, `resting`, `ending`, `ended`, `failed`), `rest_until`. Adapter `PhoneProvider { key, search, rent, find, release, setForward, verifyWebhook }`. Renting costs money: a person named in the setting `renters` (module `calls`) or an admin, a limit per company, and the stand-in until an account exists. A number taken from a unit rests 90 days, so that an old advertisement does not ring at a new unit. `phone_calls`: `number_id`, `from_number`, `direction`, `state` (`answered`, `missed`), `started_at`, `seconds`, `conversation_id`, `external_ref`. A call becomes an entry in the caller's conversation; a missed one is an enquiry with a rule like any other. **No recording**, no text of what was said.

**Marketplaces (TSAL20).** An enquiry that a marketplace sends (an API of TLST6's adapters or a letter in a known form to a mailbox the company has connected; the forms are asked before the inbox sorts out automatic letters) goes through `stageInbound` as channel `marketplace` with the listing and the unit, once per `(marketplace, external id)`, and its origin is `marketplace:<key>`. An answer goes back through the marketplace when it can take one, else by e-mail to the address it gave. A letter that no form fits becomes an ordinary conversation, never lost.

**Consent and refusal (TSAL15).** `contact_permissions`: `id`, `type_id`, `record_id` null, `address_hash`, `channel` (`email`, `sms`, `whatsapp`, `phone`), `purpose` (`campaign`, `service_reminder`, `offer_follow_up`, `all`), `state` (`allowed`, `refused`), `how`, `text_shown`, `source`, `at`. `mayContact` says no when: refused for the purpose or for all, by record or by address; the purpose needs a consent and there is none; the shortest interval since `contact_sends` has not passed; the address is in `email_suppressions`; nobody can be reached. Who is a "customer" is said by `registerCustomerProof({ key, check(tx, { typeId, ids }) })` (ours is `sales.won`: customer or contact of a sale that is won; the later of TSAL8 and TSAL15 registers it); until a proof exists `service_reminder` asks only for refusals. The basis per purpose is a setting `basis` (module `contacts`) with a default by country (section 18). The stop page is **a route of its own**, not a link of part 50 (those end after 90 days and take no request from outside): `GET` and `POST /api/contacts/stop/<token>` on the company's portal host. The token is the purpose and the keyed hash of the address (4.5), which nobody can guess; it has no end. The page compares it with `contact_sends`, whose newest row for an address and a purpose is never cleaned up. The route stands before the portal's gate, so it works for every active company, also without the feature `portal`; the same holds for `/api/campaigns/c/`; `GET` shows the page and changes nothing, `POST` stops at once without a question, both counted by address. Every letter of a purpose has it, and the headers `List-Unsubscribe` and `List-Unsubscribe-Post`: one press, no question, at once. An answer "stop" in a conversation, which the inbox answers with "you won't get any more messages from us", **is a refusal at once**, without a person: purpose `all` (`how: 'conversation'`), by the hash of its address for the channel of the conversation and, when it has a record, by the record for every way we write (`email`, `sms`, `whatsapp`; not `phone`) and by the hash of the e-mail addresses it has at that moment, so that `refusedAll`, which knows only an address, finds it too, because the answer promises "no more messages from us" and names no channel. The notice only tells. When the person writes "start" there, only the rows of that conversation end, never a refusal from the stop page, a complaint or a member of staff. `purpose` is not a closed list in SQL but checked against `defineContactPurpose({ key, letter, basis, days? })`, so that other parts add theirs; `refusedAll(tx, channel, address)` answers for letters that have no purpose (A00-52-4).

**Campaigns (TSAL7).** Module `campaigns`, with a page. A **segment** is a record filter on `contact` or `company` and up to 5 history parts from `defineSegmentPart({ key, feature, input, ids(ctx, input, { typeId, after, limit }) })` (sorted ids, page by page, so that 100,000 never stand in memory): bought a class between two days (ours), a service due, a rental ended, an offer lost. It is evaluated with the rights of **who saves, counts or sends it**, never of who made it: a shared group must not show one person's view to another. The **editor** is a list of blocks (heading, text, picture, button, unit, line, two columns) as JSON, drawn with the react-email kit of the platform; no HTML from people. Sending: a test to oneself, the number of people and why others are left out, the action `send`, a time or now. A job writes `campaign_recipients` in batches, asks `mayContact` **at the moment of each letter**, sends with a unique key per recipient; stop ends within one batch of 100. `sendTenantMail` gets `stream: 'bulk'` with its own daily limit, its own pause and its own sender domain; a paused bulk stream touches nothing else (KSAL10). A complaint about a letter of the bulk stream is a **refusal** of campaigns, not a suppression of the address: the invoices go on. A click goes through `GET /api/campaigns/c/<token>` on the portal host; its target is read from the stored letter, never from the address, so it leads nowhere else. Results: sent, delivered, returned, clicked, refused, answers, and sales won by recipients within 60 days, said to be "after", not "because of".

### 6.11 Events, audit, jobs

Events carry ids, states and days, never names, texts or amounts.

| Event | Payload |
| --- | --- |
| `unit.hold.changed` | unitId, purpose, source, `how`: `held`, `changed`, `released`, `lapsed` |
| `sale.offer.sent`, `.accepted`, `.declined`, `.closed` | offerId, saleId; accepted: acceptedOn, lineKeys |
| `sale.offer.line_removed` | saleId, lineKeys |
| `sale.reserved`, `sale.won`, `sale.lost`, `sale.undone`, `sale.delivered` | saleId, unitIds, on |
| `agreement.signed`, `.cancelled`, `.declined`, `.expired` | 5.3; signed also `previousId` |
| `signature.completed`, `.declined`, `.expired`, `.cancelled` | 5.3 |
| `customer.check.decided` | checkId, kind, state |
| `register.report.changed` | reportId, state |
| `record.merged`, `record.merge_undone` | typeId, keepId, goneId |
| `enquiry.assigned`, `enquiry.overdue` | conversationId, userId |
| `call.missed` | callId, conversationId |
| `contacts.permission.changed` | permissionId, purpose, state |
| `campaign.finished` | campaignId |

Every write has its audit row; reading a check's evidence, opening a signed file and exporting a segment have one too.

| Job | When | Twice, or killed |
| --- | --- | --- |
| `units.booking_lapse`, `sales.follow`, `sales.offer_pdf`, `sales.offer_mail`, `account.reopened`, `sales.follow_up`, `sales.offer_code`, `agreements.pdf`, `agreements.form_fill`, `signatures.remind`, `signatures.poll`, `enquiries.limit`, `registers.send`, `registers.find`, `records.merge`, `campaigns.prepare`, `campaigns.send`, `checks.run`, `sales.delivery_receipt`, `signatures.complete`, `signatures.tell`, `agreements.begin`, `agreements.on_signature`, `agreements.cancel_due`, `sales.visit_late`, `sales.visit_check`, `sales.on_invoicing`, `sales.on_records`, `sales.question_stage`, `registers.on_delivered` | at its time (`runAt`) or by the outbox | reads first, then acts; what leaves the house has a key of ours and is asked for before a second try |
| `sales.nightly` | once a night, one for every company with at least one feature of this part on, spread over 4 hours | its parts are registered with `defineNightly({ key, feature, run })` in `packages/server/src/follow/` and each runs for its own feature alone, so a company without sales has its signed files compared and its merges finished too; TSAL0 makes it; the parts run as jobs of their own under it, so that a failing one is repeated alone. It wakes what was forgotten: lapsed holds, follow rows older than an hour, open signings past their end, a sample of 50 signed files |

**Which job waits** (`account`, TBUY6, Q49.99; the check `job-account` wants the member at each). In an account that is read-only or shut a job that `waits` writes, sends and ends nothing and comes again.

| `account` | Jobs |
| --- | --- |
| `records` | `signatures.poll` (the answer of a signing service) and `signatures.complete` (everybody has signed: the paper is put together and kept); `registers.find` (did a report arrive); `sales.delivery_receipt` (goods that were handed over); the parts of `campaigns.stop` and `contacts.conversation_stop` that write a refusal down; the calls that were made (`calls.*` but `calls.rent`); `account.reopened`; everything that erases a person or deletes at its day: a stage never stops a deletion |
| `waits` | all others: `units.booking_lapse`, `sales.follow` and every follower, `sales.nightly` and its parts, `sales.on_invoicing`, `sales.on_records`, letters, PDFs, reminders, `signatures.tell`, `signatures.remind`, `agreements.*`, `enquiries.limit`, `checks.run`, `registers.send`, `registers.on_delivered`, `records.merge`, `campaigns.prepare`, `campaigns.send`, `calls.rent`, `sales.visit_*` |

### 6.12 Procedures

Class: r read, w write, a always (asks the person first), n never (section 10).

| Procedures | Feature | Right beside read | Class | Track |
| --- | --- | --- | --- | --- |
| `units.availability.list`, `.free` | `units.availability` | `state` of the unit | r, r | TSAL1 |
| `sales.get`, `.reserve`, `.reserveChange`, `.reserveRelease`, `.waitFor`, `.decide`, `.lose`, `.reopen`, `.unowned` | `sales.core` | `reserve`; `decide` | r, a, a, a, w, a, a, a, r | TSAL8 |
| `sales.handOver` | `sales.core` | `deliver` | a | TSAL8 |
| `sales.settings.get`, `.save` | `sales.core` | admin | r, a | TSAL8 |
| `sales.offers.start`, `.newVersion`, `.saveLines`, `.preview`, `.askApproval`, `.approve`, `.send`, `.withdraw`, `.answer` | `sales.offers` | update sale; `approve_discount`; `send` | w, w, w, r, w, a, a, a, a | TSAL2 |
| `sales.offers.financing` | `sales.offers` | update offer | w | TSAL2 |
| `sales.extras.forSale` | `sales.extras` | read | r | TSAL16 |
| `sales.partPayment.set`, `.read` | `sales.part_payment` | update offer, read the case | w, r | TSAL9 |
| `sales.invoicePreview`, `sales.invoice`, `sales.undoPreview`, `sales.undo`, `sales.returned`, `sales.invoiceBelowConfirm` | `sales.invoicing` | `bill`; `decide`; `approve_discount` | r, a, r, a, a, a | TSAL10 |
| `sales.offers.link`, `.followUps`, `.followUpsChange` | `sales.follow_up` | `send` | n, r, w | TSAL17 |
| `agreements.kinds`, `.get`, `.create`, `.change`, `.ready`, `.templates.list`, `.templates.get`, `.templates.save`, `.templates.publish`, `.forms.save`, `.forms.check` | `agreements.core` | create; admin or `templates` | r, r, w, w, a, r, r, w, a, a, r | TSAL3 |
| `agreements.condition.get`, `.save`, `.publish` | `agreements.conditions` | update unit | r, w, a | TSAL3 |
| `signatures.get`, `.remind`, `.cancel`, `.screen.start`, `.screen.sign`, `.paper`, `.file`, `.settings.save` | `signatures.core` | read the source; `sign_for_company` | r, w, a, n, n, a, r, a | TSAL11 |
| `agreements.sign`, `.amend`, `.cancel`, `.papers` | `agreements.signing` | `sign`; `cancel` | a, w, a, r | TSAL4 |
| `sales.delivery.needs`, `.plan`, `.deliver`, `.receipt` | `sales.delivery` | `deliver`; `override` | r, w, a, a | TSAL5 |
| `sales.visits.free`, `.plan`, `.out`, `.back`, `.cancel` | `sales.visits` | create visit | r, w, a, w, w | TSAL12 |
| `sales.checks.list`, `.ask`, `.evidence`, `.decide`, `.rules.save` | `sales.checks` | `review`; admin | r, a, n, a, a | TSAL13 |
| `sales.register.list`, `.prepare`, `.send`, `.byHand` | `sales.register` | `report` | r, w, a, w | TSAL14 |
| `records.merge.proposals`, `.preview`, `.start`, `.undo`, `.notSame`, `.of` | `records.merge` | `merge` on the type; `.of`: read the survivor | r, r, a, a, w, r | TSAL6 |
| `enquiries.rules.list`, `.save`, `.try`, `enquiries.board` | `inbox.sharing` | admin; the branch's inbox | r, a, r, r | TSAL18 |
| `calls.numbers.list`, `.rent`, `.set`, `.end`, `calls.list` | `inbox.calls` | the setting `renters`, or admin | r, a, a, a, r | TSAL19 |
| `enquiries.marketplaces.list`, `.save` | `inbox.marketplaces` | admin | r, a | TSAL20 |
| `contacts.permissions.of`, `.set`, `contacts.settings.save`, `.workflows` | `contacts.permission` | update the record; admin | r, a, a, r | TSAL15 |
| `campaigns.segments.list`, `.count`, `.save`, `campaigns.save`, `.preview`, `.test`, `.send`, `.stop`, `.results` | `campaigns.core` | `send` | r, r, w, w, r, w, a, a, r | TSAL7 |

110 procedures for tenants, none for staff but the suppliers' switches of TIP7 and the member `stream` on `emailOps.paused`, `.pause` and `.resume` for the bulk stream. Routes without a session: the links of part 50 with the actions `sales.offer` and `signatures.sign`; `/api/contacts/stop/<token>` and `/api/campaigns/c/<token>` (6.10); the hooks `/api/hooks/signatures/<provider>` and `/api/hooks/calls/<provider>` on the company's own host, which gives the company as for the hooks of today (`packages/server/src/middleware/route-limiter.ts`, `keyByHost`). A hook is signed, checked over the raw body before anything is read, counted, and answered the same for an unknown company.

## 7. Who may do what

Rights are the platform's: rules of roles per type and field, named actions, `tags: hidden`. No code of ours hides a field.

| Type or area | Reading follows | Changing | Named actions |
| --- | --- | --- | --- |
| Sale | the role's rule (own, branch, all) | the same | `reserve`, `decide`, `deliver`, `override`, `bill` |
| Offer, line | `via` the sale | only by procedure; a draft by who may update the sale | `send`, `approve_discount` |
| Extra | the role | admins of the module | |
| Agreement | the role's rule **and** its source, when it has one: who may not read the sale does not read its agreement | by procedure | `sign`, `cancel`, `approve_terms`, `templates` |
| Signing | who may read the source | | `sign_for_company` |
| Signed files | who may read the agreement or the source | nobody | |
| Handover; trial | `via` the sale; a trial by its host or its branch, which it takes from its sale | the same | `deliver`, `override` |
| Customer check | `open` or `passed`: who may read the customer. The true state, result, reason, evidence: `review` | by procedure | `review` |
| Register report | who may read the unit and the sale | by procedure | `report` |
| Merge | both records whole | | `merge` |
| Enquiries | the inbox's own rights; the counter of a rule only for admins | | |
| Numbers | the branch | who is named in the setting `renters` | |
| Consent | who may read the record | who may update it | |
| Campaign | the module's roles | the same | `send` |

- Cost, margin, share, extras' margin: tag `unit_cost`, on sale, offer, line and extra. They are not in search, not in a sort or a filter of a caller to whom they are hidden, not in an export, a version, an error, an event, a PDF, a link or an answer of the assistant.
- `modules/sales` gives three starting roles (`for: admins | choose`): seller, sales leader, delivery. None for the portal: TSHO4 makes it.
- A link acts with the rights of its maker as they are at the moment (part 50): who has lost the right to the sale has lost the link.
- A job acts as the system with the ids it finds by itself; a scheduled sending acts as the person who pressed *send* and stops when that person is gone or has lost `send`.
- Staff see none of it outside the recorded support access.

**What the independent review looks at most:** the unit's lock and the exceptions of 4.1; every way to read a margin; links and webhooks without a session; the merge (it touches every table); the guard on files; the bulk stream of mail.

## 8. Scale and reliability

For 5,000 companies, the largest with 2 million sales, 100,000 units and 200 sellers.

- **Ordinary pages cost nothing.** With the features off no query, no panel and no job is added (KSAL12). With them on, a list of units asks `availabilityOf` once for its page, not per row.
- **No clock per company** but the nightly job. Everything else has its time in a job or comes from an event.
- **Killed anywhere, run twice.** One change per act; everything outside our house (a letter, a signing, a report, a number) is remembered before it is tried and asked for by our key before a second try. KSAL4 stops each act after every write.
- **A supplier that is down** does not hold up a page: calls run in jobs with 10 seconds, five errors in a row pause that supplier for 5 minutes for all, and the page says "waiting for <supplier>" with the way by hand.
- **Big companies.** Every list is by index and in pages by id (orders 448 and 460: not by a time alone). The merge and the campaign work in batches and give way to other work. A company's campaign sends in slices of 4 seconds, one at a time, at most 5 letters a second, so that other mail and other companies go in between.
- **Many at once.** Two hundred sellers on one unit wait for one lock of a few milliseconds; KSAL2 measures it.

## 9. Off, for one company or for all

| Switched off | What stops | What goes on, always |
| --- | --- | --- |
| A feature for a company | its pages, panels, procedures, new links and letters | data stays; signed files can still be opened and downloaded by who may; a hold can still be released; a sale that is won can still be handed over and undone by the functions of other modules or by hand on the unit's page, and the follower takes that over when the key is on again; refusals are still obeyed; the stop page still works |
| A module for all (`defineModuleStop`, TBUY6: `sales`, `agreements`, `signatures`, `campaigns`, `calls`, `enquiries`) | the same for everybody, within 10 seconds (part 49, 4.6); jobs leave the work undone and come again | the same list; a customer's signature that arrives by webhook is kept |
| A supplier | new requests to it | by hand; open requests are still read |

On again: followers and jobs look at the world and do what is missing. Nothing is lost and nothing is done twice.

**An account that does not pay** (read-only or shut; one rule for all parts). People are refused already; our jobs ask the same stage: they write, send and end nothing and take it up when the account is open again. Only what has already happened outside is written down (a payment, a bank's or a signing service's answer). A yes or a signature by link is refused with a kind sentence, the same link works afterwards, and every time limit is prolonged by the time the account was closed (TSAL0, Q52.022 to Q52.024). Exceptions, each with its reason: part 56 gives a buyer his money back, and ends the offers of a shut account on the market, because others would be bound to somebody who cannot answer.

## 10. What the assistant may do

Rows in `packages/server/src/assistant/rules/sales.ts` and its neighbours; classes in 6.12. It may prepare: an offer, an agreement's draft, a segment, a rule. It **always asks** before what a customer sees, what binds, what frees or takes a unit, what costs money. It **never** makes a link, signs, holds the tablet's signing page, or reads evidence of a check. It never says a cost or margin to who does not see it, because it reads through the same store. Text that comes from a customer (an answer, a question, a letter from a marketplace) is data and starts nothing.

## 11. What an industry pack may give

| Section | Holds |
| --- | --- |
| `sales` | `lossReasons`, `channels`, `categories`, `deliveryNeeds` with must or may, `deliveryChecklist` (key of a TPREP1 template), `papers`, `conditionForms` by class and country, `registers` `{ key, countries, classes, facts }`, `trialNeedsLicence` by class, `visitMinutes` |
| `agreements` | starting templates per kind and language, always marked "have this checked by your lawyer"; `startingAmount()` and links only by the helpers of part 48, D11 |

Neutral values exist for all: loss reasons are price, bought elsewhere, not needed any more, no answer, other.

## 12. Limits

| What | Limit |
| --- | --- |
| Units in a sale; lines in an offer; versions of an offer; open offers of a sale | 50; 200; 50; 1 |
| Live uses of a unit; units a question of availability | 200; 200 |
| Clauses of a template; length of an agreement; branches deep | 200; 60 pages; 6 |
| Signers; size of a file to sign | 10; 25 MB |
| Extras offered at once; extras in all | 200; 5,000 |
| Rules for enquiries; people in a rule | 50; 100 |
| Links moved by a merge | 1,000,000; above it `too_large`, staff |
| History parts in a segment; people in a campaign | 5; 100,000, and `email.bulkPerDay` of the plan |
| Numbers of a company | 20, a plan's limit |

## 13. Attacks designed against

Each has a case in K1, K2 or the suite of its track.

| # | Attack | What stops it |
| --- | --- | --- |
| 1 | Ids of another company in every input of 110 procedures | `getTenantDb`, the store; K1 |
| 2 | Two buyers in the same second; a buyer against a rental, a loan, a job | lock of the unit, 4.1; KSAL1, KSAL2 |
| 3 | An old lapse job frees the unit of the next buyer | `settleUnitState` reads the rows; KSAL2 |
| 4 | A seller reads the margin from totals, `amount`, a sort, a filter, an export, the text of an approval, a merge, a segment | tag, D14, `amount` of 4.2; KSAL5 |
| 5 | A seller above the limit splits the discount over versions or lines, or empties `asked_price` | from the asked price of the unit or product, sum and line; for a unit the highest of 30 days, unless who may approve lowered it |
| 6 | A sent offer is changed under the customer's eyes | trigger; the answer names the version |
| 7 | An old link answers a replaced version | `offer_replaced`; the link stays and only says that there is a newer one |
| 8 | A forwarded link is signed, or an offer accepted, by another person; the code is guessed over days | code to the address the link was made for, for signing and for a yes; 15 wrong ones lock it until a person sends a new link; the evidence shows what is known, and no more is promised |
| 9 | The file is exchanged between showing and signing | the hash shown is the hash signed; `file_changed` |
| 10 | A signed file is changed or deleted by a person, a sweep, an erasure or staff | trigger, `held`; KSAL6 |
| 11 | A false or repeated webhook of a signing or telephone supplier | signature over the raw body, our reference, `find` before it counts; KSAL14 |
| 12 | A line billed twice, by two people, or by us and a person | unique index, sale's lock; KSAL4 |
| 13 | A credit frees a unit that is sold | D8 |
| 14 | A gate gone round: won by signature instead of by hand, delivered from the unit's page, billed by a combined invoice | gates stand in the functions, `sale_has_owner`; KSAL15 |
| 15 | The seller decides the check of the own sale | `four_eyes` |
| 16 | The customer learns of a suspicion | D23; the link and the portal have no word of a check |
| 17 | Merging to read a hidden record, or to pull documents into a portal | both whole; `expandMerged` not in rules; `portal_account` |
| 18 | Merging two records of two companies | the pair is read in one tenant's store |
| 19 | Letters to who refused: through import, merge, a new record, a second address of the same person | hash of the address; the merge joins refusals: refused wins |
| 20 | A template that carries code or reads what the author may not see | closed facts, `values_hidden`, no HTML |
| 21 | A PDF form with a script, a bomb, or a link to the inside of the network | refused kinds, limits, the worker without network |
| 22 | Extras or conditions as code in JSON filters | closed fields, parsed by zod |
| 23 | Renting numbers without end | named people, limit, plan |
| 24 | A letter in the form of a marketplace invents enquiries | sender's domain checked as the inbox does, form known, counted per sender |
| 25 | A campaign used to send to strangers | recipients are records with a basis; bulk stream with its own pause |
| 26 | A yes from before a restore applied to other terms | the hash of the terms (4.6) |
| 27 | A purchase cut into small sales to stay below a check; a reservation made longer without end | the sales of 30 days are added up under a lock on the buyer; counted from the first reservation |
| 28 | The customer exchanged after the yes for one whose check has passed | `sale_decided` from the yes on |

## 14. KPIs and feature keys

`tools/kpi/sales.mjs`, run with `node tools/kpi/sales.mjs --only <KPI> --gate`. Each gate has a planted fault it must find.

| KPI | Target | Track |
| --- | --- | --- |
| KSAL1 | 500 rounds of 8 callers with random purposes and times on 5 units: 0 pairs of live uses that clash by a second, slow calculation | TSAL1 |
| KSAL2 | 500 rounds of 8 buyers for one unit while an old reservation lapses, and 200 with two units in different order: exactly one holder, 0 deadlocks; its unit is `reserved` or `sold` at the end; the 95th of 100 waits at most 1 s | TSAL8 |
| KSAL3 | 10,000 offers made at random (rates, discounts, prices typed with tax, tax on the margin, 5 currencies): 0 minor units of difference to the invoice | TSAL2, TSAL10 |
| KSAL4 | every act of this part stopped after each write and started again: all or nothing at once, whole after the next run, 0 things done twice outside | every track |
| KSAL5 | cost, margin and approval for callers without the right: 0 values in 14 ways out (list, sort, filter, search, export, history, error, event, log, PDF, link, assistant, panel, total) | TSAL8, TSAL2, TSAL16, TSAL10 |
| KSAL6 | 12 ways to change or delete a signed file: 0 succeed; 1,000 files equal to their hash, also after a restore | TSAL11, TSAL4 |
| KSAL7 | 1,000 offers with answers, versions and losses at random moments: 0 reminders after the end, no chance forgotten | TSAL17 |
| KSAL8 | merge with 100,000 links in at most 10 minutes; 0 links left at the merged record; undo gives back every link not touched since | TSAL6 |
| KSAL9 | 1,000 enquiries at once, 10 people: one owner each, difference between people at most 1; 0 limits missed by more than 90 s | TSAL18 |
| KSAL10 | campaign of 10,000 stopped 10 times: 0 people twice, 0 who refused in between, 0 inside the interval; the other mail goes on while the bulk stream is paused | TSAL7, TSAL15 |
| KSAL11 | in one company with 2,000,000 sales and 100,000 units: list of sales, page of a sale, `availabilityOf` for 200 units: 95 of 100 within 300, 400 and 60 ms | TSAL1, TSAL8 |
| KSAL16 | the nightly job over 5,000 companies, 500 of them with the module: ended within its 4 hours with the workers of today, no company longer than 60 s; the same night twice changes nothing | TSAL8 |
| KSAL17 | a feature off for one company, a module off for all: within 60 s no page, letter or new link of it; what section 9 promises still works; on again: nothing lost, nothing twice | TSAL8, TSAL11, TSAL7 |
| KSAL12 | queries of the home page, a list and a unit's page with our features off: the same number as before | TSAL1, TSAL8 |
| KSAL13 | 0 marked values of an erased person in 14 tables and in files, also after a restore | every track with a table of 4.5 |
| KSAL14 | each webhook 5 times, in any order and one forged: one effect, the forged one none | TSAL11, TSAL19, TSAL20 |
| KSAL15 | every door to won, invoice and handover with an open check: 0 pass | TSAL13, TSAL5 |

The acceptance suite is full (order 461). A track that needs a new entry says so to the chain session before its measuring step; until there is room the KPI runs in the track's own gate and its closing step.

**Feature keys**, all off: `units.availability`, `sales.core`, `sales.offers`, `sales.extras`, `sales.part_payment`, `sales.invoicing`, `sales.follow_up`, `sales.delivery`, `sales.visits`, `sales.checks`, `sales.register`, `agreements.core`, `agreements.conditions`, `agreements.signing`, `signatures.core`, `records.merge`, `inbox.sharing`, `inbox.calls`, `inbox.marketplaces`, `contacts.permission`, `campaigns.core`. The functions of 5.3 work for other modules whether our keys are on or not, as far as they protect something: `holdUnit`, `releaseUnit`, `mayContact`.

## 15. Tracks

| Track | What | Needs | Steps |
| --- | --- | --- | --- |
| TSAL0 | The ground: package, followers, night, erasers, redactions, after a restore, made files, measuring | TUI01 | 5 |
| TSAL1 | One availability of a unit | TSAL0, TIP2, TIP14 | 9 |
| TSAL8 | The sale, its reservation, won, lost, handed over | TSAL1, TIP3, TIP8, TIP14, TUI01 | 16 |
| TSAL2 | Offers with versions, discounts, financing, margin | TSAL8, T15I | 19 |
| TSAL16 | Extras that fit | TSAL2 | 9 |
| TSAL9 | A thing in part payment | TSAL2, TBUY3 | 7 |
| TSAL10 | Invoice, credit, calling off | TSAL2, T15Q, TFIN13 | 13 |
| TSAL17 | Following up offers by link | TSAL2, TSAL11 | 11 |
| TSAL3 | Agreements, templates, forms, condition sheets | TSAL0, TIP2, TIP14 | 14 |
| TSAL11 | Signing of any file, and its archive | TSAL0, TPREP4 | 14 |
| TSAL4 | Agreements signed, amended, cancelled | TSAL3, TSAL11 | 13 |
| TSAL5 | Handover with needs and receipt | TSAL8, TSAL11, TPREP1 | 12 |
| TSAL12 | Trials and viewings | TSAL8, TSAL4 | 13 |
| TSAL13 | Customer checks | TSAL8 | 13 |
| TSAL14 | Reports to a register | TSAL5, TIP7 | 9 |
| TSAL6 | Merging two records | TSAL0 | 12 |
| TSAL18 | Sharing out enquiries | TSAL0 | 10 |
| TSAL19 | Numbers and calls | TSAL0 | 10 |
| TSAL20 | Enquiries from marketplaces | TSAL0, TLST6 | 8 |
| TSAL15 | Consent, refusal, interval | TSAL0 | 10 |
| TSAL7 | Campaigns | TSAL15, TIP2 | 15 |

242 steps. **TSAL0 comes first and is small**: what several tracks would each have made "if it is not there" stands in one place, so that afterwards six tracks run side by side without a shared file: `TSAL6`, `TSAL15`, `TSAL18`, `TSAL19`, and `TSAL1` and `TSAL11` as soon as part 48 and TPREP4 are there. `TSAL3` and `TSAL7` need `TIP2` for typed tables with system columns (T15D) and its functions for rows of the system, not for units; `TSAL7` starts early on the reviewed commit of TIP2S01 (A48-52-5). `TSAL2` is the bottleneck: it does not wait for `TFIN1`, whose port `TSAL10` connects when TSAL2 was there first. The longest chain is TSAL0 → TSAL1 → TSAL8 → TSAL2 → TSAL10. **Last**, because they give a company nothing until the owner has done 52-2 and 52-4, TLST6 is there or D12 is answered: `TSAL14`, `TSAL19`, `TSAL20` and the step TSAL3S08. A panel or a call of a track that is not in `main` yet goes through a port with a stand-in, and the later of the two connects it: `TFIN1`, `TFIN5`, `TFIN6`, `TBUY4`, `TBUY6`, `TLST4`, `TADI`, `T12I`, `T17I`.

## 16. Screens

Each is built in its track with the parts of `autobuild/designs/vanyre/`. For all: the states loading, empty, error, locked by the plan, no right and "not connected"; `can` from the server; from 360 points and on a desk; both directions of text; keyboard and screen reader; texts in the catalog; a component test for each state and one browser flow a screen. "Route" of a page of a module is the page the module brings; Settings are routes of the shell.

| # | Screen | Track | Where and what | Phone | Special states |
| --- | --- | --- | --- | --- | --- |
| 1 | Availability of a unit | TSAL1 | panel on the unit: a line of time with uses, next free day | list by day | a use one may not read: "taken, <times>"; overdue |
| 2 | Sales | TSAL8 | page `sales`: list and board by what is next (`LeadsDesktop`, `BlockBoard`), filters own, branch, waiting | cards (`LeadsMobile`) | units without a sale (6.2) |
| 2a | Settings of sales | TSAL8 | route `/settings/sales`: when a sale is won, how long a reservation lasts; each later track adds its section (discounts, follow-up, handover, trials, checks, registers) in its own step for screens | read only | |
| 3 | Sale | TSAL8 | detail (`BlockDetail`): customer, units, offers, papers, invoices, what is next; comments, files, history and linked records of the platform (a task of the template `crm` is linked there); `module_panels`; reserve, won, lost, handed over | one column, next act at the bottom | taken by another; reservation ending; something waits; being called off |
| 4 | Offer | TSAL2 | editor of lines (`BlockForm`) with totals beside it, discount, financing, panels; versions; send | lines one by one | above the limit; asked for approval; price not reachable; replaced |
| 5 | Approvals | TSAL2 | list on the page `sales` | same | margin only with the right |
| 6 | Extras | TSAL16 | sheet "add an extra" on the offer; list of extras with what they fit | full sheet | none fits, with the reason |
| 7 | Part payment | TSAL9 | panel on the offer | same | terms changed; loan larger than value |
| 8 | Invoice and calling off | TSAL10 | card on the sale; a dialog that lists what will happen | full sheet | credited in full: called off or again? |
| 9 | Follow-up | TSAL17 | line of what happened on the offer; list "offers to look after" | same | link ended; mail returned |
| 10 | The customer's offer | TSAL17 | page `/a` without sign-in: file, yes with the code from the mail, no, question | made for the phone first | no longer free; ended; replaced by a newer one; code wrong; locked |
| 11 | Agreement | TSAL3 | make from a sale or free: what is missing, clauses with "differs", preview | steps | a value one may not see; no template in this language |
| 12 | Templates | TSAL3 | Settings: group and branch side by side, clauses, conditions, test with a sale | read only | your change has no place any more |
| 13 | PDF form | TSAL3 | Settings: fields of the file beside facts | read only | form not supported, with the reason |
| 14 | Condition sheet | TSAL3 | panel on the unit | steps | replaced |
| 15 | Signing | TSAL11 | panel of a source: who, how, where it stands; paper; remind; stop | same | supplier not connected; too late |
| 16 | The signer's page | TSAL11 | page `/a`: file, code, name, drawing | phone first | code wrong; someone else is first; ended |
| 17 | Signing on the seller's tablet | TSAL11 | full page, locked | tablet | connection lost: nothing is signed, said plainly |
| 18 | Papers of a sale | TSAL4 | panel: agreements in force and before, signed files, amend, cancel | list | file changed: warning to admins |
| 19 | Handover | TSAL5 | needs with links, list to tick, receipt, done; list of planned handovers (`BlockCalendar`) | made for the phone | an open need; not arrived; gone past with a reason |
| 20 | Trials and viewings | TSAL12 | page with days (`BlockCalendar`), plan, out, back | today's list | taken; agreement not signed; overdue |
| 21 | Checks | TSAL13 | panel on sale and customer; list for reviewers | list | for sellers only "waits for" and "passed" |
| 22 | Register | TSAL14 | panel on sale and unit | same | unclear; by hand |
| 23 | Merge | TSAL6 | side by side, choose per field, what moves; "possible doubles" | read only, with the reason | running; portal login; undo until |
| 24 | Sharing out | TSAL18 | Settings: rules in order, try with an example; board of who has what | rules read only | nobody there |
| 25 | Numbers and calls | TSAL19 | Settings: numbers; calls in the conversation | same | not connected; resting until |
| 26 | Marketplaces | TSAL20 | Settings: which are on, last enquiry | same | form unknown |
| 27 | Consent | TSAL15 | panel on the customer; Settings: purposes, interval | same | refused by address |
| 28 | The stop page | TSAL15 | `/api/contacts/stop/<token>`: one button, purposes below | phone first | already stopped |
| 29 | Campaigns | TSAL7 | page `campaigns`: list, segment, editor (`BlockForm`), send, results | read, test and stop; editing on a desk | bulk mail paused; sender domain missing |

Keyboard: every drag has buttons "up" and "down" or "move to". Screen reader: a line of time is also a table; a drawing for a signature always has the typed name beside it; a change of total is announced once, not at every key.

## 17. What people using the app notice

Nothing until a feature is on. With `sales.core` on, the unit's page no longer lets a person set `reserved` or `sold`: a button leads to the sale. `quote` of the template `crm` and the deal stay. A merge changes what two records show: it says so before. The stream of mail for campaigns changes nothing for the letters of today.

## 18. For the owner, and stand-ins

**Questions** C52-1 to C52-6 are in `docs/OPEN_QUESTIONS.md`, each with a default that is built until it is answered: when a sale is won (at the customer's yes); which countries' agreements and registers first (none named, all neutral); the basis for letters (own customers may be written to where the law allows it, with a way to stop; who only asked needs a consent); how long signed papers are kept (10 years after the end); whether copies of identity papers may be kept (no); whether a separate sender domain for campaigns is wanted (yes, a subdomain).

**Stand-ins**, each a real adapter with a test that both must pass: signing service, telephone numbers, credit and company check, identity check, register, marketplace enquiries. Each says "not connected" on the screen and has a way by hand. The lines for `docs/HUMAN_TODO.md` are 52-1 to 52-7.

## 19. Tests

`packages/sales/test` (pure: overlap against a slow calculation, prices with tax, resolution of clauses, rules), `packages/server/test/{availability,sales,agreements,signatures,customers,enquiries,calls,contacts,campaigns,registers}/`, `packages/server/test/isolation/part-52-*.test.ts`, `packages/permissions/test/matrix/part-52-*.test.ts`, `packages/db/test/part-52-*.test.ts` for triggers and restore, `e2e/sales-*.spec.ts` at most 60 seconds a track. Each track adds its K1 and K2 cases in the step of the procedure and measures K1 before and after. The proof of the part, once all are in: `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, `node tools/kpi/sales.mjs --gate`, and `packages/server/test/sales/journey.test.ts`: enquiry → sale → offer → yes by link → agreement → signed → invoice → payment → handover → called off → unit back, for the boat yard; and the same without a unit for the installer.

## 20. Frozen clauses

| File | Clause | Change | Track |
| --- | --- | --- | --- |
| `docs/contracts/records.md`, filters | a filter on a reference compares ids | "…and the ids of records merged into it, for the operators `eq` and `in` in a query of a person; never in a rule of a role" | TSAL6 |
| `docs/contracts/records.md` 6.10 | "There is no restore." | "There is no restore, except taking back a merge of two records within 30 days. When a merge deletes the other record, a link that is written down as staying does not block it and no rule of deletion runs." | TSAL6 |

Each with the reason in `docs/DECISIONS.md` and an independent review. Each area with a `system.ts` also adds its line to the list of who may import `@erp/records/system` (`docs/contracts/permissions.md` 6.1 and `system-importers.allow.json`), as every part does. All others need none.

## 21. Corrections

- `autobuild/tracks/part-52.json`: twenty-one tracks for seven; the needs above. `TSAL2` does not need `TBUY3`, nor `T20D` (a link is part 50's); `TSAL3` does not need `TPREP1`; `TSAL6` does not need `TINB4`, `TLST6` (only `TSAL20` does); `TIMPD1` is in `main`.
- The inventory names `TSAL4` for 10.05 to 10.08: 10.05 to 10.07 are `TSAL11`, 10.08 is `TSAL4`. 02.02 and 08.05: `TSAL18`, `TSAL20`. 02.03: `TSAL19`. 09.02: `TSAL12`. 09.07: `TSAL13`. 09.08: `TSAL5`. 09.09: `TSAL14`. 09.04, 22.05: `TSAL16`. 09.05: `TSAL17`. 09.06: `TSAL8` on `TSAL1`.
- Part 53, line 463, and part 54, `TWRK11S01`: see 5.4.
- `TBUY2` speaks of price rules and lists for selling in part 52. No row of the inventory asks for them; they are not planned here.

## 22. Not built

Recording of calls. Opening counts by default. Several open offers side by side. An answer per line. A minimum margin told to a seller. Automatic undo at a credit note. Automatic posting of a credit. Merging posted documents. A qualified signature of our own. Automatic reports to a register. Text messages in campaigns (e-mail only; the consent already knows the channels). Price rules for selling. **A sale and an offer stand beside `deal` and `quote` of the template `crm` and do not extend them** (D4, C52-7), although the owner's list says "extended": a module must work without that template, and no code may know a deal. Filling in an uploaded PDF form is designed, but says "not connected" until D12 is answered, and TSAL3S08 may find that no library with a licence we can use does it well.
