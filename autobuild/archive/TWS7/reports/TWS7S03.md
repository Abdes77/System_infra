STATUS: DONE

Built `checkSite`, `SITE_PROBLEM_CODES` and `readAddress`. `src/address.ts` is the only judge of an address. `src/check/` holds `copy.ts` (value to plain copy), `shape.ts` (schema issues to codes), `rules.ts` (the rules), `problems.ts` (codes and order) and `index.ts` (`createSiteCheck`, which the package does not export).

Verify: exit 0 in 1273 s

(Full `pnpm verify`, one run, in the background: 1587 test files passed, 26 skipped; 62836 tests passed, 48 skipped.)

## Done when

- `pnpm test packages/site/test/check packages/site/test/address.test.ts`: 4 files, 266 tests passed. `test/check/codes.test.ts` starts each case from one accepted document, changes one thing (or one option) and expects exactly that one problem. The test "has a case for every code" compares the codes of the cases with `SITE_PROBLEM_CODES`.
- It never throws: `test/check/hostile.test.ts`, "never throws". It covers every value the brief names. Frozen and prototype-less objects are accepted; `__proto__`, `constructor`, `toString` and `hasOwnProperty` are tried as page, part, variant, language and image names.
- The accepted `doc` is a copy: tests "is a copy that later changes of the input do not reach", "is what was judged, when a getter answers differently the second time" (the getter is read once), "is plain and frozen to its depth".
- 1,000 seeds of `designFrom`, light and dark: all 2,000 documents `ok: true` (closes Q45.704).
- Addresses: 23 accepted and 80 refused in `test/address-cases.ts`, each with its reason. Those Markdown can carry as a link (14 accepted, 58 refused) are also tried in seven Markdown shapes: plain, bold, italic, beside a bold link with emphasis in the label, bullet list, bold in a numbered list, heading. Those with white space, control characters, `)` or `*`, and the very long ones, are tried in a field only.
- Hostile documents at the size limit: 12 fillings (`[` and `*` among them), each asserted under 3 s; the slowest took about 0.1 s here. Markdown texts hold at most 200 `[`, because the field refuses more. Thousands of problems at once are also answered under 3 s.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0; `Verify:` line above.
- Also run: `pnpm --filter @erp/site typecheck` (clean) and `pnpm exec biome check --write packages/site` (run from the package; one info remains in `test/limits.test.ts`, not changed by this step).

Found while testing: `URL` undoes escapes in a host and leaves a quote there (`https://%22.example.com/`), so `readAddress` judges the address `URL` wrote as well.

Existing code (rule 14): no search. The step is specific to this product; the Markdown parser of `@erp/blocks`, `URL` and the e-mail pattern of zod are used.

Files other tracks also edit: `docs/DECISIONS.md` (eight lines at the end).

Deviations:
- `test/address-cases.ts` is outside "Owns": the table of addresses, shared by `address.test.ts` and `check/codes.test.ts`, beside the existing `test/text-cases.ts`.
- The package also exports the types `SiteCheckOptions` and `SiteCheckResult`.
- The accepted copy is frozen, following the sentence in the outcome that nobody can change it afterwards.
- `contrast_low` is named once for each front colour, not once for each entry of `weakPairs`: two entries with the same front colour would give the same path and code.
- When the schema of the document refuses, only its problems are named; the parts and rules are judged once the shape is right.
- The remaining choices the brief left open are in `docs/DECISIONS.md`.

Skipped: none.
