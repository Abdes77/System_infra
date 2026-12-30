# Part 54 (workshop): independent review of the repairs, `0ebdc0cc6` to `bb6c14c09`

Read in a detached worktree of `bb6c14c09410d02a11246bd568e3c67d965ab948` (removed afterwards). Nothing in the repository was changed and nothing was run but `git` reads and text searches. "Design" is `docs/design/part-54.md`; line numbers are of `bb6c14c09`. Code facts are of that commit's tree unless a branch is named.

## Verdict

**May land after the MUSTs.** Five MUSTs: four in erasure with restore (4.5, 4.6, A12-54-2), one in stock (6.6). Each has a repair of a few sentences. M4 and M6 of the earlier reading hold; M5 holds for the first bill and fails for "credited and billed again".

The last commit's three repairs: `clock_timestamp()` holds for history and audit (checked against the code); the stamp per row holds; `left_with` does not hold (M4 below). "An open loan that comes back stays open" holds. Release of held parts under `work.orders` holds.

Erasure with restore is **not converging by patching**. Every round added a device (list of records, then the person, `redacted_at`, `until`, the clock, the stamp, `open` again) and every device brought an edge. Section 6 says what to cut. After the repair, 4.5, 4.6 and A12-54-2 need one more independent read; nothing else does.

## 1. MUST

### M1. Audit is `keep`: for an order the replay touches for the first time, audit rows between the erasure and the restore are never redacted (4.6, line 223; A12-54-2 point 3, line 291)

4.6 says: "Rows `touched` that the replay writes get the `at` of the erasure, since everything a restore brought back is older than that." True for `record_versions` and `comments` (both `restore`). Not for the audit: `audit_log` and `audit_log_v2` are `keep` (`packages/db/src/tenant-tables.ts` lines 111, 114), so they hold rows up to the moment of the restore.

Story (b), step by step: restore point P; order O unlinked from Kari at Tu (P < Tu), her text stays on O (4.5: an order no longer linked is not emptied); Kari erased at T, O not touched; a person changes O's description at Te (T < Te): the audit row holds `[old: Kari's text, new: …]`; restore to P; the replay finds O by its link, empties it and writes `touched` with `at` = T. T12I redacts only rows with `at <= T`. The audit row of Te keeps Kari's text for good, and the erasure is reported as done.

A12-54-2 point 3 states the same wrong fact to chain A: "history, audit and comments come back with it".

*Repair, 4.6:* "A row `touched` that the replay writes **for a record that had none** gets `at` = `clock_timestamp()` of the replay: the two audit tables are `keep` and hold rows up to the restore, not up to the point. A row that existed keeps its `at`." *A12-54-2 point 3:* "…because history and comments come back with it (audit is never rewound)". *TWRK1S14b:* add the case "unlinked between point and erasure, changed after the erasure, restored: 0 in audit".

### M2. A `personal` tag put on an own field between the restore point and the erasure is lost by the restore, and the replay then leaves that field (4.5, line 206; 4.2 table, line 87)

The core takes the company's own `personal` fields "from the published schema in the same transaction". Inside the swap the published schema is the restored one: `config_versions` and `config_state` are `restore` (tenant-tables.ts lines 42, 43) and `republishConfig` runs before the hooks (`swap.ts` lines 379, 385). An admin who gets an erasure request, tags a field `personal` and then erases (the ordinary sequence) is undone by a restore to before the tag: the value is back in `extra`, the tag is gone, the replay does not empty it, `pending` does not name it, history keeps it. T12I does not have this hole for the person's own record: it stores `field_ids` per erasure (`docs/design/part-12.md` line 696).

*Repair, 4.2 (5404) and 4.5:* "The rows `subject` and `member` keep `fields`: the ids of the company's own fields the core emptied, per type, added up over repeats. The core empties these and the fields the schema tags now; `pending` names both; an id the schema no longer has is skipped." *TWRK1S14b:* the case "tag set after the point".

### M3. A comment edited after the erasure and before the redaction keeps the erased person's text (A12-54-2 point 1, line 291; 4.5 lines 199, 210)

The rule is `coalesce(edited_at, created_at)` not later than `until`. An edit sets `edited_at = now()` (`packages/server/src/comments/store.ts` line 616). So a comment written before the erasure, whose author corrects one word after it, is later than `until` and is never emptied. The window is from the erasure to T12I's run; until T12I is built it has no end. (A deleted comment is no case: deletion empties body and mentions already, store.ts line 650.)

*Smallest repair:* "whose `created_at` is not later than `until`".

*Better, and a cut:* the core empties the comments itself, in its own transaction: body and mentions of every comment on a record it touches (one function in `packages/server/src/comments/`, the table is an ordinary one; no `erp_ops` is needed). Then `comments: boolean` and the comment sentence leave A12-54-2, the replay needs nothing new (comments come back, the core empties them again), and comments are gone at once instead of waiting for T12I, which today means months.

### M4. `left_with`: three ways the goods still leave the stock twice (6.6, line 425; 6.1 line 353; TWRK2 Q54.206 to Q54.208; TWRK2S09a; TWRK4S07)

1. **The mark needs a posted move at the moment of settling.** T16I issues by a job after the posting, and by setting as a **draft** that a person posts later (`autobuild/specs/T16I/SPEC.md` Q16.33, lines 38 to 48: "off, as a draft, posted"). Credit note posted before the job ran, or while the move is a draft: no mark. The move is posted later, the line is billed again with its product, T16I issues again.
2. **The mark is TWRK2's, the question is TWRK4's.** `settle` (TWRK2S09a) writes `left_with`; the check `goods_back_unknown` and `work.parts.goodsBack` are TWRK4's (Q54.206: "from TWRK4"; 6.1). `claimBilling` (Q54.207) has no rule about `left_with`. With TWRK2 in `main` and TWRK4 not yet, or wherever a check of `work.parts` does not run while that feature is off (the design never says whether it does), nothing asks and the second invoice carries the product. This is the shape of the earlier M5.
3. **"No" has nowhere to stand.** After "No" the line must go without product, so `left_with` must stay; then the next bill asks again. One column cannot say both "unknown" and "no".

Also: the table of 6.3 has no row for `left_with`, so TWRK2S09a ("every row of the table in design 6.3") has no test of what it builds; the only tests are in TWRK4S07, a step on sonnet, medium.

*Repair, 6.6, in place of "So when `settle` frees … `left_with` is emptied":* "`settle` writes the posted invoice line into `left_with` whenever it frees a line whose posted invoice line had a product; it does not look for a stock move then, because T16I issues by a job and may leave its move as a draft (Q16.33). **A line with `left_with` goes to an invoice without `productId`**: a rule of `claimBilling` (TWRK2S08), with or without TWRK4. Billing stops once with `goods_back_unknown`, TWRK2's own check, to be accepted: it names the invoice and the stock moves that have it as source, posted or draft, or says that there is none. *The goods are back in stock* (`work.billing.goodsBack({ lineId, commandId })`, feature `work.orders`, action `bill`, class a, TWRK2S09a) empties `left_with`, and the line is billed with its product again. `hold` and `take` refuse `goods_back_unknown` while it stands (TWRK4)." Add the row to the table of 6.3 and to TWRK2S09a's tests: "credited in full before T16I's job ran; with the move as a draft; TWRK4's port empty".

### M5. "Last it looks once more" does not see a swap that has not committed (4.5, line 206, last sentence; TWRK1S14b "an erasure during the swap")

Fact: the swap is one transaction of the admin role under the **shared** tenant lock every write takes (`swap.ts` line 448; `tenant-db.ts` lines 501, 1051), so an eraser runs beside it. Under read committed the eraser's new statement sees the swap's rows only after the swap committed. The last look therefore helps only when the eraser **waited** on a row the swap had deleted. An eraser that waits on nothing (the person has no live linked order, but has one in the snapshot: story (b) again), and commits after the hook has read the rows `subject` and before the swap commits, is missed by both sides: the restored orders keep text and files, nothing is pending, nothing looks again.

Condition, stated plainly: this needs a caller that holds no row of a `restore` table before the core runs. That is certain for the runbook call (the only path until T12I exists). For T12I it depends on whether its change has written the person's record before it calls the erasers; nobody asks T12I for that. The test in S14b will pass on the waiting case and prove the wrong thing.

Second fact, already true before this repair: an eraser and a swap that hold each other's rows deadlock, and PostgreSQL ends one of them. If it is the swap, the restore fails as a whole (`swap.ts` lines 465 to 468) and staff start it again. No text survives that way.

*Repair inside part 54, 4.5:* "The core's **first** statement locks the person's own record row `for update` (a member: the member's rows of `user_roles`). A swap then either waits for the eraser, and its replay sees the row `subject`, or the eraser waits for the swap and sees only restored rows." Delete the sentence "Last it looks once more…" and the words "looks once more at the end" in Q54.117. S14b: "an eraser with no live row of the person during the swap".

*Cleaner, one need to the keeper of the restore (TRST1):* the swap takes `pg_advisory_xact_lock(hashtextextended('erp.restore:' || tenant, 0))` before `lockBeforeSwap`; the core takes the shared form with `pg_try_…` and refuses `restore_running`. Then there is no overlap, no deadlock, and part 50's erasers and T12I's own get the same protection.

## 2. The stories, against the text as it stands

| Story | Text or files survive or come back? | Restore fails or rolls back? |
| --- | --- | --- |
| (a) erased, restored to before | No for orders, estimates, reports, notes, files, search, record index (the core runs again by person; all in the swap's transaction). History and comments are back until T12I's next run; the rows are pending again. **Yes** by M2 (own field tagged after the point) | Only if the core throws. Not covered: a restore to before the module's types were in the schema (S7) |
| (b) unlinked or deleted between point and erasure | Order found by its link again: emptied. A deleted order is soft-deleted and emptied at the erasure itself. **Yes** by M1 (audit rows after the erasure). Checklists of such an order: not said (S6) | No |
| (c) erasure during the swap | Waiting case: no. Non-waiting case: **yes** (M5) | Yes, by deadlock, either of the two ends (M5) |
| (c) redaction during the swap | No: the replay's new stamp makes `done` miss whichever order the two commit in (I walked three orders; the row lock and the re-check of `stamp` under read committed give the right result each time). The item is redacted by a later run, within a day at the latest | No |
| (c) `clock_timestamp()` against transaction time | Holds. `record_versions.at` and both audit `at` are `default now()`, the writer's transaction start (`0300_record_versions.sql` line 16, `1121_audit_log_v2.sql` line 9, `history.ts` line 65, `write-path.ts` line 51). A row written before the eraser got its lock is older than the clock read; one written after sees emptied fields. A transaction begun before `until` that writes afterwards has its history entry redacted although it is new text: history only, the record keeps it |
| (c) two erasures of one person; an erasure anew after a restore | No. Both renew `at` and `stamp`; text staff wrote between the two is redacted from history too, which follows from a second erasure | No |
| (c) the one-minute margin | Sound for app processes: a transaction lives at most 5 s (API) or 30 s (worker) (`tenant-db.ts` lines 76, 93), so `at` is never more than 30 s before the commit. Not sound for a tool run with `TENANT_TX_LIMIT_MS=0`, which the runbook call may be (S3). The rows the daily job finishes have **no** margin (S2) |
| (d) history | Redacted up to `until`, also of deleted records; back after a restore and pending again. Not redactable at all until T12I has built `redact_values` |
| (d) both audit tables | Never rewound (M1). Rows are ids and `[old, new]` per field; comment audits hold ids only (store.ts line 426) |
| (d) comments | M3. Deleted ones are empty already |
| (d) draft invoices | Erasure refuses `draft_open`. "A draft that came back" cannot happen: on the T15D branch `rt_invoice`, `rt_invoice_line`, `rt_invoice_tax` are `guard` as whole tables (`origin/claude/final-build-t15d:packages/db/src/tenant-tables.ts` lines 179 to 181), so a draft posted or deleted since the point refuses the whole restore (S5) |
| (d) files | Released by the core, again in the replay; the daily job repeats a release that did not end. Whether bytes are deleted inside a transaction that can still roll back is part 50's `releaseFiles`, not built, not checked |
| (d) search index, record index | Both `restore`; the core brings both in line for each record it touches, in the replay too. `syncSearchIndex` is exported; `maintainIndex` exists in `store/index-entries.ts` and is not exported from `packages/records/src/index.ts`, as TWRK1's spec says |
| (d) reporting copy | A read copy of the same database (`tenant-db.ts`, header); it follows the writes. Nothing to do. Not checked beyond that comment |

**(e) The redaction source.**

- *Closed by `done` although not redacted:* not by the source. `done` closes by stamp only. The remaining ways are T12I's own (calling `done` for an item that failed) and audit months already archived to files, which T12I names in its result.
- *Pending for ever:* yes, and it is cheap but endless: a poison item makes the daily job ask for the operation every day for ever, and the erasure is never done. And **every** item is poison if `pending(tx)` is called on T12I's `erp_ops` transaction: tenant tables are granted to `erp_client` and `erp_admin` only (`0001_schemas_and_protect.sql` lines 14, 15). The wording does not say whose transaction `tx` is (section 3).
- *Skipped by paging:* cannot be answered, because `after` has neither type nor meaning in the wording. If it is the last `stamp` and the order is by `stamp` (ids are UUID version 7, `packages/db/src/id.ts`), a row stamped anew moves to the end and is seen again; a clock that differs between processes can put it before the cursor, then it is skipped in this run and stays pending for the next. Never lost.
- *`until` as text:* it orders correctly only where it is cast to `timestamptz` in SQL. As text it does not, unless the format is fixed: PostgreSQL's own text output drops trailing zeros and follows the session's zone. The wording fixes no format and no type for `p_until`. The code has the right pattern: `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'` (`comments/store.ts` line 82).
- *Who may call `tenant_operation_request(tenant, 'redact', null)`:* by part 12's design (line 571) both app roles, from server code; no procedure hands it to a user. A tenant user reaches it only through `privacy.eraseRecord` (grant `manageMembers`, fresh sign-in). It inserts nothing while an operation of that kind is open. So no loop a user can drive; the worst case is one operation a day per company while something is pending.

**Claims about code.**

| Claim | Found |
| --- | --- |
| `packages/server/src/privacy/erasers.ts`, `registerPersonEraser`, `registerMemberEraser`, `registerRedactionSource` | None exists, in the worktree or on `origin/main`. Part 50 (TPREP1S10) or whoever is first makes the file; the design says so |
| `tenant_fn.redact_values`, `p_until` | Not in any migration. Designed in `docs/design/part-12.md` lines 447, 705 with six parameters, no `p_until`: T12I would add it |
| `platform_api.tenant_operation_request`, `null`, reason `tenant:system` | Designed only (part-12.md line 571: reason `tenant:<user id>`). `null` is T12I's to add |
| `tenant.erasures` | Designed only; `requested_by uuid not null` (line 696), which "a row T12I makes then" for a runbook erasure must satisfy |
| `swap.ts` "step 6", admin role, a throw rolls back | Exists as said: lines 385 to 387, 448, 31 |
| `replay.ts`: `registerRestoreReplay`, `REPLAY_REQUIRED` | Exists; `{ erasures: 'privacy.erasures' }` today; the context gives the point as a `Date` |
| `guards.test.ts` "lists the replay the erasures need" | Exists, line 562 |
| `record_versions` is `restore` | Yes (line 35). `comments`, `search_index`, `record_index`, `files`, `file_objects`: `restore` |
| "history, audit and comments come back" | **Wrong for audit**: `keep` |

## 3. Need A12-54-2

**Complete?** No. Missing for a team that has not read part 54: what `after` is and by what the pages are ordered; whose transaction `tx` is (see the grants above); how the lifecycle process on the staff side comes to know sources that register in `packages/server` (part 50 keeps its list on the staff side for this reason, its design line 137); the format of `until` and the type of `p_until`; what "the change after every swap" is (the swap's own transaction is in the tenant's database, the function in the platform's: it can only be a handler of `tenant.restore.applied`); which row of `tenant.erasures` when a person was erased twice.

**Contradiction with the design:** point 3, audit (M1). Point 1, comments (M3). `forId` has no type although 4.2 says an id is unique only within its type; harmless with UUIDs, but say so.

**Buildable?** Yes after the above.

**As small as it can be?** No. `comments` and its rule can go (M3). The sentence about what comes back can go. With that:

> "Beside the two erasers `packages/server/src/privacy/erasers.ts` has `registerRedactionSource({ key, pending(tx, { limit, after? }): Promise<Item[]>, done(tx, stamps: string[]): Promise<void> })`, `Item = { stamp: string; typeId: string; id: string; fieldIds: string[]; until: string; forId: string }`. `stamp` is a uuid and the cursor: `pending` answers at most `limit` items in the order of `stamp`, those after `after`. `until` is UTC as `YYYY-MM-DDTHH:MM:SS.ffffffZ`; T12I passes it on unchanged and compares it only in SQL as `timestamptz`. `tx` is a write transaction of the tenant as the client or admin role; the sources are loaded by `packages/server/src/privacy/sources.ts`, which the lifecycle process imports. (1) For each item T12I calls `redact_values(…, p_until timestamptz)` until 0: the named fields in `record_versions` and in both audit tables, also of a deleted record, only rows with `at <= p_until`. Nothing else: comments, search and the record index are the source's. (2) The `redact` operation asks every source, page after page, also when no row of `tenant.erasures` is `requested`. An item that fails is passed over, reported and stays pending. `tenant_operation_request(tenant, 'redact', null)` is allowed (reason `tenant:system`); T12I's handler of `tenant.restore.applied` calls it, and a source calls it at most once a day while it has something pending. (3) After an item's redaction answered 0, `done(tx, [stamp])`; the source closes only a row that still has that stamp. T12I keeps no list of these items. (4) As erasure id `redact_values` gets the newest row of `tenant.erasures` whose `record_id` or `user_id` is `forId`, else a row T12I makes. An erasure is reported as done only when no source has an item with its `forId`. (5) T12I's own replay calls none of the registered erasers. This replaces the answer `{ redact }` of board order 269."

**A simpler contract that does the same** (a larger change; chain A must want it): one list instead of one per module. `privacy/` has `redactLater(c, { forId, typeId, id, fieldIds, until })`, which upserts a row of one `keep` table (pending; a second call takes the union of fields and the later `until`). Whoever is first of TPREP1, TWRK1 and T12I makes table and function, as A50-54-2 already arranges for `erasers.ts`. One replay hook makes every row pending again; T12I's operation works the rows off and owns the race with the swap once, for all modules. Part 54 then drops `redacted_at`, `stamp`, the source, "who starts the redaction", the daily job's asking, and the questions of role, registration and paging above. It keeps `subject`, `member`, and `touched` only for open loans and for "no new PDF".

Not checked: the wording of board order 269 (the board is not in the repository), and what part 50's erasers were told to answer.

## 4. The other repairs

- **M4 (guard rule 3, `onDelete: block`).** Holds: 4.3 lines 151, 153; Q54.106; attack 14. Carried lines exist in TWRK3 (S03), TWRK4 (S01), TWRK7 (S01), TWRK8 (S01), TWRK11 (S02). **Missing in TWRK2**: the estimate is the sixth child type and has no line and no test.
- **M5 (a line nobody took keeps `productId`).** Holds: 6.6, Q54.207, TWRK2S08's test with the port empty and with `work.parts` off. "Credited and billed again": M4 above.
- **M6 (C54-1).** Section 7 (line 524), screen 12 (line 726), Q54.807, KWRK3 of TWRK8 and TWRK8S09's test agree: no sum per person and no planned against worked while `figures.people` is off. Two sentences of the new C54-1 are not right:
  - "The app then has no ready-made sums or comparisons per person." The plan (screen 8, line 718; `dayPlan`, 6.4) shows every planner, per person and day, planned of available minutes and "over", whatever the setting. That is planned time, not recorded time; say "of recorded time" and name the plan.
  - "That costs about three more steps to build." Low. An action needs `read` (`permissions.md` 3.11), so `approve` cannot stay an action on `work_time`. I count: the right moved and the roles changed; a store for the approver; screen 12 through procedures; `work.time.toLine` and the check `hours_not_billed` through the module store; part 57's `workTimeEntries` and `workTimeTotals`, which today "use the policy and the store in the `ctx` they are given" (5.3); the right and the export for wages; the KWRK3 cases; and an independent review, since it changes permissions (`CLAUDE.md`). Five or six steps, and a change to part 57's Q57.63.
- **The seven splits.** Each half has tests of its own, and no half needs its sister's later half, with three remarks. TWRK1S14a builds the last look, which only S14b tests (moot if M5's repair is taken). TWRK2S09a builds `left_with` without a test (M4). TWRK1S16: the block `module_panels` with `on: 'work_order'` (A54-4 answers "in TWRK1S16"), comments, history, files and "what waits" are named in neither half. Screens 2 and 13 now have two browser files each, against section 16's "one browser file per screen".
- **SHOULDs carried.** The fourteen lines of the table are in the specs. One changed in meaning: TWRK2 "Carried", S08 (spec line 128) says `claimBilling` asks for "the right `part`"; the finding was that it checks `part` (the number of the bill) against `bill_count` under its lock. Not carried at all, found by searching the design and all eleven specs for their words:
  - `done = greatest(done, seen)` for the follower `links`, which takes no lock;
  - the target that falls below an accepted amount (TWRK5);
  - the system's move from `closed` to `done` after a full credit is no finish: no `finished_at`, no `work.order.finished`, no wish for `reminders`;
  - a row of `work_follow` whose order was removed ends as done; which followers `work.orders.move` wants; what `own_costs` does when the cost of an hour is missing;
  - who repairs the system write of a multi-reference if TWRK3S03 finds that it writes no link rows; the member eraser that removes future slots must write the order's `slots` and the link rows;
  - a past slot keeps `read` and `update` until the order is closed: say that it is meant;
  - `work_people_costs` stores no currency code;
  - an admin who may change roles can show `absence_reason` to themself; a support sign-in as an approver reads reasons of absence;
  - **whether a check of a feature that is off still refuses** (it decides part of M4);
  - KWRK9 and KWRK11 cannot move the database's `now()`; attack 6 still says T15D's trigger refuses system columns on an order;
  - the eraser's SQL on typed tables departs from "Record data only through the record store": no line in `docs/DECISIONS.md`;
  - section 15, line 672, still says "S01 to S07 without T15I" while 4.2 maps `product` in S07 with T15I in `main`; A57-54-1 still has no "until then".

## 5. New, from the repairs

- Step ids that no longer exist stand in the design at lines 161 (`TWRK1S10`), 190 and 259 (`TWRK1S14`), 248, 268, 693, 706 (`TWRK1S16`), 267, 284 (`TWRK3S08`), 276 (`TWRK2S09`), 284 (`TWRK8S07`), 728 (`TWRK8S10`).
- `left_with` is a new column that names an invoice line. 4.3 lists the ids that are text and no references; it is not in the list. TFIN13's check `tools/checks/draft-sources.mjs` "fails when a column names an invoice and its table is not registered" (TWRK2 spec line 12): say whether it sees this column.
- `work.parts.goodsBack` is class `w`: the assistant may answer by itself whether goods came back. Make it `a`.
- A50-54-2 makes `erasers.ts` "in the form of part 50's 5.2"; TWRK1S14a now also needs `registerMemberEraser` and `registerRedactionSource` in it before T12I exists. Say that S14a adds them.
- "A new id at every reset" on every row `touched` of a company in one statement: say that the replay makes the stamps in SQL, or the rule "ids come from `newId()`" sends a builder to a loop of 100,000 updates inside the swap.
- Counts hold: 19 tables; migration 5451 is gone everywhere; 24 + 17 + 15 + 15 + 13 + 12 + 14 + 9 + 7 + 10 + 10 = 146 steps in the design, the catalogue and `docs/DECISIONS.md`.

## 6. SHOULD

- **S1.** A12-54-2: the gaps of section 3 (cursor, role of `tx`, registration on the staff side, format of `until`, the handler after a swap).
- **S2.** The daily job writes "`at` = now" (4.6, line 224): the same fault the last commit repaired in the core. Write `clock_timestamp()` after its statements, the record still locked. And "each row `touched` whose own `at` is later than the point" needs the same minute of margin as the rows `subject`: the job's transaction can straddle the point.
- **S3.** The core empties a person in one transaction, and a transaction ends after 5 s in an API process, 30 s in a worker. A contact who stands on some thousand orders can then never be erased. Say the bound, use `syncSearchIndexMany` and `maintainIndexMany` (they exist), test with 2,000 orders in S14a. The runbook's tool must keep its transaction under the minute of 4.6, or the margin must be the tool's limit.
- **S4.** The core does not say that it raises the record's version. Without that, a form opened before the erasure, or a change waiting in an offline queue, saves the old description back without a conflict.
- **S5.** `draft_open` in the replay, in the daily job, in KWRK15 and in TWRK1S14b ("a draft that came back", through the real swap) cannot be reached while `rt_invoice` is `guard`; the test cannot be built as written. Cut it and keep one test that the table is `guard`.
- **S6.** 4.5 gives the checklists of an order to part 50's eraser, "called for the order as subject". 4.6 does not say that the replay calls part 50's core (it needs the form with `tx`) for an order it finds for the first time; part 50's own hook knows only the ids it wrote down (its design, line 137).
- **S7.** A throw of the core rolls the restore back. Missing case in S14b: a restore to a point at which the module's types were not in the company's schema.
- **S8.** A poison item makes the source ask for the operation daily for ever. Say when an item counts as failed and stops asking.
- **S9.** C54-1: the two sentences of section 4.
- **S10.** TWRK2: the estimate's `onDelete: block` line and test; the wording "the right `part`".
- **S11.** The earlier SHOULDs not carried (section 4).
- **S12.** Section 5: stale step ids, `left_with` in 4.3 and TFIN13's check, class of `goodsBack`, who adds the two registers, stamps in SQL.
- **NOTE.** After a restore is undone, a row `touched` that the first replay wrote for an order no longer linked stays and gets that order's history redacted up to the erasure, although the order is somebody else's by then: history only. A job sheet printed in the last seven days stays as a stored output for up to seven days (`packages/server/src/print/outputs.ts`).

## 7. Is it converging, and what to cut

Outside 4.5, 4.6 and the one paragraph of 6.6: yes. Followers, the guard, billing, rights and the splits gave nothing above a SHOULD.

Erasure with restore: no. Six readings, findings in each, and this one finds four more in the newest text. The cause is the same each time: state kept in rows of a `keep` table has to be reconciled by hand with tables that are rewound, tables that are not, a schema that is rewound, and a second process (T12I) that does not exist yet. Cut, in this order:

1. **Comments out of the redaction** (M3): the core empties them. One flag, one rule and one exposure less.
2. **The last look out, a lock in** (M5): the eraser and the swap never overlap.
3. **`draft_open` out of the replay and the daily job** (S5): unreachable under the guard.
4. **One list of redactions for all modules instead of a source per module** (section 3), if chain A agrees: `redacted_at`, `stamp`, the source and the asking for the operation leave part 54.

With 1 to 3 the daily job handles loans only, the replay is "run the core by person, then make everything pending", and A12-54-2 is the shorter wording above.

## 8. Checked against code, and not checked

**Checked** (`bb6c14c09`'s tree): `packages/server-admin/src/restore/swap.ts` and `replay.ts` whole; `packages/db/src/tenant-tables.ts` (kinds of every table named); `packages/db/migrations/tenant/3810_restore_stage.sql` (the swap deletes and inserts row by row, no table lock); `0300_record_versions.sql`, `0720_comments.sql`, `1121_audit_log_v2.sql`, `0001_schemas_and_protect.sql`; `packages/db/src/tenant-db.ts` (limits, the shared lock), `write-path.ts` (audit insert), `id.ts`; `packages/records/src/store/history.ts`, `search.ts`, `index-entries.ts`, `index.ts`; `packages/server/src/comments/store.ts`; `packages/server-admin/test/restore/guards.test.ts`; `docs/design/part-12.md` 2.33, 3.1, 3.2 and `autobuild/specs/T12I/SPEC.md`; `autobuild/specs/T16I/SPEC.md`. On branches: `tenant-tables.ts` of `origin/claude/final-build-t15d`; part 50's design at `e724335c2`, lines 133 to 140.

**Not checked:** board order 269 and whether the needs are on the board; T12I, T11F (`erp_ops` and its grants, the lifecycle tick), T16C and T16I as code (none of the last three is in the tree I read); part 50's `releaseFiles` and when bytes leave the object store; whether typed tables with `rows: 'system'` write history; record merge as a way to detach an order from a person; `workflow_runs`, `webhook_deliveries`, `email_messages`, `change_log` and `notifications.text` as places of an order's text; the reporting copy beyond one comment; parts 48, 49, 52, 53, 55, 57; TWRK6, TWRK9 and TWRK10 beyond the diff; the earlier SHOULDs beyond a search for their words; every spec line outside the diff. The deadlock and the missed erasure of M5 are reasoned from the lock rules and the code read, not run.
