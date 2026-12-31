STATUS: DONE

Verify: shared run of TUP2S04, not run yet

The list in the case "no private handler of scope tenant answers a key’s context" (packages/server/test/api-keys/access.test.ts) now names `personal.fields.create`, `.list`, `.remove`, `.restore`, `.update`, `personal.values.get` and `.set`, each by full name with the message `Not allowed`, under one comment. No prefix, pattern or filter; no product code changed.

Done when:
- `pnpm test packages/server/test/api-keys`: `Test Files 14 passed (14)`, `Tests 233 passed | 1 skipped (234)`.
- `node tools/verify.mjs --only typecheck`: `verify: pnpm typecheck ok`, exit 0.
- `node tools/verify.mjs --only lint`: `verify: pnpm lint ok`, exit 0 (warnings and infos only, no error).
- `node tools/verify.mjs --only check`: `verify: pnpm check ok`, exit 0, `selftest ok: 312 fixtures of 49 checks`.

Deviations: none
Skipped: none
Rule 14: nothing generic is built; the existing list and the form of the neighbour track's repair of the same case were reused, no search for outside code.
Joins: TUP3 adds five entries (`personal.pages.*`) at the same place; whoever lands second keeps all of them and one comment (the one written here holds for own pages too).
