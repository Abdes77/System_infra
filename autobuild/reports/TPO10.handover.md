# TPO10: hand-over, 25 December 2026 (chain F, branch claude/final-build-tpo10-f)

Chain session: `session_016RdqYhGuzd8qWTWriut11c`. Rules: `autobuild/CHAIN_F.md` on `claude/compassionate-lovelace-r7jxjf`.

**Done and reviewed (18 of 19):** S01a, S01b, S02, S03, S04, S05, S07, S07b, S08, S08b, S08c, S09, S10, S11, S12, S13, S14, S14b. Everything else is in `autobuild/state.json`.
**Next:** TPO10S15 (documents and acceptance), then the closing. Main c235e15c7 (with TPO9) was merged after S14b.
**To go on:** same session: `node autobuild/ab.mjs start`, then the loop of `autobuild/ORCHESTRATOR.md`. Another session: `node autobuild/ab.mjs takeover --lean` first. If a step was running when the account stopped, its unfinished work is in the working tree of that container only; `start` issues the step again.

**Merged:** TPO9's finished head 31a198e21 and main b0f3c081f, after S08. S08b's full verify (exit 0, 119,991 tests) ran on the merged state.
**Not merged:** later commits of `main`. It is merged once more at closing.

**Traps**
- Never change `packages/posts` here; findings for TPO9 go to the chain session.
- Every step protects `autobuild/steps/tpo10-checks.mjs`, and a gate issues the next step at once. To change a later brief: `pause`, then the last gate of the step, then edit, `replan`, commit, `resume`.
- One full `pnpm verify` takes 40 to 45 minutes here; plan a build step with its review at about 75 minutes.
- The briefs of S08 to S15 were read several times against the code and Meta's pages (`autobuild/PLAN_REVIEW.md`, the later sections). The most important live question is `ig_publish_twice`.
- Fable only for the one required review of tenant isolation, sign-in, permissions or money (orders 871, 874, 877); no step left here has one.
