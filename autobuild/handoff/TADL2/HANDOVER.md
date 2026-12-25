# TADL2 (LinkedIn, the binding): hand-over, 25 December 2026, 06:55 UTC

**Where it stands.** 8 of 24 steps closed, each reviewed: S01, S02, S03, S04a, S04b, S06a, S09, S09a, and S09b (outside the plan, ordered by the chain session). 16 left, first S05. Nothing is half-built. LinkedIn is
switched off; no platform was ever called.

**What waits.** S05 and all after it wait for TADS, TADM and TADR in `main` (TADH and TADK are there). What was asked of TADS and TADR, and what they took, stands in the
briefs of S05, S06, S10 and S11 and in `docs/DECISIONS.md`, "Final build, track TADL2".

**The early landing, "TADL follow-up, part 1".** The eight closed steps go into `main` first (ruling of chain E's chain session, 25 December). The code was checked on
e7a21c075 with main f4948a84c merged: independent review pass (`autobuild/archive/TADL2/reports/TADL2-part1.review.md`), browser tests 209 of 209, K1 0 leaks, the full verify
red by one known time-out outside the track (`TADL2-F1` in `autobuild/FINDINGS.md`). S09b was added afterwards (review pass, `TADL2S09b.review.md`). Since 06:38 UTC part 1 lands in a bundle of chain E, whose session merges `main`; pull request 241 left the lane. If it lands
alone after all: merge the newest `main` once more, keep both sides of
`docs/DECISIONS.md` (our section last), `pnpm install --frozen-lockfile`, then typecheck, lint, check, the tests of the changed packages and the two `--reviewed` checks (they need
the full git history).

**To go on building after that landing.**
1. The run files were moved to `autobuild/archive/TADL2/` by commit 3c37a324b. Bring them back with `git revert 3c37a324b`; the review of part 1 then goes to `autobuild/reports/`
   with the others.
2. The run is paused ("waits for TADM and TADR in main"). When all needs are in `main`: merge `main`, `node autobuild/ab.mjs resume` (another session: `takeover` first), then the
   loop of `autobuild/ORCHESTRATOR.md`.
3. Read section 6 of `steps/TADL2-contract.md` (note to the session): side by side only in a separate worktree, and the Fable readings of S18 and S19 are started by the session.
4. Briefs, plan and `SPEC.md` are changed only between steps: `pause`, close the step, change, `replan`, `resume`. A change while a step is open makes its gate fail.

5. First step of part 2, before S05's successors and before a binding is registered: a small step for two older low points of the advertising transport, LinkedIn (agreed with the chain
   session, 25 December; it has the text of all six by message; one is TADS's, order 515; three stay as they are). Red tests first, Fable review.
6. The hourly check-in (`trig_01FpsggM1cqB1oJDf6SttMmc`) is switched off while the track waits: the chain session writes when TADS, TADM and TADR are in `main`. Switch it on again then.

**Conditions that must not be lost.** `owned` looks each id of a tie up by its kind before a binding is registered; a pause of a group or a LinkedIn campaign is read back
with `readState`; managed campaigns name places in the United States only; TADS holds back a reserve for surcharges abroad, else S13 ends `BLOCKED`.

**For people.** `docs/HUMAN_TODO.md`: TADL2-4 (owner), TADL2-5 and TADL2-6 (staff).
