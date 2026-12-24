# Part 50: the independent review of 24 December 2026, and what was changed

The reviewer did not see the design being made. They read the design, the seven specs, part 48's text at `d412a6926`, the neighbours' designs and the code of `main` at `3dc414200`; they ran nothing. Verdict: **build it after repairs** (16 musts, 16 shoulds). All 32 are repaired; the main code claims behind the musts were checked again before.

| # | Found | Repaired in (design, specs) |
| --- | --- | --- |
| M1 | A link's route could not use `countRequest`, `principalOf` and the token functions: the portal's bundle test forbids `auth/` | 6.4 `memberAccess`, `portal/tokens.ts`, `countDoor`; TPREP4S03 |
| M2 | The browser would refuse uploads from a link; `files.attachments` was named nowhere | 6.4, 14, 8.2 screen 1; TPREP1 Q50.123; `docs/HUMAN_TODO.md` 12.TPREP4-1 |
| M3 | A job reported done while the checklist was missing lost its step for good; reopened and finished again it moved nothing | D9, D31, 5.1; TPREP2 Q50.207, Q50.228 |
| M4 | One delivery finished every transport step of a unit | 6.5; TPREP5 Q50.503, Q50.510 |
| M5 | Old answers stood in the audit log, readable without the right to the unit and beyond erasure | D32, table 5006; TPREP1 Q50.105, Q50.118 |
| M6 | A locked checklist survived the erasure of a person | 4: the whole checklist goes; TPREP1 Q50.121 |
| M7 | A partner could never finish a step with a checklist | 5.1 `saveChecklistAnswers`; TPREP7 Q50.704 |
| M8 | Starting offline had no id, no repeat and no version | 5.1 `TemplateRef`, 9; TPREP1 Q50.104, TPREP6 Q50.604, Q50.605 |
| M9 | A unit could stay "in preparation" for ever | 5.2, the table; TPREP2S16, KPREP3 |
| M10 | A booking above the confirmed price could not be prevented; money is reviewed on the stronger model | 6.5 `highestPrice`, `price`; TPREP5 Q50.506, S06, S13 |
| M11 | The module's first version named a table and keys that did not exist yet | 8.1, A48-50-8; TPREP2 Q50.223 |
| M12 | Members of a group that owns a step could not fill in its checklist | 5.1 `registerChecklistHolder`; TPREP2 Q50.208 |
| M13 | Transport orders had no room for the copied address, no rule for the entity, and lost a cost after a restore | table 5041, 6.5; TPREP5 Q50.502, Q50.503, Q50.509 |
| M14 | TPREP4 could bring half of the rule for files outside a record | TPREP4 needs TPREP1 |
| M15 | A partner's action and a cancelled card took locks in opposite order | 6.4 "Locks", job `partners.close`; TPREP4 Q50.420, TPREP7 Q50.708 |
| M16 | A partner's name and address stood in versions that never change | table 5060 `process_partners`, 4.2; TPREP7 Q50.701, Q50.716 |
| S17, S18 | Who calls the erasure; what a restore brings back | 4: register of erasers, asked of T12I in 20; a table of what was erased (its present form: the second look, M2) |
| S19 | A unit that returns could keep its old card | 5.2, `left_at`; TPREP2S15 |
| S20 | Files from a link were swept after 24 hours; states that may be taken | 6.4; TPREP1 Q50.107, TPREP4 Q50.408 |
| S21 | A link's limits were too small for a partner's task | 5.1 `maxUses`, 12; TPREP7 Q50.718 |
| S22 | "Send by itself" lacked fields, language, message | 4.2; TPREP7 Q50.706 |
| S23 | A refused offline checklist lost typed answers | 8.2 screen 14, 9; TPREP6 Q50.607 |
| S24 | A draft with a link's photo could be removed | 5.1; TPREP1 Q50.122 |
| S25, S27 | Cards of deleted records had no job; steps open before planning were never late | 6.6; TPREP2S09, Q50.229, TPREP3 Q50.302 |
| S26, S29 | A stopped rule and a reached limit told nobody | 6.3, 6.6 `process.rule_stopped`, 12 |
| S28 | A template of the industry could not be named in a start | 5.1 `TemplateRef`, 6.1 |
| S30 | Two sentences on "not applicable" disagreed | TPREP1 Q50.120 |
| S31 | Steps too large | TPREP2 22 steps, TPREP5S03 and S04 cut anew |
| S32 | An early start named too little | 17; TPREP5 |

Found by the designer after the review: a late transport price could move the margin of a sale that is closed. It is booked on a holding that is over only while the month is open, as part 48 (D21) does for costs by hand (6.5; TPREP5 Q50.509).

Not checked by the reviewer: nothing was run; the build report itself is not in the repository (`docs/research/dealership/inventory.md` was used); parts 51, 52, 53, 56 and 57 only where they name part 50; law on erasure; a carrier's real system; real phones.

## The second look (24 December 2026), by another reviewer who saw neither the making nor the first review

Verdict: **build it after repairs**: none of the 32 repairs was only claimed; 8 musts and 15 shoulds, most of them gaps in the repairs. All are repaired. The third reading below looked at the repairs of this round.

| # | Found | Repaired in |
| --- | --- | --- |
| M1 | The triggers would stop every restore and the deletion of a company | 4; TPREP1 Q50.102, S02 |
| M2 | Erased partners and contacts came back with a restore | 4, table 5007 `preparation_erasures`, hook `preparation.erasures`; TPREP1S09, TPREP5S02, TPREP7S01 |
| M3 | The stored report survived the erasure | 4; TPREP1 Q50.111, Q50.121 |
| M4, M5, S12, S13, S14 | Reports of work that waited: three ways to lose one, one to finish a reopened step, unclear cases with a person or a second source between | 5.1, the table of rows; TPREP2 Q50.207, Q50.228, S05, S06 |
| M6, S15 | A cancelled card moved a ready unit to "received"; closing | 5.2 `unit_state_before`; TPREP2 Q50.213, Q50.216, S16 |
| M7, M8 | Costs: taken back in a closed month; doubled or missing after a restore | 6.5; TPREP5 Q50.509, S08 |
| S9, S10, S22 | The bundle rule from the first track on; who holds a link's file; the right function for membership | 5.1, 6.4; TPREP1 Q50.105, Q50.107, TPREP2 Q50.210, TPREP4 Q50.407, Q50.408 |
| S11 | A step could lose its checklist | 5.1; TPREP1 Q50.122, TPREP2 Q50.228 |
| S16 | The price after a crash | 6.5; TPREP5 Q50.506 |
| S17, S18 | Locks of ending a link; a reopened step after the link had ended | 6.4, 6.6; TPREP4 Q50.420, TPREP7 Q50.708 |
| S19, S20, S21, S23 | Early start of TPREP5; `TemplateRef` for processes; archived templates offline; transports of a deleted record | 17, 5.1, 6.6; TPREP5 Q50.503, TPREP2 Q50.205, TPREP1 Q50.104 |

## The third reading (24 December 2026), on the stronger model

By the chain session, on `2010ea729`. Verdict: **may land after the musts**: all 23 repairs of the second look are in design, specs and catalog. 3 musts and the shoulds below; none is refused, two are repaired in another way than proposed. The step numbers in the two tables above are those of that day; since then TPREP1S09 is S09 and S10, TPREP2S10 to S17 are S11 to S18, S18 is S19 to S21, S19 is S22, S20 is S23 and S24.

| # | Found | Repaired in |
| --- | --- | --- |
| M-A | A returning unit's card took the completed check of an earlier visit | 5.1 "Which checklist a step takes", `checklists_from`, unique `checklist_id`; TPREP2 Q50.203, Q50.205, Q50.208, S04, S06 |
| M-B | A higher price on the road cancelled the transport | 6.5 "The highest price"; TPREP5 Q50.506, S06 |
| M-C | Cards of a person, with notes and files, stayed for ever | 4; 6.6; TPREP2 Q50.233, S10; C50-2 |
| R2-1 | An address that stood only at the restore point came back | 4, kind `address` with a keyed hash, matched after the swap in the company's worker; TPREP1 Q50.124, TPREP5 Q50.502, TPREP7 Q50.716 |
| R2-2 | Removal for age, where the hook lives, who loads it | 4 "After a restore"; TPREP1S10. Jobs after a restore are queued by a handler of `tenant.restore.applied`, not by the hook: `packages/server-admin` raises that event already |
| R2-3 | Which states are finished, which line wins, a card that has ended | 5.1, the table, `card_ended`; TPREP2S05 |
| R2-4 | Nothing started a new checklist after an erasure | 5.1, `checklist.erased`; 6.6; TPREP2 Q50.228 |
| R2-5 | The checklist of a finished step could be changed | 5.1 `holds`, `belongs_to_step`; TPREP1 Q50.109, TPREP2S06 |
| R2-6 | No function gives the job the unit's state | 5.2, new request A48-50-9 with what holds until then |
| R2-7 | Ready, a step reopened, cancelled: "ready" | 5.2, the state before is taken once per card; TPREP2S17 |
| R2-8 | Two writers of a card | 5.2, Q50.206. Another way: only `unit_state_before` is written beside `applyStep`; the ends made by `processes.unit_left` go through `applyStep` and raise `version`, since people see them |
| R2-9 | `return` "keeps that card" | 5.2, struck |
| R2-10 | Another rule for the holding than part 48's | 6.5 "Which holding"; TPREP5 Q50.509, Q50.514 |
| R2-11 | One closed unit stopped all, with no way out | 6.5 "Then the month", "The way out"; `transports.bookDifference`; TPREP5 Q50.519 |
| R2-12 | Currency and legal entity were not compared | 6.5, 6.6 |
| R2-13 | Four small ones | TPREP7 Q50.717; TPREP2 Q50.216; 5.1 `source`; 5.2 and 21 |
| P-1 | Tagged fields for partners | TPREP7 Q50.702: any tag |
| P-2 | Private addresses for any member | 6.1: bookers only; others see a branch's name or the town |
| P-3 | Nobody could read or remove a step's file | 6.1; TPREP2 Q50.232 |
| P-4 | Six notes | 6.1 (booker); 5.1 (`not_found`; photos set aside until the lock); 6.4 and 8.2 screen 16 (parts of 64 kB, saves of the partner's page); TPREP1 acceptance 4; 4 (erasing a signed report, T12I) |
| C-1 | Work that fell due while a feature was off was lost | 14, `putOff`: due work waits. Another way: nothing has to notice the switch, for there is no event for it; KPREP12 |
| C-2 | E-mails over the limit vanished | 6.6; TPREP7 Q50.706 |
| C-3 | The expected transport of a purchase raised the warning | 6.5; 5.3 A49-2, A54-5 |
| C-4 | Four notes | 4 and 6.6 (steps after a restore); 6.3 and Q50.212 (one unit does not stop a rule); 5061 `made_for`; 6.6 and Q50.708 (a finished task's link) |
| F-1, F-4, F-5 | Part 48 quoted too widely; a card for ever forbade a rollback | 5.2; TPREP2 Q50.227; 8.1 `tables: []` |
| A48-50-6, -7, -8 | What holds until part 48 answers | 5.2, for all four jobs; TPREP5 Q50.511 |
| PL-1 | `ports.ts` came too late, A54-1 stood in no spec | 5.2, 17; TPREP2 Q50.231, S04, S09; `transports/ports.ts` in TPREP5S03 |
| PL-2 | Three steps too large | TPREP1S09 and S10; TPREP2S19 to S21; S23 and S24: 97 steps |
| PL-3 | Four notes | 17 and the name of TPREP6; TPREP5S11 (*Order a transport* on a step); TPREP4S08; the rule on neighbours in each spec |
| Owner | C50-2 names cards and the law; C50-1 and C50-4 say why their defaults are safe | `docs/OPEN_QUESTIONS.md` |

### The repairs of the third reading, read by a fresh reviewer

Verdict: **build it after repairs**: 9 musts and 9 shoulds, all in the repairs of the third reading. All are repaired, one in another way (F-M8). These last repairs were checked by the designer against text and code and by `pnpm check`; no further reviewer has read them.

| # | Found | Repaired in |
| --- | --- | --- |
| F-M1, F-S1 | The restore hook needed a key that the staff side must never have; it also emptied what was entered later | 4 "After a restore"; TPREP1 Q50.124, S10; TPREP5 Q50.502; TPREP7 Q50.716 |
| F-M2 | The event of a restore does not name the restore point | 4: `at` in `swap.ts`, TPREP1S10 |
| F-M3 | A restore sets waiting jobs aside: following and booking stopped for ever | 4, the list of the handler; TPREP2 Q50.229, TPREP5 Q50.506, Q50.507 |
| F-M4 | A price above the confirmed one, found while `unclear`, was kept | 6.5; TPREP5 Q50.506 |
| F-M5 | "Right" failed for a first price after the close, a cancellation, another holding | 6.5 "What stands is right"; TPREP5 Q50.509, S08 |
| F-M6, F-S3 | A bill that took over left differences; `taken_over` stuck after a restore | 6.5 "Taken over"; 6.6 |
| F-M7 | The runner drops jobs of a feature that is off; waiting jobs without end | 14; TPREP1 Q50.125, TPREP2 Q50.229 |
| F-M8 | A booking put off was made days later | 6.5 "Booking", `asked_at`. The order becomes `unclear` and the person decides, not `draft`: a call may have reached the carrier (D19) |
| F-M9 | A half-filled checklist of an earlier visit was taken | 5.1; TPREP2 Q50.208, S06 |
| F-S2 | *Book the difference* booked an amount nobody saw | 6.1, 6.5; TPREP5 Q50.519 |
| F-S4 | `processes.unit_left` that ran late ended nothing | 5.2, 6.6; TPREP2 Q50.213, S17 |
| F-S5 | `holds` on a card that has ended | 5.1; TPREP2 Q50.208 |
| F-S6 | *Write it now* and *Try again* had no procedure | 6.1, 5.2; TPREP2 Q50.213, TPREP5 Q50.519 |
| F-S7 | Two deliveries worked off in any order | 6.5 "Delivered"; TPREP5 Q50.510, S09 |
| F-S8, F-S9 | Steps that needed something of a later step | TPREP1 "Needs"; TPREP2S05, S10; TPREP5S03; TPREP7S06 and "Early starts" |

### The fourth reading, by the chain

Verdict: **may land after two musts**, both in section 14. The ruling was a cut, not another patch: only jobs whose loss leaves a state wrong wait, carried by the runner's own `again`, for 30 days.

| # | Found | Repaired in |
| --- | --- | --- |
| N-1 | A job put off never ended, and cards, notices and e-mails were made months later | 14, the table: `processes.intake`, the notices, `partners.send` and `transports.book` end; the rest at most 30 days; KPREP12 with 40 days |
| N-2 | Each wait wrote a new event, which a restore sets aside | 14: the same event through `{ again }`; 4: one line for every job that waits, from the state that is there, with a test that compares the lists; TPREP1S09, S10 |
| Asked | Does an event kept open for days raise the queue's lag? | No: its pointer is deleted when it is sent, and the waiting job's time lies ahead. **But a job queued for a later time does**, already in `main`: 14, last paragraph; TPREP1S09 |
| S-1 | Work done after the restore point was taken back and never done again | 4, the table (`unit_state`, `unit_left`, `readings` and the others) |
| S-2 | `taken_over` stuck after a restore to between booking and bill | 6.5 "Taken over"; TPREP5S08 |
| S-3 | The work after a restore had no bound | 4: pages of 500; `cost_at`, `arrived_at` |
| S-4, S-8 | Due and idle work before TPREP3; jobs of TPREP4 and TPREP7 without `core` | 6.6; Q50.229, Q50.412, Q50.706 |
| S-5 | Collected and a surcharge in one answer | 6.5; TPREP5S06 |
| S-6 | Two bookings at once | 6.5 "Booking": `book_tried_at`; KPREP10 |
| S-7 | The address matcher ran over kept copies | 4; Q50.502 |
| S-9 | A restored step named a checklist that was gone | 4: the core writes `checklist.erased`; TPREP2S10 |
| Notes | Eight | 6.1 (booker: one of the two); TPREP2 "Needs"; 6.6; 6.5 (`assertPeriodOpen` through the port; a difference in a closed month); 4 "Known limits"; 5.2 (a second card cancelled gives back what the person set); 5.1 (a unit back on the same day) |
| Own | `transports.arrived` that ran days late would have moved a unit back that a person had moved meanwhile | 6.5 "Delivered": after a day the branch is not moved, *Write it now* |
| Others | Chain A: the test that compares `REPLAY_REQUIRED`; part 54: the code `order_reopened`, and who makes the two shared files | TPREP1S10, Q50.124; 5.1 |

### After the cut, read by a fresh reviewer

Verdict: the mechanism is sound, not ready before repairs: 4 musts and 6 shoulds. All are repaired as proposed or as said here. The designer checked these last repairs against text and code; no further reviewer has.

| # | Found | Repaired in |
| --- | --- | --- |
| G-M1 | `unit_left` ended too early, and `unit_state` could overtake it: a returned unit stood in `ready` or `in_preparation` without a card | 14 "Waiting"; 4, the table; 5.2: `unit_left` queues `unit_state`, which gives the state back; a return is worked off by whichever job comes first; TPREP2S17 |
| G-M2 | A delivery learned late moved a unit back | 6.5 "Delivered": the earlier of the two times |
| G-M3 | *Write it now* for the branch did nothing after a day | 6.5, 6.1: `byHand` |
| G-M4 | A restore wrote over a state set by hand | 4, the table: only where the card moved later than `state_since`; 5.2: *Write it now* whenever the two differ |
| G-S1, G-S2 | Following ended for good after 30 days, or ran twice after a restore | 6.5 "State": `follow_at`; `transports.retry` |
| G-S3 | `taken_over` was missed after a restore | 4: `cost_at` also for `cost_state` |
| G-S4 | The next page did not know the restore point | 4; TPREP1 Q50.124 |
| G-S5 | `ctx.commit` would end a job of two changes after the first | 6.5 "Booking"; TPREP5 Q50.506, S09 |
| G-S6 | A `close_ready` queued anew ended at once | 14: the later of the two times |
| Notes | The filter of `stats()`; which steps are open; wording of TPREP2S09; the key of following | 14, 4, 6.5; TPREP2S09. Known limit: readings completed more than 31 days before the second of two restores are written by hand |

### Carried into the briefs (fifth reading)

Verdict of the fifth reading, by the chain: **may land as it is**, no must. Eight points stand in the test column of the step that builds them, marked "carried in".

| # | Point | Step |
| --- | --- | --- |
| C-1 | A card with `left_at` gives the unit's state back only when no card without `left_at` is open; else the column is only emptied (also a half sentence in 5.2) | TPREP2S17 |
| C-2 | Every run of `processes.unit_state` ignores cards started before the day of `received_on` | TPREP2S17 |
| C-3 | After a restore `state_since` is compared with the time of the start, cancelling, readiness or reopening itself, not with `moved_at` (also in the table of section 4) | TPREP2S10, TPREP2S17 |
| C-4 | Every change that queues `transports.follow` also writes `follow_at` | TPREP5S07 |
| C-5 | `rebuildPointers` after a restore starts a waiting event again from n = 0: the runs are counted; `docs/ARCHITECTURE.md` says that one waiting event keeps its day's part of the outbox for up to 30 days | TPREP1S09 |
| C-6 | `stats()` touches the readiness of every chain: the step begins from the function as board orders 268 and 270 repaired it, says so, and records a further change as a board order first | TPREP1S09 |
| C-7 | The runbook's line on a restore: a branch is not moved by itself, *Write it now* | TPREP5S09 |
| C-8 | A card started before `received_on` is marked as from an earlier visit | TPREP2S17 |
