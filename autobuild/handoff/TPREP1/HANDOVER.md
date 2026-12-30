# TPREP1: hand-over (08:06 UTC, 30 December 2026)

For the track session, or whoever goes on with it. The loop is `autobuild/ORCHESTRATOR.md`; the plan `autobuild/plan.json` (22 steps), its review `autobuild/PLAN_REVIEW.md`, the state `autobuild/state.json`.

## Fixed points

- Session `session_01Mqro95wTv83u2RCH5zTywY`, branch `claude/final-build-tprep1`; chain session `session_01Mqro99bdfY6PbkSeyZdbo5` (`send_message`); check-in `trig_01C2rX9gfjY9kabjuxYyrVnr`, deleted only after the chain session says "done".
- No pull request, no merge into `main`, no agent on Fable. Every step keeps its own full verify (agreed with the chain session on 30 December; no groups).
- The environment ends a process tree after 7,200 s. The full verify therefore runs in 11 parts: `node autobuild/steps/tprep1-checks.mjs verify <id>`, then `wait <id>` until it no longer exits 3. A red run is always named in the report; the same code red twice in a part is refused.

## Between two steps

When a review agent is done: `ab.mjs pause "<why>"`, then `ab.mjs gate --wait 540`. The step closes and nothing is issued. Only now merge `main`, pick commits, change briefs; then `ab.mjs replan`, `ab.mjs resume`, `git push`, `ab.mjs next`. Never commit while a step is open: the gate puts protected files back and counts an attempt.

Merging `main`: both sides kept in `docs/DECISIONS.md`; `node autobuild/handoff/TPREP1/join-baseline.mjs` (from the root, during the merge) joins `tools/test/count-baseline.json` and the decisions; this track's own `plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md`, `FABLE_OWED.md`, `steps`, `reports` win (`git checkout --ours`); `pnpm install`; then `pnpm typecheck`, `lint`, `check` side by side.

## Where it stands

- S01, S02: closed, reviewed, pushed. `main` 79c123d8e2 is merged.
- S03: being built; its second full run (parts 1 to 4 of 8 green). The first run was red in `tools/seed/platform.test.ts` because of the step's new feature key; repaired, then begun anew.
- Next gap (after S03's review): merge `main` 5656e4d24a or later. It holds the six test repairs named by the chain session and the repair of `shared-list.test.tsx`; the pick 5c9b07e540 (ads-wire-google) gives way to main's version.
- S04, S07, S07b, S08: written ahead, **never run**: `autobuild/failed/TPREP1<step>-ahead.patch`, each brief says how to begin ("Begin here"). They were written on the drafts of S02 and S03, so the code in the tree wins. The second work copy `/home/user/tprep1-next` holds them as local commits and is not pushed.
- S07 must settle, not leave open: bytes of a released file coming back through an upload link that is still valid.
