# TS6BS14e · The isolation tests do not depend on what other files write to the registry

## Outcome

`pnpm kpi:k1 --gate` was red in the first attempt of TS6BS15 (30 December 2026) with one failed case of 4858: packages/server/test/isolation/registry-worker.test.ts:184, the case "s6c-2: as erp_client and erp_admin no row changes on a shared, a restore and an unknown id …", `erp_client: expected Map{ …(6) } to deeply equal Map{ …(5) }`. The file passes alone. The supposed cause, not proven yet: the case reads the whole of `platform.databases` twice in one transaction at read committed, and another file of the run committed a row between the two reads.

1. **Prove the cause first.** Find which file of packages/server/test/isolation (or a helper they use) commits rows to `platform.databases` while this file can run, and make the failure happen on purpose: for example a second connection that commits a row between the two reads, in a temporary copy of the case. The report has the red output. Look at `platform_api.database_touch` too: when the extra row or a change comes from the product and not from another file, stop with `STATUS: BLOCKED` and say so; that is a leak, not a test repair.
2. **Repair the case without making it weaker.** It must still see a change to *any* row of the table that `database_touch` makes, not only to the rows the case inserted. The likely way: the transaction of the case reads one snapshot (`set transaction isolation level repeatable read` as its first statement; its own changes stay visible, commits of others do not). Look only at own ids when that way cannot work, and then say why. The same red test of item 1 is green with the repair, and a planted change (a second row touched, inside the transaction) still makes the case red: both outputs in the report.
3. **The same race elsewhere in this track's tests**: every test this track added or changed (`git diff --name-only origin/main...HEAD -- '*.test.ts'`) that K1, K2 or the full verify runs beside other files and that compares the *whole* content or count of a shared table (`platform.databases`, `platform.database_credentials`, `platform.tenants`, the queue's tables, a server-wide catalog such as `pg_roles`, `pg_database`, `pg_stat_activity`) at two moments, or against a fixed list. One table in the report: file, line, what is compared, whether another file can change it at that time, repaired or why it is safe. Repair the real ones in the same way. Tests of main are not changed; one with the race goes into the report as a finding.

No product code changes. A comment beside each repair says in one line why the snapshot is needed.

## Read

- packages/server/test/isolation/registry-worker.test.ts lines 80 to 230; packages/db/test/superuser.ts; autobuild/reports/TS6BS15.attempt1.md, "What blocks"

## Owns

- the test files named above, packages/db/test/superuser.ts (an option, when it is needed; its other callers keep today's behaviour), autobuild/reports/TS6BS14e.md

## Do not change

- any `src` folder, packages/db/drizzle*, packages/*/test/contract/**, vitest.config.ts, tools/**, docs/**

## Done when

- the report has the proofs of items 1 and 2 and the table of item 3
- every changed test file passes three times in a row, and `pnpm kpi:k1 --gate`, run once to its end with nothing beside it, exits 0
- `pnpm typecheck`, `pnpm lint` and `pnpm check` exit 0

The full verify of this change is GitHub's run in TS6BS15. Unset `NEON_API_KEY` in every command. Never delete rows of another file's run to get a pass.

## For the reviewer

Is the cause proven, or only made plausible? Does the repaired case still fail when `database_touch` changes a row it must not change (try it with a changed function in a scratch transaction)? Is a case weaker than before? Run no full verify and no K1.
