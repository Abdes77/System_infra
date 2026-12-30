STATUS: DONE

# TIP8S02: Migration 4800 and its functions

Built: `packages/db/migrations/platform/4800_template_layers.sql` (five columns, two triggers, `platform_api.layer_versions` and `platform_api.latest_layer`), the wrappers and types in `packages/db/src/{platform-api,contract}.ts`, the columns in `packages/db/src/schema/platform.ts`, two rows in `docs/contracts/tenancy.md` section 3, `packages/db/test/layers.test.ts`, the rows in the contract test, the allow list and the two isolation files, one row in `docs/THREAT_MODEL.md` (CF-8, TIP8S02).

Verify: exit 0
Verify time: 3658.7 s

One whole run was needed: `Test Files 3606 passed | 41 skipped`, `Tests 162480 passed | 89 skipped`, `verify: ok in 3658.7 s`, `TIP8S02 verify exit 0` (`.tmp/tip8s02-verify.log`). No file was changed after it but this report.

## Done when

1. **`layers.test.ts` and `platform-api.test.ts` pass with the counts.** The step's tests in one vitest run (with all of `packages/db/test/contract` and `packages/db/test/security`): 2632 passed, 0 failed. The same files in the whole verify: `layers.test.ts` 22 of 22, `layer_versions:` 9, `latest_layer:` 4, `kept apart:` 7, `existing rows:` 2, slowest test 136 ms; `contract/platform-api.test.ts` 1013 of 1013, with one case for each new function; `platform/tables.test.ts` 10 of 10.
2. **`pnpm db:migrate` on the three targets, twice.** First run: `applied platform/4800_template_layers.sql` on `erp_dev` and `erp_test`; `--target split` applied 18 files, since that target was behind. Second run on each, and once more after the verify: `migrate: ok, 0 file(s) applied`. `node tools/checks/migrations.mjs`: `migrations ok: 284 migration files`.
3. **The isolation tests pass.** `packages/server/test/isolation/platform-api.test.ts` 935 of 935, `client-functions.test.ts` 23 of 23 (in the verify). Also `packages/db/test/security/definer-functions.test.ts` 3 of 3 and `packages/db/test/contract/client-role.test.ts` 26 of 26. `pnpm kpi:k1 --gate`: `K1: 0 leaks (4857 cases, 0 failed)`.
4. **`node tools/checks/frozen.mjs`**: `frozen ok: 59 frozen files match the manifest`. Three record lines at the end of `docs/DECISIONS.md`, for `docs/contracts/tenancy.md`, `packages/db/test/contract/client-role.allow.json` and `packages/db/test/contract/platform-api.test.ts`. They name `autobuild/reports/TIP8S02.review.md`, which the reviewer writes.
5. **`pnpm verify` exits 0**, as above. Before it, `pnpm typecheck`, `pnpm lint` and `pnpm check` side by side: 0, 0, 0.

The guard of published rows covers the new columns without a change: it compares no columns and refuses every update of a published row. The last `kept apart:` case tries `manifest` and `pack` on published versions of all three kinds (`23001`).

Rule 14: nothing generic, no search.

Deviations:
- A base may hold a manifest, as this brief says; design 3.1 allows one on a module only.
- The two functions stand in `client-role.allow.json` alone, not in `client-role.extras.json` too: the frozen list holds the functions of tenancy section 3, the other one those that are not in it. `definer-rules.ts` is a set of rules and holds no list; both functions pass it. No list was loosened.
- The migration has no `lock_timeout` of its own: no neighbour has one, the runner sets 5 s for every file.
- Added beyond the brief, each with its line in `docs/DECISIONS.md`: `manifest` and `pack` must be a JSON object or SQL null (a JSON `null` would pass for a manifest at publishing); a kind may not change into one that a draft contradicts; the trigger on versions locks the template's row, so a change of kind and a publishing at the same moment cannot pass each other (tested with two sessions).
- `layer_versions` is strict: a member beside `templateId` and `version`, or a uuid without hyphens, is `INVALID_PINS`. The wrapper sends the two members only.
- `existing rows:` runs the migration's file on tables of the old shape in a schema of its own, with a `crm` row written as before, all rolled back. The local databases held no `crm` row, so the migration was not seen on a real seeded one.

Skipped: none.

For the chain session:
- TIP8-F02-1: `pnpm kpi:k1 --gate`, which `docs/HOWTO.md` asks for after a new definer function, writes `autobuild/kpi.json`, which is protected in this step. I put the file back to what `HEAD` holds, before the verify; the result is in point 3.
- TIP8-F02-2 (for TIP8S05): `@erp/db` now exports `Pin`, `LayerKind` and `LayerVersion`. `Pin` and `LayerKind` have the shape of those in `@erp/config` and fit each other; a file that imports both names must take each from one package. A pin asked for twice comes back once, so the answer cannot be matched to the pins by its index.
- TIP8-F02-3 (for TIP8S09 and TIP8S14): `layer_versions` and `latest_layer` also give archived layers and packs offered to staff only, by design, and do not say so. Whoever lets a company choose has to ask that elsewhere.
