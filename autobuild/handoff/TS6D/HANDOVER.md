# TS6D: hand-over (chain A, 29 December 2026, 14:50 UTC)

Branch `claude/final-build-ts6d-e-a` (chain A's copy of `claude/final-build-ts6d-e`; nothing goes to the older branches). The run is
**paused** until the points under "First" are done; the same session goes on with `resume` and `start`, another one with
`node autobuild/ab.mjs takeover --lean`. New container: `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`,
`pnpm db:setup`. The rules: `autobuild/CHAIN.md`, "A track session, step by step", and
`autobuild/handoff/START_29DEC.md` on `claude/final-build`. The hourly check-in is trig_01JqS6xPr9Rf8Jskt7aBmKer.

## State

- 24 of 35 steps are done, reviewed and pushed: everything up to TS6DS08b, and 10b, 10c, 10d. No step is half built.
- `main` is merged up to 5067f0a71 (bf979880d and the repairs after it, up to 6b0a4748f). Typecheck, lint, check and
  `pnpm kpi:k1 --gate` exit 0 (0 leaks). No full `pnpm verify` on this merge (it is run once, at the end of the track). Report:
  `autobuild/reports/TS6D-merge-main-5.md`.
- **The merges of fd342940e (e74f56b2d) and of 5067f0a71 have no independent review yet.**
- Next in plan order: 11a, 11b, 11c, 11d, 12, 13a, 13b, 13c, 14, 15, 16.

## First, in this order

1. One independent review of both merges (286d1ea90 holds the first, 6b0a4748f the second), by an agent that did not see the work:
   tenant isolation and sign-in, so on Fable at high under 70 % usage (62 % on 29 December, 14:40 UTC; the account's own week was
   at 99 %, so it waits for the reset at 16:00 UTC). It looks above all at what "Independent review" and the findings of the
   reports 4 and 5 name. `node tools/checks/frozen.mjs --reviewed` needs the full history (`git fetch --unshallow`).
2. The briefs of 11a to 16 corrected by "Briefs that no longer match" of report 5 (opus, high), then `validate`, `replan`, `resume`,
   `start`. The commit "TS6D: briefs corrected" says it is done.

## To do between steps

- After TS6DS14 is reviewed: tell the chain session (`@parent`) branch and head at once (track TS6E waits for it).
- **Fable reviews**: planned for 11a, 11b, 11d and 14; read the usage before each (at 70 % or more: opus, and a line in
  `autobuild/FABLE_OWED.md`). Owed and to be done again on Fable after the reset: TS6DS10b, TS6DS10c.
- TS6DS14 must settle the audit row of a member change when a window opens in between (its brief says how).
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
