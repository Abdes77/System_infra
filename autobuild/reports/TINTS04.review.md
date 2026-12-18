# TINTS04 review: the no-crm-code exception for vendor API files

No changes needed.

Reviewed independently: I formed these findings before I read `autobuild/reports/TINTS04.md`.

## What I checked

- **The exception matches only the listed paths.** `isVendorApiFile(rel)` in `tools/checks/no-crm-code.mjs` is true in two cases only:
  - `rel` equals one of the three paths `packages/server/src/connectors/types/{hubspot,gohighlevel,housecall-pro}.ts` exactly (checked with a Set, not with a prefix). So `hubspot2.ts`, `hubspot.tsx`, `types/x/hubspot.ts`, `connectors/hubspot.ts`, and the same names in another package or app do not match.
  - `rel` starts with `packages/server/src/integrations/adapters/`. The trailing slash means `adapters-x/` and `adapters.ts` do not match. Inside that folder, `*.test.*`, `*.spec.*` and `__tests__/` are still scanned ("not tests").
  - `rel` comes from `sourceFiles`, which builds it with `path.relative` from `readdir` entries, uses `/` as the separator and skips symlinks. So `..`, backslashes and a symlink into the folder cannot reach the exception. A differently cased `Adapters/` is a different string and is still scanned (it fails safe).
  - Nothing else is excepted: the rest of `integrations/`, other connector types and the UBL exception are unchanged.
- **The exception's scope.** It skips whole files, which matches the brief ("strings and identifiers in files under ..."). The reason is in the header comment beside the UBL exception. There is no second check (reuse rule met).
- **The fixtures.** `integrations-elsewhere` (`'contact'` in `integrations/plan.ts`) and `connector-other` (`'deal'` in `connectors/types/http.ts`) each fail for their own `expect.txt` hit. The test's third case confirms that each no-crm-code fixture produces exactly its expected hit and nothing else, so neither fixture passes the self-test by accident.
- **The test.** It runs the real script on a temporary root. The vendor words, as strings and as identifiers, pass in the adapters folder (top level and nested) and in all three connector files. When the near-miss files sit next to an excepted file, the run fails, and the set of failing paths equals the full near-miss list (the brief's `adapters-x/a.ts`, `hubspot2.ts` and `integrations/plan.ts` are among them). The assertions are concrete; nothing is mocked.
- **The record line.** `docs/DECISIONS.md` ends with the exact line of item 4.
- **Scope.** The step changed nothing under `packages/**`, `e2e/**` or any other check, and no frozen contract file. Nothing was copied from elsewhere, so no `THIRD_PARTY.md` row is needed.
- **Commands.**
  - `pnpm check:no-crm-code` gives `no-crm-code ok: 949 files`.
  - `pnpm check:selftest` gives `selftest ok: 159 fixtures of 28 checks`, and both new fixtures fail as expected.
  - `pnpm test tools/checks/test/no-crm-code.test.ts` gives 3 tests passed.
  - `pnpm verify` exits 0 (`verify: ok in 649.7 s`, wall time 10 min 50 s; 893 test files passed, 17 skipped).

## Notes (no change)

- The existing `packages/server/src/integrations/adapters/index.ts` is now excepted too. The brief allows this ("files under" the folder), and the file has no CRM words today.
- If TINTS05 to TINTS07 put tests next to the adapters inside `src/`, those tests are still scanned, as the brief requires. Vendor words in such tests will fail the check unless the tests live under `packages/server/test/`, which this check does not scan.

## Other

- As the brief asks, I added the row `| TINT | TINTS04 | independent review of the no-crm-code exception for vendor API files done on Opus at high; Fable second look owed | git log --oneline --grep '^TINTS04' |` to the end of the table in `autobuild/FABLE_OWED.md`.
