# Design of part 55: rental and storage

Design of 23 December 2026, repaired after its review and the check of the repairs (`docs/design/part-55-review.md`), with its screens (the owner's order 79), fitted to part 48 on 24 December 2026 and to parts 52 and 56 on 25 December 2026. What the owner asked: `docs/REQUIREMENTS.md` section 24 (also 1, 4, 6, 7, 8, 12, 23). Source of the
features: `docs/research/dealership/inventory.md`, rows B 15.01 to 15.08 and 16.02 to 16.08. Home: chain C. Numbers: migrations 5500
to 5599, requirements `Q55.<n>`, measurements `KRS<n>`, tracks `TRNT<n>`. A track session reads `CLAUDE.md`, its own
`autobuild/specs/<track>/SPEC.md` and only the sections of this file its spec names.

## In plain language

- A company rents out a unit: who takes it, from when to when, at which price, with how much use included. What was signed stays as
  it was signed, whatever the company changes in its standard terms later.
- Anything that repeats (rent, a season of storage, a service contract) is billed by one engine: **one draft invoice per agreement and
  period; the database refuses a second one**. A person posts the drafts.
- At handover and return the state is recorded with photos, also by the customer's phone through a link for that rental only. The final
  bill is calculated from what was signed and recorded.
- A company keeps goods of its customers beside its own. Every set has an owner, measured pieces, a place, a label to scan and a history.
  A customer's goods can never be sold or valued as own stock.
- Two stored sets change places in one step that happens completely or not at all.
- The engine and the passing on of costs work for a company that has no units at all.

Words. A *unit* is one identifiable thing (part 48), a *holding* the period in which somebody owned it, a *module* a pinned layer with record types, roles and pages, a *panel* a block of ours on the page of another module. An *agreement* is what a customer signed. A *billing agreement* is the engine's
own record of what is billed by period. A *period* is a stretch of days billed at once. A *charge* is one amount that waits for the next
draft. A *set* is what a customer brings in to store; it has one or more *pieces*. A *place* is where a set stands. A *port* is one file
of ours that holds every call to a neighbour, with a stand-in for tests. An *exclusive end*: every range here is `from` up to but not
including `to`, so a period of March is `2027-03-01` to `2027-04-01`; people are shown the last day.

## 1. What this delivers, and what stays out

| Track | Delivers | Needs | Steps | Numbers | Requirements |
| --- | --- | --- | ---: | --- | --- |
| TRNT2 | The billing engine, neutral, and the signed terms: periods, proration, one draft per period, changes, charges; its screens and the module `billing` | TFIN13, TBUY6, TIP1, TIP8, TIP14 | 20 | 5500 to 5514 | Q55.1 to Q55.29 |
| TRNT1 | Rental agreements: people, terms, price, booking, signing, start, extension, exchange of the unit, return; its screens and the module `rental` | TSAL1, TSAL4, TRNT2, TIP1, TIP2, TIP8, TIP14 | 16 | 5515 to 5529 | Q55.30 to Q55.49 |
| TRNT6 | Costs of supplier bills passed on to a customer; its screen | TRNT2, T17I, TIP8, TIP14 | 9 | 5530 to 5539 | Q55.50 to Q55.59 |
| TRNT3 | State at handover and return, the customer's page, damage, final bill, deposit; its screens | TRNT1, TPREP1, TPREP4, TFIN6, TIP2, TIP8 | 17 | 5540 to 5554 | Q55.60 to Q55.79 |
| TRNT4 | Stored goods, pieces, measurements, places, labels, codes, counting: the logic and the module `storage` | TSAL1, T16C, TBUY6, TIP1, TIP2, TIP3, TIP8, TIP9 | 14 | 5555 to 5569 | Q55.80 to Q55.104 |
| TRNT7 | The screens of TRNT4: set, intake, places, scanning by camera, counting | TRNT4, TIP8, TIP10, TIP14 | 9 | none | Q55.125 to Q55.134 |
| TRNT5 | Storage agreements per season, exchange in one step, goods that fit a unit; its screens | TRNT2, TRNT4, TWRK1, TSAL2, TSAL4, TIP1, TIP2, TIP3, TIP8, TIP9, TIP10, TIP14 | 16 | 5570 to 5584 | Q55.105 to Q55.124 |

5585 to 5599 stay free. **The engine is its own track** (TRNT2): it needs no unit, no agreement of part 52 and no
supplier bill; of part 48 only its two screens use something: a module for the page, a panel on the customer's page. TFIN13 (part 53: what other modules do to invoices inside their own change; it brings T15Q and T15I) and TBUY6 (part 49: the stop for all) are small tracks that several parts share. Costs passed on became TRNT6 for the same reason.

Out: posting or sending invoices by itself (a person posts; T15W's workflow step can later); saved cards and direct debit; an online
rental shop or booking by the customer (part 56); planning of a whole fleet; telling a unit's position; splitting one supplier line over
several customers; rent that follows a price index by itself (a change of price is entered); selling goods a customer never fetches (law
differs per country); amounts of a product per place (a product has one usual place).

### What exists and is used

| Need | Used | Where |
| --- | --- | --- |
| Records, rules, hidden fields, history, search | the record store | `packages/records` |
| Typed tables with columns only the system writes; several rows in one transaction | `insertSystemRows`, `writeSystemColumns`, `lockDocument`, `readChildren`, `documentStatus`, registry `typed-tables` | T15D (branch `final-build-t15d`, step T15DS05; `documentStatus` is on the branch) |
| Draft invoice, credit note, tax, posting, payments | types `invoice`, `invoice_line`; `postInvoice`, `creditInvoice` | T15I (branch) |
| A draft made inside our change | `createDraftInChange` | T15Q (planned) |
| A credit inside our change; being told when drafts are combined; a check at posting | `creditInvoiceInChange`, `defineDraftSource`, `definePostingExtension` | TFIN13 (part 53) |
| Jobs, schedules, slices | `defineJob`, `defineSchedule`, `{ again }` | `@erp/jobs` |
| Supplier bills | `purchase_invoice`, `purchase_invoice_line` | T17I (planned) |
| Codes and labels | `barcodeSvg`, blocks of `packages/print/src/blocks` | main |
| The unit, modules, sections and words of a pack, panels, the code reader | section 11 | part 48 |
| Counting products | move kind `count`, `inventory.moves.fillCount` | T16C (planned) |

New packages, pure as `packages/stock` (no I/O, no clock, no workspace import): `@erp/recurring` (periods, proration, bill of a period),
`@erp/rental` (rent, usage, delay, damage, statement), `@erp/storage` (measurements, fit, label data). Looked at and not taken: `rrule`
(BSD-3-Clause) skips a month that has no 31st, where a bill must fall on its last day; `date-fns` and `temporal-polyfill` (both MIT)
are sound, but four functions on whole days are enough, and a pure package here imports nothing.

## 2. Decisions

**D1. The engine's tables are module tables, not record types.** A billing agreement always belongs to a **source record** (a rental, a
storage agreement, or any record of the tenant, in the simplest case the customer's own record). Its rows are keyed by tenant, type and
record id, and an answer holds a row only after the caller's store found the source record (`getMany`), as `CLAUDE.md` asks for data beside
records. *Reason:* it needs a key per period, a pointer that only moves forward and row locks, and must work in a company without units and
without any module. *Rejected:* record types: a role could be given the right to write periods.

**D2. One draft per agreement and period is held by the database.** `tenant.recurring_periods` has the key `(tenant_id, agreement_id,
period_from)`. The agreement row holds `next_from`, the first day not yet billed. A trigger on inserting a period accepts only
`period_from = next_from` and moves `next_from` to `period_to` in the same statement; nothing else may move it. So periods never overlap,
never have a hole, and cannot be made twice by two workers, a repeated job or a person pressing twice. The period row, the draft invoice, its
lines and the charges it takes are **one transaction**. *Rejected:* an exclusion constraint on date ranges (it needs the extension
`btree_gist`, which no migration uses, and it does not forbid a hole); a command id made from the period (forgotten after 14 days).

**D3. What a billing agreement says.** Customer, legal entity, currency, a period rule, billed in advance or afterwards (`timing`), days
ahead (`lead_days`), first day, optional end, and lines. A line has a description, quantity, amount in minor units, what the amount is for (`per`:
`period`, `day`, `once`), whether a part of a period is prorated (`proration`: `days`, `none`), a tax code of the country pack or none
(then T15I's default holds; a rate is never typed), an optional product (it carries the revenue account), and the days it holds for.

**D4. Period rules.** All are dates in the legal entity's time zone; no clock time takes part.

| Rule | Period | Full length for proration |
| --- | --- | --- |
| `{ kind: 'days', count }` | every `count` days from the first day (1 = daily, 7 = weekly, 30) | `count` |
| `{ kind: 'calendar_month', every }` | from the 1st; `every` 3 = calendar quarter; the first one starts at the agreement's first day | the days of the whole month or quarter |
| `{ kind: 'same_date', every }` | the same date each month; `every` 12 = a year | the days from that date to the next |
| `{ kind: 'season', starts: ['04-15','10-15'] }` | from one yearly date to the next; one entry = a fixed year. 29 February is refused | the days of the whole season |
| `{ kind: 'whole' }` | the whole agreement at once; needs an end; an extension is a second period | the period itself |

The k-th date of `same_date` is always counted from the **first day of the agreement**, never from the period before: 31 January, 28 February,
31 March, 30 April. *Rejected:* counting on from the last date (after February it would stay on the 28th for ever).

**D5. Proration and rounding.** The **unit price** is prorated and rounded once, half away from zero: `amount × days covered / full days`. The line's net is quantity × that price, as T15I
computes it, and the engine keeps exactly this net. Seven places at 45.00 for 15 of 31 days: 21.77 × 7 = 152.39, not 152.42. A line `per: 'day'` has the quantity `days × quantity` and its own price. A line without proration (`none`) is billed in full in
every period in which it holds for at least one day; replacing it is allowed only at a period's start or at the agreement's end (`not_at_period_start`). So a rent by cover keeps its prices to its end (D14).

**D6. A draft is never touched again, and there is one rule for every correction,** per period and tax code (with its kind of supply): *bring what stands to what the period should cost, and leave alone what a person gave away or kept back.*

- **Stands**: the period's lines and adjustments with the amounts they have on **live** invoices now, less every credit note on them, ours and people's. An invoice is live while it exists and was not credited in full by people's credit notes alone. An adjustment that waits, or whose draft was deleted, does not stand: it is waived (`replaced`) before anything is worked out, in all three uses.
- **Should**: the period with the lines of today; at an earlier end the used part, by days or as **the caller says** (`Used`; a rent by cover does not follow the days, D14). If a person changed the price on the period's own line, "should" changes in the same ratio (E6).
- **Given**: credits a person made on these lines on invoices that are still live, adjustments a person waived or lowered. An invoice that people alone credited in full is not live and gives nothing: it counts as never sent, and whether the period is billed again is a person's decision (D7). **Kept back**: the same with a minus. The correction ends at the amount **nearest to what stands between `should - given` and `should + kept back`**. So a credit is at most what stands above "should": nothing is given back twice, a goodwill is not billed again, and a credit never turns into a new charge.

| When | The correction becomes |
| --- | --- |
| A line changes in a period already billed | **adjustment charges** of the period on the next draft; none while the period is "to decide" |
| A period is billed again (D7) | the lines of the new draft; a minus becomes an adjustment and the period is `nothing_to_bill` |
| The agreement is settled at an earlier end (D17) | plus: lines on the closing invoice; minus: a credit note |

Every correction is a row of kind `adjustment` with its period, also those on a closing invoice or a credit note, so "stands" is always read from rows and papers and never kept as a number. Products only divide the amount into lines; the sum per tax code decides the paper. A period a person skipped or linked is left alone and named in the answer; `nothing_to_bill` counts as billed with 0.

**Where a credit goes.** First on the period's own invoice, then on those that carry its adjustments, then on other posted invoices of the agreement, newest first, never on a closing invoice; on each at most what T15I lets credit (per tax rate, and in total with tax). What none can take is a minus line on the closing invoice as far as that stays above zero; the rest is `credit_left`: shown with its amount, and a person settles it.

**Proof.** A script of the design played 240,000 random histories on 23 December 2026 (changes, also into the past; deleted drafts; discounts; credits by hand, with and without the line; waivers; skips; combined drafts; final bills undone and made again; rents by period and by cover), with T15I's own `creditAmounts` as the judge of every credit note. Without gifts, live invoices less credits were exactly what a slow day-by-day reference says the terms cost; with them, every period ended at the amount above; T15I refused a credit note only where a person had credited the same invoice after the draft was made. In about 1 of 1,000 histories without gifts no paper had room and an amount stayed as `credit_left`. With each old fault put back the script found it. TRNT2 keeps it as a property test (KRS12), where a period credited in full by hand and billed again is judged by the terms, not by the rule.
*Rejected:* rewriting "untouched" drafts: an invoice someone just checked would change under their eyes. Keeping what stands as a number in the period: that was the source of three faults in the reviews.

**D7. What happens when an invoice changes.** The state of a period, **and of a charge**, is read from its invoice when asked (`documentStatus`), so it cannot go stale.

| The invoice is | The period or charge is | What can be done |
| --- | --- | --- |
| a draft, edited or not; posted; credited in part; credited in full with a credit note of the engine among the credits | billed | |
| credited in full by people alone (`reversed`), or a draft that was deleted | **to decide** | `recurring.bill.make` (a new draft of the whole period, E6), or `.periods.skip`, `.charges.waive` with a reason |
| any of these, while `settled_by` is set | settled | the final bill looks after it (D17). Is a paper of the final bill itself gone, the list shows **the final bill**, once |
| refused at posting (locked period, no exchange rate, tax to confirm) | billed; the draft stays | repair the draft and post it |

Nothing is billed again by itself, and nothing disappears: "to decide" is a list, the daily notification says how many wait, and a rental or storage agreement cannot be closed while it has an entry. A handler of `record.deleted` and of posted credit notes sets a hint (`check_at`) on the rows of that invoice, so the list reads only hinted rows; each is
checked again before it is shown. `recurring.bill.make` locks the rows and checks in the same transaction that the old invoice is no longer live, so there are never two. Skipping a period also waives its open adjustments. (A deleted record cannot be brought back today: `records.md` 6.10.) When drafts are **combined**, the source we register with `defineDraftSource` calls our `moveBilled` in that transaction. The lines keep their ids (part 53, 4.8), so only the invoice of the period and of the charges changes and both stay "billed".

**D8. After downtime every missed period gets its own draft,** oldest first, dated today, with its own days in the line text. But periods whose draft day is more than **45 days** past are never made without a question, whatever the reason (an agreement entered late, a pause that ended, a feature switched on again): the agreement gets the issue `past_periods`, one notification says how
many, and a person makes them (`confirmPast`) or gives the last day already billed elsewhere. `create` and `resume` answer the number at once. The signing of a rental confirms its own past days.

**D8a. The last paper.** An agreement that ended and has no next period may still have something waiting: a passed-on cost, or the minus of an end inside a billed month (E2). While that is so, the job makes one last draft for it; if the sum would be below zero, the adjustments become a credit note by the rule of D6 and the rest a draft. Agreements whose module makes a final bill (`closes: 'source'`: rental, storage) are left to that final bill.

**D9. Tax date.** Billed in advance: the draft's `delivery_date` stays empty and T15I takes the issue date; if the period is already over on that day, its last day. Billed afterwards: the last day of the period. The field `tax_date` (`issue`, `period_start`, `period_end`) can say otherwise.
This is from memory: TRNT2S01 checks Sweden and the EU rule at the official pages, and an accountant confirms it (section 8).

**D9a. No tax by guess.** For damage, own risk and a late return the tax treatment comes from a closed section `rental { damage, ownRisk, lateReturn }` of the country pack. Where the pack has no rule, the charge is `tax_open`: the line stands on the draft without a tax code, staff see the issue "tax to confirm" (never a text on the customer's line), and our posting extension refuses the invoice
(`tax_to_confirm`) until a person has chosen the code with `recurring.charges.confirmTax`. At release no pack has a rule that an official source has not confirmed.

**D10. Currency, legal entity, customer.** One of each per agreement; a change is a new agreement. A charge in another currency is converted when the draft is made, at the rate of that day (`rateOn`); without a rate it waits with `no_rate`. **The customer is a company or a contact**, kept by type and id on our own rows. For a private person T15I has no link to a contact: the draft has an empty `customer`
and `buyer_name`, `buyer_address`, `buyer_country` and, where known, `buyer_email` filled from the contact on that day (one of the first three missing: issue `buyer_incomplete`). So we never look a person up from an invoice: invoices of a rental are found through its billing agreement and settlement, and its deposit through the rental.

**D11. The signed terms are a copy that cannot change.** `tenant.contract_terms` holds the terms of a rental or storage agreement as data,
one row per version. From the moment it is offered for signing the content is locked by a trigger. Calculations read only the signed version, never the
standard terms. A change after signing is a new version with its first day, agreed as TSAL4 asks, or without a signature where the setting allows it; `agreed_by` and `agreed_how` (`electronic`, `paper`, `spoken`) say so. The table is neutral (a module registers its
schema), so it belongs to TRNT2. *Rejected:* reading the locked PDF of TSAL4: it is evidence, not data.

**D12. A rental is a typed record.** `rt_rental` and `rt_rental_unit` are typed tables of the record store, so lists, filters, branch rules,
hidden fields and history work; state, dates and money are system columns, because a role that may edit a note must not be able to edit
"returned" or the price. Extra people and standard price lists are ordinary record types.

**D13. Availability is asked in the same transaction.** Offer, signing, extension, exchange and return call TSAL1 inside our change. The offer
holds the unit until the signing link ends; signing confirms the hold; an extension that meets another confirmed booking is refused with that
booking's kind and times (its details only if the caller may read it). If a signature arrives after the hold ran out and the unit is taken,
the rental gets `conflict` and a notification: the paper is signed, so a person decides (other unit, or cancel).

**D14. Rent by day, week and month is the cheapest cover of the days.** With a day, a week and a 30-day price, the rent of n days is the lowest sum of
day, week and month prices that covers them. So 13 days never cost more than two weeks. It is used for rentals billed at once
(`whole`). A rental billed by period uses the price of its period. Unused rent by cover is `billed − cover of the used days`; the used amount fills the oldest period first (`spreadCover` in `@erp/rental`), so the credit falls on the newest invoices. An extension ends the old line at the old end and adds a line with the difference, by the prices **as signed**, in one change. **These prices hold to the end of the rental**: new ones on the way are refused (`terms_fixed`), also with another unit, because a cover has no price per day that could change. Who wants other prices returns the rental and makes a new one, or a person adds a single charge or discount (`recurring.charges.add`). A rental by period can change from any day.

**D15. Rent ends at the agreed end; after it only the delay rule counts.** So a late day is never charged twice. Delay: nothing within the grace time; then per started hour, with a most per day of 24 hours. Hours are counted on the **local clock** of the branch, as are rentals counted in blocks of 24 hours: from noon to noon is one day also in the night the clocks change.

**D16. The customer's phone gets an action link of TPREP4, not the portal.** The person at the counter is often not the customer on the bill and has no account; the portal (T20B) would ask for an invitation and a code first. We register the action `rental.evidence` (`defineLinkAction`: 40 files, pictures). **The page is TPREP4's** (`https://<portal host>/a#<token>`); we own one component in it,
`apps/portal/src/action/views/rental.evidence.tsx`. A link has one subject: the checklist of one moment (handover or return) of one unit of one rental. The page shows the pictures asked for and those sent through the link, and no price, name, remark, other moment or other rental. Its `view` answers "closed" when the time is over or the final bill is made, whatever end the link itself has. Nobody can remove or replace a
picture that came through a link; staff can set one aside with a reason (TPREP1).

**D17. The final bill is one transaction and can be made once.** It calculates, writes a settlement row, ends the billing agreement, and makes at most two kinds of draft: a **credit note** on the invoice that billed the unused days, and **one closing invoice** with everything still open. Unused rent is credited on its own invoice, because the tax goes back by the invoice that carried it, and T15I refuses an
invoice below zero. Every period that is billed too much, too little, not yet, or "to decide" goes through the rule of D6, so a person who deletes the running period's draft finds the used days on the closing invoice. Other charges of the agreement that wait or are "to decide" (a passed-on cost) go on it too. The preview names each credit a person made before and each period taken from "to decide": who does not want one billed again skips it first. A draft of this agreement, or a draft credit note on one of its invoices, stops it (`open_draft`): post or delete it first. A period a person linked or skipped is only listed. All rows it touches get
`settled_by`, so none of them asks anybody.

**Can a paper of the final bill get lost?** Its draft can be deleted, or the closing invoice credited in full. Then **`make` once more makes only that paper**: a credit note by the rule of D6 again, for its periods and only as a credit (what a person credited since counts); the closing invoice with its rent lines by the same rule, and usage, delay and damage worked out again from the readings and decisions of now. While no closing invoice lives, those can be corrected; the day of return cannot, because the credits rest on it. The other papers stay as they are. Who wants nothing more billed closes the rental with a reason instead, and the charges are waived with it.
`void` works until a credit note is posted: it waives the settlement's own charges (`void`), lets other charges wait again, clears `settled_by`, frees the damages and makes the billing agreement active with the end it had before. A wrong day of return found after a credit note was posted is put right by a person: a credit note by hand, or a charge.

**D18. The deposit is TFIN6's** (part 53, 10.2: kind `security`, source = the rental). When a person has posted **every** document of the final bill, a job uses the
deposit on the closing invoice and then, oldest first, on other open invoices of the same rental. It waits for the credit notes, or it would pay rent that is about to be credited. A final bill without a document starts the job itself: nothing extra, but March (775.00) unpaid, uses 500.00 and leaves 275.00 due. Paying the rest back is a person's act; we show the amount.

**D19. Own risk caps damage per incident.** Covered: the customer pays the lower of cost and own risk, once per incident, however many damages it has. Not
covered: the cost. Every damage needs a decision by a person with the action `bill`; the final bill refuses an undecided one. After the decision the cost, the incident and the unit of a damage cannot change (trigger) until such a person opens it again.

**D20. Stored goods are units.** A set is a `unit` of a class the pack marks as `storable`. Its holding says whose it is: `stored` with the customer, or `own`. So photos,
search, scanning and branches come from part 48, and a customer's goods are kept out of selling (`for_sale`, `reserved` and `sold` need the holding `own` or `consigned`) and out of stock (in stock means `own` and `received_on` set) by the rules that hold for every
unit. An own set counts in stock with its cost until it is sold, used (D26) or archived. A set that its owner fetches has no holding any more (`none`); when it comes back it is the same unit, with its history. A set mounted on the customer's unit is still in our care and keeps its holding.
Checked: `docs/design/part-16.md` lines 63 to 74 leave out serial numbers, lots, bins and scanning, and allow one live move
per source document; the branch `final-build-t16c` holds only warehouses so far. *Rejected:* a product per set in stock: it would have a value
and could be sold. Own goods counted by quantity stay products of T16C; own goods worth following one by one are units, owned by the company.

**D20a. Taking in is one change.** `receiveUnit` of part 48 writes in the caller's transaction, so the unit, its holding, its pieces and its stay are there together or not at all. What `storage.intake` does with the unit follows from what it finds under the lock: unknown, back after it had left, or ordered and now here: `receiveUnit` (it answers `intake`, `return` or `arrival`);
here already as a unit of the same customer: `changeUnitHolder` to `stored`; here already as ours, or stored for the same customer, and taken in as that: nothing. Here in any other name than the one given, it is refused (`other_holder`) before anything is written, because `receiveUnit` alone would change the owner without a word: a person changes the holder first (`units.setHolder`, or a purchase). Locks: identifiers, units, places, stays (part 48's order, then D21's), also when a set goes to its owner, since that ends its holding; a move, an exchange or mounting a set on a unit writes on no unit and starts at the places.

**D20b. What a piece measures are fields of the pack.** A pack adds fields to `storage_piece`; the class lists them, and the piece carries the text field `class_key`, written by the system from its unit, so a form shows only the fields of its class. The pack's section `storage` says what a field cannot: the positions of a class with their groups, whether a value holds per piece, per group or for the whole set, and which are required.
A unit whose class is changed takes its pieces along: a handler on its `record.updated` brings `class_key` up to date.

**D21. Where a set stands is one system table, and the database alone keeps one set per place.** `rt_storage_placement` holds every stay: in a place, or on a unit (a set that is mounted). Each stay carries a copy of the place's `holds` (`one`, `many`, `none`), tied by the foreign key `(tenant_id, place_id, holds)` to the place **with `on update cascade`**. So the copy cannot be wrong and cannot be old:
a unique index allows one live stay per place where `holds = 'one'`, a check allows none where it is `none`, and turning a place with two sets to `one` is refused by the same index. Tried on 23 December 2026 in an embedded PostgreSQL 19 with forced row security, one statement after the other: all of these refused, the change with one set allowed. PostgreSQL 16 and two at once are TRNT4S02 and KRS7. A second index allows one live stay per set. **One lock order everywhere:** first the places by id, then the stays by id, as the cascade itself does; after the locks the present places are read again. `writes.ts` repeats the whole change up to three times when PostgreSQL still reports a deadlock (`40P01`), then answers `CONFLICT`; under fire the old order gave 181 of them in 20,000 tries, with nothing wrong stored. Rows are ended, never deleted; apart
from the end only that copy ever changes. A place where something ever stood cannot be deleted, only `blocked`. *Rejected:* a flag copied by our code under locks (every new writer would have to remember it).

**D22. The exchange is one transaction over system rows.** The store of today commits each write alone (`packages/records/src/store/write.ts`: every method is
one `commitChange`), but one `commitChange` can write many rows, and T15D's system writes run inside it. So everything the exchange must keep together (who left, who came in, which place is reserved, which job) lives in typed
system rows and is written in one change; nothing of it is on the unit record. Killed half-way, nothing has happened. Work that belongs to other
modules (closing the job's task) follows by an event and can be repeated. *Rejected:* a chain of saves with a way back: the way back can be killed too.

**D23. A move to an occupied place needs an answer in the same call.** The refusal `place_taken` names the set there (if the caller may read it); the
caller sends where that set goes, and both moves are one transaction, a straight swap of two sets included.

**D24. Counting stored goods is about presence, not value.** A count compares what should stand where with what was scanned. Each difference
gets a decision by a named person; "missing" ends the stay and marks the count line. Nothing is booked in stock or ledger. Products are counted by
T16C's count move; we add filling its quantities by scanning, and the usual place of a product, which TWRK4 shows to the worker. We reserve no product, so T16C's hook `registerStockHolds` is not needed here.

**D25. Seasons bill through the engine.** A storage agreement is a billing agreement with the rule `season` and, by default, no proration: one price for
the season however late it starts. Taking one set out and another in changes nothing in the billing. An earlier end credits only seasons billed ahead that have not begun; the running one stays, unless its terms say `days`.

**D26. Using an own set in a sale is a small saga.** Two cases, decided when the set is put on the offer, by whose the offer's unit is:
- **The unit is `own` or `consigned`: the set goes into it.** Offer line accepted, set taken from its place, its cost moved to the unit, set archived: three modules, so three commits, each safe to repeat, with a row that remembers which are done. Archiving ends the set's holding, so it is in no stock any more; `sold` stays the word of part 52 for a unit sold by itself.
- **The unit is a customer's** (the ordinary case where goods are stored for others)**: the set is sold as a unit of its own.** The line is an ordinary one of part 52, which moves the set's state and holder; the set keeps its cost and has its own margin. We only end its stay.

*Which holdings.* Those of the **day of acceptance**, whenever the job runs: the set's own one and the unit's `own` or `consigned` one of that day (`unitHoldings`; two on that day: the later). A unit handed over before the job ran thus still gets the cost, and its margin is right. Has the unit no such holding on that day after all, nothing moves (issue `unit_not_ours`) and a person decides.
*How the cost moves.* What the set's holding stands at (`totalsOf` its entries) is booked as two entries of kind `goods` in one change, minus on the set and plus on the unit, **both with the same source** `{ typeId: 'storage_use', id: <the line key>, line: <number of the move> }`. By that pair TFIN12 moves the value in the ledger from the one holding to the other. The set's purchase cost is never touched, because only `setUnitPurchaseCost` may write that kind.
*A bill that comes later* raises `unit.cost.added` on the used set; our handler does the same move once more with what the holding then stands at, plus or minus, and nothing at 0.

Before acceptance the set is held through TSAL1, so two offers cannot both win it. The job asks again whose the set was on the day of acceptance; not our own: nothing moves, and a person is told.

**D27. One stop for all** is TBUY6's (`moduleStopped(key)`, `moduleStops.set`). We ask it with the keys `recurring`, `rental` and `storage`: jobs and changing procedures stop within 10 seconds, reading goes on.

**D28. Three modules.** `billing` (rank 45) holds the pages "Repeating invoices" (TRNT2) and "Costs to pass on" (TRNT6), those of TFIN6 and TFIN9, and the bank pages of TFIN11; it has no record type and requires nothing, so a company with neither units nor rental has them. The first of these tracks to merge makes its `module.json`; each adds its own file of objects, its keys and its tables.
`rental` (rank 60) requires `billing` and `unit`. `storage` (rank 70) requires nothing: under `when` stand the sets, pieces, stays and counts (`unit`) and the agreements (`unit` and `billing`), so a company without units still has places, their labels, the usual place of a product and counting products by scan.

**D29. Renting never writes the unit's state, holder or `received_on`.** A unit that is out with a customer stays ours, in stock and at its age; that it is out is TSAL1's answer. Only our own units are rented (`not_ours`). One that is ordered and not here yet can be offered; `rental.start` refuses it until it has come (`not_arrived`).

## 3. Data

All tenant tables start their key with `tenant_id`, are protected with `tenant_fn.protect`, and get a Drizzle definition, a line in `TENANT_TABLES`,
a row factory in `packages/db/test/tenant-rows.ts` and rows in `client-role.extras.json`. All migrations are additive. Existing tenants:
nothing is converted, no online step. App roles may not delete rows of any table below (`revoke delete`). Ids of records stand beside their type id, except those of invoices and supplier bills: each has exactly one type per company, found by its table as T15I does.

### 3.1 TRNT2

**`tenant/5500_recurring_agreements.sql`**, `tenant.recurring_agreements`, key `(tenant_id, id)`:

| Column | Type | Rule |
| --- | --- | --- |
| `source_type_id`, `source_id` | `uuid not null` | the source record (D1) |
| `source_kind` | `text not null` | `rental`, `storage`, `other` |
| `reference` | `text` ≤ 80 | printed on the draft (`order_reference`) |
| `customer_type_id`, `customer_id`, `legal_entity_id` | `uuid not null` | company or contact (D10) |
| `owner_id`, `org_unit_id` | `uuid` | of the source record; every draft gets them, so a role that sees "own" or its branch's invoices sees them |
| `currency` | `text not null` | three capitals |
| `rule` | `jsonb not null` | D4, checked by the schema and by a check on `kind` |
| `timing` | `text not null` | `advance`, `arrears` |
| `lead_days` | `smallint not null default 0` | 0 to 60 |
| `tax_date` | `text not null` | D9 |
| `starts_on`, `next_from` | `date not null` | `next_from` moved by the trigger only |
| `ends_before` | `date` | null: until told otherwise |
| `next_draft_on` | `date` | `next_from − lead_days` (advance), period's `to − lead_days` (arrears); after the last period the day of the last paper (D8a) while something waits; null when nothing is left |
| `auto` | `boolean not null default true` | false: only on request |
| `state` | `text not null` | `active`, `paused`, `ended` |
| `issue` `text`, `retry_on` `date` | | why the last try failed; when the next is |
| `closes` | `text not null default 'engine'` | `engine`: the last paper of D8a; `source`: the module makes a final bill |
| `replaces_id` | `uuid` | after a change of rule |
| `version`, `created_*`, `updated_*` | | |

Index `(tenant_id, legal_entity_id, next_draft_on) where state = 'active' and auto and next_draft_on is not null`; index
`(tenant_id, source_type_id, source_id)`. `tenant.recurring_lines`, key `(tenant_id, id)`: `agreement_id`, `position`, `description` ≤ 500,
`quantity numeric(15,6) default 1`, `amount bigint`, `per`, `proration`, `tax_code`, `product_id`, `supply`, `valid_from date not null`,
`valid_to date`, `created_*`. A line is never changed; a trigger allows `valid_to` only to be set or brought forward, at the earliest to `valid_from` (such a line never held): a second change from an earlier day needs that (E2).

**`tenant/5501_recurring_periods.sql`**, `tenant.recurring_periods`, key `(tenant_id, agreement_id, period_from)`: `period_to date not null`
(check `> period_from`), `full_days int`, `state` (`billed`, `linked`, `skipped`), `invoice_id uuid`, `external_ref text` ≤ 80,
`earlier_invoice_ids uuid[] not null default '{}'`, `calc jsonb` (`{ lineId, days, amount, invoiceLineId }[]`), `net bigint`, `settled_by uuid`, `check_at timestamptz`, `reason text`, `command_id uuid`, `created_*`, `updated_at`. Check: `billed` has an `invoice_id`, `linked` an `invoice_id` or an
`external_ref`, `skipped` a `reason`. Indexes `(tenant_id, invoice_id)`; `(tenant_id, check_at) where check_at is not null`. Trigger `tenant_fn.recurring_period_insert` (D2): `update
tenant.recurring_agreements set next_from = new.period_to where … and next_from = new.period_from`; no row: error `period_out_of_order`.
Trigger `tenant_fn.recurring_pointer_guard` on the agreement refuses a changed `next_from` outside the first one.

**`tenant/5502_recurring_charges.sql`**, `tenant.recurring_charges`, key `(tenant_id, id)`: `customer_type_id`, `customer_id`, `legal_entity_id`, `agreement_id uuid` (null: any next draft
of this customer), `kind` (`adjustment`, `cost`, `usage`, `delay`, `damage`, `other`), `source_type_id`, `source_id`, `source_part text not null default ''`,
`for_period date` (adjustments), `description`, `quantity`, `unit`, `unit_price bigint`, `currency`, `tax_code`, `supply`, `product_id`,
`charge_date date`, `tax_open boolean`, `tax_confirmed_code`, `tax_confirmed_by`, `tax_confirmed_at`, `state` (`pending`, `billed`, `waived`), `waived_as` (`person`, `replaced`, `void`, `skipped`), `issue text`, `invoice_id`, `invoice_line_id`, `settled_by uuid`, `check_at`, `reason`, `created_*`, `updated_at`. **Unique
`(tenant_id, source_type_id, source_id, source_part)`**: one thing is charged once. Indexes `(tenant_id, customer_type_id, customer_id) where state = 'pending'`, `(tenant_id, invoice_id)`, `(tenant_id, check_at) where check_at is not null`. What `source_part` holds:

| Kind | `source_part` | So |
| --- | --- | --- |
| `adjustment` | `<change or settlement id>:<attempt>:<period_from>:<number of the line>` | a change gives each period and line its own charge; a paper made again has new ones; those of a credit note are negative and have it as `invoice_id` |
| `cost` | the version of the decision (5.3) | a corrected decision waives the old charge and writes a new one |
| `usage`, `delay`, `damage` | `<settlement id>:<attempt>:<kind>:<incident>` | a final bill made again, in whole or in part, has its own charges |
| `other` | the command id | only these can be reopened after a waiver |

**`tenant/5503_contract_terms.sql`**, `tenant.contract_terms`, key `(tenant_id, id)`: `source_type_id`, `source_id`, `kind`, `version int`, `terms jsonb` ≤ 64 kB,
`hash text`, `state` (`draft`, `offered`, `signed`, `void`), `agreement_id uuid` (TSAL3's), `valid_from date`, `agreed_by`, `agreed_how`, `offered_at`, `signed_at`, `created_*`. Unique
`(tenant_id, source_type_id, source_id, version)`. Trigger: `terms`, `kind`, `version`, `valid_from` change only in `draft`; `signed` goes only to `void`.

Restore kinds: `recurring_periods` and `recurring_charges` `guard`, as T15D's `rt_invoice`: a snapshot that would forget a billed period is refused. The others of this track `restore`. Of the later migrations: `rental_settlements` and `deposit_uses` are `guard` too, because a snapshot that forgets a use while TFIN6 keeps it would use a deposit of 500.00 a second time; `recurring_agreements`, `source_part`, `rt_rental_damage`, `recurring_recharges`, `rt_storage_placement`, `storage_exchanges`, `storage_uses` and the tables of a count are `restore`. Each spec says it in the requirement of its migration.

### 3.2 TRNT1: `tenant/5515_rentals.sql`

`tenant.rt_rental` (typed, record type `rental`): user columns `customer_id` (company) or `contact_id` (contact), exactly one before an offer, `legal_entity_id`, `branch_id`, `customer_reference`, `note`; system columns `number`,
`state` (`draft`, `offered`, `signed`, `out`, `returned`, `settled`, `closed`, `cancelled`), `conflict boolean`, `unit_id` (the present one), `planned_start`, `planned_end`,
`actual_start`, `actual_end` (`timestamptz`), `rate`, `deposit`, `own_risk` (`bigint` + currency, shown from the present terms), `terms_id`, `billing_agreement_id`.
Trigger `tenant_fn.rental_guard`: customer, entity and branch change only in `draft`. Money fields carry the tag `financial`.

`tenant.rt_rental_unit` (typed, rows `system`, record type `rental_unit`): `rental_id`, `unit_id`, `position`, `hold_id`, `from_at`, `to_at`, `usage_out numeric(15,3)`, `usage_in`, `reason`,
`handover_checklist_id`, `return_checklist_id` (TPREP1), `handover_link_until`, `return_link_until`. Unique `(tenant_id, rental_id) where to_at is null`.

Record types stored as `json`: `rental_person` (`rental`, `person` reference to a contact, `name`, `phone`, `role`: `main`, `extra`; `checked_by`, `checked_at`, and the
fields the pack adds, the same for every class) and `rental_rate` (a price list: `name`, `class_key`, `unit`, `day`, `week`, `month`, `usage_included`, `usage_per`, `usage_price`, `usage_step`, `deposit`, `own_risk`,
`grace_minutes`, `late_hour`, `late_day_max`, `return_state_text`, `conditions`, `active`).

### 3.3 TRNT6: `tenant/5530_recurring_recharges.sql`

`tenant.recurring_recharges`, key `(tenant_id, purchase_line_id)`: `purchase_invoice_id`, `billable boolean not null`, `customer_type_id`, `customer_id`, `agreement_id`, `charge_id`, `cost_net bigint`,
`cost_currency`, `markup_percent numeric(7,4) not null default 0`, `reason`, `decided_by`, `decided_at`, `version`. The key is the proof that a line of a bill is passed on once.

### 3.4 TRNT3

**`tenant/5540_rental_damage.sql`**, `tenant.rt_rental_damage` (typed, record type `rental_damage`): user columns `rental_id`, `rental_unit_id`, `section_key`, `description`, `photos`,
`incident int`, `cost` (money); system `decision` (`open`, `charge`, `waive`, `outside`), `covered boolean`, `charged` (money), `decided_by`, `decided_at`, `settlement_id`. Trigger: with a decision other than `open`, `cost`, `incident` and `rental_unit_id` cannot change; with a `settlement_id` nothing can, apart from clearing it (`void`, or the closing invoice is gone).
**`tenant/5541_rental_settlements.sql`**, `tenant.rental_settlements`, key `(tenant_id, id)`: `rental_type_id`, `rental_id`, `state` (`made`, `void`), `input jsonb` (the day, the used parts, the end before), `result jsonb`, `closing_invoice_id`,
`credit_invoice_ids uuid[]`, `deposit_state` (`none`, `waiting`, `used`, `failed`), `deposit_uses jsonb` (`{ invoiceId, advanceId, amount, commandId }[]`, written before each call), `currency`, `command_id`, `created_*`. Unique `(tenant_id, rental_id) where state = 'made'`.
Links have no table here: TPREP4 keeps them.

### 3.5 TRNT4

**`tenant/5555_storage_places.sql`**, `tenant.rt_storage_place` (typed, record type `storage_place`): `name`, `kind` (`room`, `rack`, `shelf`, `slot`), `parent_id`, `branch_id`, `code` (automatic, unique), `note`; system columns `holds` (`one`, `many`, `none`; default `one`) and `blocked`. Unique `(tenant_id, id, holds)` for the foreign key of D21; unique `(tenant_id, branch_id, coalesce(parent_id, zero uuid), lower(name)) where deleted_at is null`. Depth at most 5, no circle (trigger).
**`tenant/5556_storage_pieces.sql`**, `tenant.rt_storage_piece` (typed, `storage_piece`): `unit_id`, `position_key`, `code` (automatic, unique), `condition`, `photos`, `note`; `class_key text not null`, mapped as the text field `class_key` of the type and written by the system only (the unit's class, D20b; the field `extensible` names); the measurements are fields of the pack, kept in `extra`. Index `(tenant_id, unit_id)`.
`tenant.rt_storage_placement` (typed, rows `system`, `storage_placement`): `unit_id`, `place_id`, `on_unit_id`, `state` (`in`, `reserved`), `holds`, `from_at`, `until` (a reservation's end), `ended_at`, `reason` (`intake`, `move`, `exchange`,
`checkout`, `sale`, `count`, `release`), `source_type_id`, `source_id`, `by_user`. Foreign key and checks of D21; exactly one of `place_id`, `on_unit_id`; `holds` is null just when `place_id` is. Unique partial indexes, all `where ended_at is null`: `(tenant_id, place_id) … and holds = 'one'`; `(tenant_id, unit_id) … and state = 'in'`; `(tenant_id, unit_id) … and state = 'reserved'`.
**`tenant/5557_storage_counts.sql`**, `tenant.rt_storage_count` (typed, `storage_count`): `number`, `branch_id`, `place_id` (the part counted), `older_than date`, `owner_kind`; system `state` (`open`, `closed`), `started_at`, `closed_at`, `closed_by`, `expected`, `found`, `differences`.
`tenant.rt_storage_count_line` (rows `system`, `storage_count_line`): `count_id`, `unit_id`, `expected_place_id`, `found_place_id`, `result` (`open`, `ok`, `elsewhere`, `not_expected`, `missing`, `moved_meanwhile`), `by_hand boolean`, `scanned_by`, `scanned_at`, `resolution` (`move_here`, `mark_missing`, `leave`), `note`, `resolved_by`, `resolved_at`. Unique `(tenant_id, count_id, unit_id)`.
**`tenant/5558_storage_product_places.sql`**, `tenant.storage_product_places`, key `(tenant_id, warehouse_id, product_type_id, product_id)`: `place_id`, `updated_*`. The usual place of a product; no amount.

### 3.6 TRNT5

**`tenant/5570_storage_agreements.sql`**, `tenant.rt_storage_agreement` (typed, `storage_agreement`): user `customer_id` or `contact_id`, `legal_entity_id`, `branch_id`, `note`; system `number`, `state` (`draft`, `offered`, `signed`, `ended`, `closed`, `cancelled`), `starts_on`, `ends_before`, `renews` (`ask`, `auto`, `no`), `notice_days`, `price` (money),
`terms_id`, `billing_agreement_id`, `settlement_id`. `tenant.rt_storage_agreement_unit` (rows `system`): `agreement_id`, `unit_id`, `from_on`, `to_on`; unique `(tenant_id, unit_id) where to_on is null`.
**`tenant/5571_storage_exchanges.sql`**, `tenant.storage_exchanges`, key `(tenant_id, id)`: `agreement_id`, `work_order_type_id`, `work_order_id`, `unit_type_id`, `on_unit_id`, `out_unit_id`, `in_unit_id`, `in_place_id`, `state` (`planned`, `done`, `cancelled`), `planned_for`, `done_at`, `done_by`, `command_id`. Unique `(tenant_id, work_order_id, out_unit_id) where state <> 'cancelled'`.
**`tenant/5572_storage_uses.sql`**, `tenant.storage_uses`, key `(tenant_id, line_key)` (part 52's `line_key`, the same through all versions of an offer; the row of one version is another in the next): `offer_type_id`, `offer_id`, `unit_type_id`, `unit_id` (the set), `for_unit_id`, `own_sale boolean`, `accepted_on date`, `unit_holding_id`, `for_holding_id` (those of `accepted_on`), `cost_moves smallint not null default 0`, `hold_id`, `state` (`held`, `accepted`, `done`, `released`), `placed_out_at`, `cost_moved_at`, `archived_at`, `attempts`, `issue`. Index `(tenant_id, unit_id)`.

## 4. The calculations, with numbers

Each table below is a test with these numbers (checked by a script on 23 December 2026). Amounts in euro.

**E1. Periods and proration**, price 600.00 per period (620.00 for the calendar month):

| Rule, first day, end | Periods (last day shown), days, amount |
| --- | --- |
| same date, 31 Jan 2027, open | 31 Jan–27 Feb (28/28) 600.00; 28 Feb–30 Mar (31/31) 600.00; 31 Mar–29 Apr (30/30) 600.00; 30 Apr–30 May 600.00 |
| same date, 31 Jan 2028 (leap year) | 31 Jan–28 Feb (29/29); 29 Feb–30 Mar (31/31) |
| same date, 30 Jan 2027 | 30 Jan–27 Feb (29/29); 28 Feb–29 Mar (30/30); 30 Mar–29 Apr |
| same date, 29 Jan 2028 | 29 Jan–28 Feb (31/31); 29 Feb–28 Mar (29/29); 29 Mar–28 Apr |
| same date, 31 Jan 2027, last day 10 Mar | 600.00; 28 Feb–10 Mar 11/31 = 212.90 |
| calendar month, 17 Jan 2027, last day 31 Mar | 17–31 Jan 15/31 = 300.00; Feb 620.00; Mar 620.00 |
| calendar quarter at 900.00, 10 Feb 2027, last day 30 Jun | 10 Feb–31 Mar 50/90 = 500.00; 900.00 |
| 30 days, 31 Jan 2027, open | 31 Jan–1 Mar; 2 Mar–31 Mar; 1 Apr–30 Apr; 1 May–30 May, 600.00 each |
| 30 days, 31 Jan 2027, last day 10 Mar | 600.00; 9/30 = 180.00 |
| daily at 40.00 over 28 Mar 2027 (summer time starts) | 27, 28 and 29 Mar, 40.00 each |
| season 15 Apr and 15 Oct at 80.00, from 20 Oct 2026, `none` | to 14 Apr 2027 80.00; to 14 Oct 80.00; to 14 Apr 2028 80.00 |
| the same with `days` | first 177/182 = 77.80; then 80.00 |
| year from 29 Feb 2028 at 365.00 | to 27 Feb 2029; to 27 Feb 2030; to 27 Feb 2031; to 28 Feb 2032; each 365.00 |

**E2. A change in the middle.** 600.00 a month, April 2027 already drafted. From 11 April the price is 750.00: 10/30 × 600 = 200.00 plus 20/30 × 750 = 500.00 makes 700.00;
the next draft gets an adjustment of **+100.00**. Down to 450.00 instead: 200.00 + 300.00 = 500.00, adjustment **−100.00**. In March with 620.00 rising to 700.00 from 13 March:
12/31 × 620 = 240.00 plus 19/31 × 700 = 429.03 makes 669.03, adjustment +49.03.
**A second change**: April at 750.00 from the 11th (+100.00) and then 800.00 from the 21st: 200.00 + 250.00 + 266.67 = 716.67. Is the +100.00 on the May draft by then, 700.00 stand and the second adjustment is **+16.67**; does it still wait, it is replaced by one of +116.67. Taken back to 600.00 afterwards: −116.67 when both are on drafts by then; what still waits is simply dropped.
**The May draft with the +100.00 is deleted**, the price still goes to 800.00, and the rent ends with April: 600.00 stand, so the closing invoice gets **116.67**.
**The +100.00 was waived as a goodwill**, then 800.00: 600.00 stand, given 100.00, nearest amount 616.67: **+16.67**.
A minus that would bring a draft below zero stays pending (`credit_left`) for the next one. An agreement that ends on 10 March with March billed at 620.00: 200.00 used, no next period, so the last paper (D8a) is a credit note of **420.00** on the March invoice.

**E3. Rent by the cheapest cover (D14)**, day 40.00, week 160.00, month (30 days) 480.00: 1 day 40; 3 days 120; 4 to 7 days 160; 8 days 200; 10 days 280; 13 and 14 days 320; 20 and 27 days 480; 30 days 480; 31 days 520; 45 days 840.
Booked 10 days (280.00), back after 8: 200.00, credit 80.00; back after 6 (or 4): 160.00, credit 120.00. Extended from 8 to 10 days: a second period with 280 − 200 = 80.00.
That extended rental back after 6 days: used 160.00 fills the first period (200.00), so its credit is 40.00 and the second period's 80.00: together **120.00**. (By days the engine would find 130.00: that is why the caller gives the used part.) Back after 9 days: 240.00 used, credit 0 and 40.00.

**E4. Usage.** Included 40 a day, used 2,450 in 53 days: 2,120 included, 330 extra at 0.25 = **82.50**. Included 1,000 per calendar month over 15/31, 28/28 and 10/31: 1,806.45, rounded up for the customer to 1,807.
After an exchange, the use of all units is added first. A reading lower than at handover needs a reason and counts as 0 for that unit.

**E5. Delay**, grace 60 minutes, 15.00 per started hour, at most 90.00 per 24 hours: 60 minutes 0; 61 minutes 30.00; 23 hours 90.00; 27 h 20 min = one full day 90.00 + 4 started hours 60.00 = **150.00**. From 30 October 2027 at 12:00 to 31 October at 12:00, when the clocks go back: 24 hours on the clock, 90.00.

**E6. A whole rental with an early return.** Calendar month in advance at 620.00, 17 January to 31 March 2027, deposit 500.00, own risk 300.00, usage as E4, tax 25 % on rent and usage; for the own risk a person has confirmed the code "outside scope" (D9a).

| | Net | With tax |
| --- | ---: | ---: |
| Billed: January 300.00, February 620.00, March 620.00 | 1,540.00 | 375.00, 775.00, 775.00 |
| Returned on 10 March: used 10/31 × 620 = 200.00; **credit note on the March invoice** | 420.00 | **525.00** |
| The same if the March draft was deleted instead of posted: the closing invoice also holds the used 200.00, no credit note | 582.50 | 653.13 |
| Closing invoice: extra usage 82.50 (tax 20.63), damage 450.00 covered, own risk 300.00 | 382.50 | **403.13** |
| All three paid: 403.13 of the deposit is used, 96.87 of it and 525.00 of rent go back | | to pay back **621.87** |
| March not paid: 775.00 − 525.00 + 403.13 − 500.00 | | still due **153.13** |

If a person gave a discount on the March draft (558.00 instead of 620.00), the used part has the same discount: 200 × 558/620 = 180.00, credit 378.00.
**Credited by hand before**, March 620.00 posted: 220.00 credited, back on 20 March (400.00 used): 400.00 stand, no credit note. 300.00 credited, back on 10 March (200.00 used): 320.00 stand, credit **120.00**. 500.00 credited: 120.00 stand, less than used; that was given and is not billed again.
**Credited in full by hand**, March 620.00: the period is "to decide". `recurring.bill.make` makes a new draft of **620.00**. A final bill instead, back on 10 March, has the used **200.00** on the closing invoice (582.50 net, 653.13 with tax, as with a deleted draft) and no credit note; its preview names the period, and who does not want it billed skips it first.
**The closing invoice is deleted** after the credit note of 420.00 is posted, because the reading was wrong (280 extra instead of 330): the reading is corrected, `make` writes one closing invoice with 70.00 usage and the damage; the credit note stays.

**E7. Cost passed on.** A bill line of 180.00 with 10 % added: 198.00. A line of SEK 1,250.00 on an agreement in euro at 0.0885: 110.63.

## 5. Server, API, client

Feature keys, all off and in no plan: `recurring.billing` (works only with `invoicing.core`), `recurring.recharge` (with `recurring.billing`, `purchasing.invoices`), `rental.core` (with `recurring.billing`), `rental.returns`,
`rental.evidence_link`, `storage.core`, `storage.agreements` (with `recurring.billing`), `storage.fit`. All procedures are of scope `tenant`; "asks" is the assistant's class `always` of part 46 (everything that sets a price or moves money), "saves" its class `write`.

### 5.1 The engine: `packages/server/src/recurring/`

```ts
// @erp/recurring (pure)
export function periodAt(rule: PeriodRule, startsOn: Day, from: Day, endsBefore: Day | null): Period; // { from, to, fullFrom, fullTo }
export function billPeriod(lines: readonly BillingLine[], p: Period): { lines: BilledLine[]; net: bigint };
export function difference(i: { should: readonly CodeLine[]; stands: readonly CodeLine[]; own: { calc: bigint; now: bigint }; given: bigint; kept: bigint }):
  { net: bigint; lines: CodeLine[] };   // the one rule of D6, for one period and tax code; CodeLine = { product, net }
export function placeCredit(want: readonly Credit[], room: (invoiceId: string, taxCode: string, net: bigint) => bigint): { placed: Placed[]; left: Credit[] };   // where a credit goes (D6)
// server, for other modules, inside the caller's commitChange
export function createBillingAgreement(c: RecurringCtx, i: NewBillingAgreement): Promise<{ id: string }>;
export function changeBillingLines(c, i: { id; from: Day; end: string[]; add: NewLine[]; reason: string }): Promise<{ adjustments: string[] }>;
export function setBillingEnd(c, i: { id; endsBefore: Day | null }): Promise<{ adjustments: string[] }>;   // an end inside a billed period is a change (D6)
export function addCharge(c, i: NewCharge): Promise<{ id: string; created: boolean }>;
export type Used = { periodFrom: Day; lineId: string; net: bigint };   // only when the used part does not follow the days
export function settleBilling(c, i: { id; usedTo: Day; used?: Used[] }): Promise<Settlement>;   // reads only: per period and tax code should, stands, given, correction; what is only listed; charges; open drafts; `credit_left`
export type BillInput = { commandId: string } & (
  | { periods: { agreementId: string; from: Day }[]; charges: string[] }                          // what a person chose
  | { settle: { id: string; agreementId: string; usedTo: Day; used?: Used[]; charges: string[] } });  // `id`: the caller's settlement; called again with it, only the paper that is gone is made
export function makeBill(c, i: BillInput): Promise<{ invoiceId: string | null; creditInvoiceIds: string[]; creditLeft: bigint }>;
export function voidSettlement(c, i: { id: string; endsBefore: Day | null }): Promise<void>;   // refuses 'credit_posted', 'document_open'; the end it had before
export function settlementState(c, i: { id: string }): Promise<'posted' | 'open' | 'gone'>;  // of its present papers; 'gone' before 'open'
export function moveBilled(c, i: { from: string[]; to: string; lines: Map<string, string> /* the same ids */ }): Promise<OutboxEvent[]>; // periods and charges
export const terms: { define(kind: string, schema: ZodType): void; draft(c, …); offer(c, …); sign(c, …); current(c, source, day): Promise<Terms | null> };
```

**Neighbours in invoicing** (`recurring/ports/invoicing.ts`), with the shapes of `docs/design/part-53.md` 4.0: T15Q's `createDraftInChange` makes every draft (`customerId`, or null and `buyer`; days, `orderReference`, `ownerId`, `orgUnitId`; lines with product, quantity, unit, price, tax code, supply; `lineIds` in the order of the lines). TFIN13's `creditInvoiceInChange` makes a credit note from chosen lines `{ creditedLineId, quantity, unitPrice, description }`: code, supply and product come from the credited line, so a credit placed on another invoice names a line there with the same code. `creditedLines` says which line a person's credit note credited; one without a link is counted by its tax code: the period's own lines first, then adjustments, then charges.
We register the draft source `recurring` (`owns`; `moved` = `moveBilled`)
and the posting extension `recurring` (refuses `tax_to_confirm`: a line of a `tax_open` charge whose code is not the confirmed one).

**One draft** (`draftNext`), one `commitChange`: lock the agreement (`for update skip locked` in the job, `for update` for a person); check state, end and `next_draft_on` again; compute the period; lock its pending charges; write the draft and its lines; insert the period (D2);
tie the charges to their lines; set `next_draft_on`. With no period left it makes the last paper (D8a) instead. A period with nothing to bill is stored as `skipped`, `nothing_to_bill`. A refusal (customer deleted, entity archived, `buyer_incomplete`) rolls back, then a change of its own writes `issue` and `retry_on` (tomorrow), so one bad agreement holds up nobody.
Lock order everywhere: agreements by id, periods, charges by id, documents by id.

**The job** `recurring.draft` (queue `automation`, `defineSchedule` every 3,600 s): per legal entity its own today (`localDay`), one indexed query for due agreements, 50 at a time, one transaction per period, `{ again }` after 4 seconds. After a run with drafts one notification per tenant and day to the holders of `post` on invoices: how many drafts, and how many periods and charges wait for a decision. **An account that does not pay** (the one rule of design 49, 4.6): `recurring.draft`, `storage.renewals`, `storage.use` and the reminders of a rental are `account: 'waits'`; `rental.deposit.use` is `records`, because it finishes the use of money on documents that are posted. A read-only account gets no draft and no period written; open again, D8's `confirmPast` decides what is drafted for the days that passed.

| Procedure | Class |
| --- | --- |
| `recurring.agreements.list { state?, customerId?, issue?, cursor? }`, `.get { source or id }`, `.preview { id or draft, periods ≤ 24 }`; `recurring.periods.list` and `recurring.charges.list` `{ agreementId, or decide: true, cursor? }`; `recurring.invoices.origin { invoiceId }` | read |
| `recurring.agreements.create`, `.change`, `.changeRule`, `.setEnd`, `.pause`, `.resume`; `recurring.run { agreementIds ≤ 200, upTo?, confirmPast? }` (what is due by `upTo`, default today); `recurring.bill.make { periods, charges }`; `recurring.periods.skip`, `.link { from, to, invoiceId or externalRef }`; `recurring.charges.add`, `.waive`, `.reopen`, `.confirmTax { id, taxCode }` | asks |

A changing call needs: the source record readable and updatable, and create on the invoice type. **`recurring.periods.skip`, `.link` and `recurring.charges.waive` give money up and need more: the action `bill` on the source record's type, as `close` with open money does** (rental, storage agreement); a source type without that action: the action `post` on the invoice type. Else a desk clerk could link May at 6,200.00 to "paid" with nobody else seeing it, while giving up 1.00 at `close` needs `bill`. Every one takes `commandId`. `.link` ties an old or outside invoice to the next period in order, so history can be entered. `recurring.bill.make` joins periods "to decide" and charges of one customer, entity and currency in one draft; drafts that exist are combined by TFIN9. The list "to decide" also names a final bill whose paper is gone, with its record. `.confirmTax` changes the draft's line first and the charge after it; killed in between, posting is still refused. Events: `recurring.period.billed { agreementId, from, invoiceId }`, `recurring.agreement.changed { id }`, `recurring.charge.changed { id }`.

### 5.2 Rental: `packages/server/src/rental/`

The unit (`ports/units.ts`): offer asks whose it is, start whether it is here (D29); start, exchange and return give the reading to the unit too (`addUnitReading`, one key per stay and moment), in the same change. Our own rental is locked first, then the units by `lockUnits`, both of them in an exchange, then TSAL1's holds.

Terms (`kind: 'rental'`): price per day, week, month or period; billing rule, timing, lead; usage (measure of the unit's class, included amount per day, period or whole, extra price per step of 1, 10, 100 or 1,000); deposit; own risk and what is covered; delay; early return (`credit`, `none`, `noticeDays`); a text on the state at return; own clauses; files.

| Procedure (feature `rental.core`) | Does | Class |
| --- | --- | --- |
| `rental.price { rateId or price, from, to }`, `rental.check { unitId, from, to }`, `rental.terms.get`, `rental.terms.defaults { unitId }`, `rental.agreements.get` | read | read |
| `rental.agreements.create { customer or contact, unitId, from, to?, rateId?, persons, commandId }` | a draft with its copy of the terms | saves |
| `rental.terms.set`; `rental.offer { id, expiresAt }`, `.withdraw`, `.cancel` | the price and terms of the draft; holds the unit, makes the paper through TSAL3 and TSAL4 | asks |
| `rental.start { id, at, usage }`, `.extend { id, to }`, `.exchangeUnit { id, unitId, at, usageIn, usageOut }`, `.changeTerms { id, from, … }`, `.return { id, at, usage }` | the life of the rental; new prices for a rent by cover: `terms_fixed` (D14) | asks |

On TSAL4's event "signed" (electronic or paper), one change: terms `signed`, hold confirmed, billing agreement made, state `signed`. `rental.extend` checks and changes the hold, moves the end of the billing agreement, and writes a new version of the terms; whether that needs a signature is the setting `rental.extensionNeedsSignature` (default no).
`rental.return` ends the hold once: the second call answers the first one's result and TSAL1 is not called again.

### 5.3 Costs passed on (TRNT6)

`recurring.recharge.candidates { purchaseInvoiceId?, customerId?, undecided? }` (read), `recurring.recharge.decide { lines: { purchaseLineId, billable, customerId?, agreementId?, markupPercent?, taxCode?, productId?, reason? }[] ≤ 200, commandId }` (asks). Only lines of a **posted** bill can be decided, so the amount cannot change afterwards. No row means undecided; `billable: false` is a decision and never reaches a draft. The agreement must be of the bill's own legal entity (`other_entity`). A decision can change while its charge is pending or "to decide" (D7).
Tax: the sales code of the seller's pack with the same category and rate class as the bill's line on the charge's day (`findTaxCode`); none, or a purchase kind such as import or reverse charge: `tax_code_required`, a person chooses. Account: `productId`, default the setting `recurring.costProduct`; the product holds the revenue account (T18A). A credit note from the supplier for a line sets its pending charge to `issue: 'cost_credited'`; if it was billed, the person who decided gets a notification.
The supplier's bill itself is not sent to the customer (it shows the purchase price); the charge keeps a link to it for staff.

### 5.4 Return and final bill (TRNT3)

`rental.condition.start { rentalUnitId, moment }`, `.complete`, `.compare { rentalUnitId }` (pairs handover and return by section and item key of the same `templateVersionId`, and lists what has no partner), `rental.evidence.linkCreate { rentalUnitId, moment }` → `{ url, until }`, `.linkRevoke`, `rental.damage.decide { id, decision, covered, charged? }` (`open` again too), `rental.correctReturn { id, at?, usageIn?, reason }`, `rental.condition.leaveOut { rentalUnitId, moment, reason }`,
`rental.finalBill.preview { id }`, `.make { id, commandId }`, `.void { id, reason }`, `rental.close { id, reason? }`. Compare and preview are `read`; the rest asks. `correctReturn` that makes the day earlier or the reading lower takes money off the bill and needs the action `bill`, as `close` with open money does. `make` refuses with: `damage_undecided`, `open_draft` (with ids), `not_returned`, `usage_missing`, `checklist_incomplete` (with the moment and the points that are open), and `settled` when a final bill stands and none of its papers is gone (D17: else it makes that one). `correctReturn` and a new decision on a damage work before the final bill and while its closing invoice is gone; the day `at` only without a settlement (`settled`). `void` only when no credit note is posted and each document is a deleted draft or, for the closing invoice, credited in full. `close` refuses `to_decide` (D7), `document_open` while a paper of the settlement is a draft, and, without a reason from a holder of `bill`, `document_gone`, `credit_left` and money that is still open; the reason waives what is on a paper that is gone. The closing invoice is registered as the draft source `rental` without `moved`, so it cannot be combined with others.
Job `rental.deposit.use`, on `invoicing.document.posted` of a settlement's document, and queued by `make` itself when there is none: waits until all are posted (a paper that is gone counts as not posted until it is made again or given up with `close`), writes `deposit_uses` with a `newId()` per open invoice, then calls `applyAdvances` for each with `source` = the rental, which a job must pass; five tries, then `failed` and a notification. `none` only when nothing of the rental is open or no deposit was taken.
**The checklists.** `startChecklist` with the stay as subject, one per moment; our action's `run` calls `addChecklistPhotos`; `make` calls `lockChecklist`, so evidence can still come after the handover and nothing after the bill. A checklist that was begun and not finished cannot be locked (part 50: `not_complete`): a person finishes it, where a point can no longer be answered with "not applicable" and a note, or leaves it out with a reason (`.leaveOut`: it is taken off the stay and kept). A return link made early closes when the time after the real return is over (setting, 24 hours): the `view` decides. They are not attached to the unit, whose later renters' staff need not see them. A corrected reading is given to the unit as a new one; the first stays in its history.

### 5.5 Storage (TRNT4), `packages/server/src/storage/`

| Procedure (feature `storage.core`) | Class |
| --- | --- |
| `storage.codes.resolve { code }` → set, piece, owner kind, present place; `storage.places.tree { branchId }`, `storage.places.free { branchId, kind? }`, `storage.sets.get`, `storage.counts.get` | read |
| `storage.intake { unitId or unit, holder: 'own' or the customer, pieces, placeId, fromUnitId?, commandId }`, `storage.pieces.set`, `storage.photos.add { code, fileId }`, `storage.reserve { unitId, placeId, until }`, `storage.release`, `storage.products.setPlace { warehouseId, productId, placeId }` | saves |
| `storage.places.set { placeId, holds?, blocked? }`, `storage.move { unitId, placeId, occupant?: { unitId, placeId }, commandId }`, `storage.checkout { unitId, onUnitId? or to: 'owner' }`, `storage.counts.start { branchId, placeId?, olderThan?, ownerKind? }`, `.scan { countId, code, placeId, byHand? }`, `.resolve`, `.close`, `storage.stockScan { moveId, code, quantity? }` | asks |

A code is what the automatic number gives (`S` and digits); the printed square code is the workspace's address with it, so any phone opens it. The code is no secret: after sign-in the caller's own rights decide. New print block `print.labels` (`packages/print/src/blocks/labels.ts`): one label per child record of the printed one, with code, chosen fields and date, on a sheet of set size; places use the existing `print.barcode`.
**Places of products.** TRNT4 gives TWRK4's `setPartPlaces` a function that answers the usual place of a product in a warehouse, as its full name. Neither track needs the other: the later one makes the connection.
A value for a group is stored on every piece of it, so front and rear stay apart and each can be filtered (D20b). `storage.checkout` to the owner ends the holding in the same change (`changeUnitHolder`, `to: null`); so it takes `lockUnits` before the place and the stay; onto a unit it writes only stays.

### 5.6 Storage agreements, exchange, fit (TRNT5)

`storage.agreements.create`, `.offer`, `.renew { ids ≤ 200 }`, `.end` (called again it makes only the paper that is gone, D17), `.close`; `storage.agreements.due { season }` (read: not billed yet); `storage.exchange.plan { agreementId?, workOrderId (opened with part 54's `work.orders.open`), onUnitId, outUnitId, inUnitId, inPlaceId, plannedFor }` (reserves the place), `.make { id, commandId }`, `.cancel`; `storage.fit.find { unitId, branchId?, ownerKind }` (read),
`storage.fit.addToOffer { offerId, unitId, price }` (into a unit of ours, or sold by itself: D26). "Create drafts for the season" is `recurring.run` with the ids of `.due`.
`exchange.make`, one change through `writes.ts`: lock the exchange, then the places by id, then both sets' stays by id (D21); check that the outgoing set stands where planned and the place is reserved for the incoming one; end the outgoing stay and open one on the unit; end the incoming set's stay on the unit and open one in the place; the exchange `done`; event `storage.exchange.done`. We listen to `work.order.moved`: a cancelled order cancels a planned exchange and frees the place. If the old place is wanted for the incoming set, the plan names it and no reservation is needed: the ends are written before the new rows.
`storage.renewals` (daily job) asks in time: a notification `notice_days` before the end; `ask` (default) asks; **nothing goes on by itself and nothing ends by itself** (the published default of C55-3; decided by the chain session of chain F on 25 December 2026). When nobody answers, **nothing is drafted at the old terms** and the agreement is not ended: it stays `signed` and stands, each day until a person has decided, on the list "no answer, goods still here" of the page "Season" (without goods here: "no answer"), with one notification to the responsible person. `storage.checkout` and every handing out of a set show the open question before the goods go. A person bills the time that passed, at the old terms or at new ones (`agreements.billUnanswered { id, terms: 'old' | 'new', commandId }`, with the action `bill`), renews the agreement, or ends it. **Never a free season unnoticed**: the number of agreements with goods here, no billed period for the running season and no open entry on that list is 0 (KRS13). Example: 1,000 agreements at 80.00, 50 without an answer and their wheels still here: 0 drafts, 50 lines on the list worth 4,000.00, instead of 50 ended agreements and a winter for nothing, or 50 bills nobody agreed to.

### 5.7 Client

Hooks `useRecurring`, `useRental`, `useStorage` in `packages/blocks/src/hooks.ts`, each an optional member of the block runtime; blocks and pages in section 7.

**Modules** (`templates/modules/<key>/`, D28). Keys of roles and pages are unique over all layers, so each begins with its module's key.

| Module | `requires` | `when` | Record types | `extensible` | Tables that count as data | Roles |
| --- | --- | --- | --- | --- | --- | --- |
| `billing` | none | none | none | none | `recurring_agreements`, `recurring_charges`, `recurring_recharges` | none: the pages follow the rights on invoices and bills |
| `rental` | `billing`, `unit` | none | `rental`, `rental_unit`, `rental_person`, `rental_rate`, `rental_damage` | `rental_person`: class `null` | `rental_settlements` | `rental_manager` for admins (all, `bill` too); `rental_desk`, `rental_viewer` to choose |
| `storage` | none | D28 | `storage_place`, `storage_piece`, `storage_placement`, `storage_count`, `storage_count_line`, `storage_agreement`, `storage_agreement_unit` | `storage_piece`: class in the field `class_key` | `storage_exchanges`, `storage_uses`, `storage_product_places` | `storage_manager` for admins (all, `bill` too); `storage_keeper`, `storage_viewer` to choose |

Our roles have rules for the types of their own module only; that the desk sees units comes from the role sets of the packs (`rental_desk` with `unit.unit_viewer`, `storage_keeper` with `unit.unit_stock`).

**Sections** (`packages/industry-packs/src/sections/rental.ts`, `storage.ts`; `rental/pack.ts` and `storage/pack.ts` only read them, by the class of the unit; `packSection` comes with TIP8 (moved from TIP4, part 48 section 16): until then they answer the neutral value. The last track of each module puts the real call in if no earlier one did, and proves it with a company of cars and boats: TRNT3S05 for `rental`, TRNT5S02 for `storage`). Neither holds an amount: prices, deposit and own risk come from the company's price list or are typed.
- `rental`: whether persons must be checked, days or blocks of 24 hours, billing rule and timing, what usage is counted per and in which step, grace minutes, early return, the text on the state at return, the points of the two checklists. Neutral: persons not checked, calendar days, calendar month in advance, no usage, 60 minutes, credit, three points (Q55.60).
- `storage`: `seasons` (yearly dates) and per class positions with groups, measures (`{ field, per: 'piece' | 'group' | 'set', required }`, fields the pack put on `storage_piece`) and `fits` (`{ unitField, pieceField, how: 'same' | 'at_most' | 'at_least' | 'within', by? }`, a closed list our code judges). `'*'` is for classes the company added itself. Neutral: every class can be stored as one piece, no measures, seasons 1 April and 1 October.

**Words**: `rental`, `renter` (`src/words/rental.ts`), `stored_set`, `storage_place` (`src/words/storage.ts`), used as `$t(words:rental.many)`, never right after "a", "an" or "the". `billing` needs none.
**The three packs**: `billing` in all three; `vehicles` also `rental` and `storage`, with the storable class wheel set; `boats` also `storage`, with the storable class mast and sails.

**Panels** (`registerRecordPanel`; absent, not empty, when a need is not met; the procedure refuses all the same):

| Panel | On | Order | Needs | Track |
| --- | --- | ---: | --- | --- |
| `recurring.billing` | `customer`, `person` | 42 (part 54's `work_orders` has 40) | type `invoice` | TRNT2 |
| `recurring.recharge` | `supplier_bill` | 40 | field `net_total`, type `purchase_invoice_line` | TRNT6 |
| `storage.set` | `unit` | 64 | type `storage_piece` | TRNT7 |
| `storage.fit` | `unit`, `offer` | 66 | type `storage_piece` | TRNT5 |
| `storage.exchange` | `work_order` | 40 | type `storage_agreement` | TRNT5 |

The pages of a rental and of a storage agreement are ours: our blocks stand on them as nodes with their feature key. The rental's page also has the block `module_panels` with `on: 'rental'`, for the panels of others (TFIN6's deposit).

## 6. Isolation, sign-in and permissions

**What changes.** Twenty new tenant tables; system writes from two new files; one new way in for outsiders (the action `rental.evidence` of TPREP4's links); a new named action `bill` on `rental` and `storage_agreement`.

- Amounts of the engine are shown only to a caller who may read the invoice type with `net_total`, `tax_total`, `total` and the line's `net_amount`, the four T15I asks for. Cost and markup of a passed-on cost only to a caller who may read `net_amount` of the bill's line; the customer's charge never holds the cost. Hidden rental money fields are left out of terms, price, preview and settlement too, in the API, lists, export, PDF and the assistant.
- The writing functions of part 48 ask nobody's rights, so we do: intake of an unknown unit needs `create` on `unit`. Whose a unit is, is judged for the person who asks: hidden from them, it is `holder_unknown` and they can neither rent it nor take it in. A cost the caller may not see is absent from fit, offer and answers, never 0.
- Sets of other branches: the unit's own rules decide. `codes.resolve`, `place_taken` and `check` say "taken" without naming what the caller may not read.
- `rental/writes.ts` and `storage/writes.ts` are the only new importers of `@erp/records/system`.
- **Personal data.** Names and telephone numbers carry the tag `personal`, so the platform's erasure of a person (part 12, 2.33) reaches them; T15I's posted invoices stay. Pictures of a checklist are TPREP1's: that erasure must reach them too, with an audit row, as the only way a picture from a link ever goes. How long they are kept is a line for the lawyer.

| # | Case | Must hold | Track |
| --- | --- | --- | --- |
| 1 | Tenant A's agreement, period, charge, terms, rental, damage, settlement, link, place, piece, stay, count, exchange id used by B | `NOT_FOUND` | each |
| 2 | A source record the caller cannot read; a customer or invoice of another branch given in `create`, `link`, `bill.make` | `NOT_FOUND` | TRNT2 |
| 3 | A member without create on invoices starts, changes, bills or waives | `FORBIDDEN` | TRNT2 |
| 4 | A role with hidden `total` calls list, preview, origin, terms, statement | no amount anywhere | TRNT2, TRNT1, TRNT3 |
| 5 | Setting `state`, `actual_end`, `rate`, a stay or a count result through `records.update` or `importCsv` | dropped or refused | TRNT1, TRNT4 |
| 6 | Changing signed terms by any path, SQL as the app role included | refused by the trigger | TRNT2 |
| 7 | The link of rental X with the checklist, file or unit of rental Y of the same tenant and of the same unit; a changed, ended or revoked link; the handover link used at return | nothing found, nothing written | TRNT3 |
| 8 | What the link shows: price, names, remarks, staff photos, earlier customer's photos of the unit | none of them; nobody can remove or replace a picture from a link | TRNT3 |
| 9 | A file through the link that is no picture, over size, over number, infected | refused; not shown before the scan | TRNT3 |
| 10 | Someone without rights on purchasing decides or lists costs; markup read from a charge, an invoice, an export | refused; absent | TRNT6 |
| 11 | A customer's set offered for sale, added to an offer, given a stock move, counted in stock value | refused; value 0 | TRNT4, TRNT5 |
| 12 | A code of another tenant scanned; codes tried one after another | not found, and the same answer for "hidden" | TRNT4 |

**What the independent reviewers examine** (Fable, high; `autobuild/COORDINATION.md` section 13): TRNT2: `draftNext`, `makeBill`, the triggers, amounts hidden (money). TRNT1: the price, the change at signing, the guard of `rt_rental` (money). TRNT6: cost never leaks, a line passed once (money, permissions). TRNT3: the link and its cases, the settlement, the deposit job (isolation, money). TRNT4: `storage/writes.ts` as a new system writer (permissions). TRNT5: the price fixed at signing, the cost moved at acceptance (money). TRNT7 has only screens; Opus.

**Frozen clauses changed.** `docs/contracts/permissions.md` 6.1 and 6.2 and `system-importers.allow.json`: two entries, `packages/server/src/rental/writes.ts` (TRNT1: "the state, dates and money of rentals") and `packages/server/src/storage/writes.ts` (TRNT4: "where stored goods stand and what a count found"). `docs/contracts/tenancy.md` 1.4: "no `DELETE`" on the tables of section 3, because a period, charge, signed term or stay is ended and never removed. `packages/blocks/src/contract.ts`: optional members `recurring`, `rental`, `storage` of the
block runtime, because a block gets data only through hooks. The country pack's closed format gets the optional section of D9a (TRNT3). Each with its `- CONTRACT` line and the review of its step.

## 7. Screens

At release nothing is noticed: every key is off. A page load makes no more requests and loads no more code (KRS6): each block is loaded when a page has it. The look is `autobuild/designs/vanyre/`; the boards named are its mock-ups.

**The same for all.** Pages, menu lines and views are objects of the module's layer (5.7); texts come from the catalog, with the pack's words. States: *empty* says what to do first and offers that action; *loading* is the block's skeleton; *no right* shows the platform's text and no hint of what is hidden; *error* names the refusal in words with "try again" and keeps what was typed; *module locked* is the menu's lock of the platform. A hidden amount is left out, column and all. A change that asks shows
what will happen before it happens. On a phone lists become cards, drawers fill the screen, and the main button stays at the bottom.

New blocks exist only where data is not in records or a change is more than saving a record; they are drawn with the parts of `@erp/ui` the list, detail and form blocks use.

| Screen | Who | What it does | On a phone | Made of | Procedures | Step |
| --- | --- | --- | --- | --- | --- | --- |
| Billing of a record | sales, office | rule, lines, next periods with amounts, billed periods with invoice and state, charges; change, pause, end in a drawer | periods as cards | new block `recurring.billing`, a panel on the customer's page and a node on ours; boards 24, 25 | `recurring.agreements.*`, `.periods.*`, `.charges.*` | TRNT2S13 |
| Billing overview | invoicing people | three tabs: due now (choose, make drafts), to decide (bill again, skip; final bills whose paper is gone), waiting charges and tax to confirm | read and decide; no selection of many | new block `recurring.overview`, a page of `billing`; boards 13, 24 | `recurring.run`, `.bill.make`, `.periods.*`, `.charges.*` | TRNT2S14 |
| Rentals, calendar, price lists | counter, manager | list with views (out, late, coming, to settle), calendar of rentals, price lists | list and day view | blocks `list`, `calendar`, `form`, `detail`; boards 13, 23, 25 | record store | TRNT1S11 |
| A rental | counter | persons, terms, price and clashes while typing, offer, state, coming bills | in steps, one part at a time | new block `rental.agreement` on a `detail` page; boards 24, 25 | `rental.agreements.*`, `.terms.*`, `.price`, `.check`, `.offer` | TRNT1S12 |
| Start, extend, exchange, return | counter, outside at the unit | one drawer each: time, reading, what follows from it | made for the phone first | the same block; board 25 | `rental.start`, `.extend`, `.exchangeUnit`, `.return` | TRNT1S13 |
| Costs to pass on | purchasing, office | lines of posted bills without a decision; billable or not, customer, markup, tax | cards | new block `recurring.recharge`, a page of `billing` and a panel on the bill's page; board 13 | `recurring.recharge.*` | TRNT6S06 |
| Handover and return side by side | counter | checklists of both moments (TPREP1's block to fill them in), pairs of pictures, "only at return", set a picture aside, leave an unfinished checklist out, link as a square code | one pair at a time | new block `rental.condition`; board 24 | `rental.condition.*`, `.evidence.*` | TRNT3S11 |
| The customer's page | the customer, without account | the pictures asked for, take or choose, sent and checked, closed | phone only | a component in TPREP4's page `/a` | TPREP4's `view` and `run` | TRNT3S12 |
| Damage and final bill | who has `bill` | damages with cost and decision; preview, make, undo, make again a paper that is gone, correct the reading; what is due or goes back; close | read and decide | new block `rental.final_bill`; boards 24, 26 | `rental.damage.decide`, `.correctReturn`, `.finalBill.*`, `.close` | TRNT3S13 |
| A stored set | storeroom | whose, pieces with measurements by group, place, history, pictures, labels | yes | new block `storage.set`, a panel on the unit's page; board 24 | `storage.sets.get`, `.pieces.set`, `print.render` | TRNT7S01 |
| Take in a set | storeroom | whose, class, measurements, place, pictures, labels, in five steps; goes on after an interruption | made for the phone first | drawer of `storage.set`; board 25 | `storage.intake`, `.photos.add`, `.places.free` | TRNT7S02 |
| Places | storeroom, manager | tree by branch, free, reserved, taken; add, rename, holds one or many; move with the question for the set that stands there | tree one level at a time | new block `storage.places`; boards 13, 25 | `storage.places.*`, `.move`, `.reserve` | TRNT7S03 |
| Scan | storeroom | camera or typed code; opens the set and its place; then move, picture, out | phone; at a desk a hand scanner types into the field | new block `storage.scan` with `CodeReader` (TIP10) | `storage.codes.resolve`, `.move`, `.checkout` | TRNT7S04 |
| Count | storeroom | choose a place, scan one after the other, see what is left; go on where one stopped | phone | new block `storage.count` with `CodeReader` | `storage.counts.start`, `.scan` | TRNT7S05 |
| Result of a count | manager | differences with a decision and note each, close; products by scan into T16C's count | cards | the same block; board 13 | `storage.counts.resolve`, `.close`, `storage.stockScan` | TRNT7S06 |
| Stored goods, own and customers' | all | lists by whose they are, class, place, days since they came (`received_on`), missing; menu and settings of the module | cards | blocks `list`, `tabs`; boards 13, 21 | record store | TRNT7S07 |
| Storage agreement and season | office | sets, terms, offer, seasons billed; season page: not billed yet, renewals, make drafts for many | read | new block `storage.agreement`; boards 24, 13 | `storage.agreements.*`, `recurring.run` | TRNT5S11 |
| Exchange at the job | workshop | the job, scan what goes out and what comes in, place, one button; result and labels | phone | new block `storage.exchange` with `CodeReader`, a panel on the job's page | `storage.exchange.*`, `storage.codes.resolve` | TRNT5S12 |
| Sets that fit | sales | on a unit or offer: what fits, where it is, price, add | cards | new block `storage.fit`, a panel on both pages; board 13 | `storage.fit.*` | TRNT5S13 |

The pages of a unit, a customer, a supplier bill, an offer and a job belong to others, who put the block `module_panels` on them; ours can be opened without them. The stop for all is a staff screen of TBUY6. **Browser tests:** one short path per track (`e2e/recurring.spec.ts`, `rental.spec.ts`, `rental-evidence.spec.ts`, `storage.spec.ts`, `storage-agreements.spec.ts`), each with a page for `pnpm test:a11y`; every state, right to left and the phone's width are component tests. The time limit is not raised.

## 8. Stand-ins and lines for `docs/HUMAN_TODO.md`

No supplier of our own. Signing is part 52's, deposits and payments part 53's, partner links part 50's; every port has a stand-in (`ports/*.stand-in.ts`) that keeps the neighbour's promises (for example refuses a second overlapping hold). Lines: an accountant confirms, per country in use, the tax date of rent billed ahead (D9), the tax on damage, own risk and a late return (nothing is assumed: D9a),
and how a held deposit is booked; a lawyer confirms, per country, terms for private customers (own risk, delay, renewal, notice, goods not fetched, how long pictures and names of renters are kept); one real label printer and one real phone.

## 9. Scale and reliability (`autobuild/COORDINATION.md`, section 15)

| Question | Answer | Proof |
| --- | --- | --- |
| 5,000 tenants | One small job per tenant and hour; with nothing due, one indexed query per legal entity. Peak on the 1st: 100,000 drafts at an estimated 60 ms are 25 minutes for one worker with four places; at KRS4's limit of 100 ms, 42 minutes. | KRS3, KRS4 |
| Killed half-way, run twice, two at once | Each draft, exchange, final bill and return is one transaction; the keys of section 3 hold what code could forget. The deposit and the use of a set repeat with fixed keys. | KRS1, KRS7, KRS8 |
| Down for days | D8: every missed period, in order, once | KRS1 |
| Cost for normal pages | none | KRS6 |
| Off for one tenant | the feature key, 30 s; open links stop, jobs stop, nothing is lost: periods are made up when it is back | KRS9 |
| Off for all | TBUY6's stop, 10 s, no deployment | KRS9 |
| A neighbour is down or off | the port answers `not_available`; what does not need it goes on (a final bill without a deposit says `failed` and is repeated) | tests of each port |

### Measurements

| KPI | What | Target | Track, command |
| --- | --- | --- | --- |
| KRS1 | 200 agreements of all rules over 24 periods, four workers at once, killed at each of 8 points, every run twice, one gap of 40 days; the draft's `net_total` equals the period's `net` | 0 double, 0 missing, 0 drafts without a period | TRNT2, `pnpm test packages/server/test/recurring/once.test.ts` |
| KRS2 | 20,000 generated agreements against a slow reference that walks day by day; one to three changes in one period, one of them back; E1 to E3 | 0 differences | TRNT2, `pnpm test packages/recurring/test` |
| KRS12 | 20,000 random histories of an agreement in memory, both kinds of rent, and 200 on the database (D6 "Proof"): live invoices less credits against what the terms cost, the nearest amount where a person gave or kept back; 620.00 and not 0 after a full credit by hand; T15I's `creditAmounts` accepts every credit note; the old faults, put back, are found | 0 differences | TRNT2, `pnpm test packages/server/test/recurring/history.test.ts` |
| KRS3 | The job with nothing due, tenant with 1,000 agreements | ≤ 20 ms at p95, 1 query per entity, index only | TRNT2, `pnpm kpi:recurring --only KRS3 --gate` |
| KRS4 | One draft with 5 lines, in a database with 5,000 tenants and 100,000 agreements | ≤ 100 ms at p95 | TRNT2, `… --only KRS4 --gate` |
| KRS5 | 10,000 generated final bills: billed − credited + closing equals the rent, usage, delay and damage of the signed terms | 0 differences | TRNT3, `pnpm test packages/rental/test` |
| KRS6 | Normal pages | 0 more requests, 0 kB more at start; K3, K5, K6, K7 as before | every track, `pnpm kpi:k5`, `pnpm kpi:k6` |
| KRS7 | 300 exchanges, moves and swaps on 50 places by 8 at once, killed at each point, while places change between one and many | 0 sets in two places, 0 places with two sets, 0 half exchanges | TRNT4, `…/storage/places.test.ts`; TRNT5, `…/storage/exchange.test.ts` |
| KRS8 | 100 final bills and returns, each sent three times and killed in between | 1 settlement, 1 use of the deposit, 1 release each | TRNT3, `pnpm test packages/server/test/rental/final-bill.test.ts` |
| KRS9 | Nothing is written later than | 30 s (one tenant), 10 s (all) after switching off | TRNT2, TRNT1, TRNT4, their `stop.test.ts` |
| KRS11 | The list "to decide": 60,000 periods, 500 of them hinted, a page of 50 | ≤ 150 ms at p95 | TRNT2, `pnpm kpi:recurring --only KRS11 --gate` |
| KRS10 | Scan of a code: `storage.codes.resolve` with 200,000 pieces | ≤ 60 ms at p95 | TRNT4, `pnpm kpi:storage --only KRS10 --gate` |
| KRS13 | Never a free season unnoticed: storage agreements with goods here, no billed period of the running season and no open entry on the list "no answer" | 0 | TRNT5, `pnpm test packages/server/test/storage/renewal.test.ts` |

K1, K2 and K4 stay at their gates in every track.

## 10. Examples

| Company | How it uses the part | Needs the unit record |
| --- | --- | --- |
| Caravan rental firm | E6: calendar month in advance; usage in distance; two extra drivers; photos by the customer's phone; exchange of a caravan that broke down | yes |
| Tool hire company | E3: day, week, month; measure hours or none; deposit; delay per hour; no sale module at all | yes |
| Boat yard that stores masts and sails | class "mast and sails": pieces mast, mainsail, headsail with length, area and year; one season price; a sail taken out for repair with its job | yes |
| Furniture store that keeps customers' goods | class "furniture": pieces with a photo; places room and rack; 45.00 per calendar month by `quantity` of places used | yes; no selling module |
| Tyre hotel | class "wheel set": four positions in groups front and rear; size, rim, tread depth; two seasons; exchange with its job | yes |
| Cleaning firm (not a dealer) | service contract on the customer's record: 30 days, 600.00; materials of supplier bills passed on with 10 % | **no**: TRNT2 and TRNT6 only |

Without units work: all of TRNT2 and TRNT6 (module `billing` alone); of TRNT4 and TRNT7 the places, their labels, the places of products and `storage.stockScan` (module `storage` without what stands under `when`).

## 11. What this part uses of other parts

### What this part uses of part 48

Names and rules are those of `docs/design/part-48.md`, section 10. Every call goes through `rental/ports/units.ts`, `storage/ports/units.ts` or `storage/ports/costs.ts`.

| Of part 48 | For | Tracks |
| --- | --- | --- |
| Type `unit` through the record store; `unitType(schema)`, `null`: a company without units. Fields `class`, `title`, `branch`, `holding`, `holder_person`, `holder_company`, `received_on`, `usage_measure` | lists, whose it is, is it here | TRNT1, TRNT4, TRNT5 |
| `unitHolder`, `unitHolders` (200), `unitHoldings`; `unitsJobCtx` in a job | D20, D26, D29 | TRNT1, TRNT4, TRNT5 |
| `lockIdentifiers`, `lockUnits`, `receiveUnit`, `changeUnitHolder` | D20a, a set fetched by its owner | TRNT4 |
| `addUnitReading` | start, exchange, return, a corrected reading | TRNT1, TRNT3 |
| `addUnitCost` (kind `goods`, `{ amount, currency }`, `holdingId`), `unitCostEntries`, `canSeeUnitCosts`, `moveUnitState` to `archived`; `totalsOf` of `@erp/units`; the event `unit.cost.added` in our own handler | D26 | TRNT5 |
| `inStock` of `@erp/units`; `cost_total` of the units in stock | Q55.81; which own sets can be offered | TRNT4, TRNT5 |
| Module layers, `module.json`, `composeStack` for tests | D28, 5.7 | all |
| `defineSection`, `defineWord`, `packSection(ctx, key, { classKey })`, `storable` and `fields` of a class, the three packs | D20b, 5.7 | TRNT1, TRNT2 (packs only), TRNT4; TRNT3 and TRNT5 (the real `packSection` of TIP8) |
| `registerRecordPanel`, block `module_panels` | 5.7 | TRNT1, TRNT2, TRNT5, TRNT6, TRNT7 |
| `CodeReader` of `@erp/ui` (`onCode(text)`, typed entry without a camera) | scan, count, exchange | TRNT5, TRNT7 |

We write no purchase cost, no state but `archived`, no sale period and no hold of a check.

### Of other parts not built yet

- **T15D**: the functions of its step T15DS05 (`lockDocument`, `readChildren`, `writeSystemColumns`, `insertSystemRows`, `replaceSystemRows`, `takePostingNumber`) and `documentStatus`. Asked: that `writeSystemColumns` and `insertSystemRows` also work on a typed table that is no document, with a test. T15D owns that file; TRNT1S01 and TRNT4S01 stop when it is missing.
- **T15I**: negative lines allowed, a total below zero refused, a credit note keeps the tax of the invoice, `buyer_*` with an empty `customer`. **T15Q**: `createDraftInChange` with the whole shape of `docs/design/part-53.md` 4.0. **TFIN13**: `creditInvoiceInChange` with chosen lines, `creditedLines`, `defineDraftSource`, `definePostingExtension` (key `recurring`, first in its order). **T17I**: `purchase_invoice_line` with `tax_code`, `tax_category`, `net_amount`; event `purchasing.invoice.posted`.
- **TSAL1** (`rental/ports/availability.ts`), names of `docs/design/part-52.md` 5.3, all **inside the caller's change**: `holdUnit(c, { unitId, purpose, from, to, source, saleId?, companyId?, contactId?, price?, expiresAt?, mustReturn?, replaces? })` → `{ held: true, bookingId, repeated }` or `{ held: false, reason, clashes }`; `changeHold`; `markOut(c, { source, unitId?, at })`; `releaseUnit(c, { source, unitId?, at, reason? })` → `{ released }`, 0 the second time; `availabilityOf`, `clashesOf`; `registerHoldOwner` for a hold that ends by itself. Our purposes are `rental` (`mustReturn: true`) and `offer`.
- **A set on an offer line** (part 52, A55-52-1): `purpose: 'offer'`, `source: { typeId: 'offer_line', id: lineKey }`, `saleId`; the customer's yes finds that hold and takes its end away. After the exchange of 5.6 we release it with `releaseUnit` and the same source.
- **TSAL3, TSAL4** (`ports/agreements.ts`; part 52, 6.8 and A55-52-2): TRNT1 defines the kind `rental`, TRNT5 the kind `storage`, with `defineAgreementKind`: `runs: true`, the module's feature, closed `values` (a list of units or sets with rate and deposit, the persons, the days, own risk), a tag on a value that is a cost; `read` with the person's own store and `termsNow` with the `hash` of the `contract_terms` that would be signed now. Made, signed on paper, amended and cancelled in our change with `createAgreementInChange`, `signAgreementInChange`, `amendAgreementInChange` and `cancelAgreementInChange`; the event `agreement.signed { agreementId, signedAt, subjects }` covers electronic and paper signing. `endAgreement(c, { agreementId, on })` says that it ran out: at the return of a rental, at the end or close of storage.
- **TSAL7**: the history part "a rental ended between two days" of a campaign's group, registered by TRNT1 with `defineSegmentPart` (A55-52-3); whichever of the two tracks is in `main` later writes the line.
- **TSAL6** (A00-52-2): our tables with a type and a record id (the customer of a billing agreement, `contract_terms`, the persons and the customer of a rental or storage agreement) get part 52's `registerRecordMerger`, or a line why not, when that is in `main`; the later of the two does it.
- **TPREP1** (`ports/condition.ts`), names of part 50, 5.1: `startChecklist`, `checklistOf`, `lockChecklist`, `addChecklistPhotos`, permanent section and item keys. Asked: the block that fills a checklist in, the procedure to set a picture aside, and that the erasure of a person reaches its pictures.
- **TPREP4** (`ports/evidence.ts`): `defineLinkAction`, `createActionLink` (`replaces: true`), `revokeActionLinks`, the page `/a` with our component. Our subject is a checklist, named `{ typeId: 'checklist', id }`.
- **TFIN6** (`ports/advances.ts`), names of `docs/design/part-53.md` 10.2: `requestAdvance({ kind: 'security', payer, source, … })` with `payer` = the renter, a company or a contact, and `source` = the rental; `receiveAdvance`; `applyAdvances({ invoiceId, uses, source, commandId })` (on a posted invoice it records a payment; for a contact it compares the `source`, and a job must pass it); `payBackAdvance`, `advancesOf`; safe to repeat with the same `commandId`.
- **TFIN9** (part 53, 4.8) combines drafts in one transaction: the lines keep their ids, every source is called, ours moves (D7). We do not use `defineBillingSource`: our key must be written in the same transaction as the draft.
- **TWRK1** (`ports/jobs.ts`): a work order read by the caller's store, `work.orders.open`, the event `work.order.moved`. **TSAL2** (`ports/offers.ts`): `addOfferLine(c, { offerId, kind, unitId?, into?, text?, price, cost?, hold? })` → `{ lineKey }`, only on a draft; `offerForLine(ctx, lineKey)`; the event `sale.offer.accepted` with `lineKeys`. With `into` the line says that its unit goes into another one; then part 52 moves neither state nor holder of the set, and a line without it is an ordinary sale of the set. **TFIN12** (part 53) moves the ledger value from holding to holding for a pair of `goods` entries with one source (D26). **Parts 51, 56 and 57** (a listing, a marketplace, the figures of stock and age) ask `unitHolder` before they show or count a unit as own; we give them the test `notOwnStock` to run.

### For others

`createBillingAgreement`, `addCharge`, `makeBill`, `terms` (any module); the usual place of a product through `setPartPlaces` (TWRK4; ids only, no foreign key between the parts); `ownKind` of `codes.resolve`; `settleBilling` (TBUY4 could use it). Events as named above; they carry ids only.

## 12. Inventory row, requirement, track

| Row | Its check, in our words | Requirement | Track |
| --- | --- | --- | --- |
| 15.01 | A customer's stored set cannot be offered as own stock | Q55.80, Q55.81, Q55.98 | TRNT4 |
| 15.02 | A set with different sizes per group keeps each group's measurements | Q55.82, Q55.83 | TRNT4 |
| 15.03 | An accepted sale takes one set out and changes the unit's margin, once | Q55.115 to Q55.118 | TRNT5 |
| 15.04 | A move to an occupied place needs an answer for the set there | Q55.84 to Q55.88 | TRNT4 |
| 15.05 | Each scan opens the right set and its present place | Q55.89 to Q55.92, Q55.128 | TRNT4, TRNT7 |
| 15.06 | A difference in a count leaves a record of who decided what | Q55.93 to Q55.97, Q55.129, Q55.130 | TRNT4, TRNT7 |
| 15.07 | A failed exchange leaves owners and places as they were | Q55.110 to Q55.114 | TRNT5 |
| 15.08 | A second run bills no season twice | Q55.105 to Q55.109 | TRNT5, TRNT2 |
| 16.02 | The agreement shows every person; clashes are checked before signing | Q55.30 to Q55.37 | TRNT1 |
| 16.03 | A changed standard leaves signed terms as they are | Q55.12, Q55.33, Q55.34 | TRNT2, TRNT1 |
| 16.04 | A booking at a month's end follows its rule across February | Q55.1 to Q55.4 | TRNT2 |
| 16.05 | Running again cannot bill a period twice | Q55.5 to Q55.11 | TRNT2 |
| 16.06 | A customer's link adds evidence to its own rental only | Q55.60 to Q55.65 | TRNT3 |
| 16.07 | A cost marked "not billable" stays off the customer's invoice | Q55.50 to Q55.56 | TRNT6 |
| 16.08 | An early return credits only unused rent and frees the unit once | Q55.40, Q55.66 to Q55.74 | TRNT1, TRNT3 |

## 13. Corrections

1. **TRNT2** does not need TRNT1 or T17I; it needs TFIN13 (which brings T15Q, T15I, T15D) and TBUY6. It is first in the part. **TRNT1** needs TRNT2, because signing starts the billing.
2. **TRNT6** is new: costs passed on, cut out of TRNT2, because it alone waits for supplier bills.
3. **TRNT4** also needs TSAL1 and TIP3, against which row 15.01 is proven, and TBUY6. It has no camera: the code reader (TIP10, once TIP6) is needed by TRNT7 and TRNT5. **TRNT7** is new: its screens, because together they would be 23 steps. **TRNT5** also needs TSAL4 for signing.
4. The part is 101 steps, not 57 (96 before TRNT2S08 and TRNT2S09 were cut in three each and TRNT3S08 in two on 25 December 2026): 21 of them for the screens that the first cut left out, the others for the engine's own proofs, the link's cases and TRNT6.
5. **Hold.** No track of parts 49 to 57 starts before TIP2 and TIP8 are in `main` or in the lane as code. The logic of TRNT2 and TRNT6 uses nothing of part 48, their screens use TIP8 and TIP14; TRNT4S02 uses nothing of it either. TWRK4 does not need TRNT4 (part 54, A55-1: yes).
6. `docs/design/part-15.md` lines 64 and 65 leave recurring invoices "to a workflow". A workflow cannot prove one invoice per period; this engine replaces that remark.
