# Spec of track TSHO17: reports, stops, appeals and yearly figures of the market

Part 56 (`docs/design/part-56.md`; read D27 to D31, D39, D41, D42, section 3 with "How long things are kept", 4.6 "The door", 4.9, 5, 6, 8, screens 14 and 23). Our staff see reports, hold or take down one thing, stop one company, answer appeals and read what was traded in a year. They can never turn the market on. Needs: TSHO7 (members, listings, offers, wanted lists, deals, news, the door; it brings TSHO18 with the pure rules and TBUY6 with the stop for all). Migrations 5642 and 5643 (block 5642 to 5649). No new feature key; the staff permission `market.moderate` is new. Branch `claude/final-build-tsho17`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the acceptance step runs one full `pnpm verify`. Built-in texts come from the catalog, with neutral words only (unit, seller, buyer, listing). Screens are part of the track. Nothing may stop a hosted app from starting when a variable is missing. Staff code stays in the four staff packages. A lawyer confirms what is said about law (12.TSHO-2), a tax adviser the yearly figures (12.TSHO-3). **An account that does not pay** (`restricted`, `shut`): a job writes, sends and ends nothing and takes it up when the account is open again (`account: 'waits'`, TBUY6, Q49.99; whichever of it, TSAL0 and this track comes first makes it); only a job that writes down what has already happened outside, or stands among the exceptions, is `'records'`: the table in design section 5 classes each job.

## Where the track starts

- **TSHO7**: `platform.market_members` (`stopped_at`, `stopped_reason`, the trigger of D29), `market_listings` (state `held`, `why`), `market_offers`, `market_wanted`, `market_deals`, `market_news` with `refs jsonb`; `platform.market_note` and `platform.market_note_flush` (the last statement of every function of `platform_api`); the job `market.news`; `packages/server/src/market/door.ts` with its closed lists `VISITOR_DOOR` and `PLATFORM_TASKS`; the check `market-door`.
- **Staff side in `main`**: `adminProcedure(permission)` (`packages/api-contract-admin/src/meta.ts`), `STAFF_PERMISSIONS` (`roles.ts`; `owner` holds all); `impl` (`packages/server-admin/src/procedures/base.ts`); `context.audit.record(tx)`, `READ_ONLY_PROCEDURES`, `REDACTED_INPUT` (`packages/server-admin/src/audit.ts`); the matrix `packages/server-admin/test/staff-roles/matrix.test.ts` (automatic); `defineAlertRule` (`packages/server-admin/src/fleet/alerts.ts`); pages in `apps/admin/src/routes/`, the menu in `apps/admin/src/views/shell.tsx`. The hosted staff server works as `erp_admin`.
- **TBUY6** (part 49, 4.6): `defineModuleStop({ key, title, features, reading })`, `moduleStopped(key)`, `moduleStops.list|set` (permission `jobs.manage`), the page `/operations/stops`.
- **Tasks of the platform**: entries of `jobs` in `packages/server/src/cron.ts` whose `run` ignores the tenant, as `packages/server/src/feed/expire-job.ts`.

## Reuse

The above, and `tenantAdmins`, `commitNotify`, `sendTenantMail`. Nothing from npm.

## Requirements

- **Q56.1701 Tables** (platform). 5642: `market_reports` (`id`, `command_id` unique, `object_kind` of `listing`, `offer`, `wanted`, `deal`, `member`, `request`; `object_id`, `tenant_id` of the company concerned or null, `source` of `member`, `visitor`, `check`, `double`; `other_object_id`, `urgent`; `by_tenant`, `reason`, `text`, `codes`, `doc` and `doc_sha256` as it was then, `state` of `new`, `looking`, `acted`, `no_action`; `taken_by`, `decided_by`, `decided_at`, `answer`, `at`); `market_report_contacts` (`report_id`, `name`, `email`, `language`); `market_measures` (`id`, `command_id` unique, `report_id`, `tenant_id`, `object_kind`, `object_id`, `kind`, `ground` of `terms`, `law`; `clause`, `reason`, `text`, `note`, `releases`, `staff_id`, `at`; a trigger refuses update, and delete but by the cleaning); `market_appeals` (`id`, `measure_id` unique, `tenant_id`, `text`, `state` of `open`, `kept`, `reversed`; `decided_by`, `same_person`, `answer`, `at`, `decided_at`). 5643: `market_year` (key `tenant_id`, `year`, `quarter`, `currency`; `ref`, `deals`, `sum_minor`, `disputed`, `fee_minor`, `legal`, `counted_at`, `closed_at`). `market_news` gets no column: `refs` holds `measure_id` and `report_id`. All `keep` in `RESTORE_OUTSIDE`, and in the deletion and export of a tenant.
- **Q56.1702 Reasons**: `not_there`, `not_theirs`, `wrong_facts`, `illegal`, `fraud`, `personal_data`, `picture_rights`, `insult`, `contact_details`, `other` (needs a text); a closed list in `@erp/market`, a language map each. Texts: a report 2,000 characters, a measure 1 to 2,000, a note 2,000, an appeal 1 to 4,000, a clause 200.
- **Q56.1703 A report by a member.** `market.reports.make { kind, ref, reason, text?, commandId }` (always). `platform_api.market_report` accepts only what the caller can see (an offer: on his own listing; a deal: as one of its parties), else `MARKET_NOT_AVAILABLE`, and copies the doc as others see it. At most 20 a company and day (`too_many`); one key, one row. The company concerned learns of a report only through a measure, and never who reported. `market.reports.mine` (read): own reports with state and answer.
- **Q56.1704 A report by a visitor**: `reportByVisitor(ref, report)`, the first line of `VISITOR_DOOR` (`report`: `reason`, `text`, `email`, `language`, `command`), for listings that are public now and private requests; TSHO6 calls it behind the public door. E-mail optional. The answer never says whether something was stored.
- **Q56.1705** Reports alone never hold a thing; a check or a person does.
- **Q56.1706 Checks at publishing and at every change of a copy**, without a model. *From the company's own words*, in the server (`packages/server/src/market/checks.ts`): words and patterns of a list in code, contact details by `textIssues` → `p_codes` of the door. *In the database*, `platform.market_publish_checks(p_listing uuid) returns text[]`, which TSHO7 makes and calls empty and this track fills. It answers **only codes that hold**: `price_far` (under a tenth or over ten times the middle of `price_eur_minor` among the newest 200 live listings of the same class, maker and model when there are 5, else of the class when there are 20, else no judgement); `many` (over 200 new ones of the company in 24 hours). Any code: `held` in the same transaction, seen by nobody else; a trigger of 5642 on `market_listings` (`held` with `codes` not empty) writes the report of the source `check`, one open one a listing.
- **Q56.1719 The same unit twice never holds** (D42). The function also compares `unit_mark` with the live and held listings of other members. A hit writes a report of the source `double`, `urgent`, with both listings beside each other, one open one a pair, **and is no code in its answer**: the listing goes live as any other. Even "we are checking this" would tell a company, with an identifier in its hand, that somebody else has that unit. It stands in no `codes`, `why`, news, notice, log line or event that a company can read. Staff decide. Test: publish and change with and without a double, the answers of `publish`, `mine`, `search` by a third company, news and notice byte for byte equal (ids and times replaced), `state` included; medians of 1,000 within 1 ms.
- **Q56.1718 What the company reads of a check that holds.** All codes stand in `market_listings.codes` and in the report, for staff only. The company reads the codes of its own words, and for a code of the database only `why = 'checking'` (TSHO7, Q56.708): "This listing is being checked by us". The same in all this track adds: news, notice, mail, measure, `measures.list`, the answer to an appeal. A test compares them, `publish` and `mine` byte for byte: `price_far` against `many`, and own words with and without `price_far`.
- **Q56.1707 Measures.** `platform_api.market_measure_apply`, for `erp_admin` alone, one transaction under the row that accepting an offer locks too, through TSHO7's `platform.market_listing_end` and `platform.market_member_leave` (TSHO14 fills their hooks for auctions); a private request through `platform.market_request_end(p_request, p_why)`, made here empty and filled by TSHO16. Its last statement is `market_note_flush`. `hold`: state `held`; open offers become `void` as at every other ending, else an offer still open beside a listing that is over would tell of the hold; a release brings none back; an auction that has begun can only be taken down (`platform.market_listing_may_hold(p_listing)`, true in TSHO7, replaced by TSHO14). `take_down`: `withdrawn`, offers and bids `void`, a private request closed; it has no release. `stop` (a company): `stopped_at` and all that turning off does (D31), but `trade_on` stays. `release` of a hold: `live` again if the company is still on, not stopped, the time not over and the copy unchanged, else `withdrawn`; of a stop: `stopped_at` is cleared and nothing comes back. A thing in an agreed deal: `listing_agreed`. Nothing measures a deal, an amount, a record or a consent. Measure, state of the report, news and staff audit row are one change. The second of two staff reads `already_done`.
- **Q56.1708 What a measure says**: ground, clause, reason and text are required, and the page shows the message as the company will read it, and for a thing with a report `double` or held as `checking` warns: the reason in general words, never that another company offers the unit or what others ask. The message never names the source `double`. From the third measure against a company within 90 days for the same reason the answer has `proposes_stop`.
- **Q56.1709 What the company gets.** Its own `market.news`, by `refs.measure_id`, sets its own row's state, a notice and one mail to its admins: what, to what, ground, clause, reason, text, whether a check held it, how to appeal and until when. `market.measures.list` (read) shows the same. This and the appeal have the feature `core`, need `manageMembers`, carry `lockExempt`, and work while the company is stopped or off or has lost the key.
- **Q56.1710 Appeals.** `market.measures.appeal { measureId, text, commandId }` (always): one per measure, within 6 months, not for a `release`. `market.appeals.decide { appealId, decision, answer, commandId }` is refused to the member of staff who took the measure (`same_person`), **unless no other active one holds `market.moderate`**: then it is allowed, stored and told. `reversed` releases a hold or stop in the same change; after a `take_down` the company may publish again itself.
- **Q56.1711 Disputes.** `market.deals.list|get`: only deals that are `disputed` or reported: profiles, amount, terms, what each side wrote (reports of the kind `deal`, at most 20 a side). `market.deals.advise { dealId, text }` closes those reports with one answer both read. No staff function writes `market_deals`.
- **Q56.1712 The staff side.** `packages/api-contract-admin/src/market.ts`, all under `market.moderate`: `overview`, `members.list|get`, `reports.list|get|take|close`, `measures.apply`, `appeals.list|decide`, `deals.list|get|advise`, `year.list`. Pages of 50 by key, 5,000 companies at p95 at most 300 ms. Free texts: `REDACTED_INPUT`. No procedure opens a tenant's data (no `staffTenantDb`); none returns a unit mark, a reserve or a private person's contact details; a reporter's address only `reports.get`. `overview` counts bids marked `same_person`, auctions cancelled with bids (not those with `why` `restored`) and, per company, the highest bids of the last 90 days that became void because it turned off or was stopped (`market_offers.why` `high_off`, `high_stopped`): TSHO14 writes all three, before it they are 0. And deals cancelled with `no_answer`, per company that was silent (TSHO15). The role `support` does not get the permission.
- **Q56.1713 Yearly figures.** A daily task of the platform, `market-year`, counts the open year anew by `market_year_count(p_limit)` (that many sellers a call, answers how many; again until 0): per seller, quarter (UTC, by `agreed_at`) and currency the number and sum of deals **in every state but `cancelled`**, those `disputed` also as a number of their own, with the legal details of the profile. A year closes on 1 April of the next. The page writes `year.list` (pages of 500) as a CSV file; a cell that begins with `=`, `+`, `-` or `@` is written as text. Kept 7 years, **also after the company's account is deleted**: the phase `objects` of `lifecycle/delete.ts` calls `market_year_last(p_tenant_id)` before `market_forget`; it counts a last time and closes the rows, and a closed row never changes; the certificate names it. Nothing is sent to an authority.
- **Q56.1714 The stop for all.** `market` and `market.public` by `defineModuleStop` with `features: []`; the door asks `moduleStopped` itself, `market` before every function. (With features TBUY6 would also refuse *Turn off*, against D28.) While `market` is stopped no answer shows another company's thing; turning off, withdrawing, one's own measures and appeals go on; jobs come again after 300 s. `market.auctions` is TSHO14's; a key TSHO7 declared already is only completed.
- **Q56.1715 How long.** An hourly task `market-clean` calls `market_clean(p_limit)` (at most 10,000 rows, answers how many): contacts of reporters 90 days after the decision; `doc` and `text` of a report 6 months after its measure (90 days without one), never while an appeal is open; all else after 3 years.
- **Q56.1716** Alert rules `market_waiting` (a held thing, report or appeal older than 24 hours; three reports from different senders on one thing in a day; an urgent one after an hour) and `market_disputes`.
- **Q56.1717 Staff cannot turn on.** Every procedure of the staff contract, and `erp_admin` directly on the tables: `trade_on`, `public_on`, `private_on` never go from false to true.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KSHO7 from a stop to the last answer that shows something | one company: 0 after the measure's answer; all: 10 s | `node tools/kpi/market.mjs --only KSHO7 --gate` |
| KSHO8 with the checks on, 1,000,000 listings | targets kept; publishing at most 30 ms more at p95 | `node tools/kpi/market.mjs --only KSHO8 --gate` |
| 2,000 histories of all measures, off, publish and accept at once, with kills | 0 shown while held or stopped; 0 released that was withdrawn; 0 measures without news; 0 done twice | `pnpm test packages/server/test/market/moderation.test.ts` |
| Yearly figures against a second count of 10,000 deals, some disputed, cancelled, of deleted companies | equal, also after kills | `pnpm test packages/server/test/market/year.test.ts` |
| K1, K2, K4 | 0 leaks; 100 %; 0 failed requests | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing until a company uses the market. Then a thing can be reported, and who is held or stopped reads why and can appeal.

## Independent review

S13, on **Fable at high effort** (`COORDINATION.md` section 13, point 1): staff cannot turn on, by any procedure, role, trigger or release; what staff see; a report as a way in, or to learn who reported; a release that brings back what its company took away; what an answer, a state, a time or a measure tells about another company's unit; a stopped company that still shows, reads or accepts.

## Frozen clauses changed

`docs/contracts/tenancy.md` 3: rows for `market_report`, `market_report_visitor`, `market_reports_mine`, `market_measures_mine`, `market_appeal_make` (client and admin); `market_year_count`, `market_clean` (client and admin, in `PLATFORM_TASKS`: called by tasks of `cron.ts` alone, no tenant id and no company's text in the answer, in `ACROSS_TENANTS` of the isolation suite); `market_measure_apply`, `market_appeal_decide`, `market_deal_advise`, `market_year_last` (admin only).

## Owns, and shared files

Registers the measures in `market/ready.ts` (TSHO7, Q56.711). Whichever of TSHO15 and TSHO17 merges second removes `tools/e2e/market-ready.ts` and its line in `tools/dev/stack.mjs`; the browser suites then run without it.

`packages/server/src/market/{checks,moderation,year,clean}.ts`, `packages/api-contract-admin/src/market.ts`, `packages/server-admin/src/procedures/market.ts`, `packages/server-admin/src/fleet/market-rules.ts`, `apps/admin/src/routes/market/**`. One line or group in `market/door.ts`, `contract/market.ts`, `cron.ts` and the staff files named above.

## Browser time

`e2e/admin-market.spec.ts` 20 s, `e2e/admin-market-report.spec.ts` 25 s, scans 10 s: together at most 55 s.

## Out of scope

Ratings of companies; automatic blocks; texts read by a model; reports to an authority; the public pages (TSHO6).

## Decisions taken by default

- One permission for reading and acting. The word list is code, changed with a review. A held thing waits for a person; the alert is the only limit.

## Screens

Look and states: design section 13.

| Screen | Procedures | Step | Test |
| --- | --- | --- | --- |
| 23. The market: numbers, companies, reports, appeals, disputes, yearly file, the three stops (with `jobs.manage`), "nobody here can turn a company on" | `market.overview`, the lists, `moduleStops.*` | S09 | `e2e/admin-market.spec.ts` |
| 23. One report: the thing then and now, for `double` both listings beside each other, earlier measures, the measure with its message, appeal, dispute | `market.reports.*`, `.measures.apply`, `.appeals.decide`, `.deals.*` | S10 | `e2e/admin-market-report.spec.ts` |
| 14 (part). *Stopped by the platform*, *Appeal*; *Report this* on a listing, offer, deal | `market.measures.*`, `.reports.*` | S11 | component tests; one path in the file above |

## Step outline

Order: S01; S02, S03 and S07 side by side; S04; S05; S06; S08; S09, S10, S11 side by side; S12; S13; S14.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSHO17S01 | Tables, reasons, permission | build | 5642, 5643, deletion, export. `pnpm db:migrate` twice, `pnpm test packages/db/test/security`, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q56.1701, Q56.1702 |
| TSHO17S02 | Reports | build | `market_report`, `market.reports.*`. `reports.test.ts` | opus, high | opus, high | Q56.1703 to Q56.1705 |
| TSHO17S03 | Checks at publishing | build | `checks.ts`, `market_publish_checks`, the trigger. `checks.test.ts`, `double.test.ts` (byte for byte), KSHO8 | opus, high | opus, high | Q56.1706, Q56.1718, Q56.1719 |
| TSHO17S04 | Measures | build | `market_measure_apply`, `measures.apply`, registered in `market/ready.ts`. `moderation.test.ts` | opus, high | opus, high | Q56.1707, Q56.1708, Q56.1717, Q56.711 |
| TSHO17S05 | What the company gets, appeals | build | News, notice, mail, `market.measures.*`, `appeals.decide`. `appeals.test.ts` | opus, high | opus, high | Q56.1709, Q56.1710 |
| TSHO17S06 | Staff reading, disputes, alerts | build | Lists, `deals.*`, two rules. `pnpm test packages/server-admin/test/market` | sonnet, medium | opus, high | Q56.1711, Q56.1712, Q56.1716 |
| TSHO17S07 | Yearly figures, cleaning | build | The two tasks, the last count. `year.test.ts`, `clean.test.ts` | opus, high | opus, high | Q56.1713, Q56.1715 |
| TSHO17S08 | The stop for all | build | The keys in the door, jobs over a stop. KSHO7 | opus, high | opus, high | Q56.1714 |
| TSHO17S09 | Screen: the market | ui | `e2e/admin-market.spec.ts`, `pnpm test:a11y` | sonnet, medium | opus, high | Q56.1712 to Q56.1714 |
| TSHO17S10 | Screen: one report | ui | `e2e/admin-market-report.spec.ts` | sonnet, medium | opus, high | Q56.1708, Q56.1710, Q56.1711 |
| TSHO17S11 | Screen: what the company sees | ui | Component tests | sonnet, medium | opus, high | Q56.1703, Q56.1709, Q56.1710 |
| TSHO17S12 | Attack and failure cases | test | Every staff procedure against the switches; hostile texts (case 7 of design 5); a stopped company in all of `market.*`; asking by identifier who has a unit; kills. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | all |
| TSHO17S13 | Independent review | review | The list above, each finding repaired with a case. `node tools/checks/findings.mjs --closed TSHO17S13` | opus, high | **fable, high** | all |
| TSHO17S14 | Acceptance and documents | accept | when the other of TSHO15 and TSHO17 is in `main`: `tools/e2e/market-ready.ts` and its line removed before the suites run; `pnpm verify`, `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,market,kpi:k1,kpi:k2,kpi:k4 --strict`; `docs/HOWTO.md` ("Add a check at publishing"), `docs/RUNBOOK.md` ("A listing is reported", "Stop the market"), `docs/THREAT_MODEL.md`, `docs/ARCHITECTURE.md` | sonnet, medium | sonnet, medium | all |
