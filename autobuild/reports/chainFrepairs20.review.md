# Independent Claude review: repairs 20 of chain F (25 December 2026)

Commit 8f9991b250 (detached), compared with eaec50b11e: 5 commits, 21 files. Reviewed by a reviewer who did not see the work.

Verdict: **APPROVED**, with points to follow (below).

## The contract clauses reviewed

- `docs/contracts/configuration.md`: §7.3, `lastFields` says for each stack which version came after it (`endedBy`); §7.14, a field that comes back is judged as well with the roles its publisher has held without a break since the version that held it ended, by the audit log's `roles.assign` rows, when a member role of that version working with its record type hid it or its record type is gone too, and a version that ended more than 365 days ago counts as if they had held none; a field that comes to be hidden from who publishes it, new or hidden by the write, may not be `unique`, have a default or be a link with `block` or `cascade`, with the exceptions the clause names.
- Beside the contract: `records.uniqueStatus` and `records.uniqueRecheck` leave out a field hidden from the caller; the reason for leaving the clearing of a hidden link as it is (`docs/DECISIONS.md`).

No file under `test/contract` changes. The recorded hash of `docs/contracts/configuration.md` is the file's. The clauses say what the code does; the code was attacked, not only read.

## What was checked

- The four open points of the second look of review 1 (R1-10 to R1-13). R1-10 and R1-11 were run end to end as a member with the grants they need, through the ordinary procedures, with variants (a rollback, another record type, two people together, a record type that went with its field and comes back in two steps): every one refused, no hidden value read and no yes or no about one answered.
- Every writer of role assignments, what removes audit rows, the order of the two clocks, a restore, and the answer when the log cannot tell: it refuses.
- Other settings of a hidden field that could answer for its values (required, filter, sort, label, search, rules, workflows): none found that does.
- The two procedures of the unique state: same text and shape for a hidden field as for one that is not unique; a difference in time of 10 to 20 ms that tells only the mark, not a value.
- The reason for the point left unchanged (R1-12) is right.
- No existing test is loosened: one fixture of `records-unique.test.ts` gives the administrator a role that reads the record type, which the new rule asks for; the expectations are as they were.
- 20 faults planted one at a time in the changed code, each restored: 18 caught by the change's tests, 2 not.
- The change's tests and their neighbours before the faults: 9 files, 104 tests, all passed. A private database in namespaces of its own; never the shared cluster; `pnpm verify` not run by the reviewer.

## To follow

| No. | Severity | Area | What |
| --- | --- | --- | --- |
| R20-1 | SHOULD | The message `field_shown` | It was written for a field hidden today. The people the new rule stops (an administrator who came after the field went, anybody after a year, also at a rollback) need a sentence of their own that says who can bring the field back and what else they can do. |
| R20-2 | SHOULD | Tests | Two planted faults are caught by no test: an audit row that cannot be read, and the unique state in a support session. |
| R20-3 | SHOULD | Tests | One test of `publish-hidden-new.test.ts` makes three publishes under the default limit of 5 s and timed out under load in 3 of 20 runs; alone it passes. |
| R20-4 | LOW | `rolesHeldSince` | Its comment says more than it does for a role the last change took away; the caller is safe all the same. |
| R20-5 | LOW | The unique state | The difference in time above. |
| R20-6 | LOW | Cost | The read of the audit log under the publish lock has no index of its own: about a quarter of a second for two million rows. |
| R20-7 | LOW | Not of this change | One setting of a hidden field that tells no value but can keep people from making records. |
| R20-8 | LOW | The unique state | A builder whose roles do not read a record type gets no state for it, and no screen says why. |

The full report: `autobuild/reviews/chain-f/R20-repairs-20.md`.
