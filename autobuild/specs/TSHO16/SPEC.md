# Spec of track TSHO16: private sellers get offers from several companies

Part 56 (`docs/design/part-56.md`; read D25 to D29, D38, D39, 4.6 "The door" and the journal, 4.9 "Private sellers", 5 (cases 7 and 11), 6, 8, screens 14, 20 and 22, 14). A private person describes a unit once on the public marketplace; companies that want it each give one offer that no other company sees; the person picks one or none, and only the picked company learns who the person is. Needs: TSHO6 (the marketplace's host, pages and door for visitors; it brings TSHO7 and TSHO17), TBUY1 (the purchase case), **TSHO3** (pictures from a visitor through the public door, and `openCase` from a job; not in the design's table, see "Decisions"). Migrations 5657 to 5661 (block 5657 to 5662). Feature key `market.private_sellers`, off, in no plan. Branch `claude/final-build-tsho16`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the acceptance step runs one full `pnpm verify`. Built-in texts come from the catalog, with neutral words only (unit, seller, buyer). Screens are part of the track. Nothing may stop a hosted app from starting when a variable is missing. **A name, an address, a telephone number and a token stand in no log line, event, audit row, news or alert.** A lawyer confirms what is said about law (12.TSHO-2).

## Where the track starts

- **TSHO6**: `createMarketSite`, its routes, limits and headers, the site text of the marketplace for `openDoor`, the closed list of door functions without a `TenantDb` in the check `market-door`; the stop `market.public`; nothing is kept.
- **TSHO7**: `platform.market_members` with `private_on`, `market_news`, `tenant.market_consents`, `market_moves` (written, sent, closed), the record type `market_offer` with the action `bid`; the store of pictures under `p/market/`.
- **TSHO3**: the picture mode of the door (one file of at most 4 MB, larger ones made smaller by the browser, `safePicture`, no metadata), as the function `takeVisitorPicture(request, { widths })` (`sites/door/picture.ts`), which stores nothing; `openCaseInJob(c, input)` (`packages/server/src/buying/cases.ts`). **TBUY1**: `openCase(ctx, { kind, profile, seller, source, … })`, `source` of `website`, `partner` and others, evidence of at most 20 files.
- **Tasks of the platform**: entries of `jobs` in `packages/server/src/cron.ts`, every minute, whose `run` ignores the tenant (`packages/server/src/feed/expire-job.ts`). `sendEmail` with `platform: true` (`packages/server/src/adapters/email.ts`). `apps/site` holds no key for mail and refuses one, so **the mail is written down by the site and sent by a task of the client app**.
- `newPortalToken`, `portalTokenHash`, `isPortalToken` (`packages/server/src/portal/session.ts`): 32 random bytes, SHA-256.

## Reuse

The above, and the profile's questions of part 49 through the neutral default of the packs. Nothing from npm.

## Requirements

- **Q56.1601 Tables** (platform, functions only). 5657: `market_requests` (`id`, `ref`, `command_id` unique, `doc` and `sha256`, the columns searched: `class_key`, `maker_norm`, `model_norm`, `model_year`, `usage_amount`, `country`, `region`; `currency`, `email_hash`, `state` of `unconfirmed`, `open`, `choosing`, `picked`, `none`, `expired`, `closed`; `confirmed_at`, `offers_until`, `choose_until`, `ended_at`, `won_by`, `won_at`); `market_request_pictures` (`request_id` or null, `ticket_id`, `n`, `key`, `sha256`, `expires_at`); `market_request_offers` (`id`, `request_id`, `buyer`, `amount_minor`, `currency`, `message`, `state` of `open`, `won`, `void`; `key`, `at`; unique request and buyer). 5658, **apart**: `market_request_people` (`request_id`, `name`, `email`, `phone`, `language`), `market_request_links` (`token_hash`, `request_id`, `expires_at`), `market_request_mails` (`id`, `request_id`, `kind`, `state`, `tries`, `at`). 5659: `market_news` gets `request_id`; the values of `market_consents.what` and the trigger of D29 cover `private`, if TSHO7 did not do it. 5660 (tenant): `rt_market_offer` gets `request_ref`, system. All `keep`; in the deletion of a tenant its offers go, and a request it won loses `won_by`.
- **Q56.1602 What is asked.** Class, maker, model, year, usage, the condition by up to 12 questions, a text of at most 4,000 characters, up to 12 pictures, country and region; name, e-mail address, telephone number (optional); that the unit is his own; which companies will see what. No identifier, no postal address, no identity number. `RequestDoc` is a strict schema in `@erp/market` without a member for any of them; `textIssues` stops the sending and shows the place in the text.
- **Q56.1603 Sending.** `POST /_s/sell`, rule `{ name: 'market-sell', perAddress: 5 an hour, perSite: 500 an hour, proofAfter: 30, usedBy: 'door' }`; the row is unique by `ticket.command`, so a double press makes one. Pictures before it: `POST /_s/sell-picture`, rule `market-sell-picture` (40 an hour per address), kept without a request for one day. At most 3 requests that are not over for one e-mail address; the answer is the same in every case: "We have sent you a mail".
- **Q56.1604 The mail.** `market-request-mails`, a task every minute: claims a row, **makes a new token at that moment**, stores only its hash in `market_request_links`, sends. A repeat after a crash makes another token; both work. Kinds: confirm, offers are there (at most one a day), time to choose, over, the link again. No mail holds a word the sender typed, a name of a company or an amount, so the form cannot be used to write to strangers. At most 3 confirming mails a day to one address (`countDoor`). What cannot be sent is tried again for 24 hours.
- **Q56.1605 The link** `/r/<token>`: `GET` changes nothing (programs that check mails open links); a button with `POST` confirms. An unconfirmed request is deleted after 24 hours. The page is `no-store` and `noindex`, the token stands in no log line; unknown, too old and deleted are one answer in the same time. *Send me the link again* asks for the e-mail address and always answers the same.
- **Q56.1606 Time.** From the confirmation: 7 days for offers, then until day 14 to choose; he may choose from the first offer on. An offer binds the company until then. Functions compare times themselves; the task only tidies.
- **Q56.1607 The companies' consent.** `market.consent.on` and `.off { what: 'private', … }`, under all rules of D28 and D29, only while `trade` is on, with texts of its own; refused without the purchase module (`buying.cases`). Off voids the company's open offers and stops the reading in the same transaction. The key `market.private_sellers` shows the tick, nothing more.
- **Q56.1608 What a company reads before the pick.** `market.requests.list` (filters, pages of 50), `.get`, `.picture` (read, feature `market.private_sellers`): the facts, the pictures, country and region, until when, its own offer. Not: that there is a name or a number, how many others offered, any amount of theirs. After the end, for the ones not picked: "This one is over", and no facts.
- **Q56.1609 The offer.** `market.requests.offer { ref, amount, message?, commandId }` (always; action `bid` on `market_offer`, so a rule's limit on `amount` holds): one per company, in the currency of the request, not changed and not taken back; `message` of at most 1,000 characters without contact details. By the journal of 4.6. Its own row keeps ref, class word, amount, state; never the facts of the request.
- **Q56.1610 What the person reads.** Each offer: amount, message, the company's name, address, country, registration number; sorted by amount; said beside it: the platform is no party, has not checked the companies' words, and what choosing sends to whom. He may pick one, choose none, or delete everything.
- **Q56.1611 The pick.** `POST` with the offer and a tick → `market_request_pick(p_token_hash, p_offer, p_key)`, under the lock of the request: state `picked`, one offer `won`, the others `void`, news to all. Twice or two at once: the first one holds. Only of a company that is still on and not stopped.
- **Q56.1612 Who gets the contact details.** Nobody by the pick itself: the winner's own job `market.news` calls `market_request_won(p_tenant_id, p_ref)`, the only function that returns them to a company, and only to `won_by`. It stores the pictures first with `storeSystemAttachment` and passes their ids at once (a file nobody claims is swept after 24 hours), and writes the case with `openCaseInJob` (kind purchase, seller from the details, source `partner`, the amount offered, key `market_request:<id>`), the pictures as evidence, a notice. Once, whatever is repeated; while the purchase module is stopped or gone the job comes again until the request is deleted, and the admins are told. From then on they are the company's own data. `market_request_mails_claim` hands the address to the task that sends, and to nobody else.
- **Q56.1613 Deleting.** *Delete everything* works at any time and at once: person, links, mails, pictures and their objects, facts, offers; the companies read "over". After a pick the page says that the picked company keeps what it has. By the task `market-request-clean`, hourly, 30 days after the end: the same, and the request's rows are gone from every table, news too. One exception: with an open report or appeal the facts stay until it is closed, at most 6 months; person and links go all the same.
- **Q56.1614 Reports and measures.** *Report this* for companies (kind `request`) and staff's measures of TSHO17: `take_down` closes the request, voids the offers and sends the mail "over" with the reason. Staff never read the person's details.
- **Q56.1615 The stops** `market` and `market.public` close pages, reading and offers; confirming waits, no time runs on that would cost the person his choice: 5661, a trigger on `platform.module_stops` as TSHO14's, moves `offers_until` and `choose_until` by the length of the stop when it is lifted. Deleting goes on in a stop.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KSHO19 1,000 requests with 10 companies, one off, one stopped, one not picked, kills at every step | a detail of the person or another's offer seen by the wrong one 0; rows and objects left after 30 days 0 | `node tools/kpi/market.mjs --only KSHO19 --gate` |
| Pick, delete, take down and off at once, 2,000 histories | 0 with two winners, 0 cases twice, 0 winners without a case | `pnpm test packages/server/test/market/request-pick.test.ts` |
| Mails: kills between token, hash and sending | 0 links that do not work, 0 requests without their mail | `pnpm test packages/server/test/market/request-mails.test.ts` |
| K1, K2, K4 | 0 leaks; 100 %; 0 failed requests | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing until a company's admin sets the third tick. Then its buyers get the page *Offers wanted*, and a request it wins stands among its purchases.

## Independent review

S12, on **Fable at high effort** (`COORDINATION.md` section 13, point 1: isolation), one of the two ways in from outside: who can call `market_request_won`; what tells that others offered (order, time, counts, news, errors); the links; what is left after deleting; the mail as a way to write to strangers; that nothing but the winner's own job writes into the winner.

## Frozen clauses changed

`docs/contracts/tenancy.md` 3: rows for the functions `market_request_*`, with the sentence that two of them return contact details and to whom. `docs/contracts/permissions.md` 6.1: the job that opens the case. Each with its line in `docs/DECISIONS.md` and the review of S12.

## Owns, and shared files

`packages/server/src/market/requests/**`, `packages/site/src/market/{sell,request}.tsx`, `packages/blocks/src/blocks/market-requests/**`. Shared: `packages/market/src/` (`RequestDoc`), `market/door.ts` (at its end), `contract/market.ts`, `cron.ts`, `sites/door/rules.ts`, `templates/modules/market/` (one field, one page), `lifecycle/delete.ts`, `restore/outside.ts`.

## Browser time

`e2e/marketplace-private.spec.ts` 30 s, `e2e/market-requests.spec.ts` 20 s, scans 10 s: together at most 60 s.

## Out of scope

Accounts for private persons; an open auction of a private unit; money, an agreement or transport through the platform; a value named by the platform; messages between person and company before the pick; asking the same companies again.

## Decisions taken by default

- TSHO3 is a need: without it this track would build the picture mode of the public door and `openCase` from a job a second time.
- One offer, final: an offer that can be raised would need to say that there are others.
- The person sees the companies' names before choosing: he chooses a buyer, not only a price.
- A picked request is no deal of the market (`market_deals`) and no row of `market_year`: the platform never learns whether a sale followed (a tax adviser confirms it, 12.TSHO-3).

## Screens

Look and states: design section 13. Public pages work without a script, except the progress of pictures.

| Screen | Procedures | Step | Test |
| --- | --- | --- | --- |
| 22. Describe, pictures, "we have sent you a mail", confirm | `/_s/sell`, `/_s/sell-picture`, `/r/<token>` | S08 | `e2e/marketplace-private.spec.ts` |
| 22. The page behind the link: offers, *Choose this one*, *Choose none*, *Delete everything*, over | `/r/<token>/*` | S09 | the same file |
| 20. *Offers wanted* (`LeadsMobile`, `BlockForm`) and the third tick in 14 | `market.requests.*`, `market.consent.*` | S10 | `e2e/market-requests.spec.ts`; the tick by component tests |

## Step outline

Order: S01; S02, S03 and S04 side by side; S05; S06; S07; S08, S09, S10 side by side; S11; S12; S13.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSHO16S01 | Tables and functions | build | 5657 to 5660, `RequestDoc`. `pnpm db:migrate` twice, `pnpm test packages/db/test/security`, `request-functions.test.ts` | opus, high | opus, high | Q56.1601, Q56.1602, Q56.1606 |
| TSHO16S02 | Mails and links | build | The task, tokens, limits. `request-mails.test.ts` | opus, high | opus, high | Q56.1604, Q56.1605 |
| TSHO16S03 | Sending with pictures | build | The two routes and rules, uploads that nobody claimed. `request-send.test.ts` | opus, high | opus, high | Q56.1602, Q56.1603 |
| TSHO16S04 | The companies' side | build | The third consent, `market.requests.*`, the offer by the journal. `requests.test.ts` | opus, high | opus, high | Q56.1607 to Q56.1609 |
| TSHO16S05 | Confirm, pick, none | build | The routes below `/r/<token>`, `market_request_pick`. `request-pick.test.ts` | opus, high | opus, high | Q56.1605, Q56.1610, Q56.1611 |
| TSHO16S06 | From the pick to the case | build | `market_request_won`, news, `openCase`, evidence. `request-case.test.ts` | opus, high | opus, high | Q56.1612 |
| TSHO16S07 | Deleting, measures, stops | build | 5661, *Delete everything*, the hourly task, objects, take down. `request-clean.test.ts`, KSHO19 | opus, high | opus, high | Q56.1613 to Q56.1615 |
| TSHO16S08 | Screen: get offers for yours | ui | `e2e/marketplace-private.spec.ts` (first half), `pnpm test:a11y` | sonnet, medium | opus, high | Q56.1602, Q56.1603, Q56.1605 |
| TSHO16S09 | Screen: the person's page | ui | the same file (second half), `pnpm test:a11y` | sonnet, medium | opus, high | Q56.1610, Q56.1611, Q56.1613 |
| TSHO16S10 | Screen: offers wanted | ui | Block, page, the tick. `e2e/market-requests.spec.ts`, `pnpm test:a11y` | sonnet, medium | opus, high | Q56.1607 to Q56.1609 |
| TSHO16S11 | Attack and failure cases | test | Cases 7 and 11 of design section 5; tokens of others; times and counts that tell; all kills together. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | all |
| TSHO16S12 | Independent review | review | The list above, each finding repaired with a case. `node tools/checks/findings.mjs --closed TSHO16S12` | opus, high | **fable, high** | all |
| TSHO16S13 | Acceptance and documents | accept | `pnpm verify`, `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `docs/RUNBOOK.md` ("A private person asks for deletion"), `docs/THREAT_MODEL.md`, `docs/ARCHITECTURE.md` | sonnet, medium | sonnet, medium | all |
