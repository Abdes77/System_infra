STATUS: DONE

Done when:
- shape test, at least 60 cases: `pnpm test packages/ads/test/plan-shape.test.ts`: 256 passed. It holds each member of each object missing, `undefined`, unknown and of a wrong type; each list limit met and passed; amounts -1, 1.5 and over 100,000,000,000; 30 February; `null`, a cycle, a `BigInt`, a getter and a `Proxy` that throw, deep nesting, `__proto__`; exactly 262,144 bytes and one more with characters of 1, 2, 3 and 4 bytes
- signatures: `node autobuild/steps/tadk-checks.mjs signatures checkPlan planHash`: "2 signatures", exit 0
- exports: `node autobuild/steps/tadk-checks.mjs exports TADKS03`: "3 values and every type", exit 0
- same `planHash` with the members in another order: `planHash`, "is the same whatever the order of the members" in the same test file: passes; another test compares the hash with SHA-256 of WebCrypto
- package tests: `pnpm test packages/ads/`: 4 files, 316 tests passed (`tadk-checks.mjs time 30`: 1.5 s)
- typecheck, lint, check: `node tools/verify.mjs --only typecheck|lint|check`: each "ok"

Verify: exit 0
Verify time: 1492 s
Rule 14: installed packages only: `zod` (strict objects, `z.iso.date` for days that exist), `canonicalJson` of `@erp/workflow/canonical`, SHA-256 of `@noble/hashes`, `Intl.getCanonicalLocales` for language tags. No file was copied. The JSON pointer writer is one line; no package was searched for it.
Settled details: all are in docs/DECISIONS.md. `shape` also covers limits of 14.4 that have no code of their own: the key pattern, a campaign name of 1 to 80 code points, a well-formed language tag, a country of two capitals (form only), ages in whole years. `excludedPlaces` takes at most 100. The value is read once into a plain copy, and that copy is checked and returned. What has no canonical JSON, or is over 100 levels deep, gives one `shape` problem at `""`. The order is that of the types in 14.4, with one `shape` problem per path and empty `params`.
Outside failure: TADK-F2: packages/server-admin/test/plans/billing-policies.test.ts, "edits default with the values it has; there is no procedure that removes a policy", red in 1 of 2 complete full runs, alone: passes

Runs of the full verify: the first ended with exit 1 (TADK-F2 only). The next was cut off by a restart of the machine and has no result. The one after it ran from the start and ended with exit 0. No code was changed between the first run and the last.

For TADKS04: the rules are called in `checkPlan` after `readPlan`, at the comment that names `plan-rules.ts`; `void ctx;` goes away then. `inPlanOrder` and `pointer` are exported from `src/plan.ts` (not from the index) for it. An ad group's name has no limit in the shape, because 14.4 gives none, so an empty one passes until a rule refuses it. `test/plans.ts` is meant to give a plan that also keeps the rules of Q41.105; that is not proven yet.

Deviations: none in behaviour. A list's length is checked with a refinement and not with Zod's `.max()`, because Zod 4.6.7 does not look into a list that is too long, and Q41.104 wants all problems. A value that is both over the size and has a cycle or too many levels gets whichever is met first, because it has no canonical JSON to measure.
Skipped: none
