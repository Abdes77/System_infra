# Review: keeper's repairs 66 (what the sweep over the billing states costs)

An independent reading agent that had not seen the work read migration 6004 and the two tests and looked for a case in which the new body of `billing_advance` picks, stores, shuts or closes another workspace than the one of 5991; it ran nothing. This file is the keeper's summary of its report.

Verdict: ship. No such case was found: the condition, the order, the limit, the locks, the second look at a row that changed meanwhile, the rights.

| Finding | Severity | State |
| --- | --- | --- |
| The limit of the first sweep holds for a workspace now, and the sum may be higher than before; "not loosened" was not accurate | medium | written in `docs/DECISIONS.md` and in the test |
| Pages do not show the time to compile a statement | medium | blocks on disk count too; the last case of the file holds the cause of a long compilation |
| The job asks for 200 at a time, which was not measured | medium | measured and held to the limit: 66,600 pages a batch, 120,400 before, both by PostgreSQL's own choice |
| Row counts of the first sweep were not asserted | low | asserted |
| The first body measured may read the catalog for both | low | each is called once before |
| Gaps in the comparison of the two bodies | low | all six stored states, three subscriptions, holds, dates of staff, no billing row; not a second connection |
| Two statements too strong | low | corrected |

The corrections were made after the reading. Every batch still looks at all workspaces that may have moved, as before; to stop early the body would have to be written anew.
