# TIMPV1: hand-over

Track TIMPV1 (chain D): the source interface, its test kit and Pipedrive. Branch `claude/final-build-timpv1`, pull request 154, head of the lane since 24 December 2026, 04:46 UTC. Written 24 December 2026, 08:25 UTC.

## Where it stands

- All 11 steps are built, reviewed and archived: `autobuild/archive/TIMPV1/`. No agent is issued and no plan is open, so there is nothing for `ab.mjs takeover` to take over.
- After closing: finding TIMPVM-F1 (a page with only deleted ids counted as an empty one) is repaired in `packages/server/src/intake/sources/run.ts` and reviewed: `autobuild/archive/TIMPV1/reports/deletions.review.md`.
- Main f1fd90d20 is merged. The merges and what they decided: the TIMPV1 lines "merge of main" in `docs/DECISIONS.md`.
- If you read this on GitHub, the push at the head has happened: this file is part of it.

## Checked

- On 832d9075c (main 6eb2b25d1): `pnpm verify` exit 0 in 3,616 s, 84,648 passed, 63 skipped; `pnpm test:e2e` exit 0, 191 passed.
- On e70eccd2f (main 640ee88df): typecheck, lint, check, `frozen.mjs --reviewed` and `e2e-gate.mjs --reviewed` exit 0. The suites main touched with the sources and connectors suites: 6,438 passed; `pnpm kpi:k1 --gate`: 0 leaks in 3,384 cases.
- On the merge of main f1fd90d20 (a stopping server): typecheck, lint, check, both `--reviewed` checks and the shutdown, auth, sources and connectors suites.

## What comes next

1. GitHub's `verify` and `e2e` on the pull request. A red the track caused is repaired by cause, with a review by an agent that did not see the work. A job that fails on a test this track does not touch is run again once (`autobuild/COORDINATION.md`, section 3).
2. The chain session merges the pull request; this track never does.
3. After the merge: delete the hourly check-in of this session, `trig_01RhT52rDm5E6kYagXFsReXi`.

## Rulings not yet built

None for this track.

## Owed to other tracks (written in `docs/ARCHITECTURE.md`, "Reading from a connected platform")

- TIMPVW: save all of `ReadState`, also `waitedMs` and `emptyInAll`; believe "nobody was removed" only once the read is `done`, and a lookup's `not_found` only from a source that proved the account alive (Q40.340 stays); key the deleted ids by id and set a limit for them, the runner does neither.
- Owner of `call.ts`: TIMPV1-F2 (medium, open) in `autobuild/FINDINGS.md`.
- TIMPVG and TIMPVM build on this branch: every push must be whole and passing.

## Not verified

- No real answer of Pipedrive was ever seen; everything ran against a made-up vendor. `intake.pipedrive` stays off, and no live check runs before the terms are answered (`docs/HUMAN_TODO.md`).
- Keyboard scrolling of the staff page "Connectors" in a narrow window has no lasting browser test.
- No full verify and no browser run on the merges of main 640ee88df and f1fd90d20 themselves.

## Traps

- Red by chance, seen under load: TIMPV1-F1 and F3 in `autobuild/FINDINGS.md`.
- Before a merge of main is committed, compare the lines of main that are missing (`git diff origin/main`): a merge script here once dropped main's test F-3731. `fingerprint` in `packages/server/test/isolation/world.ts` is always main's, whole.
- Main can change `callConnector` without a conflict: a new answer code needs a line in `CODES_OF_CALLS` of `run.ts`, or it reads as `refused`.
- A shallow clone fails `frozen.mjs --reviewed`: `git fetch --unshallow origin`.

## To go on in a new container

`pg_ctlcluster 16 main start`, `git fetch origin claude/final-build-timpv1`, check the branch out, `pnpm install`, `pnpm db:setup`, `pnpm db:migrate` (also `--target test` and `--target split`), then `pnpm verify` alone as `taskset -c 0-2 pnpm verify`.
