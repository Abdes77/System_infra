# TPO10: hand-over, 25 December 2026 (chain F, branch claude/final-build-tpo10-f)

Chain session: `session_016RdqYhGuzd8qWTWriut11c`. Rules: `autobuild/CHAIN_F.md` on `claude/compassionate-lovelace-r7jxjf`.

**Done and reviewed (18 of 19):** S01a, S01b, S02, S03, S04, S05, S07, S07b, S08, S08b, S08c, S09, S10, S11, S12, S13, S14, S14b. Everything else is in `autobuild/state.json`.
**Next:** TPO10S15 (documents and acceptance), then the closing. Main c235e15c7 (with TPO9) was merged after S14b.

**Stopped at the account's weekly limit, 25 December 2026, 20:45 UTC; it opens again on 31 December, 13:00 UTC.**
- S15 is issued and being built. Its documents are written and committed as "WIP, not reviewed"; its full `pnpm verify` was started at about 20:40 UTC (log `.tmp/tpo10-verify.log`, only on that machine).
- To go on: if the log ends with `TPO10-EXIT 0`, the builder finishes `autobuild/reports/TPO10S15.md`; if the log or the machine is gone, `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`, then the builder of S15 (the prompt is what `node autobuild/ab.mjs next` prints) takes the files as they are and runs the full verify once.
- Then: gate, review of S15 (Opus, high), gate, `ab.mjs finish`, closing by `CHAIN.md` step 6 with `CHAIN_F.md` 10 and `CHAIN_C.md` 9: archive, delete `autobuild/specs/TPO10/`, merge main again, `pnpm install`, `pnpm verify`, `pnpm test:e2e`, `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`, draft pull request, "ready" to the chain session.
- No review of Fable is left in this track (board orders 871, 874, 877). Open findings: none in the package; the live tool's one open case stands in `docs/HUMAN_TODO.md` 12.TPO-8.
**To go on:** same session: `node autobuild/ab.mjs start`, then the loop of `autobuild/ORCHESTRATOR.md`. Another session: `node autobuild/ab.mjs takeover --lean` first. If a step was running when the account stopped, its unfinished work is in the working tree of that container only; `start` issues the step again.

**Merged:** TPO9's finished head 31a198e21 and main b0f3c081f, after S08. S08b's full verify (exit 0, 119,991 tests) ran on the merged state.
**Not merged:** later commits of `main`. It is merged once more at closing.

**Traps**
- Never change `packages/posts` here; findings for TPO9 go to the chain session.
- Every step protects `autobuild/steps/tpo10-checks.mjs`, and a gate issues the next step at once. To change a later brief: `pause`, then the last gate of the step, then edit, `replan`, commit, `resume`.
- One full `pnpm verify` takes 40 to 45 minutes here; plan a build step with its review at about 75 minutes.
- The briefs of S08 to S15 were read several times against the code and Meta's pages (`autobuild/PLAN_REVIEW.md`, the later sections). The most important live question is `ig_publish_twice`.
- Fable only for the one required review of tenant isolation, sign-in, permissions or money (orders 871, 874, 877); no step left here has one.
