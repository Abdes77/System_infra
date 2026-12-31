# Part 54 (workshop): independent design review, round 3

Reviewed: `0ebdc0cc67a388255185eb405e1fa8b9e07fe946` (branch `claude/part-54-design-b`), read in a separate worktree. Nothing in the repository was changed; no test, build, server or database command was run. "Design" below is `docs/design/part-54.md`; line numbers are of that commit.

## Verdict

**May land after the MUSTs.** Six MUSTs, each with a repair of one or two sentences in the design and one line in a spec. None needs a section redone.

The repairs of round 2 hold in the sections the session asked to be attacked first (4.2 to 4.4, 6.2, 6.3, 6.7, 7, 20): I found no MUST in the followers, the links, billing and settling, the cost entries or the three stores. Three of the six MUSTs are in erasure and restore (4.5, 4.6), which round 2 had confirmed; one is the guard's rule 3 (4.3); one is stock (6.6); one is C54-1.

## 1. MUST (wrong or unsafe if built as written)

### M1. An erased customer's data comes back after a restore when the order was unlinked or deleted before the erasure (4.5, 4.6; design lines 87, 202, 213; Q54.117)

`work_erasures` keeps "its id only" of each thing the eraser touched, and the replay "does each erasure again" by those ids. The eraser finds orders "whose `customer` or `contact` is the person's record" at the moment of the erasure. An order that named the person at the restore point, and was given another customer, merged or deleted (an unused order "goes with its lines", 4.3) before the erasure, has no row. The restore brings it back with title, description, photos, estimate answers and report; nothing erases it again. Part 50 closes the same hole for places and partners with its after-restore matchers (part 50, "After a restore", point 2); part 54 has no counterpart.

*Smallest repair:* the eraser also writes one row of a new kind `subject` (the erased record's type and id, no text). The replay, for each `subject` row later than the restore point, runs the eraser core **by subject over the restored rows**, as it already does for kind `member`. The per-thing rows can stay for the audit; the replay no longer depends on them.

### M2. The replay does not run as `erp_migrator`; the guard will refuse it (4.5 line 198, 4.3 line 147)

The design says "The replay inside a restore runs as `erp_migrator` and needs no setting". In the code only `tenant_fn.restore_swap` is the owner's function. The hooks run afterwards on the swap's own transaction, which is the admin role's (`packages/server-admin/src/restore/swap.ts` lines 385 to 387, `hook.run(tx, …)`; the change is made by `swapChange`, line 318). So the replay's SQL on a closed order or a billed line meets `work_lock_guard` with neither the owner's role nor `erp.work_erase`, is refused, and "a throw rolls the whole swap back": every restore of a company with such an erasure fails. The likely wrong fix in a build step is to let the admin role through the guard.

*Smallest repair:* say in 4.5 and 4.6 that the hook runs as the admin role; the eraser **core** (in `erase.ts`, the one file that may) sets `erp.work_erase` for its own statements and clears it again, in the replay too. TWRK1S14's test "erase, restore to before" must go through the real swap with a closed order and a billed line.

### M3. Three places the eraser misses, and history after a restore (4.5 lines 190 to 200; A12-54-2 line 279; 6.3 line 365)

- **History after a restore.** `record_versions` and `search_index` are `restore` tables (`packages/db/src/tenant-tables.ts` lines 35, 41). After a restore the old text of the erased orders is in history again. `work_erasures` has no column that says "redaction waits", so "is not reported as done while such rows wait" (line 200) has nothing to stand on, and A12-54-2 does not say that T12I redacts again in its own restore replay. KWRK15 measures "every record with an old text … on the list for redaction" after a restore; no such list is designed.
- **Comments on the person's orders.** Line 196 gives them to "T12I's own steps, as for every record". T12I erases the person's record (`autobuild/specs/T12I/SPEC.md`, Q12.109); the orders are other records. Nothing removes a comment on an order of the erased person.
- **Draft invoices.** A private person is invoiced with `customerId: null` and `buyer` (name, address, country, e-mail), and "the invoice … carries no link to the person". Only our lines know which draft belongs to the person's orders. The eraser table has no row for it, so a draft keeps the buyer's data after the erasure is reported.

*Smallest repair:* `work_erasures` gets `redacted_at`, emptied by the replay for every row it handles. A12-54-2 adds "and the comments of these records" and "again from its restore replay `privacy.erasures`". The eraser's answer names the draft invoices of the person's orders (`{ drafts: invoiceIds }`), or refuses with `draft_open` as it does with `loan_open`; the choice is written in 4.5.

### M4. Rule 3 of the guard has no builder for five of its six conditions, and the delete rule of the children is not stated (4.3 lines 147, 151; attack 14; Q54.106)

Rule 3 refuses the removal of an order with "a held or taken part, any time, a booked cost, a loan or a signed report". The guard is migration 5402 in TWRK1; those tables come with TWRK4, TWRK8, TWRK5, TWRK11 and TWRK7. No spec of a later track changes the guard (the word occurs in none of them but TWRK2's start list), and 4.3 lists delete rules only for the references on the order and the line. The store's default for a reference is not `block` (`packages/records/src/contract.ts` line 176; `links.ts` line 112 blocks only where it is set). Built as written, an order with recorded time, a taken part or a cost on a unit can be removed, or the store clears `order` on rows that only the system may write.

*Smallest repair:* one sentence in 4.3 and one rule line in every spec: "the `order` reference of every child type (estimate, slot, time, part, loan, report) is `onDelete: block`". Rule 3 then reads the order's own columns only: `bill_count > 0` (had an invoice) and `holding` set (a cost was booked, 5451). A test per track: the order cannot be removed once the track's row exists.

### M5. Part lines nobody took from stock leave the stock zero times (6.6 line 408; Q54.207)

Every draft line of kind `part` goes to the invoice without `productId`, also a line whose parts were never taken ("the person takes it or goes on, and then it is billed as text too"). The warning `part_not_taken` is a check of TWRK4 and its feature. TWRK2 merges before TWRK4, and a company can have `work.billing` without `work.parts`: then there is no warning at all, and for a company that lets posted invoices take goods out of stock (T16I) the same sale that left stock on a plain invoice no longer does. Stock value is overstated silently.

*Smallest repair:* a part line **with no taken row keeps its `productId`**, so T16I treats it as any invoice line; the product is left out only where rows are taken. `part_quantity_differs` already covers a line taken in part.

### M6. C54-1's default is not what is built (section 7; 6.5; screen 12, line 706; `docs/OPEN_QUESTIONS.md` C54-1; KWRK3 of TWRK8)

The setting `figures.people` is asked by `work.time.totals` and by part 57. But a named action always needs `read` (`docs/contracts/permissions.md` 3.11), so whoever has `approve` on `work_time` reads the entries of others as records. `user` fields can be grouped and numbers added up (`packages/records/src/contract.ts` lines 90, 100): an ordinary list or total, an export, the public API, the assistant or the person's own page gives hours per person whatever the setting says. Screen 12 itself shows "by person and day: planned, worked", which is C54-1's own wording for what the default forbids. The owner is told "Default: no"; KWRK3 ("0 figures per person of others while the setting is off") cannot pass if ordinary record procedures are in its matrix and proves nothing if they are not.

*Smallest repair:* decide and write one of two. (a) Say what is true: an approver can read, and so add up, the entries of the people they approve; the setting governs ready-made figures only; C54-1 and section 7 are reworded, screen 12 shows entries without sums while the setting is off, KWRK3 measures exactly that. (b) Others' entries are never readable as records: the roles have `read` on `work_time` for `person = user.id` only, and the approve page reads through a procedure with the `module` store. (a) is the smaller one; it changes the text of an owner question.

## 2. The round 2 repairs, one by one

"Holds" means: in the design, in the spec and consistent with the catalogue; attacked for feature off, stop, restore, closed month and two jobs at once.

| No. | Holds | Remark |
| --- | --- | --- |
| 1 `links` without the order's lock | yes | With no lock two copies can finish out of order and write `done = 3` after `done = 4`. No wish is lost (the later run read later). Write `done = greatest(done, seen)`. Carry. |
| 2 missing checklist counts as done | yes | Matches part 50's `finishStep` reasons and its screen text. |
| 3 plain ids instead of references | yes | Opens M4: the same list must say what the children's `order` reference does. |
| 4 `product`, `rate` optional | yes | Design section 15 says "S01 to S07 without T15I"; 4.2 and the spec say S07 maps `product` with T15I in `main`. Correct the table to S06. |
| 5 value on the receipt's line | yes | A16-54-3 does not name the column; the design calls it `given_value`. Put the name (and its currency column) into the wording, and `add column if not exists`, or two tracks add two columns. |
| 6 `part_quantity_differs` | yes | See M5 for the line taken not at all. |
| 7 an accepted row is never changed | yes for the case tested | Not said: the target falls **below** an accepted amount (100 accepted, target now 70): the new row is minus 30 on a unit that has nothing from this order. Say whether that is meant, and test it. Carry. |
| 8 `fillPart` with the module's stores | in part | No procedure calls it. 6.1 has no line for choosing a part, `work.lines.save` is TWRK1's and cannot know TWRK4, and ordinary editing has no hook. TWRK4's acceptance 1 depends on it. Name the door (a procedure `work.parts.pick` in 6.1 with feature, right and class, or a hook of `work.lines.save`). Carry, before TWRK4S02. |
| 9 `erp.computed_write` | yes | The store must clear the setting after its statement; a later write in the same change would otherwise pass `extra`. A test in TWRK1S02: a person's change of an own field on a billed line in the same change as a recompute. Carry. |
| 10 three limited stores | in part | `restrictStore` (`packages/server/src/binding/by-keys.ts` line 351) limits by type only; "read only" is new code, fine. But the list of the store `stock` is fixed and reviewed in TWRK1S03 "on test objects" before T16C's posting functions exist (`createMoveInChange` is not on `claude/final-build-t16c` yet). If the posting reads another type through `ctx.store`, TWRK4 must widen a list the design says nobody widens. Say that TWRK4S05 may change the list with the same Fable review and a `CONTRACT` line. |
| 11 sweep page after page | yes | |
| 12 `stopped` like `done` | yes | |
| 13 `settle` | yes | The system's move `closed` to `done` after a full credit must not count as a finish: no `finished_at`, no `work.order.finished`, no wish for `reminders`. Not said. Carry into TWRK2S09. |
| 14 `defineBillingCheck` | yes | |
| 15 fixed price covers its minutes | yes | |
| 16 feed subject | yes | Matches `write-path.ts` (`subjectRow`). |
| 17 release asks no feature | yes | |
| 18 `removeSystemRows` | yes | |
| 19 rule version | yes | |
| 20 tag `absence_reason` | yes | An admin who may change roles can show the tag to themself; the audit of role changes is the only trace. Say so in section 7. |
| 21 `due_on` before today | yes | |
| 22 to 29 | yes | 28: `TFIN13` and `TBUY6` are not ids in `main`'s catalogues at this commit; the design says so. |

**Followers (4.4), attacked.** Wanting takes no order lock and comes last; every path I traced takes locks in the order: link row, order, lines, balances, units, `work_follow`. No cycle found, also with `own_costs` (order, unit, row) against a unit's change (unit, row). A restore: `work_follow`, `work_unit_costs` and part 48's `unit_costs` are all `restore`; invoices and stock entries are `guard` on the T15D and T16C branches (`rt_invoice`, `rt_invoice_line`, `rt_stock_entry`), so the design's claim holds. The runner does drop a job of a feature that is off (`packages/jobs/src/run.ts`, the block before `runHandler`), `core` is a real key, and TBUY6 brings a stopped job back after 300 s and loses nothing (part 49, 4.6). Open, all for the track briefs:

- Which followers `work.orders.move` wants is not said (`defineOrderFollower` has no list of triggers). KWRK11's "2,000 rows of features never switched on" implies "all of them". Write it.
- A row whose order was removed (an unused order) must end as done, not wait for ever.
- `work.follow.retry` with `today: true` must be refused unless the row is `stopped` with `month_closed`, and `accept: true` unless `changed_by_hand`; else a person with `finish` and the tag `cost` chooses the month (attack 20).
- A missing cost of an hour: the design says the order shows it, not what `own_costs` does. Stop with `cost_missing`, do not book the part sum.

**Costs in a closed month (6.7).** The rule for the row to change, both companies' months, the difference as a new row and the keys are consistent. One question to part 48: which day a `reverseUnitCost` entry carries. If it is today's and the new entry is the first finish, two open months get the two halves.

## 3. Data and money

**The 19 tables.** Key, protection, restore kind and ids are stated for all; no platform table; no join across schemas. `work_stations` (a sealed secret) is `restore`: a secret renewed because it leaked comes back with a restore. Make it `keep`. `work_people_costs` says "in the entity's currency": store the currency code in the row (project rule).

**A worker and an order that is not theirs.** The rule `via: slots` matches the contract (3.2: one step, through the store's link rows, the target read by the same policy). Slots only by `work.slots.save` with `plan` on both orders closes attack 15. Carry:

- The system write of a multi-reference must write `record_links`; TWRK3 "proves it first" but nobody owns the repair if it does not. Add it to A48-54-10.
- A past slot is never removed, so a worker lent once keeps `read` and `update` on that order until it is closed. Say that this is meant.
- The store for one order **replaces** the `read` condition of the child types. A company that gave a role a row condition on lines (no fee lines for workers) loses it on the order's page. Replace only the missing step from line to order and keep the role's own `when`. Into TWRK1S11's brief.
- The member eraser removes future slots by SQL: it must also write the order's `slots` and the link rows.

**Messages and C54-6.** Support staff sign in **as** a member (`packages/server/src/staff-access.ts`), so "member of the conversation" admits them. The spec asks for the result (Q54.610, KWRK6, acceptance 3) but no rule. Write the rule: a session with `supportStaffId`, and a preview as another person, gets `not_found` from every `messages.*` procedure, as `procedures/ai.ts` already does for the assistant. The notice of a mention carries author and conversation and is readable in a support session: leave the title out for such sessions. The same sign-in reads reasons of absence when the member is an approver; say whether that is accepted for health data.

**Money.** Minor units and currency everywhere but the one row above. Costs on an own unit are booked once: own work and parts only, outside work by the supplier's bill; I found no second path. Holdings: written once, both months checked. Billing in more than one go: `claimBilling` gets `part` from its caller; two callers billing different lines of one order at once both read the same part and the second meets TFIN9's unique link as a database error. `claimBilling` should check `part` against `bill_count` under its lock. It should also ask the caller's `bill` right for every order and look again, under the lock, at every refusal of Q54.206 (`internal_order`, unpriced, asked, declined): Q54.207 does not say so, and 4.1 promises "every way to bill refuses". Into TWRK2S08's brief (Fable review).

**Stock.** Holds, the hook and the return at the cost it left with are consistent with T16C's spec as quoted. M5 above. Parts held while `work.parts` is off stay held and block ordinary issues with `reserved`, and the page that releases them is gone with the feature: add a line to the runbook, as Q54.1109 has for loans.

## 4. Seams

- Parts 48, 50 and 53: the forms quoted in 5.1 to 5.3 match the designs I read (`unitHolder`, `unitHoldings`, `addUnitCost`, `reverseUnitCost` in part 48, 10.2; `openJobForStep`, `finishStep` with its reasons, `daysOff`, `work_order` as a place in part 50; `defineDraftSource` with `moved` and `removed` answering events, `defineBillingSource`, `creditedLines` in part 53).
- Every need in 5.4 has an "until then" but A57-54-1, which also forgets TWRK4 (`partsSalesTotals`); part 57's catalogue has TFIG3 with TWRK3 and TWRK2 only.
- **6.12 says more than the platform does.** "Not shown and not changed" while the feature is off or stopped: part 48, D2 keeps the record types, and creating and editing orders and lines is ordinary editing (design section 6). TBUY6 stops procedures by their feature. So a stop for all companies does not stop ordinary editing of orders and lines. The guard still holds. Reword 6.12, or ask TBUY6 that a stopped key also refuses writes of the types of its module.
- The link action has the feature `work.reports`; the estimate it answers is `work.estimates`. `view` and `run` must ask for `work.estimates` and the stop themselves.
- Checks of a feature that is off (`time_running`, `parts_held`): not said whether they still refuse. If they do, an order cannot be finished or cancelled until the feature is back; if not, it is finished under a running clock. Decide.
- With `work.billing` off and `work.orders` on, a line stays on a deleted draft and cannot be changed or the order cancelled (`line_billed`). The freeing half of `settle` should run with `work.orders` alone.
- `openJobForStep`: not said with which store it writes (part 50's job acts for a person who may not create orders) nor what it answers while `work.orders` is off.
- Nothing designed here exists in `main` already (the `chat` block is the assistant's; the inbox is for customers). Erasers, taking files, the stop and `figures.people` are another part's and are said to be so.
- No circular wait in the catalogues (parts 48, 49, 50, 52, 53, 55, 57 with part 54). TWRK7 waits through TPREP4 for TWS18 of part 45.
- 23 screens, each a step of its own with its feature, none deferred. Not assigned to a step: the settings sections of later tracks ("Later tracks add a section each": `partsWarehouses` and the sentence about the account in TWRK4, `holdOwnUnits` in TWRK11).

## 5. Buildability

- **Steps too large for one pass:** TWRK1S10 (table, wanting, job, sweep, retry, for whom, catching up, restore); TWRK1S14 (two erasers, table, replay, redaction, perhaps `erasers.ts`); TWRK1S16 (head, lines, what waits, panels, phone); TWRK2S09 (`settle`, three registrations, `work.on_records`, `release`); TWRK3S08 (four unrelated things); TWRK8S07 (three procedures and four functions); TWRK8S10 (three screens in one).
- **Tests that need a track which is not a need:** T16I (TWRK2S08, TWRK4 acceptance 5, KWRK7), T16L (TWRK4S06 "on their accounts"), T17S (KWRK7 "from its purchase"). Make them "when it is in `main`, else whoever comes second", as the design does elsewhere.
- **KWRK2.** A million orders and five million lines can be filled the way `tools/perf/seed.ts` does (one `insert … select` over `generate_series`), not through the store. Say so, give the filling a limit of its own, and name the role that reads the list: the worker's rule with the `via` branch is the slow one.
- **KWRK11, KWRK9.** "Moved clock" cannot move the database's `now()`; the tests must write `wanted_at` and `next_at`.
- **Attack 6** claims T15D's trigger refuses system columns. T15D's three triggers are for documents, their lines and dated tables (`1510_documents_guards.sql` on its branch); on an order only the store drops them. Add the system columns to `work_lock_guard` or correct the sentence.
- `docs/design/part-54-STATE.md` is not in the commit.
- The eraser writes typed tables by SQL. That departs from "Record data only through the record store" (`CLAUDE.md`); record it in `docs/DECISIONS.md` with the reason.

## 6. Is it converging

Yes. Round 1 had 14 MUSTs across the whole design, round 2 had 10 with 4 repairs that did not hold. This round: the repairs of round 2 hold, and nothing in followers, links, settling or costs needs more than a sentence in a brief.

The one area that keeps producing findings is erasure with restore (4.5, 4.6). It is not unsound as a whole and cannot be cut: the tables hold personal data from TWRK1 on. But it would be simpler, not just patched, if it followed the design's own D18: **erasure is remembered by subject and done by looking**. `work_erasures` holds the erased record or member and the time; the eraser and the replay are the same core, run by subject over the rows as they are. That removes M1 and makes M2 and M3 one sentence each. If one more round on 4.5 and 4.6 is not wanted, that is the smallest change that makes the rest safe to land.

## 7. Not checked

Part 52's design (holds, signatures, `mayContact`) and what a restore does to a hold of TSAL1; parts 55 and 57 beyond their catalogues; T12I's code (none exists) and whether its replay calls the registered erasers; T16C's posting functions (not built); TIP2's and TIP14's code (not built); the mock-ups and screen wording; `docs/REQUIREMENTS.md` beyond sections 12 and 24; the assistant's rules of part 46; whether the needs of 5.4 are on the board; the stored outputs of prints (`kept-files`) in an erasure; whether `allows` without a record admits the Entrance role's `station`. Nothing was run.

## 8. Read

- Part 54: `docs/design/part-54.md` (whole), `docs/design/part-54-review.md`, all eleven `autobuild/specs/TWRK<n>/SPEC.md`, `autobuild/tracks/part-54.json`, its lines in `docs/DECISIONS.md`, `docs/OPEN_QUESTIONS.md`, `docs/HUMAN_TODO.md`.
- `main`: `CLAUDE.md`; `docs/REQUIREMENTS.md` sections 12 and 24; `docs/design/part-48.md` (D2, D21, 10.2, restore kinds); `docs/contracts/permissions.md` 1.3, 2.2, 3.2, 3.11, 6.1, 6.2; `autobuild/specs/T12I/SPEC.md` (erasure, redaction, restore note); `packages/jobs/src/run.ts` and `registry.ts`; `packages/server-admin/src/restore/swap.ts` and `replay.ts`; `packages/db/src/tenant-tables.ts`, `restore.ts`, `write-path.ts` (feed); `packages/records/src/contract.ts`, `store/links.ts`; `packages/server/src/binding/by-keys.ts`, `staff-access.ts`, `settings-module/modules.ts`; `tools/checks/record-tables.mjs`; `tools/perf`; the catalogues under `autobuild/tracks/`.
- Branches: part 50 at `89f4674c7` (erasure and restore, section 5 needs, catalogue); parts 49, 53, 55, 57 at `91442ed28` (part 49 4.6, part 53 draft and billing sources, catalogues); T15D (`typed-tables.ts`, `system-fields.ts`, `documents.ts`, `document-locks.ts`, `1510_documents_guards.sql`, `tenant-tables.ts`); T16C (`plan-input.ts`, `tenant-tables.ts`); T16I's spec.
