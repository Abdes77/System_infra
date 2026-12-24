# TIMPCOS05: second independent review

The change is right and may merge. `owner.ts`, `write.ts`, `index.ts` and the clauses needed no repair. I found one problem,
in a test this step added, and repaired it.

Verdict function: approved
Verdict records.md 6.8: approved
Verdict records.md 6.12: approved
Verdict records.md new clause: approved
Verdict permissions.md 4.3: approved
Repairs by the reviewer: `packages/records/test/owner/callers-review.test.ts` (a second, hidden list of callers and a false alarm on any `/owner` path; finding R1), with one line in `docs/DECISIONS.md`

Frozen files changed by the step: `docs/contracts/records.md` (§6.17) and `docs/contracts/permissions.md` (§4.3). I changed
neither, so their hashes stand.

I took no part in the work. I answered questions 1, 2, 3 and 8 from the design, the clauses and the code before I opened
`TIMPCOS05.md` and the `TIMPCO` lines of `docs/DECISIONS.md`. I did not open the reports of TIMPCOS01 to TIMPCOS04; a search for the
print test's name (see the full verify) showed me one line of `TIMPCOS03.md`, about that test only.

## Findings

R1, low, tests, repaired. The test "no shipped file uses the function, one in a folder or with the name of a test included"
searched every shipped file and allowed two fixed names.
- A later caller with its line in `CALLERS`, as records.md §6.17 asks, would have failed all the same.
- It also failed on any import of a path ending in `/owner`. I reproduced this with an unrelated `owner.ts` in `packages/server/src`.
- Now it reads only the shipped files that `callers.test.ts` leaves out, which is what its header says. `callers.test.ts` reads the
  others and finds the same name and every path to `store/owner`. No file is left unread.
- Tried with temporary files, removed afterwards: an unrelated `owner.ts` passes; an unlisted caller fails; a listed caller
  passes; a caller in a `*.test.ts` file fails; a caller in `apps/client/src/fixtures` fails.

This repair is what the reviewer of TIMPCOS06 has to look at.

## My answers

Question 1: No. The guard needs a string user equal to `created_by` and `owner_id`, both from the row `lockRow` returned with
`for update`, so no second transaction can change them in between. No policy or kind of actor gets past it. A hand-over does move
the rights that hang on the owner, for the new owner, for colleagues of theirs and by `via` for linked records; §6.17 says so.

Question 2: Yes. `step.authorize` tests the compiled `update` rule, link branches included, on the stored row. `afterSave` runs the
same condition on the written row in the same transaction.

Question 3: No leak found. The order is that of `update`. The answer and `ConflictError.current` go through `step.row` under
`effectivePolicy`. Missing, deleted and unreadable records give the same error. Rule refusals come from the shared `checkRules`.

Question 8: Yes, all four clauses say what the code does. Both record lines name their clause and a reason, and the hashes match.

I also checked that the history backfill needs no `record.owner`, since every hand-over writes its own history row, and that a
record moved during the storage split is noted by database triggers, so a hand-over is not lost there.

## Mutants I ran myself

Each was written into `owner.ts`, run against 1,553 tests of the track, and restored (`cmp` equal at the end). All were killed: G1, G2,
G3, G5, G6, and four of my own: the `delete` rule in place of `update`; no guard when a `commandId` is sent (2 tests fail); no
guard when the new owner is the actor; the wrong old owner in the audit row. I did not repeat G4, G7 and X1 to X13 of the builder.

## Checks

All 23 checks of TIMPCOS05 in `autobuild/plan.json` exit 0 on the final tree, among them K1, K2, `test:legacy` (6,456 passed, 4
skipped), typecheck, lint and check. Check 12 was tried with this same text in place.

Verify: exit 0
1,645.6 s; 1,451 test files passed and 26 skipped; 53,572 tests passed, 48 skipped, 0 failed. It was the third full run. It started after
my last change under `packages`, and its JSON is copied to `.tmp/timpco-verify-TIMPCOS05.json`. The first two runs, on the same code, failed:
1. `tools/db/prune-test-tenants.test.ts`, one case over its 120 s limit. It deletes every closed test tenant of the shared local
   database, and my runs had left thousands. Alone it passed (40 tests, 27 s). I then emptied them with
   `prune-test-tenants.mjs --all`, which works on local test databases only.
2. `packages/server/test/isolation/print.test.ts`, case 8 twice: `print.render` over its 5 s limit, then `print.outputs.cleanup` saw
   tenant B changed, most likely by the case still running. Alone the file passed twice (17 of 17 each time). `docs/DECISIONS.md`
   records the same pair on other branches, so I take it for load, not for this change.

No test outside R1 and no limit was changed.

For the chain session: the print pair fails full runs again and again on this machine and deserves a repair of its own. The open point
for TIMPCP stands: a workflow on `updated` without `fields` or `when` starts on a hand-over.
