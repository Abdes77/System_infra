# Spec of track TSHO7: trade between companies

Part 56 (`docs/design/part-56.md`; read 2.4, 3, 4.6, 5, 6, 9, 11, screens 14 to 17). Companies whose own admin agreed show each other copies of units, get offers, keep wanted lists. Needs: TSHO18, TSHO13 (brings TSAL1's holds), TIP3, TIP8, TBUY6, TWS18. Migrations 5620 to 5629. Feature key `market.trade`. Branch `claude/final-build-tsho7`.

Rules that bind every step: `CLAUDE.md`; sections 10, 13, 14 of `autobuild/COORDINATION.md`; `docs/HOWTO.md` (definer functions). A step runs its tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; S20 `pnpm verify`. No missing variable stops an app: without `MARKET_MARK_KEY` publishing is `not_ready`.

## Where the track starts

- `packages/db/src/platform-api.ts`: one method per function, by its SQL name; codes in `CODES`; one call is one transaction, without a statement limit.

## Reuse

Typed tables with `rows: 'system'` (TIP2S01), `rateSourceFor`, text search of PostgreSQL. No package.

## Requirements: data

- **Q56.701 Platform tables** (5620 to 5623) as design 3, and:
  - App roles have no right on them but `erp_admin` `select`; the default rights of 0001 are taken back.
  - `market_members`: switches `trade`, `public`, `private`, each `_on`, `_at`, `_consent`; the last two only with `trade`. New `market_consent_uses` (`consent_id` key, `tenant_id`, `at`).
  - `market_listings`: `id` is the id of the move that made it, `doc text` (the bytes hashed), `picture_set`. `market_pictures`: key `(set_id, n)`, with `tenant_id`.
  - `market_offers`: also `rev` (of the copy seen), `why`, `noted`, state `outbid` (both for TSHO14). `market_deals`: `terms` is `DealTerms` as text; `seller`, `buyer` null after a deletion. `market_news.kind`: no closed list.
  - New `market_keys` (`key` key, `tenant_id`, `fn`, `input_sha256`, `answer`, `at`), `market_news_heads` (`tenant_id` key, `head`, `taken`).
  - View `platform.market_open`: members with `trade_on`, not stopped, `terms_until` null or ahead, **and `platform.tenants.status = 'active'`**. Every function about another company's thing joins it.
- **Q56.702 The trigger of D29**, `platform.market_members_guard()`: before insert or update, each row, not definer, not `enable always` (the standby copies rows). *Opening* a switch is `on` where it was off or no row was, or a new consent id. It raises `MARKET_CONSENT_ROLE` unless `session_user = 'erp_client'` (the login role, also under a definer function), `MARKET_CONSENT_NEEDED` without an id, `MARKET_STOPPED` with `stopped_at`; then puts the id into `market_consent_uses`, a second use being `MARKET_CONSENT_USED`. `tenant_id`, `ref` never change. All may close. **`market_member_set` never uses `insert … on conflict do update`** (the insert trigger uses up the id): it inserts a closed row, locks, updates. The trigger cannot tell a tenant's job from a request, nor stop its owner: Q56.710 and Q56.720 do.
- **Q56.703 Tenant tables** (5624, 5625) as design 3. `market_consents.user_id` null only when a job turns off; no update, no delete. `market_moves`: no delete, `state` leaves `started` once. Four typed types: `rows: 'system'`, `keep`. **No word of another company** in them before a deal: `market_offer` has our amount, `amount_base`, state, end, `ref`, and the title "Offer 12".
- **Q56.704 Leaving for good.** `platform_api.market_forget(p_tenant_id)`, `erp_admin` only: `market_member_leave`, then deletes the company's rows and offers, empties its side of deals, returns the picture keys; `deleteTenant` calls it first and removes the files. `RESTORE_OUTSIDE`: `keep`. Its test does not know `buyer`, `seller`: `market_offers`, `market_deals` go into `OUTSIDE_ALWAYS` by hand. The export gets members, listings, wanted lists.

## Requirements: the functions

- **Q56.705 For all.** 5626 (members, news, keys), 5627 (listings), 5628 (offers, deals), 5629 (wanted, tidy). For `erp_client` and `erp_admin`, no dynamic SQL. First argument `p_tenant_id uuid`, the asker. **K** marks a writing one: first `p_key uuid`; it refuses every session but `erp_client` (staff never publish or bid) and waits 3 s for a lock (55P03 is `busy`). *page* is `after_at timestamptz, after_ref, limit`; at most 50 rows, no total. In the table `p_` is left out; types are those of the columns, `limit`, `max`, `n`, versions int4, `find` jsonb, `codes` text[].
- **Q56.706 Order of locks:** own member row `for share` (leaving: `for update`); listings, wanted lists by id; auctions; offers; the deal; news heads by `tenant_id`. **After the last lock** come the clock (`clock_timestamp()`) and the other company's membership, which is not locked. Leaving locks own listings and those with an own open offer.
- **Q56.707 Answers, not errors.** K answers `{ "done": … }` or `{ "refused": code }`. The key is inserted first; a known one gives the stored answer, a refusal too; for another company, function or input `key_reused`. Codes: `MARKET_NOT_AVAILABLE` (not there, not visible, not yours, not in `market_open`), `changed` (another `rev`), `offer_open`, `offer_bound`, `own_listing`, `currency`, `limit`, `invalid`, `pictures_missing`, `auction_only`, `wrong_state`, `too_late`. Readers give no row. **Making, taking back, declining and accepting an offer work for kind `price` only** (`auction_only`): no seller ends an auction by accepting a bid.
- **Q56.708 Internal functions**, granted to nobody. Later tracks extend or call them:
  - `platform.market_note(…)`: news to those concerned, not to who acted, with ids of their own rows only; raises `head` under the row's lock, so a cursor skips none.
  - `platform.market_publish_checks(p_listing uuid) returns text[]`: empty until TSHO17; called at publishing and every change. A code of it or of `p_codes` makes the listing `held`.
  - `platform.market_listing_end(p_listing uuid, p_state text, p_why text)`: its offers `void`, news.
  - `platform.market_member_leave(p_tenant_id uuid, p_why text) returns jsonb` (counts): own listings, wanted lists `withdrawn`, offers on and by it `void`, news; the switches stay. *Off*, stop and deletion go through it; TSHO14 puts in front: finish auctions that are over.
  - `platform.market_deal_make(p_deal uuid, p_offer uuid)`: the only maker of a deal: both profiles into `terms`, listing `agreed`, other offers `void`.
- **Q56.709 After *off* or a stop** the two parties still reach their deal, its papers and news, nothing else of others.

| `platform_api.market_…`, after `p_tenant_id` | Returns | Checks and effects |
|---|---|---|
| `member_get()` | `ref`, switches, `terms_version, terms_until, stopped_at, stopped_reason, profile, rev` | own |
| `member_set(what, on, consent_id, terms_version)` | the row, `ended jsonb` | on: `MARKET_PROFILE_NEEDED`, the trigger's codes. Off of `trade`: all three, leaving, news `member_off` to itself; twice is fine |
| K `profile_set(profile, rev)` | `rev` | makes the closed row; also while off |
| `terms_note(version, until)` | nothing | once, for an older version |
| `picture_put(set_id, n, object_key, widths, sha256)` | `bool` | own set, key `p/market/<set>/<n>`, n 1 to 20 |
| K `publish(listing_id, rev, kind, doc, sha256, find, codes, show_name, public, unit_mark, picture_set, until, max)` | `id, ref, state, why, rev` | id null: new; else changes a `live` one, its offers `void` (`listing_changed`). Hash, members of the doc, number of pictures checked again; `public` needs `public_on`; `auction`: `invalid` until TSHO14, then its owner's alone until it has its auction; 180 days, `max` live. `wanted_match` to at most 200 |
| K `withdraw(listing_id, why)` | `state` | also while off; `agreed` is `wrong_state` |
| `search(find,` *page*`)` | `listing_ref, seller_ref, seller_name, doc, kind, published_at, rev` | `live`, not own, newest first; hidden name null |
| `listing_get(ref)` | the same, `sha256, until, seller_country, seller_region, own_offer_id` | `live`, or own accepted offer |
| `picture_get(ref, n)` | `object_key, widths, sha256` | the same; also own |
| K `offer_make(ref, rev, amount_minor, currency, message)` | `offer_id, until` | `live`, same `rev`, one open a company, 1 to 10^12, message 1,000, 48 hours |
| K `offer_take_back(offer_id)` | `state` | own, open, at most 10 minutes old |
| `offers_on(listing_id, after, limit)` | `offer_id, bidder_no, buyer_ref, buyer_name, buyer_country, amount_minor, currency, message, state, until, at` | seller; no names in an auction |
| K `offer_decline(offer_id)` | `state` | seller |
| K `offer_accept(offer_id, rev)` | `deal_id, sha256` | listing `live`, buyer in `market_open`, offer open and in time |
| `mine(what, after, limit)` | `id, item jsonb` | own things by `what`; also while off |
| K `wanted_put(wanted_id, doc, sha256, find, until, max)`, K `wanted_withdraw(wanted_id, why)` | `id, ref, state` | as publishing |
| `wanted_search(find,` *page*`)` | `wanted_ref, company_ref, company_name, doc, at` | as search |
| `wanted_match(wanted_id,` *page*`)` | as `market_search` | own list; Q56.1810 |
| `deal_get(deal_id)` | `side, state, seller_state, buyer_state, amount_minor, currency, price_tax, terms, sha256, agreed_at` | a party |
| K `deal_move(deal_id, says)` | `state` | own side; Q56.1814 |
| `news_since(after, limit)` | `seq, kind, listing_id, offer_id, deal_id, wanted_id, at` | own |
| `news_taken(seq)` | nothing | only rises |
| `news_tenants(after, limit)`, no asker | ids | `head > taken`; scheduler only; in `ACROSS_TENANTS` |
| `key_close(key)` | the stored answer | none: stores `too_late`, so a late call is refused |
| `tidy(limit)` | `removed, objects jsonb` | own: ends what is over; removes copies after 90 days, news, keys 30, loose pictures 1 |

## Requirements: the server

- **Q56.710 The door**, `packages/server/src/market/door.ts`: one function per row, first argument `db: TenantDb`, passes `db.tenantId`; none takes, returns or logs a tenant id, nothing is kept between calls. A second closed list, `VISITOR_DOOR`: functions that take only a `ref`; empty until TSHO6. The stops `market`, `market.public` have `features: []` and are asked by the door: with features they would refuse *Turn off* too (D28). Off, withdrawing, deals, news, keys go on. Turning on takes a `ConsentProof`, made only in `market/consent.ts` from a request.
- **Q56.711 On.** `market.consent.on { what, termsVersion, termsSha256, accepted: true, commandId }` (`market.trade`, `manageMembers`) refuses `staffId`, no `userId`, `readOnlyPreview`, an old sign-in (`assertFreshAdmin`), other terms than the newest, a profile not whole; `public`, `private` until TSHO6, TSHO16. (1) Consent row; (2) `market_member_set`; (3) `installLayers` for the person, else `market.check`. No job ever does (2).
- **Q56.712 Off.** `market.consent.off { what, commandId }`: `manageMembers`, no fresh sign-in, feature `core`, `lockExempt`; no deal stops it. (1) The platform; (2) one change: consent row, own records ended, holds without a deal released; (3) a job removes the files. If (2) fails the answer still says *off*, and the news `member_off` does (2). When the two differ for 10 minutes, the more closed one wins.
- **Q56.713 The journal.** `runMove(ctx, { kind, body, open, call, close })`. (1) `commitChange`: right, row `started`, record `sending`, hold, event for `market.moves.finish { moveId }` at +60 s. (2) The door. (3) `commitChange` only while `started`: answer, record; a refusal frees the hold. The job repeats (2) for 10 minutes, then calls `market_key_close`; then (3). **What binds (`offers.make`, `offers.accept`, bids) is never sent later**: the job closes the key and shows the stored answer or "did not arrive". Platform away: again every 60 s. Kill points:
  - k1 inside (1): nothing happened. k5 inside (3), k6 request and job at once: one (3), by the guard.
  - k2 before (2), k3 in (2) before its commit: sent once, or closed, hold freed.
  - k4 after the commit of (2): the stored answer; a deal keeps its hold.
  - k7 *off* between any two: refused, hold freed. k8 the job killed at each: as above.
- **Q56.714 Who may bind.** The limit of `bid` is tested in SQL on the new row inside (1) (`RecordStore.allows` does not see it), on `amount_base` (base currency, rate of the day; no rate refuses). Before (1) `offers.make` asks every gate of `registerBindingGate({ key, check(ctx, { userId, amount, currency, listingRef }) → 'ok' | 'approval_needed' })`; one that throws refuses. TSHO15 registers one; TSHO14 asks them for bids.
- **Q56.715 The copy.** `listings.preview { unitId, choice }` reads through **the caller's** store, only `publicFields` that he sees; `unitForSale` says yes; a unit of another legal entity than the profile's is `entity_differs`. It gives `doc`, `sha256`, `textIssues` with **all** identifiers of the unit, also hidden ones (without saying which). `publish { unitId, choice, sha256, … }` builds again: another hash is `changed`, an issue refuses. `unit_mark`: HMAC-SHA-256 of the main identifier.
- **Q56.716 Pictures.** Job `market.publish { moveId }`: two a run, `safePicture` (480, 1,280), then (2), (3). `ObjectStore` (today only reads `p/finder/`) gets write, read, remove for `p/market/<uuid>/<n>/<width>.webp`. `GET /api/market/pictures/<ref>/<n>/<width>`: `authorizeProcedure` (as `routes/audit-export.ts`), the door, bytes through the server, `private, no-store`; no signed link, it would outlive *off*.
- **Q56.717 Accepting.** In (1) `holdUnit` with purpose `offer`, `from` now, `to` null, no `expiresAt`, `source` the own `market_listing` (TSHO15's `holdOf`). Not held: nothing is sent. **A unique index allows one `started` accepting a listing**: a second with the same source would be `repeated` and could free the first one's hold. The hold stays until TSHO15 replaces it; a deal cancelled by both frees it. Event `market.deal.agreed { dealId }`.
- **Q56.718 The channel** `market` (TSHO13), `keepsOn: [{ purpose: 'auction' }, { purpose: 'offer', sourceType: 'market_listing' }]`: a price listing is opened in (3), an auction after its hold; if refused, withdrawn at once. The hold of Q56.717 closes the **other** channels; the second entry keeps this one until the deal is made. `close` withdraws (`unit_gone`); for one that is `agreed` or over it answers `closed` and does nothing. *Keep in step* sends the same choice again when price or pictures change, as who published; a field now hidden from him, an issue: a notice.
- **Q56.719 Procedures** as design 4.6, but `consent.on`, `consent.off`; none `publicApi`; both `never` for the assistant. Looking needs `read` on `market_offer`. A person: 120 searches a minute, 60 offers an hour.
- **Q56.720 The check `market-door`** (`tools/checks/`, parser as `experiments-imports.mjs`), a failing fixture for each refusal, a clean tree:
  1. a `market_*` method of `PlatformApi` (read from `contract.ts`) named outside the door and `market/schedule.ts`: member, string key, destructured, renamed;
  2. `platform.market_`, `platform_api.market_` in a string outside migrations, `platform-api.ts`, listed files of `server-admin`;
  3. in the door: `tenant` in the name of a parameter, member or type; a first argument that is not `db.tenantId`; `platformApi` handed on; no `TenantDb` and not in `VISITOR_DOOR`, or in it with more than a `ref`;
  4. the door imported outside `market/`, `procedures/market.ts`, `routes/market-pictures.ts`; `market/` in `buying`, `figures`, `search`, `totals`, `assistant` (but its actions);
  5. `getTenantDb(` inside `market/`; `ConsentProof` made outside `consent.ts`;
  6. a later migration with `market_members_guard`, `disable trigger`, `trade_on` or a write to `market_members`, unless listed with a reason.
- **Q56.721 Jobs**, feature `core`: `market.news` (60 s), `market.moves.finish`, `market.publish`, `market.check` (daily). `defineSchedule` gets `tenants?(after, limit): Promise<string[]>`; `runSchedules`, which today asks `tenant_runtime` for every active tenant, then asks only these ids. `market.news`: 50 news, cursor, notices in one change, then `news_taken`. `market.check`: tidy, unit gone, open moves, Q56.712, new terms, holds without a deal; **a day without the key withdraws the listings (`key_off`)**.
- **Q56.722 The layer** `templates/modules/market` (rank 85, `needsConsent: true`): four types, three roles, pages. `installLayers` refuses it (`module_needs_consent`) but from `consent.ts` and `market.check`. Workflows, webhooks, search, totals leave the four types out.
- **Q56.723 Outside text** is shown as text, marked as theirs; no record, notice, mail or model takes it as an instruction.

## KPIs of this track

| KPI | Target | Command |
|---|---|---|
| KSHO7 *off* while 200 read, search, offer | 0 answers begun after it show anything | `node tools/kpi/market.mjs --only KSHO7 --gate` |
| KSHO8 1,000,000 listings: four filters; one; p95 | 300 ms; 100 ms | the same, `KSHO8` |
| KSHO9 10,000 histories, k1 to k8 | 0 of each; 0 deadlocks | `KSHO9` |
| KSHO14 first load; calls without the key; statements a quiet minute, 5,000 tenants | 0 bytes; 0; at most 5 | `KSHO14` |
| KSHO17 1,000 units with marked secrets, read by B | 0 | `KSHO17` |
| "Not there", "not visible" | same bytes; medians within 1 ms | `one-answer.test.ts` |
| K1, K2, K4 | 0 leaks; 100 %; 0 failed requests | `pnpm kpi:k1 --gate`, `kpi:k2`, `kpi:k4` |

## What changes for people using the app

Nothing: no plan has the key.

## Independent review

S19, **Fable at high effort**: functions, trigger, locks, journal, pictures, door; D28 to D31.

## Frozen clauses changed

Design 6, with lines in `docs/DECISIONS.md`.

## Owns, and shared files

Design 11, and shared: `packages/jobs/src/{registry,schedules}.ts`, `adapters/object-store.ts`, `industry/install.ts`, `server-admin/src/{restore/outside,lifecycle/delete,lifecycle/export}.ts`.

## Out of scope

TSHO14, TSHO15, TSHO17, TSHO6, TSHO16.

## Decisions taken by default

An open offer can be taken back for ten minutes. A deal cancelled by both does not open the listing again.

## Screens and browser time

At most 60 s, 10 s a file (`e2e/<name>.spec.ts`).

| Screen | Procedures | Tests |
|---|---|---|
| 14 The switch | `consent.*`, `profile.set` | `market-consent` |
| 15 The market | `search`, `listing.get`, `picture`, `offers.make` | `market-search`, `market-offer` |
| 16 Publish | `listings.*` | `market-publish` |
| 17 Ours | `offers.*`, `wanted.*`, `deals.*` | `market-ours`, `market-wanted` |

## Step outline

In order; S06 with S07, S11 with S12, S14 to S17 side by side. Build and review: opus, high; * is sonnet, medium. Tests in `packages/{db,server}/test/market/`.

| Step | Title | Kind | Produces, proven by | Covers (Q56.) |
|---|---|---|---|---|
| TSHO7S01 | Platform tables | build | 5620 to 5623; every role. `guard.test.ts` | 701, 702 |
| TSHO7S02 | Members, news, keys | build | 5626, K1 inputs. `members.test.ts` | 705 to 708 |
| TSHO7S03 | Listings, search | build | 5627, KSHO8. `listings.test.ts` | 705 to 708 |
| TSHO7S04 | Offers, deals, wanted | build | 5628, 5629; two sessions. `offers.test.ts` | 705 to 709 |
| TSHO7S05 | Tenant tables, layer | build | 5624, 5625, `market_forget`. `leaving.test.ts` | 703, 704, 722 |
| TSHO7S06 | Door and check | build | `pnpm check:selftest` | 710, 720 |
| TSHO7S07 | Schedules for few | build | `pnpm test packages/jobs` | 721 |
| TSHO7S08 | Consent | build | each kill. `consent.test.ts` | 711, 712 |
| TSHO7S09 | Journal, gates | build | KSHO9. `moves.test.ts` | 713, 714 |
| TSHO7S10 | Copy, pictures, publishing | build | `publish.test.ts` | 715, 716, 723 |
| TSHO7S11 | Search, wanted lists | build * | `search.test.ts`, `one-answer.test.ts` | 719, 723 |
| TSHO7S12 | Offers, deals | build | `deals.test.ts` | 709, 714, 717, 719 |
| TSHO7S13 | News, check, channel | build | `jobs.test.ts` | 718, 721 |
| TSHO7S14 | Screen 14 | build | its tests, `pnpm test:a11y`; so S15 to S17 | 711, 712 |
| TSHO7S15 | Screen 15 | build * | | 719, 723 |
| TSHO7S16 | Screen 16 | build * | | 715 |
| TSHO7S17 | Screen 17 | build * | | 717, 719 |
| TSHO7S18 | Attack cases | test | cases 1 to 7 of design 5, all KPIs | all |
| TSHO7S19 | Review | review (**fable, high**) | `node tools/checks/findings.mjs --closed TSHO7S19` | all |
| TSHO7S20 | Acceptance | accept * | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,market,kpi:k1,kpi:k2,kpi:k4 --strict`; HOWTO, RUNBOOK, THREAT_MODEL, ARCHITECTURE | all |
