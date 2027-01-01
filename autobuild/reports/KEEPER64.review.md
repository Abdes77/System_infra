# Review: keeper's repairs 64 (the job `domain-release`: a lease for each name)

An independent reading agent that had not seen the work read the change and looked for orders of events that break it; it ran nothing. This file is the keeper's summary of its report. This repository is public: findings are named by area and severity only.

Contract file changed: `docs/contracts/tenancy.md` (two new rows, `hostname_release_begin` and `hostname_release_end`, migration 6003).

## Findings and what became of them

| Area | Severity | State |
| --- | --- | --- |
| The record of the changed contract was missing | medium | added |
| The documents promised more than a lease can give | medium | the lease lasts 5 minutes instead of one, and the texts say that it is a margin |
| A run of the release before knows no lease | low | written in `docs/DECISIONS.md` |
| The clock that measures how long a run has its name | low | the larger of two clocks counts |
| No test for the time within which the hosting is asked | low (test) | test added; it is red without the limit |
| A row that is gone hid the error itself | low | repaired, with a test |

The design was found sound: in normal operation no order was found in which two runs of the new code take a name from somebody else, none in which a deletion waits for ever because of a lease.

The reviewer read the repairs a second time: ship. Two sentences that still said too much were corrected after that; the line of the log for a row that is gone already still begins as if the hosting held the name, with the true cause beside it (low, left).

## Changed tests

None was weakened. Tests that let time pass between two runs now let the lease pass too; "two runs of the job at the same moment" has both runs under way at once.

## Not checked by the reviewer

The results of the tests and checks (the keeper ran them), and how the hosting behaves after a request was given up.
