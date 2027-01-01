No changes needed.

# Independent review of the merge of main 833fdb67bb (commit 5a3306e0ba)

31 December 2026, by an agent that did not see the work, by reading only. VERDICT: PASS. No critical, high or medium finding.

## What it answered

- **Can the role check end as safe although the list, a credential or a named database never came?** No, for client and staff, in every region.
- **Where a database is left unchecked:** every place is one that a parent already had, and each is told by a log line or, for the idle dedicated database (F3), in the documents.
- **Tests:** nothing weakened. The changed helper is a strengthening; the connection count is exact in all six rows, where main left two out.
- **The rest:** 36 files of main and 404 of the track equal their side, but for four documents; tenants.spec.ts equals 02c0c9fba7; `autobuild/archive` and `ab.mjs` equal main's; ts6b-checks.mjs is unchanged.

## Low points, all failing closed, none repaired here (autobuild/FINDINGS.md, TS6B-F32)

- L1: the 10 s cover the list and all its credentials, read one after the other. Very many databases could reach it, and the check would refuse. Same shape in main for a regional client; here for every process.
- L2: a list or credential question that is never answered keeps a connection of the platform pool. Main has it for a regional client; here every process asks.
- L3: a look at a registry database can open its connection after the answer stood; it lives up to 3 s and may write a late line. In main too.
- L4: the idle rule and the ids can be read from two answers of the list. This track's own; it ends no less safe than F3 allows.
- N1: in two new staff rows the helper does not wait for the look at the named tenant database. N2: three untrue sentences: docs/HOWTO.md:2741, `KEEPER-ROLE-1` (a) in FINDINGS.md, and "not committed" in the merge report.

## Not checked

- Nothing was run; the runs and the two "went red" checks of the merge report are its author's.
- How the driver ends a query when its connection is dropped, and what it does with a pool connection that is never answered; Node's order of two equal timers.
- The number of databases at which L1 is reached.
- packages/db/src/touch.ts and tenant-db.ts (when `touched_at` is written; clock drift); packages/db/src/reporting.ts:125 (asks without a limit; main's); registry ids that differ from an environment id in case only.
- The one-sided files beyond being equal; the staff list's `search` and `sort`; TBLK1's own review.
- docs/ARCHITECTURE.md, docs/HOWTO.md and `.env.example` beyond the lines on the role check. GitHub.
