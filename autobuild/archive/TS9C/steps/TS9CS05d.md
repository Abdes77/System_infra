# TS9CS05d · Repairs of the Fable review of TS9CS05b

## Outcome

The age limit of a stored total read on the reporting copy counts from the copy's `asOf`, as both contracts say, and three gaps in the proofs of TS9CS05b are closed. The review (25 December 2026) read the code and ran nothing: prove each fault with a red test first.

## Read

- autobuild/steps/TS9C-common.md; autobuild/reports/TS9CS05b.fable.review.md; autobuild/reports/TS9CS05b.md, `Deviations:`
- packages/records/src/store/rollup/store-totals.ts (`isBehind`, `complete`), directory.ts (`rollupsOf`: `now`, `trusted`); in packages/records/test/rollup/store-answer.test.ts `computed-at-copy:` and `copyOf`
- packages/server/test/reports/export-reporting.test.ts: `expectStored`, `stored-export:`, `stored-hidden:`, the mock of `@erp/records`
- the callers of `exportAccess`: packages/server/src/print/render.ts, print/email.ts, packages/server/src/procedures/print.ts; packages/server/test/print/render.test.ts (a server PDF); packages/records/test/rollup/store-support.ts (building a live rollup)
- docs/contracts/permissions.md §5.2 "**Age.**", docs/contracts/records.md §6.7 (read only: the code comes to say what they say)

## Owns

- packages/records/src/store/rollup/store-totals.ts (and directory.ts only if the same comparison is made there), added cases in store-answer.test.ts
- added cases and assertions in packages/server/test/reports/export-reporting.test.ts and packages/server/test/print/ (one added case, in render.test.ts or a new file)
- docs/THREAT_MODEL.md, row `ST-4 (TS9B)` only; docs/DECISIONS.md, lines at the end

## Interfaces

1. **Age.** With `tx.asOf`, the time a pending stored total is measured against is the later of the copy's `now()` and `tx.asOf`. A copy whose clock is slow then never gives a figure more than 120 seconds older than `asOf`. The same holds for the one-hour rule of `trusted` if it uses the copy's clock. Without `tx.asOf` nothing changes. The later time is the safe one: it can only send more queries to the live path.
2. **ST-4.** The words "they are not copied to a standby" now read as if they meant the totals memory. Say: stored totals are not copied to the logical standby of TS7A (`STANDBY_SKIP`), whose change log is empty after a switch. A physical reporting copy does hold them.

## Tests, names with these tags

- in store-answer.test.ts `computed-at-copy-clock:` a store on a copy whose `asOf` is 200 s ahead of the database's clock, a change pending and a pass 100 s ago: live, no `computedAt` (red today); the same with `asOf` equal to the clock: stored, the time of the pass
- in export-reporting.test.ts `stored-each:` for a person with a condition, for `EXPORT_WON_ROLE` and for the plain person of `stored-export:`: every single `totals` answer of the build, the grouped one and the total row, carries `computedAt` (seen through the mock of `@erp/records`), not only one per table
- `print-stays-live:` a server PDF of a print template with a totals block, for a tenant with `totals.rollups` and a live rollup that would fit: no statement on the stored totals' tables, and the figures are right. The other two callers of `exportAccess` are checked by the same file reading that their call has no fourth argument, if they cannot be run cheaply

## Done when

- `pnpm test packages/records/test/rollup packages/server/test/reports packages/server/test/print` passes
- `node tools/checks/frozen.mjs` and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass
- the report has `Reused:`, `Deviations:` and `Red first:` (the failure of `computed-at-copy-clock:` on the old code). No full `pnpm verify` here: the next step, TS9CS05c, runs it to its end on this code

## Out of scope

- The clock of the app against the database, and a URL that reaches several servers (TS9A's ground: finding TS9C-R3). docs/ARCHITECTURE.md (TS9CS12).

## For the reviewer

Check that no query on the database itself changed, that the later of the two times is taken and never the earlier, and that `stored-each:` fails when one of the totals goes live.
