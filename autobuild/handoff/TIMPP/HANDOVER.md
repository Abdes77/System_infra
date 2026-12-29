# Hand-over of track TIMPP (profiles of known exports, part 40)

Branch `claude/final-build-timpp`. Written 24 December 2026, 08:30 UTC, in the closing. The log of the branch is newer than this file where they differ.

## Where it stands

- All 17 steps are built, independently reviewed, passed by their gates and pushed. No agent is issued.
- The run is archived: `autobuild/archive/TIMPP/` (plan, state, spec, steps, reports). `ab.mjs` has nothing left to do for this track.
- Pull request 205, at the head of the lane; GitHub's jobs on the pushed head are the gate, chain D merges.
- Merged: `main` 1a4435b2d (before it 2377b2b6f, which holds TIMPA whole, 42dad6d6b, 640ee88df, cc4631227, 6eb2b25d1, 6c663980e). Against `main` the branch adds only this track's own files and sections.
- Runs on the tree with 640ee88df: `pnpm verify` exit 1 after 2,643 s by one test of `main` (`packages/server-admin/test/plans/billing-policies.test.ts`, known in `autobuild/FINDINGS.md`: a file beside it made a plan between its two readings; alone 3 of 3 green), 85,307 passed; `pnpm test:e2e` 191 passed, 2,121 s; K1 `--gate` 0 leaks; K2 100 %; KIMP1a 100 %; K6 60.4 ms and 318.84 kB; both `--reviewed` and `report.mjs` exit 0.

## What comes next, in order

1. Done: the closing runs, green on the final tree (`docs/BUILD_REPORT.md`, last section, "Closing"). `pnpm test:e2e` and K6 ran before the last merge only.
2. Done: results written and pushed.
3. "Ready" was reported to chain D's session right after this commit. Chain D opens the pull request; this track opens none.
4. Then neither merge nor push until "at the head, merge main". At that word: merge `main` once, run typecheck, lint, check, the tests of `packages/intake`, `tools/seed` and `tools/kpi/test/crm-exports.test.ts`, the two `--reviewed` checks, push, report the head.
5. On "done" or "merged": delete the check-in `trig_01Vmxn8FATkPMLvUM4za5U18`.

## Rulings to keep

- `packages/intake` is TIMPK's and TIMPA's, `packages/intake-files` TIMPR's: only our `profile*.ts` files, our export lines and names there.
- After each merge: read what was removed from `main`'s side of every file that was in conflict; `packages/server/test/isolation` stays `main`'s, whole. K1 counts only with `--gate`.
- No vendor name and no word of the CRM template in `packages/`.

## To pass on

- TIMPS1 and the screens: `autobuild/archive/TIMPP/reports/TIMPPS10.md`, "For the chain session". For money columns take `docs/ARCHITECTURE.md` section 30 instead: two lines of that report on money are wrong (`TIMPPS10.review.md`).
- Screens owed: source picker with file drop, mapping view, preview, progress, report with undo.

## Not verified

- No real export file of any system was available (owner's line 12.TIMP-2 in `docs/HUMAN_TODO.md`). Many column names come from the notes or from memory; `templates/crm/intake/README.md` marks each.
- Nobody has judged a mapping on a screen, and no server applies a plan from a profile yet.
- `pnpm test:e2e` and K6 on the tree with `main` 42dad6d6b.

## Traps

- After a restart of the container: `pg_ctlcluster 16 main start`.
- The archived check "changed outside the track's files" demands TIMPA's line in `.dependency-cruiser.cjs` as a difference from `main`: red without a fault, since TIMPA is in `main`.
- Slow tests of this track: `docs/BUILD_REPORT.md` and `autobuild/archive/TIMPP/steps/TIMPP-DETAILS.md`.
