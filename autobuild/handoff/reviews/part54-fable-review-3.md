# Part 54 (workshop): third independent reading, head `e4286670b`

Read in a detached worktree of `e4286670b3eb3ffc2f4be425335c20fb1f523d09` (removed afterwards). Nothing in the repository was changed; nothing was run but `git` reads and text searches. "Design" is `docs/design/part-54.md`; line numbers are of `e4286670b`. "Checked" means read in that tree's code; everything else is reasoned from the text.

Read: `git diff a2cc0e719 e4286670b` whole; design 4, 4.1 to 4.6, 5.1 to 5.4, 6 to 6.3, 6.6, 6.11, 6.12; the hand-over and rounds 5 and 6 of `part-54-review.md`; the changed and the rule-bearing lines of the specs TWRK1, TWRK2, TWRK4, TWRK7; the second reading (`part54-fable-review-2.md`) whole.

## Verdict: (C)

**Erasure with restore should be rewritten on one principle, not patched again. The rest of the design may land now**, with 4.5, 4.6, TWRK1S14a and TWRK1S14b marked "open: not to be built before its own design review", and A12-54-2 **not** asked in its present wording.

Why, in three facts and one judgement:

1. On the ordinary paths the head text holds. I found no way for text or files to survive or come back in the stories (a), (b), (d), (e) as long as nothing is in flight, and no deadlock with the lock as ruled.
2. Three of the eight round-6 repairs collide with each other or with their own test (section 1: E1, E2, E3). They were written in one commit.
3. Four narrow paths remain on which personal text survives (E2, E4, E5, E6), one on which a restore or an erasure fails (E7), and four terms a builder must invent (E8).
4. Judgement: the replay is still stated as devices, not as a rule. Its correctness rests on which of four writers (erasure, replay, daily job for loans, daily job for "the same second") put which clock value into which row. Nobody states that invariant, and the newest device already breaks it (E2). This is the pattern the second reading named, once more.

The chain session's standing ruling ("a MUST again: take the one list and stop patching") applies. Section 3 has the replacement in 24 lines.

## 1. Erasure with restore: findings in the head text

### E1. Two rules of the same repair cannot both be built (4.5 step 4, line 211; 4.6 step 2, line 237)

4.5: the core "adds these ids to `fields`". 4.6: "The replay writes no row `subject` or `member`". `fields` is a column of exactly those rows (4.2, line 87). Inside a replay the core meets ids it has not seen: unknown keys and tags of the restored schema, and the fields of an order found for the first time. Built by 4.6 they are not remembered, and the history of those fields is never pending ("for the module's fields of its type and those in `fields`", line 217). Built by 4.5 the row is written. The reason for the rule of 4.6 was `at` only (round 6, M2).

### E2. A row the daily job writes is shut out by the new rule of the replay (4.6 step 1, line 236; daily job, line 241)

The replay empties a record that is no longer linked only when its row `touched` is "not later than its person's row". The daily job empties "an order of theirs last written not later than `at` and without a row" with "the core for that record", up to a day later. The text does not say which `at` that row gets, nor whether the person's row is renewed.

- Row with the job's clock, person's row unchanged: the row is later than the person's. After a restore to before the erasure, if the order is not linked at the point (it was being linked in the very save the job caught), its old text is back and the rule skips it.
- Person's row renewed to the job's clock: every restore to a point between the erasure and the job's run replays the person and empties what staff wrote since.

Either reading is wrong. This is round 6's M1 repair against its S1/S3 repair.

### E3. A test of TWRK1S14b that the rule cannot pass, or that tests nothing (TWRK1 spec line 125; 4.6 step 1)

"new text on an order after the erasure, a restore within the minute and its undoing: the text stays". The undo point is the second before the swap began (`swap.ts` line 335). If the swap begins less than about a minute after the erasure, the person's `at` is later than the undo point less one minute, the core runs at the undo and empties every order linked now, the new text included. Read the other way (the restore *point* is within the minute before the erasure) the case passes, but then "within the minute" changes nothing in it. The loss is staff text of under a minute, harmless; the test as worded is not buildable.

### E4. "The very second" is bounded by the wrong time (4.6, line 241)

The daily job looks for text "last written not later than `at`". `at` is read last by *our* core, but the caller's change goes on: T12I calls every eraser in one change (part 50's design, line 133 of `origin/claude/part-50-design-b`), and commits later, within the transaction limit (5 s, 30 s, 50 s for the tool). A transaction that begins after `at` and before that commit still reads the person as not erased. An order created for the person in that gap, or a comment on one of their orders, has a time later than `at` and is never emptied. The right bound is `at` plus the longest transaction, which is the minute the design already uses. Narrow (seconds), same class as round 6's S1.

### E5. A comment's edit form that was open (4.5 line 201; checked)

Comments have no version. `editComment` writes `body`, sets `edited_at = now()` and refuses only a deleted comment (`comments/store.ts` lines 613 to 617). An author who had the edit form open over the erasure saves the old text back with one word changed. The daily job catches it only if "written" means `created_at` and only for two days. If the core also set `deleted_at`, the existing code would refuse the edit, with no job.

### E6. The version does not protect across a restore (4.5 step 3, line 210; checked)

True for a plain erasure: a save behind the stored version is merged only when history has exactly one row per version in between (`packages/records/src/store/merge.ts` lines 59 to 75), and the eraser writes none, so the save is refused. Not true after a restore: `records` and `record_versions` are rewound, so versions are too. Point: version 5. A person saves (6, still the old text); a phone loads 6 and waits offline with a change of the description; erasure (7); restore (5); the replay raises to 6. The phone's save with `expectedVersion` 6 meets version 6 and is applied. Condition: the record was written between the point and the erasure, and a client holding that version saves after the restore. I did not check whether offline queues are thrown away after a restore; open pages re-read (`swap.ts` line 404). The hazard is the restore's for every record; here it brings erased text back.

### E7. A formula can make the erasure fail, and inside a swap the restore (4.5 step 3; checked)

`computeStored` throws `ValidationError` `currency_mix` unless it is called with `{ system: true }` (`store/computed.ts` lines 493 to 503). The design names the function without that. With one order whose company formula mixes currencies, the person cannot be erased, and in a replay the throw rolls the whole swap back (`swap.ts` line 31). `computeStored` is also not exported from `packages/records/src/index.ts`; TWRK1's carried line for S14a names only the two index functions.

### E8. Terms the text uses and does not define

- **"emptied by the core for that record"** (lines 236, 241). The core is defined by person. For an order reached by its row and not by its link, nothing says that what hangs on it *now* (estimates, reports, notes of slots and time, lines) is emptied too. A child that did not exist at the erasure has no row of its own.
- **A loan the replay's core meets that has no row** (4.6 step 3 speaks only of "every row `touched` of a loan"). A loan to the person at the point whose borrower was changed before the erasure has no row; out again after the restore, the core may not refuse and nothing marks it `open`.
- **`too_large` inside a replay.** "It never refuses" stands under loans; the counting rule of "How large" has no exception.
- **"the function of the daily job runs at once"** (step 3): that function "takes the shared lock as the core does"; inside the swap it must be entered after that statement, as the core is.

### E9. Smaller, same sections

- **"the ordinary event of a saved record"** (step 3). `record.updated` starts workflows (`jobs/workflows-trigger.ts` line 27) and webhooks (`webhooks/events.ts` line 133): 2,000 orders of an erased customer, each "updated", also out of a restore. `formula.values.changed { typeId, ids }` exists for exactly "the system changed values" and drives the same recompute job (`jobs/formula-recompute.ts` lines 63 to 75). And a core with only `tx` can write an outbox row (`writeEvent`, `write-path.ts` line 126) but no change-log row: those come only from the events a `commitChange` returns (lines 280 to 284). So open pages and phones are not told by the core; say who tells them (inside a swap the swap's own `feed.all` does).
- **`done` is not under the lock.** A12-54-2 point 1 puts the lock in "the same transaction" as `redact_values`; `done(tx, …)` runs in a transaction of another role. The stamp keeps it correct. But if T12I closes several items in one transaction, it and step 4 of the replay (one statement over every row) can wait for each other's rows; PostgreSQL ends one, and if it is the swap the restore fails and is started again. Conditional on how T12I batches. One sentence closes it: the source's `done` takes the shared try lock first and closes nothing without it.
- **The lock's place in `swap.ts`.** "Before `lockBeforeSwap`" leaves it after the read of the live configuration version (line 347). One open run per company is enforced (`engine.ts` line 469, `run_open`), so two swaps of one company do not meet today; put the line directly after the run's own lock (line 342) anyway.
- **Until T12I exists** nothing redacts history or audit: `redact_values` and the operation are not built. "The runbook has the call for staff" (line 217) names a call that does not exist. Say it plainly.
- **`work.billing.skip`**: "the reason is in the audit row" (Q54.209). Audit is `keep` and is redacted by field id only. If the reason is free text it is outside every redaction. Say that it is a code, or keep the text in a field of the order.
- **Line descriptions** are not emptied ("Lines stay"). That is a decision of the earlier rounds; it belongs in "Not reached" in words.

## 2. The stories, against the head text

| Story | Text or files survive or come back? | Restore fails, deadlocks or rolls back? |
| --- | --- | --- |
| (a) erased, restored to before | No. The person's `at` is later than the point; the core runs again in the swap; rows keep `at`; history is pending again and all restored rows are older than `at`. Audit after the erasure holds no old text for a record emptied then | Only by E7 |
| (b) unlinked between point and erasure | No: found by the link it has again; its new row gets the replay's clock, so audit up to the restore is redacted | No |
| (b) deleted between | No: deletion is soft (`deleted_at`), the erasure empties deleted rows too, the restore brings the link back | No |
| (b) linked only between point and erasure | No on the plain path: its row is later than the point and not later than the person's. **Yes** by E2 (linked by a save in flight) and possibly by E8 (children not there at the erasure) | No |
| (c) erasure while a swap runs | Refused `restore_running`; nothing is half done. The swap waits for an erasure that runs and then sees its rows | No deadlock: a waiting swap holds no row yet; a shared try beside a waiting exclusive request is not granted, so erasures cannot starve it (PostgreSQL's lock rules, not run) |
| (c) two swaps | Cannot meet: one open run per company (checked). The rule "enter after the lock statement" is harmless | No |
| (c) restore undone | No text comes back: the undo's snapshot is the erased world. Rows a replay wrote stay; history of such an order is redacted (said in 4.6). Text of under a minute can be lost (E3) | No |
| (c) erasure anew after any of these | No. It renews the rows; a later undo then empties what staff wrote in between, which follows from the second erasure | No |
| (d) field tagged `personal` after the point | No: `fields` | No |
| (d) field removed from the schema | No on the plain path: unknown keys go and their ids are kept. E1 for ids first met in a replay | No |
| (d) formula on the order | Recalculated; text formulas' ids redacted. History holds a `save` field's old value (the store writes it into `changes`), so the ids in `fields` are needed and are there | **Yes**, E7 |
| (d) lookup on another record | Follows by the event; `writeComputed` writes no history row and no value into audit (checked, `computed.ts` lines 679 to 691), so nothing is left behind there | No |
| (e) `record_versions` | Redacted up to `at`; back after a restore and pending again by the reset of step 4 | |
| (e) both audit tables | `keep` (checked). Redacted up to the row's `at`; for a record first found by a replay up to the replay. Free-text reasons: E9 | |
| (e) comments | Emptied by the core, again after a restore. A deleted comment is empty already (checked, line 650). Edited through an open form: E5. Written in flight: E4 | |
| (e) files | Released again by the replay. **Not guaranteed, not part 54's:** a file uploaded after the restore point loses its row in the swap; if its bytes had not been removed yet they stay in the bucket without a row (part 38, 2.9, `objects.newerKept`), and "repeats a release that did not end" has no row to go by. Part 50's `releaseFiles` is not built; not checked | |
| (e) PDF job | Stores nothing where a row stands. Holds | |
| (e) search index, record index | Both `restore`; brought in line by the core, in the replay too | |
| (e) reporting copy | A read copy of the same database; follows. Not checked beyond that | |
| (f) same second: an order's update | The eraser waits for the row and then sees the text. Holds | |
| (f) same second: a new order, a comment | Caught by the daily job only up to `at`: E4. A row it writes: E2 | |
| (f) an open form | Order: conflict (checked), except E6. Comment: E5 | |
| (f) a job (PDF) | Holds | |

**Claims about existing code**

| Claim | Found in the tree |
| --- | --- |
| Swap is one transaction as the admin role; hooks run after the rows and the republished configuration; a throw rolls back | As cited: `swap.ts` lines 448 to 452, 379 to 387, 31 |
| `lockBeforeSwap` | Exists, line 288, called at 351. The lock `erp.restore` does not exist: TWRK1S14a adds it. A lock per run exists (line 340) |
| `registerRestoreReplay`, `REPLAY_REQUIRED`, the hook's context | As cited: `replay.ts` lines 119, 89, 48 to 59. Today only `erasures: 'privacy.erasures'`. `guards.test.ts` line 562 |
| Kinds: `record_versions`, `comments`, `search_index`, `record_index`, `files`, `file_objects`, configuration `restore`; both audit tables `keep` | As cited: `tenant-tables.ts` lines 35, 61, 41, 39, 46, 47, 42 to 45, 111, 114. Also `print_outputs` `restore`, `command_log` and `change_log` `keep` |
| Invoices and stock are `guard` | Not in this tree (T15D, T16C not merged into it). Not checked here |
| Comments: edit, delete, no files | As cited, `comments/store.ts` 592 to 627, 633 to 659; `0720_comments.sql` has no file column. `createComment` locks no record (493 to 563). `emptyComments` is new |
| Raising the version gives a conflict | True, because a merge needs complete history (`merge.ts`). Not across a restore (E6) |
| `computeStored` | Exists (`computed.ts` line 509); throws without `{ system: true }`; not exported |
| `syncSearchIndexMany`, `maintainIndexMany` | Exist (`search.ts` 98, `index-entries.ts` 118); not exported; the spec says so |
| Limits 5 s, 30 s, the variable | As cited, `tenant-db.ts` lines 76, 94 to 96 |
| Printed output kept seven days | `print/outputs.ts` line 35 |
| `privacy/erasers.ts`, `files/take.ts`, `redact_values`, `tenant_operation_request` | None exists. To be added by T12I, TPREP1 or the first of our tracks |
| T16I: goods lines of a posted invoice, not of a credit note; off by default, draft or post; one issue per invoice | Design only (`part-16.md` D18, lines 284 to 294). No code in this tree |

## 3. Principled or patchwork

**Patchwork still, though close.** A principled replay is a few sentences from which every case follows. The head text needs, to be right: one comparison per person; a two-sided comparison per row; a parenthesis about which writer's rows are later than whose; three rules about which clock a row gets (kept, the replay's, the job's after its statement); "writes no row `subject`"; `open` and the job's function for loans; a reset of every stamp; a minute of margin in two places; and a daily job with two more windows ("two days", "not later than `at`"). E1, E2 and E3 are where these meet.

What is sound and stays: one `keep` table; one comparison of an erasure's time with the restore point; the same core inside the swap; the one lock.

**"Compares no times" cannot be had.** A replay over every remembered person would empty, at every restore, what staff wrote since on orders that are still linked to the emptied person. One comparison per erasure against the restore point is the principle, not a device.

**The minimal design, in place of 4.5 from "One core" on and of 4.6:**

1. **Principle.** What an erasure emptied is remembered in a table no restore rewinds. After a restore the same core empties it again, inside the swap. An erasure and a swap never overlap. History and audit are not ours: we hand T12I a list of records and fields, and it blanks every row of them, whatever its time.
2. **Stored**, `tenant.work_erasures`, `keep`, key as today. Row `subject` or `member`: `at`, `fields` (ids of own fields ever emptied for the person, per type; it only grows). Row `record` (today's `touched`): `at`, nothing else. Only an erasure and its second pass write an `at`, both the erasure's own `now()`. A replay never changes an `at`; a row it adds has none.
3. **Stored by `privacy/`**, `tenant.redactions`, `keep` (made by the first of TPREP1, TWRK1, T12I): `redactLater(tx, { forId, typeId, id, fieldIds })` upserts a pending row and takes the union of fields.
4. **The lock**: as ruled. Core: shared try, else `restore_running`. Swap: whole, directly after the run's own lock. A replay enters the core after the lock statement.
5. **The core** `erase(tx, person, also?)`, one transaction:
   - the set: what hangs on the person now, deleted rows too, and the records in `also`; an order always with everything that hangs on it now; orders locked first, by id;
   - it empties what the table of 4.5 names; from `extra` the ids in `fields`, the ids the schema read in this transaction tags `personal`, and every key that schema does not know; it adds these, and text formulas, to `fields`;
   - `computeStored` with `{ system: true }`; `formula.values.changed`; files released; search and index; version raised, inside a swap by 1,048,576 (a restore rewinds versions; ask the keeper of the restore); comments of the set emptied **and marked deleted**;
   - it writes the rows `record`, calls `redactLater` for each with the type's fields and `fields`, and queues `work.erasures.after` for two minutes later.
   As an erasure it first refuses `loan_open`, `draft_open` and `too_large`, and it alone sets the person's `at`. Called by a replay or by the second pass it refuses nothing and sets no `at`.
6. **The replay**, in the swap: for each person whose `at` is later than the restore point less one minute, the core with `also` = that person's rows whose `at` is later than the point less that minute; part 50's core for each order that had no row. Nothing else: no row is reset, no time written, nothing special for loans.
7. **The second pass** `work.erasures.after` (shared lock; in place of the daily job): the core for the person over what hangs on them now, or on their orders, and has no row; comments on their records created not later than `at` plus one minute and not deleted; the release of files once more.
8. **PDF jobs**: nothing is stored for a record that has a row, and only at the version read.
9. **Asked of T12I** (A12-54-2, in place of today's): "`privacy/` has the table and `redactLater` of point 3. `redact_values(type, id, fieldIds)` blanks these fields in every row of `record_versions` and of both audit tables for that record, whatever its time, also when the record is deleted or no longer exists, a field the schema does not know by its id. The `redact` operation works the pending rows off, each in a transaction that first takes `pg_try_advisory_xact_lock_shared(hashtextextended('erp.restore:' || tenant, 0))` (not granted: stop until the next operation) and marks the row done **in that same transaction**. A replay hook `privacy.redactions` (in `REPLAY_REQUIRED`) sets every row pending inside every swap; the handler of `tenant.restore.applied` asks for the operation. An erasure is reported as done when no row with its `forId` is pending. T12I's own replay calls no registered eraser."

**Kept:** the `keep` table with person rows and record rows; `at` and `fields`; the lock; the minute, once; the same core in the swap; the rule for PDF jobs; the raised version.

**Dropped:** `stamp`, `redacted_at`, `until`; `clock_timestamp()` read last and the three rules about which clock a row gets; "not later than its person's row"; "writes no row `subject`" (it becomes "sets no `at`"); `open`, the loans' handling, the notice to admins and "done while the name still stands"; the redaction source with `pending`, `done`, cursor and the daily asking; the daily job.

**Why loans need nothing special.** An erasure is refused while a loan of the person is out. So a loan that a restore shows as out was back when the person was erased; the unit is in the yard, and the name protects nothing. Staff write the return again.

**Can "every row, whatever its time" replace `until` and the stamps?**

- `until`: yes. Lost: the old and new *values* in history and audit of the module's text fields and the ids in `fields`, for text written **after** the erasure on these records. Only at a redaction run: once shortly after the erasure (the minutes or hours in between), and again after every restore or renewed erasure (everything up to then). Who changed and when stays; the record's present values stay. It concerns orders of erased persons only. With `until` go the clock read last, the replay's clock for a row it adds, and the job's clock.
- Stamps: only together with the one list. A stamp is needed because `done` runs in another transaction and role than the redaction. When T12I marks its own row in the transaction that redacted, under the lock, no swap fits in between.

**What it would NOT guarantee**

- Text on a record that no longer hangs on the person and was never emptied (the runbook's query), and line descriptions: as today.
- Over-erasure: staff text of up to a minute when a restore point lies that close after an erasure; a record that is somebody else's at the restore point but was emptied for the person since; after a new erasure in a restored world that is then undone.
- History of an order a replay found and an undo gave back unlinked: blanked for the named fields (today's note in 4.6).
- A loan that a restore shows as out has no borrower's name.
- Bytes of files newer than the restore point whose removal had not ended; printed job sheets for seven days; `restore_stage` of a run not carried out; copies outside the record tables (sent mail, delivered webhooks, assistant conversations, a phone's local copy until it syncs). Not checked.
- Text typed after the erasure by somebody who still had the old text before them, beyond the conflict.

The rewrite needs one fresh design review. It should be short: nine points.

## 4. Stock (6.1, 6.3, 6.6; Q54.206 to Q54.208, Q54.414)

**No MUST.** With `goodsBack` gone and `left_with` permanent:

| Walk | Stock leaves |
| --- | --- |
| Taken, billed (line without product), credited in full, billed again | Once, by the taking. No mark (the posted line had no product). If the parts are given back after the credit, the line counts as not taken, is billed with its product and T16I takes it: once per real sale |
| Never taken, billed with product, credited in full, billed again | Once, by T16I for the first invoice; the second line has no product. Independent of whether T16I's job has run or its move is a draft, because `settle` does not look |
| The same, and T16I's move is a draft that a person then deletes | **Never**, by that person's act. The second bill has no product. The way out is a new line. The preview's sentence "The goods left with invoice 1043" is then untrue |
| The same, T16I off for the entity (the default, part 16 D18) | Never by an invoice, as the company chose. But the line is marked, `hold` and `take` answer `goods_left`, and the workshop that now wants to take the part properly must make a new line. The message is untrue here too |
| TWRK4 not in `main`; `work.parts` off | Once: the port reads rows, the rule for `left_with` is TWRK2's and always runs |
| Goods really came back, sold again | Receipt booked in stock, new line, taken or billed with product: once more, correctly. **The old line stays billable**: if it is not removed the customer is charged for both |
| A partial credit | Nothing moves by itself; the line stays billed. A return is booked in stock by hand |
| Only 0.00 lines, posted | Stays `closed`: a line counts as credited only with a credit line |

**Is anything now impossible?** No. Three things are harder than they should be:

- After a credit in full, the marked line can never be taken or billed with its product; the workshop replaces it. It works for an approved line too (`work.lines.reopen`, new line).
- A **taken** part that comes back after a **partial** credit cannot go through `giveBack` (`line_billed`; the line is never freed). The receipt is booked by hand in stock, not at the cost it left with, and the order's part cost stays too high. Older than this repair.
- **A mixed invoice**: lines with amounts and one line at 0.00, credited by a credit note that names only the lines with amounts. By Q54.208 ("a line … only when a posted credit line points at it") the 0.00 line is never credited, so the order is never "credited in full", its lines are never freed, and it cannot be billed again or cancelled (`line_billed`). The rule should ask for one credit line per invoice, not per line.

**Withdrawing A16-54-2 was right.** With a permanent mark it cannot stay: a taken line that kept its product would be marked at a credit, then refuse `take`, then go without product, and leave the stock never. Cost, already stated in 6.6: the revenue account of that one product, and the product on the invoice line of a taken part. Nothing in the design or the eleven specs still relies on it (searched: `A16-54-2`, `registerIssuedElsewhere`, `goodsBack`, `goods_back`; only the review file's history has them). T16I's spec never held it. The board entry must be withdrawn by the chain session.

## 5. The two needs

**A12-54-2, as it stands (line 314).** With verdict (C) it is replaced by point 9 above. If it were kept:

- *Complete?* No. "In the same transaction" does not say which: `redact_values` is `erp_ops`' (Q12.108), `tx` is the client or admin role. The lock must be in **every** transaction that calls `redact_values`, since "until 0" is a loop. `done` is outside it (E9). "Also of a deleted record" lacks "or one that no longer exists": audit rows of a record made after the restore point.
- *Buildable by a team that has not read part 54?* Yes after those three.
- *Contradiction with the design?* None found.
- *As small as it can be?* No. It carries two contracts and lets chain A choose. Ask for one. The offered list still has `until`.

**A50-54-4 (line 325).** Needed: part 50's hook handles only ids it wrote down (its design, line 137), and the replay finds orders it never erased. Part 50 already says every eraser is a core with `tx` and ids; the form by **subject** is the one addition. Add two clauses: "the core takes no lock of its own (the thin function does), and it does not throw for a subject without checklists". "Tells staff its number" in the "until then" has no channel: a hook answers nothing (`replay.ts` line 58); say "writes an audit row".

## 6. What the repairs broke elsewhere

- **TWRK1S14a tests what TWRK1S14b builds**: "an order and a comment saved in the same second, found by the daily job" stands in S14a (spec line 124); the job `work.erasures` is S14b's (line 125).
- **Q54.117 was not brought along** (spec line 48): no formulas, unknown keys, rows between the point and the person's, `too_large`; "the daily job for loans still out and for asking" is no longer all it does. 6.11 (line 503) likewise.
- TWRK1 spec line 102 still says "S14".
- "About 55 procedures" (line 386) against "about 52" in A00-54-1 (line 313). Older than this commit.
- Held: 19 tables; 146 steps (no step added or removed); no stale `goodsBack` or `goods_back_unknown`; `goods_left` is the same in 6.6 and Q54.414; `docs/DECISIONS.md` line 9675 agrees with the design; the 6.3 table has its row for `left_with`.

## 7. If (C) is taken: what may land, what waits

**May land now:** everything else, by this reading of the diff and the named sections and by the earlier readings of the rest (I did not read sections 7 to 20 again).

**Marked open:** 4.5 from "One core" on, 4.6, TWRK1S14a, TWRK1S14b, A12-54-2. The table of 4.5 (what is emptied) and the lock are not in question. A50-54-4 and the board note on the lock can go out now.

**Steps that depend on the two open steps:**

| Step | Why |
| --- | --- |
| TWRK1S19, and with it S20, S21 | KWRK15 (orders) |
| TWRK2S04 | eraser line of the estimate |
| TWRK2S05 | the PDF job reads rows of table 5404 |
| TWRK3S08b, TWRK3S12 | member eraser and its handler in the replay; KWRK15 (people) |
| TWRK7S01 to S03, S02, S12 | PDF rule; eraser line of the report, "erased and restored"; KWRK15 (reports) |
| TWRK8S03, S11 | eraser line, "erased and restored"; KWRK15 (time) |
| TWRK10S02, S08 | eraser line, "erased and restored"; KWRK15 (reminders) |
| TWRK11S03, S05 | eraser line, `loan_open`; KWRK15 (loans) |
| TWRK6S07, S11 | the register's form only (it may make the file itself); messages are `keep`, so 4.6 does not touch them |

Not dependent: TWRK1S01 to S13 and S15 to S18 (S08 needs only the name `erp.work_erase`), TWRK2S14, TWRK4, TWRK5, TWRK9.

**One decision the chain session must take with it:** every other track but TWRK6 "needs TWRK1 in `main`". Either TWRK1 may merge without S14a, S14b and KWRK15, which then come as a closing step after their review, or two open steps hold ten tracks.

## 8. SHOULD

1. 6.6, line 448: the preview and `goods_left` must not say "the goods left" (untrue with T16I off or its draft deleted). "This part was on invoice 1043 with its product; where stock follows invoices it leaves for that invoice. To take it or bill it with its product, add a new line **and remove this one**."
2. 6.3, line 418, and Q54.208: one credit line per invoice, not per line ("…and at least one posted credit line points at one of these lines").
3. Say in 6.6 that a taken part returned after a partial credit is booked in stock by hand and the order's part cost is not corrected.
4. `work.billing.skip`: the reason is a code, or lives in a field.
5. A50-54-4: the two clauses and the audit row of section 5.
6. `swap.ts`: the lock directly after the run's lock.
7. TWRK1 spec: lines 48, 102, 124 and 125 as in section 6.
8. Line 386 against 313: one number.
9. If the head text is patched after all, the smallest words are: line 237 "The replay changes no `at` of a row `subject` or `member`; it may add to `fields`." Line 241 "…not later than `at` plus one minute… A row the job writes gets the person's `at`; the person's row is not renewed." Line 236 "A record is always emptied with everything that hangs on it now." Line 210 "`computeStored` with `{ system: true }`". Line 238 "`too_large` does not apply; the job's function is entered after its lock statement; a loan without a row gets one with `open`." Line 201 "…and marks them deleted." Line 314 "in every transaction that calls `redact_values`… also of a record that no longer exists… `done` takes the same lock." Spec line 125: give the three times of the undo case. That is nine patches and a ninth reading; I do not recommend it.

## 9. Checked, and not checked

**Checked in the tree of `e4286670b`:** `packages/server-admin/src/restore/swap.ts` and `replay.ts` whole; `engine.ts` at `run_open`; `packages/db/src/tenant-tables.ts` (every kind named); `packages/db/src/write-path.ts` (events, feed, `writeEvent`); `tenant-db.ts` (limits); `packages/server/src/comments/store.ts` (writes) and `0720_comments.sql`; `packages/records/src/store/write.ts` (update), `merge.ts`, `history.ts`, `computed.ts` (`computeStored`, `writeComputed`, causes), `search.ts`, `index-entries.ts`, `index.ts` (exports); `0300_record_versions.sql`; `packages/jobs/src/enqueue.ts` (`runAt`); `packages/server/src/jobs/formula-recompute.ts`, `file-jobs.ts` (head), `print/outputs.ts`; `0700_notifications.sql`, `0721_activity.sql`; `docs/design/part-38.md` 2.9; `docs/design/part-16.md` D18; `autobuild/specs/T16I/SPEC.md` Q16.33; part 50's design on `origin/claude/part-50-design-b`, lines 129 to 137 and 232.

**Not checked:** T12I, T16C, T16I, TPREP1 as code (none is in the tree); `rt_invoice` and stock as `guard` (not in this tree); part 12's design beyond what the second reading quoted; whether offline queues are dropped after a restore (E6); whether the cause `values` recomputes a field on another record that reads a plain field; part 50's `releaseFiles` and when bytes leave the store; workflow runs, sent mail, webhook deliveries, assistant tables and the inbox as places of an order's text; the role's grants for a replay hook's statements; the board (orders 269, 285, 295); design sections 7 to 20 and the specs TWRK3, 5, 6, 8 to 11 beyond searches. Lock behaviour (no deadlock; try beside a waiting request), E2, E4, E6 and the deadlock of E9 are reasoned from the code and the text, not run. E5 and E7 are read directly from the code.
