# Review: keeper's repairs 67 (a capture of the fake restore source, filled without one transaction)

An independent reading agent that had not seen the work read the change and looked for a way in which a half-filled capture is used; it ran nothing. This file is the keeper's summary of its report.

Verdict: ship, nothing above low. The source is refused in production.

| Finding | Severity | State |
| --- | --- | --- |
| Each database of a capture is marked by itself, not all at once | low, older | written in `docs/DECISIONS.md` |
| A process that ends between making a database and its first comment leaves one that no sweep finds; nobody can use it either | low, older | left |
| The line of the log names every database of the capture, also one that was dropped; one whose making failed is not named | low | left |
| The comment in `tools/backup/restore.mjs` was too sure about the locks | low | rewritten |
| A test did not say that part of the tables was missing; another could leave its database behind | low (test) | repaired |

Not checked by the reviewer: the numbers of locks and the times (measured by the keeper), and any run of the tests.
