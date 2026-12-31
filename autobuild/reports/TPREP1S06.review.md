# TPREP1S06 review: two answers, reopen, lock, a second record

One small fault found and repaired. The working tree is therefore not the one the builder's full verify saw: `tprep1-checks.mjs report TPREP1S06` exited 0 before my change. I did not run the full verify, as the common page says. **All eleven parts have to run again.**

## Found and changed

1. **The assistant's card for `checklists.choose` did not cope with an answer that was taken back (minor).** The second answer of a point can be empty: by the rules of a save (`judge` in `save.ts`), somebody who clears a point beside another person's answer becomes the rival with no state, value and note.
   - With `take: 'rival'` the card was hidden, so the assistant could not offer the choice. With `take: 'stored'` the row "Answer that becomes an earlier one" was blank.
   - Now the card says "nothing" for it, a text the catalog has already.
   - Changed: `packages/server/src/assistant/names.ts` (one line and its comment). The proof is added to the existing case "the choice between two answers of a checklist …" in `packages/server/test/assistant/card.test.ts`: red on the builder's code, green now. No test name changed. The test sets the empty rival by SQL; that a save makes one I read in the code and did not run.

## The change outside the step: `packages/server-admin/test/lifecycle/archive.test.ts`

**It is the repair of a wrong clock and does not weaken the test.**

- **Cause, checked by running it:** at 23:30 UTC on 31 December the version from before the step had 3 red and 15 green, the new one 18 green, on the same code.
- **Why:** the cases count up to 11 hours on from the real time. Past the end of the month, the part that "ended 12 months ago: too young" has ended more than 13 months ago. `archiveDue` then rightly makes a second run, which the test does not expect. The product is right, the test's start was not.
- **What changed:** only `NOW`, and only in the last 12 hours of a month, when it becomes the time those hours began. No assertion, case or expected number changed. The latest tick is at 11 hours, and `later(12 * HOUR)` is only the end of a lease, so 12 hours are enough. The month stays the same, so the test still uses the real part of the current month.
- The rule for 13 months has its own case with fixed dates, which is untouched.
- **Left as it was before:** a run that itself crosses midnight at the end of a month can still go wrong, because it plants rows with ids of the real time.

## Checked, no change

- **Rights:** `choose`, `reopen` and `removeDraft` ask for the right to change inside the transaction, with the record and the checklist held. Unknown and not readable are the same `NOT_FOUND`. An API key cannot reopen. A repeated command is bound to person, action and checklist; that of `removeDraft` tells nothing but the id sent. `can` agrees with the procedures.
- **Locks:** command, record, checklist, files, everywhere. A holder is asked under the lock on the checklist. `attachChecklists` takes checklists by id and nothing else.
- **The lock:** what is missing is asked again under it. I went through `openAtLock` against `incomplete`: "all refused" and "one of a point passes alone" cover every way the virus check can decide.
- **The two points of the track session:** both are done. The column `checklist_version` instead of `version` is right, because a restore raises every column `version`. No exception for a company without a scanner: the code never calls such a file clean, and the readiness check asks for a scanner in production. Until then such a checklist can be completed but not locked.
- **Removal and restore:** `removeChecklistRows` covers every table with a `checklist_id` and all four kinds of file; the mark is taken off again. `detail.version` is the greatest of the checklist and its answers, and `REMOVALS` reads it for both tables.
- **Reasons and notes:** in no audit row, event or refusal; `.get` answers them only after the right to read.
- **Tests:** they use real locks (`blockedBy`) and mock nothing they claim to prove. In the order "save first" of `attach.test.ts` the locks of a save are taken by hand, as the builder says; the order the brief names uses the real save.
- **Count baseline:** compared by a script of my own. The same 1,037 names; the 1,018 of `procedures` and `procedures-2` are all still there when the files are taken together, and the others are renames.
- **The builder's decisions and deviations:** I agree with them.
- No frozen contract file and none of the paths under "Do not change" was changed, by the step or by me. No copied file, dependency, secret or stub.

## Commands I ran

- On the final code, `tprep1-checks.mjs both 'pnpm test …'`: exit 0, tests in 641 s. Paths: `packages/server/test/{api-keys,checklists,isolation,assistant}`, `packages/server-admin/test/restore`, `packages/server-admin/test/lifecycle/archive.test.ts`, `packages/db/test/{checklists-tables,tenant-tables}.test.ts`, `packages/permissions/test/matrix/part-50.test.ts`, `packages/api-contract`. Beside it typecheck, lint and check: exit 0.
- `pnpm test` of `archive.test.ts` in both versions and of the checklist cases of `card.test.ts` with and without my change; both files were put back.
- Not run: the full verify, the browser suites, `kpi:*`.
