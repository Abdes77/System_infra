# TIMPCOS06: review

The step holds. No code, test or contract was touched, by the step or by me. I corrected three documents, with added lines only.

Repairs of TIMPCOS05.review: approved
Repairs by the reviewer: documents only: `docs/HOWTO.md`, `docs/BUILD_REPORT.md`, `docs/DECISIONS.md` (findings 1 to 3)
Frozen files changed by the step: none

## Findings

1. Low, repaired. `docs/HOWTO.md` said "Errors, in this order", which was wrong in two places against records.md §6.17 and `owner.ts`.
   The `ForbiddenError` for the row with the new owner comes last, not second. `key_reused` comes before the other refusals, not last. Added: that,
   and what a caller gets for a repeat (`NotFoundError` on a retry does not mean the hand-over failed; the answer may hold another owner than the one sent).
2. Medium (honest reading), repaired in `docs/BUILD_REPORT.md`. The report and BUILD_REPORT say only the K3 list was more than a tenth
   above the start. The grouped total was too: 648.1 and 614.3 ms against 553.3 ms (17 % and 11 %). Added too: the third reading, which the gate
   took on 23 December and which `autobuild/kpi.json` holds: K3 38.1 / 610.6 ms, K6 62.9 ms / 319.71 kB. All targets are met.
   I accept the verdict for the track by reading the code: `write.ts` got only `export` words and `owner.ts` has no caller. Both sides were not
   measured on one machine. I did not edit the builder's report; its `K3:` line and `Ready message:` lack this.
3. Low, repaired. `docs/DECISIONS.md` gave 1,000 to 1,570 s for a full verify; the track's own runs took up to 1,646 s, mine 1,841 s. One line added.

## The repair of the TIMPCOS05 review

It changed one test, `packages/records/test/owner/callers-review.test.ts`, and no product code. I read it against P13, section 6 of the design and §6.17.
- Its claim is that every shipped file is read by `callers.test.ts` or by this test. I rebuilt both file filters in a script outside the repository
  and ran them over the tree: 1,504 shipped files, none unread.
- Over 2,520 made-up paths one gap showed: a package whose own folder is named `test`, `tests`, `fixtures` or `__tests__`
  (`packages/test/src/x.ts`) is read by neither for the function's name. No such package exists, and the scan for taking the whole package still
  reads it. This gap came with the repair. It is no reason to reject; whoever next edits the test can close it by matching such a folder only below the package.
- A listed caller now passes and an unlisted one is still found by `callers.test.ts`; `CALLERS` is empty and is the one list.

`owner.ts` read once more: the guard compares the locked row's `created_by` and `owner_id` with a string user id, the `update` rule holds on both rows, and
answers go through `effectivePolicy`. Nothing found.

## Checks

Verify: exit 0
1,841.4 s on 23 December, on the tree with main 869ea4c4 merged: 1,583 test files passed, 26 skipped; 63,804 tests passed, 48 skipped, 0 failed. One run, no
repeat. The copy `.tmp/timpco-verify-TIMPCOS06.json` is refreshed. I corrected documents while it ran, and ran `--only check` again after the last change: exit 0.
- The plan's checks for this step exit 0, `accept:run --strict` among them. Typecheck and lint ran in the full verify. The K3 and K6 gates I left to the
  gate, since nothing they depend on changed in this review; main's merge came after their last reading.
- The track's own tests: 8 files, 1,553 tests passed.
- After `git fetch`, main is still 869ea4c4; §6.17 is held by no other branch; no file is deleted; no migration or variable was added.

## For the chain session

- The builder's `Unmerged branches:` line was written before main 869ea4c4 was merged: its conflicts with main are settled. §6.16 is now also on ts7b.
- The ready message should give the last K3 and K6 readings and this verify count (63,804 passed, 48 skipped) in place of the older ones.
- Still owed before the merge: the Fable review of this permissions change (`autobuild/FABLE_OWED.md`). Still open for TIMPCP: design case 52.
