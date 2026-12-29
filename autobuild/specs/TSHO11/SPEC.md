# Spec of track TSHO11: services booked online with price, place and time

Part 56 (`docs/design/part-56.md`; read D15, section 3 (row 5670), 4.4 (TSHO11), 5 (case 16), 9, 10, 12 and 13 (P7, 12)). A visitor of a company's website books a service with price, place and start time. The booking is a work order with its slot in the plan, held for 30 minutes until the visitor's e-mail address is proven. Needs: TWRK2 (ready-made jobs `work_job`; brings the orders of TWRK1), TWRK3 (`tenant.work_people`, days off, absences, slots, `dayPlan`), TWS8 (the website's door `openDoor`, entries, `recordSiteOutcome`, leads; brings the parts of TWS1). Migrations: tenant 5670 and 5671; 5672 and 5673 are spare. Feature key `work.online_booking`, off. Branch `claude/final-build-tsho11`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`. The acceptance step runs one full `pnpm verify`. Built-in texts come from the catalog in every language file, with neutral words only (unit, seller, maker, work order). Screens are part of the track. Nothing may stop a hosted app from starting when a variable is missing: where mail cannot go out, booking is not offered. **An account that does not pay** (`restricted`, `shut`): a job writes, sends and ends nothing and takes it up when the account is open again (`account: 'waits'`, TBUY6, Q49.99; whichever of it, TSAL0 and this track comes first makes it); only a job that writes down what has already happened outside, or stands among the exceptions, is `'records'`: the table in design section 5 classes each job.

## Where the track starts

- In `main`: the appointment calendar `packages/server/src/schedule/` is not used here; its `writeHold` (`holds.ts`) is the pattern: one lock, look again, write.
- Part 54, not built: `work.slots.save` locks **orders only** and shows overlaps instead of refusing them. A person in `work_people` has one branch, hours, a zone and a capacity. Its procedures act with a member's rights; a visitor has none. Only `packages/server/src/work/system.ts` may import `@erp/records/system`.
- Part 45, not built: the door, `storeEntry`, the job `sites.entry` that makes the lead. The site app holds no mail key and may not hold `auth/`, `billing/` or `procedures/`.

## Reuse

`dayPlan` (`packages/scheduling/src/people.ts`), `calculateDocument` (`packages/tax/src/calculate.ts`), the door, entries and mail pattern of TWS2, `sendTenantMail` (`packages/server/src/email/tenant-mail.ts`), the panel block of TIP14. Two helpers that the first track to need them makes: `packages/server/src/email/address-proof.ts` with `makeAddressLink` and `openAddressLink` (as TSHO2, Q56.216), and `outsideMail` in `packages/server/src/email/limits.ts` (as TWS10, Q45.1012). No new package.

## Requirements

- **Q56.1101 Feature.** `work.online_booking` in `packages/config/src/features.ts`; needs `work.planning` and the website. Off, stopped for all (TBUY6) or in a `restricted` workspace: the part shows the contact details, nothing new is taken, confirming and cancelling go on.
- **Q56.1102 The type `bookable_service`**, `json`, in `templates/modules/work/`: `name`, `text` (language maps), `picture`, `job` (`work_job`, optional), `minutes` (15 to 600), `price_kind` (`fixed`, `from`, `on_request`), `price` (what the customer pays, tax included, with currency), `branches` (1 to 50), `who` (`everybody`, `partners`), `people` (optional list of members), `notice_hours` (0 to 720, default 24), `days_ahead` (1 to 180, default 60), `cancel_hours` (0 to 720, default 24), `per_day` (1 to 200 a place, default 20), `questions` (at most 10: key, label, `text`, `choice` or `yes_no`, required), `active`. At most 200 services.
- **Q56.1103 The tables.** `tenant.work_bookings` (5670): `id`, `service_id`, `order_id`, `entry_id`, `branch_id`, `starts_at`, `ends_at`, `cancel_until`, `held_until`, `confirmed_by` (`mail`, `signed_in`, `staff`), `mail_hash`, `network_hash`, `price_kind`, `price`, `currency`, `state` (`held`, `booked`, `lapsed`, `cancelled_by_customer`, `cancelled_by_company`, `orphaned`), `key` (unique per tenant), `version`, times. By a check only a `held` row has the two hashes, and every `held` row has `held_until`. The hashes are keyed per tenant; the network one is of the address the door counts by. No name, address, telephone or answer: they stand in the entry. Index by branch and `starts_at`, and by `held_until` where `held`. `tenant.work_booking_links` (5671): `token_hash` (key), `booking_id`, `what` (`confirm`, `cancel`), `until`. Both restore kind `keep`.
- **Q56.1104 Offered.** A service is offered at a branch when it is active, has a live `job`, the branch is in its list and live, a legal entity is found for the branch, at least one bookable person exists there, and a `fixed` price can be reached. The website leaves out what is not offered; settings say what is missing.
- **Q56.1105 Who can be planned.** Members with an active row in `work_people` whose branch is that branch. A member without a row is never booked online. `people`, when filled, narrows this. A person has one branch, so the lock of Q56.1107 covers all bookings of a person.
- **Q56.1106 Free times.** `packages/server/src/work/outside.ts`: `freeWorkTimes(db, { minutes, branchId, people?, from, to }): Promise<string[]>`, at most 60 starts in UTC, sorted, each once, on the half hours of the branch's zone, `to` at most 31 days after `from`. A start is free when at least one person has the whole time inside one stretch of the working hours, outside days off, approved absences and **all** slots of that person, and the day's planned minutes with it stay within the capacity. A slot of a lapsed hold (Q56.1125) does not count.
- **Q56.1107 Booking.** `bookWork(c, { serviceId, branchId, startsAt, customer: { entryId, language }, unit?, answers, key, proof }): Promise<{ orderId, bookingId, heldUntil: string | null } | { refused: 'taken' | 'not_offered' | 'too_many' }>`; `proof` is `{ by: 'mail', mailHash, networkHash }` or `{ by: 'signed_in', portalUserId }`, set by the calling code, never read from a request. Order of events in the caller's change:
  1. an earlier booking with the same `key` gives the same answer;
  2. advisory transaction locks, always in this order: with `by: 'mail'` network, e-mail address and branch; then tenant, branch and local day (both days when the time crosses midnight, the earlier first). Rows come after them: bookings, then orders;
  3. lapsed holds of these days are ended (Q56.1125), and the limits of Q56.1126 counted (`too_many`);
  4. service, branch, notice, days ahead and `per_day` are read again (`not_offered`, or `taken` when the day is full);
  5. the free people are worked out again from the rows; the one with the fewest planned minutes that day is taken, then the lowest id; none: `taken`;
  6. the order opens (Q56.1108), its slot is written, then the booking and the audit rows. By mail: `held`, `held_until` 30 minutes on, never after the start. Signed in: `booked` at once, with `work.booking.made { bookingId, orderId }`.
  A failure anywhere leaves nothing.
- **Q56.1108 The order.** Kind `customer`, state `planned`, the branch, its legal entity and currency, title from service and job, `description` with the visitor's words for the unit and the answers, marked as text from outside, the job's lines, origin `booking` with the booking's id. `customer`, `contact` and `unit` stay empty: a visitor is never attached to a record by a booking. A member links them later, helped by the entry's lead.
- **Q56.1109 The price.** With `fixed` the lines are priced so that the total as `calculateDocument` gives it, tax included, is the price shown. A total that cannot be reached is refused on saving (`price_not_reachable`, with the two nearest). With `from` and `on_request` the lines stay unpriced, and the order says what was shown. A later change of the service does not move the price kept in the booking.
- **Q56.1110 Cores of part 54.** This track adds to part 54's file `openOrderAsSystem`, `applyJobAsSystem`, `saveSlotAsSystem`, `moveOrderAsSystem` in `work/system.ts`, each the core that its procedure calls too, without the member's check. `outside.ts` imports these and never `@erp/records/system`. Part 54's tests stay unchanged.
- **Q56.1111 The website's routes**, each through `openDoor` with a line in `DOOR_RULES`: `POST /_s/service/times` (20 a minute an address), `/_s/service/book` (5 an hour an address), `/_s/service/link` (20 an hour), and `GET /_s/service/link/<token>`. `/book` takes service, branch, start, name, e-mail, telephone (optional), unit in free words (at most 300), answers (at most 2,000 each), consent texts. `outsideMail` is asked with the address before the change (Q56.1127). In one change: `claimCommand`, `storeEntry` with kind `booking` and on hold, `bookWork`. `taken` stores nothing and shows times anew, keeping what was typed. The answer says until when to confirm; **it never holds the link to confirm**.
- **Q56.1112 Suspicious entries.** When the door marks an entry as suspect, nothing is booked. It is stored as a form entry and the page says: "We have your request and will confirm the time."
- **Q56.1113 What an outsider learns.** Only starts. The same empty answer for full, closed, everybody away, no person and a service that is not offered; no name, number, reason or count of free people, neither in the answer nor in a header or an error. At a place with one person the gaps show when that person is busy: accepted, and the settings screen says so.
- **Q56.1114 Cancelling by the customer.** By the link in the mail, or by a link on the page after booking. Until `cancel_until`, also while held, and while the order is `open` or `planned` without recorded time, parts taken or an invoice: the slot goes, the order becomes `cancelled`, the booking `cancelled_by_customer`, an outcome already recorded is taken back, a held entry closed, `work.booking.cancelled { bookingId, orderId }`. Else `too_late`, with whom to call.
- **Q56.1115 The mails.** The worker makes the links; a raw token stands in no payload, log or audit row. The job `work.booking_confirm_mail` sends service, place, time with zone, price as shown, the link to confirm, until when it holds, and "If this was not you, do nothing". It is the only mail to an address not yet proven. After the proof `work.booking_mail` sends "booked" with the link to cancel. One mail for each booking and message.
- **Q56.1116 When the company changes something.** The job `work.booking_follow` looks at the order as it is. For a booking still `held` it changes the row and sends no mail. Order cancelled: `cancelled_by_company` and a mail. Slot with another start or branch: the booking follows, and a mail names the new time. Slot removed without another: the responsible person is told, the customer is not. It runs on `work.order.moved` and on `work.slot.changed { orderId }`, which this track adds to the core of saving a slot.
- **Q56.1117 Beside the staff's plan.** A booking never overlaps a slot that is there, also at another place. A member who saves a slot in the same second takes no day lock: that overlap can arise, and the plan shows it as every other (part 54, D10).
- **Q56.1118 Forgetting and restoring.** The entry's erasure (`eraseSitePerson`) also empties the text from outside in the order's `description`. After a restore, a booking whose order is gone becomes `orphaned`, the branch's planners are told once with the time, and its link says to call; one that was `held` becomes `lapsed`, and nobody is told.
- **Q56.1119 A place without staff** keeps its open bookings; the settings screen counts them.
- **Q56.1120 Telling staff.** A confirmed, moved or cancelled booking (never a held or lapsed one) notifies the order's responsible person, else the branch's planners: kind `work.booking`, inbox on, e-mail as a digest.
- **Q56.1124 Confirming.** The `GET` of a link changes nothing, since mail checkers open links: it shows service, place, time and one button, whose `POST` acts. No script, `no-store`, `noindex`, `Referrer-Policy: no-referrer`. The `POST` locks the booking, then reads the clock: `held` and before `held_until`: `booked`, the hashes emptied, `recordSiteOutcome` with kind `booking`, then `releaseEntry` with that outcome (the lead is made only now), `work.booking.made`. Lapsed: "This time is no longer held", with the free times. A second press gives the same answer. An unknown token, or one of another site, gets one neutral page.
- **Q56.1125 Not confirmed.** One function `endLapsedHolds(tx, { branchId, days })`: under the day's lock, each booking is locked and read again; `held` with `held_until` past the clock becomes `lapsed`, its hashes and links go, the slot goes, the order is `cancelled` and its `description` emptied, `closeEntry` with `not_confirmed`. The job `work.booking_lapse` runs it at `held_until`; twice or late does no harm, and `bookWork` runs it itself. **Readers do not wait for the job**: `lapsedHolds(db, { from, to })` gives the orders whose hold is over by the clock, and `freeWorkTimes`, the plan and `work.planning.suggest` leave their slots out. An order staff already worked on (another state, time, a part, an invoice) is not cancelled: its booking becomes `booked`, `confirmed_by` `staff`.
- **Q56.1126 How much can be held.** At one moment: 1 unconfirmed booking for one e-mail address, 5 for one network address, 10 for one place; counted under the locks of Q56.1107, held ones only while the clock is before `held_until`. Also 3 confirmed bookings to come for one e-mail address, and 3 mails to confirm a day for one address (`countDoor`). `per_day` counts held ones. Above any: `too_many`, one sentence for all, which does not say which limit or whether the address is known.
- **Q56.1127 No mail, no booking.** The loader asks `outsideMail(tenantId)`. Anything but `ok`, `limited` included, since a mail tomorrow is too late: the part shows no times and no form to book, only the contact details, and screen 12 says why. The `POST` asks again with the address: `suppressed` or `invalid`: "We cannot write to this address, please give another"; the others: not taking bookings now. Nothing is stored. When the mail is refused for good all the same, the hold ends at once and the admins are told.
- **Q56.1128 In the plan.** A held booking stands in the plan and on the order marked "Not confirmed, until <time>", in words and not by colour alone: the plan's answer gets the additive member `heldUntil`. A member who may change the order can confirm it by hand, for a customer who calls: `work.bookings.confirm({ orderId, commandId })`, class `always`.
- **Q56.1121 Screen P7**, **Q56.1122 Screen 12**, **Q56.1123 Panel "Booked online"**: see "Screens".

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KSHO16: 5,000 bookings at once on 50 places, part of them confirmed, with repeats, cancels, lapses and a stop after each write | 0 people booked twice; 0 orders without a slot; 0 bookings without an order; the 95th of 100 at one place waits at most 2 s | `node tools/kpi/showroom.mjs --only KSHO16 --gate` |
| KSHO16, second case: 200 made-up addresses, once from one network address and once from 200, nothing confirmed | never more than 5 held from one network address and 10 at one place; at `held_until` all their times are free again before any job ran; after the job 0 slots, 0 open orders, 0 leads; 1 mail for each hold | the same gate |
| `freeWorkTimes`, 31 days, 40 people, 5,000 slots | p95 at most 300 ms | `pnpm test packages/server/test/work/outside-times.test.ts` |
| K1 isolation | 0 leaks; table, type, routes and jobs covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, with `bookable_service` | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing: the key is off.

## Independent review

S13, on **Fable at high effort** (`COORDINATION.md` section 13: outsiders who write). It looks at: who can reach the four cores without a member's check; the lock and what is read after it; what the times tell; holds, their limits and the clock; that only the mail holds the link to confirm.

## Frozen clauses changed

None expected; else `docs/DECISIONS.md` and the review in S13.

## Owns, and shared files

Owns: migrations 5670 and 5671, `packages/server/src/work/{outside,booking-hold,booking-mail,booking-follow}.ts`, `packages/site/src/parts/service_booking/`, `apps/site/server/routes/service.ts`, `templates/modules/work/objects/bookable-service.json`, blocks `work.services` and `work.booking`, `tools/kpi/showroom/ksho16.ts`.

Shared, one line or one group each: the files of design section 11, `packages/server/src/work/{system,erase}.ts` and the reader and block of the plan (part 54), the door's `DOOR_RULES` and `CALLER_KEEPS` (part 45).

## Browser time

At most 40 seconds for the two files, one flow each.

## Out of scope

The appointment calendar (TWS2); paying when booking; a reminder; moving a booking online; services only for signed-in customers (no screen in the design); two people for one booking; loan units (TWRK11).

Tested texts (A44-56-1): the letters of a booking are named as text groups; the link to confirm, the holds and their times stay outside, because they protect the plan. The later of this track and TAB6 connects it.

## Decisions taken by default

- The visitor chooses no person. A booking stands once the address is proven, without a member confirming it.
- The proof is a link, not a code: one mechanism for all tracks of this part.
- `proof: signed_in` has no caller in this track; it is there for a page of the portal.
- `who: partners` is not shown on the website; TSHO12 offers those services in its request form.
- Which rights a private buyer of a service at a distance has, and which words must stand beside *Book*: a lawyer confirms it (12.TSHO-1).

## Screens

Look: `autobuild/designs/vanyre/`; public pages are drawn by `@erp/site` in the site's look. The rules of design section 13 bind (every state, 360 points, text directions, WCAG 2.2 AA, `pnpm test:a11y`, nothing into `autobuild/UI_DEFERRED.md`).

| Screen | Procedures | Step | Test file |
| --- | --- | --- | --- |
| **P7 Book a service** (part `service_booking`; works without a script as plain pages): service with price as shown, place, day and time in the place's zone, unit in free words, contact; "Look in your mail, we hold this time until <time>"; the page of the link with *Confirm* or *Cancel*; done. States: one place; no time free, with the next day that has one, and the form; just taken; too many open; address refused; held; lapsed; booked; request without a time (Q56.1112); cancelled; too late to cancel; closed | `/_s/service/times`, `/book`, `/link` | S08, S09 | `e2e/service-booking.spec.ts` |
| **12 Services to book** (`LeadsDesktop`, `BlockForm`; on `/settings/work`): services with price, minutes, places; edit. States: none yet; "This service has no ready-made job yet"; nobody can be planned at a place; nobody has a stretch that long; price not reachable; no booking while mail cannot go out; reading only | the record procedures for `bookable_service`, `work.services.check({ id })` | S10 | `e2e/bookable-services.spec.ts` |
| **Booked online**, panel `booking` (order 15) on `work_order`: who booked and how to reach the person, service, price shown, cancel until, state; *Confirm* while held | `work.bookings.get({ orderId })`: `read` on the order; `.confirm` | S11 | component tests, `pnpm test:a11y` |

## Step outline

Models by section 13 of `COORDINATION.md`; every review by an agent that did not see the work. Order: S01; S02 and S03 side by side; S04; S05; S06, S07 and S10 side by side; S08 and S11 side by side; S09; S12; S13; S14.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSHO11S01 | Tables, key and type | build | 5670, 5671, table entries, factories, `bookable_service`. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q56.1101 to Q56.1103 |
| TSHO11S02 | Cores of orders and slots | build | The four functions in `work/system.ts`, the event. Part 54's suites, `pnpm test packages/server/test/work/as-system.test.ts` | opus, high | opus, high | Q56.1110, Q56.1116 |
| TSHO11S03 | Free times | build | `freeWorkTimes`, who can be planned, what is offered. `outside-times.test.ts` | opus, high | opus, high | Q56.1104 to Q56.1106, Q56.1113 |
| TSHO11S04 | Booking and cancelling | build | `bookWork`, `cancelBooking`, locks, price, KSHO16's first case. `pnpm test packages/server/test/work/outside-book.test.ts` | opus, high | opus, high | Q56.1107 to Q56.1109, Q56.1114, Q56.1117 |
| TSHO11S05 | Held, confirmed, lapsed | build | `booking-hold.ts`, confirming, the lapse job, readers by the clock, limits, the plan's mark, `address-proof.ts` when it is not there; both cases of KSHO16. `pnpm test packages/server/test/work/booking-hold.test.ts` | opus, high | opus, high | Q56.1124 to Q56.1126, Q56.1128 |
| TSHO11S06 | The website's routes | build | The routes, door rules, entry and outcome, `outsideMail`, off and stopped. `pnpm test apps/site/test/service.test.ts` | opus, high | opus, high | Q56.1111 to Q56.1114, Q56.1124, Q56.1127 |
| TSHO11S07 | Mails and what follows | build | The mails and the job that follows, notices, erasure, restore. `pnpm test packages/server/test/work/booking-follow.test.ts` | opus, high | opus, high | Q56.1115, Q56.1116, Q56.1118, Q56.1120, Q56.1127 |
| TSHO11S08 | Screen P7: plain pages | build | Part, loader, every state without a script, example sites. `pnpm test packages/site` | sonnet, medium | opus, high | Q56.1121 |
| TSHO11S09 | Screen P7: with script | build | Choosing day and time in place, within the script budget. `e2e/service-booking.spec.ts`, `pnpm test:a11y` | sonnet, medium | opus, high | Q56.1121 |
| TSHO11S10 | Screen 12: services to book | build | Block, `work.services.check`. Component tests, `e2e/bookable-services.spec.ts`, `pnpm test:a11y` | sonnet, medium | opus, high | Q56.1122, Q56.1104, Q56.1119 |
| TSHO11S11 | Panel: booked online | build | Procedure and panel. Component tests | sonnet, medium | opus, high | Q56.1123 |
| TSHO11S12 | Attack and failure cases | test | Case 16 of design section 5: names and numbers of free people in answers, headers and errors. Also: a foreign tenant's service, branch and token; a member without a row; the link to confirm looked for in every answer of the site; confirming and lapsing in the same second; a link opened by `GET` alone; both cases of KSHO16 with their planted faults. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | all |
| TSHO11S13 | Independent review | review | Findings repaired with a case each. `node tools/checks/findings.mjs --closed TSHO11S13` | opus, high | **fable, high** | all |
| TSHO11S14 | Acceptance and documents | accept | One full `pnpm verify`; `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `pnpm accept:run --only showroom --strict`; `docs/HOWTO.md` ("Offer a service to book"), `docs/RUNBOOK.md` (stop bookings; many holds; orphaned bookings), `docs/THREAT_MODEL.md` (the open routes, holds), `docs/ARCHITECTURE.md` | sonnet, medium | sonnet, medium | all |
