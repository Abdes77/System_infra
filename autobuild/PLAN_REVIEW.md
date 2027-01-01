# T12I: review of the plan (1 January 2027)

**State: two rounds, 52 findings, all accepted and written into the plan. The repairs of the second round were checked by the planner alone; the reader of CONDITIONS.md (after T12H) and the reviews of S04, S05 and S05b read them fresh.**

Two fresh agents (Opus, high) that did not write it read the plan at 1e7f119760 against main and T12H's branch: one for erasure, restore, members and export (E), one for the chain, redaction, retention and the plan's mechanics (C). Nothing was run; the findings follow from the code. 36 findings, all accepted.

| # | Weight | What went wrong | Decided |
| --- | --- | --- | --- |
| E1 | MUST | The role of a swap may not write the record index: every restore to before an erasure would fail | `index: 'later'`; the job after the restore brings it in line; hooks tried as the real roles |
| E2 | MUST | A workspace moved to the split tables keeps the old copy, which nobody may change | `drop_legacy_copy` (S05); fixtures moved by the real engine |
| E3 | MUST | A restore would empty what was written after an erasure, and other modules' records | Only erasures later than the restore point less an hour, only rows T12I wrote |
| E4 | MUST | Erasures in state `failed` were left out of the replay | All states are replayed |
| E5 | MUST | Bookings have no relation to the person | `find`: by holds, e-mail and phone |
| E6 | MUST | Deleted conversations, messages and notes were not found | Looked up by the field's value, deleted rows included |
| E7 | MUST | Values of fields removed from a type stayed | Always removed and put on the list |
| E8 | MUST | `search_keys` was emptied before it was needed and had no name | Kept until the look after 24 hours; the hook collects it again; no hashes |
| E9 | MUST | The job after a restore had no owner for its second part | S05b and S08b |
| E10 | SHOULD | Places could not be registered from packages/server | `@erp/server/privacy/restore`; a missing one refuses |
| E11, E12 | SHOULD | Rights on records in the bin, on named twins and on linked free text | `mayErase`; one answer; numbers without names |
| E13 | SHOULD | Erasing the losing side of a merge left the kept lead | Refused with `merged` |
| E14 | SHOULD | An erasure started workflows and webhooks | `erased: true` is skipped; no event in a swap |
| E15 | SHOULD | Earlier addresses were not searched | Keys from the history too |
| E16, E17, E18 | SHOULD | Tests in the wrong package; rights not named; small errors | Corrected |
| C1, C9 | MUST | Protected files a step must change; gates that pass without the step's tests | Files listed singly; `test -f` for each new test |
| C2, C3 | MUST | False alarms after a second redaction and before the chain's next run | `redaction_id`; `redactionPending` |
| C4 | MUST | A row with false marks of a redaction was called good, against the text | Checked against the list and the erasure; the limit is written down; a sixth planted kind |
| C5 | MUST | `missing` was false for closed workspaces, late rows and the first run | Only after a full look; `notReady`; `notRead` |
| C6 | MUST | One search through the whole log for each record | One walk for all pending rows |
| C7 | MUST | A right on a table made under a higher number breaks new databases | Number above the table's, asked of the chain session |
| C8 | MUST | The weekly run did not fit 5,000 workspaces | A share of every tick, only what is new, everything every 90 days |
| C10, C11 | SHOULD | Months removed early; one wrong anchor blocked the rest; a stopped anchor job went unseen | Rules in design 10 and 2 |
| C12, C13, C14, C15, C16 | SHOULD | JSON null; the waiting deletion; tests that list exports; rights; the first state row | Corrected |
| C17 | SHOULD | Shared files of S04 and S12 not named | Named |
| C18 | SHOULD | S05 too large | S05 and S05b; S08 was split too, into S08 and S08b |

## Second round, on 2024e354b1

The same two agents checked the repairs. Most hold as they are; 16 new points, 10 of them MUST, all accepted:

| What the repairs had brought in | Decided |
| --- | --- |
| One row of the list works on an audit row in two walks, and the chain could not record it | `walk_id` in `audit_redactions`, the chain and the hash |
| A swap between two slices of a walk left the old history with the row `done` | `redactions_reopen` empties `walk_id` |
| The walk's place could not be one id, and its caller could skip a part | The function keeps its place in `redaction_walks` |
| A stopped extending job looked healthy | Reason `behind`; `notReady` for 14 days warns |
| Three cases of false alarm; the archive and the verifier starving each other; texts | Design 10 |
| Late slices were not seen by the hook's time | Also the last work of an erasure counts |
| Stored formulas of other records kept a name after a restore | `formula.values.changed` after the swap |
| The function for the old copy stood where the client role may call nothing; only one direction | A schema it may use; the tables not in use, whichever they are |
| `writer` did not fit one row for each record | Part of the key; `other` without it |
| Later looks emptied what the person did after the erasure | Only what was there, plus ten minutes |
| Two erasures of one person blocked a restore | Only the newest is opened again |
| Keys replaced or used against another person; removed fields on other records; `merged` against twins; exports | Design 3, 4, 5; S08, S09, S11 |
