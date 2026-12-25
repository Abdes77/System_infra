# TS6D: hand-over (chain E, kept current; last change 25 December 2026, 12:55 UTC)

Branch `claude/final-build-ts6d-e` (chain E's copy of `claude/final-build-ts6d`; nothing goes to the old branch). Another session
goes on with `node autobuild/ab.mjs takeover --lean`, then `start`; the same one with `resume`, then `start`. The rules:
`autobuild/CHAIN.md`, "A track session, step by step"; the notes of `autobuild/plan.json`.

## State

- Every step up to TS6DS08b, and TS6DS10b and 10c, is done, reviewed and pushed (23 of 35): the engine, the abort, the cleaning, the jobs in a window, the hooks,
  the command `pnpm db:move`. `autobuild/state.json` says which step is open.
- `main` is merged up to b069e2035 (T11F included); both merges were reviewed on Fable (`autobuild/reports/TS6D-merge-main.review.md`).
- Next in plan order: 10d, 11a, 11b, 11c, 11d, 12, 13a, 13b, 13c, 14, 15, 16.

## To do between steps

- After TS6DS14 is reviewed: tell chain E's session (session_01LiNex3EWvEKm6pVDSwp3dq since 25 December) branch and head at once (track TS6E of chain F waits for it).
- **Merge main** before TS6DS15, best before TS6DS11a (tenant-lock.ts of pull request 216). The orders about it: no copy of `utcText`
  and `afterSql`; `finance.tax` stays last in the key lists; platform migrations 4030 to 4034 and tenant 1500 to 1502 are taken; every
  tenant column named `version` is renumbered by a restore. An independent review of the merge.
- **Fable reviews**: at 70 % usage or more, on opus with a line in `autobuild/FABLE_OWED.md`. TS6DS10b and 10c are set so. The week
  resets on 31 December, 21:00 UTC. Steps of the engine that the plan gave to opus are read on Fable when they change which database
  serves a tenant.
- The suites of this track run by `pnpm accept:moves`, outside the acceptance run (order 764).

## Traps

- Edit a brief or the plan only while paused with no step issued: `pause` before the review gate of the step before, then gate, edit,
  `validate`, `replan`, `resume`, `start`. After `next` it counts against the builder.
- Tests only as `pnpm test <path>` from the root, one vitest at a time.
- A verify that runs across midnight UTC can fail in `packages/db/test/registry/sealed-path.test.ts` 5b.
- The known reds of `main` stand in the rules of every brief.
- No push to a branch with an open pull request before the chain session says "at the head".

## For the closing

- The four findings for T11F are all in `main`.
- For TS10B: no type copy while the tenant has an open move. For TS7B: the staff API does not see a `crossRegion` hook. Also the OAuth
  token that may be lost when a window starts, and whatever was not verified (no hosted database was touched).
- "Ready" goes to the chain session with the `Deploy:` line; it opens the pull request.
