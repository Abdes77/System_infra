# TAB3: hand-over of 30 December 2026 (stop of chain A, board order 1206)

Branch `claude/final-build-tab3-e-f-a`, draft pull request 313. The session that built here is session_016VpDmjo2t7epCjgsbtcwwR (chain A); it stops until 5 January and its check-in is deleted. Read this file, then `autobuild/steps/TAB3-session.md`.

**23 of 26 steps are closed. TAB3S14b is built and its gate passed (70edf1a715); its required review is not made.** After it only S15 (acceptance), S16 (documents) and the closing are left.

## What is green, on which commit

| What | Commit | Result |
| --- | --- | --- |
| TAB3S14a, built and reviewed | c8a2fd961a (gate passed) | full run after the review exit 0, 163,906 tests |
| `main` 37dc321c4 merged | 61f0c2518e | K1 0 leaks (4,974 cases, 164 of 164 tables); KTB4-tick 1,813 ms of 2,000 |
| TAB3S14b's own work | `git diff a26a0b0a7d 32a6ae97f9` | KTB7 0 of 1,000, KTB8 0.9421, KTB9 0 late, 12 of 12 planted faults found (the builder's readings) |
| the same with `main`, the gate | 70edf1a715 | KTB7 0 of 1,000, KTB8 0.9817, KTB9 0 late |
| `main` 44b7b2e62 merged on top | a22faf6fa5 | full local run exit 0 in 5,336 s, 174,083 tests (`autobuild/reports/TAB3S14b.verify.json`) |

GitHub's run of a22faf6fa5 (52788934100) is green but for `tests (3)`: `packages/inbox-widget-client/test/attacks.test.ts`, "only the token and the opaque cursor are ever stored", over its 5 s twice. A known fault of `main`, repaired in bundle 17 (4695771d6c); not this track's.

**Not reviewed**: everything of TAB3S14b (commits c38acb5398 and 32a6ae97f9 and the merges 61f0c2518e and a22faf6fa5). The contract changes of the track are reviewed: `autobuild/reports/TAB3CONTRACT.review.md`.

## Next, in this order

1. The required review of TAB3S14b. The run is paused before it, nothing is issued. Read the week's Fable usage: `node autobuild/steps/tab3-checks.mjs fable on TAB3S14b <usage>` under 70 %, else `… fable skip TAB3S14b <usage or unreadable>` (then Opus reviews and adds the line to FABLE_OWED.md); commit autobuild/plan.json; `node autobuild/ab.mjs resume`; `node autobuild/ab.mjs next` prints the review. Give V1 and V2 (below) to the reviewer if you can get them.
2. While that reviewer works: `ab pause`. After it one full run: when it changed code it writes `Verify: runs`; commit the state, push, GitHub's run or `bash autobuild/steps/tab3-verify.sh start TAB3S14b.review` here, write the result into the report, then the gate (TAB3-session.md, last paragraph).
3. `t3 fable off TAB3S14b`, commit, then `t3 reviewed whole`. **After it, tell the chain that holds TAB4 at once: branch and full head.**
4. Merge `main` now, between two steps (it conflicted only in FINDINGS.md and KPI_LOG.md at 4695771d6c). Code of the guard that changes after S14b's review makes the review due again (TAB3-session.md, point 6).
5. S15, S16, closing (CHAIN.md, step 6), pull request 313 out of draft, "ready" with the `Deploy:` line.

New machine: `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`, the same with `--target test` and `--target split`. A chain that goes on works on a copy of the branch: put the copy's name into `branch` of plan.json, then `node autobuild/ab.mjs takeover`.

## What waits for this track

TAB4, and behind the two TSI2 and TPO5; TAB6 too. They need S14b reviewed. New for the kinds of TAB4 to TAB6 and part 44: `ApplyFns.apply` gets `replaces`, which a kind compares again under the lock of its own thing, throwing `ExperimentError('changed_since')`; `swapFns` in packages/server-admin/test/experiments/apply-kinds.ts is the model (docs/DECISIONS.md, TAB3S14a). `current` must answer a version as it was applied, and after `finish` a process may give the old version for up to 10 seconds (TAB3S14b's report).

## Open findings (autobuild/FINDINGS.md, all low)

TAB3-F1 to F9, TAB3-V1, TAB3-V2 (in part). What V1 and V2 are exactly was sent to chain A's session, not written here, because the repository is public. None is open at medium or high.

## Traps

- **Merge `main` only between two steps** until the repaired `ab.mjs` is in `main` (orders 1162, 1199, 1203): inside an open step the gate can delete plan.json or take a file of `main` for the step's own.
- After each merge the run files must be this track's: `git diff origin/main...HEAD --stat -- autobuild/archive` shows nothing, and plan.json, state.json, SPEC.md and PLAN_REVIEW.md are as before (order 1129). They are so now.
- The counts by hand at a merge: alert rules 24 (fleet) and 35 (with the data lifecycle), tables a restore keeps 81 (76 in the second count).
- A push to this branch starts a whole run on GitHub: `[skip ci]` in the last commit when only documents changed (order 1113).
- Agents never wait for a full run; only `tab3-verify.sh start` survives the end of an agent.
- KTB4-tick has less than 200 ms of room; TAB3S14a and S14b each added short statements to the tick. S15 reads it again.

## Goes into the message "ready"

- P7, P8, P9 of part 44, section 8.1, each with file and test (autobuild/steps/TAB3-notes.md has two remarks on P8); whether this track pages records by a time (none known).
- `Deploy:` migrations platform 4320, 4321, 4323, 4325, 4326, 4327, 4329, 4380 and tenant 4322, 4324, 4328, additive, before the new code; no variable, no start-up check, new feature keys off.
- S16's points: design 7.3 and 10.1 without `replaces`; ARCHITECTURE.md does not say that a watched winner stands in for the old version; the hand-over's points above.
