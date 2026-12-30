# The cap rule: where the proof stands (25 December 2026, 11:25 UTC)

NOT PROVEN. `mine5.mjs` and `critic5.mjs` were run on the final text of contract section 12 (round six); outputs in `run-2026-12-25/`.
The runs of the planted faults (8 and 9 of `missing.sh`) were stopped: they test a rule that had failed already.

| What | Result | Target |
| --- | --- | --- |
| Calm: no refund, no counter that begins anew (critic, 3,639 runs of 3 days) | **never above the money**; 150 repeated writes | 0, 0 |
| No refund, counters that begin anew (2,903 runs) | a raise above what is there: 1 (27.30); above the money after a new counter 110 times, longest 1,862 min | 0; within the bound |
| All events (2,116 and 1,987 runs) | a raise above what is there: 3 (largest 99.83); without either cause: 1 (10 min); longest above after a new counter 2,232 min | 0; within the bound |
| Planner's model (1,797,868 days) | 9 marks: above the money 6, shut with money 3 | 0 |

So the everyday case holds for money. Left: (1) repeated writes, in every run; (2) counters that begin anew: the traces `## a raise: more than there is` in 4, 5 and 6, and the
three marks of 1 to 3; (3) an account shut although there is money (2 and 3). First question for the next round: are (2) faults of the rule, or counters that fell **unseen** (no rule can see them;
the models are to count those apart, and the split may be leaking)? Read the traces before changing the rule. A fresh reader is better than a seventh round by the same one.
13b, 15c and 20b stay blocked; TADF2 and TADR wait for the one confirming message.
