# TWS5S11 · KWS14 and KWS15: who gets what, and what leaves

## Outcome

Two commands measure what this track promises:

| KPI | Target | Command |
| --- | --- | --- |
| KWS14 | every registered reader, facts of both audiences, two tenants, every setting: 0 facts it may not have | `node tools/kpi/knowledge.mjs --only KWS14 --gate` |
| KWS15 | the requests to the model caught by the stand-in: 0 characters of the knowledge base at `off`, 0 internal facts at `public` | `node tools/kpi/knowledge.mjs --only KWS15 --gate` |

1. **The runner** `tools/kpi/knowledge.mjs [--only <ID>[,<ID>]] [--gate]` loads one file per KPI from `tools/kpi/knowledge/` (`kws14.mjs`, `kws15.mjs`; the name is the id in
   lower case), each exporting `{ id, target, measure }`, `measure()` → `{ value, pass, detail }`. It finds the files by reading the folder, so that TWS11 and TWS16 add a file and
   touch no other. Readings through `record` of `tools/kpi/lib.mjs` into `autobuild/kpi.json` and a row of `docs/KPI_LOG.md` (`logRow` of `k3.mjs`, step from `KWS_STEP`). Unknown id: exit 2 with the
   known ones. A measurement that broke: `value: null`, exit 1. With `--gate` a missed target: exit 1.
2. **The measurements are test files** in `packages/server/test/knowledge/`, run by `runSuite` of `tools/kpi/suite.mjs` (as K1), so `pnpm verify` runs them too; the value is the number of failed cases, and
   fewer cases than the minimum is a failure:
   - `kws14.test.ts`: for every entry of `KNOWLEDGE_READERS` (read from the code, never written out; a reader added later is measured at once) and `off`, `public`, `all`: ask
     everything at once, core, every category, and searches with words only the forbidden facts hold. Two tenants with the same words, each fact of the second and each internal fact
     carrying a mark of its own; archived facts, hidden pictures, another tenant's profile, website and pages. What is allowed is worked out in the test from `speaksTo`,
     `toModel` and the setting by a table of its own, not by `mayLeaveAt`. No forbidden mark in the whole answer as JSON, and every allowed fact there (an empty answer to all would
     pass otherwise). Also `coreFacts`, `retrieveKnowledge` and `knowledge.search`. The test's own table knows no
     case in which a reader without `toModel` feeds a model. At least 40 cases.
   - `kws15.test.ts`: the stand-in for the model (`extractHooks.ask`; `modelHooks.languageModel` for calls through the adapter) keeps every request whole. For each reader with `toModel` and each setting (a reader without it has no request here: none may be made for it): its
     answer put into a prompt and sent through `askModel`; the job `knowledge.extract` through its handler for a page, with public and internal facts already known. Count in system text, messages and tool
     definitions: at `off` 0 characters of any fact, title, profile value or page text, and no call from the job; at `public` 0 marks of internal facts; at `all` internal marks only for
     `assistant`. At least 21 cases.
   Both seed one world in `beforeAll` and take about 20 s or less each (times in the report).
3. `tools/kpi/test/knowledge.test.ts`: arguments, unknown id, a broken measurement, a missed target with and without `--gate`.
4. Prove that they measure: remove the audience condition from one statement of `read.ts` for a moment (KWS14 must fail), and let the gate of `extract-gate.ts` always pass (KWS15 must fail). Put both
   back and write the two results into the report.

## Read

- `autobuild/steps/TWS5-common.md`
- `tools/kpi/{lib,suite}.mjs`, `tools/kpi/k1.mjs` lines 60 to 200, `tools/kpi/limits.mjs` lines 1 to 110, one small file of `tools/kpi/test/`
- `packages/server/src/knowledge/{read,readers,extract-gate}.ts`; `packages/server/test/knowledge/{support,read.test,extract-gate.test}.ts`; `packages/server/src/adapters/model.ts` (`askModel`, `modelHooks`)

## Owns

- the runner, `tools/kpi/knowledge/{kws14,kws15}.mjs`, the three test files, readings in `autobuild/kpi.json` and `docs/KPI_LOG.md`

## Do not change

- Product code: a failure here is a leak; report it `BLOCKED` with the case, do not bend the measurement. `tools/kpi/lib.mjs`, `suite.mjs`, `tools/accept/suites.json`.

## Done when

- `Verify: exit 0` (common file) is in the report
- both commands of the table exit 0 with the value 0
- `pnpm test tools/kpi/test/knowledge.test.ts` passes
- the report holds the results of item 4

## Out of scope

- Speed (TWS5S12); the inbox's replies (TWS5S13 adds their cases); live models.
