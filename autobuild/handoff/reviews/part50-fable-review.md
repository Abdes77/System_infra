# Part 50 design: third independent review (Fable), 24 December 2026

Reviewed: `origin/claude/part-50-design-b` at `2010ea729` (13 files), against part 48 at `d412a6926` (`docs/design/part-48.md`, sections 2, 3, 4, 10, 11 to 17) and `main` as fetched. Nothing was run, nothing was changed. "D" = `docs/design/part-50.md`, "P48" = part 48's design, "S<n>" = `autobuild/specs/TPREP<n>/SPEC.md`.

**Verdict: may land after the MUSTs** (three, each a sentence or two of text). List of what was not checked at the end.

---

## 1. The 23 repairs of round two

All 23 are really in the text, and design, specs and catalog name the same things. No stale name is left (`work_done_*`, `set_unit_state`, `registerFillRight`, `checklist_erasures`, `auth_member_by_user`, `replay(c)`: 0 hits). Code claims checked on `main`: `0250_records_storage_state.sql` line 88 lets `erp_migrator` through; `tenant_fn.restore_swap` is `security definer`; `registerRestoreReplay` exists (`packages/server-admin/src/restore/replay.ts:119`, hook gets `(tx, { runId, tenantId, at })`); `platform_api.auth_member_list(uuid, uuid, int, int)` exists; `authDb`, `accessFor` exist; `sendTenantMail` keeps no body; the tag `personal` exists.

| Round-two point | In the text | Consistent | Defect found now |
| --- | --- | --- | --- |
| M1 triggers and restore | D 4; S1 Q50.102, S02 test | yes | none |
| M2 erased partners, contacts after restore | D 4 (5007, hook); S1 S09, S5 S02, S7 S01 | yes | R2-1, R2-2 below |
| M3 stored report | D 4; S1 Q50.111, Q50.121 | yes | none |
| M4, M5, S12, S13, S14 table of sources | D 5.1; S2 Q50.207, Q50.228, S05, S06 | yes (spec refers to the table) | R2-3, R2-4, R2-5, M-A |
| M6, S15 `unit_state_before`, closing | D 5.2, 5012; S2 Q50.213, Q50.216, S16 | mostly | R2-6, R2-7, R2-8, R2-9 |
| M7, M8 costs | D 6.5; S5 Q50.509, S08 | yes | R2-10, R2-11, R2-12 |
| S9, S10, S22 bundle rule, file holder, membership | D 5.1, 6.4; S1 Q50.105, Q50.107; S2 Q50.210; S4 Q50.407, Q50.408 | yes | none |
| S11 a step's checklist | D 5.1; S1 Q50.122; S2 Q50.228 | yes | R2-4 |
| S16 price after a crash | D 6.5; S5 Q50.506 | yes | **M-B** |
| S17, S18 link locks, reopened step | D 6.4, 6.6; S4 Q50.420; S7 Q50.708 | yes | R2-13 (wording) |
| S19 to S21, S23 | D 17, 5.1, 6.6; S5 Q50.503; S2 Q50.205; S1 Q50.104 | yes | S23 stands in D 6.6 only, no spec line or test; P-1 |

### What the repairs broke or left open

**R2-1 SHOULD. D 4, "The register of erasers"; table 5007.** The replay after a restore works by the ids written at erasure time. A place or partner that held the person's address *at the restore point* but no longer at erasure time (contact changed in between) has no row in `preparation_erasures` and comes back with the address. Smallest repair: `preparation_erasures` also keeps kind `address` with a keyed hash of each erased address; the hook runs the two matchers of `transports` and `partners` again for them.

**R2-2 SHOULD. D 4, same paragraph.** Three things a builder cannot tell: (a) "The removal after 30 days takes the same things. It writes the id into `preparation_erasures`": if "It" includes the 30-day removal, a restore to before the record's deletion brings the record back and the hook removes its checklists again; say the 30-day removal writes no row, and that the hook queues `checklists.subject_gone` again for checklists without a live subject (else they stay for ever after a restore to between deletion and removal). (b) The hook must live in `packages/server-admin` (the registry is there, `packages/server` cannot import it) and gets only `tx`, while `eraseChecklists` takes `c`; no track's "Owns" has that path, and the kinds `place` and `partner` need a handler each that S5 S02 and S7 S01 add; say so. (c) Add `preparation_erasures: 'preparation.erasures'` to `REPLAY_REQUIRED` (`replay.ts:89`, today only `erasures`), so a restore is refused when the hook is not loaded instead of bringing erased data back.

**R2-3 SHOULD. D 5.1, table of rows.** "every line of it is a test" (Q50.207), but the table does not say: which states count as "finished already" (`to_approve`, `done`, `set_aside`?); which of rows 3 and 4 wins for a used source on a finished step (`already_finished` or `same_source`); what `finishStep` and `reopenStep` answer on a card that is closed or cancelled. One sentence each.

**R2-4 SHOULD. D 5.1 bullet "Photos that came through a link…": "when a step's checklist was erased, the step starts a new one"; Q50.228 the same.** Nothing says what makes it happen: there is no event for an erasure (5.1 lists `completed`, `reopened`, `locked`) and `registerChecklistHolder` has `mayFill` and `holds` only. If the erasure calls into the card, the order is checklist then card, the reverse of a link's `/run` and of `processes.work_done` (card, then checklist). Smallest repair: event `checklist.erased { id }` raised by `eraseChecklists`, handled by `processes.work_done` under the card's lock; a finished step keeps its state and shows "checklist erased".

**R2-5 SHOULD. D 5.1, 6.1 `checklists.reopen`.** A finished (or approved) step's checklist can be reopened and changed by anyone with change on the subject; nothing listens to `checklist.reopened`, so the step stays done with a draft checklist. "Finishing a step that has a checklist needs that checklist complete" then holds only at the moment of finishing. Smallest repair: `holds` of `registerChecklistHolder` also refuses `.reopen` while its step is finished (`belongs_to_step`; reopen the step first).

**R2-6 SHOULD. D 5.2, table, rows 1 and 3, against P48 10.2.** Row 1 keeps "the state before", row 3 acts only "From `in_preparation`". `moveUnitState` answers `{ moved, reason }` and no reading function of P48 10.2 gives a job a unit's state; `unitsJobCtx(tx, why)` is described for those reading functions only (P48 D16). Calling blindly is wrong (a unit moved by hand to `received` would be set `ready`: `received` to `ready` is an allowed move). Say how the job reads `state` under the lock (through `unitsJobCtx(...).store`, if part 48 allows that use), or ask it as A48-50-9: "`moveUnitState` also answers `from`".

**R2-7 SHOULD. D 5.2: "When the unit becomes `ready` … it is emptied everywhere" with "`ready_at` is emptied when a card is no longer ready".** A card becomes ready (unit `ready`, column emptied), a step is reopened (unit `in_preparation`, `unit_state_before` = `ready`), the card is cancelled: the unit goes back to `ready` although the work was reopened as not done and the unit was `received` before the card. Smallest repair: the state before is taken once per card, at its first move, and kept until the card ends; a later unready does not overwrite it.

**R2-8 SHOULD. D 5.2 against S2 Q50.206.** Q50.206: "`applyStep`, under a lock on the run, is the only writer of steps and runs". 5.2 lets `processes.unit_state` read cards "without locking them" and then write `unit_state_before` on one or several, and `processes.unit_left` end several. Say: these writes take the runs' locks after the unit's, in ascending id, and do not raise `version` (else a person's action meets a conflict). Without the order two jobs on one unit with two cards can block each other.

**R2-9 SHOULD. D 5.2, table of part 48's answers, row A48-50-1: "`arrival` and `return` with a card that is still open keep that card".** For `return` this contradicts the paragraph "When a unit leaves" below it, 6.3 ("but for a `return`"), D25 and Q50.212 ("older cards of the unit are ended first"). Strike "and `return`".

**R2-10 SHOULD. D 6.5 "`holdingId`: the own or consigned holding that covers that day, else the one open now (none: nothing is booked…)" against P48 D21** ("on a day after or between them, the one before, also when a customer holds the unit by then (a late bill of the sale that is over, never a cost of the buyer's)"). With part 50's rule a transport to the buyer, collected after the holder changed, finds the buyer's holding or none: the cost is refused (`not_ours`) or not booked, and the sale's margin is too high. Q50.514 ("its cost goes to the unit with its date") expects part 48's rule. Use part 48's rule to choose the holding, then ask about the month for that holding.

**R2-11 SHOULD. D 6.5 "First the month".** (a) Not said whether one closed item stops the whole order or only that item. (b) It is a dead end: "nothing is taken back and nothing booked" and nothing queues the job again when the period is opened, and no screen offers a way out; a cancelled transport then keeps its full cost on the unit for ever. Say what a booker can do (for example *Book the difference today*: one `addUnitCost` with today's date, which P48 D21 allows while today's period is open), or that the job is queued again by a change of the period.

**R2-12 SHOULD. D 6.5 "One entry that stands has the right amount: it is the one".** Only the amount is compared. A changed currency with the same number, or a changed "who pays" (`legalEntityId`), leaves the old entry; and a change of the legal entity is not among the causes of the job in 6.6. Compare amount, currency and legal entity; add the legal entity to the causes.

**R2-13 NOTE.** S7 Q50.717 says "the task closes" for one unit that leaves while "other units of the task go on"; 6.6 closes a task only when all its cards ended. S2 Q50.216 lists a deleted subject under "closed"; D 5.2 says it "counts as cancelled". The sentence of round one that `source` "is an identity and is never read, so its `typeId` may be … a module's own word" was dropped from 5.1 in the rewrite, while 5.1 still declares `Subject` as "a record"; put it back (TWRK5 and TLST2 read it). D 21 still says of permissions 5.2 "a card holds ids": `unit_state_before` is now a copy of a field of the unit on the card; add "read by our job only, never answered to anyone" (also needed for a reader from whom `state` is hidden).

---

## 2. MUSTs

**M-A MUST. S2 Q50.208: "one started earlier from the same template on the same subject, and not locked, is taken instead".** A checklist is locked only by a module's report, so a completed arrival check of last year is "not locked". A unit that returns (D25 makes it a new card on purpose), or a second card after a cancelled one, opens its required inspection step, takes the old complete checklist, and the step can be finished at once: the required check is passed without anybody looking (against D7 and acceptance 2 of TPREP2). Smallest repair: an earlier checklist is taken only if no step of any card has it and, for a unit, it was started after the unit last came in; a draft may always be taken.

**M-B MUST. D 6.5, "The highest price": "…and whenever `state` brings another price … If the price is above it all the same, the job cancels that booking at once"; S5 Q50.506 "from `book`, `find` or `state`".** `state` is asked every 30 minutes until delivery. A surcharge reported after collection would make a job cancel a transport that is on the road, by itself, with a fee; and "if the carrier refuses to cancel, the order is `booked`" would set a collected order back. Smallest repair: the cancellation by itself only while the order is `asked` or `booked` and not collected; later a higher price is written, marked, and the person is told (`transport.attention`), nothing is cancelled.

**M-C MUST. D 4 "When a subject is removed" and "When a person must be forgotten"; tables 5012 to 5016.** Cards are offered on `customer` and `person` (8.1) and for "a new employee" (5.2), and steps hold notes and files (`process_step_files`, photos and PDFs, also from a partner). There is no eraser for them (lines are `checklists`, `transports`, `partners`), `processes.subject_gone` only ends cards, and no procedure removes a step's file. So documents of a person stay for ever after the record is deleted and after the person is erased, and come back with a restore. Smallest repair: a line `processes` in `privacy/erasers.ts` and the same 30-day removal as checklists (run, steps, sources, stage times, files released, id into `preparation_erasures` with kind `run`), in TPREP2S09; C50-2 then names cards too.

---

## 3. Fit to part 48: mismatches

Everything else named was found in part 48 with the same name, signature and meaning: `unit.received { unitId, classKey, orgUnitId, how }` (10.2, D27); `unit.state.changed { unitId, from, to }`; `moveUnitState` and its six reasons; `moveUnitToBranch`; `addUnitReading` (`key` optional); `addUnitCost` (kind `transport`, `Money`, `legalEntityId`, `date`, `holdingId?`, `source`, `key`); `reverseUnitCost(c, { costId, key })`; `lockUnits(tx, ids)` and the order own row, identifiers, units; `unitHoldings`, `unitCostEntries`, `unitsJobCtx(tx, why)`; "work a customer pays for is never passed to `addUnitCost`" (D21); `defineWord`, `defineSection(key, module, schema, neutral)`, `packSection`, `packSections`, pack at most 1 MB, D11; `registerRecordPanel`, `module_panels`, the places `unit`, `customer`, `person`, `purchase`, `work_order`; rank 30; TIP2, TIP3, TIP8, TIP14 and their needs (part 50 names no TIP step number, so none can be wrong; P48 11.2 would allow TPREP2S18/S19 from TIP8S09/S10 on). Migrations 5000 to 5099 clash with nothing: `main` ends at tenant 4630 and platform 3800, part 48 reserves 4800 to 4899, parts 49, 54, 57, 58 their own hundreds.

| # | Part 50 | Part 48 | Difference | Grade |
| --- | --- | --- | --- | --- |
| F-1 | D 5.2 row A48-50-2: "`branch`, `class`, `title`, `identifier`, `holding`, `state` are ordinary, filterable fields" | 10.1 A48-50-2: "`branch`, `class`, `title`, `identifier` are ordinary, filterable, searchable fields"; 3.2: `holding`, `state` written by "system" | `holding` (filterable by A48-55-3) and `state` are system columns and not in that answer | NOTE |
| F-2 | D 5.2 rows 1 and 3 need the state before and now | 10.2: `moveUnitState` answers `{ moved, reason }`; no reader gives a job the state | R2-6 | SHOULD |
| F-3 | D 6.5 holding "else the one open now" | D21 "the one before, also when a customer holds the unit by then" | R2-10 | SHOULD |
| F-4 | D 5.2 names `not_arrived`, `on_hold`, `not_ours` as answers to its moves | 3.2, D23: `not_arrived` only for `delivered`; `on_hold` and `not_ours` only for `for_sale`, `reserved`, `sold`, `delivered` | harmless; Q50.227's case (`expected`) is `not_allowed` | NOTE |
| F-5 | D 8.1 `tables: ["process_runs"]`, and "A company without the module still has … cards" | D2: a rollback is refused when a table the module names has one row | a company that had any card before the module can never go back behind its install | NOTE |
| F-6 | D 2 and 5.2 read part 48 from `docs/design/part-48.md`; catalog needs `TIP8`, `TIP14` | not in `main`: `main`'s `part-48.json` has TIP1 to TIP7 only | harmless for `coord.mjs` (an unknown need blocks); land after part 48's design | NOTE |

**The three asked additions.**
- **A48-50-6 SHOULD.** "Until then" covers the state only ("the person who started the card or made the order … when that person has left, the state is not written"). Not said: whose rights `checklists.readings` takes (a checklist has neither card nor order), which card's starter when two cards move the unit, and what `transports.cost` and the branch move of `transports.arrived` do when the maker has left (a cost silently not booked). P48 17 says its text now changes only by the tracks that build it, so this column is likely what gets built: write it for all four jobs.
- **A48-50-7 NOTE.** Say that the port takes any refusal that is no known reason (also a thrown one) as "could not be marked as ready" and does not retry; else the job fails for ever. Row 3 of 5.2 with `unit_state_before` = `ready` can meet the same refusal and leave the unit `in_preparation` with no open card.
- **A48-50-8 NOTE.** D 5.2 and S3 Q50.309 say what is built without it; S5 Q50.511 does not ("key `transports.core` in `features`, table `transport_orders` in `tables`; A48-50-8"): add "if the answer is no, only the page".

---

## 4. Project rules and permissions

Found in order: primary keys, `tenant_fn.protect`, `getTenantDb`, `commitChange`, `newId()` (it is Web Crypto, so the device may call it), minor units with one currency per order, UTC, JSON only, additive migrations, feature keys all new and off, no staff code outside the staff packages, catalogs, logical directions, a step per screen (16 of 16). The link: 32 random bytes, SHA-256 only, looked up in the host's company only, expiry and ending checked at every request and again under the lock, one action and one stored subject, strict `output`, no cookie, counters per address and per link; e-mail rows keep no body, so the token is stored nowhere.

**P-1 SHOULD. S7 Q50.702.** A partner may be shown fields "never … with the tag `personal` or `unit_cost`". The built-in tags are `personal`, `financial`, `secret` (`packages/records/src/contract.ts:213`); a text field tagged `secret` (a key safe code) or `financial` may go to an outsider. Refuse every field that carries any tag.

**P-2 SHOULD. D 6.1 `transports.places.list`: "any member".** Places hold `contact_name`, `contact_phone`, `contact_email` and addresses, often a buyer's home. Any member, also one whose role hides customers and contacts, lists them all. Give `.list` to bookers, or leave the contact out for others.

**P-3 SHOULD. D 6.1.** No procedure gives the files of a step (photos; "PDF only … offered as a download to staff"), although D 4 says such files are "reached only through our own procedures"; none removes one. A builder must invent a read path to files, which is a permission surface. Name it (`processes.steps.fileLinks`: subject readable, file of this step, `clean`, 60 seconds), with class and K2 case.

**P-4 NOTE.** A booker is "a member of the groups named … or a holder of `customize`" (D 6.1) but "empty: holders of `customize`" (S5 Q50.503). `startChecklist` with a known `id` and another subject or template must not answer `repeated` (say `not_found`). A link's `/run` takes 64 kB (D 6.4, stage 1) while `saveChecklistAnswers` allows 256 kB; a partner's checklist autosave every 2 seconds counts against `maxUses`. The "mark that lives for the transaction" is a setting the app's role can set, so acceptance 4 of TPREP1 ("also not in the database by the app's role") holds against mistakes, not against that role. `.setPhotoAside` after the lock is not decided (the trigger refuses a change of a photo row). `checklists.erase` by hand lets a holder of `manageMembers` destroy a locked, signed report before T12I can ask about a duty to keep it: say that the legal question is T12I's and that the erasers run after it.

---

## 5. Correctness, further

**C-1 SHOULD. D 14 "Taking a key away hides, never deletes" and "Jobs ask before each piece of work".** Not said what open cards and orders do while a key or the stop is off. `transports.follow` "plans itself in the change it writes": skipped once, it never runs again and a booked order stays `booked`. `processes.step_due`, `.idle`, `.close_ready` that fall due while off are lost. `processes.unit_left` skipped leaves cards open with `left_at` empty; after switching on, such a card drives the state of a unit in its next stay and blocks a new card (`already_running`). KPREP12 promises "everything back after switching on". Smallest repair: jobs that plan themselves go on planning while they skip the work; switching on queues `processes.unit_state` and `processes.unit_left` for units with open cards.

**C-2 SHOULD. S7 Q50.706, D 12.** "Send by itself" makes one task, one link and one e-mail per opened step. A company that sends 25 units a day to one polisher meets "20 a day per address" and, in time, "Open links 1,000"; neither case says who is told or when it is tried again (S7 S05 tests "21st mail" without a stated result). Say: the step shows "not sent: today's limit", it is sent the next day, and the responsible person gets `process.step`; or one task per partner and day.

**C-3 SHOULD. D 6.5 "A unit on which another entry of kind `transport` stands gets a line".** Part 49 writes an expected `transport` entry for every purchase (D 5.4), so the line would stand on every bought unit; count real entries only. Until A49-2 the warning stands on the order, not where the bill is booked; and part 54's outside-work costs are only asked in D 20, with no "if otherwise".

**C-4 NOTE.** After a restore `transports.cost` is replayed but not the finishing of steps: a delivered order (kept) faces a step that is open again. S2 Q50.212 stops a whole rule when `runs_as` cannot read one unit (a role limited to one branch and a rule for all branches). `partners.send` has no key that makes one task per step and opening. A task's link lives until its end date also when all its steps are done.

---

## 6. The plan

**PL-1 SHOULD. S2 S15 "`ports.ts` with its stand-in"; D 5.3 A54-1; S5 Q50.503.** `ports.ts` is made in TPREP2S15, but `applyStep` must call `openJobForStep` when a step with a job template opens (S04 or S06), and TPREP5S03, which may start before TPREP2, asks `stepsOn` "through `ports.ts`": the path does not exist when those steps start, and two tracks would make the same file. Also `openJobForStep` and `workTemplateId` stand in no requirement or step of any spec. Make `ports.ts` in TPREP2S04 with a requirement for A54-1, and give TPREP5 its own seam for `stepsOn`.

**PL-2 SHOULD. Steps too large for one session.** TPREP2S18 (section schema, seven words, the purpose, content of three packs in two languages, the pack as a source of checklists and processes, and the proposed rules in the settings screen): cut into schema and words; packs; sources and the screen. TPREP2S20 (five KPIs, one of them a database with 5,000 companies and 200,000 units, the stop, K1, K2): cut in two. TPREP1S09 spans two packages, a job, the erasure, the register and the restore hook.

**PL-3 NOTE.** TPREP6 delivers `checklists.offline` that "cannot be used by anybody" until TUI24 steps 4 to 6 (D 9); the catalog does not say so. Either a need on TUI24, or a line in the track's name, so that nobody switches the key on. TPREP4 waits for TWS18, which is not built and needs TWS7; TWRK7, TSHO4 and TRNT3 wait behind it. TPREP5S10 is listed as early, but *Order a transport* on a step lives in `process_card` (TPREP2S12). The sentence of Q50.417 on the networks' settings page has no step. Every spec repeats "Neighbours … only through `packages/server/src/processes/ports.ts`", also TPREP1, TPREP4 and TPREP6, which never have that file.

---

## 7. The owner's questions

- **C50-2** is partly a question of law (how long evidence must or may be kept), not only the owner's wish, and it leaves out cards and their files (M-C). The default is safe once M-C is in.
- **C50-1** and **C50-4** are the owner's to answer. Their defaults are safe together only because nothing that cannot be taken back follows a partner's "done" (the unit becomes `ready`, never `for_sale`; a listing draft is never published). Worth one sentence in the question.
- **C50-3**: a business question; the default is safe.
- Not asked, decided in the design: D17 (a link works from outside a company's own networks). It is recorded in `docs/DECISIONS.md`; it could be a company's setting later. No question is needed for the build.

---

## Not checked

- Nothing was run: no `pnpm verify`, `pnpm check` or test; the review changed no tracked file. (A git worktree was added at `/tmp/claude-0/s/270679771557/scratchpad/p50-review`.)
- The text of round two's 23 findings is not in the repository; each was checked against its line in `part-50-review.md` and the diff `bebacb8c9..2010ea729`.
- Round one's 32 repairs, except where round two touched them.
- The designs of parts 49, 51, 54, 55, 56, 57 (only what part 50 says about them); part 12 (T12I) and part 21 beyond the lines quoted; TWS18 beyond the existence of `countDoor` and `safePicture` in its spec.
- Whether part 48's `unitsJobCtx` gives a store a neighbour may use (R2-6 depends on it); the grant of `auth_member_list` to the portal's database role beyond the function and its use in `main`.
- Law on erasure and retention; a real carrier's system; real phones; the mock-ups in `autobuild/designs/vanyre/`; order 61 of the board.
- TPREP3 and TPREP6 were read once for consistency, not attacked.
