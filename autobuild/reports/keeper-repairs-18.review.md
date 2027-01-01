# Keeper's repairs 18: independent review

Fable, high, by an agent that did not see the work, against the local Stripe stand-in only. Two looks and one at the last repair.

| look | findings | state |
| --- | --- | --- |
| first | billing: 0 high, 2 medium, 6 low | 2 medium and 4 low repaired, each with a test; 1 low partly; 1 low (time limits) left and recorded |
| second | billing: 1 medium, opened by a repair; 5 low residuals | the medium one repaired, with a test; residuals recorded in docs/DECISIONS.md |

Planted faults: 15 by the reviewer, 15 caught. By the builder: 8, 8 caught.
Not looked at: real Stripe, the browser suites, the whole verify.

## Second piece

Fable, high, by another agent that did not see the work.

| look | findings | state |
| --- | --- | --- |
| first (SR-3, bounds of a longer trial) | 1 medium beside the change, 5 low, 2 nits | the medium and 2 low repaired with the nits on texts; the others stay as ordered, recorded in docs/DECISIONS.md |
| second (the repairs, LS-1 to LS-4) | 1 that broke a test of the catalog, 3 low, 3 nits | repaired, but for the batch under way (as ordered) |

Planted faults: 11 by the reviewer, 11 caught; 8 by the builder for LS-1 to LS-4, 8 caught.
