VERDICT: no must findings

Second independent review of TS9CS05c (diff 7fc1b5007..7bd537f99), Fable at high, 25 December 2026, by an agent that did not see the work; reading only. Repairs: TS9CS05e.

Proved by reading: both builds use one access, one actor and one policy, read once on the database itself; every handle comes from the export's own tenant; a file is one build's document unchanged, and "Data as of" is only in the copy's; no unhandled rejection, no timer left, one file and one audit row; no build waits for a place while it holds one; every wait on the copy is bounded.

1. SHOULD (suspicion): a refusal by the work limit still becomes an empty table when another export of the tenant holds the places (`export.ts`, `crowded: () => both`): the copy's build runs alone then. Take the refusal as one in every case.
2. SHOULD (suspicion): one build can hold more than one place (`packages/records/src/formula/load.ts` 235 and 627 read side by side), so a hung copy may leave the second build without a place. Not worse than before the step. Write it down.
3. SHOULD (test, proved): `copy-late-refusal:` ends about 2.8 s after its start, before the refusal it names; no case has a refusal while the second build runs.
4. SHOULD (proved; the load is a suspicion): the losing build on the database itself runs on to its next check, its statement to its limit; every export slower than its part on the copy now costs the database one build. Write it down.
5. NICE: a build given up still reads people, entity names and images on the database itself until the next look at the deadline, and a waiting read still begins its transaction; the threat model says less.
6. NICE: each build takes its own `now`; around midnight the two can cover different periods.
7. NICE: the check of `ofCopy` on the work limit has no test of its own (closed by the step's own review: the "list only" cases of `copy-cap:`).
8. NICE: `trackingAsOf(db, own)` does not check that both handles are of one tenant.

The builder's deviations: sound; the one on `TenantBusyError` is incomplete (finding 1).
