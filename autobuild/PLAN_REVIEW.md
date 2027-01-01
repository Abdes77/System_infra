# T12I: review of the plan (1 January 2027)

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
