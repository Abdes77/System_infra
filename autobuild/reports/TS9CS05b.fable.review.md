VERDICT: no must findings

Independent permissions and isolation review of TS9CS05b (diff 4c616f02..fec5d604), Fable at high, 25 December 2026, by an agent that did not see the work; reading only.

1. SHOULD: the age of a pending stored total is measured on the copy server's clock (`isBehind` in packages/records/src/store/rollup/store-totals.ts, `trusted` in directory.ts), not from `asOf` as docs/contracts/permissions.md §5.2 and docs/contracts/records.md §6.7 say. A copy clock 3 minutes slow and upkeep stalled for 280 s give a stored answer 280 s older than `asOf`; the printed time is still true. Give `isBehind` the later of `now()` and `tx.asOf`. Test: `asOf` 200 s ahead, a pending change, `synced_at` 100 s ago: live.
2. SHOULD: docs/THREAT_MODEL.md, row ST-4: "they are not copied to a standby" now reads as the totals memory, and seems to contradict stored totals read on a physical copy.
3. SHOULD (test): `stored-hidden:` and `stored-export:` prove one stored total per table: a table's line is the oldest time of its grouped answer and its total row. If one of them went live the tests still pass.
4. SHOULD (test): that every other caller of `exportAccess` stays live is proven only on the test's own call; `{ rollups: true }` added in print/render.ts, print/email.ts or procedures/print.ts fails nothing.
5. Suspicion, TS9A's ground: `asOf` of a caught-up copy is the app's clock, and the state of a copy is kept per URL (finding TS9C-R3).
6. Note: docs/ARCHITECTURE.md still says jobs and reporting handles count live (TS9CS12).

Sound: nothing the removed guard protected is open (totals memory, kept readiness, computed fields); rollup row, change log, epoch and horizon are read in the copy's own snapshot; a rollup dropped or rebuilt is rechecked after reading; a field retyped, deleted, computed or hidden goes live or is refused; a rerun on the database takes the time of that run; both stores come from the person's export access at run time; nobody else gets `rollups`; the contract sentences match the code but for item 1.

Items 1 to 4 are step TS9CS05d.
