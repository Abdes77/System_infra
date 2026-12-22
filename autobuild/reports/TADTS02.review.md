No changes needed.

TADTS02 · The package, the contract copy and the constants

Checked:

- **Contract copy.** `src/wire.ts` equals `autobuild/specs/part-41/wire.ts.txt` (`cmp`) and has the SHA-256 `c8a2010c…64b3` of the brief.
- **Constants and members.** Compared with Q41.902 name by name: 23 operations, 4 manager operations, `leadHook`; the 14 absent ones are no keys. `members.test.ts` also checks present plus absent against the interfaces in `wire.ts`. No test pins the provisional `maxResults` 1000.
- **Check files.** `.dependency-cruiser.cjs`, `layout.mjs`, `pins.mjs` and the catalog only gained the entries the brief names; no rule changed. The lock file gained `csv-parse` 7.0.3 and the new importer only.
- **Stand-ins.** `build` throws the named `TypeError`, `parse` answers class `unknown`, the hook accepts nothing, `accountOf` throws. `OPEN` is compared with the stand-ins really in `wire`.
- **CSV.** Plain Node with `Buffer` deleted before the import (the test only removes it after) loads `src/csv.ts` and reads a byte order mark, a quoted comma and a quoted line break; `src/index.ts` loads without a build step too. `csv-parse` is MIT.
- **Scope.** Nothing outside "Owns" but the orchestrator's `autobuild/state.json` and the step report. No frozen contract file changed, no file copied from a third party, no secret.

Run by this review:

- `pnpm test packages/ads-wire-tiktok`: 6 files, 43 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `pnpm check:licences`: 809 packages ok.
- The full `pnpm verify` was not run again, as the brief says; the builder's log ends with `VERIFY-END exit 0 in 1534 s`.

For later steps (no defect here): `accountOf` is not in `OPEN` (the brief counts 28 names), so only `not-built.test.ts` and TADTS03b track it. No check refuses a `Buffer` or `process` global in `src`; reviewers of later steps should look for it.
