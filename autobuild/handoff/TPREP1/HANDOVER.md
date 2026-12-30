# TPREP1: hand-over (13:00 UTC, 30 December 2026)

For the track session, or whoever goes on with it. The loop is `autobuild/ORCHESTRATOR.md`; the plan `autobuild/plan.json` (22 steps), its review `autobuild/PLAN_REVIEW.md`, the state `autobuild/state.json`.

## Fixed points

- Session `session_01Mqro95wTv83u2RCH5zTywY`, branch `claude/final-build-tprep1`; chain session `session_01Mqro99bdfY6PbkSeyZdbo5` (`send_message`); check-in `trig_01C2rX9gfjY9kabjuxYyrVnr`, deleted only after the chain session says "done".
- No pull request, no merge into `main`, no agent on Fable. Every step keeps its own full verify (agreed with the chain session on 30 December; no groups).
- The environment ends a process tree after 7,200 s. The full verify therefore runs in 11 parts: `node autobuild/steps/tprep1-checks.mjs verify <id>`, then `wait <id>` until it no longer exits 3. A red run is always named in the report; the same code red twice in a part is refused.

## Between two steps

When a review agent is done: `ab.mjs pause "<why>"`, then `ab.mjs gate --wait 540`. The step closes and nothing is issued. Only now merge `main`, pick commits, change briefs; then `ab.mjs replan`, `ab.mjs resume`, `git push`, `ab.mjs next`. Never commit while a step is open: the gate puts protected files back and counts an attempt.

Merging `main`: both sides kept in `docs/DECISIONS.md`; `node autobuild/handoff/TPREP1/join-baseline.mjs` (from the root, during the merge) joins `tools/test/count-baseline.json` and the decisions; this track's own `plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md`, `FABLE_OWED.md`, `steps`, `reports` win (`git checkout --ours`); `pnpm install`; then `pnpm typecheck`, `lint`, `check` side by side.

## Where it stands (20:35 UTC, 30 December 2026)

At rest until 5 January, 21:03 UTC (usage of the week); the chain session wakes the track and names main's newest commit. Nothing runs, nothing is unsaved.

- **Closed:** S01 to S04, on `main` 44b7b2e62c; the whole verify owed for S04 is done (its report).
- **Built, not reviewed:** S07 (82351fbc22). Full verify green in all 11 parts on the first run, its gate passed, count baseline written. The run is paused **before the review of S07**: the step is open.
- **First after waking:** `ab.mjs resume`, `ab.mjs next`: the review of S07, opus high. The reviewer should know: `docs/contracts/records.md` 1.8 and 6.8 changed (frozen, record line in `docs/DECISIONS.md`); the link that is still valid is settled by the sweep's rule `last_look`: bytes put back go at the first sweep after the hour, at most about a day later, not at once, and no real S3 bucket was tried; `jobs/print-outputs-cleanup.ts` is changed outside "Owns". Its line for `FABLE_OWED.md` is written by the reviewer.
- **Only then `main`** (4695771d6c or later): after the review `pause`, `gate --wait 540`, merge, install, migrate, typecheck, lint, check, `validate`, `replan`, `resume`, push, `next`: S07b. Never with a step open until `ab.mjs` is repaired (order 1199): the gate then deletes `autobuild/plan.json`; if it happened, `git checkout HEAD -- autobuild/plan.json`, no second gate, tell the chain session.
- **Drafts, never run:** S07b and S08, `autobuild/failed/TPREP1<step>-ahead.patch`; each brief says how to begin.
- **Reds that can come back, main's:** `packages/market/test/hostile.test.ts` (20 times) and `packages/server/test/share/wired.test.ts` (5,000 ms); both are with the keeper.
- Open for S05 and later: no checklist procedure is marked `publicApi`, so an API key does not reach them yet; there is no setting for a company's language, so a title is the template's `en` name.
- For S14, only if the step writes a module file or layer (chain session, 30 December): TIP8's `composeStack` (`@erp/config/testing`, samples in `packages/config/fixtures/modules`) comes with TIP8's merge. Its rules: every record type of the layer stands in its types; the root of a page is no key of `when`; no grants on a role; a page text over 200 characters holds no word of the pack.
