# TPREP1: hand-over (1 January 2027, chain F)

For the track session, or whoever goes on with it. The loop is `autobuild/ORCHESTRATOR.md`; the plan `autobuild/plan.json` (22 steps), its review `autobuild/PLAN_REVIEW.md`, the state `autobuild/state.json`.

## PAUSED on 1 January 2027 (order 1343): begin here

Nothing is wrong; the usage goes to what is needed to go live. The track goes on from 5 January (chains A, C, D) or 7 January 13:00 UTC (chain F). Servers are off, the hourly check-in is deleted, no pull request is open. 9 of 22 steps are closed.

1. New container: see "Fixed points". Then set `branch` (and the session in `trailer`) in `autobuild/plan.json` if the branch changes, `node autobuild/ab.mjs takeover`, `start` (it makes a new check-in), `resume`, `next`.
2. **S10 is the open step, in phase build: its code is on the branch and final, its full verify is missing.** `autobuild/handoff/TPREP1/S10-as-built.md` holds what is left and all its report needs. Do not merge `main` before S10 is closed.
3. Close S10 (gate, review, gate), then **merge `main`** between the steps: it was 670 commits ahead on 1 January (last merged: 76bcacd23a). Afterwards compare the briefs of S10b to S17 with it, as the "Corrections" sections did before.
4. Then S10b, from its incomplete draft.

- **Numbers taken:** tenant migrations 5000 to 5009, so none of the track's range is free. Feature key `checklists.core` (off).
- **Traps:** never commit while a step is open, except before a `takeover`; after a change of code the full verify runs whole again; at the end the one Fable review is owed (the track's lines in `autobuild/FABLE_OWED.md`).

## Fixed points

- Session `session_016RdqYj3GWF94hDmHRrCwKB`, branch `claude/final-build-tprep1-f` (chain D's branch is left alone); chain session `session_016RdqYhGuzd8qWTWriut11c` (`send_message`); check-in deleted for the pause. Chain F's rules: `autobuild/CHAIN_F.md` on `claude/compassionate-lovelace-r7jxjf`, section "From 31 December 2026".
- Every step keeps its own full verify. A draft pull request only for GitHub's run or at the end; the track never merges. No agent on Fable but the one review before the merge.
- A new container: `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`, then **one test file**, before `tprep1-checks.mjs verify`: the prune fails on a test database without tables. The logs in `.tmp` go with the container, and the gate reads them: a step whose review is open then needs its whole verify again.
- The environment ends a process tree after 7,200 s. The full verify therefore runs in 11 parts: `node autobuild/steps/tprep1-checks.mjs verify <id>`, then `wait <id>` until it no longer exits 3. A red run is always named in the report; the same code red twice in a part is refused.

## Between two steps

When a review agent is done: `ab.mjs pause "<why>"`, then `ab.mjs gate --wait 540`. The step closes and nothing is issued. Only now merge `main`, pick commits, change briefs; then `ab.mjs replan`, `ab.mjs resume`, `git push`, `ab.mjs next`. Never commit while a step is open: the gate puts protected files back and counts an attempt.

Merging `main`: both sides kept in `docs/DECISIONS.md`; `node autobuild/handoff/TPREP1/join-baseline.mjs` (from the root, during the merge) joins `tools/test/count-baseline.json`, also where both sides changed one file; this track's own `plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md`, `FABLE_OWED.md`, `steps`, `reports` win (`git checkout --ours`); `pnpm install`; the list "After merging main" of `docs/HOWTO.md`; then `pnpm typecheck`, `lint`, `check` side by side.

## Where it stands (1 January 2027)

- **Closed:** S01 to S07b and S09. `main` 76bcacd23a is merged (after S06); typecheck, lint, check and the tests of what both sides changed are green on it. Its new checks: `blocks-first`, `module-catalogue`; `@erp/module-registry` and `blocks.general` (TBLK1) are now there. The new `ab.mjs` came with it.
- **Next:** S10's verify, see the top. The briefs from S07b to S11 end with a section "Corrections after the merge of main".
- **Drafts, never run:** S10b (incomplete) and S08, `autobuild/failed/TPREP1<step>-ahead.patch`; each brief says how to begin.
- **Reds that can come back, main's:** `packages/server/test/share/wired.test.ts` (5,000 ms); `packages/server/test/scim/harden.test.ts`, "T12E harden 10" (401 for 429; once on 31 December, cause not found, for the keeper); `packages/server-admin/test/lifecycle/export-moved.test.ts` (the export stays `running`; once on 31 December, cause not found).
- Open for S05 and later: no checklist procedure is marked `publicApi`, so an API key does not reach them yet; there is no setting for a company's language, so a title is the template's `en` name.
- For S14, only if the step writes a module file or layer (chain session, 30 December): TIP8's `composeStack` (`@erp/config/testing`, samples in `packages/config/fixtures/modules`) comes with TIP8's merge. Its rules: every record type of the layer stands in its types; the root of a page is no key of `when`; no grants on a role; a page text over 200 characters holds no word of the pack.
