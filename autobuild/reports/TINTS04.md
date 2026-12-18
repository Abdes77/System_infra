STATUS: DONE

# TINTS04 · The no-crm-code exception for vendor API files

## Done when

- `pnpm verify` exits 0: ran `pnpm verify` → `verify: pnpm test ok in 633.3 s` / `verify: ok in 633.4 s`, exit 0. Wall time 634 s (about 10.5 minutes; it ran past one shell call's timeout and I waited for it in the background).
- `pnpm test tools/checks/test/no-crm-code.test.ts` passes: `Test Files  1 passed (1)`, `Tests  3 passed (3)`.
- `pnpm check:no-crm-code` passes: `no-crm-code ok: 949 files`.
- `pnpm check:selftest` passes: `selftest: no-crm-code/connector-other fails as expected`, `selftest: no-crm-code/integrations-elsewhere fails as expected`, ... `selftest ok: 159 fixtures of 28 checks`.
- `docs/DECISIONS.md` ends with the record line of item 4: `tail -1 docs/DECISIONS.md` →
  `- TINTS04: tools/checks/no-crm-code.mjs excepts packages/server/src/integrations/adapters/** and connectors/types/{hubspot,gohighlevel,housecall-pro}.ts (vendor API vocabulary, not CRM code); independent review: autobuild/reports/TINTS04.review.md`

## What was built

- `tools/checks/no-crm-code.mjs`: a second exception beside the UBL one, with its reason in the header comment. A file is skipped only when its relative path (always `/`-separated, see `sourceFiles`) is exactly one of the three paths `packages/server/src/connectors/types/{hubspot,gohighlevel,housecall-pro}.ts` (matched by Set equality), or starts with `packages/server/src/integrations/adapters/` (trailing slash, so `adapters-x/` and `adapters.ts` do not match).
- Fixtures `tools/checks/fixtures/no-crm-code/integrations-elsewhere/` (`'contact'` in `packages/server/src/integrations/plan.ts`) and `connector-other/` (`'deal'` in `packages/server/src/connectors/types/http.ts`), each with its `expect.txt`.
- `tools/checks/test/no-crm-code.test.ts`: on a temporary root the vendor words, as strings and as identifiers, pass in `adapters/hubspot.ts`, a nested adapters file and the three connector files. They fail, with exactly the near-miss paths reported, in `integrations/plan.ts`, `integrations/adapters-x/a.ts`, `integrations/adapters.ts`, `adapters/hubspot.test.ts`, `adapters/__tests__/a.ts`, `connectors/types/hubspot2.ts`, `connectors/types/hubspot.tsx`, `connectors/types/http.ts`, `connectors/types/x/hubspot.ts`, `connectors/hubspot.ts` and in the same paths under another package or app. Every no-crm-code fixture fails with only its expected hit.

## Deviations

- Test and spec files inside the adapters folder (`*.test.*`, `*.spec.*`, `__tests__/`) are not excepted, because the brief says "not tests". This is stricter than "every file under adapters/". Tests under `packages/server/test/` are not scanned by this check anyway.
- Rule 14: nothing generic was involved, so nothing was searched or used.
- Rule 16: no UI.

Skipped: none.
