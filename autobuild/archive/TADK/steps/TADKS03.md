# TADKS03 · `checkPlan`, structure

## Outcome

Any value at all can be given to `checkPlan`: it answers with a typed plan or with every problem of
shape and size, and never throws. The plan comes from an AI, so hostile and broken input is normal.

## Read

- autobuild/steps/TADK-common.md
- autobuild/SPEC.md lines 114 to 121 (Q41.104)
- docs/design/part-41.md lines 1685 to 1797 (the plan's types, limits in their comments)
- packages/ads/src/plan.ts, src/model.ts; packages/workflow/src/canonical.ts;
  packages/records/src/rollup/match.ts lines 1 to 30 (imports of the hash)

## Owns

- packages/ads/src/plan.ts, src/hash.ts (new, internal: SHA-256 as hex or bytes of a value's canonical
  JSON, used by TADKS05 too), src/index.ts, test/plan-shape.test.ts, test/exports.test.ts,
  test/plans.ts (helpers that make a valid plan, for the later steps)
- docs/DECISIONS.md (new lines at the end)

## Do not change

- packages/ads/package.json, tsconfig.json, test/imports.test.ts, any other package or tool

## Interfaces

- `checkPlan(value, ctx)` and `planHash(plan)` with the signatures of design 14.4. In this step
  `checkPlan` gives `too_large` and `shape` only; TADKS04 adds the rules in `src/plan-rules.ts` through
  one call from `checkPlan`. Leave a clear place for it, not a stub that is exported.
- Order: size first (`too_large` alone, path `""`), then `shape`. All problems, in plan order, at one
  path in the order of `PlanProblemCode`. Paths are JSON pointers (`~` and `/` escaped).
- Lists that may be empty in the shape so that their own code is given later: `places`, `keywords`.
  Text lengths and counts that have a code of their own in Q41.105 or Q41.106 (`text_length`,
  `text_count`, `ads_count`, `keyword_text`) are not `shape`; say in a comment which limits of 14.4 are.

## Done when

- `pnpm test packages/ads/test/plan-shape.test.ts` passes with at least 60 cases: each member missing,
  unknown and of a wrong type at each level; each list limit met and passed; amounts -1, 1.5, over
  100,000,000,000; 30 February; `null`, a cycle, a `BigInt`, a getter that throws, a `Proxy` that
  throws, a deeply nested value, `__proto__` as a member; exactly 262,144 bytes and one more, with
  characters of several bytes
- `node autobuild/steps/tadk-checks.mjs signatures checkPlan planHash` and `... exports TADKS03` pass
- a plan given with its members in another order has the same `planHash`
- `pnpm test packages/ads/`, typecheck, lint and check pass; the report lines of TADK-common.md

## Out of scope

- Every other problem code (TADKS04).
