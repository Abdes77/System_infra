> Closed on 31 December 2026: all steps are done and the run is archived here. What follows is the state of 30 December, kept as it was.

# TBLK1: hand-over, 30 December 2026, 17:45 UTC

Stopped by board order 1206 (chain A rests until 5 January 2027, 16:00 UTC); released to the chains that build on. Branch `claude/final-build-tblk1`, draft pull request 296 (not in the lane; its text is of step 4). The run is paused (`ab.mjs pause`), no agent and no run of this track is going, the check-in is deleted. `LOG.md` beside this file is the running log.

## Where the steps stand

| Step | State | Whole verify, green |
| --- | --- | --- |
| S01 to S06 | done, reviewed | S01 before its review's fixes, S02 to S04 on the built commit, S05 and S06 on the reviewed code; all on the build machine |
| S07 | code complete, accepted by three reviews; `ab.mjs` lists it as `review: dropped` | GitHub run 52764464508, every job, on 075541f4ba |
| S08 | built, gate green on 66edc48835; **review cut off, no report** | **none yet** |
| S09, S10 | not begun | S09 may share the run of S08 |

- **S07, the label is misleading:** the gate on this machine was red three times: once a whole verify with a real fault (repaired), twice on time in tests of other tracks. The script then gave up the review and kept the code whole. The red command was green afterwards on the merged code (`autobuild/reports/TBLK1S07.gate-after.md`). The final report has to say both.
- **S08, unfinished:** the last commit holds three edits of the reviewer who was stopped (`tools/checks/blocks-first.mjs`, its test, a line of `docs/DECISIONS.md`): with a main that cannot be read, the sentence offers only the TBLK12 line. **Work in progress, not reviewed, its tests not known to have run.** A fresh reviewer judges them with the rest of 14d3b3045c..66edc48835.

## Next

1. `git fetch --unshallow origin` (else `frozen.mjs --reviewed` fails), `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`. On a copy of the branch: `branch` in `autobuild/plan.json` and `BRANCH` in `autobuild/steps/tblk1.sh` name the copy.
2. `node autobuild/ab.mjs takeover`, then `resume`; the open action is the review of S08. Not tried: how `takeover` treats the edits already committed.
3. After the review: main merged (below), then S08's one whole run: `bash autobuild/steps/tblk1.sh may-push`, `publish TBLK1S08`, `await TBLK1S08` on GitHub, or `start` and `await` here (about two hours). Read its end before `ab.mjs gate`: a gate on a red or missing run costs one of three attempts.
4. Before S09 is issued (pause, edit, `replan`, `resume`): in `autobuild/steps/TBLK1S09.md` KB4 is measured against the main merged by then (341.15 kB at 44b7b2e62c, this track 341.77), and the `Deleted files:` command needs `--no-renames`.
5. S09, S10, then the closing of `autobuild/CHAIN.md`, step 6. The commits of the closing are written without `[skip ci]`, or the last head gets no run.

## Traps

- **Merge main only between two steps** until the repaired `ab.mjs` is in main (board 1199, 1203, 1204). Main is merged up to 44b7b2e62c. The next merge conflicts in `autobuild/FINDINGS.md` and `docs/DECISIONS.md` (keep both sides); this branch holds two commits of the keeper picked from bundle 17 (7072eb1b88, 8469910ce1), which main now has too. `autobuild/archive` was compared with 44b7b2e62c: no difference.
- After each merge: `node tools/checks/blocks-first.mjs` (a line for each coded screen main brought, design part 60 section 11, then the ceiling), `module-catalogue.mjs`, `frozen.mjs --reviewed`.
- `ab.mjs gate` says `"result": "pass"` also when it gave up the review: read `review` and `note`.
- This machine: tests near 5 s fail under load. `tblk1.sh lanes` runs one lane after the other with `VITEST_MAX_WORKERS=2`.
- `ab.mjs` pushes with `[skip ci]` (the plan's `commit_trailer`); only `publish` starts a run, and only when something is new to commit.

## Open, for others

- TBLK2S06 and TBLK11: staff procedures have no `effect` in their meta; the catalogue refuses a staff part without one. TBLK3S01 needs `packages/config` allowed to import `@erp/module-registry/names`; TBLK2 adds the dependency to `packages/api-contract` and `packages/runtime`. Details: `autobuild/reports/TBLK1S08.md`.
- The guard `call` (`apps/*/src/module-call.ts`) is to be read again on Fable with TBLK2S11 (plan, notes).
- Findings TBLK1-F1 to F4 in `autobuild/FINDINGS.md`; F3 (`billing-policies.test.tsx`) and two parts of F4 (`judge.test.ts`, `alert-rules.test.ts`) were open when last looked at.
- Not proven in S08's trial: the staff side of the combined sketch had no clean run.
