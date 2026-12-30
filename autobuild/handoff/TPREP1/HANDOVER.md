# TPREP1: hand-over (08:06 UTC, 30 December 2026)

For the track session, or whoever goes on with it. The loop is `autobuild/ORCHESTRATOR.md`; the plan `autobuild/plan.json` (22 steps), its review `autobuild/PLAN_REVIEW.md`, the state `autobuild/state.json`.

## Fixed points

- Session `session_01Mqro95wTv83u2RCH5zTywY`, branch `claude/final-build-tprep1`; chain session `session_01Mqro99bdfY6PbkSeyZdbo5` (`send_message`); check-in `trig_01C2rX9gfjY9kabjuxYyrVnr`, deleted only after the chain session says "done".
- No pull request, no merge into `main`, no agent on Fable. Every step keeps its own full verify (agreed with the chain session on 30 December; no groups).
- The environment ends a process tree after 7,200 s. The full verify therefore runs in 11 parts: `node autobuild/steps/tprep1-checks.mjs verify <id>`, then `wait <id>` until it no longer exits 3. A red run is always named in the report; the same code red twice in a part is refused.

## Between two steps

When a review agent is done: `ab.mjs pause "<why>"`, then `ab.mjs gate --wait 540`. The step closes and nothing is issued. Only now merge `main`, pick commits, change briefs; then `ab.mjs replan`, `ab.mjs resume`, `git push`, `ab.mjs next`. Never commit while a step is open: the gate puts protected files back and counts an attempt.

Merging `main`: both sides kept in `docs/DECISIONS.md`; `node autobuild/handoff/TPREP1/join-baseline.mjs` (from the root, during the merge) joins `tools/test/count-baseline.json` and the decisions; this track's own `plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md`, `FABLE_OWED.md`, `steps`, `reports` win (`git checkout --ours`); `pnpm install`; then `pnpm typecheck`, `lint`, `check` side by side.

## Where it stands (10:00 UTC, 30 December 2026)

- S01, S02, S03: closed, reviewed, pushed. `main` 5656e4d24a is merged (its `FABLE_OWED.md` taken; the lines of this track are added to it).
- S04: issued next. S07, S07b, S08: drafts, **never run**, in `autobuild/failed/TPREP1<step>-ahead.patch`; each brief says how to begin. S07's patch fails on its `docs/DECISIONS.md` hunk only; S07b needs S04's `can.ts` first.
- Test baseline: 22 titles of `main` in 6 files are missing from a run of `main`'s own code; `count.mjs --compare` names them. Not this track's.
- S07 must settle, not leave open: bytes of a released file coming back through an upload link that is still valid.
- Next gap (after S04's review): merge `main` c504fa1d67 or later (the billing sweep's files take turns there). The 22 missing titles of the count baseline come with chain D's next pull request; until then they are named in reports, not repaired.
- For S14, only if the step writes a module file or layer (chain session, 30 December): TIP8's `composeStack` (`@erp/config/testing`, samples in `packages/config/fixtures/modules`) comes with TIP8's merge. Its rules: every record type of the layer stands in its types; the root of a page is no key of `when`; no grants on a role; a page text over 200 characters holds no word of the pack.
