# Independent Claude review: repairs 21 of chain E (1 January 2027)

Commit d3cc619dc (with the merge of main 25504c05b). Reviewed on Fable by a reviewer who did not see the work
and changed no file, in three rounds (8ac83cc2c: changes needed; d4855cd6f and d3cc619dc: approved).

Verdict: **APPROVED**.

Areas: the restore of a company (`packages/server-admin/src/restore`), its staff job, the Neon source, the
copy an export reads (`lifecycle/branch.ts`), the alert rule `restore_source_refused`, the runbook on restores, and
the join of main in `packages/server-admin`.

Found in the review and repaired before the approved commit:

- restore: 1 high, 1 medium (tests), 6 low (one of them in the export);
- export: 1 medium; runbook: 1 medium.

Planted faults, as the reviewer counted them: 52 in all rounds, each taken back. 38 turned a test red at once, 8 more
do with the cases added since, 1 was in a check that is gone. 5 stay green; none of them is a safety check that
stands alone. They are known to the chain session.

Not looked at: the whole `pnpm verify`; the hosted Neon service (stand-ins only); how often the job runner
delivers one event twice; two versions of the program on one run (the runbook rules it out); the admin app's
screens and translated texts.

After the approved commit only this file and lines of `docs/DECISIONS.md` changed.
