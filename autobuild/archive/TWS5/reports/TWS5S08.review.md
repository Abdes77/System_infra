No changes needed.

Review of TWS5S08, procedures: the audience of a fact, and the profile (3e9e6a619..6073c1f57).

## What I checked

- **Meta.** `knowledge.profile.get` and `.update`: feature `knowledge.core`, scope `tenant`, grant `customize`, effects `read` and `change`. The meta of
  the existing procedures is unchanged; no feature key was added.
- **Origin and tenant.** The update input holds only `expectedVersion` and `fields`, each field a bare value or null. The schemas drop unknown members at
  every level, also inside `address` and `hours`. The handler sets `from: 'person'` and `url: null`; `saveProfile` sets the time. The tenant is the
  context's database handle.
- **Refusals.** A wrong value is `VALIDATION` at `fields.<name>` and nothing is written; a stale version, null when a profile exists and a number when none
  exists are `CONFLICT`. Two first writes at once: the second merges again under the lock and gets `CONFLICT`. `knowledge_profile_invalid` and
  `knowledge_invalid_audience` have catalog texts.
- **Answers.** `itemOut` answers `audience` and `takenAt` for all five fact procedures; `knowledge.search` still answers four fields. No answer holds a
  person's id; the audit row holds names of fields and origins, no value.
- **Tests.** They call the real request path and read the rows and audit rows back. They cover feature off, members without the grant, stale versions,
  each of the twelve fields, foreign members in the input, and a person's value (and a cleared field) kept against `from: 'website'`.
- **The deviation on the type check.** `packages/server/tsconfig.json` includes only `src`, so a check in the server's test would not be compiled.
  `packages/api-contract/test/types.ts` is compiled. I changed the contract in four ways, one at a time (a day missing, an answered field missing, a
  changeable field missing, an origin missing): `tsc` refused each. The file was restored after each.
- **Placement, lists, documents.** `profile` stands between `sources` and `items` in the three files; the matrix, isolation inputs and attack 14 name both
  procedures. The procedure table in the knowledge base section of `docs/ARCHITECTURE.md` does not list them yet: TWS5S16 writes that section.
- No frozen contract file changed. Nothing was copied, so `THIRD_PARTY.md` needs no row. No stub, no secret.

## Commands

- `pnpm test` on the two procedure test files, `packages/api-contract/test` and `isolation/knowledge.test.ts`: 10 files, 140 tests passed.
- `pnpm test packages/server/test/isolation packages/server/test/billing-stage/matrix.test.ts`: 48 files, 2543 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm check:contract`: `contract ok`, 660 procedures compared.
- The full `pnpm verify` was not run again, since no code changed (`TWS5-common.md`). The builder's report has `Verify: exit 0 in 1652 s`.
