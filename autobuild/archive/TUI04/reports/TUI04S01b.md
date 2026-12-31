STATUS: DONE

# TUI04S01b: A template upgrade gives a workflow no more than its publisher may do

The rule and most tests were built in commit `08c69182c`, before the merge of main (`9d07091e0`). This run read that work against the brief after the merge, kept the product code as it was, and added two tests. Not yet committed: `packages/server-admin/test/upgrades/upgrade-check.test.ts` and `packages/server-admin/test/upgrades/upgrades.test.ts`.

What changed, all of it: in `workflowUpgradeIssues` (`packages/server-admin/src/config/upgrade-check.ts`), for a workflow that runs as the triggering user, the body before the upgrade covers writes, reads and trigger names only when it ran as the triggering user too. The template's own version still covers, as configuration.md 10.7 says without a condition; text and code agree there.

## Done when

1. **Tests in `packages/server-admin/test/upgrades` fail before and pass after.** `pnpm test packages/server-admin/test/upgrades`: 39 passed.
   - With the old rule put back (`const wasBody = was?.body;`): 5 failed, 34 passed. The five are "what the tenant added while it ran as a role is refused" for a step that empties a field of the trigger's record, a mailed `{{ subject }}`, a mail that names who saved the record and a trigger name; and "TUI04S01b apply: ..." through the staff API and the database.
   - "one that ran as the triggering user before still upgrades" passes for the same four bodies.
   - New in this run: the staff API case (a tenant that added a step fails with `VALIDATION` and nothing of it is written; a tenant that only renamed the workflow is upgraded in the same call), and "the way back, from the triggering user to the role, is judged against nobody".
   - Other faults planted, each taken out again:
     | Fault | Failed tests |
     |---|---|
     | old rule for writes and trigger names only | 3 |
     | old rule for reads only | 2 |
     | triggering user to role covered by the new role | 2 |
     | the tenant's document counted as staff's work | 18 |
2. **`packages/server/test/workflows/trigger-reads.test.ts`** has "TUI04S01b: an update of a type the publisher reads through a link rule is refused; ..." and "TUI04S01b: an update of the record a step before it created (a `var` target) needs the read of its type too". They pass (run with the upgrade tests before I added mine: 3 files, 92 passed; again in the full verify). They describe a rule that was there already, so they do not fail on the code before this step.
3. **Contract record lines.** `node tools/checks/frozen.mjs`: `frozen ok: 53 frozen files match the manifest`, exit 0. Changed frozen file: `docs/contracts/configuration.md`, 7.14 and 10.7 (record line in `docs/DECISIONS.md`; the merge has its own `merge of` line after it). `tools/contract-frozen.json` holds its hash.
4. **Full verify**, by `node autobuild/steps/tui04-checks.mjs run TUI04S01b verify`: 2,245 test files and 90,590 tests passed, 34 files and 63 tests skipped, `exit 0 in 3047 s`. No product file changed after it.

Verify: exit 0

Also run before it, each exit 0: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; `pnpm kpi:k2 --gate` printed `K2: 100% (22533 of 22533 matrix cases pass, 0 fail`.

## The other questions of the brief

- **Triggering user to role:** judged against nobody. Unchanged, now pinned by a test of its own. So `upgrades.rollback` of an upgrade that moved a tenant-held workflow from a role to the triggering user is refused.
- **One role to another:** judged against the role before, as it was. Unchanged; the test "a template that moves a tenant-patched workflow to another, wider role ..." covers it.
- **Finding 3:** stays refused, in `docs/DECISIONS.md` as deliberately conservative, with the reason. **Finding 4:** 7.14 says that an update needs the unconditional read as well.

## Left open (in `docs/DECISIONS.md`)

The first two are ways a workflow can still get more than its publisher through an upgrade. They come from the scratch runs of the earlier session; I read the code and agree, but did not run them again.

1. The template's version covers by record type and field, not by what is done with them. A tenant patch that sends staff's own `{{ subject }}` to another address, or writes another value into a field staff write, passes when the template moves the workflow from a role to the triggering user. In the same way, a patch that set the run to the triggering user takes on what a new template version does as a role. 10.7 allows both today; closing them changes the owner's rule "staff's work does not count". To be decided before a `workflows.*` key goes on.
2. A workflow that was disabled before counts as what it ran as, although publishing never judged it while disabled. Older than this step.

## For the reviewer

- **Rollback:** `rollbackUpgrade` calls the same function; its test through the staff API is "T08ES18b rollback: ..." (a widened role). There is no staff API test of a rollback that moves a workflow from a role to the triggering user; the rule itself is tested on the function only.
- **Merge:** I read `publish-check.ts` as it is now and saw both `serviceRoleIssues` and `rolePersonIssues` in use, but did not review the merge; the brief gives that to the reviewer.
- The record line in `docs/DECISIONS.md` names `autobuild/reports/TUI04S01b.review.md`, which does not exist until the review.

No existing assertion was changed. In `upgrades.test.ts` the helper `tenantWith` now calls a new helper `tenantOn`, which also takes the storage format; its callers are the same.

Existing code searched: none; this is the platform's own permission rule (rule 14). No package added.

Deviations: none.

Skipped: none.
