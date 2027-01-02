# Review: keeper's repairs 65, after the join

Contract file changed: `docs/contracts/tenancy.md` (row `hosting_call_begin`: two further cases of `false`, and how many notes that ran out are deleted a call; the function is as it was).

An independent reading agent read the join of the keeper's repairs 65 and 67 and found one gap in the new guard, which was repaired before it reached main, and texts that said less than the code does. This repository is public: findings are named by area and severity only.

## The repair of that gap

A fresh reading agent that knew neither the work nor the reading before it read the repair alone: ship, no order of events found that breaks it; it ran nothing.

| Area | Severity | State |
| --- | --- | --- |
| The platform's error was wrapped: the caller got another answer, the log lost the reason | low | repaired: it is told as it is |
| Two new cases did not show that the flow came as far as they say | low (test) | they assert it now |
| No case for an adding that was asked and whose answer comes too late | low (test) | added |
| A name can stay at the hosting without a row | medium, older than the change | F-KEEPER65-3 in `autobuild/FINDINGS.md`, with the step by hand in `docs/RUNBOOK.md` |
| The time of a note is a margin and no proof | older, known | as the header of `domain-calls.ts` says |
