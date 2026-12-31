STATUS: DONE

TPREP1S06 "Two answers, reopen, lock, a second record, and the parts together". The draft `autobuild/failed/TPREP1S06-ahead.patch` was applied, read against the brief and the design, and run for the first time. Its code is kept; the two decisions of the track session were added.

Verify: exit 0 in 3980 s

Test tenants: before 1295, after 1179

No red run in the full verify: all eleven parts were green in run 1, on tree 2f56e932b3ed2da1. Only the count baseline and this report were written after it.

## Red runs before the full verify

- **`packages/db/test/tenant-tables.test.ts`, caused by this step.** It pins the number of tables that a restore replaces. The new table makes it 75 (was 74); the test says so now.
- **`packages/server-admin/test/lifecycle/archive.test.ts`, not caused by this step.** Three cases were red about 22:05 UTC on 31 December in a wide run, and again each time the file ran alone. They had been green earlier the same evening.
  - Cause: the test counts hours on from the real time. In the last hours of a month it passes into the next one, where one more month of the audit log is due.
  - Repair: in the last 12 hours of a month the test now starts from the time those hours began. No assertion changed; 18 of 18 passed at 22:20 UTC.

## Done when

- **The step's tests.** `node autobuild/steps/tprep1-checks.mjs both 'pnpm test packages/server/test/api-keys packages/server/test/checklists packages/db/test packages/server-admin/test/restore packages/server-admin/test/lifecycle packages/server/test/isolation packages/permissions/test/matrix/part-50.test.ts packages/server/test/assistant packages/server/test/export packages/server/test/billing-stage packages/api-contract packages/i18n'`: exit 0 in 982 s. It holds every path the brief names. Small changes came after it (a message and a comment in `templates.ts`, a wider check in `whole.test.ts`, a line in `docs/ARCHITECTURE.md`, the archive test); the full verify covers them.
- **Complete or lock while someone saves.** `finish.test.ts`, "at the same time as a save", four cases, by a person and through a link. The second really waits for the lock of the first (`blockedBy`). The save is in it or is refused, and the rows after the lock are the same as before.
- **Reopen against a holder.** `finish.test.ts`: refused with `belongs_to_step` on `finished`; "sees a holder that finishes at the same moment"; "is seen by a holder that comes to finish after it". A locked one never opens, also when the lock is under way.
- **Removing a draft.** `finish.test.ts`: refused for an answer, second answer or earlier answer of somebody else, an answer or a photo of a link. One's own goes with all its rows; its photo, small picture and report file are gone from the store after `sweepFiles`.
- **Attaching.** `attach.test.ts`: the 11th record is refused, also for two at once and by a lock; two changes that hold other rows attach the same three checklists in opposite order; a save against a module that holds the record `for update` and then locks or attaches, in both orders. Nobody fails but the save that comes after the lock (`locked`). In the order "save first" the test takes the locks of a save itself instead of calling `.save`.
- **A photo refused between completing and locking.** `finish.test.ts`: `not_complete` with `items.front`, code `photo`; reopened, repaired and completed, it locks.
- **`whole.test.ts`.** From template to lock through the procedures, read by somebody who reads only one of the two records. The scan job is run by the test, and attaching and locking are a module's code, because no procedure offers them. Every text in the detail of every `checklist.*` audit row is an id or a code, and no note or reason stands in any audit row or event of the workspace.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.** Exit 0 (34 s, 35 s, 134 s as parts of the full verify).

**The two points of the track session**
- **Reasons are kept.** `finish.test.ts`: stored as typed, newest first, at most 100, read by who may only read, in no audit row or event; a refused reopening keeps none. `packages/db/test/checklists-tables.test.ts`: neither app role changes a row, and none is added to or taken from a locked checklist without the mark. `packages/server-admin/test/restore/checklists.test.ts` swaps the table in a restore.
- **A photo still being scanned.** `finish.test.ts`, five cases: refused, then clean and locked; refused, then infected and `photo`; a photo nobody needs does not hold it up; two photos of which the check may leave one; a company that takes no photos.

**The tests fail without the code.** 25 faults were put into the new code one at a time and taken out again. Each turned at least one case of `finish.test.ts`, `attach.test.ts` or `whole.test.ts` red. The `order by` in `attach.ts` was not tried this way: without it the database may still take the rows in order.

## Count baseline

Compared first, without moves: exit 1, 1,037 names "lost". With `.tmp/TPREP1S06-moves.json` given by `--moves`: exit 0. Then written: 3864 files, 175,115 tests, 92 skipped (before: 3861 files, 174,894 tests, 92 skipped). The moves:

- `isolation/procedures.test.ts` (515) and `procedures-2.test.ts` (503): the two share the procedures of the contract, and three more moved the border. Given as one group, so each name still had to be there.
- `isolation/cross-cutting.test.ts` (12): its titles name the first and last procedure of six groups. The file is unchanged.
- `save.test.ts` (1), `save-link.test.ts` (2): the title that the review of S05 changed.
- `part-50.test.ts` (1): "at least 288 cases" is 432 now. `tenant-tables.test.ts` (1): 74 is 75. `checklists-tables.test.ts` (2): the title names the reopenings too.

## Decisions

Decision: new table `tenant.checklist_reopenings` (5009), which the design does not have: the reason of each reopening is kept with the checklist, 1 to 500 characters. `.get` answers `reopenings` beside `history`, `by` as a name.
Decision: `lockChecklist` refuses while a needed photo is still being checked, with `photo_not_checked` for the point. It also refuses when the check could leave too few photos (two needed, one refused). `.save` with `complete` is as S05 built it.
Decision: no exception for a company without a scanner. The code never calls such a file clean (`adapters/scan.ts`), and a production that stores files is not ready without one. Where photos are not possible, none is asked for.
Decision: `lockChecklist` also takes `features`, as the photo functions do. On a locked checklist a second record is attached and `locked_by_*` stays the first.
Decision: `choose` needs the right to change, not only to fill in. It answers `{ version, itemKey, answerVersion }`; codes `no_second_answer` (also for an unknown point), `complete`, `locked`; a stale version is `CONFLICT`. Event `checklist.saved`.
Decision: `reopen` answers `{ version, complete }`; code `draft` for one that is not complete. A support session may reopen, because it acts for a person; an API key gets `FORBIDDEN`.
Decision: `removeDraft` counts what an API key gave as not one's own, and also somebody else's reason for a reopening or for setting a photo aside, since that is text of theirs. New event `checklist.removed`, because `commitChange` asks for one.
Decision: a repeated command writes nothing. `choose` and `reopen` answer the state as it is now; `removeDraft` answers `{ id }` although the checklist is gone.
Decision: `attachChecklists` takes locked checklists too, writes one audit row `checklist.attach` for each, answers how many were new, and attaches none when one of them is full.
Decision: `can.reopen` is false for an API key. "Somebody else's answer" and "a holder has it" are not in `can`; the procedures say them.
Decision: the assistant's class of all three is `always`. The card of `choose` shows what both answers say, by whom and when.

Plan changes needed:
- **All later steps: 5009 was the last migration number of the track.** Whoever needs another table or column needs a new block first. No brief that I searched asks for one.
- **S12:** the type of `.get` has `reopenings`; `choose` takes the version of the answer, `reopen` that of the checklist.
- **S12b and S13:** texts for the refusals `no_second_answer`, `not_only_yours`, `belongs_to_step` and `draft`; the field for a reason of *Open again …* takes 500 characters, that of *Set aside …* 2,000.
- **S15 (KPREP1):** a history that locks must let the scan judge its needed photos first, else the lock is refused with `photo_not_checked`.
- **S16 (HOWTO, "Use a checklist from a module"):** `lockChecklist` takes `features`, and a module tries again on `photo_not_checked`.
- S09, S10 and S13 name the new table or `reopenings` already.

Deviations:
- The column is `checklist_version`, not `version` as the brief says. A restore raises every whole-number column `version`, and the app roles may not update this table (`checklist_answer_history` has `answer_version` for the same reason).
- The brief asks for a trigger or the write path to keep the rows unchanged; both do: the update right is revoked, and the guard of 5004 stands on the table.
- Outside "Owns", to wire the step in: the contract, the assistant's names, rules and texts, the catalog, the table lists of `packages/db` and the export, `reopenings.ts` (new), `openAtLock` in `save.ts`, a length for `checkedReason` in `photos.ts`, `reopenings` in `read.ts`, a message in `templates.ts` that also fits a checklist, and the isolation world.
- `packages/server-admin/test/lifecycle/archive.test.ts` was corrected, see "Red runs before the full verify".
- Existing code (rule 14): no search; the step is about our own rows. No dependency and no copied file.
- No screen belongs to this step.

Skipped: none. The step touches permissions and the K1 and K2 cases, so it needs the independent review.
