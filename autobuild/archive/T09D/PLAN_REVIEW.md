# Plan review of track T09D

One round, three read-only critics in parallel, all on Opus at high (this run has no Fable; the
completeness critic that CHAIN.md puts on Fable ran on Opus and is listed in
`autobuild/FABLE_OWED.md`).

- Completeness and architecture: 1 MUST, 11 SHOULD.
- Step design: 0 MUST, 11 SHOULD.
- Model, effort and cost: 2 MUST, 12 SHOULD.

All findings were sent to the planning agent and applied (25 merged items), with three applied
differently:

- `api.keys` excluded from the test plans in T09DS01 (the step that adds the key) rather than in
  T09DS04, so a test that breaks on the new key can be repaired in the same step.
- `tools/checks/test/public-api.test.ts` runs in T09DS02's checks and inside verify, not as a
  separate T09DS05 command (T09DS05 has no separate test command any more).
- The client side of the bundle split is proven by a static import check (only
  `packages/server/src/routes/openapi.ts` may import `@erp/api-contract/openapi/*`), the server
  side by the `buildFunctions` metafile.

The main changes: the committed `v1.json` names its regeneration command when stale and the
HOWTO tells other tracks to regenerate (MUST); stronger reviews (opus/high) for T09DS01, T09DS03
and T09DS04; the acceptance run split into four cheaper-first checks with duplicates removed; the
K3/K5/K7 comparison with main; the recursive filter schema as a `$ref`; a real test of the
document-drift rule; the release step that writes the `-public` export. Notes of the planner:
`autobuild/PLAN_NOTES.md`. `node autobuild/ab.mjs validate`: valid, two warnings answered there.
