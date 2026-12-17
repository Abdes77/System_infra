# TINTS04 · The `no-crm-code` exception for vendor API files

## Outcome

The vendor adapters of TINTS05 to TINTS07 may name the vendors' own API objects and fields
(`contact`, `company`, `deal` as strings and identifiers of HubSpot's, GoHighLevel's and Housecall
Pro's APIs) without weakening the rule that platform code holds no CRM code
(`autobuild/SPEC.md` Q37.71; `autobuild/designs/modules-cs.md` "No-CRM check exception": building
the words from parts to dodge the check would weaken it).

1. `tools/checks/no-crm-code.mjs` gets one exception, beside the UBL one, with its reason in the
   header comment: strings and identifiers in files under
   `packages/server/src/integrations/adapters/` and in
   `packages/server/src/connectors/types/hubspot.ts`, `gohighlevel.ts`, `housecall-pro.ts` are
   vendor API vocabulary, not CRM code of ours. Exact paths and one folder; nothing else is
   excepted (not `packages/server/src/integrations/*.ts`, not other connector types, not tests).
2. A failing fixture `tools/checks/fixtures/no-crm-code/integrations-elsewhere/packages/server/src/integrations/plan.ts`
   with its `expect.txt` (`docs/HOWTO.md` "Add a check"), and a second one
   `tools/checks/fixtures/no-crm-code/connector-other/packages/server/src/connectors/types/http.ts`:
   the word still fails outside the excepted files, so `pnpm check:selftest` proves it.
3. `tools/checks/test/no-crm-code.test.ts`: runs the check on a temporary root and proves it
   passes for the word in `packages/server/src/integrations/adapters/hubspot.ts` and in each of
   the three connector files, and fails for the same text one folder up and in a look-alike name
   (`packages/server/src/integrations/adapters-x/a.ts`, `connectors/types/hubspot2.ts`).
4. The record line at the end of `docs/DECISIONS.md`: `- TINTS04: tools/checks/no-crm-code.mjs
   excepts packages/server/src/integrations/adapters/** and connectors/types/{hubspot,gohighlevel,housecall-pro}.ts
   (vendor API vocabulary, not CRM code); independent review: autobuild/reports/TINTS04.review.md`.

## Rules for this step

- Reuse before port: extend the existing check and its exception pattern; no second check. A
  duplicate is a MUST finding. Builder rule 14 (nothing generic to search). Never loosen the
  check beyond these paths (`CLAUDE.md`: fix the code, never weaken a check). No UI (rule 16). No own AI
  harness; `e2e/**` untouched. Quote your `pnpm verify` wall time in the report.

## Read

- `tools/checks/no-crm-code.mjs`, `tools/checks/lib.mjs` (`sourceFiles`, `tokens`, `finish`)
- `docs/HOWTO.md` "Add a check"; `tools/checks/fixtures/no-crm-code/*` (the existing cases)
- `tools/checks/test/record-tables.test.ts` (a test that runs a check on a temporary root)

## Owns

- `tools/checks/no-crm-code.mjs`, `tools/checks/fixtures/no-crm-code/{integrations-elsewhere,connector-other}/**`, `tools/checks/test/no-crm-code.test.ts`
- `docs/DECISIONS.md` (one line at the end)

## Do not change

- Every frozen file; every other check under `tools/checks/`; `packages/**`; `e2e/**`.

## Done when

- `pnpm verify` exits 0
- `pnpm test tools/checks/test/no-crm-code.test.ts` passes
- `pnpm check:no-crm-code` and `pnpm check:selftest` pass
- `docs/DECISIONS.md` ends with the record line of item 4

## Out of scope

- The vendor files themselves (TINTS05 to TINTS07).

## For the reviewer (independent: you did not see the work)

This changes a check. Check the exception matches exactly the listed paths and cannot match
another file (prefixes, look-alike names, path separators), the fixtures fail and the test passes
for the right reasons, the record line exists. Always write `autobuild/reports/TINTS04.review.md`,
even with no findings. Do not read `autobuild/reports/TINTS04.md` before you have formed your own
findings. Then append one row to the table of `autobuild/FABLE_OWED.md`, in its format:
`| TINT | TINTS04 | independent review of the no-crm-code exception for vendor API files done on Opus at high; Fable second look owed | git log --oneline --grep '^TINTS04' |`.
