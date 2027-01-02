# Review: keeper's repairs 65 (calls to the hosting about a customer's name are noted)

An independent reading agent that had not seen the work read the change and looked for orders of events that break it; it ran nothing. This file is the keeper's summary of its report. This repository is public: findings are named by area and severity only.

Contract file changed: `docs/contracts/tenancy.md` (two new rows, `hosting_call_begin` and `hosting_call_end`, migration 6007).

## Findings and what became of them

| Area | Severity | State |
| --- | --- | --- |
| One test case passed without the repair | medium (test) | each case asserts the refusal now |
| A row of the threat model still described the order that is closed | medium | rewritten: what is left is named |
| The record of the changed contract was missing | medium | added |
| A note that could not be made again in time let a row go though the hosting had not been asked | low | repaired for the job: the row stays for the next run; where a person removes the name its row is gone by then (low, left) |
| The order of locks with the deletion of a workspace | low | repaired: the workspace first |
| Texts that promised more than the notes give | low | corrected |
| No test for a deletion with notes, nor for a row written past the functions | low (test) | added |
| Two cases depended on the speed of the machine | low (test) | repaired |
| Two rare orders outside this repair | low | not repaired here; with the chain |

A second agent, which knew neither the work nor the first report, read the repaired state: ship, nothing above low. Three statements were corrected after it (an adding without an answer, free addresses, the row above). Left, low: a run that cannot make its note tells the workspace a second time at the next run, as with other errors before; the paths of a note that cannot be renewed have no test in the job or the removal by a person.

A third agent read what was added after that (the log of `domain-release`, the two tables in `schema/platform.ts`, `ended-cost.test.ts`, `setup-existing.test.ts`): one medium finding, a feature granted too late in a test, and four low ones on a divisor and on texts. All are repaired.

## Changed tests

None was weakened. `ended-cost.test.ts` is new ground in its part `release` (F-KEEPER66-2 in `autobuild/FINDINGS.md`).

## Not checked by the reviewers

The results of the tests and checks (the keeper ran them), and how the hosting behaves after a request was given up.
