# TS6D: hand-over (chain A, 30 December 2026, 13:00 UTC)

Branch `claude/final-build-ts6d-e-a` (chain A's copy of `claude/final-build-ts6d-e`; nothing goes to the older branches). The run
goes on in the loop; the same session goes on with `start`, another one with
`node autobuild/ab.mjs takeover --lean`. New container: `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`,
`pnpm db:setup`. The rules: `autobuild/CHAIN.md`, "A track session, step by step", and
`autobuild/handoff/START_29DEC.md` on `claude/final-build`. The hourly check-in is trig_01JqS6xPr9Rf8Jskt7aBmKer.

## State

- 27 of 32 steps are done, reviewed and pushed: everything up to TS6DS11d; milestone 3 is closed. 13a and 13b are folded into 13c.
- `main` is merged up to e7da8fba1 (6024badd3). The merge of 18e051dd6 is reviewed; **the independent review of the merge of e7da8fba1 is
  owed at closing**, together with the last merge.
- Next in plan order: 12, 13c (with 13a and 13b), 14, 15, 16. TS6DS14 must refuse `cross_region` before the track lands.
- In 13c: one agent per brief; after the reports of 13a and 13b one commit each with exactly the subject `TS6DS13c: 13a built` and
  `TS6DS13c: 13b built` (the checks look for them). A repair of the engine or of `kpi:move` after the full reading needs a new full reading.
  In 15: no commit between its first command and its gate.
- A step: build, review (its report kept), one full verify on the reviewed tree, then the build gate and the review gate.
- **The full verify of a step** is run by the session, not by an agent: every job green on GitHub on the track's draft pull request
  (order 1031; not while the lane waits for machines), or here in eleven parts (about 2 hours). A report gets `Verify: exit 0` only then.

## To do between steps

- After TS6DS14 is reviewed: tell the chain session (`@parent`) branch and head at once (track TS6E waits for it).
- **Fable reviews**: planned for 14 and for the merges of main; read the usage before each (at 70 % or more: opus, and a line in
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
