# TWS8: review of the plan (31 December 2026)

By a fresh agent (opus, high) that did not write it, on 52b8d6aafd; the build steps' split, their order and the frozen clause hold. 15 findings, all accepted. Nothing was reproduced by running; they follow from reading the code.

| # | Weight | Where | What goes wrong | Decided |
| --- | --- | --- | --- | --- |
| 1 | MUST | S03 | `ctx.commit` records the event as done; used in part b or for an error that is to be tried again, a killed job is never retried | Parts a, b and each `error_code` before a retry use `commitChange(ctx.db, …)`; only the change that ends the work uses `ctx.commit`. Kill tests run through the real queue runner |
| 2 | MUST | S03 | `ListQuery` has no `search`; a filtered list over 25,000 leads is stopped at 2 s | The planner decides by the code: the filter alone, measured at 100,000 leads, or ids of the search index, then `getMany` and an exact comparison over all candidates. Either way a lead made a moment ago must be found, and two entries of one person at the same moment make one lead |
| 3 | MUST | S03, S04 | A lead is made for an entry discarded or erased after part b; a binding changed after b blocks for ever | `beforeWrite` locks the entry and requires the same `record_id` and `lead_command_id`; discard only while `record_id` is null, else `CONFLICT`; a changed type without a record clears the ids and starts again |
| 4 | MUST | S05 | An emptied entry stays `received` and is tried every day | Emptying ends it: `failed` with `person_erased` or `lead_gone`; part a ends quietly without answers |
| 5 | MUST | plan.json | `Verify: exit 0` in a report proves nothing about the code | A script writes the result with the tree's content hash (untracked files included, autobuild/ and docs/ left out, docs/contracts in); the gate compares it. S03's package parts go, since the whole run holds them |
| 6 | MUST | S04 | Nobody is told when the day's limit is passed by senders who solve the sum | The first request over it queues `sites.entries.tell`, which counts the day's rows |
| 7 | MUST | S04 | An accepted entry never tells the person the lead is assigned to | Only `sites.entry_new` sets `told_at`; the admins' notice is held by its `dedupeKey` with the UTC day |
| 8 | MUST | S03, S06 | Leads doubled by phone, unseen by KWS8 | The normalized number is written; both forms are looked for; the judge counts by e-mail and by phone, a planted fault for each |
| 9 | MUST | S05, S07 | The record store's own audit and history hold a new lead's fields | Message, answers and landing nowhere; name, e-mail, phone only in the lead and the record store's own copies (T12I); line in docs/DECISIONS.md |
| 10 | MUST | S03 | `sites.entries.resume` runs for ever over the same 200 and skips others | One walk by `(created_at, id)`; entries with an `error_code` whatever their age |
| 11 | SHOULD | S01a, S03, S06 | A closed or failed entry may still say `granted` | Every end without a lead: consent `denied`, visitor and landing empty; all states cleared; `closeEntry` in KWS8 |
| 12 | SHOULD | S05 | Two passes of locks can deadlock with a withdrawal | Read without lock, lock the union by id, look again |
| 13 | SHOULD | S05 | Waiting entries of a person whose lead staff typed are missed | Keys also from the record's bound e-mail and phone; T12I calls the list before it empties the record |
| 14 | SHOULD | S04 | Too much for sonnet | opus, high |
| 15 | SHOULD | S01b, S03 | Q45.807 and Q45.810 have no proof; the browser test is red from S01b on | Both proofs in S03; `sites.forms` among its `FEATURES` in S01b |
