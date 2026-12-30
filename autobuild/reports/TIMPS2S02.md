STATUS: DONE

Verify: exit 0 in 4814 s (tenants 440 before, 398 after; run of TIMPS2S02, tree f2554d5f91f1)

# TIMPS2S02 · Three questions about records, for jobs

Attempt 2. The work of attempt 1 was read against the brief and kept as it was; this attempt wrote only this report.

Made: `isPointedAt` and `liveAmong` in `packages/records/src/store/links.ts`, `writesSince`, `LaterWrite` and `WRITES_SINCE_MAX` in `store/written.ts`, their exports in `src/index.ts`, and the tests `packages/records/test/links-pointed.test.ts` and `writes-since.test.ts`. `blockedBy` and `isPointedAt` share one private query, `pointedAtBy`, which takes the fields; `blockedBy` keeps its signature and its callers.

## Done when

1. `node autobuild/steps/timps2-gate.mjs beside packages/records/test/links-pointed.test.ts packages/records/test/writes-since.test.ts packages/records/test/written.test.ts packages/records/test/links` exits 0 (run again in this attempt):

       Test Files  5 passed (5)
            Tests  248 passed (248)
       timps2-gate beside: ok

2. `node autobuild/steps/timps2-gate.mjs fences` exits 0 (run again in this attempt): `timps2-gate fences: ok`.

## Why attempt 1 failed, and what changed

The whole run of attempt 1 (tree 846ac44f4e72) ended with exit 0. The gate was red because `tools/test/count-baseline.json` held 12 test titles that the run no longer had (the log shows the two halves of the gate's double check). Not repaired by this step: commit 84e897df31, made between the attempts and not by this step, wrote the baseline anew from that same run.

Because that commit makes the check pass by changing what it compares with, its reason was checked here:

- The files of the 12 titles are the same on this branch as in main at 5656e4d24a (`git diff --stat` of them is empty), so this step cannot have lost a test there.
- Read in the files: the counterparts in `tenant-tables.test.ts` (76 keep, 71 keep), `fair-use.test.ts` (twenty-two keys) and `portal/quota.test.ts`. Those in `contract.test.ts`, `cross-cutting.test.ts` and `isolation/portal.test.ts` were not opened; for them the commit message is the only source.
- Main's own baseline is also older than main's tests: against the same run it misses titles in 21 files, none changed by this branch.

With the new baseline `node autobuild/steps/timps2-gate.mjs verify TIMPS2S02` exits 0 on the unchanged files. That baseline comes from this step's own run, so for this run the comparison proves nothing by itself; it guards the runs after it.

The `run` command was given again as the last command; it answered "this tree passed a whole run already (TIMPS2S02): not run again".

## Notes

- Not tried in this attempt: taking conditions out of the code to see a test fail. That is left to the reviewer.
- `liveAmong` gives ids as the database writes them, in lower case; an id asked in upper case is found but comes back in lower case. Ids of `newId()` are lower case.
- Rule 14: nothing searched; this is code of our own record store. No screen and no feature key: no procedure calls these functions yet (S03, S04).

Deviations: none.

Skipped: none.

Note of the coordinating session (not the builder's):
- Before this step's first agent started, `autobuild/state.json` was put back once by hand to its committed form: the gate of S01 had already issued this step, and main 5656e4d24a was merged after that. No agent had started and no attempt was used; the step's base is the commit after the merge.
- The count baseline: the green run was first compared with the old baseline. It missed exactly 12 titles, in six files this branch did not change; each has a renamed counterpart in the same file. Only then was the baseline rewritten (84e897df31).
- The first whole run was red in three cases outside this step, each over its 5,000 ms, all in the same three minutes: `packages/einvoice/test/fuzz.test.ts`, `packages/server/test/procedures/portal-links.test.ts`, `apps/client/test/inbox-setup/ai-business.test.tsx`; 18 more cases failed because of what two of them left behind. Alone all three pass. The second whole run, of the same files, was green.
