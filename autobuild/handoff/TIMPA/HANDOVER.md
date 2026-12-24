# Hand-over of track TIMPA (the AI's part in mapping, part 40, chain D)

Written 24 December 2026, 08:25 UTC, on `claude/final-build-timpa`. The rules are `autobuild/CHAIN_D.md`, then
`CHAIN_C.md` (differences 2 and 4 to 9), then `CHAIN.md`, "A track session, step by step", step 6.

## Where it stands

- All 15 steps are built, reviewed and pushed (TIMPAS01A to TIMPAS09). No agent is issued and nothing is unreviewed.
- The run is finished and archived: `autobuild/archive/TIMPA/`. There is nothing to take over with `ab.mjs`.
- `origin/main` 640ee88df is merged (535bc7fff, note at the end of `docs/DECISIONS.md`). typecheck and check pass on it,
  `frozen.mjs --reviewed` and `e2e-gate.mjs --reviewed` too. lint had two formatting errors, corrected; not run again alone.
- The findings are in `autobuild/FINDINGS.md`, TIMPA-F1 to F5.

## What comes next, in order

1. The closing `pnpm verify` runs since 08:20 UTC (`.tmp/closing-verify.log`, not in git). Without a last line `exit 0`:
   run it again whole.
2. `pnpm test:e2e`: exit 0 is needed.
3. `node tools/kpi/intake-map.mjs --step TIMPAS09` is recorded already; read again with `--print --gate`. K6 on the
   merged code: `K6_STEP=TIMPA-close pnpm kpi:k6 --gate`. The three suites:
   `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`. Commit and push.
4. Send the chain session "ready": head commit, at most six lines, `Deploy: nothing`, the readings, what is not verified.
   The reading `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive' ':!autobuild/specs/TIMPA'`
   must print nothing.
5. After "ready": no merge of main and no push until the chain session says "at the head, merge main". Then merge main
   once, run typecheck, lint, check, the tests of the changed packages (`packages/intake/`, `packages/server/test/intake/`,
   `packages/server/test/ai-eval`, `packages/server/test/ai`, `packages/api-contract`, `tools/kpi/test/intake-map.test.ts`)
   and the two `--reviewed` checks, push, tell the new head. This track opens no pull request and merges none.

## Before any run

`pg_ctlcluster 16 main start`; drop `erp_test`, then `pnpm db:setup` and `pnpm db:migrate --target test`; nothing else beside
a verify. `frozen:reviewed` needs the whole history: `git fetch --unshallow` in a new clone.

## Rulings not built

None. The orders on `packages/intake` (header currency, plan size, scales) are built: TIMPAS08B, 08C1, 08D, 08E.

## Owed to other tracks

- TIMPS1, TIMPP and TIMPL1 take over cd799445b (sent to the chain session, which passes it on; TIMPL1 was not confirmed).
- TIMPS1: a plan currency that is not the workspace's must be shown to the person before the import; `check: 'signs'` and
  `'unread'` mean "look at this column"; an empty `stillToAsk` also comes back when nobody could be asked (`dropped` then
  holds `not_asked`): ask again later with `goOn: { plan }` without the list (`docs/ARCHITECTURE.md`, TIMPA's section).
- Screens owed: none built; the import core's tracks show the proposal.

## Not verified

Quality, answer time (12 columns in 20 s at effort high) and price with a real model: there is no key
(`docs/HUMAN_TODO.md` 12.TIMP-4). KIMP2 is "not live". The stand-in's figures are a ceiling, not quality.

## Traps

- Merge main with `git -c merge.renames=false -c merge.directoryRenames=false merge`: renames once moved and deleted run files.
- For each file in conflict read `git diff origin/main HEAD -- <file>` for lines that left main's side (order 250).
  `packages/server/test/isolation/world.ts` stays main's.
- `packages/server/test/ai-eval/builder.test.ts` "plays every step" goes over 5 s beside other suites; alone it passes.
- `packages/intake/test/kpi-mapping.test.ts` prints misses of the held-out tables: send its output to a file, read figures
  only. Never open `fixtures/held-out/` or `fixtures/fresh/`.
