# Spec of track TSHO7: trade between companies

Part 56 (`docs/design/part-56.md`; read 2.4, 3, 4.6, 5, 6, 9, 11, screens 14 to 17). Companies whose own admin agreed show each other copies of units, get offers, keep wanted lists. Needs: TSHO18, TSHO13 (brings TSAL1's holds), TIP3, TIP8, TBUY6, TWS18. Migrations 5620 to 5629. Feature key `market.trade` (its description says that it needs `units.channels`). Branch `claude/final-build-tsho7`.

Rules that bind every step: `CLAUDE.md`; sections 10, 13, 14 of `autobuild/COORDINATION.md`; `docs/HOWTO.md` (definer functions). A step runs its tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; S22 `pnpm verify`. No missing variable stops an app: without `MARKET_MARK_KEY` publishing is `not_ready`. **An account that does not pay** (`restricted`, `shut`): a job writes, sends and ends nothing and takes it up when the account is open again (`account: 'waits'`, TBUY6, Q49.99; whichever of it, TSAL0 and this track comes first makes it); only a job that writes down what has already happened outside, or stands among the exceptions, is `'records'`: the table in design section 5 classes each job.

## Where the track starts

- `packages/db/src/platform-api.ts`: one method per function, by its SQL name; codes in `CODES`; one call is one transaction, without a statement limit.

## Reuse

Typed tables with `rows: 'system'` (TIP2S01), `rateSourceFor`, text search of PostgreSQL. No package.

## Requirements: data

- **Q56.701 Platform tables** (5620 to 5623) as design 3, and:
  - App roles have no right on them but `erp_admin` `select`; the default rights of 0001 are taken back.
  - `market_members`: switches `trade`, `public`, `private`, each `_on`, `_at`, `_consent`; the last two only with `trade`. New `market_consent_uses` (`consent_id` key, `tenant_id`, `at`).
  - `market_listings`: `id` is the id of the move that made it, `doc text` (the bytes hashed), `picture_set`, `codes text[]` (for staff only). `market_pictures`: key `(set_id, n)`, with `tenant_id`, `state` `there` or `removing`, no foreign key to the company, so that a file is never without a row.
  - `market_offers`: also `rev` (of the copy seen), `why`, `noted`, state `outbid` (both for TSHO14). `market_deals`: `terms` is `DealTerms` as text; `seller`, `buyer` null after a deletion; also `handed_over_at`, `ended_at`, `seller_at`, `buyer_at`, `seller_cancel_at`, `buyer_cancel_at`.
  - `market_news`: key `id`, unique `(tenant_id, seq)`, `seq` null until Q56.708 gives it; `kind` has no closed list; `refs jsonb not null default '{}'` holds the ids of later tracks (`measure_id`, `report_id`, `request_id`), which add no column.
  - New `market_keys` (`key` key, `tenant_id`, `fn`, `input_sha256`, `answer`, `at`), `market_news_heads` (`tenant_id` key, `head`, `taken`; made with the membership).
  - View `platform.market_open`: members with `trade_on`, not stopped, `terms_until` null or ahead, **and `platform.tenants.status = 'active'`**. Every function about another company's thing joins it.
- **Q56.702 The trigger of D29**, `platform.market_members_guard()`: before insert or update, each row, not definer, not `enable always` (the standby copies rows). *Opening* a switch is `on` where it was off or no row was, or a new consent id. It raises `MARKET_CONSENT_ROLE` unless `session_user = 'erp_client'` (the login role, also under a definer function), `MARKET_CONSENT_NEEDED` without an id, `MARKET_STOPPED` with `stopped_at`; then puts the id into `market_consent_uses`, a second use being `MARKET_CONSENT_USED`. `tenant_id`, `ref` never change. All may close. **`market_member_set` never uses `insert … on conflict do update`** (the insert trigger uses up the id): it inserts a closed row, locks, updates. The trigger cannot tell a tenant's job from a request, nor stop its owner: Q56.710 and Q56.720 do.
- **Q56.703 Tenant tables** (5624, 5625) as design 3. `market_consents.user_id` null only when a job turns off; no update, no delete. `market_moves`: no delete, `state` leaves `started` once. Four typed types: `rows: 'system'`, `keep`. **No word of another company** in them before a deal: `market_offer` has our amount, `amount_base`, state, end, `ref`, and the title "Offer 12". A role with a condition of `bid` on `amount` is refused when it is saved: it would compare different currencies.
- **Q56.704 Leaving without the switch.** Closing an account is a plain update (`procedures/tenants.ts`, `billing_advance`, which closes several at once). So `platform.tenants` gets a trigger, definer, after update, **for each statement** with the old and new rows: for those whose `status` left `active` it locks first all their member rows, then all listings concerned, each sorted by id, then calls `market_member_leave(…, 'closed')` for each and `market_note_flush` once. `market_tidy` does it for a member whose `terms_until` has passed (`terms_over`). **It also sets the three switches off** (closing is always allowed, Q56.702): an account that staff or a payment opens again is off, and its own admin turns it on with a new consent; `market.check` writes the consent row *off*. The same `status` of several accounts is changed by one statement in a transaction; `leaving.test.ts` runs two closers at once.
- **Q56.724 Deletion.** `platform_api.market_forget(p_tenant_id)`, `erp_admin` only, may be repeated: leaves, deletes the company's rows and offers, empties its side of deals (the partner then reads "The other company has left the platform", TSHO15, Q56.1508), sets its pictures to `removing` and returns their keys. The phase `objects` of `lifecycle/delete.ts` calls it, removes the files, then calls `market_picture_gone`; `deleteTenant` calls it once more. `RESTORE_OUTSIDE`: `keep`. Its test does not know `buyer`, `seller`: `market_offers`, `market_deals` go into `OUTSIDE_ALWAYS` by hand. The export gets members, listings, wanted lists.

## Requirements: the functions

- **Q56.705 For all.** 5626 (members, news, keys), 5627 (listings), 5628 (offers, deals), 5629 (wanted, tidy, the trigger of Q56.704, and, only if TBUY6's merged function does not keep it (its Q49.96), one on update of `platform.module_stops` that keeps `set_at` of a stop that stands, A56-49-3: TSHO14 and TSHO16 both count time from it). For `erp_client` and `erp_admin`, no dynamic SQL. First argument `p_tenant_id uuid`, the asker; `market_news_tenants`, `market_clean_old`, `market_picture_gone` and `market_after_restore` have none and stand in `ACROSS_TENANTS`, each with its own case. **K** marks a writing one: first `p_key uuid`; it refuses every session but `erp_client` (staff never publish or bid) and waits 3 s for a lock (55P03 is `busy`). *page* is `after_at timestamptz, after_ref, limit`; at most 50 rows, no total. In the table `p_` is left out; types are those of the columns, `limit`, `max`, `n`, versions int4, `find` jsonb, `codes` text[].
- **Q56.706 Order of locks:** own member row `for share` (leaving: `for update`); listings, wanted lists by id; auctions; offers; the deal; news heads by `tenant_id`. **After the last lock** come the clock (`clock_timestamp()`) and the other company's membership, which is not locked. Leaving locks own listings and those with an own offer that is `open` or `outbid`.
- **Q56.707 Answers, not errors.** K answers `{ "done": … }` or `{ "refused": code }`. The key is inserted first; a known one gives the stored answer, a refusal too; for another company, function or input `key_reused`. Codes: `MARKET_NOT_AVAILABLE` (not there, not visible, not yours, not in `market_open`), `changed` (another `rev`), `offer_open`, `offer_bound`, `own_listing`, `currency`, `limit`, `invalid`, `pictures_missing`, `auction_only`, `wrong_state`, `too_late`. Readers give no row. **Making, taking back, declining and accepting an offer work for kind `price` only** (`auction_only`): no seller ends an auction by accepting a bid.
- **Q56.708 Internal functions**, granted to nobody. Later tracks extend or call them:
  - `platform.market_note(…)` writes news without a number, for those concerned, not for who acted, with ids of their own rows only. It locks nothing.
  - `platform.market_note_flush()` is the **last statement of every function that writes**: in one statement it locks the heads of all rows without a number (only this transaction's can be seen), sorted by `tenant_id`, and numbers them. So two that leave at once cannot block each other, and a cursor skips none.
  - `platform.market_publish_checks(p_listing uuid) returns text[]`: empty until TSHO17; called at publishing and every change. It may write reports for staff, and answers only codes that hold; two companies with the same unit are such a report and no code (D42), so nothing in the answer, the state or the time tells it. A code of it or of `p_codes` makes the listing `held`. **The company reads its own `p_codes`, else only `why = 'checking'`**: in `publish`, `mine`, news and notice, whatever the code; all codes stand in `codes`. Else anybody could ask, with an identifier, who has the unit. A test compares the answers byte for byte.
  - `platform.market_listing_end(p_listing uuid, p_state text, p_why text)`: its offers `void`, news.
  - `platform.market_member_leave(p_tenant_id uuid, p_why text) returns jsonb` (counts): own listings, wanted lists `withdrawn`, offers on and by it `void`, news, to itself `member_off` with `refs` `{ why, consentId }`; the switches stay, but for *off* and closing, which set them. *Off*, a stop, closing, terms that ran out and deletion go through it.
  - `platform.market_deal_make(p_deal uuid, p_offer uuid)`: the only maker of a deal: both profiles into `terms`, listing `agreed`, other offers `void`.
  - **Hooks**, empty here: `market_leave_auctions(p_tenant_id uuid, p_why text)`, called first by leaving (TSHO14: finish what is over, then cancel); `market_tidy_auctions(p_tenant_id uuid, p_limit int4)`; `market_tidy_papers(p_tenant_id uuid, p_limit int4)`; `market_deal_moved(p_deal_id uuid, p_side text, p_says text, p_text text)`, called by `deal_move` after its checks; `market_leave_requests(p_tenant_id uuid, p_why text)` (TSHO16), called by leaving and when `private` alone goes off; `market_auctions_lost(p_since timestamptz)`, empty here (TSHO14, Q56.729); `market_listing_may_hold(p_listing uuid) returns boolean`, true here (TSHO14: false once an auction has begun). TSHO14, TSHO15 and TSHO16 replace **only their hook**, no function another one changes too. One exception, for TSHO14 alone: it also replaces `market_publish`, `market_search`, `market_listing_get` and `market_picture_get`, so that kind `auction` can be published and one without its auction stays hidden; no other track may touch these four. A test compares `pg_get_functiondef` of all `market_*` in a migrated and a new database.
- **Q56.728 What another company reads of an ending is one thing.** In news, `mine`, `offers_on`, notices and mails to anybody but the owner, a listing that is `held`, `withdrawn`, `ended` or `cancelled` reads `over`, and an offer or bid that ended with it reads `void` with `why = 'listing_over'`, whatever `p_why` was (`member_off`, `stopped`, `closed`, `terms_over`, `key_off`, `unit_gone`, a measure); in `mine` an offer that ended so keeps reading `over`, also when the listing is released. The only news of it to others are `offer_void` and, for an auction, `auction_cancelled`; one that ran to its end is told as Q56.1421 and Q56.1422 say. The rule holds for `market.auctions.state` too. The true `why`, that of a void bid too, stands only in rows of the company it is about and for staff. Without it B learns that A was stopped or does not pay. One exception: the reason the seller typed for cancelling an auction with bids (Q56.1419). K1 case 3 compares B's news, `mine` and `offers_on` byte for byte across these causes.
- **Q56.709 After *off* or a stop** the two parties still reach their deal, its papers and news, nothing else of others. `news_tenants` asks for news only, not for membership, so TSHO15 needs no change there.
- **Q56.725 No `ref` of a membership without the name beside it** (D27). With a hidden name `seller_ref` is null too; in an auction `buyer_ref`, `buyer_name`, `buyer_country` are null. K1 case 3 looks for A's `ref` in every answer about such a listing and about an auction.

| `platform_api.market_…`, after `p_tenant_id` | Returns | Checks and effects |
|---|---|---|
| `member_get()` | `ref`, switches, `terms_version, terms_until, stopped_at, stopped_reason, profile, rev` | own |
| `member_set(what, on, consent_id, terms_version)` | the row, `ended jsonb` | on: `MARKET_PROFILE_NEEDED`, the trigger's codes. Off of `trade`: all three, leaving, news `member_off` to itself; twice is fine |
| K `profile_set(profile, rev)` | `rev` | makes the closed row; also while off |
| `terms_note(version, until)` | nothing | once, for an older version |
| `picture_put(set_id, n, object_key, widths, sha256)` | `bool` | own set, key `p/market/<set>/<n>`, n 1 to 20 |
| K `publish(listing_id, rev, kind, doc, sha256, find, codes, show_name, public, unit_mark, picture_set, until, max)` | `id, ref, state, why, rev` | id null: new; else changes a `live` one, its offers `void` (`listing_changed`). Hash, members of the doc, number of pictures checked again; `public` needs `public_on`; `auction`: `invalid` until TSHO14, then its owner's alone until it has its auction; 180 days, `max` live. `wanted_match` to at most 200 |
| K `withdraw(listing_id, why)` | `state` | also while off; `agreed` is `wrong_state` |
| `search(find,` *page*`)` | `listing_ref, seller_ref, seller_name, doc, kind, published_at, rev` | `live`, not own, newest first; a hidden name: also no `seller_ref` |
| `listing_get(ref)` | the same, `sha256, until, seller_country, seller_region, own_offer_id` | `live`, or own accepted offer |
| `picture_get(ref, n)` | `object_key, widths, sha256` | the same; also own |
| K `offer_make(ref, rev, amount_minor, currency, message)` | `offer_id, until` | `live`, same `rev`, one open a company, 1 to 10^12, message 1,000, 48 hours |
| K `offer_take_back(offer_id)` | `state` | own, open, at most 10 minutes old |
| `offers_on(listing_id, after, limit)` | `offer_id, bidder_no, buyer_ref, buyer_name, buyer_country, amount_minor, currency, message, state, until, at` | seller; in an auction ref, name, country null |
| K `offer_decline(offer_id)` | `state` | seller |
| K `offer_accept(offer_id, rev)` | `deal_id, sha256` | listing `live`, buyer in `market_open`, offer open and in time |
| `mine(what, after, limit)` | `id, item jsonb` | own things by `what`; also while off |
| K `wanted_put(wanted_id, doc, sha256, find, until, max)`, K `wanted_withdraw(wanted_id, why)` | `id, ref, state` | as publishing |
| `wanted_search(find,` *page*`)` | `wanted_ref, company_ref, company_name, doc, at` | as search |
| `wanted_match(wanted_id,` *page*`)` | as `market_search` | own list; Q56.1810 |
| `deal_get(deal_id)` | `side, state, seller_state, buyer_state, amount_minor, currency, price_tax, terms, sha256, agreed_at` | a party |
| K `deal_move(deal_id, says, text)` | `state` | own side; Q56.1814 |
| `news_since(after, limit)` | `seq, kind, listing_id, offer_id, deal_id, wanted_id, refs, at` | own |
| `news_taken(seq)` | nothing | only rises |
| `news_tenants(after, limit)`, no asker | ids | `head > taken` of active tenants (a closed one would be named every minute for ever); scheduler only; in `ACROSS_TENANTS` |
| `key_close(key)` | the stored answer | none: stores `too_late`, so a late call is refused |
| `tidy(limit)` | `removed` | own: ends what is over, terms too; touches no picture |
| `clean_old(limit)`, no asker, in `PLATFORM_TASKS` | `removed, objects` (keys of pictures, no tenant id) | hourly from `cron.ts`, as TSHO17's `market_clean`: copies go after 90 days (of a deal: 90 days after it is over) **and their pictures become `removing` with them**, news and keys go after 30, loose picture sets after 1 become `removing`; it calls `market_tidy_auctions` and `market_tidy_papers` with `p_tenant_id` null, which means every company, and in this call they only remove by age: nothing is finished, no news. It returns every picture in `removing`, of whichever company. Not a tenant's job: a closed tenant has none (`packages/jobs/src/run.ts`), and its rows would stay |
| `after_restore(since)`, no asker, not in the door | nothing | only while the stop `market` stands; the script of Q56.729; 5629 |
| `picture_gone(set_id, n)` | nothing | no asker; deletes only a row `removing`, after its file; also `erp_admin`, and in `PLATFORM_TASKS` |

## Requirements: the server

- **Q56.710 The door**, `packages/server/src/market/door.ts`: one function per row, first argument `db: TenantDb`, passes `db.tenantId`; none takes, returns or logs a tenant id, nothing is kept between calls. Two more closed lists, the first empty here, the second with `market_clean_old` and `market_picture_gone`: `VISITOR_DOOR` (name → its allowed arguments, none naming a tenant; TSHO6, TSHO16, TSHO17) and `PLATFORM_TASKS` (functions only the files of tasks that `cron.ts` imports call; they answer no tenant id and no company's text; TSHO16, TSHO17). The stops `market`, `market.public` have `features: []` and are asked by the door: with features they would refuse *Turn off* too (D28). Off, withdrawing, deals, news, keys go on. Turning on takes a `ConsentProof`, made only in `market/consent.ts` from a request.
- **Q56.711 On.** `market.consent.on { what, termsVersion, termsSha256, accepted: true, commandId }` (`market.trade`, `manageMembers`) refuses `staffId`, no `userId`, `readOnlyPreview`, an old sign-in (`assertFreshAdmin`), other terms than the newest, a profile not whole, a company whose region is not that of the platform's database (`region_not_ready`: `platform.tenants.region` against `platform.databases`, D24; the page says "not in your region yet"; a test with a second region), `units.channels` off (`channels_off`), **and `not_ready` until the rest is there** (D41): `market/ready.ts` holds what must have registered itself in the code, a gate for `buy`, a gate for `sell`, the settlement (all TSHO15) and the measures (TSHO17). It is no setting and no variable of the environment; tests hand in stand-ins where the server is put together, and one test turns on without each. The browser stack gets them in the same way: for the target `e2e`, `tools/dev/stack.mjs` starts the client API and the worker with `--import ./tools/e2e/market-ready.ts`, which first imports the server's own registrations of the market and then adds a stand-in for what is still missing; no file of `apps/` or `packages/*/src` may name it (`market-door`), and it goes when TSHO15 and TSHO17 are both merged; `public`, `private` until TSHO6, TSHO16. While the membership is off and a `started` move or a live record of our own is left, it does (2) of Q56.712 first, else `off_not_finished`. It is also how new terms are accepted while on. (1) Consent row; (2) `market_member_set`; (3) `installLayers` for the person, else `market.check`. No job ever does (2).
- **Q56.712 Off.** `market.consent.off { what, commandId }`: `manageMembers`, no fresh sign-in, feature `core`, `lockExempt`; no deal stops it. (1) The platform; (2) the consent row, then every `started` move but those of a deal closed with `market_key_close`, then own records ended and holds without a deal released, in portions of 200, each its own change; (3) the files go with the copy (`clean_old`); from (1) on no other company can read them, but for the partner of a deal, because only the door serves them. If (2) stops, the answer still says *off*, and the news `member_off` goes on. **Its job writes a consent row only when `consentId` is still the newest one**, and sets own records to what `mine` says, never to what it believes; so a late news cannot turn a new consent off. When consent and membership differ for 10 minutes, the more closed one wins.
- **Q56.713 The journal.** `runMove(ctx, { kind, body, open, call, close })`. (1) `commitChange`: right, row `started`, record `sending`, hold, event for `market.moves.finish { moveId }` at +60 s. (2) The door. (3) `commitChange` only while `started`: answer, record; a refusal frees the hold. The job repeats (2) for 10 minutes, then calls `market_key_close`; then (3). **What binds (`offers.make`, `offers.accept`, bids) is never sent later**: the job closes the key and shows the stored answer or "did not arrive". Platform away: again every 60 s. Kill points:
  - k1 inside (1): nothing happened. k5 inside (3), k6 request and job at once: one (3), by the guard.
  - k2 before (2), k3 in (2) before its commit: sent once, or closed, hold freed.
  - k4 after the commit of (2): the stored answer; a deal keeps its hold.
  - k7 *off* between any two: refused, hold freed. k8 the job killed at each: as above.
- **Q56.714 Who may bind.** `amount_base` is the amount in the company's base currency, rate of the day; no rate refuses. The limit of `bid` is tested on it in SQL, on the new row inside (1) (`RecordStore.allows` does not see it). Before (1) every gate of that side is asked; one that throws refuses:

  ```ts
  registerBindingGate({ key: string, side: 'buy' | 'sell',
    check(ctx, { userId, amount, askedAmount, currency, listingRef, party: string | null, others: { kind: 'offer' | 'bid' | 'deal'; ref: string; amount: number }[], releases: { by: string; upTo: number }[] }): Promise<'ok' | 'approval_needed'>,
    mayRelease?(ctx, userId): Promise<boolean> })   // the approver's right, for `buy`
  ```

  `offers.make` asks `buy`, `offers.accept` asks `sell` (`askedAmount`: the unit's own asked price, never the listing's, or a cheap listing would be the way round the limit; null without one). TSHO14 asks both, TSHO16 `buy`; TSHO15 registers `buying` and `sales_discount`. For `buy`, `party` is the seller's member `ref` (null for a private person, whom nobody knows before the choice) and `others` what else binds us to that same member, in the base currency: our offers that wait, our highest bid in each auction that still runs, our deals. An advisory lock on tenant and `party` is held from the asking to the written move, so that two at once count each other. The answer `approval_needed` names the sum and how many, and so does the page on which a colleague releases. **A hidden seller** (Q56.725): all open cases of a buyer with sellers whose name is hidden count together as **one** party for the limit (`party` is the fixed word `hidden`, the lock is on tenant and that word), whoever the sellers are; the answer says "with sellers whose name is hidden" and the sum, never a `ref`, so three offers do not pass one by one and nobody learns that two listings share a seller. Once a name is shown, the case counts with its true seller from then on. Test: limit 100,000.00, three offers of 60,000.00 on listings with hidden names, once all of one seller and once of three sellers: the second offer answers `approval_needed` both times, and the two answers are equal byte for byte; after one name is shown that case counts with its seller and the other two together.
- **Q56.726 Release.** `market.offers.release { ref, userId, upTo, commandId }`: somebody for whom every `buy` gate with `mayRelease` says yes lets one colleague bind the company on this listing (`ref` of a listing, or of a private person's request, TSHO16) up to an amount in the base currency. It is a row of `market_moves` (`kind` `release`, `done` at once, nothing is sent), counts 14 days, and stands in `releases`. **The gate answers `approval_needed` until another holder of the right than `userId` has released it**, also to a holder, unless `allowSelfApproval` is on. Refused to who has no right (`not_allowed`), for oneself (`same_person`), for no member. Never for the assistant, a key or a workflow.
- **Q56.715 The copy.** `listings.preview { unitId, choice }` reads through **the caller's** store, only `publicFields` that he sees; `unitForSale` says yes; a unit of another legal entity than the profile's is `entity_differs`. With `units.channels` off: `channels_off`, before anything is sent. **A unit on consignment**: `consignmentOf(ctx, unitId)` → `{ lowest: { amount, currency } | null; until: string | null } | null` (`market/ports/consignment.ts`, provider part 49, also for TSHO14; without a provider a unit on consignment is refused): `below_lowest_price` when the price with tax is lower, `term_ends_before` when the listing would outlast the term. It gives `doc`, `sha256`, `alsoSent` (`identifiers`, `place`: what the buyer of a deal gets besides, as words, never the values, which the caller may not be allowed to see), `textIssues` with **all** identifiers of the unit, also hidden ones (without saying which), and, with the name hidden, with the company's names and the domain of its e-mail address. `publish { unitId, choice, sha256, … }` builds again: another hash is `changed`, an issue refuses. `unit_mark`: HMAC-SHA-256 of the main identifier.
- **Q56.716 Pictures.** Job `market.publish { moveId }`: two a run, `safePicture` (480, 1,280), then (2), (3). `ObjectStore` (today only reads `p/finder/`) gets write, read, remove for `p/market/<uuid>/<n>/<width>.webp`. `GET /api/market/pictures/<ref>/<n>/<width>`: `authorizeProcedure` (as `routes/audit-export.ts`), the door, bytes through the server, `private, no-store`; no signed link, it would outlive *off*.
- **Q56.717 Accepting.** In (1) `holdUnit` with purpose `offer`, `from` now, `to` null, no `expiresAt`, `source` the own `market_listing` (TSHO15's `holdOf`), and `price`, the offer with tax (`without`: by `calculateDocument` with the default sales tax code of the legal entity; without one the price goes as it is, marked as without tax), so that part 49's claim check sees it; `consignmentOf` is asked as in Q56.715. Not held, or `below_lowest_price`: nothing is sent, the offer stays open. **A unique index allows one `started` accepting a listing**: a second with the same source would be `repeated` and could free the first one's hold. The hold stays until TSHO15 replaces it; a deal that is cancelled, for whatever reason, frees it. Event `market.deal.agreed { dealId }`.
- **Q56.718 The channel** `market` (TSHO13), `keepsOn: [{ purpose: 'auction' }, { purpose: 'offer', sourceType: 'market_listing', closeLater: true }]`: a price listing is opened in (3), an auction after its hold; if refused, withdrawn at once. The hold of Q56.717 closes nothing by itself, because the platform may still refuse (`busy`, `changed`, taken back) and closed places do not open again: (3) calls `closeUnitChannels` (`why` `held`) when the answer is a deal, and `market.check` calls it again for a deal whose unit is still open somewhere. `close` withdraws (`unit_gone`); for one that is `agreed` or over it answers `closed` and does nothing. *Keep in step* sends the same choice again when price or pictures change, as who published; a field now hidden from him, an issue: a notice.
- **Q56.719 Procedures** as design 4.6, but `consent.on`, `consent.off`, and `offers.release`; none `publicApi`; both `never` for the assistant. Looking needs `read` on `market_offer`. A person: 120 searches a minute, 60 offers an hour.
- **Q56.720 The check `market-door`** (`tools/checks/`, parser as `experiments-imports.mjs`), a failing fixture for each refusal, a clean tree:
  1. a `market_*` method of `PlatformApi` (read from `contract.ts`) named outside the door, `market/schedule.ts` and the files of `server-admin` listed in `tools/checks/market-door.json`, each with the functions it may name (`erp_admin` only: deletion here, the measures and the last count of TSHO17), and the script of Q56.729 (`erp_client`: `market_member_set`, `market_after_restore`): member, string key, destructured, renamed;
  2. `platform.market_`, `platform_api.market_` in a string outside migrations, `platform-api.ts`, listed files of `server-admin`;
  3. in the door: `tenant` in the name of a parameter, member or type; a first argument that is not `db.tenantId`; `platformApi` handed on; no `TenantDb` and in neither list, or with an argument its list does not name; a function of `PLATFORM_TASKS` used outside a file of `market/` that defines a `CronJob` and is imported by `cron.ts` alone;
  4. the door imported outside `market/`, `procedures/market.ts`, `routes/market-pictures.ts`; `market/` in `buying`, `figures`, `search`, `totals`, `assistant` (but its actions);
  5. `getTenantDb(` inside `market/`, but in `market/enquiry.ts` (TSHO6); `ConsentProof` made outside `consent.ts`;
  6. `market-ready` in a file of `apps/` or `packages/*/src`; the string `p/market/` outside `market/` and `adapters/object-store.ts`;
  7. a later migration with `market_members_guard`, `disable trigger`, `trade_on` or a write to `market_members`, unless listed with a reason.
- **Q56.721 Jobs**, feature `core`: `market.news` (60 s), `market.moves.finish`, `market.publish`, `market.check` (daily). `defineSchedule` gets `tenants?(after, limit): Promise<string[]>`; `runSchedules`, which today asks `tenant_runtime` for every active tenant, then asks only these ids. `market.news`: 50 news, cursor, notices in one change, then `news_taken`. **A notice or mail made from news holds only words of the catalog and ids of the company's own rows**, before a deal never a word, name, amount or picture of another company: it would stay after the other one turned off (D31). K1 case 4 reads B's notices and mails after A's *off*. `market.check`, in this order: started moves; holds of running auctions and agreed deals (TSHO14); settlements (TSHO15); then unit gone, Q56.712, holds without a deal, tidy, terms. New terms: admins are told at once, 14 and 3 days before `terms_until`. A day without `market.trade`, or with the workspace `shut` for not paying (`platform_api.billing_stage`; it stays `active`), (`key_off`) withdraws price listings and wanted lists; TSHO14 adds planned auctions, one that has begun runs to its end. `units.channels` lost later closes nothing. In a locked workspace `market.news` goes on, and `market.check` does only what takes something down (design section 5); settling and publishing wait.
- **Q56.727 After a restore.** The swap sets aside every event since the restore point and brings old holds back. `registerRestoreReplay({ name: 'market' })` (`server-admin/src/restore/market.ts`) queues `market.check` in the swap itself; `REPLAY_REQUIRED` gets `market_moves: 'market'`, so no restore runs without it. A test sells a unit of an agreed deal right after the swap and reads what the check makes of it.
- **Q56.729 After the whole database was restored, or the standby took over with changes lost**, an *off* of the lost time would be undone, and nobody would know. So `docs/RUNBOOK.md` gets the step in "Restore a backup or a point in time", "Switch to the standby" and "Come back at another host from the nightly copy": before the apps start, `pnpm market:after-restore --hold --since <restore point>` sets the stop `market` and **at once, before any app starts, cancels every auction whose end lies between that point and `market_now()`**, because bids of the lost time are gone, and turning off finishes what is over even in a stop (Q56.1417), with the wrong winner. It does so by `platform_api.market_after_restore(p_since)`, for `erp_client`, no asker, named only by this script; it refuses unless the stop `market` stands, calls the hook `market_auctions_lost`, then `market_note_flush`. `standby:switch --disaster` runs it itself after the database is open and before the hosting stage, when the pair that holds the platform is in the run, with its `dataUpTo`; when that time is unknown, every auction that is over and not closed is cancelled; with a test. Then `--finish` compares the consent rows and switches with the old database when it can still be read, turns off what was off there, runs `market.check` for every member that is on (inside the stop, not put off by it), and lifts the stop. It turns off through `market_member_set` as `erp_client`; its file stands in `market-door.json`. **When the old database cannot be read, it turns every membership off** and tells the admins, who turn it on again: the more closed one wins. `market.check` also turns off **a switch** whose `_at` is older than the newest consent row of the same switch that says off; `trade` takes the other two with it. Test: off, restore the platform to before it, both ways: no listing live.
- **Q56.722 The layer** `templates/modules/market` (rank 87, `needsConsent: true`): four types, three roles, pages. `installLayers` refuses it (`module_needs_consent`) but from `consent.ts` and `market.check`. Workflows, webhooks, search, totals leave the four types out.
- **Q56.723 Outside text** is shown as text, marked as theirs; no record, notice, mail or model takes it as an instruction.

## KPIs of this track

| KPI | Target | Command |
|---|---|---|
| KSHO7 *off* while 200 read, search, offer | 0 answers begun after it show anything | `node tools/kpi/market.mjs --only KSHO7 --gate` |
| KSHO8 1,000,000 listings: four filters; one; p95 | 300 ms; 100 ms | the same, `KSHO8` |
| KSHO9 10,000 histories, k1 to k8, also *off* and *on* within 60 s at each; 200 pairs that leave at once with offers on common listings | 0 of each; 0 deadlocks | `KSHO9` |
| KSHO14 first load; calls without the key; statements a quiet minute, 5,000 tenants | 0 bytes; 0; at most 5 | `KSHO14` |
| KSHO17 1,000 units with marked secrets, read by B | 0 | `KSHO17` |
| "Not there", "not visible" | same bytes; medians within 1 ms | `one-answer.test.ts` |
| K1, K2, K4 | 0 leaks; 100 %; 0 failed requests | `pnpm kpi:k1 --gate`, `kpi:k2`, `kpi:k4` |

## What changes for people using the app

Nothing: no plan has the key.

## Independent review

S21, **Fable at high effort**: functions, triggers, locks, journal, gates, pictures, door; D28 to D31.

## Frozen clauses changed

Design 6, with lines in `docs/DECISIONS.md`; also the trigger on `platform.tenants` (`tenancy.md`, deviations).

## Owns, and shared files

Design 11, `tools/e2e/market-ready.ts`, `packages/server/src/market/clean-old.ts` (`clean.ts` is TSHO17's), and shared: `packages/server/src/cron.ts`, `tools/dev/stack.mjs`, `tools/standby/switch.mjs`, `packages/jobs/src/{registry,schedules}.ts`, `adapters/object-store.ts`, `industry/install.ts`, `server-admin/src/{restore/outside,restore/replay,restore/market,lifecycle/delete,lifecycle/export}.ts`.

## Out of scope

TSHO14, TSHO15, TSHO17, TSHO6, TSHO16.

## Decisions taken by default

An open offer can be taken back for ten minutes. A deal cancelled by both does not open the listing again.

## Screens and browser time

At most 60 s, 10 s a file (`e2e/<name>.spec.ts`).

| Screen | Procedures | Tests |
|---|---|---|
| 14 The switch; *New terms*: what changed, until when, tick, *Accept* | `consent.*`, `profile.set` | `market-consent` |
| 15 The market; *Release for a colleague* | `search`, `listing.get`, `picture`, `offers.make`, `.release` | `market-search`, `market-offer` |
| 16 Publish | `listings.*` | `market-publish` |
| 17 Ours | `offers.*`, `wanted.*`, `deals.*` | `market-ours`, `market-wanted` |

## Step outline

In order; S07 with S08, S13 with S14, S16 to S19 side by side. Build and review: opus, high; * is sonnet, medium. Tests in `packages/{db,server,server-admin}/test/market/`.

| Step | Title | Kind | Produces, proven by | Covers (Q56.) |
|---|---|---|---|---|
| TSHO7S01 | Platform tables | build | 5620 to 5623; every role. `guard.test.ts` | 701, 702 |
| TSHO7S02 | Members, news, keys | build | 5626, `market_note_flush`, K1 inputs. `members.test.ts` | 705 to 708 |
| TSHO7S03 | Listings, search | build | 5627, KSHO8. `listings.test.ts` | 705 to 708, 725 |
| TSHO7S04 | Offers, deals, wanted, hooks | build | 5628, 5629; two sessions. `offers.test.ts`, `over.test.ts` | 705 to 709, 725, 728, 729 |
| TSHO7S05 | Tenant tables, layer | build | 5624, 5625. `tables.test.ts` | 703, 722 |
| TSHO7S06 | Leaving, deletion | build | trigger on `platform.tenants` (5629), `market_forget`. `leaving.test.ts` | 704, 724 |
| TSHO7S07 | Door and check | build | `pnpm check:selftest` | 710, 720 |
| TSHO7S08 | Schedules for few | build | `pnpm test packages/jobs` | 721 |
| TSHO7S09 | Consent | build | each kill, off and on. `consent.test.ts` | 711, 712 |
| TSHO7S10 | Journal | build | KSHO9. `moves.test.ts` | 713 |
| TSHO7S11 | Gates, release, consignment | build | with stand-in gates; hidden sellers as one party. `gates.test.ts` | 714, 726 |
| TSHO7S12 | Copy, pictures, publishing | build | `publish.test.ts` | 715, 716, 723 |
| TSHO7S13 | Search, wanted lists | build * | `search.test.ts`, `one-answer.test.ts` | 719, 723 |
| TSHO7S14 | Offers, deals | build | `deals.test.ts` | 709, 714, 717, 719 |
| TSHO7S15 | News, check, channel, restore, the hourly task | build | `jobs.test.ts`, `clean-old.test.ts` (pictures of a deal stay), `restore.test.ts`, `after-restore.test.ts` | 710, 718, 721, 727 to 729 |
| TSHO7S16 | Screen 14 | build | its tests, `pnpm test:a11y`; so S17 to S19 | 711, 712, 721 |
| TSHO7S17 | Screen 15 | build * | | 719, 723, 726 |
| TSHO7S18 | Screen 16 | build * | | 715 |
| TSHO7S19 | Screen 17 | build * | | 717, 719 |
| TSHO7S20 | Attack cases | test | cases 1 to 7 of design 5, all KPIs | all |
| TSHO7S21 | Review | review (**fable, high**) | `node tools/checks/findings.mjs --closed TSHO7S21` | all |
| TSHO7S22 | Acceptance | accept * | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,market,kpi:k1,kpi:k2,kpi:k4 --strict`; HOWTO, RUNBOOK, THREAT_MODEL, ARCHITECTURE | all |
