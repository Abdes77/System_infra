STATUS: DONE

# TWS5S11: KWS14 who gets what, KWS15 what leaves

## Built
- `tools/kpi/knowledge.mjs` (runner, and `measureSuite` for the KPI files), `tools/kpi/knowledge/{kws14,kws15}.mjs`.
- `packages/server/test/knowledge/{kws14,kws15}.test.ts`, `tools/kpi/test/knowledge.test.ts`.
- Readings KWS14 and KWS15 in `autobuild/kpi.json` and `docs/KPI_LOG.md`; two lines in `docs/DECISIONS.md`.

## Done when

Verify: exit 0 in 1864 s

- `node tools/kpi/knowledge.mjs --only KWS14 --gate`: exit 0, `KWS14: 0 (target met; 51 cases, 0 failed)`.
- `node tools/kpi/knowledge.mjs --only KWS15 --gate`: exit 0, `KWS15: 0 (target met; 24 cases, 0 failed)`.
- `pnpm test tools/kpi/test/knowledge.test.ts`: passes (run together with the two KPI test files: 3 files, 85 tests passed; `pnpm test tools/kpi`: 25 files, 343 tests passed).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`.
- Item 4, proof that the measurements measure (each change made for the run only, then put back; `git status` shows no product file changed; kpi.json and KPI_LOG.md restored after these two runs):
  - `read.ts`, audience condition of `FACTS_SQL` replaced by `$2::text[] is not null`: `--only KWS14 --gate` exit 1, `KWS14: 26 (target missed; 51 cases, 26 failed)`.
  - `extract-gate.ts`, gate made to always pass: `--only KWS15 --gate` exit 1, `KWS15: 1 (target missed; 24 cases, 1 failed)` (the one case is the job at `off`).

## Times
- `kws14.test.ts` alone: 24.4 s by vitest, of which about 5 s is global setup; slowest case about 1.5 s.
- `kws15.test.ts` alone: 11.0 s by vitest, of which about 5 s is global setup.

## Reused
`record`/`writeReading` of `tools/kpi/lib.mjs`, `runSuite` of `suite.mjs`, `logRow` of `k3.mjs`, the knowledge test support (`knowledgeTenant`, `seedFacts`, `inChange`). Nothing generic to search for.

## Deviations
- `askModel`'s stand-in does not read `modelHooks.languageModel`, so KWS15 catches `askModel` turns with `setModelTurnListenerForTests`, and sends each reader's prompt through `runModelSteps` too, where `modelHooks.languageModel` catches it.
- `measureSuite` also counts a run with cases that did not run, or a failure outside the cases, as a broken measurement.

## Skipped
None (live models are out of scope).
