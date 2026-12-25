# TPO10: hand-over, 25 December 2026 (chain F, branch claude/final-build-tpo10-f)

Chain session: `session_016RdqYhGuzd8qWTWriut11c`. Rules: `autobuild/CHAIN_F.md` on `claude/compassionate-lovelace-r7jxjf`.

**Done and reviewed (6 of 16):** S01a, S01b, S02, S03, S04, S05. Everything else is in `autobuild/state.json`.
**Next:** TPO10S07 (Instagram; Opus, high), then S08, S08b (new: the account guard), S09 to S15.
**To go on:** same session: `node autobuild/ab.mjs start`, then the loop of `autobuild/ORCHESTRATOR.md`. Another session: `node autobuild/ab.mjs takeover --lean` first. If a step was running when the account stopped, its unfinished work is in the working tree of that container only; `start` issues the step again.

**Merged from TPO9:** ec29d6a12 (up to S09c, reviewed). TPO9's S09d (LinkedIn's lengths) may follow at a step boundary; it changes nothing we need.
**Not merged:** `main`. By CHAIN.md it is merged once, at closing.

**Traps**
- Never change `packages/posts` here; findings for TPO9 go to the chain session. When merging TPO9: keep ours of `plan.json` and `state.json`, drop `autobuild/handoff/TPO9.md`, `autobuild/reports/TPO9*`, `autobuild/steps/TPO9*`, keep both sides of `docs/DECISIONS.md`.
- Every step protects `autobuild/steps/tpo10-checks.mjs`, and a gate issues the next step at once. To change a later brief: `pause`, then the last gate of the step, then edit, `replan`, commit, `resume`.
- One full `pnpm verify` takes 40 to 45 minutes here; plan a build step with its review at about 75 minutes.
- S08b is reviewed on Fable at high (tenant isolation) while the account's weekly Fable usage is under 70 %; else on Opus at high, with a line in `autobuild/FABLE_OWED.md`.
- The briefs of S07 to S15 were read three times against the code and Meta's pages (`autobuild/PLAN_REVIEW.md`, the later sections). The most important live question is `ig_publish_twice`.
