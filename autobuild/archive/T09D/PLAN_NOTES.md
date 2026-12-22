# Plan notes of track T09D

`autobuild/plan.json` follows the step outline of `autobuild/SPEC.md`, with six steps T09DS01 to
T09DS06, changed after plan review round 1. No step adds UI, a browser test, a migration or a
tenant table. None changes a frozen contract, tenant isolation, sign-in or permissions.

Models and reviews:
- `plan.models` is haiku, sonnet, opus: no Fable in this run. The top of the retry ladder
  (attempt 4) and the third review try are therefore opus.
- The third review try keeps the planned effort. That is why the reviews of T09DS01 (the rule of
  what an API key may reach), T09DS03 (the 365-day window) and T09DS04 (a new unauthenticated
  route) are opus at high, not medium.
- T09DS02 stays one step on opus at high, with an opus review at medium.
- T09DS05 runs on haiku at medium with no review: it runs fixed commands and repairs nothing.
- T09DS06 runs on sonnet at medium with no review and with `skip_verify`. Its checks prove every
  item: the searches, `pnpm check`, the tests that read the documents
  (`packages/api-contract/test/contract.test.ts`, `tools/checks/test/findings`,
  `tools/accept/test`), and the no-deletion diff.

Answers to the warnings of `node autobuild/ab.mjs validate`:
- **No step of kind "harden".** The track adds a meta mark, a generator, two checks and one
  static, cacheable open route that reads no tenant data. The judgment sits in the reviews at
  high of T09DS01 and T09DS04. K1 and K2 run again in T09DS05.
- **The last step is "docs", not "accept".** The run asked for the acceptance step first and the
  documents last. T09DS05 (accept) measures every KPI. T09DS06 only writes documents, with all
  code protected. It depends on T09DS01 to T09DS04 only, so it also runs when T09DS05 is blocked,
  and then writes "not measured".

Corrections to the spec, from the code as it is (the requirements are unchanged):
- **`frozen:reviewed`.** In a shallow clone, `frozen.mjs --reviewed` fails on other tracks' merge
  lines (track TOBX found the same).
  - T09DS05 first deepens the clone and tries `--reviewed`.
  - If it still fails, the fallback is `frozen.mjs` plus an empty three-dot diff of every frozen
    path against `origin/main`.
  - The report says which way it went.
- **The acceptance runs.** `accept:run` is split into four runs, cheapest first:
  1. `check:selftest`, `e2e-gate:reviewed`, `kpi:k1`, `kpi:k2`, `kpi:k6`;
  2. `test:a11y`;
  3. `verify`;
  4. `test:e2e`.

  K3, K5 and K7 are read once, without `--strict`, then compared with
  `origin/main:autobuild/kpi.json` with a tolerance. K3 is compared only when it was measured with
  a ready record index.
- **The catalog pins.** `tools/checks/pins.mjs` refuses a catalog entry that is not in
  `allowedMajor`, so T09DS02 adds `@orpc/openapi` and `@orpc/zod` there.
- **Biome reflows JSON.** T09DS02 excludes `packages/api-contract/openapi` in `biome.json`, as
  `contracts` is excluded. `public-api` compares the parsed document.
- **The recursive filter schema.** `exprNodeSchema` (and `jsonSchema`, if reached) becomes a
  `$ref` component through the generator's common schemas, and `v1.json` stays under 300,000
  bytes. The step's check asserts both.
- **A stale document.** `v1.json` goes stale whenever any track changes a `records.*` schema,
  `errors.ts` or `ProcedureMeta`.
  - The failure of `public-api` names the repair (`pnpm api:openapi`, then commit), and a
    fixture's `expect.txt` pins that text.
  - The HOWTO adds the rule "resolve a conflict by regenerating", plus a line under "After merging
    main".
- **The `-public` suffix.** Today's file-name pattern would read `…-public.json` as a tenant
  export. T09DS03 makes it a suffix, like `-admin`.
- **No `-public` export is committed** by the track, because `contracts/` is protected. The
  RUNBOOK release section gains "after a release, run `pnpm contract:export` on main and commit
  the three files". T09DS05's report hands the first export after the merge to the chain session.
- **`api.keys` and the test plans.** The key starts off, so it goes in the exclusion filters of
  `packages/server/src/testing.ts` and `packages/server/test/billing/support.ts`. This is done in
  T09DS01, the step that adds the key (the critics placed it in T09DS04). Until then the
  key would sit in every test plan, and T09DS01 can repair a test that breaks on it.
- **Serving the document.** The hosted function is one esbuild bundle. T09DS04 imports the
  document through a subpath export of `@erp/api-contract` and never from the package index.
  - Its checks prove the split: the client function's metafile holds `v1.json`, and only
    `routes/openapi.ts` names the document.
  - The route gets no row in `OPEN_ROUTE_LIMITS`, because the route-limiter test pins that list.
- **The HUMAN_TODO line of design section 8.** T09DS02 writes it, because only that step knows
  whether the oRPC documentation was reached. T09DS06 protects `docs/HUMAN_TODO.md`.
- **The feature-key test.** `packages/api-contract/test/contract.test.ts` lists every key in order
  (it is not a frozen file), so T09DS01 adds `api.keys` there.
- **Section 10 of ARCHITECTURE.** `contract.test.ts` reads its table rows as procedure groups, so
  T09DS06 adds a paragraph there and no row.
- **The reference page (Q9.8)** stays deferred. T09DS05 proves that `e2e` and `apps` are
  unchanged and that its line is in `autobuild/UI_DEFERRED.md`.
