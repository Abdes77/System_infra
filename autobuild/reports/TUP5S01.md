STATUS: DONE

# TUP5S01 · Whose rows: PersonalUser, ownRows, ownColumns and the makers

Built: `packages/db/src/personal.ts` (the branded `PersonalUser`, `personalUser`, `ownRows`, `ownColumns`), its exports in `packages/db/src/index.ts`, and the five makers in `packages/server/src/personal/makers.ts` (`sweepUser`, `forgetUser`, `sharedPageOwner`, `resetUser`, `exportUser`). No table, feature key or setting.

## Done when

1. `node autobuild/steps/tup5-checks.mjs cases packages/db/test/personal.test.ts 'own rows=8' 'own columns=3'`
   -> `tup5 cases: 22 cases of packages/db/test/personal.test.ts passed; own rows=8, own columns=3`
2. `node autobuild/steps/tup5-checks.mjs cases packages/server/test/personal/makers.test.ts 'maker=6'`
   -> `tup5 cases: 11 cases of packages/server/test/personal/makers.test.ts passed; maker=6`
3. `pnpm test packages/db/test/write-path/exports.test.ts` -> `Test Files 1 passed (1)`, `Tests 8 passed (8)`
4. `node autobuild/steps/tup5-checks.mjs surface` -> `tup5 surface: 26 path(s) changed by this track since 640ee88df: none it must not touch, nothing deleted outside autobuild/, no new environment read`
5. The lines `Rule 14:` and `Verify:` stand below.

Also run: `node tools/verify.mjs --only typecheck` (exit 0), `--only lint` (exit 0), `--only check` (exit 0).

Faults planted in `packages/db/src/personal.ts`, one at a time, and restored (compared byte for byte): `user_id` missing from `ownRows` (7 cases red); the owner of `personal_page_shares` set to `user_id` (3 red); the run-time brand check off (2 red); the alias check off (1 red); `in` in place of `Object.hasOwn` for the closed map (2 red).

Rule 14: there is no existing builder of this kind (`grep -rn "tenant_id = \$1" packages/db/src` finds fixed statements only) and nothing generic to search a package for. Reused: the SQL seam of `@erp/db` (`tx.query(text, params)`), which takes these texts and parameters, and `newId()` in the tests.

Deviations:
- One file beside those under "Owns": `packages/db/src/personal.type-cases.ts`. `pnpm typecheck` reads `src` only and Vitest does not typecheck, so a `// @ts-expect-error` in a test file alone proves nothing. It follows `packages/server/src/adapters/email.type-cases.ts`. The test holds the same line too, and a one-off `tsc` over both test files passed; with that line taken out it fails with TS2741. The file names no personal table, so TUP5S08's check needs no exception for it.
- `@erp/db` also exports the type `OwnParams` (the frozen pair of parameters).
- `exports.test.ts`: one comment line above `ownColumns` stands for all three names, as `personalUser` sorts to another place in the list.

Skipped: none.

Verify: exit 0 in 2349 s
