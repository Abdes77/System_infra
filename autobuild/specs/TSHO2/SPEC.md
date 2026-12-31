# Spec of track TSHO2: campaigns, favourites, comparing, alerts and complete designs

Part 56 (`docs/design/part-56.md`; read D3 to D6, D8, D10, D12, sections 3, 4.1, 5 and 13). Needs: TSHO1 (`@erp/showroom` with `priceBefore`, `askedPrices`, `showroomPolicy`, `showroomList`, `showroomUnit`, `showroomByIds`, `showroomAddress`, `registerItemSource`; its parts and its page *Showroom*; with it TWS1, TWS8 and the door of TWS18). S01 needs only `main` (`--early`). Migrations 5604 to 5606. Feature keys `showroom.campaigns` (limit 20) and `showroom.favourites`. Branch `claude/final-build-tsho2`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`; one full `pnpm verify` in S13. Texts come from the catalog in every language file, neutral words only. Screens are part of the track. Nothing may stop a hosted app from starting when a variable is missing. Nothing for a visitor reads `rt_unit` or `showroom_units` outside `packages/server/src/showroom/` (check `showroom-door` of TSHO1). **An account that does not pay** (`restricted`, `shut`): a job writes, sends and ends nothing and takes it up when the account is open again (`account: 'waits'`, TBUY6, Q49.99; whichever of it, TSAL0 and this track comes first makes it); only a job that writes down what has already happened outside, or stands among the exceptions, is `'records'`: the table in design section 5 classes each job.

## Where the track starts

In `main`:
- `packages/site`: `SiteDesign` in `src/doc.ts`; `siteCss` in `src/css.ts`; `contrast`, `weakPairs` in `src/colors.ts`; `setDesign`, `setVariant`, `applySiteChanges` in `src/changes.ts`; `canonicalSite`. **There is no set of designs.**
- `sendTenantMail`, `addressHash` (`packages/server/src/email/`). `EmailMessage` (`adapters/email.ts`) has **no member for headers**. Nothing in the code proves an outsider's address or stops a mail by a link: this track makes both, for all.
- Tokens stored as a hash: `newPortalToken`, `isPortalToken`, `portalTokenHash` (`packages/server/src/portal/session.ts`).

From needed tracks: `saveVersion`, `approveVersion` (`packages/server/src/sites/store.ts`); the door (`openDoor`, `DOOR_RULES`, `makeTicket`, `countDoor`, `packages/server/src/sites/door/`); `claimCommand` (`@erp/db`); `siteMode`; `eraseSitePerson` (TWS8). Part 48: the event `unit.price.changed` (TIP3).

## Reuse

`outsideMail` of TWS10 (`packages/server/src/email/limits.ts`, Q45.1012): the first of the two tracks makes it as that spec says. No open source package.

## Requirements

**Complete designs**
- **Q56.201 Eight designs as data.** `packages/site/src/designs/`: `SITE_DESIGNS`, a list of `{ key, name, design: SiteDesign, variants }` (part key to variant key). For each: `weakPairs(design.colors)` is empty; every variant named exists; no two are alike without their colours. At most three new variants of parts, each shown in an example site.
- **Q56.202 Applying is pure.** `designChanges(doc, key, { colors: 'mine' | 'design' })` gives only `setDesign` and `setVariant`. `mine` (the default) keeps the site's 11 colours. Tested over all example sites and designs: after `applySiteChanges` the canonical document with `design` and every `variant` taken out is **byte for byte** the one before.
- **Q56.203 Applying on the server.** `showroom.designs.apply { siteId, basedOn, key, colors, commandId }` (feature `sites.core`, grant `customize`, class `always`): saves a version with `saveVersion`, origin `person`; answers `{ versionId }`. `basedOn` is not the newest version: `site_changed`, nothing saved; `saveVersion` does not ask this today and gets the additive option `mustBeNewest`, asked under its lock. The live site changes only with the company's yes, and the screen says so.
- **Q56.204 Pictures of the designs.** `showroom.designs.preview { siteId }` (read, `customize`): for the newest version its start page, at most its first five sections, drawn in each design as closed HTML with its CSS inside, no script, no outside address, pictures as plain areas; at most 60,000 bytes a design. Shown in `iframe srcdoc` with an empty `sandbox`.

**Campaigns**
- **Q56.205 The table** 5604 `tenant.showroom_campaigns` as in the design, with three members more: `site_id`, `slug` (unique per site, never changed) and `version` (two edits at once: `version_changed`). `units` is `{ ids }` (1 to 200) or `{ filter }` (the grammar of `readFilters`, fields of the pack as `f_<key>`). `name` at most 80, `badge` 24, `text` 600 characters per language, plain text; web addresses, e-mail addresses and markup are refused, and starting runs the look at suspicious websites (`setRiskCheck`) over the texts as for a version: flagged or failed, it does not start. `ends_at` is required, after `starts_at`, at most 180 days later. `state`: `draft`, `on`, `stopped`. Restore kind `restore`.
- **Q56.206 Procedures** `showroom.campaigns.list|get|preview` (read) and `.save|start|stop|remove` (write; `update` of units). `.preview { units }` answers count and the first 12 cards by `showroomByIds` or `showroomList` as a visitor would see them. More than the limit (default 20) of campaigns that are `on`: `limit_reached`.
- **Q56.207 The clock decides, not a job.** A campaign runs when `state = 'on'` and `starts_at <= now < ends_at` by the database's clock, on each answer.
- **Q56.208 The page.** Item source `showroom.campaign` with the part `campaign` (`ITEM_SOURCES`, `registerItemSource`): one item page serves `/<path>/<slug>` for every campaign, so the yes covers it once; the ordinary page at the same path, which TSHO1 demands, lists the running ones with the same part. `showroom.campaigns.addPages { siteId, basedOn }` (`customize`) makes both as a version. `find` may answer `{ leadsTo: <path> }`; `apps/site` then answers 302 with `no-store`: an ended or stopped campaign leads to the page with the part `stock`, else to the start page. A draft or an unknown slug is the site's 404. The page shows badge, text, end (in the site's time zone) and the units, 24 a page.
- **Q56.209 The badge on cards.** `campaignBadges(db, siteId, unitIds, now)` gives at most one badge per unit: that of the campaign that ends first. All cards and the page `unit` show it. A unit that is not public is never in it or its count.
- **Q56.210 The price before** comes only from `priceBefore` over `askedPrices` (TSHO1): the lowest price asked in the 30 days before the last fall. Cards, campaign, comparing and mails show it; the form has no field for it and no campaign can give another one. KSHO4 works out 500 histories a second way. A lawyer confirms the rule (12.TSHO-1).

**Favourites and comparing**
- **Q56.211 The cookie.** `__Host-vs_s`, `Secure`, `Path=/`, `SameSite=Lax`, 180 days from the last press: the units' ids in base64url, newest first, at most 50, nothing else. A module of `packages/site/src/client` writes it, only on a press; the last heart taken away deletes it. The 51st press says that the list is full; a broken value is an empty list. A line says that the choice stays in this browser. The script draws the hearts.
- **Q56.212 The page of favourites**, part `favourites`: drawn by the server from the cookie, `no-store`, `noindex`. The request a loader gets (`{ query, item }`, TSHO1) has one more member, `saved: readonly string[]`, filled only for a page that has this part. Units come from `showroomByIds`; every other id, whatever the reason, is one line "No longer for sale" without title.
- **Q56.213 Comparing**, part `compare`: `?u=<id>,<id>` (`u` in the part's `query`) with 2 to 4 ids, extra ones ignored. The facts of the pack's section `showroom` side by side; empty rows are left out; rows that differ are marked with a word too. Below 600 points two columns, with links to choose which.

**Alerts**
- **Q56.214 The tables.** 5605 `tenant.showroom_alerts` as in the design, **without `token_hash`**, with `site_id`, `address_hash`, `due_at` and `searched_until`; 5606 `tenant.showroom_alert_links`: `token_hash` (key), `alert_id`, `what` (`confirm`, `stop`), `until`. Only hashes are stored, so every mail carries a new link to stop; old ones go on working. Both restore kind `keep`.
- **Q56.215 Asking.** `POST /_s/alert` with a door rule of its own (10 an hour per address, 500 per site, a sum after 5) and `claimCommand`. Kind `price` with a public unit that has a price, or `search` with the filters in their fixed form. The answer is always "If the address is right, a mail is on its way", also when the alert exists, the address is full (20 running alerts; 3 mails to confirm a day by `countDoor`) or `outsideMail` is not `ok`. With `siteMode` `presentation` or the key off there is no form and no route.
- **Q56.216 Proving an address.** `packages/server/src/email/address-proof.ts`: `makeAddressLink(tx, { table, ownerId, what, ttl })` and `openAddressLink`, general, for every track that needs a proven address; `table` is a key of a closed list in the file that knows each table's owner column (`showroom_alert_links`: `alert_id`; TSHO11 adds `work_booking_links`: `booking_id`), never a name from outside. Whichever track is first makes the file. The link to confirm holds 48 hours and once. **`GET /_s/alert/<token>` changes nothing** (mail checkers open links): it shows one button, whose `POST` confirms or stops. The pages need no script, are `no-store`, `noindex`, `Referrer-Policy: no-referrer`; the token is in no log. Unknown, expired, used, of another site: one page, "This link is too old", in the same time. Before the yes only the one mail to confirm is sent.
- **Q56.217 A price falls.** The job `showroom.alerts.mark` on `unit.price.changed` sets `due_at` to 15 minutes later; the schedule `showroom.alerts.send` (300 s) reads the unit by `showroomByIds` and mails only when the price **now** is lower than `last_price_minor` in the same currency. Then `last_price_minor`, `sent_at`. The mail goes first, with the key `showroom-alert:<id>:<price>`: a kill at any point sends it once. For a unit that is not public nothing is sent; the alert stays.
- **Q56.218 A search finds something new.** Once a day per alert: units that match and are for sale since `searched_until`, at most 10 in the mail with a link to the filtered list; none, no mail.
- **Q56.219 The mail** is in the language of the page with company, title, price, price before (Q56.210), address of the unit and link to stop. `EmailMessage` gets the additive member `listUnsubscribe?: string`; the adapter sends `List-Unsubscribe` and `List-Unsubscribe-Post`; the `POST` of a mail program to that address stops the alert without a ticket. An address that is `suppressed` or `invalid` ends its alerts. When TSAL15 is in `main`, the job asks its `refusedAll(tx, channel, address)` before each mail: who answered "nothing at all any more" to any letter gets none, and the alert ends (A56-52-12). Whichever of the two merges second connects it, with a test.
- **Q56.220 The end.** After 6 months `ended`. Waiting rows go after 48 hours, ended ones after 30 days, with their links, by a daily job of the feature `core`. With the key off nothing is sent. `eraseSitePerson` also takes the alerts of an address. The address is in no audit row, event or log.

- **Q56.222 In another website** (TSHO9). The line `campaign` in `EMBED_KINDS` (`packages/server/src/showroom/embeds/kinds.ts`), feature `showroom.campaigns`, added by whichever of the two tracks merges second. `settings`: `{ campaign: <id> | null }` (null: the one that ends first). It draws badge, text, end and units; ended or stopped: the plain list, no 302. In a frame there is no heart, no form for an alert, no cookie read or written; favourites and comparing are no kinds.

**Screens**
- **Q56.221** The screens below, in the look of `autobuild/designs/vanyre/`: every state, from 360 points, both directions, WCAG 2.2 AA, `can` from the server; no line in `autobuild/UI_DEFERRED.md`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KSHO4 500 price histories: a price before other than the lowest of 30 days | 0 | `node tools/kpi/showroom.mjs --only KSHO4 --gate` |
| KSHO3 the new pages, and one page in each design: performance on a simulated phone; script; accessibility findings | at least 95; at most 15 kB; 0 | the same with `KSHO3` |
| Designs: bytes that differ outside `design` and `variant`; weak colour pairs | 0; 0 | `pnpm test packages/site/test/designs` |
| Alerts: 2,000 runs with kills and two workers: mails twice, before the yes, or after the stop | 0 | `pnpm test packages/server/test/showroom/alerts.test.ts` |
| K1, K2, K4 | 0 leaks; 100 %; 0 failed requests | `pnpm kpi:k1 --gate`, `kpi:k2`, `kpi:k4` |

## What changes for people using the app

With `sites.core` on, *Complete designs* appears. The other keys are off.

## Independent review

S12, on **Opus at high effort** (design section 5): the open routes, one answer for every address, links in mails, the cookie, case 12 for campaigns, badges, counts and alerts, and the price before.

## Frozen clauses changed

`docs/contracts/tenancy.md` lists three tables. `docs/THREAT_MODEL.md`: the two open routes and the mails to outsiders.

## Owns, and shared files

Owns `packages/site/src/designs/**`, `packages/site/src/parts/{campaign,favourites,compare}/**`, `packages/server/src/showroom/{campaigns,alerts,designs}/**`, `packages/server/src/email/address-proof.ts`, `apps/site/server/routes/alert.ts`, migrations 5604 to 5606. One line each: the shared files of design section 11 and `packages/server/src/sites/door/rules.ts`. Additive: `mustBeNewest` (TWS1), `leadsTo` and `saved` (TSHO1), `listUnsubscribe` (`packages/server/src/adapters/email.ts`).

## Browser time

At most 60 seconds: favourites 14, campaign 10, alert 12, campaigns in the app 12, designs 12.

## Out of scope

Prices changed by a campaign; discount codes; newsletters; alerts by text message or push; favourites across devices; counting (TSHO10).

Tested texts and versions (A44-56-1): the letters of an alert, and the alerts as the automation `showroom.alerts` (the 15 minutes of Q56.217 and the 10 units of Q56.218 are its parts); proving an address, stopping and the price before stay outside. The later of this track, TSI1 and TAB6 connects it.

## Decisions taken by default

- A rise never raises the price an alert compares with.
- Applying a design hangs on `sites.core`, since it needs no units.

## Screens

| Screen | Procedures | Step | Test |
| --- | --- | --- | --- |
| 4 Complete designs (`BlockOverview`) | `showroom.designs.preview`, `.apply` | S03 | `e2e/showroom-designs.spec.ts` |
| P3 Campaign | item source `showroom.campaign` | S06 | `e2e/showroom-campaign.spec.ts` |
| 3 Campaigns (`BlockForm`) | `showroom.campaigns.*` | S07 | `e2e/showroom-campaigns-admin.spec.ts` |
| P3 Favourites and comparing | parts `favourites`, `compare` | S08 | `e2e/showroom-favourites.spec.ts` |
| P4 Alert: asked, confirmed, stopped, "This link is too old" | `/_s/alert`, `/_s/alert/<token>` | S09 | `e2e/showroom-alert.spec.ts` |

## Step outline

Order: S01 (early), S02, S03. S04; then side by side S05 to S07, S08, and S09 with S10. S11 to S13 last.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSHO2S01 | The eight designs | build | `designs/`, `designChanges`, variants. `pnpm test packages/site/test/designs` | sonnet, medium | opus, high | Q56.201, Q56.202 |
| TSHO2S02 | Applying and drawing them | build | The two procedures, `mustBeNewest`, the size limit. `packages/server/test/showroom/designs.test.ts` | opus, high | opus, high | Q56.203, Q56.204 |
| TSHO2S03 | Screen: complete designs | build | The block, its states, phone. Component tests, `e2e/showroom-designs.spec.ts` | sonnet, medium | opus, high | Q56.221, Q56.203 |
| TSHO2S04 | Tables, keys, limits | build | 5604 to 5606, restore kinds, factories, matrix. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q56.205, Q56.214 |
| TSHO2S05 | Campaigns and the price before | build | Procedures, preview, the clock, KSHO4. `campaigns.test.ts` | opus, high | opus, high | Q56.205, Q56.206, Q56.207, Q56.210 |
| TSHO2S06 | The campaign on the website | build | Item source, `leadsTo`, part, badges, the kind for a frame. `e2e/showroom-campaign.spec.ts` | opus, high | opus, high | Q56.208, Q56.209, Q56.222 |
| TSHO2S07 | Screen: campaigns | build | List, form, preview. Component tests, `e2e/showroom-campaigns-admin.spec.ts` | sonnet, medium | opus, high | Q56.221, Q56.206 |
| TSHO2S08 | Favourites and comparing | build | Client module, cookie, both parts, `saved`. `e2e/showroom-favourites.spec.ts` | opus, high | opus, high | Q56.211, Q56.212, Q56.213 |
| TSHO2S09 | Alerts: asking, proving, stopping | build | `address-proof.ts`, routes, pages, mail to confirm, `listUnsubscribe`. `alert-routes.test.ts`, `e2e/showroom-alert.spec.ts` | opus, high | opus, high | Q56.215, Q56.216, Q56.219 |
| TSHO2S10 | Alerts: sending and ending | build | Mark, send, search, clean, erase; the 2,000 runs. `alerts.test.ts` | opus, high | opus, high | Q56.217, Q56.218, Q56.219, Q56.220 |
| TSHO2S11 | Attack and failure cases | test | Case 12 by campaign, badge, count, cookie, comparing, alert; another company's token; a mail checker; key off; no heart, alert form or cookie in a frame; KSHO3, K1, K2 | opus, high | opus, high | all |
| TSHO2S12 | Independent review | review | Each finding repaired with a case. `node tools/checks/findings.mjs --closed TSHO2S12` | opus, high | opus, high | all |
| TSHO2S13 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4,showroom --strict`; `docs/HOWTO.md` (a site design; proving an address), `docs/RUNBOOK.md`, `docs/THREAT_MODEL.md`, `docs/ARCHITECTURE.md` | sonnet, medium | sonnet, medium | all |
