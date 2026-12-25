# Spec of track TSHO6: the public marketplace

Part 56 (`docs/design/part-56.md`; read D8, D25 to D28, D31, D37, D39, D41, 4.6 "The door", 4.9, 5 (cases 7 and 10), 6, 8, screens 14, 16, 17 and 21, 14). Visitors see, on an address of the platform's own, the listings of companies whose admin chose that apart, and ask the seller; the question goes to that company and nowhere else. Needs: TSHO7 (members, listings, pictures, the door), TSHO17 (reports, the stop), TWS1 (`apps/site`, its routes and headers), TWS8 (forms that make leads; it brings TWS18, the public door). Migrations 5650, 5651 (block 5650 to 5656). Feature key `market.public`, off, in no plan. Branch `claude/final-build-tsho6`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the acceptance step runs one full `pnpm verify`. Built-in texts come from the catalog, with neutral words only (unit, seller, buyer, listing). Screens are part of the track. Nothing may stop a hosted app from starting when a variable is missing: without `MARKET_HOST` the marketplace does not exist. **What a stranger causes leaves only ids and codes in an audit row, an event and a log line.** A lawyer confirms what is said about law (12.TSHO-1, 12.TSHO-2). **An account that does not pay** (`restricted`, `shut`): a job writes, sends and ends nothing and takes it up when the account is open again (`account: 'waits'`, TBUY6, Q49.99; whichever of it, TSAL0 and this track comes first makes it); only a job that writes down what has already happened outside, or stands among the exceptions, is `'records'`: the table in design section 5 classes each job.

## Where the track starts

- **TWS1**: `createSiteApp({ routes })` in `packages/server/src/sites/app.ts`; every address of a site goes host, switch, feature, stage, status, version (`createSiteGate` in `serve.ts`), and the tenant comes from the host. `apps/site/server/{index,hosted}.ts`; health on every host; two connections to the platform's database, statements of at most 2 s; the app holds no key for mail, payments or models. `reserved()` of the three `DomainSurface`s in `packages/server/src/custom-domains.ts` names our own domains; `sitesDomainProblem()` in `sites/host.ts`.
- **TWS18**: `openDoor(request, site, rule)`, `makeTicket`, `ticketAnswer`, `doorRefusal`, `countDoor` in `packages/server/src/sites/door/`; `DOOR_RULES`, `CALLER_KEEPS`; the site is `{ tenantId, siteId, host }`, three texts that are not empty; a ticket's place is `{ versionId (a uuid), pageKey, sectionId }`, the last two `[A-Za-z0-9._-]{1,80}`.
- **TWS8**: the setting `sites`/`binding`, the job `sites.entry`, which finds or makes the lead; `eraseSitePerson`.
- **TSHO7**: `market_members.public_on`, `public_consent` and the trigger of D29; `market_listings.public`; `tenant.market_consents` (`what` may be `public`); pictures under `p/market/`. The door's closed lists: `VISITOR_DOOR` (name → allowed arguments, none a tenant) and `PLATFORM_TASKS`. **TSHO17**: `reportByVisitor`, the stop `market.public`.
- `packages/site`: `render/kit.tsx`, `siteCss`, `jsonForScript` in `structured.ts`, the locales `en`, `sv`, `ar`. `claimCommand` in `packages/db/src/command-log.ts`. `createMemoryRateLimiter`, `addressKey` in `packages/server/src/middleware/route-limiter.ts`.

## Reuse

The above; nothing from npm.

## Requirements

- **Q56.601 A second host in one app.** `packages/server/src/market/public/app.ts`: `createMarketSite(deps)`. The entry of `apps/site` asks the host first: `/api/health`, then exactly `MARKET_HOST` → the marketplace, then everything else unchanged → `createSiteApp`. The marketplace has no tenant, no site and no gate of sites; `createSiteApp` never sees its host, and the marketplace answers no other host. TWS1's routes and tests stay as they are.
- **Q56.602 The address.** `marketHostProblem()` says why `MARKET_HOST` is unfit (no hostname; equal to, or where the refusal of production applies under or above, `APP_DOMAIN`, `TENANT_DOMAIN`, `PORTAL_DOMAIN`, `SITES_DOMAIN`): then the marketplace answers 503 and health names `market_host_invalid`, without turning the health of the sites red. `reserved()` of all three surfaces names it, so no company can ask for it.
- **Q56.603 The order of every request**: the stops `market` and `market.public` (TBUY6, at most 10 s) → limits → the route. A stop is a plain 404.
- **Q56.604 Nothing is kept.** Every page, picture and refusal: `no-store`, for the network too, no `ETag`, no copy in memory, so that *off* holds from the next request (D31). Only style, script and fonts, which are ours, are kept. Headers as Q45.108 word for word; no cookie is set or read.
- **Q56.605 Functions** (5651): `market_public_search`, `market_public_get`, `market_public_picture`, `market_public_seller`, `market_public_map`, `market_public_note`, `market_enquiry_target`. Each reads only listings `live`, `public`, of kind `price`, with `show_name` true, with no price or one whose tax is not `without`, whose time is not over, of members with `trade_on` and `public_on`, not stopped, whose terms are accepted and whose tenant is active. The answers are built from named columns and named members of the doc, never the whole doc: no tenant id, mark, `rev`, offer, count of offers or `show_name`. **The `ref` of a seller stands only beside his name**: a listing whose name is hidden is in no answer, also not in `market_public_seller`, so the seller's other listings never tell of it; were one ever returned, `seller_ref` is null as on the companies' market (D27). "Not there", "not public" and "not yours" are one answer, the page 404 "This listing is not available", in the same time (within 20 ms at the median of 1,000).
- **Q56.606 In the door.** `VISITOR_DOOR` gets, with exactly these arguments: `publicSearch(find, page)`, `publicListing(ref)`, `publicPicture(ref, n, width)`, `publicSeller(ref, page)`, `publicMap(part)`, `publicNote(ref, what)`, `enquiryTarget(ref)`. They take no `TenantDb`, because a visitor has none. `market-door` refuses another argument, a function that is not on the list, and any import of `enquiryTarget`, the only one that answers a tenant id, but in `packages/server/src/market/enquiry.ts`.
- **Q56.607 What may be public.** `public` on a listing is refused (`not_public`, with the reason) when `public_on` is false, for an auction (only members bid), when the listing hides the seller's name (a consumer must know who sells), and when the price is `without` tax. A price `with` tax or `on_margin` is allowed, and so is no price: "Ask for the price". A reduced price is never shown as such: there is no "before". When one of these becomes true later, the listing stays on the market and leaves the marketplace.
- **Q56.608 The second consent.** `market.consent.on` and `.off { what: 'public', … }` under all rules of D28 and D29, only while `trade` is on; its own terms (`publicText` of `MARKET_TERMS`, TSHO18) with version and hash. Turning `trade` off ends both; turning it on again leaves `public` off, and no listing becomes public by the second switch: each is marked by a person. Turning `public` off takes all of them off the marketplace in one statement and leaves them on the market. When the key `market.public` is gone or the account is shut, `market.check` turns `public_on` off within a day (off needs no consent).
- **Q56.609 Pages** in `en`, `sv`, `ar` (`/`, `/sv/…`, `/ar/…`): search, `/l/<ref>`, `/s/<ref>` (a seller), `/order` (how the list is ordered), `/terms`, `/privacy`; `robots.txt`; `sitemap.xml` with maps of 10,000 listings by key. Filters are a form with `GET`: class, maker, model, year, usage, price, country, words; at most 25 a page and 40 pages, then "Choose a filter"; unknown names change nothing; filtered addresses are `noindex`. Order: newest first, with the sentence that nothing can be bought. No script is needed anywhere.
- **Q56.610 The seller.** Name, address, country, registration number, "a company", and that a contract is made with him and not with us. Not his e-mail address or telephone number: the form reaches him.
- **Q56.611 Another company's words** are text: escaped, no link is made from them, `lang` and `dir` set, marked as the seller's. Structured data (`Product`, `Offer`) through `jsonForScript`.
- **Q56.612 Asking the seller.** `POST /_s/ask`: name, e-mail or phone, message of at most 2,000 characters, the ref of the listing in the ticket's place (`sectionId`), never a tenant. Rule `{ name: 'market-ask', perAddress: 10 an hour, perSite: 100,000 an hour, proofAfter: 60, usedBy: 'caller' }`: above 60 an hour each sending of a script solves a sum, the whole marketplace is never closed, and `perSite`, which only marks (`sites/door/counters.ts`), is so high that a stranger cannot make every seller's enquiries `suspect`. What limits is counted per listing (Q56.614). With the site `{ tenantId: 'market', siteId: 'market', host: MARKET_HOST }`. The ticket's `versionId` is a fixed id, `MARKET_SITE_VERSION` in `market/public/app.ts`, because the marketplace has no versions. `GET /_s/ticket` answers for the rules of the marketplace only. Without script: `confirm`, as TWS8.
- **Q56.613 The one way in.** `marketEnquiry(ref, enquiry)` in `market/enquiry.ts`, the only file below `market/` with `getTenantDb(`: `enquiryTarget(ref)` → tenant and listing, only for a listing that Q56.605 would show; the runtime of that tenant is active and not shut; `getTenantDb(tenant)`; one `commitChange` with `claimCommand` (`ticket.command`), the row and the job. Nothing the visitor sent chooses the tenant, a type, a record or a field. It returns nothing.
- **Q56.614 Enquiries.** 5650 `tenant.market_enquiries` (design section 3, with `name`, `email`, `phone`, `suspect`, `error_code`), state `held`, `received`, `done`, `failed`. Job `market.enquiry` (feature `core`): the lead by the binding of TWS8 and by TWS8's own function, which the step moves out of `sites.entry` unchanged; an existing lead gets no field changed; the notice as Q45.806. `suspect`, or more than 50 for one listing or 200 for one company a day (`countDoor`, after the target is found): `held` until a person takes it, never refused or dropped; other listings do not notice. Without a binding it stays `received` and the admins are told. Without a lead it is deleted after 12 months; `eraseSitePerson` empties it.
- **Q56.615 What the visitor reads.** One answer, 303 to a page: "If this listing is still there, the seller has your question now", whether the listing had gone, the seller was shut or the enquiry was held. A failure of ours is 503 with what was typed kept: nothing is lost after the thank-you page.
- **Q56.616 `market.enquiries.list|accept|discard`** (read, write, write; whoever may read the listing's record; the last two also when the company is restricted). Shown on the listing's page of screen 17.
- **Q56.617 Report this**: `POST /_s/market-report`, rule `market-report` (5 an hour per address, `usedBy: 'door'`), then `reportByVisitor` with `ticket.command`; one answer always.
- **Q56.618 Limits on reading**, in memory per process and address: 60 pages and 300 pictures a minute, then 429.
- **Q56.619 Figures.** `market_days`: enquiries are counted from the start; views only with `MARKET_COUNT_VIEWS=on` (12.TSHO-1), on the server, without robots, with nothing of the visitor. The seller reads his own on the listing's page.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KSHO7 from off, take down and stop to the last public answer | 0 after the answer; 10 s for the stop of all | `node tools/kpi/market.mjs --only KSHO7 --gate` |
| KSHO8 with the public functions, 1,000,000 listings, 100,000 public | search 300 ms, a listing 100 ms at p95 | `node tools/kpi/market.mjs --only KSHO8 --gate` |
| 2,000 enquiries with kills, repeats, switches off in between; 5,000 at one listing from many addresses | 0 lost after the thank-you page, 0 twice, 0 in another tenant; 0 of another listing refused or held | `pnpm test packages/server/test/market/enquiry.test.ts` |
| 200 requests a second at the marketplace for ten minutes | a website's page and the sign-in at p95 at most 1.05 times | `node tools/kpi/market.mjs --only KSHO14 --gate` |
| The three pages on a simulated phone | performance at least 95, axe 0 | `pnpm test:a11y`, `node tools/kpi/showroom.mjs --only KSHO3 --gate` with the marketplace's pages |
| K1, K2, K4 | 0 leaks; 100 %; 0 failed requests | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing until the platform has an address for it and a company's admin turns on the second switch. Then questions from the marketplace come in as leads.

## Independent review

S14, on **Fable at high effort** (`COORDINATION.md` section 13, point 1: isolation), one of the two ways in from outside: `market_enquiry_target` and everything that can call it; what leaves (answers, times, headers, maps, errors); that no host reaches the other half of the app; that nothing is kept; that `public` needs its own consent.

## Frozen clauses changed

`docs/contracts/tenancy.md` 3: rows for the seven functions, with the sentence of design section 6 that `market_enquiry_target` returns a tenant id to one caller, `market/enquiry.ts`. `docs/contracts/permissions.md` 6.1: the enquiry's job as importer of the system policy. Each with its line in `docs/DECISIONS.md` and the review of S14.

## Owns, and shared files

`packages/server/src/market/public/**`, `packages/server/src/market/{enquiry,enquiry-job}.ts`, `packages/site/src/market/**`. Shared: `market/door.ts` (at its end), `apps/site/server/{index,hosted}.ts`, `sites/health.ts`, `custom-domains.ts` (`reserved`), `sites/door/rules.ts`, `sites/entries/` (the function moved), `contract/market.ts`, `.env.example`, `docs/HUMAN_TODO.md`.

## Browser time

`e2e/marketplace.spec.ts` 25 s, `e2e/marketplace-ask.spec.ts` 25 s, scans 10 s: together at most 60 s.

## Out of scope

Buying, bidding or paying; favourites, alerts and accounts of visitors; paid places; private sellers (TSHO16); translation by a model.

## Decisions taken by default

- The marketplace's look is the platform's (`siteCss` with one fixed design), the same for every seller.
- An enquiry is no outcome of a website (`recordSiteOutcome` needs a site); its lead carries the source `marketplace`.
- A listing that is gone answers 404, not 410: both would tell that it was there.

## Screens

Look and states: design section 13. Public pages work without a script.

| Screen | Procedures | Step | Test |
| --- | --- | --- | --- |
| 14 (part). The second switch with its own terms and what will be seen by everybody | `market.consent.*` | S09 | component tests |
| 16 (part). *Public too*, with the reason when it cannot be; 17 (part): enquiries of a listing, *Accept*, *Discard* | `market.listings.*`, `market.enquiries.*` | S09 | component tests |
| 21. Search, a listing, a seller, how the list is ordered | the public functions | S10 | `e2e/marketplace.spec.ts` |
| 21. *Ask the seller*, *Report this*, the thank-you and confirm pages, terms, privacy | `/_s/ask`, `/_s/market-report` | S11 | `e2e/marketplace-ask.spec.ts` |

## Step outline

Order: S01; S02 and S03 side by side; S04; S05; S06; S07 and S08 side by side; S09, S10, S11 side by side; S12; S13; S14; S15.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSHO6S01 | The public functions | build | 5651, the lines in `VISITOR_DOOR`, `market-door` with self-test. `pnpm db:migrate` twice, `pnpm test packages/db/test/security`, `public-functions.test.ts` | opus, high | opus, high | Q56.605, Q56.606 |
| TSHO6S02 | A second host | build | `createMarketSite`, the entry, `marketHostProblem`, reserved names, health, headers. `public/host.test.ts`, TWS1's suites unchanged | opus, high | opus, high | Q56.601 to Q56.604 |
| TSHO6S03 | The second consent, what may be public | build | `what: 'public'`, the refusals, `market.check`. `public-consent.test.ts` | opus, high | opus, high | Q56.607, Q56.608 |
| TSHO6S04 | Drawing the pages | build | `packages/site/src/market/`: list, listing, seller, plain pages, hostile texts. `pnpm test packages/site/test/market` | sonnet, medium | opus, high | Q56.609 to Q56.611 |
| TSHO6S05 | Serving search, listing, pictures, maps | build | Routes, limits, structured data. `public/pages.test.ts` | opus, high | opus, high | Q56.609, Q56.611, Q56.618 |
| TSHO6S06 | The way in | build | 5650, `marketEnquiry`, `/_s/ask`, tickets, the one answer. `enquiry.test.ts` | opus, high | opus, high | Q56.612, Q56.613, Q56.615 |
| TSHO6S07 | From enquiry to lead | build | The job, held ones, erasing, `market.enquiries.*`. `enquiry-job.test.ts` | opus, high | opus, high | Q56.614, Q56.616 |
| TSHO6S08 | Reports and figures | build | `/_s/market-report`, `market_days`. `public/report.test.ts` | sonnet, medium | opus, high | Q56.617, Q56.619 |
| TSHO6S09 | Screen: the company's side | ui | Parts of 14, 16, 17. Component tests | sonnet, medium | opus, high | Q56.607, Q56.608, Q56.616 |
| TSHO6S10 | Screen: search and listing | ui | The look, phone, `ar`. `e2e/marketplace.spec.ts`, `pnpm test:a11y` | sonnet, medium | opus, high | Q56.609, Q56.610 |
| TSHO6S11 | Screen: ask and report | ui | `e2e/marketplace-ask.spec.ts`, `pnpm test:a11y` | sonnet, medium | opus, high | Q56.612, Q56.615, Q56.617 |
| TSHO6S12 | Measuring | test | KSHO7, KSHO8, KSHO14 with the public side | opus, high | opus, high | KPIs |
| TSHO6S13 | Attack and failure cases | test | Cases 7 and 10 of design section 5; hosts swapped, with a port, none; a ticket of a website used here; kills. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | all |
| TSHO6S14 | Independent review | review | The list above, each finding repaired with a case. `node tools/checks/findings.mjs --closed TSHO6S14` | opus, high | **fable, high** | all |
| TSHO6S15 | Acceptance and documents | accept | `pnpm verify`, `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,market,kpi:k1,kpi:k2,kpi:k4 --strict`; `docs/RUNBOOK.md` ("Put the marketplace online", "Take it off"), `docs/THREAT_MODEL.md`, `docs/ARCHITECTURE.md`, `docs/HUMAN_TODO.md` (12.TSHO-4) | sonnet, medium | sonnet, medium | all |
