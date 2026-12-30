STATUS: DONE

TBLK1S06 "The catalogue of names and its check". The full `pnpm verify` was not run, as the brief says: it follows after the gate.

Built: `tools/modules/catalogue.ts` (`buildCatalogue`, `catalogueText`, `catalogueProblems`, `repositoryInput`, the command `pnpm modules:catalogue`); both `catalogue.json` files with their `exports`; `@erp/module-registry/catalogue` (`CatalogueEntry`, `catalogueProcedures`); the check `module-catalogue` with seven fixtures, before `selftest` in `tools/checks/index.json`; two lines in `biome.json`; five lines in docs/DECISIONS.md.

Done when
- `pnpm modules:catalogue` run twice: "wrote packages/module-registry/src/catalogue.json (0 names)" and "wrote packages/api-contract-admin/src/modules/catalogue.json (0 names)". Both files are `[]` and a newline, with the same sha256 (`37517e5f...`) after each run. The command takes 1.2 s.
- Fixtures with expect.txt: `stale`, `missing`, `no-procedure`, `view-changes`, `operation-reads`, `label-without-text`, `name-gone`. In `pnpm check:selftest` each "fails as expected". Each takes about 0.07 s. On the repository the check takes 0.9 s: "module-catalogue ok: 0 names for client, 0 names for staff, as declared".
- `tools/modules/test/catalogue.test.ts` (18 tests) and `packages/module-registry/test/catalogue.test.ts` (2 tests) cover the cases of the brief. `pnpm test tools/modules packages/module-registry`: "Test Files 6 passed (6)", "Tests 153 passed (153)".
- `pnpm check:selftest`: "selftest ok: 269 fixtures of 47 checks" in 24.7 s. `tools/accept/suites.json` is unchanged.
- Client bundle: `git diff --stat -- apps packages/runtime` is empty, and nothing there names the catalogue. No bundle was built.
- The gate's commands exit 0: `tblk1.sh verified`, the check, the command with equal files, `node tools/db/ensure.mjs`, and the lanes ("lane 1: exit 0 in 6 s", "lane 2: exit 0 in 142 s"; typecheck 26.2 s, lint 17.3 s, check 98.9 s).
- Also run, because they read what changed: `pnpm test packages/api-contract-admin tools/checks tools/test/vitest-projects.test.ts tools/test/verify-no-browser.test.ts`: "Test Files 26 passed (26)", "Tests 901 passed (901)".
- Tried by hand and put back: an operation registered in `MODULE_PARTS` over the real procedure `records.create`, with label keys that do not exist. The check named the stale file and the three missing texts; after the command the entry had the feature, effect and scope of that procedure.

Rule 14: no search; this is glue of the platform. Reused: `contractToJson`, `enLabel`, `mainVersionOf`.

Deviations (the first three have lines in docs/DECISIONS.md):
- A view that takes no params has no `params` in the file. An operation always has `args`, also when empty.
- The check for English text also covers columns, their options, and the keys inside a field (unit, options, entry, "no value", properties).
- A file of main that is no list of named entries counts as unknown and passes with "not compared with main".
- `packages/module-registry/test/entry.test.ts` (outside "Owns") now lists the new `exports`, and has a case that `catalogue.ts` imports nothing at run time.

For the reviewer and the next steps:
- `tools/` is in no `tsc` project of `pnpm typecheck`. I type-checked `catalogue.ts` and its test once by hand: three errors, all grant names in the test. I corrected those and did not run `tsc` again.
- A retired operation is still judged on its texts, `refresh`, `confirm.preview` and the effect of a procedure that exists; the brief exempts only a missing procedure. So when a previewed view is retired, a retired operation that previews it has to drop the preview.
- A text that exists only in plural forms (`done_one`, `done_other`) counts as missing, because `enLabel` looks for the exact key.
- Once the files have entries, TypeScript will read `kind` from the JSON as `string`, so TBLK1S07 will need a cast to `CatalogueEntry[]`. I did not try this.
- `autobuild/state.json` was already changed when this step began; I did not write to it.

Skipped: none.
