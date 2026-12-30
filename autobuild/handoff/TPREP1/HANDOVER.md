# TPREP1: hand-over (13:00 UTC, 30 December 2026)

For the track session, or whoever goes on with it. The loop is `autobuild/ORCHESTRATOR.md`; the plan `autobuild/plan.json` (22 steps), its review `autobuild/PLAN_REVIEW.md`, the state `autobuild/state.json`.

## Fixed points

- Session `session_01Mqro95wTv83u2RCH5zTywY`, branch `claude/final-build-tprep1`; chain session `session_01Mqro99bdfY6PbkSeyZdbo5` (`send_message`); check-in `trig_01C2rX9gfjY9kabjuxYyrVnr`, deleted only after the chain session says "done".
- No pull request, no merge into `main`, no agent on Fable. Every step keeps its own full verify (agreed with the chain session on 30 December; no groups).
- The environment ends a process tree after 7,200 s. The full verify therefore runs in 11 parts: `node autobuild/steps/tprep1-checks.mjs verify <id>`, then `wait <id>` until it no longer exits 3. A red run is always named in the report; the same code red twice in a part is refused.

## Between two steps

When a review agent is done: `ab.mjs pause "<why>"`, then `ab.mjs gate --wait 540`. The step closes and nothing is issued. Only now merge `main`, pick commits, change briefs; then `ab.mjs replan`, `ab.mjs resume`, `git push`, `ab.mjs next`. Never commit while a step is open: the gate puts protected files back and counts an attempt.

Merging `main`: both sides kept in `docs/DECISIONS.md`; `node autobuild/handoff/TPREP1/join-baseline.mjs` (from the root, during the merge) joins `tools/test/count-baseline.json` and the decisions; this track's own `plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md`, `FABLE_OWED.md`, `steps`, `reports` win (`git checkout --ours`); `pnpm install`; then `pnpm typecheck`, `lint`, `check` side by side.

## Where it stands (13:00 UTC, 30 December 2026)

- S01 to S04: closed, reviewed, pushed (4 of 22). The run is paused only for the merge of `main` and the verify below.
- S04: full verify green in 11 parts, after one named red (`packages/server/test/share/wired.test.ts`, "is kept nowhere", 5,000 ms limit; alone 4,306 ms, so it can come back). The review then changed two test files; tests of the step, typecheck, lint and check are green, the full verify was not repeated.
- `main` 44b7b2e62c is merged (30 December, 16:25 UTC; woken early by the chain session, order 1191). The 43 missing titles are traced in the report of S04: all renamed or replaced by `main`. **Owed before S07 is built:** the whole verify at exit 0 on the merge commit, named in that report.
- S07, S07b, S08: drafts, **never run**, in `autobuild/failed/TPREP1<step>-ahead.patch`; each brief says how to begin. S07's patch fails on its `docs/DECISIONS.md` hunk only; S07b builds on S04's `can.ts`, which is there now.
- Open for S05 and later: no checklist procedure is marked `publicApi`, so an API key does not reach them yet; there is no setting for a company's language, so a title is the template's `en` name.
- S07 must settle, not leave open: bytes of a released file coming back through an upload link that is still valid.
- For S14, only if the step writes a module file or layer (chain session, 30 December): TIP8's `composeStack` (`@erp/config/testing`, samples in `packages/config/fixtures/modules`) comes with TIP8's merge. Its rules: every record type of the layer stands in its types; the root of a page is no key of `when`; no grants on a role; a page text over 200 characters holds no word of the pack.
