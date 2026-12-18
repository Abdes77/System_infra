No changes needed.

What I checked (diff 5a6c5291..3d1cd28b, compared with the plan commit 55d0838b9739 from `node autobuild/checks/base.mjs`; none of the reviewed files changed between the plan commit and 5a6c5291):

- `apps/client/server/index.ts` (the entry): when the file runs as the process entry, it calls `refuseUnsafeDbRole()` before it runs `await import('@erp/server')` / `'@erp/server/adapters'`. The refusal message `client API refuses to start: unsafe database role (<reason>)` and `process.exit(1)` are the same as before. `start(port)` still checks the role and then runs the egress check and the server (`listen`). The exports (`app`, `brandingColors`, `start`, `shutdown`, `SHUTDOWN_GRACE_MS`) and the `createApp(` call that one-reporter reads are unchanged. `isEntry` is the same test as before. `assertSafeDbRole` (packages/db/src/role-safety.ts) reads only the environment, and nothing loads env files, so checking before the server loads checks the same thing. The five test importers of the entry, run together: 51/51 passed. tools/dev/stack.mjs and tools/rehearse/upgrade.mjs start the file as the entry the same way as before. This is the step's one sensitive change; TVSP2S04 reviews it independently.
- implies.test.ts: the seed, `n < 4_000;`, the universe and every assertion are unchanged. The `vi.mock` of `../../src/expr/schema.ts` is the module that `check.ts` imports. It memoizes the pure `parseExpr` per input object and never keeps a refusal. `checkExpr` still types and plans the rule, and `evaluate` still runs on every one of the 60 records. Neither `checkExpr` nor `checkNode` mutates the parsed doc, so a kept answer is equal to a fresh parse. No work moved into a hook. The product cause, in guarded `evaluate.ts`, is correctly sent to the chain session.
- cli.test.ts: `CASE_MS = 90_000` and every assertion are unchanged. For capture and sweep only, the case points the connection URLs at a `createScratchLayout('clicap')` copy. In a `finally` it drops the captures, restores the environment and drops the copy. `afterAll` now also checks those scratch captures are gone. `capture.ts` reads `process.env` at call time, so the capture really dumps the scratch copy. After the runs there were no `erp_trst1_clicap*` or `erp_rstcap_*` databases left.
- ready-route.test.ts: outside "Owns", but recorded as a Deviation. It was needed for the `test:split` gate. Four seam cases pass `env: oneDatabase()` (only `DISPATCH_TENANT_DATABASE_URL_<ID>` is removed; I checked the regex against packages/db/src/env.ts). One assertion was added and none were changed. It passes 22/22 under `pnpm test` and under `ERP_TEST_ENV=split`.
- Each test file run alone with `--reporter=json --outputFile.json=.tmp/tvsp2/s03-review-<name>.json`. Compared per file with `tools/test/count-baseline.json` (`count.mjs --compare` on a one-file report fails only on the other files it lacks):
  - implies 3/3, longest 0.68 s;
  - cli 23/23, longest 3.26 s;
  - request-path 25/25;
  - ready-route 22/22;
  - every baseline name is present.
- The four-file "Done when" command: 4 files, 67/67 passed.
- `biome check` on the 4 changed files: no fixes.
- guards: ok.
- loosening: ok, flags 0 -> 0.
- No frozen contract file changed.
- No copied third-party file.
- No harness run: I changed no test.
- `node autobuild/checks/clean-db.mjs` ran last: erp_test rebuilt.
