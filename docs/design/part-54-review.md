# Part 54: the independent reviews of the design

Each round: a fresh reviewer that did not see the writing attacks the design, the specs and the plan and changes nothing. Every MUST and SHOULD is repaired, or one line says why not. Section and step numbers are those after the repair.

## Hand-over (kept up to date; read this first)

- **Where it stands.** Branch `claude/part-54-design-b`, documents only. The newer `main` was merged on 24 December 2026, after the last reading. **Part 54 stays held until this design is in `main`;** the chain session opens the pull request "Part 54 design: the workshop". `origin/claude/part-54-design` never lands (board order 81); nothing is taken from it.
- **Who read what.** Rounds 1 and 2: independent reviewers, all repaired. The stronger model has read three times: `0ebdc0cc6` (may land after 6 MUSTs), `bb6c14c09` (after 5 MUSTs), `e4286670b` (**verdict C: rewrite erasure with restore on one principle; the rest may land**; the whole report is `autobuild/handoff/reviews/part54-fable-review-3.md`). Between them fresh reviewers in rounds 4 and 6. Everything found is repaired or replaced.
- **The last reading on the stronger model** (of `783b55c71`): **verdict B, the principle holds and the design lands whole** after six exact word repairs, which are in (`59c81f27e`). The report is `autobuild/handoff/reviews/part54-fable-review-4.md`. Nothing more is patched. Read by nobody but their writer: the two clauses in A12-54-2 (point 7 below), A12-54-3 with its sentence in 4.5, and the notes in TWRK1's spec.
- **Needs on the board.** A12-54-2 in its new wording (one list, no choice; earlier wordings are not to be answered). A50-54-4 with two added clauses. A00-54-1 now says 61 procedures. Withdrawn: A16-54-2. Changed since first asked: A16-54-3 (names the column `given_value`), A57-54-1 (parts sold). Accepted: A12-54-1 (order 256), A48-54-10 and A48-54-11 (order 271; in `main` as section 18 of `part-48.md`). The exact words are in the design, 5.4.
- **To record on the board before TWRK1S14a is built:** the lock `erp.restore` in `packages/server-admin/src/restore/swap.ts`, which every eraser takes in its shared form. The keeper of the restore has no objection (order 313). New need A12-54-3: versions never go back in a swap; the eraser's own step up is only the fallback.
- **Owner questions** C54-1 to C54-6 are in `docs/OPEN_QUESTIONS.md`, each with a default that is built until it is answered. C54-1 was reworded in round 5.
- **Not checked by anybody:** part 52's design; the code of T16C, T16I and T12I; the object store's deletion job after a restore; the mock-ups.

### Notes for the builder (from the last reading; no rules of the design)

1. The core needs a mode (erasure, second pass, replay); the signature `erase(tx, person, also?)` does not show it.
2. "Text typed again" in the list of what is not guaranteed covers these too: text sent as a **new** order or comment from a form opened before the erasure, a creation queued on a phone, and a job that carries old text in its payload.
3. A record named in `also` that does not exist in the restored world is no error.
4. A record with a row never gets a PDF again, also when an undone restore gave its order back to another customer. Staff make a new version; one line for the runbook.
5. A50-54-4, "until then": one audit row with a number. Who writes it is open: a replay hook cannot write one within the rules today.
6. `REPLAY_REQUIRED` gets `redactions` only together with T12I's hook.
7. A12-54-2: what `forId` is, and that the operation takes a pending row `for update` before it blanks. Both are in its wording now.
8. The runbook's tool sets its transaction limit to 50 seconds and never to none: the minute rests on it.
9. Step 4 of the core does not say who calls part 50's eraser for an order at an erasure and at the second pass.
10. "The release of files once more" names no source of the file ids.
11. 6.11 says "after an erasure or a replay": a pass that calls the core queues another pass, which ends by itself.
12. For a member, "future slots" in a replay: as of when is open.

Points 1, 3, 4, 6 and 8 to 12 stand in TWRK1's spec too, under "Carried into the steps".

## Round 1 (24 December 2026, on `bc3feecf5`)

Verdict: **not ready to build as written**. 14 MUST, 9 SHOULD, 3 NOTE. All 26 were accepted.

| No. | Weight | Finding | Repair |
| --- | --- | --- | --- |
| 1 | MUST | Editing a line locks the line and then, through the guard, the order; billing locks the order first: a deadlock nobody repeats | The record store locks the owner first: new member `owner` of the typed-table registry (design 4.3, TWRK1S02, A48-54-10) |
| 2 | MUST | Posting a credit note holds the units and then asks us, who lock the order | Nothing called from an invoice's change locks an order; it only asks for the follower `billing` (4.4, 6.3, A53-54-1) |
| 3 | MUST | Lines billed the ordinary way were never freed when the invoice was credited or deleted | `settle` works from the invoices as they are, in the follower and before every billing (6.3, TWRK2) |
| 4 | MUST | Giving back a part of a taken quantity was impossible: an issue leaves at today's average, and a reversed move keeps its source key | A return is a receipt of its own at the cost the part left with (D15, 6.6, TWRK4) |
| 5 | MUST | Part lines went to the invoice as services, and lost the product's account | `supply` on every line; the loss of the account is stated on the settings page until A16-54-2 (6.3, 6.6) |
| 6 | MUST | The right to put someone on an order was judged by the slot's maker, not by who changed it last | Slots are written by one procedure that asks the caller's rights on both orders (section 7, TWRK3S03) |
| 7 | MUST | A worker who sees an order only through the plan could not see its lines | A store for one order, made only after the caller's own store read it (section 7, TWRK1S11) |
| 8 | MUST | The eraser had no way past the guard and left old text in history, audit and search | A path of its own with its own setting; history and audit asked of T12I (4.5, A12-54-2) |
| 9 | MUST | Erased staff data came back with a restore | Kind `member` in `work_erasures`, done again in the restore (4.5, 4.6, TWRK3, TWRK8) |
| 10 | MUST | The guard stopped the platform's own recompute and reference rules on closed orders | It compares only what a person can write; references are `block` (4.3, TWRK1S08) |
| 11 | MUST | Rows of features that are off filled the sweep's 500 | Only followers that are on, oldest first (4.4, TWRK1S10) |
| 12 | MUST | The functions for part 57 asked again for rights a file's store does not have | TFIG3's form; one owner of `figures.people`; `month` added (5.3) |
| 13 | MUST | `done = wanted` could swallow a wish that came meanwhile | `done` is the value seen before the run (4.4) |
| 14 | MUST | Followers did not say for whom they act, nor undo half a refusal | A table for whom, and a savepoint (4.4, A50-54-3) |
| 15 | SHOULD | The guard's codes were not turned into readable answers | Added to `GUARD_CODES` (4.3, TWRK1S02) |
| 16 | SHOULD | The month was checked for the order's company only | Also for the holding's (6.7) |
| 17 | SHOULD | *Book it today* and an entry changed by hand had no exact rule | New amount = target less the other rows; *Leave it as it is* (6.7) |
| 18 | SHOULD | Steps said to be buildable before part 48 needed its system writes | TWRK1S02 brings them if TIP2S01 has not (section 15) |
| 19 | SHOULD | It was not said with whose rights a stock move is made | System store for stock types after our own checks (6.6) |
| 20 | SHOULD | A job for every saved record of every company | Only deleted records and posted documents; measured in KWRK10 (6.11) |
| 21 | SHOULD | K1 has no time left | A00-54-1, and TWRK1 measures |
| 22 | SHOULD | An order billed early never closed | A move to `done` asks for `billing` too (6.3) |
| 23 | SHOULD | Nothing carried approved hours onto the bill | `work.time.toLine` and the warning `hours_not_billed` (6.5) |
| 24 | NOTE | `unitsJobChange` is only on the board | Said so; TWRK5S02 looks first (section 5) |
| 25 | NOTE | The answer to an estimate must run from a link's change | A core with `tx` and an actor (TWRK2, TWRK7) |
| 26 | NOTE | Browser time per track is not measured | Each track's measuring step measures it; no figure is promised |

Looked at beside the findings, asked for by the chain session: what is caught up when a feature comes back after months, and what is not (table in 4.4); a restore while a feature is off (section 13, KWRK11); the list of replays in `guards.test.ts` (TWRK1S14).

Not looked at in this round, by the reviewer's own word: the mock-ups and the wording of the screens; parts 52 and 55 in their own designs; the scripts that measure; the code of T12I; the classes of part 46; every line of `docs/REQUIREMENTS.md` section 24; TWRK6 and TWRK9 in depth; an invoice credited in part and billed again through TFIN9; fractions; units on consignment on a customer's order.

## Round 2 (24 December 2026, on `afd8e8f85`, a second fresh reviewer)

Verdict: **not ready to build as written**. 10 MUST, 11 SHOULD, 8 NOTE. Of the 26 repairs of round 1 it confirmed 16 (three of them with a remark), found 6 good in part and 4 not solved (4, 10, 17, 19). All 29 findings were accepted.

| No. | Weight | Finding | Repair |
| --- | --- | --- | --- |
| 1 | MUST | The follower that ends links held the order and waited for the link, while a customer's answer does the opposite | `links` runs with `lock: 'none'`; making a link locks no order (4.4, 6.2, TWRK7S07, S09) |
| 2 | MUST | A missing checklist rolled back what part 50 had written down to finish the step later | It counts as done, with a note, no rollback (6.7, TWRK5S04) |
| 3 | MUST | `block` on every reference stopped the deletion of a draft invoice | Each reference is listed; invoice, invoice line, estimate and origin are plain ids (4.3, TWRK1S01, S08) |
| 4 | MUST | TWRK1 could not publish types that point at types of later tracks | `product` and `rate` are optional and mapped by TWRK2 (4.2, TWRK2S01, S07) |
| 5 | MUST | A receipt has only a price per unit in whole cents, so an exact share cannot be booked | A value on the receipt's line: A16-54-3, migration 5442 (6.6, TWRK4S06) |
| 6 | MUST | The customer was billed for parts that came back | `part_quantity_differs` must be accepted, or put right with one button (6.6, TWRK4S07) |
| 7 | MUST | *Leave it as it is* booked the whole cost again | An accepted row is never changed again; the difference is a new row (6.7, TWRK5S03) |
| 8 | MUST | Parts picked by a mechanic had no price and no cost | Written by the module's own stores; `part_cost` is a system column (4.2, 6.6, TWRK4S02) |
| 9 | MUST | The guard could not tell a recompute from a person's change in `extra` | The store marks its own recompute with `erp.computed_write` (4.3, TWRK1S02, S08) |
| 10 | MUST | The one limited store forbade reading invoices and moving stock | Three limited stores, reviewed once (section 20, TWRK1S03) |
| 11 | SHOULD | 500 rows an hour are too few after months | The sweep goes on until a page is not full, with `skip locked` (4.4) |
| 12 | SHOULD | `stopped` could swallow a wish | Same condition as for `done` (4.4) |
| 13 | SHOULD | `settle`: jump to `done` from work, two reads of a moved draft, several credit notes | Only from `closed`; one statement; posted credit notes added up (6.3, TWRK2S09) |
| 14 | SHOULD | TWRK2 and TWRK8 use each other and neither says so | `defineBillingCheck`, and whoever comes second connects (TWRK2, TWRK8) |
| 15 | SHOULD | Hours covered by a fixed price could be billed again | Fixed-price lines count with their planned minutes; rounding stated (6.5, TWRK8) |
| 16 | SHOULD | The feed's subject was not valid | `{ subject: 'messages', userId }` (TWRK6) |
| 17 | SHOULD | A unit kept by a job stayed held when lending was switched off | The release asks no feature (TWRK11S01) |
| 18 | SHOULD | Nothing could remove a system row | `removeSystemRows` (A48-54-10, TWRK1S02) |
| 19 | SHOULD | A changed reminder rule needed a job per saved record | The daily job compares the rule's version (TWRK10S03) |
| 20 | SHOULD | Admins saw why somebody is ill | Tag `absence_reason`, hidden from the admins' role (section 7, TWRK3) |
| 21 | SHOULD | "When the feature came back" is known nowhere | `due_on` before today is never sent to a customer (4.4, TWRK10) |
| 22 | NOTE | Steps of retry without a counter; a change without an event | The queue's own repeats, then the sweep; event `work.followed` (4.4) |
| 23 | NOTE | A new wish made an old cost look new | `wanted_at` is that of the oldest open wish (4.4) |
| 24 | NOTE | A count that finds less than is held could not be posted | Counts and adjustments pass (A16-54-1, TWRK4S04) |
| 25 | NOTE | Ticks did not work offline from the order's page | The page uses the ordinary procedures wherever the person's own rights reach (section 7) |
| 26 | NOTE | `settle` had no row for `not_billed` | Added (6.3) |
| 27 | NOTE | Tag of the estimate's file; a reader of readings | Tag `price` (TWRK2); A48-54-11 |
| 28 | NOTE | Tracks of parts 49, 53 and 57 are not in the catalogue yet | Said in section 15; TWRK2 waits until part 53's list is in `main` |
| 29 | NOTE | TWRK6 carried rules about files it does not own | A sentence in its spec |

**What no reviewer saw in rounds 1 and 2:** part 52's own design (reserving a unit, signatures, `mayContact` are taken from its needs table only); part 49 and part 55 beyond their references to this part; the mock-ups; whether the measuring scripts can fill 1,000,000 orders and 5,000,000 lines in the time given; T12I's code; the classes of part 46; webhooks and workflows as readers of the new topics; TWRK9 against TIP7's real interface; what part 48 answers for a consigned unit on a customer's order (asked in A48-54-11). The repairs of round 2 themselves were read by no independent reviewer. Nothing was run but `pnpm check`: there is no code yet.

## Round 3: the reading on the stronger model (24 December 2026, on `0ebdc0cc6`)

Verdict: **may land after 6 MUSTs**. The repairs of round 2 in followers, links, settling, cost entries and the three stores hold. All six are repaired.

| No. | Finding | Repair |
| --- | --- | --- |
| M1 | An erasure remembered only the records it had touched; an order unlinked or deleted between the restore point and the erasure came back with its text | It remembers the person and looks again; deleted rows too (4.5, 4.6, TWRK1S14a, b) |
| M2 | The replay does not run as `erp_migrator`; the guard would have refused it and rolled the restore back | The core sets and empties `erp.work_erase` itself; tested through the real swap (4.5, TWRK1S14b) |
| M3 | History returns with a restore and nothing redacted it again; comments and draft invoices were forgotten | `redacted_at` per record, emptied by the replay; T12I asks for what is open, comments included; `draft_open` (4.5, 4.6, A12-54-2) |
| M4 | The guard named tables of five later tracks | It reads `bill_count` and `holding` of the order only; every child type has `order` with `onDelete: block` (4.3) |
| M5 | Part lines nobody took lost their product and never left the stock | They keep it; only a line with a taken row goes without (6.6, Q54.207) |
| M6 | C54-1 promised more than the rights allow | C54-1 and section 7 say what an approver can still see; screen 12 shows no sum and no comparison while the setting is off; the stricter way is offered with its cost |

## Carried into the briefs

Each stands under "Carried into the steps" in the spec of its track, and the named step does and tests it.

| Point | Where |
| --- | --- |
| A procedure that calls `fillPart` | `work.parts.choose`: 6.1, TWRK4S02 |
| A feature that is off does not stop ordinary editing | 6.12, TWRK1S09 |
| `today` and `accept` only where they belong | 6.1, TWRK1S10b, TWRK5S03 |
| `claimBilling` asks again for the right, every refusal and `part` under its lock | TWRK2S08 |
| The type list of the store `stock` may be corrected under the same review | section 20, TWRK1S03, TWRK4S05 |
| Support sign-in is refused by `messages.*`, as a named test | TWRK6S03 |
| A company's own condition on lines stays in the store for one order | section 7, TWRK1S11 |
| `work_stations` is `keep` | 4, 4.6, TWRK8S06 |
| Release of held parts by staff while the feature is off | 6.12, TWRK4S03 |
| The link asks for `work.estimates` | TWRK7S07 |
| Tests against T16I, T16L and T17S, which are no needs | TWRK2S08, TWRK4S05, S06 |
| A57-54-1 names TWRK4; A16-54-3 names the column | 5.4 |
| Steps too large | split into a and b: TWRK1S10, S14, S16; TWRK2S09; TWRK3S08; TWRK8S07, S10 |
| KWRK2: how it is filled, and as whom it is measured | 13, TWRK1S19 |

`docs/design/part-54-STATE.md` was a working note of an earlier stage and was removed on purpose; no document of the branch mentions it as existing.

## Round 4: one fresh reviewer on the repairs of round 3 (24 December 2026, on `ad7954a8d`)

Verdict: **may not land yet**. 4 MUST, 9 SHOULD, 6 NOTE. M2 and M4 hold; M1, M3, M5 and M6 held in part. All 19 are repaired.

| No. | Weight | Finding | Repair |
| --- | --- | --- | --- |
| 1 | MUST | Redaction had no end in time and would have destroyed what was written after an erasure | `until` (4.5, A12-54-2) |
| 2 | MUST | What the daily job finished later was undone by the next restore | It writes its own row with its own time, and the replay does that record alone (4.6) |
| 3 | MUST | Nothing started the redaction after a restore | The job and T12I ask for the operation (4.6, A12-54-2) |
| 4 | MUST | A part taken after the draft was made left the stock twice | A line on an invoice can no longer be held, taken or given back (6.6, TWRK4S07) |
| 5 | SHOULD | Old text stayed in the record index, and the order was lost in search | Both are brought in line by the core (4.5) |
| 6 | SHOULD | `done` could close a newer erasure | It carries `forId` and `until` (A12-54-2) |
| 7 | SHOULD | Erasing twice was not described | Rows renewed (4.5) |
| 8 | SHOULD | The sweep would have made a new PDF of an erased estimate | Never where a row `touched` stands (4.6) |
| 9 | SHOULD | An erasure during a swap could do nothing and count as done | It looks once more at the end (4.5) |
| 10 | SHOULD | Notes of slots and time, and own fields, were missing | Added (4.5) |
| 11 | SHOULD | C54-1 was still not true in one sentence | Reworded: general totals can add up what an approver may see |
| 12 | SHOULD | Old wording of M5 in four places | Corrected |
| 13 | SHOULD | A held part billed untaken blocked the posting | `parts_held` stops the bill (6.6) |
| 14 to 19 | NOTE | Type in the key; T12I's replay calls no eraser; an item that fails; the erasure's id and field ids; comments have no files; `holding` in the list of columns | In 4.1, 4.2 and A12-54-2 |

Not looked at in this round: the designs of parts 48, 49 and 55 beyond a search; T16C's and T16I's code; the object store's deletion job after a restore; notices, e-mails, webhook deliveries and printed output as places of personal text; TWRK6, 9 and 10 beyond their changed lines.

### The same reviewer again, on `9c30c0a3a`

Eight of the 13 repairs solved, five in part. Verdict: **may not land yet**, 3 MUST, 2 SHOULD, 2 NOTE, all narrow and all repaired. **These last repairs were read by nobody but their writer.**

| No. | Weight | Finding | Repair |
| --- | --- | --- | --- |
| A | MUST | Text saved while the eraser waited for the order was later than its `at` and stayed in history | `clock_timestamp()` after the last look (4.5) |
| B | MUST | A redaction during a restore closed rows whose old text had just come back | A `stamp`, new at every write and reset; `done` closes by stamp (4.2, 4.6, A12-54-2) |
| C | MUST | A part billed untaken, credited and billed again left the stock twice | `left_with`, and the question whether the goods came back (6.6, TWRK2S09a, TWRK4S07) |
| D | SHOULD | "Emptied by itself" would have emptied a loan that is out again | It gets `open` again (4.6) |
| E | SHOULD | With a feature off, held parts and a deleted draft had no way out | `.release` belongs to `work.orders`; `settle` runs first (6.6, 6.12) |
| | NOTE | The wrong question when all parts came back; `parts_held` missing in Q54.206 | Corrected |

## Round 5: the narrow reading on the stronger model (24 December 2026, `0ebdc0cc6..bb6c14c09`)

Verdict: **may land after 5 MUSTs**, four in erasure with restore and one in stock. Six readings had each found something in erasure with restore, so the chain session ruled a **cut** instead of another patch. Sections 4.5 and 4.6 are written anew.

| Point | What was done |
| --- | --- |
| Cut 1, comments (and M3: a comment written before and edited after an erasure) | The core empties them itself; they are out of A12-54-2 |
| Cut 2, the last look (M5: a swap that has not committed) | Gone. One lock that erasure and swap both take; `restore_running`; one line in `swap.ts` |
| Cut 3, `draft_open` in the replay | Gone: `rt_invoice` is `guard`. The refusal of an erasure stays |
| Cut 4, A12-54-2 | The shorter form, with the still simpler way offered to chain A |
| M1, audit is never rewound | A row `touched` that the replay writes newly has the time of the replay |
| M2, a field tagged `personal` after the point | `fields` on the rows `subject` and `member` |
| M4, goods leave twice in three ways | `left_with` whenever a posted invoice line had the product; TWRK2 owns the question and `work.billing.goodsBack` |
| S2, S3, S4, S6, S7 | The job's time; the size of one erasure (`too_large`); the version is raised; part 50's checklists (A50-54-4, new); no error for a type or field that is missing |
| S9 | C54-1 names the plan; the stricter way costs five or six steps |
| S10, S11, S12 | In the design at the place and in the named step's spec ("Carried into the steps") |

Different from the wording that was given: the replay enters the core after its lock statement (a try beside a second waiting swap would be refused); every loan's row is opened again and the daily job's function run at once, so no times are compared; T12I counts no failures: an item that fails is tried once a day and reported each time, because a count would need the list it is told not to keep.

## Round 6: one fresh reviewer on the cut (24 December 2026, the text of `a2cc0e719`)

Verdict: **may not land yet**. 8 MUST, 4 SHOULD, 2 NOTE. The lock, the stamps, the claims about existing code and the ordinary way through stock hold; no deadlock was found, also with two swaps. All are repaired, where possible by removing something.

| No. | Finding | Repair |
| --- | --- | --- |
| M1 | An order linked to the person only after the restore point came back with its text and was not found | The replay also empties records touched between the point and the person's row (4.6) |
| M2 | A replay that renewed the person's row would, when undone, have emptied text written later | It writes no row `subject` or `member` |
| M3 | A company's own formula that repeats the title kept it | Formulas are calculated again; their ids are redacted (4.5) |
| M4 | The value of an own field removed from the schema stayed, and could come back | Unknown keys are removed too; the rule "skipped" is gone |
| M5 | The PDF job could store the old text after the erasure | It stores only at the version it read and without a row `touched` (6.11) |
| M6 | An order with only lines at 0.00 counted as credited in full without a credit note | At least one credit line must exist (6.3) |
| M7 | *The goods are back* before T16I's move was posted: the stock left twice | `goodsBack` and its question are removed; the mark stays for good (6.6) |
| M8 | With A16-54-2 a taken line would leave the stock never, or without being taken | A16-54-2 is withdrawn |
| S1, S3 | Text saved in the very second of the erasure | The daily job looks for it. The reviewer's lock on the person's record would not help: a saved order does not lock its customer |
| S2 | Lines: own fields and comments | Added (4.5) |
| S4 | Redaction and swap could wait for each other's rows | T12I takes the shared lock (A12-54-2, point 1) |
| Notes | `restore_stage` of a run never carried out; an erasure reported as done while a loan is out | Said in 4.6 |

Not checked: part 50's text, T15Q, T16C and T16I code, workflow runs, assistant tables, inbox and webhook copies, role grants for the replay, the two time limits. Three of the eight MUSTs (M1, M2, M4) are in erasure with restore proper, so the ruling in the hand-over is close.

## Round 7: the third reading on the stronger model, and the rewrite (24 December 2026, `e4286670b`)

Verdict: **(C)**. On the ordinary paths the text held, but three of the eight repairs of round 6 collided with each other or with their own test, text survived on three narrow paths, a formula could roll a restore back, and four terms were undefined. The replay was a set of devices and no rule. So 4.5 (from "The principle" on) and 4.6 are written anew on the report's nine points.

| Gone | What takes its place |
| --- | --- |
| `stamp`, `redacted_at`, the source with `pending` and `done`, the daily asking | One list for all modules in `privacy/`, marked done in the transaction that blanks (A12-54-2) |
| `until`, the clock read last, three rules about clocks | Every row of the named fields is blanked, whatever its time; the price stands in "What this does not guarantee" |
| `open`, all handling of loans | Nothing: an erasure is refused while a loan is out, so one that a restore shows as out was already back |
| The daily job | A second pass two minutes later |
| "Not later than its person's row", "writes no row `subject`" | A replay changes no `at` |

Also from the report: an order always goes with everything that hangs on it; comments are marked deleted; formulas are calculated as the system; no `record.updated`; the lock directly after the run's own; `credited in full` asks for one credit line per invoice; the words about goods on an earlier invoice; a taken part after a partial credit; the reason of `work.billing.skip` is a code; 61 procedures counted. **Added by the writer:** the second pass takes only what was last written not later than `at` plus one minute, else a late job would empty new text.

### The fresh reviewer on the rewrite (the text of `073369464`)

Verdict: **the principle holds; it may not land yet**. 6 MUST, each breaking a sentence and not the principle, none needing a new mark, clock or job; 7 SHOULD, 1 NOTE. All are repaired; **these repairs were read by nobody but their writer.**

| No. | Finding | Repair |
| --- | --- | --- |
| M1 | What the second pass emptied came back when a restore point lay between the two | A row has the time of the pass that emptied it; the replay takes every person **and every record** later than the point |
| M2 | A record changed again before the second pass was missed | The pass goes by creation, not by the last change |
| M3 | A text formula calculated by a job, or on a deleted record, kept the title | The stored value of every text formula is removed |
| M4 | The record index keeps entries of fields it no longer knows | All index and search rows of these records are deleted and written anew |
| M5 | A checklist came back at the second restore to the same point | Part 50's core is called for every order emptied |
| M6 | Runs of workflows were missing in the limits | Named, with their periods |
| S1 to S7, NOTE | The schema through `tx`; deleted children; every type; unique keys; deleted orders in search; present text after an undone restore; tests; a swap at its time limit | In 4.5, 4.6, TWRK1S14a and S14b |

It found no deadlock and no order of commits that breaks the lock, and confirmed the refusal of open forms, the audit story and the step up of versions. Not checked by it: parts 15, 16, 48 and 50, T15D's tables, the member rows in detail, speed.
