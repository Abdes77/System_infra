STATUS: DONE

Fixture exports for `jobber`, `google-contacts-new`, `google-contacts-old`, `google-contacts-outlook`, `outlook-contacts-en`, `outlook-contacts-sv`, `outlook-contacts-web`, and one more, `outlook-contacts-web-sv` (see Deviations). One table each, 46 or 47 rows, written to `templates/crm/intake/fixtures/{files,expected}`.

Done when (the step's own check commands from `autobuild/plan.json` were all run, each exit 0):

- typecheck, lint, check: `node tools/verify.mjs --only typecheck` / `--only lint` / `--only check` -> `verify: ok` each; `check ok: ... selftest`. No full verify, as the brief says.
- `pnpm exec tsx autobuild/steps/timpp-noted.ts fixtures jobber google-contacts outlook-contacts` -> `every noted column is there`, exit 0 (also exit 0 with hubspot, pipedrive, salesforce and zoho-crm added).
- `crm-exports.test.ts`, unchanged, five titles for each new export and the earlier ones: `pnpm exec vitest run tools/seed/crm-exports.test.ts tools/seed/crm-exports-run.test.ts` -> `Tests 109 passed (109)`; the step's labelled check with the score test -> `124 tests, every label counted`.
- `1a read:` for all eight new exports and the five earlier ones: verbose run shows each passing, `outlook-contacts-sv` (Windows-1252) included.
- README: a section per export group naming the headers from memory; size 1,587,897 bytes by `du -cb` (the step's under-2-MB check exits 0); `git status` shows no earlier file under `files/` or `expected/` changed.
- The step's `tsc -p .tmp/timpp-tsconfig.json` over the templates and `tools/seed` -> exit 0.

Also checked, by a throwaway script in the scratchpad: every expected value and issue of the new exports equals what `applyTransform` gives for its cells with a plain transform of the field's type (0 differences). The expected values themselves come from the invented person, not from that code.

Existing code used: `assemble` of `make/salesforce.ts`, `csv`, `recordTable`, `columnsOf` of `make/frame.ts`, the lists of `make/people.ts`, the encoders of `packages/intake-files/test/make/bytes.ts`. No registry search: the step is invented data for this product's fixtures. `make/people.ts` is unchanged. No screen or UI part.

Deviations:

- An eighth export, `outlook-contacts-web-sv`: `timpp-noted.json` gives `contacts-web` the Swedish names `Förnamn`, `Mellannamn`, `Efternamn`, `Titel`, `Suffix`, and the checker demands them in a Swedish table of that profile table, beside the English names. One table per export cannot hold both. It has its five titles and `1a read:`. The step's labelled check does not name it; later profile steps will get `1a` titles for it too.
- "92 columns" and "61 columns": each Outlook file has one more, the customer's own, which the checker demands of every export (93 and 62 columns; Google's Outlook form has its own count, 89).
- A `PO Box` of an Outlook address is filled only in rows where that address has no other part, so the fixtures do not fix an order between box and country that the list and the details give differently.
- Jobber's `Account Balance` and `Note` (condition `if used`) are not in the file.

Skipped: none.

Fixture findings: none.
