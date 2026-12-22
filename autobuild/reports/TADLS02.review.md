# TADLS02: review

One problem found and fixed.

Changed after the full run: `packages/ads-wire-linkedin/test/imports.test.ts` (and `docs/DECISIONS.md`, one added line)

## Problems

1. **Minor, fixed.** `test/imports.test.ts` let randomness into `src` through the one allowed package: `import { randomBytes } from '@noble/hashes/utils.js'` and any import of `@noble/hashes/webcrypto.js` gave no violation, and both reach the `crypto` of the runtime. Q41.1002 wants no randomness and no `crypto` in `src`, and says this test proves it. The test now refuses both, each with a breaking case. This is narrower than the brief ("`@noble/hashes/<file>.js`"), so `docs/DECISIONS.md` has a line. No file in `src` was affected.

## Known limits, not changed

- The test follows the brief's list of names. An alias or another spelling passes: `const f = fetch`, `const { now } = Date`, `Date['now']()`, `(Date).now()`, `Date!.now()`. None is in `src` today.

## Checked

- `src/wire.ts` is identical to `autobuild/specs/part-41/wire.ts.txt` (`cmp`, and the sum).
- The constants, the 23, 5 and 13 names and the 28 effects match Q41.1005 and section 3 of the contract, read by eye and by the tests.
- `adapter.ts` has no stand-in; `index.ts` exports the values `wire` and `WIRE_NOTES` and the contract's types only.
- The shared files have only the lines the brief names. No file was copied from elsewhere except the contract and the adapted test, both from this repository, so `THIRD_PARTY.md` needs no row. No frozen contract file changed.
- About twenty more sources were put through the import test in a temporary file, since removed: nested templates, escapes in a specifier, comments inside expressions, type imports, paths leaving `src`. Apart from the problem and the limits above, one more thing showed: `with { 'type': 'json' }` with a quoted key is refused, which is harmless.

## Commands run after the change

- `node autobuild/steps/tadl-checks.mjs contract`, `package`, `scope`: ok
- `node autobuild/steps/tadl-checks.mjs tests imports.test.ts contract-copy.test.ts surface.test.ts`: 45 tests passed (43 before)
- `pnpm install --frozen-lockfile`: already up to date; `node tools/checks/no-crm-code.mjs`: ok
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (`check` again after the line in `docs/DECISIONS.md`)
- Not run: the full `pnpm verify`, as section 1 of the contract tells a reviewer. The builder's full run does not cover the changed test file; the next step's does.
