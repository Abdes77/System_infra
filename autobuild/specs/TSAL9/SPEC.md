# Spec of track TSAL9: a thing taken in part payment

Part 52 (`docs/design/part-52.md`, sections 3 (D17), 4, 5.2, 5.4 (A49-52-1), 6.3 ("Part payment"), 6.12, 16 (screen 7)). A customer pays part of the price with a thing of their own. The offer shows what we give for it, the loan on it that must be paid off, and what is left to pay (build report 09.03). The purchase itself, its papers, tax and money are part 49's.

Step ids are `TSAL9S01` and so on; requirement ids `Q52.<n>`. Migrations 5224, 5225. Feature key `sales.part_payment`. Branch `claude/final-build-tsal9`.
Needs: TSAL2 and TBUY3 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- TSAL2 (its spec, Q52.205, Q52.206, Q52.218, Q52.221, Q52.240): `defineOfferPart({ key, copy, check, freeze, terms, atAnswer, erase })`, `definePrintData`, the module's print template for an offer, `sales.offers.preview`, `offerForCustomer` with `parts`; `answerOffer` returns a refusal of a part and keeps the caller's change.
- TSAL0 (designed) makes the core of followers (`wantFollow`, `defineFollower`), `privacy/erasers.ts`, `redactLater`, `jobs/after-restore.ts`, the package `@erp/sales` and `tools/kpi/sales.mjs`; TSAL8 the table `sale_follow`. `others` is named in design 4.4. `defineOther({ key, run })` in `packages/server/src/sales/others.ts` is made by TSAL5 or this track, whichever is first; the second only registers its part.
- Part 49 (designed, TBUY1, TBUY3): the case `buying_case` of kind `part_payment` with the states `open`, `offered`, `agreed`, `ordered`, `taken_in`, `declined`, `lost`; its seller, legal entity, currency, `offered_price` with `offer_valid_until`, `agreed_price`; loan (`loan_lender_id`, `loan_reference`, `loan_amount`, `loan_valid_until`); what it pays for (`sale_type_id`, `sale_id`), frozen from `agreed` on.
- `openCase(ctx, input)` opens a case and commits by itself. `partPaymentTerms(ctx, caseId)` gives value, loan, what it pays, shortfall and `termsHash`. The hash is made of the subject, price and currency, lender, loan amount and **what the unit pays for**; `agree` stores it, `takeIn` and the settlement compare it.
- `linkCaseToSale(c, { caseId, saleTypeId, saleId: string | null })` → `{ linked }` and `partPaymentTermsInChange(c, caseId)` are asked of TBUY3 (A49-52-1). The first writes what the case pays for, null takes it away, and `case_linked` answers when it names another sale. If TBUY3 is in `main` without them, S02 writes both in part 49's package.
- The money is set off by part 49's settlement: only between the same party, legal entity and currency, and only where the country pack has a rule for it (`country_rule_missing`).

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; records only through the record store; times in UTC, a calendar day in the legal entity's zone; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`. Filters and conditions are JSON with closed fields.
- Order inside a procedure of ours: feature on; read the record with the **person's own** store (else `not_found`); the named action; lock; look again; write through the area's `system.ts` (the only file of the area that may import `@erp/records/system`); audit row and event in the same change; read the answer with the person's own store. A command that can be sent twice carries `commandId`.
- **Locks, always in this order:** link row, sales by id, offers and lines, agreements by id, signature request, customer, identifiers, units, `unit_bookings`, `sale_units`, the rest. What is called from the change of an invoice, a unit or a stock balance takes no lock on a sale: it wants a follower. Nothing of part 15 is called while a unit is locked.
- What follows from a sale in another module goes through `sale_follow` (design 4.4): the row in the change, the work in the follower, which reads the world as it is. No job carries the work itself in its payload. A job may be killed at any point and may run twice; what leaves our house has a key of ours and is asked for before a second try.
- **An account that does not pay** (TSAL0, Q52.022): in a workspace that is `restricted` or `shut` our jobs write, send and end nothing and take it up when it is open again; only what has already happened outside is written down. Each job of this track names `account: 'waits'` or `'records'` as the table "Which job waits" in design 6.11 says; what has a time limit registers `onReopen`.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`) with the restore kind of design 4, in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. A typed table also has its entry in `packages/records/src/model/typed-tables/`. Migrations are additive and use this track's numbers only.
- A table that holds a person's data has its line in the eraser of design 4.5 in the same step, with a marked value in KSAL13.
- Every procedure and block names its feature key; new keys start off. Every procedure has a K1 and a K2 case and a row with its class (design 6.12) in `packages/server/src/assistant/rules/` (if part 46 is in main; else the row waits in the branch notes and the closing step says so).
- Neighbours are called only through the area's `ports.ts`, which has a stand-in for each. The first thing a step does with a neighbour is to check the names in design section 5 against the code in `main`; a difference is written into `docs/DECISIONS.md` and changes that file only.
- Cost, margin and margin share carry the tag `unit_cost`. No total, sort, filter, error, event, log, PDF or link gives them to who may not see them.
- Neutral words in code, data and keys (check `neutral-words`); an industry's word only in its pack. Built-in text from the catalog; labels are language maps.
- **A screen is built with its feature**: the parts of `autobuild/designs/vanyre/`, every state (loading, empty, error, locked, no right, not connected), `can` from the server, from 360 points and on a desk, both text directions, keyboard and screen reader, texts in the catalog, a case in `pnpm test:a11y`. One browser file per screen with one flow in it; the track adds at most 60 seconds of browser time; the other states are component tests. No line goes into `autobuild/UI_DEFERRED.md`.
- Events and logs carry ids and states, never text, names or amounts.
- Lists are paged by id, never by a time alone (board orders 448, 460).
- Lists that several tracks add to get one line, in the order of the key.
- A step's protect list names only paths that `git ls-files` shows when the step starts. Paths in this page marked "new" exist only after their step.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, the KPIs below, K1, K2 and, with migrations, K4, with the current `main` merged in.

## Requirements

- **Q52.901 The row.** `tenant.offer_part_payments` (5224, `restore`): `tenant_id`, `id`, `offer_id`, `position` smallint 1 to 3, `case_id` uuid, `thing` text (200, the title of the thing as the customer reads it), `currency`, `value`, `loan`, `counts`, `shortfall`, `paid_out` bigint, each 0 or more, `case_terms_hash` text, `read_at`. Unique `(tenant_id, offer_id, position)` and `(tenant_id, offer_id, case_id)`; index `(tenant_id, case_id)`. Checks: `shortfall = greatest(loan - value, 0)`; `counts + paid_out = greatest(value - loan, 0)`. No foreign key to the case. A trigger refuses every change unless the offer is a draft (`offer_frozen`), but for `erp.sales_erase`, the restore's swap and the purge.
- **Q52.902 The arithmetic.** `partPayment({ total, parts: { value, loan }[] })` in `packages/sales/src/part-payment.ts` (new, pure, whole minor units) → per part `counts`, `shortfall`, `paidOut`, and `stillToPay`. In the order of the positions `counts` is the smaller of what the value leaves after the loan and what is still to pay; the rest is `paidOut`. `stillToPay` is the total less all `counts`, never below 0. A shortfall is never added to it: part 49 bills it apart. Example: total 300,000.00, value 120,000.00, loan 45,000.00: counts 75,000.00, still to pay 225,000.00. With a loan of 150,000.00: counts 0, shortfall 30,000.00, still to pay 300,000.00.
- **Q52.903 Total and tax stay.** Nothing of this track is a line, a discount or a tax. `net`, `tax`, `total`, the approval and the invoice are the same with and without a part payment.
- **Q52.904 Choosing it.** `sales.partPayment.set` `{ offerId, expectedVersion, parts, commandId }` takes the whole list, 0 to 3, for a draft. A part is `{ caseId }` or `{ open: { … } }`, the latter with the input of `openCase` less kind, seller, entity, currency and source, which come from the sale. It needs the right to change the sale, to read the case and, to open one, to create a case. Refused: `not_found`; `part_wrong_kind`; `part_other_party` (the seller of the case is not the sale's customer, else its contact); `part_other_entity`; `part_other_currency`; `part_case_over` (`declined`, `lost`, `ordered`, `taken_in`); `case_linked` (it pays for another sale); `country_rule_missing`; `part_twice`.
- **Q52.905 One case, also after a stop.** `openCase` commits before our change. The port `openPartCase` therefore looks first for a case of kind `part_payment` whose source is this offer and this `commandId`, and opens one only when there is none.
- **Q52.906 The case knows its sale from the start.** `.set` calls `linkCaseToSale` in its own change, so that the hash the customer sees is the one part 49 will compare. A case that is `agreed` and names no sale is refused as `part_agreed_alone`: naming one now would change the hash of a signed paper. A part that no draft and no `sent` version of the sale carries any more is let go with `saleId: null`, by `.set` or, when the version sent before still had it, by the sending of the next one: until then the customer may still say yes to it. An `agreed` case stays linked, its paper is signed; part 49's `reopen` is the way, and the page says so.
- **Q52.907 The numbers.** They come from `partPaymentTerms` alone, never from the request: value (the agreed price, else the offered one), loan, `termsHash`. A case without a price yet is stored with value 0 and shown as "not valued yet". The row is calculated again at every save of the offer, since the total has changed; the terms are read again only by `.set` and by the button "read again", which is the same call.
- **Q52.908 Sending.** The part's `check` reads the terms under the lock of the case, after sale and offer and before units. Refused with the place in the list: `terms_changed` (another hash than stored), `part_not_offered` (the case is neither `offered` nor `agreed`: nobody with the right has bound the company to this value), `part_offer_ended` (`offer_valid_until` or `loan_valid_until` is past). Ends one of them before the offer's `valid_until`, the page warns. `freeze` fixes the numbers; they go into the hash of what the customer saw (`terms`).
- **Q52.909 The answer.** `atAnswer` does the same three checks for a yes. Each answers `terms_changed` to the customer ("please speak to us, this is no longer as offered"); the seller gets a notice with the true reason, the offer stays `sent`. A case that became `agreed` in between at the same price, loan and lender has the same hash and passes. A no asks nothing.
- **Q52.910 Reading without a person.** A customer's yes by link has no member behind it. `partPaymentTermsInChange(c, caseId)` (A49-52-1) beside part 49's function gives the same answer from the same code for a change of the system. It is used in `atAnswer` only, and its result never leaves the server but as a code.
- **Q52.911 After the sale is won.** `packages/server/src/sales/others.ts` (new; made here only when TSAL5 has not made it) gives `defineOther({ key, run, after? })`, handed on to `defineFollower`, for TSAL5 and part 53 too; `run` takes the sale's lock itself when it needs it. Each part is a follower of its own in `sale_follow`, kind `others.<key>`, with its own `want`, `done` and tries, so that one that fails holds up no other; what wants `others` wants them all. Here the part `part_payment` looks at the parts of the accepted offer: `linkCaseToSale` once more, which changes nothing when it is done; a case still `offered` gives its responsible person one notice "the customer has said yes, agree the purchase". It never agrees a case itself: that needs a right and an approval of part 49. A sale that is lost: `linkCaseToSale` with null for every case that is not `agreed`, so that it can pay for another sale. Lost with an `agreed` case, or called off: one notice to the same person, the case is not touched. A sale opened again before it ran keeps its cases; later, "read again" links them anew.
- **Q52.912 Reading.** `sales.partPayment.read` `{ offerId }` → `{ parts, stillToPay, can }`. Who may read the offer sees thing, value, loan, counts, shortfall, `paidOut`: they stand on its paper. `caseId`, state, days and `changed` (other terms now) only with the right to read the case; the lender and the reference of the loan never: the page of the case has them. Up to where the value may go is not shown.
- **Q52.913 On the paper and for the customer.** A print block `offerPartPayment` with data from `definePrintData`, and the same in `offerForCustomer`: under the total "You give us: <thing>, <value>", "of which we pay off your loan", "You still pay". With a shortfall: "Your loan is larger than the value; the difference is invoiced apart". `paidOut` above 0: "We pay you".
- **Q52.914 A new version.** `copy` takes the parts with their stored numbers; when the terms are others by now the page says so at once, and sending refuses until "read again".
- **Q52.915 Forgetting.** `thing` is emptied and its row stays, for a sale without an accepted offer; with one it is kept as the offer is. The case is part 49's own to forget. A line in the eraser `sales`, `redactLater` (TSAL0).
- **Q52.916 For others.** `partPaymentsOf(ctx, offerId)` → `{ caseId, value, loan, counts, shortfall, termsHash }[]`, for the agreement (TSAL3: the subject of a case with its hash) and the invoice's page (TSAL10: "a part payment will be set off").
- **Q52.917 Layer, rights, assistant.** The panel is registered for the place `offer` (order 40, needs: feature and `buying.part_payment`). No new role: seller as TSAL2, cases as part 49 gives them. `.set` and `.read` have their rows in `packages/server/src/assistant/rules/sales.ts`.
- **Q52.918 Screen.** Part payment (screen 7): choose a case of this customer or open one with class, identifier and usage; the sum as three lines; "read again" when the terms changed; the loan larger than the value in words; "not valued yet" with who is asked.

## Questions answered

- **Q52.919 Is the value a discount?** No. A price above the value is part 49's approval; a lower price for our own thing is a discount on its line and falls under the limit of TSAL2.
- **Q52.920 The value is larger than the total?** What is left is paid out by the settlement; the paper says "We pay you".
- **Q52.921 And financing?** The financing of an offer is calculated on the price and the deposit typed. The page proposes `counts` as the deposit; nothing is taken over by itself.
- **Q52.922 The sale is billed to a lender or another company?** The set-off needs the same party. The page warns when `invoice_to` is set; part 49 refuses the settlement and the money goes its ordinary way.
- **Q52.923 `sales.part_payment` or `buying.part_payment` is off?** No panel, `.set` refuses. An offer sent before is answered with the checks of Q52.909, and the follower goes on.
- **Q52.924 The case was deleted?** Part 49 deletes only `open` cases. A draft shows `part_case_over`; an accepted offer keeps its numbers.
- **Q52.925 The thing is sold by a company of the same group?** Another legal entity is `part_other_entity`; an ordinary purchase is the way.

## KPIs of this track

All with `node tools/kpi/sales.mjs --only <KPI> --gate`.

| KPI | Target | Command |
| --- | --- | --- |
| KSAL4 (part payment) | choosing, opening a case, sending, the yes and the follower stopped after each write and run again: all or nothing, one case, one link, one notice | `--only KSAL4` |
| KSAL13 (part payment) | 0 marked titles of a thing after an erasure, in rows, files and history, also after a restore | `--only KSAL13` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `sales.part_payment` and part 49's `buying.part_payment` are on. Then an offer has a panel "part payment" and its paper the lines under the total.

## Independent review

**Fable, high** (money, and terms the company is bound to). Attack: a value nobody approved on a sent offer; a loan that grew between sending and the yes; the hash after linking, agreeing, "read again"; a case of another customer, company or entity; the same case on two sales in the same second; the shortfall or `paidOut` changing the total, the tax or the invoice; what a seller without the right to the case learns; the function without a person called from elsewhere.

## Frozen clauses changed

None. If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/sales/src/part-payment.ts`, `packages/server/src/sales/part-payment/**`, `packages/server/src/sales/others.ts` (with TSAL5: whichever is first), `packages/print/src/blocks/offerPartPayment.ts` with its settings, `packages/blocks/src/blocks/sales/part-payment*`, migrations 5224 and 5225 (5225 stays free), table `offer_part_payments`, key `sales.part_payment` (all new). Shared, a few lines each: `packages/server/src/sales/{ports,erase}.ts`, the module's print template, `packages/api-contract/src/schemas/sales.ts`, and in part 49's package, only if TBUY3 is in `main` without them, `linkCaseToSale` and `partPaymentTermsInChange`.

## Out of scope

Valuing, approving, buying and taking in the thing, its loan at the lender, the settlement and the invoice of the difference (part 49); the agreement's text (TSAL3); tax on the difference in countries that have it (design 49, D17).

## Decisions taken by default

- A part taken off a draft stays linked while the version sent before still carries it; letting it go at once would change the hash and refuse the customer's yes to that version.
- The parts of `others` are kinds `others.<key>`: one row for all could not keep the success of each.
- Sending needs the case to be `offered` or `agreed`. The design says only that the terms are frozen; without this a seller could promise a value past part 49's approval.
- At most three things on an offer.
- `paid_out` stands beside value, loan, counts and shortfall: a thing can be worth more than the price.
- KSAL5 has no case here: no cost or margin passes through this track.

## Early starts

S01 needs only TSAL2's tables. S02 and S03 work against a stand-in of part 49 in `ports.ts` until TBUY3 is in `main`. Nothing merges before the needs are in `main`.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSAL9S01 | Arithmetic and table | `part-payment.ts`, 5224, factory, eraser line | the numbers of design 49, 13.2 and 13.3; three parts; value above the total; 100,000 random cases: value = loan paid + counts + paid out; each check and the trigger by SQL | opus, high | fable, high | Q52.901, Q52.902, Q52.915, Q52.920 |
| TSAL9S02 | Choosing, opening, reading | `.set`, `.read`, `openPartCase`, the link to the sale and its end, `partPaymentsOf`, the two functions of part 49 if they are missing | every refusal; stopped after `openCase` and run again: one case; two sales and one case at once; agreed alone; taken off a draft while the sent version has it: that yes still passes; taken off for good: free for another sale; without the right to the case; feature off | opus, high | fable, high | Q52.904 to Q52.907, Q52.912, Q52.916, Q52.917, Q52.919, Q52.923 to Q52.925 |
| TSAL9S03 | Sending, answer, paper | the part in `defineOfferPart`, `others.ts` if TSAL5 has not made it, the part `part_payment`, print block | loan changed before sending and before the yes; agreed in between: passes; day past; total, tax and draft invoice the same with and without; follower twice; a part that fails beside one that succeeds; sale lost: the same case on a new sale; lost with an agreed case; lost and opened again; paper in two directions of text, with shortfall and with money paid out | opus, high | fable, high | Q52.903, Q52.908 to Q52.911, Q52.913, Q52.914, Q52.921, Q52.922 |
| TSAL9S04 | Screen: part payment | screen 7 of design section 16 | component tests of every state; `e2e/sales-part-payment.spec.ts` (new): open a case on a phone, read again, send | opus, high | opus, high | Q52.918 |
| TSAL9S05 | Measuring | KSAL4 and KSAL13 of the part payment in `tools/kpi/sales.mjs`; K1 and K2 cases; time of K1 before and after | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TSAL9S06 | Acceptance and documents | ARCHITECTURE, pictures of the screens for the owner's page, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/sales/` | opus, high | opus, high | all |
| TSAL9S07 | Independent review of the track | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired; the reviewer runs the tests, tries to break them and lists what was run and read | opus, high | fable, high | all |

## Acceptance of the track

1. An offer of 300,000.00 with a thing worth 120,000.00 and a loan of 45,000.00 says "you still pay 225,000.00"; total, tax and invoice are those without it (09.03).
2. A loan larger than the value counts nothing and the difference is named apart (09.03).
3. A value nobody has offered with part 49's rights cannot be sent (09.03).
4. When the loan changes after sending, the customer's yes is refused, the seller is told, and a new version can be accepted.
5. After the yes the case names the sale, and an intake with the same hash passes part 49's comparison.
6. After a lost sale the same thing pays for the customer's next one.
7. All KPIs of this page pass; `pnpm verify`, `pnpm test:e2e` and `pnpm test:a11y` exit 0.

## Deploy

Deploy: migration 5224 runs; no variable is needed; nothing changes until `sales.part_payment` is on.
