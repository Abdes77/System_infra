# Review: keeper's repairs 59 (role check, notes of held names)

An independent reading agent that had not seen the work read the two commits up to `87642aa3e9`, ran tests and planted faults in a copy of its own. This file is the keeper's summary of its report. This repository is public: findings are named by area and severity only.

Contract file changed: `docs/contracts/tenancy.md` (one new row, `hostnames_connected`, migration 6001). The reviewer compared the row with the function and the checksum with the record: both true.

## Verdict

**Ship.** No order of events was found in which a process with an unsafe role passes as safe, no check that never ends, no note given to the wrong workspace.

## Findings and what became of them

The repairs made after the reading were tested by the keeper; the reviewer did not read them again.

| Area | Severity | State |
| --- | --- | --- |
| Role check: what is told when one database fails and another is slow | medium | repaired, with a test that was red before |
| Job `domain-notes`: no test for a name that changes hands during the walk | medium (test) | test added |
| Role check: a longer wait when something failed and the list does not come | low | accepted, written in `docs/DECISIONS.md` |
| Role check: no test that an unsafe role does not wait for the list | low (test) | test added |
| Job: one failing note held up the rest of the walk | low | repaired, with a test |
| Job: time taken from the scheduled call | low | at most 250 workspaces in a run instead of 1,000 |
| Migration 6001: the limit counts workspaces | low (test) | test added |
| Three sentences in documents | low | corrected |

## Changed tests

None was weakened; the older files only gain entries and cases.

## Not checked by the reviewer

A hosted database, real DNS and hosting, real clock skew, parallel processes of the job, browser suites.
