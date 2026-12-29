# TS6D merges of main fd342940e and 5067f0a71: independent review

NOT FINISHED: this file is written as the review goes. What stands below is read and checked; the
list "Still to do" at the end says what is not.

Merges e74f56b2d (main fd342940e) and bf979880d (main 5067f0a71) into the track, and the repair commits
a7a6720d7 to 6b0a4748f, read without the builders' reports first (`git show --remerge-diff` of both in
full for `packages`, `tools`, `docs/contracts`, `docs/design`). The reports `TS6D-merge-main-4.md` and
`TS6D-merge-main-5.md` were read afterwards and their claims checked where this report says so.

## Verdict (so far)

No fault found yet that loses, shows or deletes a row of a tenant. Nothing changed in the tree so far.

## How it was read

- Both remerge diffs, every hunk of code and tests; the documents by a list of the lines each side added
  over the merge base that the merged file no longer holds (for all 46 and 65 files both sides changed,
  so also those that merged without a conflict).
- The repair commits after the second merge, whole.
- Main's new code where it meets a move, in the merged tree: `packages/db/src/purge.ts`
  (`closeTenantToChanges`, `closeTenantUnless`, `tenantRowsLeft`), migration `1136_deletion_mark.sql`,
  `lifecycle/{delete,auto,operations,move-settle}.ts`, `tenant-lock.ts`, `jobs/src/{run,dead,sleep}.ts`,
  `auth/router.ts`, `network-policy.ts`, `routes/sso.ts`, `sso/membership.ts`, `scim/{provision,users}.ts`,
  `procedures/members.ts`, the 25 new tenant migrations.

## Findings so far

(none that needed a change)

## Still to do

- the points of the task one by one, with file and line;
- the split watch cases of `tools/db/test/move.test.ts` run in their old form once;
- the 22 policies against their writers.
