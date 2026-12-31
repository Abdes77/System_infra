# Part 56: showroom, customer portal, marketplace and auctions between companies

Design of 24 December 2026 (chain F). What the owner wants is `docs/REQUIREMENTS.md` section 24; it wins over this page. The tracks are `autobuild/tracks/part-56.json`, their specs `autobuild/specs/TSHO<n>/SPEC.md`. Requirement ids are `Q56.<track><nn>` (Q56.101 is the first of TSHO1, Q56.1401 the first of TSHO14), KPI ids `KSHO<n>`, migrations 5600 to 5699. Facts about code are of `main` at `b069e2035`. **What other parts may rely on is section 10; what this part assumes of parts that are not built is section 12.**

Words used here. A **unit** is the one identifiable thing of part 48. The **showroom** is a company's units for sale on its own website. The **market** is where companies on the platform show units to each other. A **listing** is what a company published on the market: a copy, never the record. A **member** is a company whose own admin has turned the market on. An **offer** on the market is a binding price a company gives for a listing; a **bid** is an offer in an auction. A **deal** is one agreement between two companies about one listing. A **channel** is a place where a unit can be bought or ordered: the website, the market, an outside marketplace. The **door** is the one file through which our server reaches the market. A **stand-in** is code that answers like an outside supplier, for tests.

## 1. What this part delivers, and what stays out

**For a visitor.** The company's website shows what is for sale now, with search, filters, a page per unit, the monthly cost, similar units, a list of favourites and an e-mail when a price falls. A sign on the unit has a code that opens its page. The visitor can offer his own unit with photos, book a service with price, place and time, order one unit online, and answer an offer he was sent. The chat on the site knows the stock.

**For a company.** Units appear on the website and leave it by themselves. The same showroom can stand inside a website somebody else built. An order from the web holds the unit until the company says yes or no; no gives the money back. A unit that is sold in one place is closed in all others. If the company's own admin wants it, the company can show units to other companies, look for units it wants, make offers, hold auctions and take part in them. That is off until he turns it on, and turning it off takes everything back at once.

**For the owner's staff.** They see reports about listings, can stop one listing, one company or the whole market, and answer appeals. They cannot turn the market on for anybody.

**Two companies as a test of every decision:** a *boat yard* that sells, services and buys boats; an *installer of heating systems* without units, which uses only the booking of services, the partner page and the answer to an offer.

**Out.** Listings on outside marketplaces and their texts (part 51); offers, sales, agreements, signatures, holds of a unit (part 52); the calculator, advances, payment pages, payouts (part 53); the purchase case and the valuation (part 49); work orders and planning (part 54); rental and booking of rentals (part 55 leaves a rental shop to later; none is planned here); a visual page editor and own code on a site (decided, `docs/plan/OWNER_PLAN_2026-12-23.md` rule 6); automatic bidding up to a secret limit; live video auctions; the platform holding anybody's money.

## 2. Decisions

### 2.1 The showroom on a company's own website

**D1. The index finds, the record store shows.** `tenant.showroom_units` holds one row per unit that may be shown, with what is needed to search, filter, sort and count. It is a copy in the sense of `docs/contracts/permissions.md` 5.2: keyed by tenant, type and record id, and only ids, the number of hits, the facets and the order leave it. The index is written only from what `showroomPolicy` returned, so a unit that was never public leaves no trace in a count; a count may lag one job after a sale. That needs one paragraph in the frozen clause 5.2 (section 6). Every answer reads the units again through a record store with a **fixed public policy** (`showroomPolicy`, D2), so a unit sold a second ago is not shown even if the index is late. *Rejected:* a published copy per unit for the own website: it would show a price for as long as a job is late; querying the records alone: filters over fields of a pack at 100,000 units need an index of their own.

**D2. A visitor's rights are written in code, once.** `showroomPolicy(schema, packs)` allows reading of type `unit` where the state is `for_sale` or `reserved`, `on_hold` is false and `holding` is `own` or `consigned`; every field is hidden except the class's `publicFields` of the pack, `title`, `class`, `asked_price`, `for_sale_since`, `state`, `branch`, the pictures and the equipment. Identifier, holder, costs, margin and expected dates of the purchase can never be named by a setting: `publicFields` that contain one of them are refused by `checkPack` and by the policy. No setting, page or query of a visitor changes the policy.

**D3. Which units show: all that are for sale, unless the company says otherwise.** Setting `showroom.which`: `all` (default) or `chosen`. Per unit: *always*, *never*, *as the rule says* (`tenant.showroom_choices`). A reserved unit is shown with the word "reserved" and without a way to buy (setting `showroom.reserved`: `show`, default, or `hide`). A sold unit's address answers "This one is no longer for sale" with similar ones and nothing of the unit, not even its title, for 30 days (status 200, not indexed), after that 410.

**D4. A page per unit is one page of the site with a source, not a page per unit in the document.** `@erp/site` knows only fixed addresses today. A page gets an optional member `item: { source: 'showroom.unit' }`; its path is the list's path and the last piece of the address is looked up by the source (`/stock/<slug>`). The mechanism is general (`registerItemSource`), so a later part can use it. The site's yes covers the page once; units do not need a yes each, because showing its stock is what the company said yes to (as free times are, part 45, section 10).

**D5. Filters stand in the address.** `?maker=…&price_to=…&sort=…&page=…`: only names the part declares are read, in one fixed order, everything else is ignored. A filtered address can be shared; search engines are given the unfiltered list and every unit's page. With no hit the page says which filter to drop to get some, with the count.

**D6. Kept for 5 seconds, not 60.** Lists and pages of units are `no-store` for the network, as part 45 has it for live data. The server keeps the ids, the number, the facets and the advice of an answer 5 seconds in memory (units themselves are always read again) under tenant, site, version, address in its fixed form, and the parts switched on. What is bought or booked is always read again under a lock.

**D7. The content comes from the unit, and from part 51's listing when there is one.** Title, facts, equipment, pictures and price are the unit's. A text for the website, a chosen order of pictures and an attachment come from a registered reader, `registerShowroomContent`; part 51 registers its listing for the channel `website`. Until then the unit's own `description` text (a setting names a text field that the pack makes public) is used. So TSHO1 does not wait for TLST5.

**D8. A reduced price shows the lowest price of the last 30 days.** A badge or a crossed-out price on a consumer page may not be typed: `was` is computed from part 48's price history as the lowest asked price in the 30 days before the reduction (Directive 98/6/EC, article 6a; whether it covers single second-hand things was not found, so it is kept for all). A campaign cannot show another one.

**D9. Views are counted without knowing anybody.** The server counts a page of a unit it has sent, per day and unit, leaving out known robots and the company's own previews. Nothing is stored on or read from the visitor's device and no identifier is kept, so by our reading of the ePrivacy Directive it needs no consent (a lawyer confirms it, 12.TSHO-1; until then the counting stays off); the visits of part 45 (with consent) stay what they are. Searches are counted by their filters only; words that are no known maker or model are counted as "other words" and never stored.

**D10. Favourites belong to the visitor's browser.** Up to 50 units in one cookie, `__Host-vs_s`, set only when the visitor presses the heart: it is what he asked for. Comparing is an address with the ids in it. An alert needs an e-mail address, confirmed by a link before anything else is sent, ends after 6 months and has a link to stop in every mail.

**D11. In a foreign website the showroom stands in a frame.** One line of script puts a frame of our own address into the page and sets its height. The foreign page gets no data and we get none of its cookies; whoever built that site cannot change prices or read a form. The frame may stand only on the addresses the company named (`frame-ancestors`), checked by the browser. It sets no cookie at all. The forms *Ask about this one* and *Offer us yours* work inside it (the owner's row 19.07 asks for stock and forms); ordering, the chat, the heart, alerts and booking open the company's own address in a new tab. This is the one exception to `frame-ancestors 'none'` of part 45, for `/_s/embed/` only. *Rejected:* a script that draws our pages inside the foreign one (its script could read what a visitor types); an open interface with the stock as data (the public API with a key exists for that).

**D12. A complete design is a choice, never content.** Eight designs in `packages/site/src/designs/`: colours, corner, font, density, header, and which variant each part uses. Applying one makes a new version in which only `design` and `variant` differ; a test compares everything else byte by byte. It needs the company's yes like every version.

**D13. A figure for a visitor's own unit is shown only when it can betray nothing.** Part 49 gives a value only to a person who may see every sale it rests on. A visitor may not. So the visitor's answer is a **range**, off by default, turned on by the company's admin, made only from at least 20 of the company's own sales with confidence `high` or `medium`, less the company's set reduction, rounded outwards to steps of 2 % of the value, limited to 5 per address and day. Rounding alone still betrayed a single sale's price in our reckoning, so each end is the mean of five sales, the subject is asked for coarsely, and only sales up to the end of last week count; KSHO18 attacks it, and if it is missed no range is ever shown; else "We will get back to you with a price". Never a figure from the market or from another company.

### 2.2 The customer's answers, bookings and partners

**D14. An offer is answered by a link or by the signed-in customer; part 52 owns the answer, this part the signed-in customer's pages.** The link, its page and the evidence (`tenant.offer_answers`, only ever added) are part 52's (TSAL17, TSAL2), because its reminders must know whether the link was opened; two links for one offer would say two things. TSHO4 makes the pages in the customer portal. Both ways go through `answerOffer`: the answer names the version and the hash of the document the customer saw; when there is a newer version it is refused and the page shows the current one.

**D15. Booking a service uses the plan of the workers, not the company's appointment calendar.** The appointment calendar (TSCH) knows one calendar and one length. A bookable service names a ready-made job of part 54 (`work_job`), its minutes, its price as shown, its places (branches) and who may book it. Free times are the free times of the people who work at that place (TWRK3); the visitor sees start times, never names or how many people are free. A booking makes the work order and its slot in one change, or neither. A visitor's booking is held for 30 minutes until he confirms his e-mail address; unconfirmed, slot and order go: else made-up addresses could fill a workshop's days. At most 10 unconfirmed ones a place at one time; staff can confirm by hand for somebody who calls. Without mail to outsiders the page offers no times, only the contact details.

**D16. A partner company is a signed-in customer with a role of its own.** `job_request` is a record type; the portal role `work_partner` (T20B) may create requests and read its own company's. *Accept* makes the work order; *refuse* needs a reason, which the partner sees. No new sign-in, no new kind of link. *Rejected:* a link of part 50 (at most 90 days, one subject).

### 2.3 Ordering a unit online

**D17. The order holds the unit from the moment the buyer goes to pay.** Under the lock of the unit one buyer gets the hold; a second one reads "Somebody is ordering this one right now". The hold ends after 110 minutes without payment (the address makes a payment page for 60 minutes and the page lives up to 35 more), earlier when the page has expired; after payment it ends at the company's answer, at the latest 24 hours after the time the company set (default 48 hours, at most 5 days), a margin for our own job: the answer itself is refused once that time is over. **Nothing is held before the buyer has typed the code that was sent to his e-mail address**, one address has one open order (the database refuses a second), there are at most 3 open orders without payment per network address and 10 per site, and an order without payment closes no other channel before the company says yes: else a stranger could block the whole stock.

**D18. Money is taken and given back, not reserved on the card.** A reservation on a card lapses after days we do not control, and part 45's payments know none. The company chooses per unit or for all: a deposit (default), the whole price up to the payment provider's largest amount, or nothing (invoice or financing). *Approve* turns the money into an advance for the coming invoice, of the kind part 53's table gives (TFIN6): `advance`, with its tax, where the country's pack taxes money at receipt, else `security`; *decline*, or no answer in time, pays back everything at once. The platform never has the money (part 45, D13).

**D19. Paying back without a person is one narrow door.** `refundPayment` asks for a member. Time running out has none. A function of its own, `refundWhole(tx, { paymentId, because: 'order_expired' | 'unit_gone' | 'order_declined' | 'order_withdrawn', by })`, gives back the whole payment once, only for the purpose `unit_order`, only for an order that is over (`expired`, `lost`, `declined`, `withdrawn`) **and was never approved**, to the card that paid; the database refuses every other row. *Decline* uses it too, in the member's name and in the same change, because `refundPayment` commits by itself and a crash between the two would keep the money. After the approval only a member pays back (`onlineOrders.payBack`); his refund is reserved in one change with the books (`refundInChange`), so a kill leaves nothing half done. Money that goes back outside the provider is written down by a person (`paidBackOtherwise`). Its review is a money review on Fable.

**D20. The terms are frozen at the press.** What the buyer saw (unit, price, extras, delivery, right of withdrawal, the text) is one document with a hash in the order; a price changed a second later changes nothing for him. Orders use the withdrawal function of part 45's shop.

**D21. Who the buyer is.** An e-mail address is confirmed always, by a code before the order (D17). A check of identity by an outside service is an adapter with a stand-in and part 52's customer check (TSAL13): until a contract exists the company checks by hand before it approves. No national identity number is asked for on the page.

**D22. Delivery by distance in zones the company draws.** A zone is a list of countries and beginnings of postal codes with a price, or "ask us". A price per kilometre needs a supplier of distances: an adapter with a stand-in, off. *Rejected:* distances from an open list of places: its licence is none of those `CLAUDE.md` allows.

**D23. One register of channels closes them all.** `registerUnitChannel({ key, close, state })`. When a unit is held for a sale or an offer, reserved, sold, handed to somebody else or taken off sale, one job per open channel closes it, tried again until it answers, and shown on the unit ("Where it is offered"). An order on the payment page closes nothing, else a stranger who never pays would empty every marketplace; a paid one closes (`closeUnitChannels`). An accepted offer of the market closes the other places only when the platform has made the deal. A channel can say which holds it lives with (`keepsOn`): an auction's own hold does not close its listing. When a unit is free again nothing opens by itself; whoever opened the listing is told. What a unit's state is, is decided by parts 48 and 52 alone; a channel never decides. The own website is a channel without a row and needs no job (D1).

### 2.4 Between companies

This is the fork that matters most in this part. The owner's rules: off until the company's own admin turns it on; nobody and nothing else can; off takes all listings back at once; others see only a separate copy of the published fields; no query ever reads another tenant's records.

**D24. The market is a small store of its own in the schema `platform`, and holds only published copies.** Tables `platform.market_*`, no foreign key to and no join with a tenant table, reached only through functions `platform_api.market_*`. The app's database role has no right on the tables themselves (`docs/contracts/tenancy.md` 1.5). **They stand where the platform's own database stands, in the EU.** What a company publishes there is meant for others, but `docs/REQUIREMENTS.md` section 3 promises each company the region of its data. So until the second region is built and somebody has designed how a market spans two, only a company whose region is the platform's can turn the market on; for the others the page says "not in your region yet", and turning on is refused (`region_not_ready`).

| Question | A store of its own (chosen) | Row security that lets others read "published" rows | A copy in every member's own tables |
| --- | --- | --- | --- |
| Can a mistake in a query show another company's records? | no: the records are not there | yes: one forgotten condition, on tables that hold everything | no |
| `tenant_isolation`, the one policy of every tenant table | unchanged | weakened, for ever, for everybody | unchanged |
| Off means gone | one row, at once | one flag in every query | thousands of deletes, some late |
| One winner of an auction | one row to lock | across tenants, not possible | not possible |
| Tenants on several databases | works | does not | works |

**D25. A company writes only into itself; the other side fetches.** The server never opens another tenant's database handle because of the market. What happens on a listing is noted in `platform.market_news` for the company it concerns; that company's own job, `market.news`, reads its news and writes them into its own tenant with one `commitChange`. So every job of a tenant still touches that tenant only, and the isolation suite's rule for jobs stays as it is. The one other way in is a visitor of the *public* marketplace, whose enquiry goes to the seller like the form of a website: the listing names the tenant as a host name does (D37).

**D26. One door.** `packages/server/src/market/door.ts` is the only file that calls `platformApi().market*`. Each of its functions takes the `TenantDb` of the request or job and passes **its** tenant id; none has a tenant id among its arguments. Visitors of the public marketplace have no tenant; for them the door has a second, closed list of functions, named one by one in the check, that take a `ref` and nothing else about whom it concerns. The check `market-door` refuses the functions `platform_api.market_*` and the tables `platform.market_*` anywhere else (our own record types `market_listing` and so on keep their names), and in the door any argument named like a tenant. The functions in the database trust the id they get (as all of `platform_api` do, tenancy.md section 3), and check everything else themselves: both sides members, not stopped, terms accepted, the listing's state, who may see which column.

**D27. No answer says who.** No function returns a tenant id. A company is known on the market by `ref`, a random id of its membership; a listing by its own `ref`; a bidder by a number that counts only within that listing ("Bidder 3"). The seller's name is shown unless the listing hides it (then only country and region, until the deal). **No `ref` of a membership is in an answer without the name beside it**: one fixed id beside a hidden name would tell who it is by the company's other listings. A bidder's name is shown to nobody but, for the winner, the seller. Refusals do not say why when the reason is another company ("This listing is not available").

**D28. The consent is a row, given by a person of the company.** `tenant.market_consents`, only ever added: which of the three switches (`trade`, `public`, `private`), on or off, who, when, the version and the hash of the terms he read. Turning on asks for: the grant `manageMembers`; a real member (`actor.userId`, no `staffId`); no preview; a sign-in not older than 15 minutes (`assertFreshAdmin`); the tick under the terms, never ticked beforehand. A key, a workflow, an automation and the assistant cannot reach the procedure: it is not `publicApi`, it is `never` in the assistant's list, and it exists nowhere else. Turning **off** asks for `manageMembers` only, always works, also when the company does not pay, and is never refused for a deal that is open.

**D29. The database refuses what the code should not do.** `platform.market_members` says who is on; it is what every reading function asks. A trigger lets `trade_on`, `public_on` or `private_on` become true only (1) when the session is the app's role `erp_client`, never `erp_admin`, `erp_migrator` or a job of staff, and (2) with the id of a consent that was not used before (`platform.market_consent_uses`). The trigger sees the login of the session, so it cannot tell a job of the app from a request; that no job turns anything on is held by the server: a `ConsentProof` can be made in one file only, from a request, and `market-door` checks it. Staff can only ever set `stopped_at`. So a plan, an override, a script of staff or a template that "turns it on" gets an error, and the test tries each of them.

**D30. The feature key makes the switch visible, nothing more.** `market.trade` in a company's plan shows the page *Trade with other companies* in the settings. With the key and without the consent nothing is shown, listed or fetched. The keys begin with `market.`, which part 48 already refuses in packs, installs and signup links (its section 5). They are not in the lists of what tests (part 43) and automations (part 44) may vary.

**D31. Off is one row, and it is asked by every read.** `market.consent.off` calls the platform first: in one transaction the membership is off, listings and wanted lists are withdrawn, open offers and bids are void, running auctions are cancelled, and those concerned get news. Then the consent row is written. Off also closes every move that was started and not answered, and turning on again waits until off is finished, so nothing from before can go live afterwards. If the second part fails, the company is off and the job writes the row later; the other order could say "off" while others still see. No answer of the market is kept in any memory of ours. A company that loses the feature key has a day, then its listings are withdrawn. Deals that are agreed stay agreed: both sides keep what they wrote in their own books, and the two parties still reach that deal, its papers and its news, and nothing else. Pictures are served only through the door, so they are gone too. What another company reads is always the same, "over", never why. Closing an account turns the switches off, so opening it again does not bring it back to the market. After a restore of the whole database that lost an *off*, everything that cannot be proven to be on is turned off.

**D32. A listing is what a person saw before he pressed.** *Preview* builds the copy from the person's own view of the unit (a field hidden from him is not in it), shows exactly what others will see, and gives its hash; *Publish* sends the hash back and is refused if the copy would differ. The copy has a strict schema (`@erp/market`, `ListingDoc`): words, class, maker, model, year, usage, chosen facts, equipment, condition text, pictures, price, place, from when. **There is no member for an identifier, a cost, a margin, a purchase, a customer, a record id or a note**, and free text is searched for the unit's identifier, telephone numbers and e-mail addresses before it leaves. Pictures are decoded and encoded again without hidden data and stored under keys of the market (`p/market/…`), never as a link to the company's file.

**D33. A change of the unit does not change the listing by itself, with one exception that the company chooses.** *Keep price and pictures in step* (off) sends the same chosen fields again when they change. When the unit is no longer free, the listing is closed (D23). An auction's copy is frozen at its first bid.

**D34. A fixed price is an offer to be accepted, and the offer is where a company binds itself.** So a company's own rule for buying is asked there: the right `bid` has a limit in the company's base currency, and with part 49 on an amount above its `buying.amountLimit` (empty counts as nothing; counted per seller: what else we have offered, bid, agreed, ordered or taken in from the same company goes with it, by part 49's `sellerCommitted`) needs somebody who may approve purchases, and who is another person than the buyer unless part 49's `allowSelfApproval` is on: he releases a listing for a person up to an amount, for 14 days (`market.offers.release`). The same holds for bids and for offers to private persons (D38). Selling has its gate too: accepting an offer, and the lowest price that can win an auction, ask the company's limit for discounts (part 52). The market knows neither part, only gates that register (`registerBindingGate`, sides `buy` and `sell`). The purchase case of a deal is then already covered, for this origin only. For the limit, all open cases of a buyer with sellers whose name is hidden count together as one party; the answer says "with sellers whose name is hidden" and the sum, so three offers do not pass one by one and nobody learns that two listings share a seller; once a name is shown the case counts with its true seller (Q56.714). A unit on consignment is asked at publishing and at accepting for its owner's lowest price and term. A buyer sends an offer (at the asked price or another), binding for 48 hours; he can take it back for ten minutes, and a change of the listing ends it. Only an offer for a fixed price can be accepted; no seller ends an auction by accepting a bid. The seller accepts one. Accepting first holds the unit in the seller's own tenant (part 52, purpose `offer`); only when that succeeds the platform makes the deal, under the lock of the listing, and all other offers end. There is no "buy at once": it would let a stranger sell the company's unit while its seller is selling it across the desk.

**D35. An auction holds its unit from start to end.** Rules in `@erp/market`: start, end, start price, a secret reserve ("reached" or "not yet reached" is shown), steps by a table or fixed, and extension: a bid in the last two minutes moves the end to two minutes after it, at most 60 times. The database's clock, read after the rows are locked (own membership, listing, auction, in this order), decides whether a bid is in time. A bid is binding and cannot be taken back. The end is the time, not a job: a listing whose time is over takes no bid, whoever looks first after it closes it (`market_auction_close`, which can be called by anybody and any number of times), and the seller's job does it if nobody looks. Whatever ends things at once (off, a stop, a deletion) first closes the auctions that are already over, so a winner cannot step out after the end, also while a stop stands; a bid is valid until it is made void, and whether its company is still on is not asked again. Closing an account and terms that ran out go through the same leaving as *off* (a trigger on `platform.tenants`). A bid whose answer was lost is asked for by its key and never sent again later. At or above the reserve the highest bid is a deal; below it the unit is free again.

**D36. One deal per listing, one settlement per deal.** `platform.market_deals` has a unique key on the listing. Each company settles in its own tenant, by its own job, with a key made from the deal: the seller gets a sale with a draft invoice (part 52), the buyer a purchase case that is agreed (part 49). Nothing is posted by itself. Both get the same confirmation document with the same hash, each other's legal details, and the buyer now gets the identity numbers and the place where the unit stands, which no listing shows. Facts reach the buyer through the listing alone, frozen in the confirmation: what the company left out of it stays out, and nothing is added from the unit behind the seller's back. The terms and the page *Publish* say so before. The buyer pays the seller directly. **No fee**: the calculation of a fee exists as data with the value nothing, it is written into the deal, and nothing charges it (C56-1).

**D37. The public marketplace is a second consent and a second choice per listing.** It has an address of the platform's own, served by `apps/site`, and its functions read only listings of members with `public_on` that are marked `public`. An enquiry is written straight into the seller's tenant and nowhere else; the platform keeps a number per listing and day. A listing can be `public` only with the seller's name shown, a fixed price and a price with tax or on the margin, or no price ("Ask for the price"); auctions stay between companies (a lawyer confirms the rest, 12.TSHO-2). The page says who the seller is, that he is a company, how the order of the list is made (newest first, nothing can be bought), and has *Report this*.

**D38. Private sellers: closed offers, and the seller's name only for the one he picks.** A person describes a unit with photos and confirms his e-mail address. Members that want it (a tick of its own in the settings, asked with the consent) see the facts and the region, and each gives one offer that no other company sees. After 7 days, or earlier, he picks one or none. Seven days for offers, one final offer per company; he may choose until day 14; if the picked company falls out (off, stopped, or it does not fetch the details in three days) he chooses again for 7 days, at most until day 21. An offer binds that long, and the page and the terms say so. Only the picked company's own job can fetch his contact details, once, into a purchase case (D25). That case is an ordinary one: the unit is still looked at, so part 49 asks its own approval in it again. Everything else is deleted 30 days after the end; only while a report or an appeal is open the facts stay, at most 6 months, never the person's details.

**D39. Outside text is data.** A listing, an offer's message or an enquiry is another company's text. It is shown as text, goes to a model only marked as somebody else's words, and never into a search of records, a total, a figure or a valuation of the reader's company. `market-door` also refuses an import of the market in `packages/server/src/{buying,figures,search,assistant}` except the assistant's list of actions.

**D40. The market is no industry's module.** It has a layer (`templates/modules/market`, rank 87; 85 is part 52's `campaigns`) with four record types, so that lists, rights, history and the assistant work as everywhere. Only the consent installs it (`installLayers` with the person's own name). A pack, a template, a signup link and the staff's *Add a module* are refused it (`module_needs_consent`).

**D41. Nobody uses the market before the staff side and the settlement exist.** TSHO17 (reports, stops, appeals, the yearly figures) and TSHO15 (which also brings the buying limit's gate) are merged and the texts of 12.TSHO-2 are checked by a lawyer before staff put `market.trade` into any plan. The code holds it too: turning on answers `not_ready` until gates, settlement and measures have registered themselves. The public market needs its address as well.

## 3. Data

Every tenant table: primary key starting with `tenant_id`, `tenant_fn.protect`, an entry in `TENANT_TABLES`, a Drizzle definition, a row factory, a line in `client-role.extras.json`. Every platform table that names a tenant: a line in `RESTORE_OUTSIDE`, in the deletion and, for the company's own rows, in the export of a tenant. All migrations are additive; there is no online step and nothing happens to existing tenants. Numbers in the order of the needs, so that no migration depends on a higher one.

| Number | Table | Holds | Restore | Track |
| --- | --- | --- | --- | --- |
| tenant 5600 | `tenant.showroom_units` | `type_id`, `unit_id` (key), `slug` (unique, never used again), `state`, `class_key`, `maker_norm`, `model_norm`, `model_year`, `price_minor`, `currency`, `usage_amount`, `branch_id`, `facets jsonb` (keys of the pack's filters), `words tsvector`, `first_shown_at`, `gone_at`, `rev` | restore | TSHO1 |
| tenant 5601 | `tenant.showroom_choices` | `unit_id`, `show` (`rule`, `always`, `never`), `online` (`rule`, `yes`, `no`), `by`, `at` | restore | TSHO1 |
| tenant 5602 | `tenant.showroom_pictures` | the public sizes of a unit's pictures, made by a job, served at `/_s/u/…` only while the unit is shown | keep | TSHO1 |
| tenant 5603 | `tenant.showroom_signs` | `unit_id`, `layout`, `price_minor`, `currency`, `printed_at`, `by` | restore | TSHO8 |
| tenant 5604 | `tenant.showroom_campaigns` | `id`, `slug`, `site_id`, `version`, `name`, `badge` (language maps), `text`, `units` (`{ ids }` or `{ filter }`), `starts_at`, `ends_at`, `page_key`, `state` | restore | TSHO2 |
| tenant 5606 | `tenant.showroom_alert_links` | the links in the mails: `alert_id`, `token_hash`, `what` (`confirm`, `stop`), `until`; every mail makes its own | keep | TSHO2 |
| tenant 5605 | `tenant.showroom_alerts` | `id`, `email`, `kind` (`price`, `search`), `unit_id`, `search jsonb`, `language`, `state` (`waiting`, `on`, `ended`), `last_price_minor`, `sent_at`, `expires_at`, `site_id`, `address_hash`, `due_at`, `searched_until` | keep | TSHO2 |
| tenant 5607 | `tenant.showroom_uploads` | pictures a visitor sent before he pressed *Send*: `id`, `ticket_id`, `file_id`, `state`, `expires_at` (1 day) | transient | TSHO3 |
| tenant 5608 | `tenant.showroom_estimates` | what a visitor was told: `id`, `entry_id`, `low_minor`, `high_minor`, `currency`, `method`, `at` | keep | TSHO3 |
| tenant 5610 | `tenant.unit_channels` | `unit_id`, `channel` (key), `ref`, `state` (`open`, `closing`, `closed`, `failed`), `tries`, `next_try_at`, `error_code`, `since`, `why`, `opened_by`, `free_since`, `rev` | keep | TSHO13 |
| tenant 5612 | `tenant.rt_online_order` (record type `online_order`) | section 4.5 | keep | TSHO5 |
| tenant 5614 | `tenant.online_order_starts` (address, unit, hash of the code), `tenant.online_order_links` (`token_hash`, `order_id`, `until`) | before the press; the buyer's own page | transient, keep | TSHO5 |
| tenant 5615, 5616 | columns: `because` on `tenant.payment_refunds` with a guard, `online_pay` on `tenant.showroom_choices` | D19, D18 | as the tables | TSHO5 |
| tenant 5613 | `tenant.online_order_events` | `order_id`, `seq`, `from`, `to`, `at`, `by_kind`, `key`; insert only | keep | TSHO5 |
| tenant 5618 | `tenant.showroom_embeds` | `id`, `key` (unique), `site_id`, `origins text[]`, `what` (`list`, `campaign`, `offer_unit`), `settings`, `on` | restore | TSHO9 |
| tenant 5619 | `tenant.showroom_embed_seen` | embed, named address, day; nothing about visitors | transient | TSHO9 |
| platform 5620 | `platform.market_members` | `tenant_id` (key), `ref`, `trade_on`, `trade_consent`, `trade_at`, `public_on`, `public_consent`, `public_at`, `private_on`, `private_consent`, `private_at`, `terms_version`, `terms_until`, `stopped_at`, `stopped_reason`, `profile jsonb`, `rev`; the trigger of D29 | keep | TSHO7 |
| platform 5621 | `platform.market_listings` | `id`, `tenant_id`, `ref`, `kind` (`price`, `auction`), `doc`, `sha256`, the columns searched (`class_key`, `maker_norm`, `model_norm`, `model_year`, `usage_amount`, `usage_measure`, `price_minor`, `currency`, `price_eur_minor`, `country`, `region`, `words`), `show_name`, `public`, `state` (`live`, `held`, `agreed`, `withdrawn`, `ended`, `cancelled`), `why`, `unit_mark` (D42), `published_at`, `until`, `rev` | keep | TSHO7 |
| platform 5620 | `platform.market_consent_uses`, `platform.market_keys`, `platform.market_news_heads`, the view `platform.market_open` | which consent was used; the answer given to a key; how far a company's news go; who is on, not stopped and an active tenant | keep | TSHO7 |
| platform 5621 | `platform.market_pictures` | `set_id`, `n`, `tenant_id`, `key`, `widths`, `sha256`, `state` | keep | TSHO7 |
| platform 5622 | `platform.market_offers` | `id`, `listing_id`, `buyer`, `bidder_no`, `amount_minor`, `currency`, `message`, `state` (`open`, `accepted`, `declined`, `taken_back`, `outbid`, `expired`, `void`), `until`, `key`, `at` | keep | TSHO7 |
| platform 5622 | `platform.market_deals` | `id`, `listing_id` (unique), `seller`, `buyer`, `how` (`offer`, `auction`), `amount_minor`, `currency`, `price_tax`, `terms jsonb`, `sha256`, `fee_minor` (0), `state` (`agreed`, `handed_over`, `done`, `cancelled`, `disputed`), `seller_state`, `buyer_state`, `agreed_at`, `handed_over_at`, `ended_at`, when each side spoke last and said *cancel* | keep | TSHO7 |
| platform 5623 | `platform.market_news` | `id`, `seq` (given when the transaction writes its news, last), `tenant_id`, `kind`, `listing_id`, `offer_id`, `deal_id`, `wanted_id`, `refs jsonb` (ids of later tracks), `at`; deleted after 30 days | keep | TSHO7 |
| platform 5623 | `platform.market_wanted` | `id`, `tenant_id`, `ref`, `doc`, the columns matched, `state`, `until` | keep | TSHO7 |
| tenant 5624 | `tenant.market_consents` | `id`, `what` (`trade`, `public`, `private`), `on`, `user_id`, `at`, `terms_version`, `terms_sha256`; insert only, by trigger | keep | TSHO7 |
| tenant 5624 | `tenant.market_moves` | the journal of what this company does on the market: `id` (= the key at the platform), `kind`, `body`, `state` (`started`, `done`, `refused`), `answer`, `at` | keep | TSHO7 |
| tenant 5624 | `tenant.market_cursor` | `seq` | keep | TSHO7 |
| tenant 5625 | `tenant.rt_market_listing`, `rt_market_offer`, `rt_market_wanted`, `rt_market_deal` (record types of the same names) | the company's own side, section 4.6; written by the system only | keep | TSHO7 |
| platform 5630 | `platform.market_auctions` | `listing_id` (key), `starts_at`, `ends_at`, `first_end`, `extended`, `start_minor`, `reserve_minor`, `steps jsonb`, `high_offer`, `high_minor`, `bids`, `state` (`planned`, `open`, `closed`, `cancelled`), `result` | keep | TSHO14 |
| platform 5636 | `platform.market_deal_papers` | `deal_id`, `kind` (`confirmation`, `handover`, `seller`, `buyer`), `doc`, `sha256`; deleted 90 days after the deal is over | keep | TSHO15 |
| platform 5642 | `platform.market_reports`, `market_measures`, `market_appeals` | section 4.9 | keep | TSHO17 |
| platform 5643 | `platform.market_year` | per seller and quarter: number of deals (every state but `cancelled`), of these in dispute, sum per currency, fee | keep | TSHO17 |
| tenant 5650 | `tenant.market_enquiries` | `id`, `listing_id`, `answers`, `state`, `lead_type_id`, `lead_id`, `at` | keep | TSHO6 |
| platform 5651 | `platform.market_days` | `listing_id`, `day`, `views`, `enquiries` | keep | TSHO6 |
| platform 5657 | `platform.market_requests`, `market_request_people`, `market_request_links`, `market_request_mails`, `market_request_pictures`, `market_request_offers` | a private person's unit, his contact details apart from the facts, the companies' offers | keep | TSHO16 |
| tenant 5663 | `tenant.showroom_days`, `tenant.showroom_searches`, `tenant.showroom_chat_days` | sums per day: views (in another website apart, `views_embedded`), opened pictures, favourites, enquiries per unit; filters, count, without a hit; questions of the chat by subject, answered or handed over | keep | TSHO10 |
| tenant 5664, 5665 | the function `tenant_fn.erase_site_chat`; `item_slug` on `tenant.site_chats` | section 4.3 | as the table | TSHO10 |
| tenant 5670 | `tenant.work_bookings` | `id`, `service_id`, `order_id`, `held_until`, `confirmed_by`, `mail_hash`, `network_hash`, `cancel_until`, `price`, `starts_at`, `ends_at`, `branch_id`, `entry_id`, `state` (`held`, `booked`, `lapsed` and the ends), `key`, `version` | keep | TSHO11 |
| tenant 5671 | `tenant.work_booking_links` | `token_hash`, `booking_id`, `what`, `until` | keep | TSHO11 |
| tenant 5674 | `tenant.rt_job_request` (record type `job_request`) | section 4.4 | restore | TSHO12 |

`bookable_service` (TSHO11) is an ordinary record type (`json`), `job_request` (TSHO12) a typed one, both in the layer `work` of part 54, so that a company without units has them. Blocks: TSHO1 5600 to 5602, TSHO8 5603, TSHO2 5604 to 5606, TSHO3 5607 to 5609, TSHO13 5610 and 5611, TSHO5 5612 to 5617, TSHO9 5618 and 5619, TSHO7 5620 to 5629, TSHO14 5630 to 5635, TSHO15 5636 to 5641, TSHO17 5642 to 5649, TSHO6 5650 to 5656, TSHO16 5657 to 5662, TSHO10 5663 to 5666, TSHO11 5670 to 5673, TSHO12 5674 to 5676; 5667 to 5669 and 5677 to 5699 are spare.

**D42. The same unit offered by two companies.** At publishing the server sends `unit_mark`, a keyed hash (HMAC with `MARKET_MARK_KEY`) of the normalised main identifier. The publisher is told that the mark is made. It is compared at publishing. **A second live listing with the same mark is not held and nobody is told but staff**, who get an urgent report with both listings: any other answer, even "we are checking this", would let a company ask, with an identifier, whether somebody else has that unit. Staff decide, and what they then write names no other company. The mark is never in an answer to a company, and only "same unit" is shown to staff, not the identifier.

**How long things are kept.** A listing that is over: its copy, pictures, offers and bids 90 days, then only the row without `doc`. A deal: until both sides are done and 90 days more, then without papers; the companies have their own. `market_year` 7 years, also when the company is deleted, which its certificate then says (a duty to report may ask for it, 12.TSHO-3). A report's copy of a listing: 6 months after the measure, as long as an appeal is possible. Orders: as sales. Enquiries: as leads.

## 4. Server and API

Member procedures stand in `packages/api-contract/src/contract/{showroom,online-orders,market}.ts`, staff ones in `packages/api-contract-admin`. "Class" is the class for the assistant (part 46): read, write, always (asks every time), never. Every procedure has its feature, its isolation input and its row in the matrices.

### 4.1 The showroom (TSHO1, TSHO2, TSHO8, TSHO9)

Pure code: `packages/showroom` (`@erp/showroom`): `ShowroomUnit`, the grammar of addresses (`readFilters`, `writeFilters`), facets, slugs, the no-hit advice, `similarity`. No database, usable in `apps/site`.

```ts
// packages/server/src/showroom/index.ts : everything a visitor sees comes through these
showroomPolicy(schema: SchemaView, packs: readonly IndustryPack[]): AccessPolicy;                 // D2; which facts a class shows is a mapper after it
showroomList(db, i: { siteId: string | null; filters: Filters; sort: Sort; page: number }): Promise<{ units: ShowroomCard[]; total: number; facets: Facet[]; advice: Advice[] }>;
showroomUnit(db, i: { siteId; slug: string }): Promise<{ state: 'here'; unit: ShowroomUnit; similar: ShowroomCard[] } | { state: 'left'; similar: ShowroomCard[] } | { state: 'gone' } | null>;
showroomByIds(db, ids: string[] /* <= 50 */): Promise<ShowroomCard[]>;
showroomAddress(db, unitId): Promise<string | null>;                                              // the page's address on the company's main site; null without one
registerShowroomContent(read: (db, unitIds: string[]) => Promise<Map<string, { text?: LocalizedText; pictures?: FileRef[]; attachments?: FileRef[] }>>): void;   // part 51
// packages/site: a page with a source (D4)
SitePage.item?: { source: string };   registerItemSource(key, { find(site, slug, language), title, description, canonical, structured }): void;
SiteLoader.load(site, section, language, request?: { query: ReadonlyMap<string, string> });         // only names the part lists in `query`
```

- **The index** is kept by the job `showroom.index { unitId }` on `record.created|updated|deleted` of type `unit`, `unit.state.changed`, `unit.price.changed`, `unit.hold.changed`, `unit.hold.opened`, `unit.hold.decided`; a nightly job compares counts and repairs. Not in the index is never an error for a visitor.
- **Parts of a site**: `stock` (list, filters, count; variants `grid`, `rows`), `unit` (gallery, facts, price, monthly cost, equipment, similar, questions; the form of TWS8 with the unit's id as a hidden answer the server checks), `stock_teaser` (3 to 12 units on any page). TSHO2 adds `campaign`, `favourites`, `compare`; TSHO3 `offer_unit`; TSHO5 `order_unit`; TSHO11 `service_booking`. All work without a script, except the heart.
- **Into a site** the pages come with `showroom.pages.add` (always): a new version with the pages *stock* and *unit*, which needs its yes like every version.
- **Structured data**: `Product` with `Offer`; the pack's section may name one of a closed list of `schema.org` types.
- **Monthly cost**: `publicFinancing` (TFIN1), only while `financing.public` is on; when its answer is `disclosure_unverified` nothing is shown. With a figure the texts of the country pack stand beside it (a warning about the cost of borrowing is required with it; read only in a summary, TFIN1 checks the text itself).
- **Section `showroom` of a pack** (`packages/industry-packs/src/sections/showroom.ts`): `filters` (field keys, at most 12), `card` (at most 4 facts), `groups` of facts, `similar` (fields compared), `schemaType`, `questions` (language maps), `sign` (facts on a sign). Neutral default: class, maker, model, year, usage, price, branch.
- **Campaigns** are one source of pages, `showroom.campaign`; the site's yes covers them once, the look for suspicious texts runs when a campaign starts, and its end is asked at each answer.
- **Procedures**: `showroom.settings.get`/`.set` (`config.edit.data`; read, always), `showroom.units.list` (what shows and why not; read), `showroom.units.choose` (write), `showroom.campaigns.*` (write), `showroom.embeds.*` (`customize`; always), `showroom.signs.preview`, `.list` (read), `.print` (`read` of the unit; write: it notes the price on the sign), `showroom.designs.apply` (makes a version; `customize`; always).
- **Signs** (TSHO8): `packages/print` gets three layouts (A4, A5, label) with title, facts, price, `was` (D8), monthly cost with its texts, and a QR code of `showroomAddress`. Without a site there is no code and the screen says why. A sign carries the price of the moment and the time of printing; a unit whose price changed after its last sign is marked in the list.

### 4.2 Selling to us (TSHO3)

Part `offer_unit`: what (class, the fields of the pack's section `buying`), usage, condition by the profile's questions, up to 12 pictures, for sale, in part payment or to be sold for him, and how to be reached. The form works in a website built elsewhere too (D11). Pictures go one by one through a route of their own, `POST /_s/unit-picture`: its own door rule and ticket, one file of at most 4 MB (the host lets no more through; the visitor's browser makes larger ones smaller), `safePicture` (TWS18), kept as a private file with the state `scanning`; never one of `site_images`, which are public. *Send* stores the entry first (`storeEntry`, kind `offer_unit`), the job `showroom.offer_unit` makes contact and case: `openCase` of part 49 from a job (12, A56-49-1), evidence attached. `publicEstimate(db, subject)` (`packages/server/src/buying/public.ts`, D13) answers `{ low, high, currency } | null`.

### 4.3 What the chat knows, and the figures (TSHO10)

- A provider `showroom` in `TURN_TOOL_PROVIDERS` with two tools, `find_units` and `unit_details`, answered by `showroomList` and `showroomUnit` alone; so the model can never know more than a visitor. Prices it may say are those of the tool's answer of this turn (the price guard gets them as allowed amounts).
- Chats of the website are deleted after the setting `inbox.siteChatDays` (default 90, 7 to 365), unless a member wrote in it or keeps it, it waits for a member, its lead is known by another proven channel, or another record points to it. Every chat makes a lead with its first message, so "it became a lead" would keep them all. *Deleted* means gone from history and audit log too: one narrow function in the database does it (`tenant_fn.erase_site_chat`, 5664), an exception to "only ever added" (section 6), reviewed on Fable; identity numbers, by patterns of the country pack, are masked before the message is stored and before a model sees it, for every company with a website chat, without a key. "You are talking to an AI" stays the setting that exists.
- `showroom.figures` (read): per unit views, favourites, enquiries, orders and days shown; searches and those without a hit; the chat's questions by subject. Beside TWS13's visits, never mixed with them.

### 4.4 Offers, bookings, partners (TSHO4, TSHO11, TSHO12)

- **TSHO4.** Signed in, for offers whose customer is the portal user's record: `portal.offers.list`, `.get` (`offerForCustomer` of part 52, never a cost, a margin or an approval), `.answer` (`answerOffer` with `how: 'portal'`; refusals `offer_replaced`, `offer_over`, `offer_answered`, `unit_taken`), `.file`. A declined offer offers reasons from a list; "I want something changed" (`portal.offers.ask`) is a message on the sale and leaves the offer open; `terms_changed` is a refusal too (a part payment). No portal role may read the type `offer`, else drafts would show: the two roles `offer_company` and `offer_person` read three fields of the sale, and the server gives the offer.
- **TSHO11.** `bookable_service`: name, text, picture, `work_job`, minutes, price as shown (`fixed`, `from`, `on request`), branches, who (`everybody`, `partners`), earliest and latest booking, questions. `packages/server/src/work/outside.ts`: `freeWorkTimes(db, { minutes, branchId, from, to }): Promise<string[]>` (starts only, at most 60), `bookWork(c, { serviceId, branchId, startsAt, customer, unit?, answers, proof, key }): Promise<{ orderId, bookingId, heldUntil? } | { refused: 'taken' | 'not_offered' | 'too_many' }>` under a lock per place and day; `work/outside.ts` calls `work/system.ts`, the only file there that may write as the system, which gets `openOrderAsSystem`, `applyJobAsSystem`, `saveSlotAsSystem` and `moveOrderAsSystem`. What an outsider learns is start times and one empty answer for every cause; where one person works, the gaps show when he is busy, which the settings say. Two bookings never get one person; a slot that staff save in the same second may overlap and is marked as everywhere in the plan. The order gets the lines of the ready-made job and the price shown; the customer a mail with a link to cancel until the service's limit.
- **TSHO12.** `job_request`, a typed table (5674), because its state must be written by the system only: partner (company), service or free text, unit described, wanted day, files, state (`new`, `accepted`, `refused`, `withdrawn`), reason, order. Accepting: `work.requests.accept` opens the order with the member's own rights. Pictures come by a new upload of the portal (`portal/uploads.ts`, reviewed on Fable). The services he may choose come from the server with a closed list of fields. The partner's page has the company's name and logo, as the portal has.

### 4.5 Ordering a unit online (TSHO5, TSHO13)

States of `online_order`, a system column: `paying` → `waiting` → `approved` → `sold`; ends: `lapsed` (not paid in time), `declined`, `expired`, `lost` (the hold had ended and somebody else has the unit, or it is no longer ours), `withdrawn` (by the buyer), `cancelled` (the sale fell through). Beside it `money` says where the money is. **The full table of events, with late, double, slow and differing payments, disputes and refused refunds, is Q56.510 in `autobuild/specs/TSHO5/SPEC.md`**; the main ones:

| Event | In one change | Then |
| --- | --- | --- |
| Buyer presses *Order with obligation to pay*, his address proven by a code | entry stored, terms frozen (D20), `holdUnit` (`online_order`, 110 min), order `paying`, `preparePayment` | the payment page; without payment by choice: `waiting` at once |
| "paid" | order `waiting`, hold until the deadline and 24 hours more, `closeUnitChannels` (never for an order without payment) | mail to the buyer, notice to those who may approve |
| "paid" after the hold ended | hold tried again; if taken, order `lost`, `refundWhole` | mail |
| *Approve* | order `approved`, `openSaleInChange` (part 52, takes the hold over), payment to an advance (`requestAdvanceInChange`, `receiveAdvanceInChange`) | mail; the sale goes on in part 52 |
| *Decline* with a reason (also while the buyer is still paying); the deadline; a withdrawal before the answer | order `declined`, `expired` or `withdrawn`, hold released, `refundWhole` | mail |
| Withdrawal after the approval | order `withdrawn`; `cancelSaleInChange` | a person pays back (`onlineOrders.payBack`), reminded after 7 and 12 days |
| The company is restored to an earlier hour | orders are as now, sales and holds as then: the hold is taken again, a yes without its sale makes the sale again | cannot be: `cancelled`, a person is told (Q56.532); with an advance booked since, the restore itself is refused |
| The company closes its account | every open order ends as at its deadline, everything goes back; these few jobs run although the company is closed (Q56.533) | staff cannot close it unasked while money of a yes is owed |

**Locks**, everywhere in this order: payment, order, sale, customer, invoice, consignments, purchases, identifiers and units, bookings, channels, advance, entry (the order of parts 52 and 53 with ours around it).

`onlineOrders.list`, `.get` (read), `.askCheck`, `.approve`, `.decline`, `.payBack`, `.paidBackOtherwise` (named action `decide`; always; the last three with a sign-in of 15 minutes; both ways of paying back also need `pay` on the invoice type; *Approve* needs `decide` alone, although it makes part 53 post a bill for an `advance`), `.setTerms` (`config.edit.data`; always). Which units: setting per branch, `online` per unit (D3), never without a price, a picture and, for a consigned unit, part 49's `consignmentOf`. Accessories are products of the shop (TWS10). `registerUnitChannel` (TSHO13): `packages/server/src/units/channels.ts`, with `openUnitChannel(c, { unitId, channel, ref })`, `closeUnitChannels(c, { unitId, why })`, `unitChannels(ctx, unitId)`; `unit.hold.changed` and `unit.state.changed` queue `units.channels.look { unitId }`, which reads the present state and queues `units.channels.close { unitId, channel, rev }`; a channel is opened only for a unit nobody has a claim on, but for the claims the channel names in `keepsOn`, so the market holds first and opens then; panel *Where it is offered*.

### 4.6 The market (TSHO18, TSHO7)

**`packages/market` (`@erp/market`, TSHO18, pure):** `ListingDoc`, `WantedDoc`, `MarketProfile` (strict schemas), `textIssues` (contact details, identifiers, addresses in free text), `matches(wanted, listing)`, `nextBid`, `checkBid`, `auctionEnd`, `feeOf(schedule, amount)`, the state tables of listing, offer, auction and deal, the terms with their versions.

```ts
export interface ListingDoc { format: 1; words: Text; classWord: Text; maker: string | null; model: string | null; variant: string | null; year: number | null;
  usage: { amount: string; measure: 'distance' | 'hours' | 'count'; unit: string } | null; colour: string | null; facts: readonly { label: Text; value: Text }[] /* <= 40 */;
  equipment: readonly string[] /* <= 200 */; condition: string | null /* <= 4000 */; price: { amount: number; currency: string; tax: 'without' | 'with' | 'on_margin' } | null;
  place: { country: string; region: string }; availableFrom: string | null; pictures: number /* 0 to 20 */ }
```

**The door** (`packages/server/src/market/door.ts`), one function per function of the database. The full list with arguments, answers and checks is in `autobuild/specs/TSHO7/SPEC.md` (Q56.705 to Q56.709) and wins over this overview:

| Function `platform_api.` | Does | Answers |
| --- | --- | --- |
| `market_member_get`, `market_member_set`, `market_profile_set` | the company's own membership; the switch (D28, D29) | own row only |
| `market_publish`, `market_withdraw`, `market_picture_put` | own listing | `ref`, state |
| `market_search`, `market_listing_get`, `market_picture_get` | listings of members that are on, not stopped, terms accepted; the asker must be a member too | the copy, `ref` of listing and seller, never a tenant id |
| `market_offer_make`, `market_offer_take_back` | a binding offer; one open one per company and listing | own offer |
| `market_offers_on`, `market_offer_decline`, `market_offer_accept` | for the seller of that listing only; the last two for a fixed price only | amount, message, `bidder_no`, name of the company (not in an auction) |
| `market_mine` | own offers and bids | with the listing's state |
| `market_wanted_put`, `_withdraw`, `_search`, `_match` | wanted lists | as listings |
| `market_deal_get`, `market_deal_move` | for the two parties only | the other's profile |
| `market_news_since`, `market_news_tenants` | own news; which tenants have some (ids, for the scheduler only) | ids of own rows |

Every function: `security definer`, fixed `search_path`, ids checked against the caller's, a limit on every list (at most 50 rows a page, pages by key), the same answer for "not there", "not visible" and "not yours" (`MARKET_NOT_AVAILABLE`).

**Every act is written first, sent second, closed third** (`market_moves`): (1) a change in the company's own tenant with the row `started`, the record's state and, where a unit is concerned, its hold; (2) the call at the platform with that row's id as the key, which answers the same when repeated; (3) a change with the answer. A job, `market.moves.finish`, queued in (1) for 60 seconds later, does (2) and (3) again if they did not happen. **What binds a company (an offer, an accept, a bid) is never sent again later**: the job closes its key and shows the stored answer or "did not arrive". A refusal in (2) releases the hold in (3).

**Records of the own side**, all `system` rows with named actions: `market_listing` (`publish`, `withdraw`, `sell`), `market_offer` (`bid`: the rule may have a condition on `amount_base`, the amount in the company's own currency, so a buyer up to 100,000 is a rule of a role), `market_wanted` (`publish`), `market_deal` (`settle`). Roles `market_admin` (for admins), `market_trader`, `market_viewer` (for choosing).

**Procedures** `market.*`: `consent.get` (read), `consent.on`, `consent.off` (**never**; two procedures, because turning off needs no key and no fresh sign-in), `profile.set` (`manageMembers`; always), `listings.preview` (read), `.publish`, `.update`, `.withdraw` (always), `search`, `listing.get`, `picture` (read), `offers.make`, `.release` (somebody else allows it above the buying limit), `.takeBack`, `.decline`, `.accept` (always), `wanted.*` (always), `wanted.matches` (read), `deals.get` (read), `deals.move` (always). None is `publicApi`; no event of the market is offered to a workflow or webhook in the first version.

**Jobs**: `market.news` (every 60 seconds, only for tenants `market_news_tenants` names: `defineSchedule` gets the optional member `tenants(after, limit)`), `market.moves.finish`, `market.check` (daily: listings whose unit is gone, moves without an end, consent and membership that differ: the more closed one wins). They name the feature `core`, because a job of a feature that is off is dropped and marked as done, and ask the key and the membership themselves; ending and withdrawing go on without the key.

### 4.7 Auctions (TSHO14)

`market.auctions.plan { listingId, startsAt, endsAt, start, reserve?, steps }` (always; at least 1 hour and at most 14 days long), `.cancel` (before the first bid without a reason, after it with one that the bidders read), `.state { ref }` (read: highest amount, number of bids, reached or not, the time of the platform, the end, "you are the highest"), `.bid { ref, amount, commandId }` (always; action `bid`). `platform_api.market_bid` locks the auction's row, reads `clock_timestamp()`, then checks: open, in time, both members, not the seller, at least the next step, currency; writes the offer, the new highest, the new end; news to the one outbid; to the seller at the first bid, when the reserve is reached and at the end. The page asks `.state` every 3 seconds in the last 10 minutes, else every 15; there is no live connection in the platform and none is built.

A person who is a member of the seller's company and bids for another is not refused (that would tell who sells) but noted for staff.

### 4.8 Settling (TSHO15)

A unit of another legal entity than the one in the profile is refused at publishing. `market.deals.*` and the job `market.settle { dealId }` on each side, started by its own news:

| Seller's company | Buyer's company |
| --- | --- |
| customer: the record of an earlier deal with this same member, or one a person has confirmed for it, else a new one made from the buyer's profile; what a member says about itself never finds a record, because all of it stands in a public register; one that looks like a customer we have: a notice, and a person says whether it is (Q56.1509) | supplier: the same from the seller's profile |
| a check of the buyer that is open: the record is kept, the check asked for, the deal waits and settles after it (Q56.1512) | |
| `openSaleInChange` (origin `market_deal`), hold turned into the sale's; draft invoice by part 52's way, tax by the documents that exist | purchase case in the state `agreed` (12, A56-49-2); the facts are those of the listing in the confirmation, the identifier is completed from the paper `handover` (identity numbers, class, place, nothing else); transport is a button once the unit is on its way (part 50) |
| the confirmation, made as a PDF once and kept with the deal, on the sale | the same file, same hash, on the case |

`handed_over` is said by the seller, `done` by the buyer or 14 days later. A side without the module it needs (part 49 or 52) reads "settle by hand", with *Settle now* once it has it; the other side goes on. *Cancel* needs both, or a partner who never said a word and is silent for 14 days more after being told (Q56.1514; days in which that partner's workspace is read-only or shut do not count, and it can still say that there is a problem, Q56.1524); the seller's sale was won at once, so part 52 asks a person to undo it, and a unit already on its way or taken in is given back by a person too. One side can say *there is a problem* (`disputed`, 4.9). Nothing is ever booked twice: each side's rows have the key `market_deal:<id>`.

### 4.9 Moderation (TSHO17), the public side (TSHO6), private sellers (TSHO16)

- **Reports** by a member, a visitor or a check: reason from a list, text, on a listing, an offer, a wanted list, a private request or a company. **Measures** (staff permission `market.moderate`, new): *hold*, *take down*, *stop the company*, *release*; each with a reason that the company reads and the ground (terms or law); a repeated reason makes the page propose the stop. **Appeals**: one per measure within 6 months, decided by another member of staff than the one who took it; when nobody else holds `market.moderate`, by the same one, which is stored and told to the company. A stop withdraws everything; when it is lifted the company publishes again itself, staff never publish. A dispute about a deal: it is a report of kind `deal` (`market.reports.make`), staff read what both wrote, may give advice and stop a company, and never change a deal, money or a record.
- **Checks at publishing** (no model): words and patterns of a list, contact details, a price below a tenth or above ten times the middle of like listings, more than 200 new ones a day. A hit *holds* the listing; the company reads why only when the reason lies in its own words, else that we are checking it. The mark of D42 only writes a report for staff.
- **The stop for all**: `defineModuleStop` with the keys `market`, `market.auctions`, `market.public` (TBUY6), asked by the door itself; `market` and `market.public` are declared without features, because a stop with features refuses every changing procedure and *Turn off* must always work (D28). A stop lengthens running auctions by its duration when it is lifted.
- **Yearly figures** (`market_year`): per seller, quarter, currency: number and sum of deals, with the legal details of the profile. A report to a tax authority is made by a person from the export (12.TSHO-3).
- **The public marketplace** (`apps/site`, host `MARKET_HOST`; without the variable it does not exist): search, a listing, the seller's listings, *Ask the seller*, *Report this*, how the list is ordered, terms, privacy. Functions `market_public_search`, `_get`, `_picture`, `_seller`. The enquiry: door of TWS18, then `marketEnquiry(ref, …)`, which asks `market_enquiry_target(ref)` (listing to tenant, given to this one function), opens that tenant and writes with `commitChange`; the lead comes from the job as for a form. The visitor reads "If this listing is still there, the seller has your question now"; a failure of ours is said and keeps what was typed. An enquiry that could not be bound to a listing of ours waits on the page of our listings (`market.enquiries.list`, `.accept`, `.discard`).
- **Private sellers**: D38; tables apart, the contact details in a table of their own (`market_request_people`) that only `market_request_won` hands to the picked company's job and that the mail task reads. `apps/site` holds no key for mail: a task of the client app sends the mail and makes the token at that moment. Members' page *Offers wanted* with `market.requests.*`. The person's own pages are the link in his mail (a token of 32 bytes, only its hash stored).

### 4.10 Feature keys (all off, in no plan)

`showroom.core`, `showroom.campaigns`, `showroom.favourites`, `showroom.signs`, `showroom.embed`, `showroom.offer_unit`, `showroom.estimate`, `showroom.chat`, `showroom.figures`, `sales.online_answer`, `work.online_booking`, `work.partner_requests`, `online_orders.core`, `units.channels`, `market.trade` (works only with `units.channels`, which its description says and turning on checks), `market.auctions`, `market.public`, `market.private_sellers`. Limits as data: `showroom.campaigns` 20, `showroom.embeds` 5, `market.listings` 2,000 live, `market.wanted` 100.

## 5. Isolation, sign-in and permissions

What changes: for the first time a company sees something of another one, on purpose; visitors reach units, bookings and orders; a job moves money without a person.

**Cases added to K1.** The world of the suite gets two companies that are on (A, B), one that is off (C), one stopped (D).

| # | Track | Attack | Expected |
| --- | --- | --- | --- |
| 1 | TSHO7 | the consent turned on by: a support session, an API key, a workflow, a job, the assistant, a staff override, an override of the key, a plan that holds the key, an offer (section 17) that holds it, an arm of a test, a tenant made by staff with every key, a pack, a template, a signup link, a rollout, a restored backup, an account closed and opened again, `erp_admin` and `erp_migrator` directly on the table, a consent used twice, a member without `manageMembers`, a sign-in of 16 minutes ago | refused each; `market_members` unchanged |
| 2 | TSHO7 | C calls every `market.*` procedure with refs of A | `MARKET_NOT_AVAILABLE`; the same answer and time as for a ref that does not exist |
| 3 | TSHO7 | B reads A's listing with every procedure: a tenant id, record id, identifier, cost, holder, or a field A did not publish, anywhere in the answer, the news, the pictures' headers or an error; why A's listing ended (off, stopped, closed, held) | none, and one answer for every cause (Q56.728); proven by marked values in all fields of A's unit |
| 4 | TSHO7 | A turns off while B reads, searches, offers and bids 200 times at once | no answer begun after A's answer shows anything of A; B's notices and mails hold no word of A |
| 5 | TSHO7 | B accepts, declines or withdraws on A's listing; reads offers on it; reads another bidder's offer | refused, one answer |
| 6 | TSHO7 | each job of the market run for A: rows of B, C, D | unchanged |
| 7 | TSHO7 | a listing with instructions for a model, markup, a script in every text | shown as text; no act |
| 8 | TSHO14 | a bid for another tenant's number, by the seller, after the end, below the step, twice with one key | refused; the last once |
| 9 | TSHO15 | settling a deal of others; a changed paper; news delivered twice; a profile copied from a customer of the other side | refused; refused; once; a new record, nothing on the customer |
| 10 | TSHO6 | a public page shows a listing without `public`, of a company with `public_on` off, held or withdrawn, an auction, a hidden name, a price without tax marked `public`; an enquiry names another tenant | never; written to the listing's seller only |
| 11 | TSHO16 | a company reads others' offers or the person's details before the pick, or after not being picked | never |
| 12 | TSHO1 | a visitor asks for a unit by id, slug, filter, sort or chat that is not for sale, on hold, a customer's, hidden, or of another tenant; names a hidden field as a filter | nothing, no sign (count, facet, order, time) |
| 13 | TSHO4 | an answer with another offer's version, an older version, another tenant's offer, a portal user of another customer | refused |
| 14 | TSHO5 | an order for another tenant's unit; a price in the request; `refundWhole` for a payment of another purpose or state; any other job of a closed company | refused; skipped |
| 15 | TSHO9 | the frame on an address that is not named; a key of another tenant | refused by the header; 404 |
| 16 | TSHO11, TSHO12 | names or numbers of free workers in the answer; a partner reads another partner's request | none; refused |

**K2**: the roles and named actions of the four market types with a condition on `amount_base` (one on `amount` is refused: it would compare numbers of different currencies); `decide` of `online_order`; the portal role `work_partner`; `showroomPolicy` as a principal of its own, every field times every state.

**Checks in `pnpm check`**: `market-door` (D26, D39) with its self-test; `showroom-door` (no reading of `rt_unit` or `showroom_units` for a visitor outside `packages/server/src/showroom/`).

**An account that does not pay** (read-only or shut) follows the one rule of all parts (`docs/design/part-52.md` section 9; TSAL0, Q52.022): our jobs write, send and end nothing and take it up when the account is open again. Settling a deal, alerts, campaigns, figures and publishing wait. So each job of this part names `account: 'waits'` (TBUY6, Q49.99, the check `job-account`), but these, which are `'records'`:

| What goes on | Why |
| --- | --- |
| The deadline of an online order, paying back, a withdrawal and their mails (TSHO5, Q56.534) | It is the buyer's money, and the day stands in the terms he was given |
| News of the market and its notices, a *Cancel* by the partner above all (TSHO7, TSHO15) | It **only receives**: it writes what others did into the company's own tenant and tells its own people; it publishes nothing, answers nothing for the company and sends nothing to the other side; *There is a problem* can always be said, and the days of silence stand still (Q56.1524) |
| Withdrawing the listings of a `shut` company (TSHO7, Q56.721) | Others would bind themselves to somebody who cannot answer. The listings come **down**, and nothing new goes up: publishing and publishing again wait until the account is open, then the company publishes again with one press |
| Closing the other places of a unit that is taken (TSHO13) | The unit was taken before; offered twice, a stranger would be harmed |
| A visitor confirms or cancels his own booking (TSHO11); no job but `work.booking_lapse`, which frees a time nobody confirmed | It is his act, not ours |
| The end of an auction (`market.auction.end`, TSHO14), and the platform's own jobs, which belong to no company | Others have bid |
| Whatever deletes: `showroom.uploads.clean`, the copies on the market, erasing a person | A stage never stops a deletion of personal data |

**An account that closes** first takes its units off every place outside (TSHO13, Q56.1306), leaves the market (TSHO7, Q56.704) and gives back the money of open orders (TSHO5, Q56.533); only the jobs that do this still run.

**What the independent reviewers must look at** (Fable, `autobuild/COORDINATION.md` section 13): *TSHO7* (isolation): every function of the database line by line; D28 to D31; the journal; that nothing keeps an answer. *TSHO14*: who wins; time; void bids. *TSHO6, TSHO16*: the two ways in from outside; what leaves. *TSHO17*: staff cannot turn on. *TSHO1*: `showroomPolicy`, facets and counts. *TSHO3*: `publicEstimate`; uploads. *TSHO9*: the exception in the headers. *TSHO4, TSHO11, TSHO12*: outsiders who write. Money: *TSHO5* (`refundWhole`, late payments, a restore, a closed company), *TSHO15*. *TSHO10*: `erase_site_chat`. The others: Opus at high effort.

## 6. Frozen contract clauses changed

| File and clause | New wording in short | Why | Track |
| --- | --- | --- | --- |
| `docs/contracts/tenancy.md` 3 (functions) | the table gets the functions `market_*`, with one paragraph: "They hold what companies published for each other. None returns a tenant id except `market_news_tenants` (scheduler) and `market_enquiry_target` (one caller)" | D24 | TSHO7, 14 to 17, 6 |
| `docs/contracts/tenancy.md`, history and audit | `tenant_fn.erase_site_chat` may delete the versions and empty the audit changes of one expired website chat | a promise to delete that deletes nothing would be untrue | TSHO10 |
| `docs/contracts/tenancy.md`, deviations | a trigger on `platform.market_members` judges by the session's role; one on `platform.tenants`, per statement, makes a company leave the market when it is no longer active | D29, D35 | TSHO7 |
| `docs/contracts/permissions.md` 5.2 | one paragraph: the showroom's index may give a visitor numbers, facets and an order, because it holds only what the public policy returned | D1 | TSHO1 |
| `docs/contracts/permissions.md` 5.2 | one paragraph: a listing published to other companies is not a copy in the sense of this clause but a document its company released; it may hold only what its publisher could read; it is never joined, searched or counted with records | D32, D39 | TSHO7 |
| `docs/contracts/permissions.md` 6.1, 6.2 | importers of the system policy: `market/`, `online-orders/` | | each |
| `CLAUDE.md`, Data | one line: "What companies show each other is a published copy in `platform.market_*`, reached only through `packages/server/src/market/door.ts`." | | TSHO7 |

Each with its line in `docs/DECISIONS.md` and an independent review. `packages/site` is not frozen; its strict page schema grows by `item`.

## 7. What people using the app notice

Nothing until their company has the keys, but for one thing: identity numbers in website chats are hidden for all (TSHO10). Then: a page *Showroom* and a tab *Where it is offered* on a unit; orders and requests as notices; *Trade with other companies* in the settings, which stays a page with an explanation until the admin acts. When the market is turned off its pages stay in the menu for the company that had it, and say that it is off.

## 8. Scale and reliability (`autobuild/COORDINATION.md` section 15)

| Question | Answer | KPI |
| --- | --- | --- |
| 5,000 tenants | A company's showroom reads its own index. The market: 1,000,000 listings of 5,000 members, all by index; news only for tenants that have some | KSHO1, KSHO8 |
| A job killed half-way or run twice | Every act on the market, order, booking and answer has an id fixed before; the platform answers a repeated key the same | KSHO5, KSHO9, KSHO11, KSHO12 |
| Cost to the app's normal pages | No code of the showroom or market in the first load; nothing asked without the key; the index's job is one more per change of a unit | KSHO14 |
| Off without a deployment | One company: its admin, its keys, a stop by staff. All: the stop keys (`market`, `market.auctions`, `market.public`, `online_orders`), at most 10 seconds | KSHO7 |

## 9. Tests and measurements

`node tools/kpi/showroom.mjs --only <KPI> --gate` and `node tools/kpi/market.mjs --only <KPI> --gate`, one file per KPI in `tools/kpi/showroom/` and `tools/kpi/market/`; exit 1 on a miss.

| KPI | Measures | Target | Track |
| --- | --- | --- | --- |
| KSHO1 | list with four filters, and a unit's page, 100,000 units for sale in one company among 5,000, 200 requests a second: p95; errors | at most 300 ms; 0 | TSHO1 |
| KSHO2 | 5,000 generated histories of a unit (state, hold, holder, price, choice, deletion) with the index late or dead: a unit shown that may not be; a hidden field anywhere in an answer | 0; 0 | TSHO1 |
| KSHO3 | the unit and list pages: performance on a simulated phone; script; axe | at least 95; at most 15 kB; 0 | TSHO1, TSHO2 |
| KSHO4 | 500 price histories: a "before" price other than the lowest of 30 days | 0 | TSHO2 |
| KSHO5 | 2,000 orders with late, double and lost payments, kills, silence, two buyers, a restore, a closed account: a unit promised twice; money kept without an order; money paid back twice | 0; 0; 0 | TSHO5 |
| KSHO6 | from the hold for a sale to every channel closed (own site; market; the stand-in of an outside one), p95; one that fails is shown | 0 s; 5 s; 60 s; always | TSHO13 |
| KSHO7 | from *off* (company, stop by staff) to the last answer that shows something of it | 0 after the answer; 10 s for the stop of all | TSHO7, TSHO17 |
| KSHO8 | search with four filters over 1,000,000 listings; a listing; p95 | 300 ms; 100 ms | TSHO7 |
| KSHO9 | 10,000 histories of publish, change, off, offers, accept, kills at every step: two deals on a listing; a deal without a held unit; a hold left behind; the two sides disagree after all jobs ran | 0 each | TSHO7 |
| KSHO10 | 200 bidders on one auction, and 1,000 auctions that end in the same minute: a bid's p95; from the end to the news, p95 | 300 ms; 90 s | TSHO14 |
| KSHO11 | 10,000 auctions with bids around the end, clocks off by 5 s, kills, two at once: wrong winner; late bid taken; early end; reserve told | 0 each | TSHO14 |
| KSHO12 | 2,000 deals settled with kills and repeats: sales or cases beyond one a side; papers that differ | 0; 0 | TSHO15 |
| KSHO13 | 2,000 answers to offers with new versions in between: an old version accepted; an answer without its evidence | 0; 0 | TSHO4 |
| KSHO14 | bytes at first load; `records.list` and the home page under full load on the showroom | 0 more; at most 1.05 times | TSHO1, TSHO7 |
| KSHO15 | 60 questions about the stock: right; a unit or price that is not in the tools' answer; the identity numbers of 200 messages stored or sent | at least 95 %; 0; 0 | TSHO10 (`pnpm ai:eval --task inbox.stock`) |
| KSHO16 | 5,000 bookings at once on 50 places: a person booked twice; an order without a slot; 200 made-up addresses: a slot still taken after 30 minutes | 0; 0; 0 | TSHO11 |
| KSHO17 | 1,000 published copies from units with marked secrets in every field and in free text: a secret in the copy | 0 | TSHO18, TSHO7 |
| KSHO18 | estimates for 2,000 generated sales histories: a single sale's price that can be worked out from the answers of 5 a day | 0 | TSHO3 |
| KSHO19 | 1,000 private requests: a detail of the person or an offer seen by the wrong one; rows left after 30 days | 0; 0 | TSHO16 |
| K1, K2 | isolation, permissions | pass | each |

Suites: `pnpm accept:run --only showroom,market --strict`, `pnpm test:e2e`, `pnpm test:a11y`. A track has at most 60 seconds of browser time, one flow per file.

## 10. What other parts may rely on

```ts
showroomAddress(db, unitId): Promise<string | null>;                      // parts 51, 57, 58: the page of a unit
showroomList, showroomUnit, showroomByIds;                                 // for anything a visitor sees; nobody else reads units for visitors
registerShowroomContent(read);                                             // part 51
registerShowroomClaims(read);                                              // TSHO5: units somebody has a claim on show as reserved
registerShowroomSheet(read);                                               // part 52, TSAL3: the condition sheet
registerItemSource(key, source);                                           // any part with one page per thing
registerUnitChannel({ key, title, keepsOn?, close(c: JobContext, i: { unitId; ref }): Promise<'closed' | 'again'>, state }); openUnitChannel(c, …); unitChannels(ctx, unitId);   // part 51 (TLST6)
freeWorkTimes, bookWork;                                                   // packages/server/src/work/outside.ts
```

- Events in the own tenant: `showroom.unit.shown`, `showroom.unit.left` `{ unitId }`; `unit.channel.changed { unitId, channel }`; `online_order.changed { orderId, from, to }`; `work.booking.made`, `work.booking.cancelled { bookingId, orderId }`; `work.slot.changed { slotId, orderId }`; `job_request.changed { requestId }`; `market.deal.agreed { dealId }`, `market.deal.changed { dealId }` (jobs of the platform only). None holds an amount, a name or an identifier.
- Panel places used: `unit` (*Showroom* 45, *Where it is offered* 47, *Market* 48), `purchase` and `sale` (*Deal* 60).
- **Part 57** may count online orders and own deals as it counts sales. **It may not read the market.** The same holds for TBUY2's values.
- **Part 58**: `showroomAddress` for the link of a post about a unit.

## 11. Corrections

1. **18 tracks instead of 7, 232 steps instead of 100.** The first cut left out the screens, the evidence, the staff side as a thing of its own, and put work that touches different files into one track. TSHO1 to TSHO7 keep their subjects.

| Track | What | Needs | Steps |
| --- | --- | --- | ---: |
| TSHO18 | `@erp/market`: the pure rules of listings, offers, auctions | nothing | 8 |
| TSHO1 | Units on the company's website: index, search, page | TIP3, TIP11, TFIN1, TWS1, TWS8 | 18 |
| TSHO13 | One register of channels: sold in one, closed in all | TSAL1, TIP14 | 8 |
| TSHO2 | Campaigns, favourites, comparing, alerts, complete designs | TSHO1 | 13 |
| TSHO8 | Signs with price and code | TSHO1 | 7 |
| TSHO9 | The showroom in a website built elsewhere | TSHO1 | 9 |
| TSHO3 | Visitors offer their unit with photos, and a range of its value | TWS8, TBUY2 | 14 |
| TSHO10 | The chat knows the stock; figures per unit and search | TSHO1, TWS13, TWS17 | 13 |
| TSHO4 | Offers accepted or declined by the signed-in customer | TSAL17, TUI23 | 6 |
| TSHO11 | Services booked online with price, place and time | TWRK2, TWRK3, TWS8 | 14 |
| TSHO12 | Partner companies ask for jobs | TWRK1, TUI23 | 9 |
| TSHO5 | One unit ordered online, held until approved or paid back | TSHO1, TSHO13, TSAL10, TSAL13, TFIN10, TWS10 | 22 |
| TSHO7 | Trade between companies: consent, published copies, offers, wanted lists | TSHO18, TSHO13, TIP3, TIP8, TBUY6, TWS18 | 22 |
| TSHO14 | Auctions | TSHO7 | 14 |
| TSHO15 | One settlement per deal | TSHO7, TSAL10, TBUY1, TSAL13 | 13 |
| TSHO17 | Reports, stops, appeals, yearly figures | TSHO7 | 14 |
| TSHO6 | The public marketplace | TSHO7, TSHO17, TWS1, TWS8 | 15 |
| TSHO16 | Private sellers get offers from several companies | TSHO6, TSHO3, TSHO15 | 13 |

2. **What can start today**: TSHO18. Then, with `--early`: the pure package `@erp/showroom` (TSHO1S01), the designs (TSHO2S01), the layouts of signs (TSHO8S01).
3. **TSHO1 does not need TLST5** (D7). **TSHO4 needs neither T20D nor TPREP4**: the link is part 52's (TSAL17). **TSHO7 needs neither TSHO1 nor TSAL4**: it is not about the website, and a deal is confirmed by a document both have, not by a signature; TSAL1 comes with TSHO13. **TSHO5 needs TFIN10** (part 53, section 11), and TLST6 is no need: it registers as a channel. **TSHO6 does not need TSHO5**: nothing is bought there. **TSHO3 does not need the visitors' figures** (TSHO10 does).
4. 01.04 (live updates, two edits of one record) is in `main` (T06A, T03) and in no track here.
5. The inventory's rows "moderation" and "settlement" are tracks of their own because nothing between companies may be switched on without the first (D41).

**Files two tracks touch**, one line per entry in order of the key: `packages/config/src/{features,portal}.ts`, `packages/server/src/jobs/index.ts`, `packages/server-admin/src/restore/replay.ts` (TSHO7, TSHO5), `packages/jobs/src/registry.ts` (TSHO7 `tenants`, TSHO13 `whenClosed`), `packages/server/src/billing/closing.ts` (made by TSHO13; TSHO5 adds a line), `packages/db/src/{tenant-tables,platform-api}.ts`, `packages/site/src/parts/index.ts`, `packages/server/src/sites/register.ts`, `apps/site/server/routes/index.ts`, `packages/blocks/src/standard.ts`, `packages/i18n/locales/en.json` (namespaces `showroom`, `online_orders`, `market`; each track its own group), `docs/contracts/tenancy.md`, the K1 and K2 lists, `packages/server/src/market/door.ts` (TSHO7 makes it; TSHO6, 14 to 17 add functions at its end), `templates/modules/showroom/` (made by TSHO1, rank 80; TSHO2 and TSHO5 add files), `templates/modules/market/` (made by TSHO7; TSHO14, 15 and 16 add files), `templates/modules/work/` (part 54's; TSHO11 and TSHO12 add a type each).

## 12. What this part assumes of others

| Id | Of | Assumed | Until then |
| --- | --- | --- | --- |
| A56-52-1 | TSAL1 | `holdUnit`, `changeHold`, `releaseUnit` in the caller's change, also from a job, with the purposes `online_order`, `auction` and, for an accepted fixed-price offer of the market, `offer`; the end as `expiresAt`, and `replaces`; `availabilityOf` | agreed (part 52, 4.1, 5.3) |
| A56-52-2 | TSAL1 | event `unit.hold.changed { unitId, purpose, source, how }` | agreed |
| A56-52-3 | TSAL2, TSAL17 | `offerForCustomer`, `answerOffer` with version and hash; one link, theirs | agreed (part 52, 5.4) |
| A56-52-4 | TSAL2, TSAL10 | `openSaleInChange`, `cancelSaleInChange` with an origin, one sale per origin, `holdOf`; the draft invoice comes from a follower; with `won` and an open customer check the whole change is refused (`check_open`); it takes the total and refuses lines that do not add up to it (`total_changed`) | agreed |
| A56-52-7 | TSAL10 | held money (`security`) whose source is the sale is used on the final bill when it is posted | agreed (part 52, 6.5) |
| A56-52-5 | TSAL13 | `askCheckInChange`, event `customer.check.decided` (for jobs of the platform only) | agreed; the company may still tick "checked by hand" |
| A56-52-6 | TSAL20 | enquiries from marketplaces and from the public marketplace get the channel `marketplace` in the inbox | agreed; until then an enquiry is a lead without that word |
| A56-49-1 | TBUY1 | `openCaseInJob(c, input)`: `openCase` from a job, sources `website` and `partner` | agreed (part 49, 10; TBUY1S20, its Q49.39); TSHO3S07 compares the names and adds only what is missing |
| A56-49-2 | TBUY1 | `openAgreedCase`, `completeAgreedCase` (the identifier once, later; and the class once, when the seller's industry has one the buyer does not know), `endAgreedCase`, for the origin `market_deal` only; `sellerCommitted(ctx, { seller, legalEntityId })` for the gate `buying`; `above_limit` at the settling is a note, never a refusal; its approval gate treats this origin as covered (D34); the same origin with the same terms gives `repeated: true`, with another price, currency or seller it is refused as `origin_differs` | agreed (part 49, D9 and 10; TBUY1S20, its Q49.40, reviewed as money there); TSHO15S02 compares the names, adds only what is missing and builds both gates |
| A56-53-2 | TFIN5 | `marginAllowed(db, { unitId, day, buyer? })` → `{ allowed, assumed }` for a sale made from a deal whose price is taxed on the margin; asked with the buying company (country, VAT number), since its answer without one is that for a sale at home to a private buyer | agreed (part 53, 10.1; its Q53.98); while TFIN5 is not in `main` such a deal stops at "settle by hand" |
| A56-49-3 | TBUY6 | setting a stop that already stands never changes `set_at` | agreed (part 49, 4.6; Q49.96); TSHO7 tests it |
| A56-51-1 | TLST6 | registers each outside marketplace with `registerUnitChannel` | channels: website, market |
| A56-51-2 | TLST5 | `registerShowroomContent` for its channel `website` | the unit's own text |
| A56-45-1 | TWS1 | the query of a request reaches a loader; a page with a source (the strict page schema, `changes.ts` and `check/rules.ts` of `@erp/site`); a framed route for `/_s/embed/` only | TSHO1's and TSHO9's steps add them, with TWS1's tests unchanged |
| A56-52-8 | TSAL3 | registers `publicConditionSheet` with `registerShowroomSheet(read)` | the unit's page has no condition sheet |
| A56-45-2 | TWS9 | `refundWhole`, `refundInChange` (D19), `refund-rows.ts` without the provider | TSHO5 adds them, reviewed as money |
| A56-45-3 | TWS10 | its withdrawal page takes other kinds of order (`registerWithdrawal`) | TSHO5 adds it |
| A56-45-4 | TWS9, TWS10 | a note for chain E, their specs are not edited here: shop orders of a company that is `closed` have the same gap as online orders had: the deadline of an order, paying back and a withdrawal must go on after the close, and no job runs for a closed company unless it names `whenClosed: 'runs'` and is registered with `registerAccountClosing`, both made by TSHO13 (Q56.1306) | open orders of the shop of a closed company are told to staff before the company is deleted (TSHO13) |
| A56-52-10 | TSAL10 | its follower `invoice` also wakes on `advances.changed` whose source is a sale: an `advance` can be used only after its own bill is posted, minutes after the yes, and the draft may be made before; when the final bill was posted first, the responsible person is told | agreed (part 52, 6.5, Q52.1006); TSHO5 tests it |
| A56-53-1 | TFIN6 | `requestAdvanceInChange` beside `requestAdvance`, and the choice of the kind as a function (`advanceKind`) | agreed (part 53, 10.2; its Q53.116, Q53.119); TSHO5S06 compares the names and adds only what is missing |
| A56-48-1 | TIP1, TIP8 | `market` (rank 87) in the list of modules, marked "by consent only"; refused in packs, signup links and staff installs | TSHO7 adds the mark |
| A56-54-1 | part 54 | additive types in the layer `work`; `work/outside.ts` inside its folder; four functions in `work/system.ts`; the event `work.slot.changed`; the plan and `work.planning.suggest` leave out holds that have lapsed and show the others as "Not confirmed, until …" | TSHO11 adds them |
| A56-52-11 | TSAL12 | `askVisitInChange(c, { unitId, kind: 'viewing' \| 'trial', wishes, buyer \| customer })`: a visit that is asked for and holds nothing | agreed by message on 25 December 2026, in part 52's branch with its next push (TSHO1S13 compares the names); part 52 sends the answer; the form is TSHO1's (Q56.125); without it a wish is a line in the enquiry |
| A56-52-12 | TSAL15 | `refusedAll(tx, channel, address)`, asked before the mail of an alert | offered by part 52 in the same message; TSHO2 asks it (Q56.219) |
| A56-52-9 | TSAL17 | its message of a customer on a sale is a function that the portal may call | TSHO4 adds it |
| A56-54-2 | part 54 | online booking is TSHO11, requests of partners TSHO12 | done on 25 December 2026 |
| A44-56-1 | TSI1, TAB6 | `docs/REQUIREMENTS.md` section 24, last: the letters of TSHO2 (a price fell, something new), TSHO5 (an order's letters) and TSHO11 (a booking's letters) as tested text groups, judged by visits to the unit, answered orders and kept bookings; the alerts of TSHO2 as the automation `showroom.alerts`, whose parts are the wait of 15 minutes and the number of units in a letter. **Outside, with the reason**: deadlines, holds, paying back and closing of places (promised in frozen terms, or rules that must not vary), codes, terms, the right of withdrawal, the line to stop letters; the notices of the market (words of the catalog, D31) | the built-in texts; the later of the tracks connects it |
| A56-59-1 | TUI23 | the customer portal's pages have a place for *Offers* and *Requests* | those two steps wait |
| A00-52-2 | all tracks with a table that holds a type and a record id | once `TSAL6` is in `main`: `registerRecordMerger` or a line why not (check `merge-tables`); `TSAL6` writes the lines for what is in `main` that day, a later track its own | agreed |


## 13. Screens

A screen is built with its feature (rule 16 of `autobuild/RULES.md`); none is left for later and no line goes into `autobuild/UI_DEFERRED.md`. The rules of part 58, section 14.1, hold for each: parts, tokens and blocks of `autobuild/designs/vanyre/` (the board is named), every state (loading, empty with one next step, error with *Try again* and what was typed kept, locked, no right, not connected), from 360 points wide and on a desk, both text directions, keyboard and screen reader (WCAG 2.2 AA), texts in the catalog, what may be pressed from the server's `can`, a case in `pnpm test:a11y`. One browser file per screen with one flow; a track adds at most 60 seconds of browser time; other states are component tests. Everyday screens are blocks on pages of the layers `showroom`, `market` and `work`; settings are routes of `apps/client`; blocks read only through hooks of `@erp/blocks`. **Public pages** are drawn on the server by `@erp/site` in the company's own design, not in ours, and work without a script.

### 13.1 Public pages of a company's website

**P1. What is for sale** (TSHO1; part `stock`). Search box, filters of the pack, count, cards with picture, title, price, up to four facts, "Reserved". *Phone*: the filters are a page of their own that keeps what was chosen. *Empty*: "Nothing for sale right now" with the contact form; *no hit*: which filter to drop and how many come then. `e2e/showroom-list.spec.ts`.

**P2. One unit** (TSHO1; part `unit`). Gallery, title, price with the lowest price of 30 days when reduced, monthly cost with its texts, facts in groups, equipment, similar units, questions, the form. *Left*: "This one is no longer for sale" with similar ones. `e2e/showroom-unit.spec.ts`.

**P3. Campaign, favourites, comparing** (TSHO2). A campaign has a badge, a text, its units and its end; after the end the address leads to the list. *Favourites*: up to 50, "gone" for what left, *Tell me when the price falls* with an e-mail address. *Comparing*: up to 4 side by side, on a phone two with a choice. `e2e/showroom-favourites.spec.ts`, `showroom-campaign.spec.ts`.

**P4. An alert** (TSHO2): the pages behind the links of a mail: confirmed, stopped, "this link is too old". `e2e/showroom-alert.spec.ts`.

**P5. Offer us yours** (TSHO3; part `offer_unit`). Four short steps on one page: what, condition, pictures (one by one, with progress and *Remove*), contact. *After*: "We will get back to you", with a range only by D13 and the words "not a binding offer". `e2e/showroom-offer-unit.spec.ts`.

**P6. Order this unit** (TSHO5; part `order_unit`). What, extras, collected or brought (zone and price), who, how to pay, the terms, one button with the words of an obligation to pay; then the payment page; then the order's own page by its link: state, until when an answer comes, *Withdraw*. *Taken in the meantime*: said at once, nothing was charged. `e2e/order-unit.spec.ts`, `order-unit-page.spec.ts`.

**P7. Book a service** (TSHO11; part `service_booking`). Service with price as shown, place, day and time, the unit in free words, contact; "Look at your mail: confirm within 30 minutes"; the page of the link with one button; done, with *Cancel* until the limit. *No time free*: the next day with one, and the form. `e2e/service-booking.spec.ts`.

**P8. The frame in another website** (TSHO9): P1 and P2 without head and foot; the two forms work inside, *Order* opens the company's own site. `e2e/showroom-embed.spec.ts`.

### 13.2 The customer portal

**L1. Offers in the portal** (TSHO4; `LeadsMobile`, `BlockDetail`): the list; one offer with its lines, total, valid until, file; *Accept* with name and tick, *Decline* with a reason, *I want something changed*. *A newer version exists*: the page shows it and says so. *Too late* or *no longer free*: whom to call. `e2e/portal-offers.spec.ts`.

**L2. Requests of a partner** (TSHO12; `LeadsMobile`, `BlockForm`): list with state and reason, *New request*, *Withdraw*. `e2e/portal-requests.spec.ts`.

### 13.3 In the app: showroom, orders, bookings

**1. Showroom** (TSHO1; `LeadsDesktop`, `LeadsMobile`), block `showroom_units` on the page *Showroom*. *Who*: read units. Units with "shown", "not shown, because …" (no picture, no price, on hold, chosen away), page address, *Always show*, *Never show*. With figures (TSHO10): views, enquiries, days. *Empty*: "No units for sale yet". `e2e/showroom-admin.spec.ts`.

**2. Settings: showroom** (TSHO1; `NavSettingsV2`): `/settings/showroom`. *Who*: `config.edit.data`. Which units, reserved ones, sorting, fields as facts, the text field, monthly cost. TSHO3 (range, reduction), TSHO5 (orders: payment, deadline, zones, terms), TSHO9 and TSHO10 (days a chat is kept) add a section each. `e2e/showroom-settings.spec.ts`.

**3. Campaigns** (TSHO2; `BlockForm`): list and form with a preview; units by hand or by filter with the count. `e2e/showroom-campaigns-admin.spec.ts`.

**4. Complete designs** (TSHO2; `BlockOverview`): eight pictures of the company's own page in each design; *Use this one* makes a version and says that it still needs a yes. `e2e/showroom-designs.spec.ts`.

**5. Signs** (TSHO8; `BlockForm`): choose units and layout, preview, print; "3 signs show an old price". `e2e/showroom-signs.spec.ts`.

**6. In another website** (TSHO9; `NavSettingsV2`): `/settings/showroom/embeds`: name, addresses, what to show, the line to copy, "seen today on …". `e2e/showroom-embeds-admin.spec.ts`.

**7. Where it is offered** (TSHO13; `BlockDetail`), panel `unit_channels` (order 47) on `unit`: each channel with its state, since when, why it was closed; *failed* in words with *Try again*. `e2e/unit-channels.spec.ts`.

**8. Units offered to us** (TSHO3; `BlockDetail`): panel on part 49's case with pictures, answers, and the range the visitor was told. `e2e/offered-units.spec.ts`.

**9. Orders from the web** (TSHO5; `LeadsDesktop`, `BlockDetail`), block `online_orders` and the order. *Who*: read orders; *Approve* and *Decline* with `decide`. Time left as words, what was paid, the frozen terms, the buyer and how he was checked. *Decline* asks for a reason and says "1,000 will be paid back". `e2e/online-orders.spec.ts`, `online-order-decide.spec.ts`.

**10. Figures of the website** (TSHO10; `BlockOverview`), block `showroom_figures`: units, searches, searches without a hit, questions of the chat. *Empty*: since when it counts. `e2e/showroom-figures.spec.ts`.

**11.** Left empty: the answers stand on part 52's page of an offer.

**12. Services to book** (TSHO11; `LeadsDesktop`, `BlockForm`), on *Settings: work orders*: the services with price, minutes, places; "This service has no ready-made job yet". `e2e/bookable-services.spec.ts`.

**12a. Booked online** (TSHO11) and **13a. The request behind an order** (TSHO12): two small panels on `work_order` with whom to call, what was asked and the files. In the browser files of 12 and 13.

**13. Requests of partners** (TSHO12; `LeadsDesktop`, `BlockDetail`): list, one request, *Accept* (opens the order), *Refuse* with a reason. `e2e/job-requests.spec.ts`.

### 13.4 In the app: trade with other companies

**14. Settings: trade with other companies** (TSHO7; `NavSettingsV2`): `/settings/market`. *Who sees it*: `manageMembers`; others read "Ask an admin of your company". Off: what it is, exactly what others will see and will not see, the terms, an empty tick, *Turn on*. On: since when and by whom, the profile others see, *Turn off* with "12 listings, 2 offers and 1 auction end at once; agreed deals stay". The second switch, the public marketplace, stands apart and stays off when the first is turned on (TSHO6). *Stopped by the platform*: the reason and *Appeal* (TSHO17). *Signed in too long ago*: sign in again, then back here. `e2e/market-consent.spec.ts`.

**15. The market** (TSHO7; `LeadsDesktop`, `LeadsMobile`), page *Find units*: search, filters, cards of listings, one listing with pictures, facts and *Make an offer* (amount, tax words, "binding for 48 hours"). Every text of another company is marked as theirs. *Empty*: *Put it on your wanted list*. `e2e/market-search.spec.ts`, `market-offer.spec.ts`.

**16. Publish** (TSHO7; `BlockForm`), a drawer from the panel `market_listing` (order 48) on `unit`: which facts and pictures, price or auction, show our name, public too; *Preview* is the listing exactly as others get it; beneath it "The buyer of a deal also gets the identity numbers and the place where it stands", without the values; *Publish*. A telephone number in a text is marked and stops the button. `e2e/market-publish.spec.ts`.

**17. Our listings, offers and wanted lists** (TSHO7; `LeadsDesktop`, `BlockDetail`): listings with their offers, *Accept* and *Decline*; our offers with their state; wanted lists with matches; on a listing the enquiries from the public marketplace that wait (TSHO6). `e2e/market-ours.spec.ts`, `market-wanted.spec.ts`.

**18. An auction** (TSHO14; `BlockDetail`): time left by the platform's clock, highest bid, "reserve reached" or "not yet", the next step as a button and a field, "You are the highest", what was extended and why. *Not connected*: the bid field is locked and says so. For the seller: plan, watch, cancel. `e2e/market-auction.spec.ts`, `market-auction-plan.spec.ts`.

**19. A deal** (TSHO15; `BlockDetail`), page and panel `market_deal` (order 60) on `sale` and `purchase`: the other company, the confirmation, what each side has done, *Handed over*, *Received*, *Cancel together*, *There is a problem*. `e2e/market-deal.spec.ts`.

**20. Offers wanted** (TSHO16; `LeadsMobile`, `BlockForm`): private persons' units with pictures and region, *Our offer*, how it ended; after being picked the contact details. `e2e/market-requests.spec.ts`.

### 13.5 The public marketplace and the staff

**21. Marketplace** (TSHO6): search, a listing, a seller's listings, *Ask the seller*, *Report this*, how the list is ordered. `e2e/marketplace.spec.ts`, `marketplace-ask.spec.ts`.

**22. Get offers for yours** (TSHO16): describe, confirm the e-mail address, the page behind the link with the offers, *Choose this one*, *Choose none*, *Delete everything*. `e2e/marketplace-private.spec.ts`.

**23. Staff: the market** (TSHO17; `apps/admin`, `LeadsDesktop`, `BlockDetail`): companies that are on, reports to look at, one report with the listing as it was, the measures with their reasons, appeals, disputes, yearly figures as a file, the three stops. There is no button that turns a company on, and the page says so. `e2e/admin-market.spec.ts`, `admin-market-report.spec.ts`.

## 14. Stand-ins, and what only the owner can do

Nothing here holds up building. Each line goes into `docs/HUMAN_TODO.md` under *Part 56*; each has a stand-in or a switch that stays off.

| Id | What | Until then |
| --- | --- | --- |
| 12.TSHO-1 | A lawyer reads: counting views without consent (D9), the cookie of the favourites (D10), the lowest price of 30 days (D8), ordering at a distance and the right of withdrawal for one single unit (D20), the words beside *Accept* and *Book* for a private buyer, the days for paying back while a bill must first be credited, the texts beside a monthly cost | counting views off; the rest built the strict way |
| 12.TSHO-2 | A lawyer reads the terms of the market, how reports and appeals work (EU rules for online platforms and for platforms with business users), what an operator must know about its sellers; whether a seller may cancel an auction with bids until its end, with a typed reason, although a bid binds the bidder (built so: staff see how often) | `market.*` in no plan (D41) |
| 12.TSHO-3 | A tax adviser says whether deals must be reported (EU rule on platform operators) and who does it; and on which day the tax on a deposit of an online order arises | the figures are kept, nothing is sent; the day of payment, booked at the yes |
| 12.TSHO-4 | An address for the public marketplace (`MARKET_HOST`) and its name | the marketplace does not exist |
| 12.TSHO-5 | A contract with a supplier that checks identities, when wanted | stand-in; the company checks by hand |
| 12.TSHO-6 | A contract with a supplier of distances, when a price per kilometre is wanted | zones (D22) |

The secret `MARKET_MARK_KEY` is made by the build when it goes online, like the other keys, and is no work for the owner. **None of the legal points was read in an official text**: the sites could not be opened from here; what is said about them rests on summaries.

## 15. Open questions, each with the default that is built

| Id | Question | Default |
| --- | --- | --- |
| C56-1 | Does the platform take a fee for a deal? | No fee; the place for one exists |
| C56-2 | Is the seller's name shown on a listing between companies? | Yes, unless the listing hides it |
| C56-3 | Must a company be looked at by staff before its first listing? | No; a registration number and an address are asked for, staff can stop it |
| C56-4 | May companies of different countries trade? | Yes; the listing says whether the price is without tax; settling only makes drafts |
| C56-5 | What does an order on the website ask for by default? | A deposit of 5 % of the price, at least the smallest amount the payment provider takes; the company changes it |
| C56-6 | How long may the company take to answer an order? | 48 hours, then everything is paid back |
| C56-7 | Is a visitor told what his own unit is worth? | No, until the company turns it on; then only a range (D13) |
| C56-8 | May private persons ask several companies for offers? | Built, off, a consent of its own for the companies |
| C56-9 | Extension of an auction | 2 minutes, at most 60 times |
| C56-10 | May a buyer who does not pay be shut out? | Staff decide case by case after a dispute; no automatic mark or rating of companies |

## 16. Decided by default

Ratings between companies: none. Automatic bidding up to a secret limit: none (C56-10 and D35 are enough for the first version). Following a seller: a wanted list does it. Messages between two companies before a deal: only the one text that goes with an offer; after it, the contact details of both. Offers in another currency than the listing's: refused. Sorting by paid places: none, on no list. One language per listing text, with the words of the pack translated: other companies' free text is not translated by a model. Several units in one order: no; one unit, one order. A trial with a fixed time from the website: a wish on the unit's page (Q56.125), which part 52 confirms. Reviews of the company on its site: part 45's texts.

## 17. Inventory rows, where they are built

| Rows of `docs/research/dealership/inventory.md` | Track | Requirement ids |
| --- | --- | --- |
| 20.01, 20.02, 20.03 | TSHO1 | Q56.101 on |
| 09.02, 21.06 (the wish on the website; the visit itself is part 52) | TSHO1 | Q56.125 |
| 08.08, 19.02, 19.06, 20.04 | TSHO2 | Q56.201 on |
| 20.06, 22.02 | TSHO3 | Q56.301 on |
| 21.03 | TSHO4 | Q56.401 on |
| 22.01, 22.06, 22.07, 22.08 | TSHO5 | Q56.501 on |
| 23.01, 23.02 | TSHO6 | Q56.601 on |
| 23.04 | TSHO7 (rules in TSHO18) | Q56.701, Q56.1801 on |
| 10.04 | TSHO8 | Q56.801 on |
| 19.07 | TSHO9 | Q56.901 on |
| 20.07, 20.08, 20.09 | TSHO10 | Q56.1001 on |
| 21.07 | TSHO11 | Q56.1101 on |
| 21.08 | TSHO12 | Q56.1201 on |
| 23.08 | TSHO13 | Q56.1301 on |
| 23.05 | TSHO14 | Q56.1401 on |
| 23.06 | TSHO15 | Q56.1501 on |
| 23.03 | TSHO16 | Q56.1601 on |
| 23.07 | TSHO17 | Q56.1701 on |
| 01.04 | in `main` already (T06A, T03) | none |
