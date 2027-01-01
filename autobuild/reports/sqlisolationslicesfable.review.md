# The SQL isolation contract test in slices: review on the stronger model, 23 December 2026, commit f0d00218c; kept by the chain session of chain D

Reviewed file: `packages/db/test/contract/sql-isolation.test.ts`. The repair session wrote this report down from the result the chain session sent; it did not run these experiments itself.

**Verdict: yes, this may merge.** No must-finding.

## Found sound, by experiment on scratch databases

- **Same statements.** The logs of every statement, connection and answer of the old and the new file are byte-identical after random ids are replaced: 21,932 lines and 1,063 connections on one database, 43,864 and 2,126 on two, 25,022 and 1,213 with 121 tables. This also holds with `SLICE` = 1, 21, 53, 105 and 106 on one database, and 53 and 211 on two.
- **Broken row security is found.** Broken on table 50 and on table 106 (in the last, partly filled slice), it turns exactly "tables 41 to 60" and "tables 101 to 120" red in all four contexts. The old file reports the same 33 finding lines.
- **The list is read at run time.** `seeded` holds 0 tables at collection and 106 in the covering case; 212 of 212 are reached, and 424 on two databases.
- **The covering case goes red** for a dropped last slice, a dropped middle slice, one dropped slice of one context, `Math.floor` for `SLICES`, a gap in `work`, and one role only.
- **A table without a factory** still turns "covers every table" red; those lines are in no hunk of the diff.
- **New tables.** 15 added tables give a seventh slice, and an unprotected 121st table is caught in "tables 121 to 140".
- **Frozen files.** The manifest has one changed line; `frozen.mjs` and `frozen.mjs --reviewed` pass.
- **Times.** Three runs alone: 26 of 26, slowest case 614, 566 and 489 ms. `pnpm test:split`: 46 of 46, slowest 673 ms.

## Should-findings, kept as they are

- **S1.** The covering case checks the array `cases`, not what `it.each` was given: `it.each(cases.filter(...))` would drop a slice and stay green. Only an edit of the frozen file can do that, and such an edit is reviewed.
- **S2.** The seeding hook (`beforeAll`) still grows with tables times databases: 1.8 to 2.0 s on one database and 3.7 s on two in this review, against the 10 s hook limit. It fails loudly when it passes the limit.
- **S3.** `tools/test/count-baseline.json`, lines 15216 to 15228, still names the four old titles. No check or CI job reads it; the manual `count.mjs --compare` will report 4 lost.
- **S4.** Stale or weak texts: the reason at `vitest.config.ts:582-586` ("3.7 to 4.1 s a test"); the last case is titled "tables 101 to 120" with 106 tables; the new `expect` on `todo.length` is true by the definition of `work` (it weakens nothing and guards nothing about seeding).

An old blind spot, in the old file and the new one alike: seeding that skips a table which has a factory (tried with `currencies`) stays green.

## Not checked

The whole `pnpm verify`, typecheck, the other checks, GitHub, and the file under load beside the suite.
