# Review of TAB3S14a: the way into use and back (Review F, first part)

Model: opus

Verify: exit 0 in 5103 s

**Verdict: stands, with three repairs of mine.** Two were in the product (medium), one in the judge of KTB 7 (low). No finding is open at high. I did not see the work. I read design 5.6, 5.7 and 7.6, the product code under "the code to attack" as it is now, then the judge, the child of the harness and the points "To judge". Of the diff in my prompt I read `git show 6d157e53be`; the rest is `main`.

## What I found and changed

| | How serious | What was wrong | Repair and case |
| --- | --- | --- | --- |
| V1 | medium | R1 was half a repair. `no_winner`, `leads_differ` and `staff_first` thrown by a kind out of `undo`, `finish` or `apply` were still read as "figures or mode changed since the look": nothing was said, and the test was even confirmed. A winner that turned worse and whose undo failed so stayed in use and was given out | `isDecidedAnew` in errors.ts, asked by `kindDoes` (apply-fns.ts) and `lookAtTest` (watch-input.ts). Attack 45: a new case, and the three codes in the case of `apply` and `finish`, both homes |
| V2 | medium | R6 was half a repair. A drop between the stage of a clock that ran ahead and the winner begins at the same moment, and `stagesThatCount` took the drop's stage for the winner's own: the figures that made it win hid that it had turned worse. The same when a clock that is right set new shares in between | `stagesThatCount` (reading.ts): the stage that begins with `watch_from`, else the last of those that begin together. Attack 46: a new case, both homes; three lines in reading.test.ts |
| V3 | low | The judge of KTB 7 did not ask whether a watch that ended as `applied` was checked against the list of that step, so an engine without `mayFinish` (R2) passed | `_finished` in guard-judge.mjs, a case in experiments-guard.test.ts |

With the repairs of V1 and V2 taken out, seven cases fail. The case of V3 was not run against the old judge.

TAB2 file: packages/server/src/experiments/reading.ts: `stagesThatCount` counted a stage from before the winner when a drop or new shares lay between it and a clock that ran ahead (V2)

Frozen files: this step's own change touches none, nor did I. The two that the track changed, `packages/db/test/contract/platform-api.test.ts` and `docs/contracts/tenancy.md`, are reviewed in autobuild/reports/TAB3CONTRACT.review.md.

Own fault: the figures from before the winner came into use speak while it is watched (`stagesThatCount` answers all stages). KTB 7 saw it by rule 2, "version b is shown worse and goes on", but only in history 484 after 252 s; reading.test.ts has cases for it. A second one, a return that ends the test and leaves the thing as it was, KTB 7 saw by rule 8 in history 2 after 12 s. Both were changes of the source in the harness's children alone and are taken out again.

## What I ran, on the final code

- KTB 7 and KTB 8 with `--gate`: exit 0.
- `--only KTB7 --fault all`: 12 of 12 found, exit 0.
- `pnpm test packages/server/test/experiments packages/server-admin/test/experiments`: 1,959 passed, exit 0.
- The three isolation files, packages/experiment-rules, packages/db/test/contract, tools/kpi/test and experiment-alerts.test.ts: 3,782 passed.
- Stories: 46 for the platform, 37 for the tenant. Attacks 40 to 50 each have a passed case.
- typecheck, lint and check: exit 0 each.
- Not run: the full `pnpm verify` (the track session makes it) and KTB 6, because packages/experiment-rules did not change.

KTB7: 0 broken in 1,000 histories of 41,845 steps, seed 1811824878; totals handed in in 709, units measured in 128, a given verdict in 70; 299 kills inside a call; target met
KTB8: 0.9727 of a target (9.73 s for an answer without `fresh`, 0.01 s with it; worse figure to the undo 58.85 s on the platform, 64.08 s in a tenant's run); 208 of 208 undos left in use what they must; target met

## The questions of the brief

- **Ways out of `watching`.** Applied with `finish`, returned with an undo that stands, or stopped with a code. A return that fails is reported in every tick and the test is not confirmed, after V1 for every code a kind can throw.
- **In use, row and record.** They change in one transaction in both homes; a tenant's index row follows after the commit and is mended. A change by hand while a winner is watched is noticed only when the test ends (TAB3-V2).
- **Rule 4.** Mode and list are read under the locks on the platform. A tenant asks the platform within its change; when that fails nobody but staff applies. Origins `watch` and `kind` pass the same rule.
- **Figures.** An apply works the verdict out again over its own connection with the clock of the move, split counts included. When it differs from the look, the apply is refused and the next look decides. A wanted return is made before any figure is read. A figure that is refused or never comes lets no apply through, and the test is not confirmed. A watched winner is returned, never dropped.
- **Locks and connections.** I found no transaction that goes back up the list, asks for a second platform connection or opens a change in a change. `tickTransaction` ends a wait after 2 s; a tick has 12 to 20 s, so one held row leaves time for the others.
- **`rev`.** Every move of the watch passes the one it read; a wanted return and closing do not, as the list allows.
- **Undo.** `before` is what the kind found under its own lock. A blocked undo is told in both homes; TAB3-V3 names the gap that is left.
- **`watched_until`.** Written only for tests that were looked at, not lost, without a wanted return and with the newest list.
- **The judge.** The figures are really stored through the product or measured by it, but for the 70 histories above. It cannot see a change by hand without the lock, because the harness takes it; attacks 42 and 44 do.

## Per step

- **TAB3S08a** (platform: apply, undo): stands.
- **TAB3S08b** (tenant: apply, undo, closing): stands. Its open point, a change by hand without the lock, is repaired by R5: `replaces` is the right place, because only the kind can lock its thing.
- **TAB3S09a** (watch of the platform): stands after V1.
- **TAB3S09b** (watch of a tenant): stands after V1. `commitIn` alone is enough for a run.
- **TAB3S11, the harness**: stands after V3.
- **Repairs of S11, S12 and S13, and the merge of TAB2, in these files**: stand after V2.
- **TAB3S14a**: R1 and R6 were incomplete (V1, V2). R2 to R5 and R7 to R9 hold. I agree with the answers under "Judged:".

## For TAB3S14b:

Three points stay open, all low; what they are stands in my last message, not here, because the repository is public.

- TAB3-V1, who may end a watch: a question for S14b or part 44.
- TAB3-V2, a change by hand while a winner is watched: a question for S14b.
- TAB3-V3, telling staff at a closing: S14b, its part.

`ApplyFns` did not change its form, and nothing of the caches, procedures or alerts was changed.
