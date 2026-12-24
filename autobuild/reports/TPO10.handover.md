# TPO10: hand-over at the pause of 24 December 2026, 07:40 UTC

Why: chain A's account pauses until Tuesday 29 December 2026, 16:00 UTC. Chain B or E may take the track over; the board says who holds it.

**Done and reviewed (3 of 15):** TPO10S01a, TPO10S01b, TPO10S02. Nothing is unreviewed, no agent runs, everything is pushed.
**Next:** TPO10S03 (Errors; Sonnet, medium), not issued and not begun.

**To go on:** same session: `node autobuild/ab.mjs resume`, then `node autobuild/ab.mjs start`, and the check-in on again. Another session: `node autobuild/ab.mjs takeover`, then `resume` (on a copied branch correct `branch` in `plan.json` first). Then the loop of `autobuild/ORCHESTRATOR.md`.

**Merged from TPO9:** e9ef4005 (pretended networks, `altMax` 1,000, `otherIds`), so TPO10S14 waits for nothing. After that merge: typecheck, lint, check exit 0; `packages/posts` and `packages/posts-wire-meta` 3,731 of 3,732 passed, the one a timeout (below). A full `pnpm verify` ran last inside S02 (exit 0, 2,535 s), before the S02 review and before this merge.
**Not merged:** main cc4631227 or later. By CHAIN.md main is merged once, at closing.

**Traps**
- TPO9 lands before TPO10. Never change `packages/posts` here; ask TPO9. When its branch is merged again, its run files come along: keep ours of `plan.json` and `state.json`, remove `autobuild/reports/TPO9*` and `autobuild/steps/TPO9*`.
- `ab.mjs` arms its guard over all briefs the moment a step is issued, and a gate issues the next step at once. To change a later brief: `pause` before the last gate of a step, then gate, edit, `replan`, commit, `resume`. Otherwise the next gate restores the brief and fails the attempt.
- A builder's full `pnpm verify` takes about 42 minutes here. Plan a build step with its review at about 75 minutes.
- `packages/posts/test/slots.test.ts`, "10,000 generated plans", set 1: timed out once at its 5,000 ms while typecheck and lint ran beside it; alone 44 of 44 pass, 2.1 to 2.7 s a set. It is TPO9's test; TPO9 was told. Not a reason to change anything here.
- Facts that changed the plan are in the briefs already (commit "later briefs corrected to the facts").
