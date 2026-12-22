# Plan review notes of track T13E (chain B)

## Chain B

- No Fable anywhere. `plan.models` is `haiku, sonnet, opus`, so the strongest model is opus: a
  retry on attempt 4, a third review try and a rescue replan all run on opus (a rescue replan at
  high). The orchestrator always passes the model the action prints. Every review the spec put
  on Fable (T13ES02, T13ES03, T13ES07) runs on opus at high by a fresh agent that did not see the
  work; this is the independent review of isolation, sign-in and permissions. No effort max. No
  FABLE_OWED line: chain B runs no Fable pass.

## Validator warning, answered

- "the last step should be kind accept": the chain-B order puts the acceptance (T13ES08) before
  the documents (T13ES09, added lines only). T13ES09 changes no code (every code path is
  protected), runs `pnpm check`, the documents check and the runbook check, and has an opus
  review, so nothing the acceptance measured can change after it.

## Round 1 (three critics), each finding

- A. Applied. One rule in T13ES02 rule 2: allowed objects are given whole (ids referenced inside
  allowed); other kinds are never listed or described; `record_types` only with `record_type` or
  `field` (workflow-only callers get none). T13ES06's case mix (pages-only for pages without a
  type, `all` for list/form/detail pages and workflows) and T13ES07's matrix assertion follow it.
- B. Applied. T13ES03 owns (added lines only) the ARCHITECTURE section 10 row (worded like the
  `builder` row so `/grant \`(\w+)\`/` matches nothing), the feature-key list of
  `packages/api-contract/test/contract.test.ts`, both exclusion lists of
  `packages/server/src/testing.ts`, `billing/support.ts` and the `spends` list of
  `billing-stage/matrix.test.ts`.
- C. Applied. `docs/DECISIONS.md` has a new heading `## Final build, track T13E` with the
  "T13E plan:" lines (all planner choices, this round's included); every brief's standing rules
  say to append under that heading.
- D. Applied. T13ES05: only a generic `countDailyKey` in `packages/server`; `STAFF_AI_DAILY_LIMIT`
  and the staff key in `templates-ai.ts`; a spy test that `getTenantDb` is never called; build
  effort high. The owner check refuses the word "staff" in the code of `ai-limit.ts`.
- E. Applied. T13ES02a: the stand-in reuses `scriptedStep`/`stepIndex`/`mockTurn`; `modelId`
  kept, no `model` field; `onStep` and the test listener get each step's real SDK prompt; tools
  from a factory called once per run; a test with `refusal: 'primary'` after a tool call;
  reviewer focus (eu refuses before any request, inbox unchanged).
- F. Applied. `proposeDraftOps` returns `block_settings` issues (schema of `block-catalogue.json`
  through the installed zod's `z.fromJSONSchema`) for the repair round; `opsApplyClean` requires
  every block node's settings to pass; DECISIONS line (the browser `validate.ts` is deferred).
- G. Applied. `autobuild/checks/t13e-lib.mjs` gives the merge base; owner, docs and KPI checks and
  T13ES08's inline checks compare with `git merge-base HEAD origin/main`; start KPIs are read
  there; `t13e-kpi-compare.mjs` compares values with tolerances (K6 shell ≤ +1 %, navigation p95
  ≤ ×1.2, K5 ≤ ×1.2, K3 ≤ ×1.2, K7 ≥ start) besides the pass flags.
- H. Applied. `pnpm test packages/server/test/permissions/ai-builder-grants.test.ts` is an
  explicit T13ES08 check and report row; K2's `how` reworded; DECISIONS line.
- I. Applied. T13ES02 moves `grantOfKind`, the feature constants, `forbiddenOp`'s kind
  resolution and `featureIssue` unchanged into `packages/server/src/config-edit-rules.ts`
  (re-exported by `procedures/builder.ts`, `builder-grants.test.ts` unchanged and protected); the
  live view is `effectiveConfig` over `materialize`; `applyOps` gets `base` and `patches` as the
  store passes them (tenant: published document, `patches: true`, checks on the whole document,
  supplied by T13ES03; template: the store's base, `patches: false`, supplied by T13ES05).
- J. Applied. T13ES03's grant test names its features (`builder`, `ai.builder`,
  `workflows.core`, `builder.theme`, `views.core`) and focus `any`.
- K. Applied. The catalogue is imported with `with { type: 'json' }` (as `emails/text.ts`);
  `biome.json` excludes the generated file (T13ES01 owns `biome.json`); the check is measured
  under 5 s.
- L. Applied. `BUILDER_FOCUSES` in `@erp/config` (T13ES02), used by the server, both contracts
  and the builder; T13ES04's `Proposal` is derived from the contract output type; the
  `Builder.tsx` line 44 fallback (no features, so no `propose`) is noted with a DECISIONS line.
- M. Applied. Per-step `protect` adds each brief's "Do not change" items
  (`builder-grants.test.ts`, `adapters/model.ts`, `procedures/ai.ts`, `src/inbox`, `test/inbox`,
  `cases/chat`, `server-admin` `coverage.test.ts` and `audit.ts`, the existing builder test
  folders, `packages/server/src` for the evaluation step).
- N. Applied. T13ES09 depends on T13ES01-T13ES07, stays after T13ES08, `skip_verify` with
  `pnpm check` among its checks, review opus at medium.
- O. Applied. T13ES08 starts with the state check (reviews of T13ES02a, 02, 03, 05, 07 applied)
  and `git fetch -q --unshallow origin || true; node tools/checks/frozen.mjs --reviewed`, BLOCKED
  at once if either fails; dropped reviews are listed in the report and FINDINGS; no `verify` in
  `accept:run` (DECISIONS line); one `accept:run --only <id> --strict` check per suite, cheap
  ones first, then `test:a11y`, then `test:e2e`; long suites run once, in the background.
- P. Applied. T13ES04 has no review; T13ES05's reviewer reads its diff; it is not in the
  review-applied list.
- Q. Applied. Test titles "T13E case 1, 2" (T13ES02), "3" (T13ES03), "4" (T13ES05); T13ES07's
  checks grep for all four.
- R. Applied. Every brief's standing rules: no full verify in the foreground (about 1,100 s);
  `node tools/verify.mjs --only typecheck|lint|check` plus the Done-when tests; on a verify
  timeout with no failing test, change no code, rerun Done-when, report, finish.
- S. Applied. Gate checks that only rerun test files verify runs are dropped (they stay in
  Done-when); kept: owner check, `ai-tasks`, the catalogue check and selftest, content checks,
  `kpi:k1`/`kpi:k2`/`kpi:ai --gate`, the case-title grep.
- T. Applied. Time budgets in Done-when (via `node tools/test/count.mjs --slowest`):
  `builder-help` plus the matrix under 15 s, the grant rows under 30 s; the matrix covers only
  the allowed-kind sets that can occur.
- U. Applied. "Reviewer focus" sections in T13ES02a, T13ES03, T13ES05 (with T13ES04's diff) and
  T13ES07.
- V. Applied. T13ES06 names `test:pwa` (timeout 240 s, measured 29.8 s) as the suite to lower if
  `kpi:ai` needs room, and a Done-when "`pnpm kpi:ai` under 80 s, or the DECISIONS line".
- W. Applied (section "Chain B" above).

Rejected:
- Pausing until TVSP2 merges, or moving containers, when verify is slow: the owner's rule of 18
  December is to re-run once, note it and continue, never to pause for that.
- Raising `max_attempts`: it stays 4 (CHAIN.md).
- Editing `autobuild/ab.mjs`: it is tooling a track does not edit; `autobuild/FINDINGS.md` got the
  line "ab.mjs does not rerun a timed-out verify gate" instead.

## Choices that differ from the spec's outline (from the first draft)

- New step T13ES02a (extends `runModelSteps`; ids of the spec kept).
- T13ES02 depends on T13ES01; T13ES05 on T13ES04.
- T13ES04 on sonnet at high without its own review.
- Q13.57 and Q13.62 kept in `plan.requirements`, covered by T13ES04's hook and T13ES08's owner check.
- `--floor` without `--raise`; K4 only if a migration was added.
- Case folder `cases/builder.propose/`.

## Planner's checks

`autobuild/checks/t13e-lib.mjs` (merge base), `t13e-owner.mjs` (no e2e change, no new `.tsx`,
nothing under `assist/`, migrations only 1340-1349, no `@anthropic-ai/*`, `builder-help.ts` on
`runModelSteps` and never `generateText`, nothing named staff in `ai-limit.ts`, the UI_DEFERRED
row kept), `t13e-kpi-compare.mjs` (tolerances against the merge base; K1, K2, KX1, KX2, KX7 at
target), `t13e-docs.mjs` (Q13.64 words, the T13E DECISIONS heading, added lines only).
