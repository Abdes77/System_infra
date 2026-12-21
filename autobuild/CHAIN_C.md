# Chain C

A third Claude account runs "chain C" (started 20 December 2026). It builds accounting tracks that
no chain owns: chain A's scope leaves accounting out (`autobuild/CHAIN.md`, "Scope from 17 December
2026"), and chain B runs only the tracks listed in its `autobuild/CHAIN_B.md`. The owner paused
accounting on 9 December 2026; the person in chain C's conversation asked on 20 December 2026 to
start the accounting tracks that need nothing unmerged and were never started.

Chain C's tracks: T18P, T17P, T16V, T15J, T15P. Each runs in a session of its own on the branch
`autobuild/tracks.json` names for it (`claude/final-build-<track id>`), started from `main`
809a598c plus this file.

A chain C track session follows `autobuild/CHAIN.md`, "A track session, step by step", with the
differences below. Where the two disagree, this file wins.

## Differences

1. **The chain session** is `session_01Mqro979HbLfCbgtLjGDPkD`. The `chain_session` of
   `autobuild/tracks.json` belongs to another account and cannot be reached: send it nothing.
2. **Only your own branch.** Push to no other branch. Do not change `autobuild/tracks.json`, the
   build tooling (`autobuild/ab.mjs`, `RULES.md`, `ORCHESTRATOR.md`, `PLANNING.md`, `kit/`), or any
   branch or pull request of chain A or chain B (pull requests 50 and 71 among them). The half-built
   accounting tracks T14E, T14C and T15V stay on chain A's branches: do not touch or copy them.
3. **Check-in.** As step 1 of `autobuild/CHAIN.md` says, with "and autobuild/CHAIN_C.md" added
   after "read autobuild/CHAIN.md" in its prompt.
4. **No Fable.** `autobuild/CHAIN.md`, "Fable reviews wait for the owner", holds: every agent the
   plan or a brief names for `fable` runs on `opus` at `high`, with its line in
   `autobuild/FABLE_OWED.md`.
5. **Verify time.** On a 4-CPU container `main`'s own `pnpm verify` takes about 1,000 to 1,200 s
   with every test passing (chain B's log, 19 December 2026), so a step gate can run out of its
   1,000 s on time alone. The OWNER line of 18 December 2026 in `docs/DECISIONS.md` applies: no
   pause and no new container for it. Rebuild the local test database and run the gate again, as
   T06B did (`docs/DECISIONS.md`, "T06B second merge of main"). If it still fails on time only,
   with every test passing, close the step with a note in its report and a line in
   `docs/DECISIONS.md` and go on. Do not `block` a step for time only: `block` skips every step
   that needs it. The limit is never raised, no test is removed or loosened, and a step with a
   failing test is never closed this way.
6. **Closing** (step 6 of `autobuild/CHAIN.md`). Do a, b and c. Then, in place of d to g:
   - Open no pull request and merge nothing into `main`.
   - Send the chain session one message: the track id, the branch's head commit, "ready", and at
     most six lines (steps done, steps blocked or skipped, KPI readings, what is not verified,
     how `pnpm verify` and `pnpm test:e2e` ended).
   - Keep the check-in and wait. If the chain session answers that `main` moved, repeat b and c
     and report again. When it answers "done", delete the check-in and stop.
7. **If the track cannot be finished**, step 7 of `autobuild/CHAIN.md` holds, without the pull
   request: say plainly in the message what is missing.
