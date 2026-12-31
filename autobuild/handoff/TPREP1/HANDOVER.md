# TPREP1: hand-over (31 December 2026, chain F)

For the track session, or whoever goes on with it. The loop is `autobuild/ORCHESTRATOR.md`; the plan `autobuild/plan.json` (22 steps), its review `autobuild/PLAN_REVIEW.md`, the state `autobuild/state.json`.

## Fixed points

- Session `session_016RdqYj3GWF94hDmHRrCwKB`, branch `claude/final-build-tprep1-f` (chain D's branch is left alone); chain session `session_016RdqYhGuzd8qWTWriut11c` (`send_message`); check-in `trig_011UpK8qmBZHKhEHoW9q6vU3`. Chain F's rules: `autobuild/CHAIN_F.md` on `claude/compassionate-lovelace-r7jxjf`, section "From 31 December 2026".
- Every step keeps its own full verify. A draft pull request only for GitHub's run or at the end; the track never merges. No agent on Fable but the one review before the merge.
- A new container: `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`, then **one test file**, before `tprep1-checks.mjs verify`: the prune fails on a test database without tables. The logs in `.tmp` go with the container, and the gate reads them: a step whose review is open then needs its whole verify again.
- The environment ends a process tree after 7,200 s. The full verify therefore runs in 11 parts: `node autobuild/steps/tprep1-checks.mjs verify <id>`, then `wait <id>` until it no longer exits 3. A red run is always named in the report; the same code red twice in a part is refused.

## Between two steps

When a review agent is done: `ab.mjs pause "<why>"`, then `ab.mjs gate --wait 540`. The step closes and nothing is issued. Only now merge `main`, pick commits, change briefs; then `ab.mjs replan`, `ab.mjs resume`, `git push`, `ab.mjs next`. Never commit while a step is open: the gate puts protected files back and counts an attempt.

Merging `main`: both sides kept in `docs/DECISIONS.md`; `node autobuild/handoff/TPREP1/join-baseline.mjs` (from the root, during the merge) joins `tools/test/count-baseline.json` and the decisions; this track's own `plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md`, `FABLE_OWED.md`, `steps`, `reports` win (`git checkout --ours`); `pnpm install`; the list "After merging main" of `docs/HOWTO.md`; then `pnpm typecheck`, `lint`, `check` side by side.

## Where it stands (31 December 2026)

- **Closed:** S01 to S05, S07b and S07 (its review repaired the rule `DETACHED` of the sweep). `main` 3156157e46 is merged; typecheck, lint and check are green on it. The new `ab.mjs` came with it.
- **Next:** S06, from its draft; its brief has two decisions of the track session (the table `checklist_reopenings`, 5009). The briefs from S07b to S11 end with a section "Corrections after the merge of main".
- **Drafts, never run:** S06 and S08, `autobuild/failed/TPREP1<step>-ahead.patch`; each brief says how to begin.
- **Reds that can come back, main's:** `packages/server/test/share/wired.test.ts` (5,000 ms); `packages/server/test/scim/harden.test.ts`, "T12E harden 10" (401 for 429; once on 31 December, cause not found, for the keeper); `packages/server-admin/test/lifecycle/export-moved.test.ts` (the export stays `running`; once on 31 December, cause not found).
- Open for S05 and later: no checklist procedure is marked `publicApi`, so an API key does not reach them yet; there is no setting for a company's language, so a title is the template's `en` name.
- For S14, only if the step writes a module file or layer (chain session, 30 December): TIP8's `composeStack` (`@erp/config/testing`, samples in `packages/config/fixtures/modules`) comes with TIP8's merge. Its rules: every record type of the layer stands in its types; the root of a page is no key of `when`; no grants on a role; a page text over 200 characters holds no word of the pack.
